uniform float uTime;
uniform vec3 uSun, uAxes;
attribute vec4 aSite;
attribute float aTime;
varying vec3 vAt;
varying vec4 vState;

void main() {
  float age = max(0.0, uTime - aTime), power = aSite.w;
  float shear = min(age / 604800.0, 1.0);
  vec3 radial = normalize(aSite.xyz);
  vec3 east = normalize(vec3(radial.z, 0.0, -radial.x)), north = cross(radial, east);
  vec2 p = position.xy * 2.0;
  vAt = vec3(p, float(gl_InstanceID) * 2.13);
  p.x += (0.66 * p.x + 0.45 * p.y) * shear;
  float width = mix(0.38 + 0.62 * power, power, smoothstep(90.0, 860.0, age));
  // Wrap the patch around the same oblate surface as the cloud map, just above the cloud tops.
  vec3 point = radial + 0.087 * width * (p.x * east + p.y * north);
  point *= 1.0016 / length(point / uAxes);
  vec4 view = modelViewMatrix * vec4(point, 1.0);
  vec3 normal = normalize(point / (uAxes * uAxes));
  float facing = dot(normalize(mat3(modelViewMatrix) * normal), normalize(-view.xyz));
  vState = vec4(age, power, dot(normal, uSun), facing);
  gl_Position = projectionMatrix * view;
}
