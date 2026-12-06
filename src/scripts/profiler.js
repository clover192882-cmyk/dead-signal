import config from '../configs/profiler.json'
import { isMobileDevice } from './device.js'

// On-screen stats overlay. Press F3 (see profiler.json) to show or hide it.
//
// Call profiler.update(dt) once per frame, after renderer.render().
// Other systems can add their own lines with profiler.set('chunks', 42).
// The latest numbers are also available as profiler.stats (and window.__profiler).
export class Profiler {
  constructor(renderer, camera) {
    this.renderer = renderer
    this.camera = camera
    this.custom = new Map()
    this.frames = 0
    this.elapsed = 0
    this.worstFrame = 0
    // A dev overlay: on a touch device it would cover a third of the screen, so it starts hidden there
    // (F3 still toggles it with a keyboard).
    this.visible = config.visibleOnStart && !isMobileDevice()
    this.stats = {}

    this.element = document.createElement('pre')
    Object.assign(this.element.style, {
      position: 'fixed',
      top: '76px', // below the player stat bars (top left, see ui.js)
      left: '8px',
      margin: '0',
      padding: '6px 8px',
      font: '12px/1.4 monospace',
      color: '#fff',
      background: 'rgba(0, 0, 0, 0.6)',
      pointerEvents: 'none',
      whiteSpace: 'pre',
      display: this.visible ? 'block' : 'none',
    })
    document.body.appendChild(this.element)

    window.addEventListener('keydown', (e) => {
      if (e.code !== config.toggleKey) return
      e.preventDefault()
      this.visible = !this.visible
      this.element.style.display = this.visible ? 'block' : 'none'
    })

    window.__profiler = this.stats
  }

  setVisible(on) {
    this.visible = on
    this.element.style.display = on ? 'block' : 'none'
  }

  set(name, value) {
    this.custom.set(name, value)
  }

  update(dt) {
    this.frames++
    this.elapsed += dt
    this.worstFrame = Math.max(this.worstFrame, dt)
    if (this.elapsed < config.updateInterval) return

    const { render, memory } = this.renderer.info
    const { position } = this.camera
    const heap = performance.memory?.usedJSHeapSize // Chrome only

    Object.assign(this.stats, {
      fps: this.frames / this.elapsed,
      frameMs: (this.elapsed / this.frames) * 1000,
      worstFrameMs: this.worstFrame * 1000,
      triangles: render.triangles,
      drawCalls: render.calls,
      lines: render.lines,
      points: render.points,
      geometries: memory.geometries,
      textures: memory.textures,
      heapMB: heap === undefined ? null : heap / 1048576,
      position: [position.x, position.y, position.z],
    })
    for (const [name, value] of this.custom) this.stats[name] = value

    this.frames = 0
    this.elapsed = 0
    this.worstFrame = 0

    if (this.visible) this.element.textContent = this.format()
  }

  format() {
    const s = this.stats
    const lines = [
      `FPS         ${s.fps.toFixed(0)}`,
      `Frame       ${s.frameMs.toFixed(1)} ms (worst ${s.worstFrameMs.toFixed(1)})`,
      `Triangles   ${s.triangles.toLocaleString()}`,
      `Draw calls  ${s.drawCalls}`,
      `Geometries  ${s.geometries}`,
      `Textures    ${s.textures}`,
    ]
    if (s.heapMB !== null) lines.push(`JS heap     ${s.heapMB.toFixed(1)} MB`)
    lines.push(`Position    ${s.position.map((v) => v.toFixed(1)).join(', ')}`)
    for (const name of this.custom.keys()) lines.push(`${name.padEnd(11)} ${s[name]}`)
    return lines.join('\n')
  }
}
