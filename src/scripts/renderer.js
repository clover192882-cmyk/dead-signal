import { Color, Fog, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import player from '../configs/player.json'
import world from '../configs/world.json'
import { isMobileDevice } from './device.js'
import { createSky, horizonColour } from './sky.js'

// The clear colour and scene fog match the horizon of the sky dome (see sky.js and atmosphere.json).
const SKY_COLOR = horizonColour

export function createRenderer(container) {
  const renderer = new WebGLRenderer({ antialias: false })
  // Some browsers and devices cannot give us WebGL (it is switched off, or the graphics driver is blocked).
  // Without this check the game just stays blank, so say what is wrong instead.
  if (!renderer.getContext()) throw new Error('WebGL is not available')
  const pixelRatioCap = isMobileDevice() ? world.mobile.pixelRatio : 2
  const maxPixelRatio = Math.min(window.devicePixelRatio, pixelRatioCap)
  renderer.setPixelRatio(maxPixelRatio)
  const viewportWidth = () => container.clientWidth || window.innerWidth
  const viewportHeight = () => container.clientHeight || window.innerHeight
  let width = viewportWidth()
  let height = viewportHeight()
  renderer.setSize(width, height, false)
  container.appendChild(renderer.domElement)

  const scene = new Scene()
  scene.background = SKY_COLOR
  // Fog in the sky colour hides the edge of the loaded area. The distance follows the view radius
  // (see World.setFog), so a smaller radius never shows a hard edge.
  scene.fog = new Fog(SKY_COLOR, 60, 160)
  const sky = createSky(renderer)
  scene.add(sky.mesh)

  const camera = new PerspectiveCamera(player.fov, width / height, player.cameraNear, 500)

  window.addEventListener('resize', () => {
    const nextWidth = viewportWidth()
    const nextHeight = viewportHeight()
    if (nextWidth === width && nextHeight === height) return
    width = nextWidth
    height = nextHeight
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
  })

  return { renderer, scene, camera, maxPixelRatio, sky }
}
