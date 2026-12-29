uniform vec4 uSite;
uniform float uAge;
varying vec3 vCloud;
varying vec4 vColor;

void main() {
  vec3 up = normalize(uSite.xyz / (uAxes * uAxes));
  vec3 east = normalize(vec3(up.z, 0.0, -up.x)), north = cross(up, east);
  float k = float(gl_InstanceID), angle = k * 2.399963;
  float speed = fract(k * 0.373), ring = sqrt(fract(k * 0.75488));
  float power = uSite.w;
  // The observed large plumes rose about 3,000 km. A fan of slower ejecta falls back first.
  float flight = uAge / (640.0 + 420.0 * speed);
  float height = (0.008 + 0.037 * smoothstep(0.18, 0.58, power)) * max(0.0, 4.0 * flight * (1.0 - flight));
  float spread = (0.004 + min(flight, 1.0) * 0.095) * (0.24 + 0.76 * power);
  vec3 fan = ring * (cos(angle) * east + sin(angle) * north);
  vec3 offset = (fan + 0.18 * east - 0.57 * north) * spread;
  vec3 p = uSite.xyz + offset + up * (0.003 + height * (0.46 + 0.54 * speed) - 0.5 * dot(offset, offset));
  vec4 centre = modelViewMatrix * vec4(p, 1.0);
  vec3 eye = toEye(centre.xyz);
  float width = (0.014 + 0.024 * speed) * (0.30 + 0.70 * power) * (0.60 + min(1.0, flight));
  centre.xy += position.xy * min(width, 0.1 * length(eye)) * length(modelViewMatrix[0].xyz);
  gl_Position = projectionMatrix * centre;

  float day = clearOfJupiter(p, uSun * 100.0);
  float alpha = clearOfJupiter(p, eye) * (1.0 - smoothstep(0.81, 1.14, flight));
  float flash = exp(-uAge / 46.0), fallback = (uAge - 540.0) / 140.0;
  vec3 hot = vec3(1.0, 0.26 + 0.48 * flash, 0.055 + 0.41 * flash) * (12.0 * flash + 0.48 * exp(-fallback * fallback));
  vec3 dust = vec3(0.95, 0.74, 0.54) * (0.025 + 0.64 * day) * (0.58 + 0.42 * speed);
  vColor = vec4(hot + dust, alpha * (0.06 + 0.37 * power));
  vCloud = vec3(position.xy, k + flight);
}
