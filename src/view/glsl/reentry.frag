uniform float uTime, uHeat;
varying vec3 vEye, vNormal;
varying vec4 vStream;
varying float vWindow;

void main() {
  float s = vStream.w;
  float rim = 1.0 - abs(dot(normalize(vEye), normalize(vNormal)));
  float bow = 1.0 - smoothstep(0.32, 1.55, s);
  float spread = smoothstep(0.08, 0.72, s);
  float travel = s * 1.45 - uTime * 2.1;
  vec3 q = vec3(vStream.xy * 3.8, travel);
  float eddy = noise(q);
  float folds = noise(vec3(q.xy * 4.2 + eddy, travel * 1.33));
  float smoke = smoothstep(-0.45, 0.48, eddy + 0.55*folds);
  // Warp narrow streamlines with the same eddies. Filter them away at subpixel widths.
  float phase = vStream.z * 49.0 + 0.78*eddy + 0.24*folds;
  float pixel = fwidth(phase);
  float width = 0.068 + 0.48*pixel;
  float thread = (1.0 - smoothstep(0.0, width, abs(fract(phase) - 0.5)))
    * (0.068 / width) * (1.0 - smoothstep(0.16, 0.65, pixel));
  #ifndef LEAN
    float fine = noise(vec3(q.xy * 9.0 + folds, travel * 1.9));
    thread *= 0.95 + 0.72*fine;
    smoke *= 1.0 + 0.2*fine;
  #endif

  float veil = mix(0.5, smoke, spread);
  float strands = spread * thread * (0.14 + 1.8*veil);
  float lip = rim*rim*rim*rim * bow;
  float glow = (0.06 + 0.28*veil) * bow + (0.025 + 0.32*veil*veil) * spread;
  vec3 gas = mix(vec3(0.87, 0.036, 0.013), vec3(1.5, 0.39, 0.062), veil);
  vec3 core = mix(vec3(1.0, 0.15, 0.04), vec3(1.9, 1.04, 0.43), uHeat * (0.38 + 0.62*bow));
  vec3 light = gas * glow + core * (strands + 0.29*bow*bow);
  light += vec3(0.56, 1.05, 2.0) * lip * (0.7 + 0.75*veil);
  float wake = 1.0 - smoothstep(0.8, 5.2 + 0.8*eddy, s);
  float column = smoothstep(0.16, 0.72, length(vEye));
  gl_FragColor = vec4(light * uHeat * vWindow * column * wake, 1.0);
}
