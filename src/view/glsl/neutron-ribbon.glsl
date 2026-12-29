varying vec3 vLight;
varying float vAcross, vSpine;

// Project a strand's width separately for each eye. Taper it away when the viewer walks through it.
void ribbon(vec3 p, vec3 tangent, float across, float width, vec3 light, float spine) {
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  float scale = length(modelViewMatrix[0].xyz);
  vec3 eye = -seen.xyz / scale;
  float range = length(eye);
  vec3 side = cross(mat3(modelViewMatrix) * tangent / scale, eye);
  float size = length(side);
  float sine = size / max(1e-6, range * length(tangent));
  float wide = max(width, 0.0026 * range / projectionMatrix[1][1]);
  float fade = smoothstep(0.08, 0.8, range) * smoothstep(0.0, 0.24, sine);
  fade *= min(1.0, 0.18 * range / wide);
  seen.xyz += side / max(size, 1e-7) * across * scale * min(wide, 0.18 * range);
  vLight = light * (fade * width / wide);
  vAcross = across;
  vSpine = spine;
  gl_Position = projectionMatrix * seen;
}
