// Block registry. Texture names are paths under public/textures/ without ".png",
// following docs/structure.md (<block>.png, or <block>-top / -side / -bottom).
export const AIR = 0
export const GRASS = 1
export const DIRT = 2
export const LOG = 3
export const LEAVES = 4
export const STONE = 5
export const SAND = 6
export const WATER = 7
export const SHORT_GRASS = 8
export const TALL_GRASS = 9
export const ROAD = 10
export const CONCRETE = 11
export const PLANKS = 12
export const ROOF = 13
export const GLASS = 14
export const BOARDS = 15
export const FLOOR = 16
export const SIGN = 17
export const BRICK = 18
export const METAL = 19
export const STUCCO = 20
export const DARK_CONCRETE = 21
export const TIMBER = 22
export const RUST_ROOF = 23
export const TILE_ROOF = 24
export const SCHOOL_BRICK = 25
export const HOSPITAL_PANEL = 26
export const INDUSTRIAL_WALL = 27
export const HOSPITAL_SIGN = 28
export const SCHOOL_SIGN = 29
export const SIDEWALK = 30
export const ROAD_LINE = 31
export const ROAD_CRACKED = 32
export const RUBBLE = 33
export const CRATE = 34
export const SHELF = 35
export const MATTRESS = 36
export const GRAFFITI = 37
export const LAMP_POST = 38
export const LAMP_HEAD = 39
export const DUMPSTER = 40
export const LOADING_DOOR = 41
export const ROOF_STAIR_UP = 42
export const ROOF_STAIR_DOWN = 43
export const SCHOOL_FIELD_LINE = 44
export const CHURCH_STONE = 45
export const STAINED_GLASS = 46
export const AWNING = 47
export const PLAZA = 48
export const FUEL_SIGN = 49
export const MARKET_SIGN = 50

// How a block is drawn and how the player interacts with it:
//   cube (default): a normal block with six faces
//   plant:          two crossing flat quads (grass), see-through, no collision
//   liquid:         a cube with the water textures; hides the faces it touches (water against
//                   water), you can walk into it, and it does not block the view
//   stair:          lower half-block plus a raised back half, oriented for roof slopes
//   cutout:         the texture has fully transparent pixels (leaves, grass, glass), so it is drawn with
//                   a shader that discards them. Every other block uses a shader without that test,
//                   which lets the GPU reject hidden surfaces early (about 40% less fill cost).
//                   Only set this when the texture really has transparent pixels.
export const BLOCKS = {
  [GRASS]: { top: 'block/grass-top', side: 'block/grass-side', bottom: 'block/grass-bottom' },
  [DIRT]: { top: 'block/dirt', side: 'block/dirt', bottom: 'block/dirt' },
  [LOG]: { top: 'block/log-top', side: 'block/log-side', bottom: 'block/log-bottom' },
  // Transparent blocks have see-through gaps, so faces behind them stay visible.
  [LEAVES]: { top: 'block/leaves', side: 'block/leaves', bottom: 'block/leaves', transparent: true, cutout: true },
  [STONE]: { top: 'block/stone', side: 'block/stone', bottom: 'block/stone' },
  [SAND]: { top: 'block/sand', side: 'block/sand', bottom: 'block/sand' },
  // Water uses water-still for the top and bottom and water-flow for the sides.
  [WATER]: { top: 'block/water-still', side: 'block/water-flow', bottom: 'block/water-still', transparent: true, liquid: true },
  [SHORT_GRASS]: { top: 'block/short-grass', side: 'block/short-grass', bottom: 'block/short-grass', transparent: true, plant: true, cutout: true },
  [TALL_GRASS]: { top: 'block/tall-grass', side: 'block/tall-grass', bottom: 'block/tall-grass', transparent: true, plant: true, cutout: true },
  [ROAD]: { top: 'block/road-top', side: 'block/road-side', bottom: 'block/road-bottom' },
  [CONCRETE]: { top: 'block/concrete', side: 'block/concrete', bottom: 'block/concrete' },
  [PLANKS]: { top: 'block/planks-top', side: 'block/planks-side', bottom: 'block/planks-top' },
  [ROOF]: { top: 'block/roof-top', side: 'block/roof-side', bottom: 'block/roof-side' },
  [GLASS]: { top: 'block/glass', side: 'block/glass', bottom: 'block/glass', transparent: true, cutout: true },
  [BOARDS]: { top: 'block/boards', side: 'block/boards', bottom: 'block/boards' },
  [FLOOR]: { top: 'block/floor-top', side: 'block/floor-side', bottom: 'block/floor-top' },
  [SIGN]: { top: 'block/sign', side: 'block/sign', bottom: 'block/sign' },
  [BRICK]: { top: 'block/building-brick', side: 'block/building-brick', bottom: 'block/building-brick' },
  [METAL]: { top: 'block/building-metal', side: 'block/building-metal', bottom: 'block/building-metal' },
  [STUCCO]: { top: 'block/building-stucco', side: 'block/building-stucco', bottom: 'block/building-stucco' },
  [DARK_CONCRETE]: { top: 'block/building-concrete-dark', side: 'block/building-concrete-dark', bottom: 'block/building-concrete-dark' },
  [TIMBER]: { top: 'block/building-timber-top', side: 'block/building-timber-side', bottom: 'block/building-timber-top' },
  [RUST_ROOF]: { top: 'block/building-roof-rust-top', side: 'block/building-roof-rust-side', bottom: 'block/building-roof-rust-side' },
  [TILE_ROOF]: { top: 'block/building-roof-tile-top', side: 'block/building-roof-tile-side', bottom: 'block/building-roof-tile-side' },
  [SCHOOL_BRICK]: { top: 'block/building-school-brick', side: 'block/building-school-brick', bottom: 'block/building-school-brick' },
  [HOSPITAL_PANEL]: { top: 'block/building-hospital-panel', side: 'block/building-hospital-panel', bottom: 'block/building-hospital-panel' },
  [INDUSTRIAL_WALL]: { top: 'block/building-industrial-wall', side: 'block/building-industrial-wall', bottom: 'block/building-industrial-wall' },
  [HOSPITAL_SIGN]: { top: 'block/building-hospital-sign', side: 'block/building-hospital-sign', bottom: 'block/building-hospital-sign' },
  [SCHOOL_SIGN]: { top: 'block/building-school-sign', side: 'block/building-school-sign', bottom: 'block/building-school-sign' },
  [SIDEWALK]: { top: 'block/sidewalk', side: 'block/sidewalk', bottom: 'block/sidewalk' },
  [ROAD_LINE]: { top: 'block/road-line', side: 'block/road-side', bottom: 'block/road-bottom' },
  [ROAD_CRACKED]: { top: 'block/road-cracked', side: 'block/road-side', bottom: 'block/road-bottom' },
  [RUBBLE]: { top: 'block/rubble', side: 'block/rubble', bottom: 'block/rubble' },
  [CRATE]: { top: 'block/crate', side: 'block/crate', bottom: 'block/crate' },
  [SHELF]: { top: 'block/shelf-top', side: 'block/shelf-side', bottom: 'block/shelf-top' },
  [MATTRESS]: { top: 'block/mattress', side: 'block/mattress', bottom: 'block/mattress' },
  [GRAFFITI]: { top: 'block/graffiti', side: 'block/graffiti', bottom: 'block/graffiti' },
  [LAMP_POST]: { top: 'block/lamp-post', side: 'block/lamp-post', bottom: 'block/lamp-post' },
  [LAMP_HEAD]: { top: 'block/lamp-head', side: 'block/lamp-head', bottom: 'block/lamp-head' },
  [DUMPSTER]: { top: 'block/dumpster', side: 'block/dumpster', bottom: 'block/dumpster' },
  [LOADING_DOOR]: { top: 'block/building-loading-door', side: 'block/building-loading-door', bottom: 'block/building-loading-door' },
  [ROOF_STAIR_UP]: { top: 'block/building-roof-tile-top', side: 'block/building-roof-tile-side', bottom: 'block/building-roof-tile-side', shape: 'stair-up', transparent: true },
  [ROOF_STAIR_DOWN]: { top: 'block/building-roof-tile-top', side: 'block/building-roof-tile-side', bottom: 'block/building-roof-tile-side', shape: 'stair-down', transparent: true },
  [CHURCH_STONE]: { top: 'block/building-church-stone', side: 'block/building-church-stone', bottom: 'block/building-church-stone' },
  [STAINED_GLASS]: { top: 'block/building-stained-glass', side: 'block/building-stained-glass', bottom: 'block/building-stained-glass', transparent: true },
  [AWNING]: { top: 'block/building-awning', side: 'block/building-awning', bottom: 'block/building-awning' },
  [PLAZA]: { top: 'block/building-plaza', side: 'block/building-plaza', bottom: 'block/building-plaza' },
  [FUEL_SIGN]: { top: 'block/building-fuel-sign', side: 'block/building-fuel-sign', bottom: 'block/building-fuel-sign' },
  [MARKET_SIGN]: { top: 'block/building-market-sign', side: 'block/building-market-sign', bottom: 'block/building-market-sign' },
  [SCHOOL_FIELD_LINE]: { top: 'block/school-field-line', side: 'block/grass-side', bottom: 'block/grass-bottom' },
}

// Does the block stop the player? Plants and water do not, so you walk through them.
export const isSolid = (id) => id !== AIR && !BLOCKS[id].plant && !BLOCKS[id].liquid
export const isTransparent = (id) => id === AIR || BLOCKS[id].transparent === true
export const isPlant = (id) => id !== AIR && BLOCKS[id].plant === true
export const isLiquid = (id) => id !== AIR && BLOCKS[id].liquid === true
export const isCutout = (id) => id !== AIR && BLOCKS[id].cutout === true
export const isShaped = (id) => id !== AIR && BLOCKS[id].shape !== undefined
export const blockShape = (id) => BLOCKS[id]?.shape

// Unique texture names, in a stable order. The index is the atlas tile number.
export const TEXTURE_NAMES = [
  ...new Set(Object.values(BLOCKS).flatMap((b) => [b.top, b.side, b.bottom])),
]

const tileOf = (name) => TEXTURE_NAMES.indexOf(name)

// Atlas tile for a block face. Face 0..5 = +x, -x, +y, -y, +z, -z.
export function faceTile(id, face) {
  const block = BLOCKS[id]
  const name = face === 2 ? block.top : face === 3 ? block.bottom : block.side
  return tileOf(name)
}
