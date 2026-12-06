import { Box3, DoubleSide, FrontSide, Frustum, InstancedMesh, Matrix4, Quaternion, Raycaster, Sphere, Vector2, Vector3 } from 'three'
import config from '../configs/world.json'
import { createVoxelMaterials } from '../material/voxelMaterials.js'
import { isLiquid, isSolid } from './blocks.js'
import { meshChunk } from './mesher.js'
import { flatTerrainBlock, terrainBlock } from './terrain.js'
import { isMobileDevice } from './device.js'
import { Chunk, ChunkBatch } from './chunkBatches.js'
import { buildChunkEnvironment } from './structures.js'

const VEHICLE_CAPACITY = 512
const WORKER_COUNT = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 4) - 1))
const MAX_IN_FLIGHT = WORKER_COUNT * 2
const RAY_STEP = 4 // blocks between occlusion ray samples (a chunk is 16 wide)

export const CHUNK_HEIGHT = config.chunkHeight

// Loads chunk columns around the camera and keeps one mesh per chunk.
// Rendering features can be switched at runtime through world.options
// (the defaults come from configs/world.json), so each one can be tested alone.
export class World {
  constructor(scene, atlas, carModels = []) {
    this.scene = scene
    this.carModels = carModels
    this.chunks = new Map()
    this.chests = new Map()
    this.environmentCollisions = new Map()
    this.nearBoxes = []
    // One InstancedMesh per vehicle model: every car of a model is a single draw call, however
    // many chunks they are spread over. `vehicleList[i]` holds that model's cars as { key, matrix }.
    this.vehicleMeshes = carModels.map((model) => {
      const source = model.userData.mesh
      const mesh = new InstancedMesh(source.geometry, source.material, VEHICLE_CAPACITY)
      mesh.count = 0
      mesh.frustumCulled = false // instances are spread over the whole map; the mesh has no useful bounds
      scene.add(mesh)
      return mesh
    })
    this.vehicleList = carModels.map(() => [])
    this.viewFrustum = new Frustum()
    this.viewMatrix = new Matrix4()
    this.vehicleSphere = new Sphere(new Vector3(), 7) // a bus is about 10 blocks long
    // Chunk meshing runs in workers (only for the real terrain: the dev tests swap in closures that
    // cannot be sent to a worker, and those fall back to building on the main thread).
    this.generation = 0 // bumped when everything is rebuilt, so late results from old jobs are dropped
    this.pending = new Map() // job id -> { key, cx, cz, generation }
    this.nextJob = 0
    this.pendingKeys = new Set()
    this.workers = []
    try {
      for (let i = 0; i < WORKER_COUNT; i++) {
        const worker = new Worker(new URL('./meshWorker.js', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => this.onMeshed(data)
        worker.onerror = () => this.disableWorkers() // no worker support: fall back to the main thread
        this.workers.push(worker)
      }
    } catch {
      this.workers = []
    }
    this.nextWorker = 0
    this.raycaster = new Raycaster()
    this.interactionCenter = new Vector2(0, 0)
    this.options = { ...config.render }
    this.defaultTerrain = terrainBlock
    this.flatTerrain = flatTerrainBlock // the dev tests switch to this, they need known flat ground
    this.terrain = terrainBlock // swap with setTerrain()
    this.occlusionKey = null
    this.queue = [] // chunks waiting to be built, nearest last
    this.viewRadius = isMobileDevice() ? config.mobile.viewRadius : config.viewRadius // tests can override this
    // The terrain materials live in material/voxelMaterials.js.
    const materials = createVoxelMaterials(atlas)
    this.material = materials.opaque
    this.cutoutMaterial = materials.cutout
    this.plantMaterial = materials.plant
    this.waterMaterial = materials.water
    // Every chunk's geometry lives in one batch per material (see chunkBatches.js), so the terrain
    // is drawn with at most four multi-draw calls however many chunks are loaded. Index order is
    // the order of `parts` in the mesher's result: opaque, cutout, plants, water.
    this.batches = [
      new ChunkBatch(scene, this.material, { vertices: 240000, indices: 400000 }),
      new ChunkBatch(scene, this.cutoutMaterial, { vertices: 90000, indices: 130000 }),
      new ChunkBatch(scene, this.plantMaterial, { vertices: 60000, indices: 90000 }),
      new ChunkBatch(scene, this.waterMaterial, { vertices: 20000, indices: 30000 }),
    ]
    this.applyOptions()
  }

  // Applies the options that live on the material / meshes.
  applyOptions() {
    for (const material of [this.material, this.cutoutMaterial]) {
      material.side = this.options.backfaceCulling ? FrontSide : DoubleSide
      material.needsUpdate = true
    }
    this.waterMaterial.side = FrontSide // liquid faces are duplicated with reversed winding
    for (const batch of this.batches) batch.setFrustumCulling(this.options.frustumCulling)
    this.occlusionKey = null
  }

  // Changes how many chunks around the player are loaded (the View distance setting). The next update()
  // drops the chunks that are now too far and queues the missing ones, and the fog follows.
  setViewRadius(radius) {
    this.viewRadius = radius
    this.lastCenter = null
    this.setFog()
  }

  // Fog starts at 60% of the loaded distance and is fully opaque at 95% of it, so chunks fade out
  // before they pop in or out of existence at the edge of the view radius.
  setFog() {
    const fog = this.scene.fog
    if (!fog) return
    const reach = this.viewRadius * config.chunkSize
    fog.near = reach * 0.6
    fog.far = reach * 0.95
  }

  // Replaces the terrain function and rebuilds everything.
  setTerrain(terrain) {
    this.terrain = terrain
    this.setOptions({})
  }

  // Changes options and rebuilds all chunk meshes (needed for face culling and greedy).
  setOptions(changes) {
    Object.assign(this.options, changes)
    this.generation++
    this.pending.clear()
    this.pendingKeys.clear()
    this.applyOptions()
    const keys = [...this.chunks.keys()]
    for (const key of keys) this.unloadChunk(key)
    this.lastCenter = null
  }

  // Builds the chunk's mesh data (here, or in a worker) and then installs it.
  loadChunk(cx, cz) {
    const key = `${cx},${cz}`
    if (this.chunks.has(key) || this.pendingKeys?.has(key)) return
    if (this.workers.length && this.terrain === this.defaultTerrain) {
      this.requestChunk(cx, cz, key)
      return
    }
    this.installChunk(cx, cz, meshChunk(this.terrain, cx, cz, config.chunkSize, CHUNK_HEIGHT, {
      faceCulling: this.options.faceCulling,
      greedy: this.options.greedyMeshing,
      waterSurfaceInset: config.water.surfaceInset,
    }))
  }

  // A worker failed: build everything on the main thread from now on, and re-queue the lost jobs.
  disableWorkers() {
    for (const worker of this.workers) worker.terminate()
    this.workers = []
    this.generation++
    this.pending.clear()
    this.pendingKeys.clear()
    this.lastCenter = null
  }

  requestChunk(cx, cz, key) {
    const id = ++this.nextJob
    this.pending.set(id, { key, cx, cz, generation: this.generation })
    this.pendingKeys.add(key)
    this.workers[this.nextWorker++ % this.workers.length].postMessage({ id, cx, cz, options: {
      faceCulling: this.options.faceCulling,
      greedy: this.options.greedyMeshing,
      waterSurfaceInset: config.water.surfaceInset,
    } })
  }

  onMeshed({ id, data }) {
    const job = this.pending.get(id)
    if (!job) return
    this.pending.delete(id)
    this.pendingKeys.delete(job.key)
    // Dropped if the world was rebuilt meanwhile, the chunk is out of range now, or it already exists.
    if (job.generation !== this.generation || this.chunks.has(job.key) || !this.inRange(job.cx, job.cz)) return
    this.installChunk(job.cx, job.cz, data)
  }

  inRange(cx, cz) {
    const [px, pz] = (this.lastCenter ?? '0,0').split(',').map(Number)
    return Math.abs(cx - px) <= this.viewRadius && Math.abs(cz - pz) <= this.viewRadius
  }

  installChunk(cx, cz, data) {
    const key = `${cx},${cz}`
    if (this.chunks.has(key)) return
    const environment = buildChunkEnvironment(cx, cz, this.carModels)
    // One entry per batch the chunk has geometry for (null where it has none of that material).
    const chunk = new Chunk(this.batches, data.parts.map((part, i) => (part.indices.length > 0 ? this.batches[i].add(part) : null)))
    const size = config.chunkSize
    chunk.userData = {
      cx, cz, quads: data.quads, solidTop: data.solidTop, maxY: data.maxY, environment,
      bounds: new Box3().set(new Vector3(cx * size, 0, cz * size), new Vector3((cx + 1) * size, data.maxY, (cz + 1) * size)),
    }
    // Chunks never move, so skip the per-frame matrix update for their props.
    environment.group.matrixAutoUpdate = false
    this.occlusionKey = null
    this.scene.add(environment.group)
    this.environmentCollisions.set(key, environment.collisionBoxes)
    for (const chest of environment.chests) this.chests.set(chest.id, chest)
    this.addVehicles(key, environment.vehicles)
    this.chunks.set(key, chunk)
  }

  // The instanced meshes have no useful bounds (cars are spread over the whole map), so frustum
  // culling is done here: a model is drawn only if at least one of its cars is in view.
  cullVehicles(camera) {
    camera.updateMatrixWorld()
    this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.viewFrustum.setFromProjectionMatrix(this.viewMatrix)
    const cull = this.options.frustumCulling
    this.vehicleList.forEach((list, model) => {
      this.vehicleMeshes[model].visible = list.length > 0 && (!cull || list.some((entry) => {
        this.vehicleSphere.center.setFromMatrixPosition(entry.matrix)
        return this.viewFrustum.intersectsSphere(this.vehicleSphere)
      }))
    })
  }

  // Adds a chunk's cars to the instanced meshes.
  addVehicles(key, vehicles) {
    const quaternion = new Quaternion(), scale = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0)
    const touched = new Set()
    for (const { model, x, y, z, rotation } of vehicles) {
      const list = this.vehicleList[model]
      if (list.length >= VEHICLE_CAPACITY) continue
      const matrix = new Matrix4().compose(new Vector3(x, y, z), quaternion.setFromAxisAngle(up, rotation), scale)
      list.push({ key, matrix })
      touched.add(model)
    }
    for (const model of touched) this.syncVehicles(model)
  }

  removeVehicles(key) {
    this.vehicleList.forEach((list, model) => {
      const kept = list.filter((entry) => entry.key !== key)
      if (kept.length === list.length) return
      this.vehicleList[model] = kept
      this.syncVehicles(model)
    })
  }

  syncVehicles(model) {
    const mesh = this.vehicleMeshes[model], list = this.vehicleList[model]
    list.forEach((entry, i) => mesh.setMatrixAt(i, entry.matrix))
    mesh.count = list.length
    mesh.instanceMatrix.needsUpdate = true
  }

  unloadChunk(key) {
    const chunk = this.chunks.get(key)
    chunk.dispose()
    const environment = chunk.userData.environment
    this.scene.remove(environment.group)
    environment.group.traverse((object) => {
      if (!object.userData.sharedVehicleAsset) object.geometry?.dispose()
    })
    for (const chest of environment.chests) this.chests.delete(chest.id)
    this.removeVehicles(key)
    this.environmentCollisions.delete(key)
    this.chunks.delete(key)
    this.occlusionKey = null
  }

  // Keeps chunks within viewRadius of the camera loaded.
  // Chunks that fall out of range are dropped at once. New ones are queued nearest first and
  // built a few per frame (see chunkBudgetMs in world.json), so crossing a chunk border does
  // not freeze one frame while a whole row of chunks is built.
  update(camera, dt = 0) {
    const size = config.chunkSize
    const cx = Math.floor(camera.position.x / size)
    const cz = Math.floor(camera.position.z / size)
    if (this.lastCenter !== `${cx},${cz}`) {
      this.lastCenter = `${cx},${cz}`
      this.setFog()

      const radius = this.viewRadius
      for (const [key, mesh] of this.chunks) {
        const { cx: mx, cz: mz } = mesh.userData
        if (Math.abs(mx - cx) > radius || Math.abs(mz - cz) > radius) this.unloadChunk(key)
      }
      const missing = []
      for (let x = cx - radius; x <= cx + radius; x++) {
        for (let z = cz - radius; z <= cz + radius; z++) {
          if (!this.chunks.has(`${x},${z}`)) missing.push([x, z, (x - cx) ** 2 + (z - cz) ** 2])
        }
      }
      // Farthest first, so pop() takes the nearest.
      this.queue = missing.sort((a, b) => b[2] - a[2])
    }
    this.buildQueued()
    this.cullVehicles(camera)
    for (const chest of this.chests.values()) chest.update(dt)
  }

  // The chest under the center of the view within interaction range, or null.
  findChest(camera) {
    if (this.chests.size === 0) return null
    this.raycaster.setFromCamera(this.interactionCenter, camera)
    const targets = [...this.chests.values()].map((chest) => chest.group)
    const hit = this.raycaster.intersectObjects(targets, true).find((entry) => entry.distance <= config.interactionRange)
    if (!hit) return null
    let object = hit.object
    while (object && !object.userData.chestInstance) object = object.parent
    return object ? object.userData.chestInstance : null
  }

  // Toggle the chest under the center of the first-person view. Returns the chest, or null.
  interact(camera) {
    const chest = this.findChest(camera)
    if (chest) chest.toggle()
    return chest
  }

  // Builds queued chunks until this frame's time budget is used up (always at least one).
  // This also applies at startup and after option changes to avoid a long single-frame stall.
  buildQueued() {
    const start = performance.now()
    const threaded = this.workers.length > 0 && this.terrain === this.defaultTerrain
    while (this.queue.length > 0) {
      if (threaded && this.pending.size >= MAX_IN_FLIGHT) break // the workers are busy: keep the rest queued
      const [x, z] = this.queue.pop()
      this.loadChunk(x, z)
      if (!threaded && performance.now() - start >= config.chunkBudgetMs) break
    }
  }

  // Hides chunks whose view from the camera is blocked by solid chunks in front.
  // Only depends on the camera position (not where it looks), so it re-runs
  // only when the camera moves or chunks change.
  updateOcclusion(camera) {
    const { x, y, z } = camera.position
    // Rays are sampled every 4 blocks, so a sub-block move cannot change the answer by much.
    const key = `${Math.round(x)},${Math.round(y)},${Math.round(z)},${this.chunks.size}`
    if (key === this.occlusionKey) return
    this.occlusionKey = key
    this.hidden = 0
    for (const mesh of this.chunks.values()) {
      const occluded = this.options.occlusionCulling && this.isOccluded(camera.position, mesh)
      mesh.visible = !occluded
      if (occluded) this.hidden++
    }
  }

  // A chunk is hidden when rays from the camera to 9 points on its top are all
  // blocked. (Conservative on the blocking side: only fully opaque chunk
  // height counts as a blocker.)
  isOccluded(camera, mesh) {
    const size = config.chunkSize
    const { cx, cz, maxY } = mesh.userData
    if (maxY === 0) return false
    for (let i = 0; i <= 2; i++) {
      for (let j = 0; j <= 2; j++) {
        const tx = (cx + i / 2) * size
        const tz = (cz + j / 2) * size
        if (!this.isBlocked(camera, tx, maxY, tz, mesh)) return false
      }
    }
    return true
  }

  isBlocked(camera, tx, ty, tz, target) {
    const size = config.chunkSize
    const dx = tx - camera.x
    const dy = ty - camera.y
    const dz = tz - camera.z
    const steps = Math.ceil(Math.hypot(dx, dz) / RAY_STEP)
    const camChunk = `${Math.floor(camera.x / size)},${Math.floor(camera.z / size)}`
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      const key = `${Math.floor((camera.x + dx * t) / size)},${Math.floor((camera.z + dz * t) / size)}`
      const chunk = this.chunks.get(key)
      if (!chunk || chunk === target || key === camChunk) continue
      if (camera.y + dy * t < chunk.userData.solidTop) return true
    }
    return false
  }

  // Is the terrain block at these integer world coordinates solid? Below the world counts as solid
  // and above it as air, like the mesher. Props (cars, chests) are not blocks: see boxesNear.
  isTerrainSolidAt(x, y, z) {
    if (y < 0) return true
    if (y >= CHUNK_HEIGHT) return false
    return isSolid(this.terrain(x, y, z))
  }

  // Is the terrain block at these integer world coordinates water (or another liquid)?
  isWaterAt(x, y, z) {
    if (y < 0 || y >= CHUNK_HEIGHT) return false
    return isLiquid(this.terrain(x, y, z))
  }

  // World Y of the water surface above any liquid block overlapping [minY, maxY], or null if none.
  waterSurfaceAt(minX, minY, minZ, maxX, maxY, maxZ) {
    const x0 = Math.floor(minX), x1 = Math.floor(maxX)
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(CHUNK_HEIGHT - 1, Math.floor(maxY))
    const z0 = Math.floor(minZ), z1 = Math.floor(maxZ)
    let surface = null
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        for (let y = y1; y >= y0; y--) {
          if (!this.isWaterAt(x, y, z)) continue
          let top = y
          while (top + 1 < CHUNK_HEIGHT && this.isWaterAt(x, top + 1, z)) top++
          const level = top + 1 - config.water.surfaceInset
          if (surface === null || level > surface) surface = level
          break
        }
      }
    }
    return surface
  }

  // The collision boxes of props (cars, chests) that overlap the given region. The result array is
  // reused by the next call, so use it straight away.
  boxesNear(minX, minY, minZ, maxX, maxY, maxZ) {
    const out = this.nearBoxes
    out.length = 0
    const size = config.chunkSize
    const x0 = Math.floor(minX / size), x1 = Math.floor(maxX / size)
    const z0 = Math.floor(minZ / size), z1 = Math.floor(maxZ / size)
    // A prop belongs to the chunk its centre is in and can reach into the next one (a bus is 10 long).
    for (let cx = x0 - 1; cx <= x1 + 1; cx++) for (let cz = z0 - 1; cz <= z1 + 1; cz++) {
      for (const box of this.environmentCollisions.get(`${cx},${cz}`) ?? []) {
        if (maxX > box.minX && minX < box.maxX && maxY > box.minY && minY < box.maxY && maxZ > box.minZ && minZ < box.maxZ) out.push(box)
      }
    }
    return out
  }

  // Is the block at these integer world coordinates solid, counting props as whole blocks? That is a
  // coarse view (every cell a box touches), kept for the dev tools. The player uses isTerrainSolidAt
  // and boxesNear instead, so a car is as big as it looks.
  isSolidAt(x, y, z) {
    if (this.isTerrainSolidAt(x, y, z)) return true
    return this.boxesNear(x, y, z, x + 1, y + 1, z + 1).length > 0
  }

  get quadCount() {
    let total = 0
    for (const mesh of this.chunks.values()) total += mesh.userData.quads
    return total
  }
}
