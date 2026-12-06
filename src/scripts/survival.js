import { ITEM_CONFIG } from './items.js'

const { max, start, decayPerSecond, starvingDamagePerSecond } = ITEM_CONFIG.stats

// The player's condition: health, hunger, hydration and sanity (all 0..max).
// Hunger and hydration drain over time; when either is empty, health drains too.
export class Survival {
  constructor() {
    this.max = max
    this.reset()
  }

  reset() {
    Object.assign(this, start)
    this.dead = false
  }

  update(dt) {
    if (this.dead) return
    for (const [stat, rate] of Object.entries(decayPerSecond)) this[stat] = Math.max(0, this[stat] - rate * dt)
    if (this.hunger <= 0 || this.hydration <= 0) this.damage(starvingDamagePerSecond * dt)
  }

  damage(amount) {
    if (this.dead) return
    this.health = Math.max(0, this.health - amount)
    if (this.health <= 0) this.dead = true
  }

  // Applies a consumable's effects, e.g. { health: 60 }.
  apply(effects) {
    for (const [stat, amount] of Object.entries(effects)) this[stat] = Math.min(max, this[stat] + amount)
  }
}
