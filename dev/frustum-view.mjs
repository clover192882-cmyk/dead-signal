// Shows a second view of the world, from outside the player, that makes frustum and
// occlusion culling visible. It works inside your live Chrome tab (see dev/live.mjs for
// how to start that Chrome). The game itself has no code for it: the overlay
// (dev/frustum-overlay.js) is injected at runtime, and reloading the page removes it.
//
// Usage:
//   node dev/frustum-view.mjs on [top|behind|right]    show the second view (default: top)
//   node dev/frustum-view.mjs view <top|behind|right>  switch the camera angle
//   node dev/frustum-view.mjs report                   print what the main camera culled
//   node dev/frustum-view.mjs shot [output.png]        screenshot of the tab with the view showing
//   node dev/frustum-view.mjs off                      remove it
//
// Colours: green = drawn, red = frustum-culled, amber = occluded.
// The report also compares predicted and actual draw calls. They should match.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const live = (...args) => execFileSync('node', ['dev/live.mjs', ...args], { cwd: root, encoding: 'utf8' }).trim()
const js = (expression) => live('eval', expression)

const [command = 'help', arg] = process.argv.slice(2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function install(view) {
  const source = readFileSync(resolve(root, 'dev/frustum-overlay.js'), 'utf8')
  // live.mjs runs one expression, so send the whole file as a string to evaluate.
  const result = js(`(0, eval)(${JSON.stringify(source)})`)
  if (view) js(`__frustumView.setView(${JSON.stringify(view)})`)
  return result
}

const installed = () => JSON.parse(js('typeof window.__frustumView')) === 'object'

switch (command) {
  case 'on':
    console.log(install(arg ?? 'top'))
    await wait(800)
    console.log(JSON.stringify(JSON.parse(js('__frustumView.report()'))))
    break
  case 'view':
    if (!installed()) install()
    js(`__frustumView.setView(${JSON.stringify(arg)})`)
    console.log(`view: ${arg}`)
    break
  case 'report': {
    if (!installed()) {
      console.error('The second view is not on. Run: node dev/frustum-view.mjs on')
      process.exit(1)
    }
    await wait(300)
    const error = JSON.parse(js('__frustumView.error()'))
    if (error) console.error(`The overlay stopped with an error:\n${error}`)
    console.log(JSON.stringify(JSON.parse(js('__frustumView.report()')), null, 2))
    break
  }
  case 'shot': {
    if (!installed()) install(arg && !arg.endsWith('.png') ? arg : 'top')
    await wait(800)
    const output = resolve(arg?.endsWith('.png') ? arg : join(tmpdir(), 'p2-frustum-shot.png'))
    console.log(live('shot', output))
    break
  }
  case 'off':
    if (installed()) js('__frustumView.uninstall()')
    console.log('removed')
    break
  default:
    console.log('Usage: node dev/frustum-view.mjs on [top|behind|right] | view <name> | report | shot [file.png] | off')
}
