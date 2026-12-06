import config from '../configs/performance.json'

const settings = config.adaptiveResolution
const QUANTUM = 0.05 // ratios are rounded to this, so a change is never smaller than one visible step
const MAX_PENDING = 4 // timer queries still waiting for the GPU

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1]
const quantize = (value, min, max) => Math.min(max, Math.max(min, Math.round(value / QUANTUM) * QUANTUM))

// Keeps the GPU time of a frame inside a budget by changing the render resolution.
//
// The GPU time of a frame is measured with timer queries (EXT_disjoint_timer_query_webgl2). Fill
// cost grows with the number of pixels, so the ratio that fits the budget is found with
// ratio * sqrt(budget / measured). It only goes back up when the predicted cost at the larger
// size still fits, so it does not flip between two sizes. Without timer queries it falls back to
// the frame time, which is coarser: it drops when frames are late and tries a larger size again
// after a calm spell.
//
// Usage per frame:  begin(); renderer.render(...); end(); update(dtSeconds)
export class AdaptiveResolution {
  constructor(renderer, maxRatio, maxFps) {
    this.renderer = renderer
    this.gl = renderer.getContext()
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
    this.maxRatio = maxRatio
    this.minRatio = Math.min(settings.minPixelRatio, maxRatio)
    this.ratio = maxRatio
    this.enabled = settings.enabled
    // With no frame cap the target is the display's usual 60 Hz (a budget, not a limit).
    this.interval = 1000 / (maxFps > 0 ? maxFps : 60)
    this.budgetMs = this.interval * settings.budgetFraction
    this.pending = []
    this.query = null
    this.samples = []
    this.cooldown = settings.settleSeconds
    this.calm = 0
    this.gpuMs = null // the latest median, for the profiler
    this.changes = 0
  }

  begin() {
    this.query = null
    if (!this.enabled || !this.ext || this.pending.length >= MAX_PENDING) return
    this.query = this.gl.createQuery()
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.query)
  }

  end() {
    if (!this.query) return
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
    this.pending.push(this.query)
    this.query = null
  }

  collect() {
    const { gl, ext } = this
    while (this.pending.length && gl.getQueryParameter(this.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.pending.shift()
      // A disjoint event (the GPU clock was interrupted) makes the sample meaningless.
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) this.samples.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(query)
    }
  }

  apply(ratio) {
    this.ratio = ratio
    this.renderer.setPixelRatio(ratio)
    this.samples.length = 0
    this.cooldown = settings.settleSeconds // the first frames after a resize are not representative
    this.calm = 0
    this.changes++
  }

  setEnabled(enabled) {
    this.enabled = enabled
    if (!enabled) {
      for (const query of this.pending) this.gl.deleteQuery(query)
      this.pending.length = 0
      if (this.ratio !== this.maxRatio) this.apply(this.maxRatio)
    }
  }

  update(dt) {
    if (!this.enabled) return
    if (this.ext) this.collect()
    else this.samples.push(dt * 1000)
    if (this.cooldown > 0) {
      this.cooldown -= dt
      this.samples.length = 0
      return
    }
    if (this.samples.length < settings.sampleFrames) return
    const typical = median(this.samples)
    this.samples.length = 0
    this.calm += settings.sampleFrames * dt
    const target = this.ext ? this.targetFromGpu(typical) : this.targetFromFrames(typical)
    const next = quantize(target, this.minRatio, this.maxRatio)
    if (Math.abs(next - this.ratio) >= QUANTUM) this.apply(next)
  }

  targetFromGpu(gpuMs) {
    this.gpuMs = gpuMs
    if (gpuMs > this.budgetMs) return this.ratio * Math.sqrt((this.budgetMs * 0.85) / gpuMs)
    if (this.ratio >= this.maxRatio) return this.ratio
    const larger = Math.min(this.maxRatio, this.ratio + settings.step)
    return gpuMs * (larger / this.ratio) ** 2 < this.budgetMs * 0.8 ? larger : this.ratio
  }

  targetFromFrames(frameMs) {
    this.gpuMs = null
    if (frameMs > this.interval * 1.3) return this.ratio * Math.sqrt((this.interval * 1.1) / frameMs)
    if (frameMs <= this.interval * 1.05 && this.calm >= settings.fallbackRaiseSeconds) return Math.min(this.maxRatio, this.ratio + settings.step)
    return this.ratio
  }
}
