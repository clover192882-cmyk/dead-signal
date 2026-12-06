import { DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import config from '../configs/world.json'
import voxelVertexShader from '../shaders/voxelVertex.glsl'
import voxelFragmentShader from '../shaders/voxelFragment.glsl'
import { ATLAS_COLUMNS, ATLAS_ROWS } from '../scripts/atlas.js'
import { atmosphereUniforms } from '../scripts/sky.js'

// The four terrain materials. Each has its own uniforms, but they all use the same atlas.
export function createVoxelMaterials(atlas) {
  // fog: true plus the fog uniforms let the voxel shaders use three's fog chunks (scene.fog).
  // The atmosphere uniforms (sun, haze, grade) are spread in after the merge, because merge() clones
  // values: this way every material shares the same objects as the sky (see sky.js).
  const uniforms = (opacity) => ({
    ...UniformsUtils.merge([UniformsLib.fog, {
      uAtlas: { value: atlas },
      uAtlasSize: { value: [ATLAS_COLUMNS, ATLAS_ROWS] },
      uOpacity: { value: opacity },
    }]),
    ...atmosphereUniforms,
  })
  return {
    // Opaque blocks: no alpha test (see NO_ALPHA_TEST in lib/output.glsl). Cutout blocks (leaves,
    // grass, glass) keep it.
    opaque: new ShaderMaterial({
      vertexShader: voxelVertexShader,
      fragmentShader: voxelFragmentShader,
      defines: { NO_ALPHA_TEST: 1 },
      fog: true,
      uniforms: uniforms(1),
    }),
    cutout: new ShaderMaterial({
      vertexShader: voxelVertexShader,
      fragmentShader: voxelFragmentShader,
      fog: true,
      uniforms: uniforms(1),
    }),
    // Grass: alpha-tested like the cutout blocks, but drawn from both sides, so each crossed quad
    // is stored once instead of twice.
    plant: new ShaderMaterial({
      vertexShader: voxelVertexShader,
      fragmentShader: voxelFragmentShader,
      side: DoubleSide,
      fog: true,
      uniforms: uniforms(1),
    }),
    water: new ShaderMaterial({
      vertexShader: voxelVertexShader,
      fragmentShader: voxelFragmentShader,
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: uniforms(config.water.opacity),
    }),
  }
}
