import { Color, Mesh, SphereGeometry, Vector2, Vector3, Vector4 } from 'three'
import config from '../configs/atmosphere.json'
import { AtmosphereBaker } from './atmosphere.js'
import { createWeatherTexture } from './cloudNoise.js'
import { createSkyMaterial } from '../material/skyMaterial.js'

const toLinear = (hex) => { const c = new Color(hex); return new Vector3(c.r, c.g, c.b) }

// The uniforms every lit shader reads (see shaders/lib/look.glsl). One object, shared by reference with the sky
// dome and all the terrain materials, so they always agree and a change is made once. The baker (atmosphere.js)
// fills in the sun, the ambient light and the sky texture; the rest comes from atmosphere.json.
export const atmosphereUniforms = {
  uSunDir: { value: new Vector3(0, 1, 0) },
  uSunAz: { value: new Vector2(0, 1) },
  uSunColor: { value: new Vector3() },
  uSunDisc: { value: new Vector3() },
  uSunGlow: { value: new Vector4(config.sun.glow.core, config.sun.glow.halo, config.sun.glow.wide, config.sun.glow.rays) },
  uAmbient: { value: Array.from({ length: 6 }, () => new Vector3()) },
  uSkyViewRadiance: { value: null },
  uSkyViewSize: { value: new Vector2(...config.bake.skyView) },
  uHazeDensity: { value: config.haze.density },
  uHazeGlow: { value: config.haze.glow },
  uHazeBase: { value: config.haze.baseHeight },
  uHazeFalloff: { value: config.haze.heightFalloff },
  uExposure: { value: config.grade.exposure },
  uSaturation: { value: config.grade.saturation },
  uTint: { value: new Vector3(...config.grade.tint) },
}

// The colour used for the clear colour and scene fog before the first frame. The terrain and the sky read
// the baked horizon instead, so this is never seen in play.
export const horizonColour = new Color(config.fallbackHorizon)

// A dome that follows the camera. It is drawn last, on the far plane (see skyVertex.glsl). Creating it
// bakes the atmosphere once; this needs the renderer because the bake runs on the GPU.
export function createSky(renderer) {
  const baker = new AtmosphereBaker(renderer, atmosphereUniforms)
  baker.setSun(config.sun.elevationDeg, config.sun.azimuthDeg)

  const material = createSkyMaterial(atmosphereUniforms, createWeatherTexture(128), toLinear(config.ground.tone), toLinear(config.smoke.color))
  const mesh = new Mesh(new SphereGeometry(300, 24, 12), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1000 // after every opaque object
  return {
    mesh,
    baker,
    uniforms: material.uniforms, // the dome's own uniforms (cloud cover, smoke): the Settings window changes them

    // Re-bakes for a new sun position. Slow (a few milliseconds of GPU work): not for per-frame use.
    setSun(elevationDeg, azimuthDeg) { baker.setSun(elevationDeg, azimuthDeg) },
    // Call once per frame. seconds drives the cloud drift.
    update(camera, seconds) {
      mesh.position.copy(camera.position)
      material.uniforms.uTime.value = seconds
    },
  }
}
