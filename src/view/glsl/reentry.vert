uniform vec3 uAxes;
uniform mat4 uFrame;
uniform float uTime, uHeat;
uniform bool uBridge;
varying vec3 vEye, vNormal;
varying vec4 vStream;
varying float vWindow;

void main() {
  // A rounded detached bow opens into a rippling skirt downstream.
  float a = 6.2831853 * uv.x;
  vec2 spoke = vec2(cos(a), sin(a));
  float s = 6.0 * uv.y * uv.y;
  float arc = 1.5707963 * min(1.0, s);
  float tail = max(0.0, s - 1.0);
  float drift = s * 3.2 - uTime * 4.0;
  float curl = sin(5.0*a + drift) * cos(3.0*a - 0.6*drift) + 0.4*sin(11.0*a + drift);
  float r = sin(arc) + 0.11*tail + (0.024 + tail*0.02) * smoothstep(0.3, 1.6, s) * curl;
  mat3 frame = mat3(uFrame);
  float z = -cos(arc) + tail * (1.2 + 0.55*uHeat) / length(uAxes * frame[2]);
  vec3 p = uAxes * (frame * vec3(r * spoke, z));
  vec3 n = frame * vec3(sin(arc) * spoke, -cos(arc) - 0.09*smoothstep(0.7, 1.2, s));
  vNormal = normalize(normalMatrix * (n / uAxes));
  vec4 eye = modelViewMatrix * vec4(p, 1.0);
  vEye = -eye.xyz / length(modelViewMatrix[0].xyz);
  vStream = vec4(spoke, uv.x, s);
  // Clear a cone around the ship's boresight, independent of headset rotation.
  vWindow = uBridge ? 0.65 * smoothstep(-0.96, -0.75, normalize(p).z) : 1.0;
  gl_Position = projectionMatrix * eye;
}
