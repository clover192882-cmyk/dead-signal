import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three'
import config from '../configs/sunflare.json'
import { createFlareMaterial } from '../material/flareMaterial.js'
import { atmosphereUniforms } from './sky.js'
import { CHUNK_HEIGHT } from './world.js'

const FAR = 1000 // the sun is projected from this far along its direction (only the direction matters)

// The parts of the flare, one small quad each. [distance along the sun-to-centre line, half width, half height,
// kind, tint r, g, b, strength]. Kinds: 0 glow, 1 streak, 2 sun ring, 3 ghost disc, 4 ghost ring (see flareFragment.glsl).
const PARTS = [
  [0, 0.75, 0.75, 0, 1, 1, 1, 1],
  [0, 1.5, 0.16, 1, 1, 1, 1, 1],
  [0, 0.42, 0.42, 2, 1, 1, 1, 1],
  [0.55, 0.075, 0.075, 3, 1.0, 0.80, 0.55, 0.55],
  [0.95, 0.12, 0.12, 3, 0.65, 0.85, 1.0, 0.40],
  [1.30, 0.055, 0.055, 3, 1.0, 0.65, 0.75, 0.50],
  [1.70, 0.16, 0.16, 3, 0.70, 1.0, 0.80, 0.28],
  [1.15, 0.12, 0.12, 4, 0.85, 0.80, 1.0, 0.45],
]

// One geometry for all the parts, so the flare is a single draw call. The data never changes.
function buildGeometry() {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  const position = new Float32Array(PARTS.length * 4 * 3)
  const partA = new Float32Array(PARTS.length * 4 * 4)
  const partB = new Float32Array(PARTS.length * 4 * 4)
  const index = []
  PARTS.forEach(([along, hw, hh, kind, r, g, b, strength], i) => {
    corners.forEach(([cx, cy], c) => {
      const v = i * 4 + c
      position.set([cx, cy, 0], v * 3)
      partA.set([along, hw, hh, kind], v * 4)
      partB.set([r, g, b, strength], v * 4)
    })
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('partA', new BufferAttribute(partA, 4))
  geometry.setAttribute('partB', new BufferAttribute(partB, 4))
  geometry.setIndex(index)
  return geometry
}

// The sun's lens flare: a screen-space effect that moves with the camera. One full-screen quad, drawn last
// with additive blending (see material/flareMaterial.js and shaders/flare*.glsl). It is one mesh of small quads
// (a glow, a streak, a ring and some ghosts), so it costs one draw call and only draws the pixels each part covers,
// and no render target.
//
// Where the sun is on screen comes from projecting its direction (atmosphereUniforms.uSunDir, shared with
// the sky) through the camera. The flare fades out when the sun is behind the camera, off the edge of the
// screen, or hidden behind terrain. Hidden is worked out by marching a few rays towards the sun through the
// terrain a few times a second (not every frame), and the result is smoothed so it fades instead of popping.
export class SunFlare {
  constructor({ scene, camera, world }) {
    Object.assign(this, { camera, world })
    this.material = createFlareMaterial()
    const { uMix } = this.material.uniforms
    uMix.value.set(config.glow, config.streak, config.ghosts, config.ring)
    this.mesh = new Mesh(buildGeometry(), this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2000 // after the sky (1000) and everything else
    this.mesh.visible = false
    scene.add(this.mesh)

    this.enabled = config.enabled // the Sun lens flare setting
    this.strength = config.strength // how bright the flare gets; a setting (settings.js)
    this.visible = 0 // smoothed 0..1
    this.unblocked = 1 // 0..1, from the terrain rays
    this.timer = 0
    // Reused every call, so the per-frame path allocates nothing.
    this.sun = new Vector3()
    this.forward = new Vector3()
    this.ndc = new Vector3()
    this.ray = new Vector3()
    this.up = new Vector3(0, 1, 0)
    this.side = new Vector3()
  }

  // Fraction (0..1) of a few rays from the camera towards the sun that reach the sky without hitting terrain.
  measureOpen() {
    const { camera, world, ray, side, sun, up } = this
    const { rays, spreadDeg, step, maxDistance } = config.occlusion
    side.crossVectors(sun, up).normalize()
    const spread = (spreadDeg * Math.PI) / 180
    let open = 0
    for (let r = 0; r < rays; r++) {
      const offset = rays === 1 ? 0 : (r / (rays - 1) - 0.5) * 2 * spread // -spread..+spread sideways
      ray.copy(sun).addScaledVector(side, offset).normalize()
      let blocked = false
      for (let t = 1; t <= maxDistance; t += step) {
        const y = camera.position.y + ray.y * t
        if (y >= CHUNK_HEIGHT) break // above the world: the rest is open sky
        if (world.isTerrainSolidAt(Math.floor(camera.position.x + ray.x * t), Math.floor(y), Math.floor(camera.position.z + ray.z * t))) { blocked = true; break }
      }
      if (!blocked) open++
    }
    return open / rays
  }

  setEnabled(on) {
    this.enabled = on
    if (!on) { this.mesh.visible = false; this.visible = 0 }
  }

  // Call once per frame, after the camera has moved.
  update(dt) {
    const { camera, mesh, material, sun, forward, ndc } = this
    if (!this.enabled) { mesh.visible = false; return }
    sun.copy(atmosphereUniforms.uSunDir.value)

    // Behind the camera: nothing to draw.
    camera.getWorldDirection(forward)
    const facing = forward.dot(sun)
    let onScreen = 0
    if (facing > 0) {
      ndc.copy(sun).multiplyScalar(FAR).add(camera.position).project(camera)
      // 1 while the sun is on screen, fading to 0 as it moves past the edge (it still lights the lens just off screen).
      const edge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y))
      onScreen = 1 - Math.min(1, Math.max(0, (edge - 1) / config.offscreenFade))
    }

    this.timer -= dt
    if (this.timer <= 0) {
      this.timer = 1 / config.occlusion.checksPerSecond
      this.unblocked = onScreen > 0 ? this.measureOpen() : 1
    }

    const target = onScreen * this.unblocked * this.strength
    this.visible += (target - this.visible) * (1 - Math.exp(-dt * config.fadeSpeed))
    if (this.visible < 0.003) { mesh.visible = false; return }
    mesh.visible = true
    const { uSun, uAspect, uVisible, uColour } = material.uniforms
    uSun.value.set(ndc.x * camera.aspect, ndc.y)
    uAspect.value = camera.aspect
    uVisible.value = this.visible
    // The sun's colour from the atmosphere, scaled so its brightest channel is 1 (the strength is in the config).
    const disc = atmosphereUniforms.uSunDisc.value
    const peak = Math.max(disc.x, disc.y, disc.z, 1e-4)
    uColour.value.set(disc.x / peak, disc.y / peak, disc.z / peak)
  }
}
