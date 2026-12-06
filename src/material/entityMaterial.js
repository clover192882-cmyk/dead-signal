import { ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import entityVertexShader from '../shaders/entityVertex.glsl'
import entityFragmentShader from '../shaders/entityFragment.glsl'
import { atmosphereUniforms } from '../scripts/sky.js'

// One material (and so one shader program) per skin texture. Every character that uses the same
// skin (the player, or all the zombies of one type) shares it, so a crowd does not multiply
// shader programs. The entity shaders are for anything that is a textured model and not a block.
//
// Entities share the terrain's lighting, haze and scene fog: fog: true plus the fog uniforms let the
// shader use three's fog chunks (scene.fog), and the atmosphere uniforms are spread in after merge(),
// which clones values, so every material shares the same objects as the sky (see sky.js).
const materials = new WeakMap()

export function entityMaterialFor(skin, texels) {
  if (!materials.has(skin)) {
    materials.set(skin, new ShaderMaterial({
      vertexShader: entityVertexShader,
      fragmentShader: entityFragmentShader,
      fog: true,
      uniforms: {
        ...UniformsUtils.merge([UniformsLib.fog]),
        uSkin: { value: skin },
        uTexels: { value: texels },
        ...atmosphereUniforms,
      },
    }))
  }
  return materials.get(skin)
}
