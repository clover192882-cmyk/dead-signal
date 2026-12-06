import { ITEMS } from './items.js'
import { asset } from './assetUrl.js'

// Inventory icons are 32x32 PNG files in public/textures/icon/, one per item id. They are drawn by
// dev/icon-generator.js and saved with `node dev/make-item-icons.mjs`; edit and rerun that to change
// them. Show them with image-rendering: pixelated.
export function itemIcon(id) {
  return ITEMS[id] ? asset(`textures/icon/${id}.png`) : null
}
