// Takes a screenshot of the game with headless Chrome.
//
// Usage: node dev/screenshot.mjs [output.png] [--size=1280x720] [--wait=5000] [--path=/]
//
// Starts its own Vite dev server on a free port and closes it when done, so
// nothing is left running. Uses a temporary Chrome profile, so your own Chrome
// is not touched. Default output goes to the OS temp folder, not the project.
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createServer } from 'vite'

const run = promisify(execFile)

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
]

const args = process.argv.slice(2)
const option = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback

const output = resolve(args.find((a) => !a.startsWith('--')) ?? join(tmpdir(), 'p2-shot.png'))
const size = option('size', '1280x720').replace('x', ',')
const wait = option('wait', '5000')
const path = option('path', '/')

const chrome = CHROME_PATHS.find((p) => existsSync(p))
if (!chrome) {
  console.error('Chrome not found. Checked:\n' + CHROME_PATHS.join('\n'))
  process.exit(1)
}

const root = resolve(fileURLToPath(import.meta.url), '../..')
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } })
const profile = mkdtempSync(join(tmpdir(), 'p2-chrome-'))

try {
  await server.listen()
  const url = server.resolvedUrls.local[0].replace(/\/$/, '') + path
  await run(chrome, [
    '--headless=new',
    '--disable-gpu',
    `--user-data-dir=${profile}`,
    `--window-size=${size}`,
    `--virtual-time-budget=${wait}`,
    `--screenshot=${output}`,
    url,
  ])
  console.log(`Screenshot saved: ${output}`)
} finally {
  await server.close()
  rmSync(profile, { recursive: true, force: true })
}
