import { ITEMS, ITEM_CONFIG } from './items.js'

export const HOTBAR = ITEM_CONFIG.hotbarSlots
export const TOTAL_SLOTS = HOTBAR + ITEM_CONFIG.bagSlots

// Slots 0..HOTBAR-1 are the hotbar (the 5 boxes at the bottom of the screen); the rest are the bag.
// A slot is null or { id, count }.
export class Inventory {
  constructor() {
    this.slots = new Array(TOTAL_SLOTS).fill(null)
    this.selected = 0
    this.listeners = new Set()
  }

  onChange(fn) { this.listeners.add(fn) }
  changed() { for (const fn of this.listeners) fn() }

  // The stack in the selected hotbar slot (the held item), or null.
  get held() { return this.slots[this.selected] }
  get heldItem() { return this.held ? ITEMS[this.held.id] : null }

  select(index) {
    this.selected = (index + HOTBAR) % HOTBAR
    this.changed()
  }

  // Adds a stack, topping up existing stacks first. Returns how many did not fit.
  add(id, count) {
    const max = ITEMS[id].stack
    for (const slot of this.slots) {
      if (count <= 0) break
      if (slot && slot.id === id && slot.count < max) {
        const moved = Math.min(max - slot.count, count)
        slot.count += moved
        count -= moved
      }
    }
    for (let i = 0; i < this.slots.length && count > 0; i++) {
      if (this.slots[i]) continue
      const moved = Math.min(max, count)
      this.slots[i] = { id, count: moved }
      count -= moved
    }
    this.changed()
    return count
  }

  // Swap two slots, or merge them when they hold the same item.
  swap(a, b) {
    if (a === b) return
    const from = this.slots[a], to = this.slots[b]
    if (from && to && from.id === to.id) {
      const moved = Math.min(ITEMS[from.id].stack - to.count, from.count)
      to.count += moved
      from.count -= moved
      if (from.count <= 0) this.slots[a] = null
    } else {
      this.slots[a] = to
      this.slots[b] = from
    }
    this.changed()
  }

  // Use up one of the items in a slot.
  consume(index) {
    const slot = this.slots[index]
    if (!slot) return
    slot.count -= 1
    if (slot.count <= 0) this.slots[index] = null
    this.changed()
  }

  count(id) {
    return this.slots.reduce((sum, slot) => sum + (slot && slot.id === id ? slot.count : 0), 0)
  }
}
