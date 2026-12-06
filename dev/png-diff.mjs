// Compares two PNG screenshots pixel by pixel.
//
// Usage: node dev/png-diff.mjs a.png b.png [diff-output.png]
//
// Prints how many pixels differ, the biggest colour difference, and the bounding
// box of the differences. With a third argument it also writes a diff image
// (differing pixels in red on a dimmed copy of the first image).
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync, inflateSync } from 'node:zlib'

export function decodePng(buffer) {
  let offset = 8
  let width = 0
  let height = 0
  let channels = 0
  const idat = []
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || ![2, 6].includes(data[9]) || data[12] !== 0) throw new Error('Unsupported PNG (need 8-bit RGB/RGBA, not interlaced)')
      channels = data[9] === 6 ? 4 : 3
    } else if (type === 'IDAT') idat.push(data)
    offset += length + 12
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(width * height * 4, 255)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0
      const b = prev[i]
      const c = i >= channels ? prev[i - channels] : 0
      let add = 0
      if (filter === 1) add = a
      else if (filter === 2) add = b
      else if (filter === 3) add = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = (line[i] + add) & 255
    }
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < channels; k++) pixels[(y * width + x) * 4 + k] = line[x * channels + k]
    }
    prev = line
  }
  return { width, height, pixels }
}

function encodePng({ width, height, pixels }) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

export function diffPngs(fileA, fileB, outputPath) {
  const a = decodePng(readFileSync(fileA))
  const b = decodePng(readFileSync(fileB))
  if (a.width !== b.width || a.height !== b.height) throw new Error(`Size differs: ${a.width}x${a.height} vs ${b.width}x${b.height}`)
  let count = 0
  let max = 0
  let [x0, y0, x1, y1] = [a.width, a.height, -1, -1]
  const out = Buffer.from(a.pixels)
  for (let i = 0; i < a.width * a.height; i++) {
    let d = 0
    for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a.pixels[i * 4 + k] - b.pixels[i * 4 + k]))
    if (d > 0) {
      count++
      max = Math.max(max, d)
      const x = i % a.width
      const y = Math.floor(i / a.width)
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
      out.set([255, 0, 0, 255], i * 4)
    } else {
      for (let k = 0; k < 3; k++) out[i * 4 + k] = a.pixels[i * 4 + k] >> 2
    }
  }
  if (outputPath) writeFileSync(outputPath, encodePng({ width: a.width, height: a.height, pixels: out }))
  return { total: a.width * a.height, differing: count, maxDifference: max, box: count ? [x0, y0, x1, y1] : null }
}

if (process.argv[1]?.endsWith('png-diff.mjs')) {
  const [fileA, fileB, output] = process.argv.slice(2)
  if (!fileA || !fileB) {
    console.error('Usage: node dev/png-diff.mjs a.png b.png [diff-output.png]')
    process.exit(1)
  }
  console.log(JSON.stringify(diffPngs(fileA, fileB, output)))
}
