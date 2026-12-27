#ifdef VEILED
// a headset has the air in front of the ground worked out here, between whose corners it hardly changes
uniform vec3 uEye;
uniform float uVeil;
varying vec4 vAir;
#else
uniform vec3 uAxes; // polar axis is shorter than 1 on flattened planets
uniform mat3 uSpin; // body axes to scene axes
#endif
varying vec2 vUv;
varying vec3 vLocal;  // on the unit sphere, body axes
varying vec3 vPoint;  // in body radii, scene axes
varying vec3 vNormal;
uniform vec4 uStrain;
uniform float uShard;

void main() {
  vUv = uv;
  vLocal = normalize(position);
  vPoint = uSpin * (position * uAxes);
#ifdef SHAPED
  vNormal = uSpin * normal;
#else
  vNormal = uSpin * (position / uAxes);
#endif
#ifdef VEILED
  mat3 toBody = transpose(uSpin);
  vec3 p = toBody * vPoint / uAxes, eye = toBody * uEye / uAxes, d = normalize(p - eye);
  float b = dot(p, d);
  vAir = vec4(0.0);
  if (b < 0.05 && uVeil > 0.0) vAir = scatter(p, d, max(-b - sqrt(b * b - 1.0 + uTop * uTop), -distance(p, eye)), 0.0, true, normalize(toBody * uSunDir / uAxes), 6);
#endif
  vec3 local = position;
  if (uShard > 0.0) {
    // Break the silhouette with a few cut faces. Each clump has a fixed orientation.
    for (int i = 0; i < 5; i++) {
      float a = uShard + 2.4 * float(i);
      vec3 n = normalize(vec3(cos(a), sin(1.7 * a), sin(a)));
      float cut = dot(local, n) - (0.62 + 0.14 * cos(a * 2.1));
      if (cut > 0.0) {
        local -= n * cut;
        vNormal = mix(vNormal, uSpin * n, 0.88);
      }
    }
    vPoint = uSpin * (local * uAxes);
  }
  if (uStrain.w > 0.0) {
    // Preserve volume while elongating the surface. Normals use the inverse stretch.
    vec3 n = uStrain.xyz;
    float along = 1.0 + 1.55 * uStrain.w, across = inversesqrt(along);
    vPoint = vPoint * across + n * dot(vPoint, n) * (along - across);
    vNormal = vNormal / across + n * dot(vNormal, n) * (1.0 / along - 1.0 / across);
    local = transpose(uSpin) * vPoint / uAxes;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 1.0);
}
