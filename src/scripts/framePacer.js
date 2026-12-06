import config from '../configs/performance.json'

// Keeps the GPU's command queue short.
//
// A browser started without vsync (for example with --disable-frame-rate-limit) calls the animation
// loop as fast as it can. When the GPU is slower than the CPU, the driver's queue fills up and the
// main thread then blocks inside GL calls for hundreds of milliseconds, which shows up as freezes.
//
// After every frame a fence is put into the GL command stream. A new frame is only started while
// fewer than maxInFlight earlier frames are still unfinished, so the game runs exactly as fast as
// the GPU allows and never gets further ahead of it. There is no fixed frame rate in this: a fast
// GPU is never held back. maxFps in performance.json (0 = off) is an optional extra ceiling.
//
// The browser reports a fence about 20 ms after the GPU passed it, so a depth below 4 or so holds
// the game under what the GPU could do. If no fence completes for maxStallSeconds (a driver that
// never signals them), the pacer gives up on them and lets frames through.
export class FramePacer {
  constructor(gl, maxFps = config.maxFps, maxInFlight = config.maxFramesInFlight) {
    this.gl = gl
    this.maxInFlight = maxInFlight
    this.fences = []
    this.next = 0
    this.skipped = 0
    this.lastFrame = 0
    this.maxStall = config.maxStallSeconds * 1000
    this.setMaxFps(maxFps)
  }

  setMaxFps(fps) {
    this.maxFps = fps
    this.interval = fps > 0 ? 1000 / fps : 0
  }

  // Drops fences the GPU has passed. Returns how many frames are still in flight.
  inFlight() {
    const { gl } = this
    while (this.fences.length) {
      const status = gl.clientWaitSync(this.fences[0], 0, 0)
      if (status === gl.TIMEOUT_EXPIRED) break
      gl.deleteSync(this.fences.shift())
    }
    return this.fences.length
  }

  // Call once per animation callback with its timestamp (ms). True when a frame should be drawn.
  ready(now) {
    if (this.interval > 0) {
      if (now + 0.5 < this.next) return false
      this.next = now - this.next > this.interval ? now + this.interval : this.next + this.interval
    }
    if (this.maxInFlight > 0 && this.inFlight() >= this.maxInFlight) {
      if (now - this.lastFrame < this.maxStall) {
        this.skipped++
        return false
      }
      for (const fence of this.fences) this.gl.deleteSync(fence) // stuck: forget them and carry on
      this.fences.length = 0
    }
    this.lastFrame = now
    return true
  }

  // Call right after renderer.render().
  frameDone() {
    if (this.maxInFlight <= 0) return
    const fence = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (fence) this.fences.push(fence)
    this.gl.flush() // make sure the fence is actually submitted
  }
}
