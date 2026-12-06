const float MAX_CLOUD_DISTANCE = 180000.0;
const float CLOUD_CHUNK_LENGTH = 12000.0;
const int MAX_CLOUD_RAY_STEPS = 128;
const int MAX_CLOUD_LIGHT_STEPS = 12;

#include "./uniforms.glsl"
#include "./helper.glsl"
#include "./atmosphere_parameters.glsl"
#include "./atmosphere_lighting.glsl"

// ============================================================================
// Core Math, Scattering & Extinction Helpers
// ============================================================================

float rayleighPhase(float cosTheta) {
  return (3.0 / (16.0 * PI)) * (1.0 + cosTheta * cosTheta);
}

float henyeyGreenstein(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4);
  return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

float miePhase(float cosTheta, float g) {
  return henyeyGreenstein(cosTheta, clamp(uMieAnisotropy, 0.0, 0.98));
}

float beerLambert(float opticalDepth) {
  return exp(-max(opticalDepth, 0.0));
}

vec3 atmosphericStars(vec3 rayDirection) {
  vec2 skyUv = vec2(
    atan(rayDirection.z, rayDirection.x) / (2.0 * PI) + 0.5,
    asin(clamp(rayDirection.y, 0.0, 1.0)) / (0.5 * PI)
  );
  vec2 grid = skyUv * vec2(768.0, 384.0);
  vec2 cell = floor(grid);
  vec2 hashCell = vec2(mod(cell.x, 768.0), cell.y);
  float h1 = fract(sin(dot(hashCell, vec2(127.1, 311.7))) * 43758.5453);
  if (h1 < 0.9965) return vec3(0.0);

  float h2 = fract(sin(dot(hashCell + 19.19, vec2(269.5, 183.3))) * 24634.6345);
  vec2 offset = vec2(h1, h2);
  float radius = mix(0.035, 0.16, fract(h2 * 71.73));
  float pixelFootprint = max(fwidth(grid.x), fwidth(grid.y));
  float distanceToStar = length(fract(grid) - offset);
  float coverage = 1.0 - smoothstep(radius, radius + max(pixelFootprint, 0.015), distanceToStar);
  float brightness = 0.025 + 0.85 * pow(fract(h1 * 97.31), 12.0);
  vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.92, 0.78), h2);
  return tint * brightness * coverage;
}

float cloudHorizonFade(vec3 rayOrigin, vec3 rayDir,
                       float cloudMinRadius, float cloudMaxRadius) {
  float cameraRadius = length(rayOrigin);
  float viewElevation = dot(rayOrigin / max(cameraRadius, 1.0), normalize(rayDir));

  if (cameraRadius < cloudMinRadius) {
    float earthToCamera = min(EARTH_RADIUS / max(cameraRadius, 1.0), 1.0);
    float groundHorizon = -sqrt(max(1.0 - earthToCamera * earthToCamera, 0.0));
    return smoothstep(groundHorizon, groundHorizon + 0.2, viewElevation);
  }

  if (cameraRadius <= cloudMaxRadius) return 1.0;

  float cloudToCamera = min(cloudMaxRadius / max(cameraRadius, 1.0), 1.0);
  float cloudHorizon = -sqrt(max(1.0 - cloudToCamera * cloudToCamera, 0.0));
  return 1.0 - smoothstep(cloudHorizon - 0.2, cloudHorizon, viewElevation);
}

// ============================================================================
// Atmospheric Scattering & Transmittance Pipeline
// ============================================================================

bool computeLightOpticalDepth(
  vec3 samplePos,
  vec3 sunDir,
  out vec3 opticalDepth
) {
  vec2 earthHit = atmoRaySphereIntersect(samplePos, sunDir, PLANET_RADIUS);
  if (earthHit.x > 0.0) {
    opticalDepth = vec3(0.0);
    return false;
  }

  vec2 atmoHit = atmoRaySphereIntersect(samplePos, sunDir, ATMOSPHERE_RADIUS);
  float segmentLen = max(atmoHit.y, 0.0);
  int lightStepCount = clamp(uLightSteps, 1, 16);
  float stepSize = segmentLen / float(lightStepCount);

  opticalDepth = vec3(0.0);

  for (int j = 0; j < 16; j++) {
    if (j >= lightStepCount) break;
    float t = (float(j) + 0.5) * stepSize;
    vec3 pos = samplePos + sunDir * t;
    float height = max(length(pos) - PLANET_RADIUS, 0.0);
    opticalDepth += atmoExtinction(height) * stepSize;
  }

  return true;
}

vec3 sampleAtmosphericSunTransmittance(vec3 samplePos, vec3 sunDir) {
  return sampleAtmoTransmittancePlanet(samplePos, sunDir);
}

vec3 computeAtmosphericScatteringSegment(
  vec3 rayOrigin,
  vec3 rayDir,
  float tStart,
  float tEnd,
  vec3 sunDir,
  float sunIntensity,
  out vec3 outTransmittance
) {
  float segmentLen = max(tEnd - tStart, 0.0);
  if (segmentLen <= 0.0) {
    outTransmittance = vec3(1.0);
    return vec3(0.0);
  }

  int primaryStepCount = clamp(uPrimarySteps, 4, 64);
  float stepSize = segmentLen / float(primaryStepCount);
  vec3 viewTransmittance = vec3(1.0);
  vec3 totalScattering = vec3(0.0);
  float phaseR = rayleighPhase(dot(rayDir, sunDir));
  float phaseM = miePhase(dot(rayDir, sunDir), uMieAnisotropy);

  for (int i = 0; i < 64; i++) {
    if (i >= primaryStepCount) break;
    float t = tStart + (float(i) + 0.5) * stepSize;
    vec3 samplePos = rayOrigin + rayDir * t;
    float height = max(length(samplePos) - PLANET_RADIUS, 0.0);
    float densityR = atmoRayleighDensity(height);
    float densityM = atmoMieDensity(height);
    float densityO = atmoOzoneDensity(height);
    vec3 extinction = BETA_RAYLEIGH * densityR
      + BETA_MIE_EXTINCTION * densityM
      + BETA_OZONE_ABSORPTION * densityO;
    vec3 scattering = BETA_RAYLEIGH * densityR * phaseR
      + BETA_MIE_SCATTERING * densityM * phaseM;
    vec3 stepTransmittance = exp(-extinction * stepSize);
    vec3 stepIntegral = (vec3(1.0) - stepTransmittance)
      / max(extinction, vec3(1e-8));
    vec3 sunTransmittance = sampleAtmosphericSunTransmittance(samplePos, sunDir);
    float sunZenithCosine = dot(normalize(samplePos), sunDir);
    vec3 multipleScattering = sampleAtmoMultipleScattering(height, sunZenithCosine);
    vec3 multipleScatteringSource =
      (BETA_RAYLEIGH * densityR + BETA_MIE_SCATTERING * densityM)
      * multipleScattering;

    vec3 groundBounceRadiance = uGroundAlbedo * uSolarIrradiance
      * (sunIntensity * max(sunZenithCosine, 0.0))
      * sunTransmittance / PI;
    // One ground-reflected atmospheric bounce provides a low-cost, albedo-aware
    // second-order contribution without adding a white ambient term.
    vec3 groundScattering = (BETA_RAYLEIGH * densityR
      + BETA_MIE_SCATTERING * densityM) * groundBounceRadiance / (4.0 * PI);
    totalScattering += viewTransmittance
      * (sunTransmittance * sunIntensity * scattering
        + groundScattering + multipleScatteringSource)
      * stepIntegral;
    viewTransmittance *= stepTransmittance;
  }

  outTransmittance = viewTransmittance;
  return totalScattering;
}

// Thin upper decks use spherical sheets. The lower cumulus volume is
// composited in front of these by the existing cloud raymarch.
vec3 upperCloudLayer(vec3 background, vec3 origin, vec3 ray, vec3 sun,
                     float intensity, float altitude, bool cirrus) {
  vec2 hit = raySphereIntersect(origin, ray, EARTH_RADIUS + altitude);
  float distanceToLayer = hit.x > 0.0 ? hit.x : hit.y;
  if (distanceToLayer <= 0.0 || distanceToLayer >= MAX_CLOUD_DISTANCE) return background;

  vec3 point = origin + ray * distanceToLayer;
  vec2 wind = uWindDirection;
  vec2 position = (point.xz + uCameraPosition.xz +
    wind * uTime * uWindSpeed * (cirrus ? 1.6 : 0.8)) / max(uCloudScale, 0.25);
  vec2 flow = vec2(dot(position, wind), dot(position, vec2(-wind.y, wind.x)));
  float regionalCover = texture(uWeatherTex, position / 64000.0 + (cirrus ? 0.37 : 0.71)).g;
  float threshold = mix(0.68, 0.35, uCloudCoverage);
  float cover = smoothstep(threshold, threshold + 0.22, regionalCover);
  if (cover == 0.0) return background;
  float shape;
  if (cirrus) {
    float curl = texture(uShapeNoiseTex, vec3(position / 58000.0, 0.41)).r;
    vec2 strands = flow / vec2(62000.0, 6500.0);
    strands.y += 0.9 * curl;
    shape = smoothstep(0.42, 0.76, texture(uShapeNoiseTex, vec3(strands, 0.73)).r);
  } else {
    float veil = texture(uShapeNoiseTex, vec3(flow / vec2(36000.0, 22000.0), 0.19)).r;
    // Broad, uneven sheets with clear lanes between banks.
    float bank = texture(uShapeNoiseTex, vec3(flow / (altitude * vec2(5.0, 3.0)), regionalCover)).r;
    cover = smoothstep(0.56 - 0.30 * uCloudCoverage, 0.84,
                       0.70 * bank + 0.30 * regionalCover) * uCloudCoverage;
    shape = veil;
  }
  // A slanted sightline passes through more of the sheet than a vertical one.
  vec3 localUp = normalize(point);
  float column = shape * uCloudDensity * (cirrus ? 0.28 : 0.94);
  float opacity = cover * (1.0 - beerLambert(column / max(abs(dot(localUp, ray)), 0.01)));
  float cloudRadius = EARTH_RADIUS + altitude;
  opacity *= cloudHorizonFade(origin, ray, cloudRadius, cloudRadius);
  opacity *= 1.0 - smoothstep(70000.0, MAX_CLOUD_DISTANCE, distanceToLayer);
  if (opacity < 0.001) return background;

  vec3 sunlight = sampleAtmosphericSunTransmittance(point, sun);
  float daylight = smoothstep(-0.12, 0.15, dot(normalize(point), sun));
  vec3 radiance = sunlight * intensity * (0.045 + 0.035 * pow(max(dot(ray, sun), 0.0), 4.0));
  if (!cirrus) {
    // Sunlight crosses the deck before reaching its underside.
    radiance *= beerLambert(column / max(abs(dot(localUp, sun)), 0.01));
  }
  radiance += mix(vec3(0.012, 0.018, 0.030), vec3(0.15, 0.19, 0.23), daylight);
  return mix(background, radiance, clamp(opacity, 0.0, 1.0));
}

vec3 computeAtmosphericScattering(
  vec3 rayOrigin,
  vec3 rayDir,
  vec3 sunDir,
  float sunIntensity
) {
  vec2 atmoHit = raySphereIntersect(rayOrigin, rayDir, ATMOSPHERE_RADIUS);
  if (atmoHit.y < 0.0) {
    return vec3(0.0);
  }

  float tStart = max(atmoHit.x, 0.0);
  vec2 earthHit = raySphereIntersect(rayOrigin, rayDir, EARTH_RADIUS);
  bool hitsEarth = earthHit.x > 0.0 && earthHit.x < atmoHit.y;
  float tEnd = hitsEarth ? earthHit.x : atmoHit.y;

  vec3 viewTransmittance;
  vec3 scattered;
#ifdef SKY_VIEW_CACHE
  vec3 localUp = normalize(rayOrigin);
  float rayY = dot(localUp, rayDir);
  if (rayY >= 0.0 && uDebugMode == 0) {
    vec3 horizontalRay = rayDir - localUp * rayY;
    vec3 horizontalSun = sunDir - localUp * dot(localUp, sunDir);
    float azimuthCos = dot(horizontalRay, horizontalSun)
      / max(length(horizontalRay) * length(horizontalSun), 1e-8);
    vec2 angles = vec2(acos(clamp(azimuthCos, -1.0, 1.0)) / PI,
      sqrt(asin(clamp(rayY, 0.0, 1.0)) / (0.5 * PI)));
    vec2 uv = (angles * (uSkyViewSize - 1.0) + 0.5) / uSkyViewSize;
    scattered = texture2D(uSkyViewRadiance, uv).rgb;
    viewTransmittance = texture2D(uSkyViewTransmission, uv).rgb;
  } else
#endif
  scattered = computeAtmosphericScatteringSegment(
    rayOrigin,
    rayDir,
    tStart,
    tEnd,
    sunDir,
    sunIntensity,
    viewTransmittance
  );

  float eyeRadius = length(rayOrigin);
  float horizonSine = -sqrt(max(0.0, 1.0 - pow(EARTH_RADIUS / eyeRadius, 2.0)));
  float depression = horizonSine - dot(rayDir, rayOrigin / eyeRadius);
  // Carry the tangent haze smoothly through the full lower sky toward the ground.
  float lowerSkySpan = max((1.0 + horizonSine) * 0.9, 0.18);
  float groundWeight = smoothstep(0.0, lowerSkySpan, max(depression, 0.0));
  float cosTheta = dot(rayDir, sunDir);

  if (hitsEarth) {
    if (groundWeight < 1.0) {
      vec3 up = rayOrigin / eyeRadius;
      vec3 horizontal = normalize(rayDir - up * dot(rayDir, up));
      vec3 tangentRay = horizontal * sqrt(1.0 - horizonSine * horizonSine) + up * horizonSine;
      float airExit = raySphereIntersect(rayOrigin, tangentRay, ATMOSPHERE_RADIUS).y;
      vec3 tangentTransmission;
      vec3 haze = computeAtmosphericScatteringSegment(rayOrigin, tangentRay, 0.0, airExit,
        sunDir, sunIntensity, tangentTransmission);
      scattered = mix(haze, scattered, groundWeight);
    }

    float planetChordLength = max(earthHit.y - max(earthHit.x, 0.0), 0.0);
    float skyWeight = exp(-planetChordLength * 1e-6);
    scattered *= mix(vec3(0.2, 0.3, 0.4), vec3(1.0), skyWeight);
  } else {
    float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
    float sunMask = 1.0 - smoothstep(0.9 * uSunAngularRadius, 1.1 * uSunAngularRadius, sunAngle);
    vec3 sunDisk = sunMask * sunIntensity
      * mix(0.4, 1.0, sqrt(max(0.0, 1.0 - pow(sunAngle / uSunAngularRadius, 2.0))))
      * viewTransmittance;
    if (uEnvironmentPass < 0.5) scattered += sunDisk;
    vec3 moonDir = -sunDir;
    float sunElevation = dot(normalize(rayOrigin), sunDir);
    float moonElevation = -sunElevation;
    float moonVisibility = (1.0 - smoothstep(-0.08, 0.02, sunElevation)) * smoothstep(-0.02, 0.04, moonElevation);
    float moonAngle = acos(clamp(dot(rayDir, moonDir), -1.0, 1.0));
    float moonDisk = 1.0 - smoothstep(0.9 * uMoonAngularRadius, 1.1 * uMoonAngularRadius, moonAngle);
    float moonGlow = 0.05 * exp(-moonAngle / (3.0 * uMoonAngularRadius));
    scattered += vec3(0.72, 0.80, 1.0) * (moonDisk * 0.8 + moonGlow) * moonVisibility * viewTransmittance;
    float nightFactor = 1.0 - smoothstep(-0.12, -0.02, sunElevation);
    float moonGlare = 1.0 - 0.65 * exp(-moonAngle / 0.12) * moonVisibility;
    if (nightFactor > 0.0) scattered += atmosphericStars(rayDir) * nightFactor * moonGlare * viewTransmittance;
  }

#ifdef ATMO_UPPER_CLOUDS
  if (!hitsEarth && uCloudsEnabled > 0.5 && uDebugMode == 0) {
    scattered = upperCloudLayer(scattered, rayOrigin, rayDir, sunDir, sunIntensity, 10000.0, true);
    scattered = upperCloudLayer(scattered, rayOrigin, rayDir, sunDir, sunIntensity, 5200.0, false);
  }
#endif
  return scattered;
}

void estimateAmbientSkyIrradiance(
  vec3 samplePos,
  vec3 sunDir,
  float sunIntensity,
  out vec3 skyTop,
  out vec3 skyHorizon,
  out vec3 groundBounce
) {
  vec3 upDir = normalize(samplePos);
  vec3 horizonDir = normalize(vec3(sunDir.x, 0.08, sunDir.z));
  if (length(vec3(sunDir.x, 0.0, sunDir.z)) < 1e-4) {
    horizonDir = normalize(vec3(1.0, 0.08, 0.0));
  }

  vec3 dummyT;
  vec2 zenithHit = raySphereIntersect(samplePos, upDir, ATMOSPHERE_RADIUS);
  skyTop = computeAtmosphericScatteringSegment(
    samplePos,
    upDir,
    0.0,
    max(zenithHit.y, 1.0),
    sunDir,
    sunIntensity,
    dummyT
  );

  vec2 horizonHit = raySphereIntersect(samplePos, horizonDir, ATMOSPHERE_RADIUS);
  skyHorizon = computeAtmosphericScatteringSegment(
    samplePos,
    horizonDir,
    0.0,
    min(max(horizonHit.y, 1.0), 120000.0),
    sunDir,
    sunIntensity,
    dummyT
  );

  vec3 directAtSample = sampleAtmosphericSunTransmittance(samplePos, sunDir) * sunIntensity;
  float sunElev = max(dot(upDir, sunDir), 0.0);
  groundBounce = (directAtSample * sunElev * 0.18 + skyHorizon * 0.25) * vec3(0.22, 0.23, 0.25);
}
