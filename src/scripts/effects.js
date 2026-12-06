import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'

// Short-lived visual effects, all pooled so nothing is allocated while playing:
//   tracer  a thin streak from the muzzle to where a bullet ended
//   flash   a quick bright cube at the muzzle
//   blood / dust   small cubes thrown out of a hit that fall and shrink
const PARTICLE = new BoxGeometry(1, 1, 1)
const UP = new Vector3(0, 1, 0)

class Particles {
  constructor(scene, color, count) {
    const material = new MeshBasicMaterial({ color })
    this.items = Array.from({ length: count }, () => {
      const mesh = new Mesh(PARTICLE, material)
      mesh.visible = false
      mesh.frustumCulled = false
      scene.add(mesh)
      return { mesh, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.07 }
    })
    this.next = 0
  }

  emit(x, y, z, count, { dirX = 0, dirY = 0, dirZ = 0, speed = 3, spread = 2, size = 0.07, life = 0.6 } = {}) {
    for (let i = 0; i < count; i++) {
      const p = this.items[this.next]
      this.next = (this.next + 1) % this.items.length
      p.mesh.position.set(x, y, z)
      p.vx = dirX * speed + (Math.random() - 0.5) * spread
      p.vy = dirY * speed + Math.random() * spread * 0.8
      p.vz = dirZ * speed + (Math.random() - 0.5) * spread
      p.size = size * (0.6 + Math.random() * 0.8)
      p.max = p.life = life * (0.6 + Math.random() * 0.6)
      p.mesh.visible = true
    }
  }

  update(dt) {
    for (const p of this.items) {
      if (p.life <= 0) continue
      p.life -= dt
      if (p.life <= 0) { p.mesh.visible = false; continue }
      p.vy -= 14 * dt
      p.mesh.position.x += p.vx * dt
      p.mesh.position.y += p.vy * dt
      p.mesh.position.z += p.vz * dt
      p.mesh.scale.setScalar(p.size * Math.min(1, p.life / p.max * 1.5))
    }
  }
}

export class Effects {
  constructor(scene) {
    this.blood = new Particles(scene, 0x8a1010, 60)
    this.dust = new Particles(scene, 0xb4b09c, 30)
    this.tracers = Array.from({ length: 8 }, () => {
      const material = new MeshBasicMaterial({ color: 0xffe9a0, transparent: true, depthWrite: false })
      const mesh = new Mesh(PARTICLE, material)
      mesh.visible = false
      mesh.frustumCulled = false
      scene.add(mesh)
      return { mesh, life: 0 }
    })
    this.nextTracer = 0
    this.flashMesh = new Mesh(PARTICLE, new MeshBasicMaterial({ color: 0xffd36a }))
    this.flashMesh.visible = false
    this.flashMesh.frustumCulled = false
    this.flashLife = 0
    scene.add(this.flashMesh)
  }

  // Compiles the shader programs of the effect materials now. Hidden objects are skipped by the
  // renderer's compile, so they are shown for that one call; otherwise the first shot compiles them.
  prewarm(renderer, scene, camera) {
    const hidden = []
    const all = [this.flashMesh, ...this.tracers.map((t) => t.mesh), ...this.blood.items.map((p) => p.mesh), ...this.dust.items.map((p) => p.mesh)]
    for (const mesh of all) { if (!mesh.visible) hidden.push(mesh); mesh.visible = true }
    renderer.compile(scene, camera)
    for (const mesh of hidden) mesh.visible = false
  }

  tracer(from, to) {
    const t = this.tracers[this.nextTracer]
    this.nextTracer = (this.nextTracer + 1) % this.tracers.length
    const length = from.distanceTo(to)
    if (length < 0.5) return
    t.mesh.position.copy(from).add(to).multiplyScalar(0.5)
    t.mesh.scale.set(0.012, 0.012, length)
    t.mesh.lookAt(to)
    t.mesh.material.opacity = 0.8
    t.mesh.visible = true
    t.life = 0.07
  }

  flash(position, size = 0.22) {
    this.flashMesh.position.copy(position)
    this.flashMesh.scale.set(size, size, size * (0.6 + Math.random() * 0.8))
    this.flashMesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3)
    this.flashMesh.visible = true
    this.flashLife = 0.05
  }

  update(dt) {
    this.blood.update(dt)
    this.dust.update(dt)
    for (const t of this.tracers) {
      if (t.life <= 0) continue
      t.life -= dt
      if (t.life <= 0) t.mesh.visible = false
      else t.mesh.material.opacity = Math.min(0.8, t.life / 0.07)
    }
    if (this.flashLife > 0) {
      this.flashLife -= dt
      if (this.flashLife <= 0) this.flashMesh.visible = false
    }
  }
}

export { UP }
