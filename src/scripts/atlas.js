import { CanvasTexture, NearestFilter, SRGBColorSpace } from 'three'
import { TEXTURE_NAMES } from './blocks.js'
import { asset } from './assetUrl.js'

const TILE = 16 // block textures are 16x16
export const ATLAS_COLUMNS = 4
export const ATLAS_ROWS = Math.ceil(TEXTURE_NAMES.length / ATLAS_COLUMNS)

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Could not load texture: ${src}`))
    image.src = src
  })

// Packs every block texture into one image, so a chunk is a single draw call.
export async function loadAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_COLUMNS * TILE
  canvas.height = ATLAS_ROWS * TILE
  const context = canvas.getContext('2d')

  const images = await Promise.all(TEXTURE_NAMES.map((name) => loadImage(asset(`textures/${name}.png`))))
  images.forEach((image, i) => {
    context.drawImage(image, (i % ATLAS_COLUMNS) * TILE, Math.floor(i / ATLAS_COLUMNS) * TILE)
  })

  const texture = new CanvasTexture(canvas)
  texture.magFilter = NearestFilter // keep the pixels sharp
  texture.minFilter = NearestFilter
  texture.generateMipmaps = false
  texture.colorSpace = SRGBColorSpace
  return texture
}
