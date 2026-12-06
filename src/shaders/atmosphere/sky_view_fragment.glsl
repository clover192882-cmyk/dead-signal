in vec2 vUv;
#include "./lib/atmosphere.glsl"

layout(location = 0) out vec4 skyRadiance;
layout(location = 1) out vec4 skyTransmission;

void main() {
  // Texel centers include the horizon, zenith, and both azimuth endpoints.
  vec2 coordinate = gl_FragCoord.xy - 0.5;
  vec2 uv = coordinate / (uSkyViewSize - 1.0);
  float elevation = uv.y * uv.y * 0.5 * PI;
  float azimuth = uv.x * PI;
  vec3 ray = vec3(cos(elevation) * cos(azimuth), sin(elevation), cos(elevation) * sin(azimuth));
  vec3 observer = vec3(uCameraPosition.x * uWorldToMeters,
    PLANET_RADIUS + max(uCameraPosition.y * uWorldToMeters, 1.0), uCameraPosition.z * uWorldToMeters);
  float radius = length(observer);
  float sunY = clamp(dot(observer / radius, normalize(uSunDirection)), -1.0, 1.0);
  vec3 sun = vec3(sqrt(max(0.0, 1.0 - sunY * sunY)), sunY, 0.0);
  vec3 origin = vec3(0.0, radius, 0.0);
  vec2 hit = raySphereIntersect(origin, ray, ATMOSPHERE_RADIUS);
  vec3 transmission;
  vec3 radiance = computeAtmosphericScatteringSegment(origin, ray, max(0.0, hit.x), hit.y, sun, uSunIntensity, transmission);
  skyRadiance = vec4(radiance, 1.0);
  skyTransmission = vec4(transmission, 1.0);
}
