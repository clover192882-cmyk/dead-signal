import { BoxGeometry, CanvasTexture, Group, Mesh, NearestFilter, SRGBColorSpace } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createPropMaterial } from '../material/propMaterial.js'
import { asset } from './assetUrl.js'

// All chests share one small atlas (side, top, bottom, latch gold), one material and two
// geometries, so a chest costs two draw calls (the shell and the lid) instead of thirteen.
const TILE = 16
const canvas = document.createElement('canvas')
canvas.width = TILE * 4
canvas.height = TILE
const context = canvas.getContext('2d')
context.fillStyle = '#c19538'
context.fillRect(TILE * 3, 0, TILE, TILE)
const atlas = new CanvasTexture(canvas)
atlas.magFilter = NearestFilter
atlas.minFilter = NearestFilter
atlas.generateMipmaps = false
atlas.colorSpace = SRGBColorSpace
;['chest-side', 'chest-top', 'chest-bottom'].forEach((name, i) => {
  const image = new Image()
  image.onload = () => {
    context.drawImage(image, i * TILE, 0)
    atlas.needsUpdate = true
  }
  image.src = asset(`textures/block/${name}.png`)
})
const material = createPropMaterial({ map: atlas })

// A box whose six faces (+x, -x, +y, -y, +z, -z) each sample one tile of the atlas.
function box(w, h, d, faceTiles, x, y, z) {
  const geometry = new BoxGeometry(w, h, d)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setX(i, (faceTiles[Math.floor(i / 4)] + uv.getX(i)) / 4)
  return geometry.translate(x, y, z)
}
const SIDES = [0, 0, 1, 2, 0, 0]
const shellGeometry = mergeGeometries([
  box(0.9, 0.52, 0.72, SIDES, 0, 0.26, 0),
  box(0.14, 0.16, 0.045, [3, 3, 3, 3, 3, 3], 0, 0.48, 0.385), // latch
])
const lidGeometry = box(0.9, 0.2, 0.72, SIDES, 0, 0.1, 0.34)

// A voxel-style wooden chest with a separately hinged, animated lid.
export function createChest() {
  const group = new Group()
  const shell = new Mesh(shellGeometry, material)
  shell.userData.sharedVehicleAsset = true // shared geometry: never disposed with the chunk
  group.add(shell)

  const hinge = new Group()
  hinge.position.set(0, 0.52, -0.34)
  group.add(hinge)
  const lid = new Mesh(lidGeometry, material)
  lid.userData.sharedVehicleAsset = true
  hinge.add(lid)

  const chest = {
    group,
    opened: false,
    targetAngle: 0,
    toggle() {
      this.opened = !this.opened
      this.targetAngle = this.opened ? -Math.PI * 0.48 : 0
    },
    update(dt) {
      const amount = Math.min(1, dt * 10)
      hinge.rotation.x += (this.targetAngle - hinge.rotation.x) * amount
    },
  }
  group.userData.chestInstance = chest
  return chest
}
