import { BackSide, ShaderMaterial, Vector3 } from 'three'
import config from '../configs/atmosphere.json'
import skyVertexShader from '../shaders/skyVertex.glsl'
import skyFragmentShader from '../shaders/skyFragment.glsl'

// The sky dome material. `sharedUniforms` is sky.js's atmosphereUniforms: the same objects the terrain
// materials use, so they must be spread in by reference, never cloned. Colours are passed in already
// converted to linear space (as Vector3).
// It is drawn on the far plane (skyVertex.glsl uses clip.xyww), so it needs BackSide, no depth
// write and no fog.
export function createSkyMaterial(sharedUniforms, weatherTexture, groundTone, smokeColour) {
  return new ShaderMaterial({
    vertexShader: skyVertexShader,
    fragmentShader: skyFragmentShader,
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      ...sharedUniforms,
      uTime: { value: 0 },
      uWeatherTex: { value: weatherTexture },
      uCloudCover: { value: config.clouds.cover },
      uCloudOpacity: { value: config.clouds.opacity },
      uCloudScale: { value: config.clouds.scale },
      uWindSpeed: { value: config.clouds.windSpeed },
      uCloudTint: { value: new Vector3(...config.clouds.tint) },
      uSmoke: { value: config.smoke.amount },
      uSmokeColor: { value: smokeColour },
      uGroundTone: { value: groundTone },
    },
  })
}
