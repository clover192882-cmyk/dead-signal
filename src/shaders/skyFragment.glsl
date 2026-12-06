#include ./lib/look.glsl;

uniform float uTime;
uniform sampler2D uWeatherTex; // p1's weather map: R = cloud coverage (tileable), built once at load
uniform float uCloudCover;
uniform float uCloudOpacity;
uniform float uCloudScale;
uniform float uWindSpeed;
uniform vec3 uCloudTint;
uniform float uSmoke;
uniform vec3 uSmokeColor;
uniform vec3 uGroundTone;

varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec3 d = normalize(vDir);
  float mu = dot(d, uSunDir);

  // The sky: p1's baked scattering (one fetch). Below the horizon the baked horizon colour fades to a ground tone.
  vec3 col = texture2D(uSkyViewRadiance, skyViewUv(d)).rgb * uHazeGlow;
  col = mix(col, col * 0.25 + uGroundTone, smoothstep(0.0, -0.25, d.y));

  // Overcast: p1's weather map sampled on a plane high above (clouds bunch up towards the horizon like real
  // perspective), two fetches at two scales. Lit by the baked sky light, with a little sun on the sun's side.
  vec2 plane = d.xz / (d.y + 0.12) * uCloudScale + vec2(uTime * uWindSpeed, uTime * uWindSpeed * 0.35);
  float n = texture2D(uWeatherTex, plane * 0.22).r * 0.65 + texture2D(uWeatherTex, plane * 0.71 + 0.37).r * 0.35;
  float cover = smoothstep(0.95 - uCloudCover, 1.25 - uCloudCover, n) * smoothstep(-0.02, 0.2, d.y);
  float cloudAlpha = cover * uCloudOpacity;
  vec3 cloudLit = (uAmbient[2] * 2.2 + uSunColor * (0.35 * pow(max(mu, 0.0), 3.0))) * LOOK_PI;
  col = mix(col, cloudLit * uCloudTint * (1.15 - 0.5 * n), cloudAlpha);

  // The sky draws no sun disc, core glow or rays: the sun is added on screen by the lens flare effect, which
  // follows the camera. The baked sky above and the wide haze glow in horizonColor (look.glsl) stay.

  // Smoke columns on the skyline: a few fixed dark streaks that sway slightly, thickest at the horizon.
  float az = atan(d.x, d.z);
  float column = smoothstep(0.58, 0.9, vnoise(vec2(az * 2.4 + sin(uTime * 0.05) * 0.04, 3.1)));
  float skyline = smoothstep(0.0, 0.04, d.y) * (1.0 - smoothstep(0.0, 0.42, d.y));
  col = mix(col, col * uSmokeColor * 8.0, column * skyline * uSmoke);

  gl_FragColor = vec4(grade(col), 1.0);
  #include <colorspace_fragment>
}
