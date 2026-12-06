// Treat touch-first devices as mobile so they get a smaller world view and render target.
export function isMobileDevice() {
  return navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches === true
}
