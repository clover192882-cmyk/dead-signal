import data from '../configs/items.json'
import worldConfig from '../configs/world.json'
import { hash2 } from './noise.js'

export const ITEMS = Object.fromEntries(data.items.map((item) => [item.id, item]))
export const ITEM_CONFIG = data

const TOTAL_WEIGHT = data.items.reduce((sum, item) => sum + item.weight, 0)

// Random loot must be deterministic like the rest of the world (never Math.random): the same chest
// holds the same things in every run. `x` and `z` identify the chest.
function pickItem(roll) {
  let target = roll * TOTAL_WEIGHT
  for (const item of data.items) {
    target -= item.weight
    if (target < 0) return item
  }
  return data.items[0]
}

// Items that are rarer have a lower weight, so katanas and rifles turn up far less often than bats.
export function rollLoot(x, z) {
  const seed = worldConfig.terrain.seed + 9100
  const { minRolls, maxRolls } = data.chestLoot
  const rolls = minRolls + Math.floor(hash2(x, z, seed) * (maxRolls - minRolls + 1))
  const loot = []
  for (let i = 0; i < rolls; i++) {
    const item = pickItem(hash2(x * 31 + i, z * 17 - i, seed + 1 + i))
    let count = 1
    if (item.lootCount) {
      const [lo, hi] = item.lootCount
      count = lo + Math.floor(hash2(x + i, z, seed + 77 + i) * (hi - lo + 1))
    } else if (item.stack > 1) {
      count = 1 + Math.floor(hash2(x, z + i, seed + 55 + i) * Math.min(2, item.stack))
    }
    const existing = loot.find((stack) => stack.id === item.id)
    if (existing && item.stack > 1) existing.count = Math.min(item.stack, existing.count + count)
    else if (!existing) loot.push({ id: item.id, count })
  }
  return loot
}

// Loot is kept here, not on the chest object, because chest objects are thrown away when their
// chunk unloads. Taking an item must stay taken after walking away and coming back.
const lootStore = new Map()
export function lootFor(chestId) {
  if (!lootStore.has(chestId)) {
    const [x, z] = chestId.replace('chest:', '').split(',').map(Number)
    lootStore.set(chestId, rollLoot(x, z))
  }
  return lootStore.get(chestId)
}

// For local saves. Only chests that were opened are in the store; the rest are rolled again from
// the seed, so a save holds exactly what the player changed. Maps chestId -> [{ id, count }].
export function exportLoot() {
  return Object.fromEntries([...lootStore].map(([id, stacks]) => [id, stacks.map((stack) => ({ ...stack }))]))
}

// Replaces the store with saved data. Stacks naming an item that no longer exists are dropped, so an
// old save cannot put an unknown item in the bag.
export function importLoot(data) {
  lootStore.clear()
  for (const [id, stacks] of Object.entries(data ?? {})) {
    lootStore.set(id, (stacks ?? []).filter((stack) => ITEMS[stack?.id] && stack.count > 0).map((stack) => ({ id: stack.id, count: stack.count })))
  }
}
