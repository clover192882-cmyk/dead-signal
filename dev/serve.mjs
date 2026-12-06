// Serves the game for the measurement tools (not part of the game).
//
//   const { url, close } = await serveGame(root, { prod: true })
//
// prod: false  the Vite dev server, file watching and hot reload switched off (a file edited by someone else
//              must not reload the page in the middle of a measurement). It also loads Vite's devtools script
//              and unminified modules, so its CPU numbers are worse than what a player gets.
// prod: true   a production build (not minified, so profiles keep readable function names) in a temp folder,
//              served by `vite preview`. This is what a player runs, so use it for any CPU or timing number.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createServer, preview } from 'vite'

export async function serveGame(root, { prod = false } = {}) {
  if (!prod) {
    const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } })
    await server.listen()
    return { url: server.resolvedUrls.local[0], close: () => server.close() }
  }
  const outDir = mkdtempSync(join(tmpdir(), 'p2-prod-'))
  await build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true, minify: false } })
  const server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { port: 0, host: '127.0.0.1' } })
  return {
    url: server.resolvedUrls.local[0],
    close: async () => {
      await new Promise((done) => { server.httpServer.close(done); server.httpServer.closeAllConnections?.() })
      rmSync(outDir, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
