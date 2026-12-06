import { AdditiveBlending, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three'
import flareVertexShader from '../shaders/flareVertex.glsl'
import flareFragmentShader from '../shaders/flareFragment.glsl'

// The sun's lens flare: drawn on top of the finished picture with additive blending, so it only brightens.
// No depth test and no depth write (it is not part of the world), and no fog.
export function createFlareMaterial() {
  return new ShaderMaterial({
    vertexShader: flareVertexShader,
    fragmentShader: flareFragmentShader,
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSun: { value: new Vector2() },
      uAspect: { value: 1 },
      uVisible: { value: 0 },
      uColour: { value: new Vector3(1, 0.92, 0.78) },
      uMix: { value: new Vector4(1, 1, 1, 1) },
    },
  })
}
