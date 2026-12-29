uniform vec3 uSun, uAxes;

// Test a ray against the flattened planet in body coordinates. This also covers fixed-point headset
// depth buffers where the cloud tops and a plume on the far side can share a depth value.
float clearOfJupiter(vec3 at, vec3 ray) {
  vec3 p = at / uAxes, d = ray / uAxes;
  float t = clamp(-dot(p, d) / max(dot(d, d), 1e-12), 0.0, 1.0);
  return smoothstep(0.998, 1.002, length(p + t * d));
}

vec3 toEye(vec3 viewPoint) {
  vec3 x = modelViewMatrix[0].xyz;
  return transpose(mat3(modelViewMatrix)) * -viewPoint / dot(x, x);
}
