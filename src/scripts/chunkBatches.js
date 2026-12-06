import { BatchedMesh, BufferAttribute, BufferGeometry } from 'three'

// All chunks of one material live in a single BatchedMesh, one entry per chunk, so the whole
// terrain is drawn with one multi-draw call per material instead of one call per chunk. The
// vertices are already in world coordinates, so every entry keeps the identity matrix.
// Frustum culling is done per entry by the BatchedMesh itself (perObjectFrustumCulled), and a
// chunk hidden by occlusion culling is switched off with setVisibleAt.
//
// The batch has a fixed size, which grows when needed (see reserve).

export class ChunkBatch {
  constructor(scene, material, { maxInstances = 1024, vertices, indices }) {
    this.vertexCapacity = Math.max(vertices, 70000) // above 65535, so the index buffer is 32-bit
    this.indexCapacity = indices
    this.mesh = new BatchedMesh(maxInstances, this.vertexCapacity, this.indexCapacity, material)
    this.mesh.frustumCulled = false // the batch has no useful bounds; entries are culled one by one
    this.mesh.matrixAutoUpdate = false
    scene.add(this.mesh)
  }

  setFrustumCulling(enabled) {
    this.mesh.perObjectFrustumCulled = enabled
  }

  // Adds one chunk's vertices. Returns a handle for setVisible / remove.
  add({ positions, uvs, tiles, indices }) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
    geometry.setAttribute('tile', new BufferAttribute(tiles, 1))
    geometry.setIndex(new BufferAttribute(indices, 1))
    geometry.computeBoundingSphere() // used for the per-entry frustum test
    this.reserve(positions.length / 3, indices.length)
    const geometryId = this.mesh.addGeometry(geometry)
    const instanceId = this.mesh.addInstance(geometryId)
    return { geometryId, instanceId }
  }

  remove(handle) {
    this.mesh.deleteGeometry(handle.geometryId) // also removes the entry that uses it
  }

  setVisible(handle, visible) {
    this.mesh.setVisibleAt(handle.instanceId, visible)
  }

  // Makes room for one more chunk. Space freed by unloaded chunks is only reused after optimize()
  // (compaction), so compact when the tail is used up, and grow if what is left after that is under
  // 30%, so a nearly full batch does not compact again on every chunk load.
  reserve(vertices, indices) {
    const { mesh } = this
    if (mesh.unusedVertexCount >= vertices && mesh.unusedIndexCount >= indices) return
    mesh.optimize()
    const usedVertices = this.vertexCapacity - mesh.unusedVertexCount
    const usedIndices = this.indexCapacity - mesh.unusedIndexCount
    const wantVertices = Math.ceil((usedVertices + vertices) * 1.3)
    const wantIndices = Math.ceil((usedIndices + indices) * 1.3)
    if (wantVertices <= this.vertexCapacity && wantIndices <= this.indexCapacity) return
    this.vertexCapacity = Math.max(this.vertexCapacity, wantVertices)
    this.indexCapacity = Math.max(this.indexCapacity, wantIndices)
    mesh.setGeometrySize(this.vertexCapacity, this.indexCapacity)
  }
}

// One loaded chunk: a handle into each batch it has geometry in. `visible` switches all of them.
export class Chunk {
  constructor(batches, handles) {
    this.batches = batches
    this.handles = handles // one per batch, null where the chunk has nothing for that material
    this.userData = {}
    this._visible = true
  }

  get visible() {
    return this._visible
  }

  set visible(value) {
    if (value === this._visible) return
    this._visible = value
    this.handles.forEach((handle, i) => { if (handle) this.batches[i].setVisible(handle, value) })
  }

  dispose() {
    this.handles.forEach((handle, i) => { if (handle) this.batches[i].remove(handle) })
  }
}
