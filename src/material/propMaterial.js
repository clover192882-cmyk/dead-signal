import { ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import propVertexShader from '../shaders/propVertex.glsl'
import propFragmentShader from '../shaders/propFragment.glsl'
import { atmosphereUniforms } from '../scripts/sky.js'

// The lit material for props (cars, chests): it reads the same shared atmosphere as the terrain, so
// props get the same sun, sky light, haze and grade. It works on instanced meshes too.
//   vertexColors: the paint comes from the geometry's colour attribute (cars)
//   map: a texture multiplied in, sampled with the geometry's uv (the chest atlas)
// The atmosphere uniforms are spread in after merge(), which clones values, so the material shares
// the same objects as the sky and the terrain (see sky.js). Make one material and share it.
export function createPropMaterial({ vertexColors = false, map = null } = {}) {
  return new ShaderMaterial({
    vertexShader: propVertexShader,
    fragmentShader: propFragmentShader,
    vertexColors,
    defines: map ? { PROP_MAP: 1 } : {},
    fog: true,
    uniforms: {
      ...UniformsUtils.merge([UniformsLib.fog]),
      uMap: { value: map },
      ...atmosphereUniforms,
    },
  })
}
