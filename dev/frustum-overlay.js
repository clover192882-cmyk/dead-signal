// Debug view for frustum and occlusion culling.
//
// DEV TOOL ONLY. It is injected into the running game tab by dev/frustum-view.mjs and is
// never imported by the game. Reloading the page removes it completely.
//
// It draws a second view into a corner of the canvas, seen from outside the player:
//   - the real terrain with every chunk drawn, so you can see what the main camera skips
//   - each chunk boxed and tinted by what the main camera did with it:
//       green  drawn
//       red    skipped by frustum culling (outside the camera's view)
//       amber  skipped by occlusion culling (hidden behind other chunks)
//   - the main camera's view frustum as a light-blue wireframe pyramid (cut off at FRUSTUM_DRAW_FAR)
//   - a white cone at the player's feet, pointing the way they face
//
// It also predicts how many draw calls the main camera should have made, using the same
// frustum test Three.js uses, and compares that with the real count from renderer.info.
// When the two match, the colours are what the renderer really did.
//
// The extra view costs a few draw calls per chunk, so ignore FPS numbers while it is on.
// The profiler overlay is not affected: the real counters are restored after each frame.
(async () => {
  if (window.__frustumView) window.__frustumView.uninstall()

  const renderer = window.__renderer
  const main = window.__camera
  const world = window.__world
  const player = window.__player
  if (!renderer || !main || !world || !player) {
    throw new Error('Missing game handles (__renderer, __camera, __world, __player). They are set in src/main.js.')
  }

  // Use the same copy of three.js the game uses, so the objects work with its renderer.
  const source = await (await fetch('/src/scripts/renderer.js')).text()
  const url = source.match(/from\s+["']([^"']*three[^"']*)["']/)?.[1]
  if (!url) throw new Error('Could not find the three.js import in /src/scripts/renderer.js')
  const T = await import(url)

  const scene = world.scene
  const VIEWS = ['top', 'behind', 'right']
  const COLORS = { drawn: 0x3ddc84, culled: 0xff5252, occluded: 0xffb300 }
  const CSS = { drawn: '#3ddc84', culled: '#ff5252', occluded: '#ffb300' }
  const FRUSTUM_DRAW_FAR = 150
  const INSET_WIDTH = 560
  const INSET_HEIGHT = 350
  const MARGIN = 10

  const state = { view: 'top', frame: 0, report: null, error: null }

  // The second view's own scene: chunk boxes, the frustum pyramid and the player marker.
  const dbg = new T.Scene()
  const boxGeometry = new T.BoxGeometry(1, 1, 1)
  const edgeGeometry = new T.EdgesGeometry(boxGeometry)
  const fillMaterials = {}
  const lineMaterials = {}
  for (const [kind, color] of Object.entries(COLORS)) {
    fillMaterials[kind] = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false })
    lineMaterials[kind] = new T.LineBasicMaterial({ color })
  }
  const boxes = new Map() // chunk mesh -> { fill, edges }

  function boxFor(mesh) {
    let box = boxes.get(mesh)
    if (box) return box
    const bounds = new T.Box3().setFromBufferAttribute(mesh.geometry.attributes.position)
    const size = bounds.getSize(new T.Vector3())
    const center = bounds.getCenter(new T.Vector3())
    box = { fill: new T.Mesh(boxGeometry, fillMaterials.drawn), edges: new T.LineSegments(edgeGeometry, lineMaterials.drawn) }
    for (const part of [box.fill, box.edges]) {
      part.position.copy(center)
      part.scale.copy(size)
      dbg.add(part)
    }
    boxes.set(mesh, box)
    return box
  }

  // The main camera's frustum, drawn as a pyramid that stops at FRUSTUM_DRAW_FAR.
  const frustumCamera = new T.PerspectiveCamera(main.fov, main.aspect, main.near, FRUSTUM_DRAW_FAR)
  const helper = new T.CameraHelper(frustumCamera)
  helper.material.depthTest = false
  helper.frustumCulled = false
  { const blue = new T.Color(0x4fc3f7); helper.setColors(blue, blue, blue, blue, blue) } // light blue, so it is not mistaken for the amber "occluded" chunks
  helper.renderOrder = 10
  dbg.add(helper)

  const coneGeometry = new T.ConeGeometry(1.6, 5, 12)
  const coneMaterial = new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false })
  const marker = new T.Mesh(coneGeometry, coneMaterial)
  marker.renderOrder = 11
  marker.frustumCulled = false
  dbg.add(marker)

  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 1, 600)
  const persp = new T.PerspectiveCamera(60, 1, 0.5, 800)
  const DEBUG_BACKGROUND = new T.Color(0x14181c)

  // Frame for the second view, relative to where the player stands and faces.
  function placeCamera(aspect) {
    const p = player.position
    const fx = -Math.sin(player.yaw)
    const fz = -Math.cos(player.yaw)
    if (state.view === 'top') {
      // Straight down, with "up" on screen being the way the player faces.
      const half = world.viewRadius * 16 + 12
      ortho.left = -half * aspect
      ortho.right = half * aspect
      ortho.top = half
      ortho.bottom = -half
      ortho.up.set(fx, 0, fz)
      ortho.position.set(p.x, 250, p.z)
      ortho.lookAt(p.x, 0, p.z)
      ortho.updateProjectionMatrix()
      return ortho
    }
    persp.aspect = aspect
    persp.up.set(0, 1, 0)
    if (state.view === 'behind') {
      persp.position.set(p.x - fx * 70, p.y + 55, p.z - fz * 70)
      persp.lookAt(p.x + fx * 35, p.y, p.z + fz * 35)
    } else {
      const rx = Math.cos(player.yaw)
      const rz = -Math.sin(player.yaw)
      persp.position.set(p.x + rx * 90, p.y + 60, p.z + rz * 90)
      persp.lookAt(p.x + fx * 25, p.y, p.z + fz * 25)
    }
    persp.updateProjectionMatrix()
    return persp
  }

  // Frame and text for the corner view.
  const panel = document.createElement('div')
  Object.assign(panel.style, {
    position: 'fixed',
    right: `${MARGIN}px`,
    bottom: `${MARGIN}px`,
    boxSizing: 'border-box',
    border: '2px solid rgba(255,255,255,0.7)',
    pointerEvents: 'none',
    font: '11px/1.4 monospace',
    color: '#fff',
  })
  const label = document.createElement('div')
  Object.assign(label.style, { position: 'absolute', left: '0', top: '0', padding: '4px 6px', background: 'rgba(0,0,0,0.65)', whiteSpace: 'pre' })
  panel.appendChild(label)
  document.body.appendChild(panel)

  const projScreen = new T.Matrix4()
  const frustum = new T.Frustum()
  const size2 = new T.Vector2()
  const up = new T.Vector3(0, 1, 0)
  const facing = new T.Vector3()

  const originalRender = renderer.render
  const hadOwnRender = Object.prototype.hasOwnProperty.call(renderer, 'render')

  function overlayFrame() {
    const info = renderer.info.render
    const actualCalls = info.calls
    state.frame++

    // 1. What did the main camera do with each chunk? (the frame has just been drawn)
    projScreen.multiplyMatrices(main.projectionMatrix, main.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projScreen)
    const counts = { drawn: 0, culled: 0, occluded: 0 }
    let empty = 0
    for (const [mesh, box] of boxes) {
      if (mesh.parent !== scene) {
        dbg.remove(box.fill, box.edges)
        boxes.delete(mesh)
      }
    }
    for (const mesh of world.chunks.values()) {
      if (mesh.geometry.attributes.position.count === 0) {
        empty++
        continue
      }
      const kind = !mesh.visible ? 'occluded' : mesh.frustumCulled && !frustum.intersectsObject(mesh) ? 'culled' : 'drawn'
      counts[kind]++
      const box = boxFor(mesh)
      box.fill.material = fillMaterials[kind]
      box.edges.material = lineMaterials[kind]
    }

    // 2. How many draw calls should that have made? Same test Three.js uses for every mesh.
    let predicted = 0
    scene.traverse((object) => {
      if (!object.isMesh) return
      for (let o = object; o; o = o.parent) if (!o.visible) return
      if (object.frustumCulled && !frustum.intersectsObject(object)) return
      predicted++
    })

    state.report = {
      view: state.view,
      chunksLoaded: world.chunks.size,
      ...counts,
      emptyChunks: empty,
      predictedDrawCalls: predicted,
      actualDrawCalls: actualCalls,
      match: predicted === actualCalls,
      frustumCulling: world.options.frustumCulling,
      occlusionCulling: world.options.occlusionCulling,
    }

    // 3. Update the frustum pyramid and the player marker.
    if (frustumCamera.fov !== main.fov || frustumCamera.aspect !== main.aspect) {
      frustumCamera.fov = main.fov
      frustumCamera.aspect = main.aspect
    }
    frustumCamera.position.copy(main.position)
    frustumCamera.quaternion.copy(main.quaternion)
    frustumCamera.updateProjectionMatrix()
    frustumCamera.updateMatrixWorld(true)
    helper.update()
    facing.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw))
    marker.quaternion.setFromUnitVectors(up, facing)
    marker.position.set(player.position.x, player.position.y + 1, player.position.z)

    // 4. Draw the second view into the corner, then put everything back exactly as it was.
    renderer.getSize(size2)
    const width = Math.min(INSET_WIDTH, size2.x * 0.5)
    const height = (width * INSET_HEIGHT) / INSET_WIDTH
    panel.style.width = `${width}px`
    panel.style.height = `${height}px`
    const x = size2.x - width - MARGIN
    const y = MARGIN

    const saved = {
      viewport: renderer.getViewport(new T.Vector4()),
      scissor: renderer.getScissor(new T.Vector4()),
      scissorTest: renderer.getScissorTest(),
      autoClear: renderer.autoClear,
      background: scene.background,
      info: { ...info },
    }
    const changed = []
    for (const mesh of world.chunks.values()) {
      changed.push([mesh, mesh.visible, mesh.frustumCulled])
      mesh.visible = true // show every chunk, including the ones the main camera skipped
      mesh.frustumCulled = false
    }
    try {
      renderer.setViewport(x, y, width, height)
      renderer.setScissor(x, y, width, height)
      renderer.setScissorTest(true)
      scene.background = DEBUG_BACKGROUND
      const camera = placeCamera(width / height)
      renderer.autoClear = true
      originalRender.call(renderer, scene, camera)
      renderer.autoClear = false
      originalRender.call(renderer, dbg, camera)
    } finally {
      renderer.setViewport(saved.viewport)
      renderer.setScissor(saved.scissor)
      renderer.setScissorTest(saved.scissorTest)
      renderer.autoClear = saved.autoClear
      scene.background = saved.background
      Object.assign(info, saved.info)
      for (const [mesh, visible, frustumCulled] of changed) {
        mesh.visible = visible
        mesh.frustumCulled = frustumCulled
      }
    }

    if (state.frame % 10 === 1) {
      const r = state.report
      const swatch = (kind) => `<span style="color:${CSS[kind]}">&#9632;</span>`
      label.innerHTML =
        `view: ${state.view}${state.view === 'top' ? ' (up = the way you face)' : ''}\n` +
        `${swatch('drawn')} drawn ${r.drawn}   ${swatch('culled')} frustum-culled ${r.culled}   ${swatch('occluded')} occluded ${r.occluded}\n` +
        `draw calls: predicted ${r.predictedDrawCalls}, actual ${r.actualDrawCalls}  ${r.match ? 'OK' : 'MISMATCH'}`
    }
  }

  // Run the extra view after every frame the game draws with the main camera.
  renderer.render = function (s, c) {
    originalRender.call(this, s, c)
    if (s !== scene || c !== main) return
    try {
      overlayFrame()
    } catch (error) {
      state.error = String(error && error.stack ? error.stack : error)
      console.error('frustum-overlay stopped:', error)
      api.uninstall()
    }
  }

  const api = {
    setView(name) {
      if (!VIEWS.includes(name)) throw new Error(`Unknown view "${name}". Use one of: ${VIEWS.join(', ')}`)
      state.view = name
      return name
    },
    report: () => state.report,
    error: () => state.error,
    uninstall() {
      if (hadOwnRender) renderer.render = originalRender
      else delete renderer.render
      panel.remove()
      for (const box of boxes.values()) dbg.remove(box.fill, box.edges)
      boxes.clear()
      for (const material of [...Object.values(fillMaterials), ...Object.values(lineMaterials), coneMaterial, helper.material]) material.dispose()
      for (const geometry of [boxGeometry, edgeGeometry, coneGeometry, helper.geometry]) geometry.dispose()
      delete window.__frustumView
    },
  }
  window.__frustumView = api
  return 'installed'
})()
