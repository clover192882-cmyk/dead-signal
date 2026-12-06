import {
  HalfFloatType, FloatType, LinearFilter, LinearSRGBColorSpace, MathUtils, Mesh, NearestFilter, OrthographicCamera,
  PlaneGeometry, RGBAFormat, Scene, Vector2, Vector3, WebGLRenderTarget,
} from 'three'
import config from '../configs/atmosphere.json'
import { createBakeMaterials } from '../material/atmosphereMaterials.js'

const PI = Math.PI
const { atmosphere: A, bake: B } = config

// p1's physically based sky (Bruneton-style scattering with lookup tables), made cheap enough to run on every
// pixel of a game: all of it is computed ONCE here, at load (and again only if the sun is moved with setSun),
// into small textures and a handful of numbers. Nothing in this file runs per frame.
//
//   1. transmittance LUT   how much sunlight survives to each height and sun angle
//   2. multi-scatter LUT   the light that bounces more than once
//   3. sky view            the whole sky as seen from the ground (kept: the sky dome and the haze read it)
//   4. sky probe + SH      the sky projected onto 9 spherical-harmonic numbers, read back and turned into
//                          six ambient colours (one per face direction) for the terrain
//   5. sun colour          the sunlight that reaches the ground, read back as one colour
//
// The sky-view texture and those numbers are written into `shared`, the uniform object the sky and the voxel
// materials both use (sky.js), so a re-bake updates everything at once.
export class AtmosphereBaker {
  constructor(renderer, shared) {
    this.renderer = renderer
    this.shared = shared
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.quad = new Mesh(new PlaneGeometry(2, 2))
    this.quad.frustumCulled = false
    this.scene = new Scene()
    this.scene.add(this.quad)
    this.skyView = this.target(B.skyView[0], B.skyView[1], { count: 2 })

    // p1's uniform names: the bake shaders are p1's own, so they read these.
    const v3 = (a) => new Vector3(...a)
    this.u = {
      uPlanetRadius: { value: A.planetRadius },
      uAtmosphereHeight: { value: A.atmosphereHeight },
      uRayleighScaleHeight: { value: A.rayleighScaleHeight },
      uMieScaleHeight: { value: A.mieScaleHeight },
      uOzoneCenterHeight: { value: A.ozoneCenterHeight },
      uOzoneHalfWidth: { value: A.ozoneHalfWidth },
      uBetaRayleigh: { value: v3(A.betaRayleigh) },
      uBetaMieScattering: { value: v3(A.betaMieScattering) },
      uBetaMieExtinction: { value: v3(A.betaMieExtinction) },
      uBetaOzoneAbsorption: { value: v3(A.betaOzoneAbsorption) },
      uRayleighDensity: { value: A.rayleighDensity },
      uMieDensity: { value: A.mieDensity },
      uMieAnisotropy: { value: A.mieAnisotropy },
      uOzoneDensity: { value: A.ozoneDensity },
      uSolarIrradiance: { value: v3(A.solarIrradiance) },
      uSunIntensity: { value: A.sunIntensity },
      uSunAngularRadius: { value: MathUtils.degToRad(0.533 / 2) }, // p1 divides by these; they must never be 0
      uMoonAngularRadius: { value: MathUtils.degToRad(0.518 / 2) },
      uMoonIntensity: { value: 0 },
      uFogDensity: { value: 0 },
      uGroundAlbedo: { value: v3(A.groundAlbedo) },
      uGroundBounceStrength: { value: A.groundBounceStrength },
      uWorldToMeters: { value: 1 },
      uCameraPosition: { value: new Vector3(0, A.bakeHeight, 0) },
      uSunDirection: { value: new Vector3(0, 1, 0) },
      uSkyViewSize: shared.uSkyViewSize,
      uPrimarySteps: { value: B.primarySteps },
      uEnvironmentPass: { value: 1 }, // leave the sun disc out of the sky probe (it would flood the ambient light)
      uCloudsEnabled: { value: 0 },
      uDebugMode: { value: 0 },
      uTransmittanceLut: { value: null },
      uMultiScatteringLut: { value: null },
      uSkyReflectionTex: { value: null },
    }
  }

  target(width, height, { type = HalfFloatType, filter = LinearFilter, count = 1 } = {}) {
    const target = new WebGLRenderTarget(width, height, {
      type, format: RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer: false, stencilBuffer: false, count,
    })
    for (const texture of target.textures) { texture.colorSpace = LinearSRGBColorSpace; texture.generateMipmaps = false }
    return target
  }

  draw(material, target) {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }

  // The sun's position in the sky, then a full bake. This is the only entry point, and it is not for per-frame use.
  setSun(elevationDeg, azimuthDeg) {
    const e = MathUtils.degToRad(elevationDeg)
    const a = MathUtils.degToRad(azimuthDeg)
    this.u.uSunDirection.value.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a))
    this.bake()
  }

  bake() {
    const { renderer, u, shared } = this
    const previousTarget = renderer.getRenderTarget()
    const materials = createBakeMaterials(u)
    const transmittance = this.target(...B.transmittance)
    const multiScattering = this.target(...B.multiScattering)
    const probe = this.target(...B.skyProbe)
    const irradiance = this.target(9, 1, { type: FloatType, filter: NearestFilter }) // read back: 32-bit floats are readable everywhere
    const sun = this.target(1, 1, { type: FloatType, filter: NearestFilter })

    this.draw(materials.transmittance, transmittance)
    u.uTransmittanceLut.value = transmittance.texture
    this.draw(materials.multiScattering, multiScattering)
    u.uMultiScatteringLut.value = multiScattering.texture
    this.draw(materials.skyView, this.skyView)
    this.draw(materials.skyProbe, probe)
    u.uSkyReflectionTex.value = probe.texture
    this.draw(materials.irradiance, irradiance)
    this.draw(materials.sun, sun)

    const coefficients = new Float32Array(9 * 4)
    const sunPixel = new Float32Array(4)
    renderer.readRenderTargetPixels(irradiance, 0, 0, 9, 1, coefficients)
    renderer.readRenderTargetPixels(sun, 0, 0, 1, 1, sunPixel)
    renderer.setRenderTarget(previousTarget)

    // Nothing of the bake is needed afterwards except the sky view and the numbers read back.
    for (const t of [transmittance, multiScattering, probe, irradiance, sun]) t.dispose()
    for (const m of Object.values(materials)) m.dispose()

    // Sunlight on a surface facing the sun, per unit of albedo (the shader multiplies by the texture colour).
    const sunDirection = u.uSunDirection.value
    shared.uSunDir.value.copy(sunDirection)
    const flat = Math.hypot(sunDirection.x, sunDirection.z) || 1
    shared.uSunAz.value.set(sunDirection.x / flat, sunDirection.z / flat)
    shared.uSunColor.value.set(sunPixel[0], sunPixel[1], sunPixel[2]).multiplyScalar(config.sun.strength / PI)
    shared.uSunDisc.value.set(sunPixel[0], sunPixel[1], sunPixel[2]).multiplyScalar(config.sun.disc)
    shared.uSkyViewRadiance.value = this.skyView.textures[0]

    // Sky light on each of the six face directions: the spherical-harmonic reconstruction p1's own terrain shader
    // uses (getSkyIrradiance), plus its ground-bounce term, divided by pi like p1 does.
    const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    faces.forEach(([x, y, z], i) => {
      const out = shared.uAmbient.value[i]
      for (let c = 0; c < 3; c++) {
        const k = (n) => coefficients[n * 4 + c]
        let e = PI * k(0) * 0.282095
        e += (2 * PI / 3) * (k(1) * 0.488603 * y + k(2) * 0.488603 * z + k(3) * 0.488603 * x)
        e += (PI / 4) * (k(4) * 1.092548 * x * y + k(5) * 1.092548 * y * z + k(6) * 0.315392 * (3 * y * y - 1) + k(7) * 1.092548 * x * z + k(8) * 0.546274 * (x * x - z * z))
        e = Math.max(e, 0) + A.groundAlbedo[c] * A.groundBounceStrength * (1 + Math.max(y, 0))
        out.setComponent(c, e / PI)
      }
    })
  }

  dispose() {
    this.skyView.dispose()
    this.quad.geometry.dispose()
  }
}
