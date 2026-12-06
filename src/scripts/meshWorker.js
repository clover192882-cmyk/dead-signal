// Builds chunk meshes off the main thread. The terrain is a pure function of the seed, so a worker
// can generate any chunk on its own. The result buffers are transferred, not copied.
import config from '../configs/world.json'
import { meshChunk } from './mesher.js'
import { terrainBlock } from './terrain.js'

self.onmessage = ({ data: { id, cx, cz, options } }) => {
  const data = meshChunk(terrainBlock, cx, cz, config.chunkSize, config.chunkHeight, options)
  self.postMessage({ id, data }, data.parts.flatMap((part) => [part.positions.buffer, part.uvs.buffer, part.tiles.buffer, part.indices.buffer]))
}
