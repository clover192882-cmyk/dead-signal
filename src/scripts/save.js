import Dexie from 'dexie'
import worldConfig from '../configs/world.json'
import saveConfig from '../configs/save.json'
import { exportLoot, importLoot } from './items.js'

const db = new Dexie(saveConfig.databaseName)
db.version(1).stores({ saves: 'id' }) // one row, id 'run': the run in progress

const ROW = 'run'

// Saves the run in progress to IndexedDB so the player can quit and continue later.
// What is saved: where the player is, health and the other meters, the bag and hotbar, the rescue
// countdown, chest contents, which zombies are dead and how much ammo is in each gun.
// Not saved: live zombies (the world respawns them from a hash of the cell) and the terrain
// (generated from the seed). A save made with a different seed is ignored.
// The save is deleted when the run ends (death or rescue), so "continue" never loads a finished run.
export class GameSave {
  constructor({ player, survival, inventory, rescue, zombies, combat }) {
    Object.assign(this, { player, survival, inventory, rescue, zombies, combat })
    this.sinceSave = 0
    this.loaded = false
    this.active = false // saving is off until the player has chosen Continue or New Game (menu.js)
  }

  // A short description of the saved run for the menu, or null when there is nothing to continue.
  async peek() {
    try {
      const data = await db.saves.get(ROW)
      if (!data || data.version !== 1 || data.seed !== worldConfig.terrain.seed) return null
      return { savedAt: data.savedAt, phase: data.rescue?.phase ?? 'survive', remaining: data.rescue?.remaining ?? 0 }
    } catch {
      return null
    }
  }

  snapshot() {
    const { player, survival, inventory, rescue, zombies, combat } = this
    return {
      id: ROW,
      version: 1,
      seed: worldConfig.terrain.seed,
      savedAt: Date.now(),
      player: {
        position: player.position.toArray(),
        yaw: player.yaw,
        pitch: player.pitch,
      },
      survival: {
        health: survival.health,
        hunger: survival.hunger,
        hydration: survival.hydration,
        sanity: survival.sanity,
      },
      inventory: { slots: inventory.slots.map((slot) => slot && { ...slot }), selected: inventory.selected },
      rescue: rescue.state(),
      loot: exportLoot(),
      killed: [...zombies.killed],
      kills: zombies.kills,
      mags: { ...combat.mags },
    }
  }

  // Writes the current state. Skipped once the run is over.
  async save() {
    if (!this.active || this.survival.dead || this.rescue.over) return
    try {
      await db.saves.put(this.snapshot())
    } catch (error) {
      console.warn('Could not save the game', error)
    }
  }

  // Deletes the saved run (call when the run ends or a new one starts).
  async clear() {
    try {
      await db.saves.delete(ROW)
    } catch (error) {
      console.warn('Could not clear the save', error)
    }
  }

  // Applies a saved run, if there is one. Returns true when the game was restored.
  async load() {
    let data
    try {
      data = await db.saves.get(ROW)
    } catch (error) {
      console.warn('Could not read the save', error)
    }
    if (!data || data.version !== 1 || data.seed !== worldConfig.terrain.seed) return false

    const { player, survival, inventory, rescue, zombies, combat } = this
    player.position.fromArray(data.player.position)
    player.velocity.set(0, 0, 0)
    player.yaw = data.player.yaw
    player.pitch = data.player.pitch
    player.stopMotion()

    Object.assign(survival, data.survival)
    survival.dead = false

    importLoot(data.loot)
    inventory.slots = data.inventory.slots.map((slot) => slot && { ...slot })
    inventory.selected = data.inventory.selected
    inventory.changed()

    rescue.restore(data.rescue)

    zombies.killed = new Set(data.killed)
    zombies.kills = data.kills ?? 0
    combat.mags = { ...data.mags }
    combat.sync()

    this.loaded = true
    return true
  }

  // Call every frame: saves every `autosaveSeconds`, and deletes the save the moment the run ends.
  update(dt) {
    if (this.survival.dead || this.rescue.over) {
      if (!this.ended) { this.ended = true; this.clear() }
      return
    }
    this.ended = false
    this.sinceSave += dt
    if (this.sinceSave >= saveConfig.autosaveSeconds) {
      this.sinceSave = 0
      this.save()
    }
  }

  // Saves when the tab is hidden or closed, so quitting keeps the latest state.
  saveOnExit() {
    const flush = () => this.save()
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
    window.addEventListener('pagehide', flush)
  }
}
