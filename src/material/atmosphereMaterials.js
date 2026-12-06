import { GLSL3, ShaderMaterial } from 'three'
import bakeVertex from '../shaders/atmosphere/sky_reflection_vertex.glsl'
import transmittanceFragment from '../shaders/atmosphere/atmosphere_transmittance_fragment.glsl'
import multiScatteringFragment from '../shaders/atmosphere/atmosphere_multiscattering_fragment.glsl'
import skyViewFragment from '../shaders/atmosphere/sky_view_fragment.glsl'
import skyProbeFragment from '../shaders/atmosphere/sky_probe_fragment.glsl'
import irradianceFragment from '../shaders/atmosphere/atmosphere_irradiance_fragment.glsl'
import sunFragment from '../shaders/atmosphere/sun_fragment.glsl'

// The materials that draw p1's atmosphere into small lookup textures (see scripts/atmosphere.js).
// They run once at load and again only when the sun moves, never per frame. All of them read the same
// uniform object, `uniforms`, which holds p1's uniform names.
export function createBakeMaterials(uniforms) {
  const pass = (fragmentShader, extra = {}) => new ShaderMaterial({
    vertexShader: bakeVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra,
  })
  return {
    transmittance: pass(transmittanceFragment),
    multiScattering: pass(multiScatteringFragment),
    skyView: pass(skyViewFragment, { glslVersion: GLSL3 }),
    skyProbe: pass(skyProbeFragment),
    irradiance: pass(irradianceFragment),
    sun: pass(sunFragment),
  }
}
