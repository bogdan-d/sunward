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
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
