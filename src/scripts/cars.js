import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Box3, Vector3 } from 'three'
import { asset } from './assetUrl.js'
import { createPropMaterial } from '../material/propMaterial.js'

const loader = new GLTFLoader()
// One lit material for every car (see material/propMaterial.js): the paint is in the vertex colors.
const carMaterial = createPropMaterial({ vertexColors: true })

// All generated variants are loaded once and then cloned by streamed chunks.
// Vertex colors carry the paint and trim, so the models fit the game's unlit style.
export async function loadCarModels() {
  const response = await fetch(asset('models/vehicles/manifest.json'))
  if (!response.ok) throw new Error('Could not load vehicle model manifest')
  const { variants } = await response.json()
  return Promise.all(variants.map(async ({ file, style }) => {
    const gltf = await loader.loadAsync(asset(`models/vehicles/${file}`))
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return
      object.material = carMaterial
      object.userData.sharedVehicleAsset = true
    })
    gltf.scene.traverse((object) => { if (object.isMesh) gltf.scene.userData.mesh ??= object })
    gltf.scene.userData.style = style
    // The collision box is the model's own bounding box (the models are centred on x and z, with
    // their wheels at y = 0), so what you bump into is exactly what you see.
    const box = new Box3().setFromObject(gltf.scene)
    const size = box.getSize(new Vector3())
    gltf.scene.userData.size = { width: size.x, height: size.y, depth: size.z, minY: box.min.y }
    return gltf.scene
  }))
}
