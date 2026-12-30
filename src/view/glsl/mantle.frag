// Applied after the surface shader for rock, Earth and the cloud-covered worlds.
uniform vec4 uStrain;
uniform vec4 uImpact; // surface direction and remaining radius
uniform vec4 uScar;   // the basin remains after the ejecta and heat have faded
uniform float uBlanket;
uniform bool uCloudMark;
uniform float uEmbers, uMelt;

void main() {
  surface();
  if (uStrain.w <= 0.0 && uEmbers <= 0.0 && uMelt <= 0.0 && uImpact.w <= 0.0 && uScar.w <= 0.0) return;
  if (inWedge(vPoint)) return;
  if (uScar.w > 0.0) {
    vec3 local = (vLocal - uScar.xyz) / uScar.w;
    float r = length(local);
    if (r < 2.2) {
      float d = r + 0.09 * noise(local * 8.0) + 0.05 * noise(local * 31.0);
      float basin = 1.0 - smoothstep(0.65, 0.86, d);
      float rim = 1.0 - smoothstep(0.0, 0.16, abs(d - 0.89));
      float rays = smoothstep(.08, .58, noise(local * (22.0 / max(.1, r))));
      float dust = (.24 + .76 * rays) * (1.0 - smoothstep(.9, 2.05, d)) * uBlanket;
      vec3 basalt = (uCloudMark ? vec3(.16,.085,.045) : vec3(.28,.225,.21)) * dot(gl_FragColor.rgb, vec3(.3333));
      float floorShade = uCloudMark ? uBlanket : .2 + .8 * uBlanket;
      float rimLight = uCloudMark ? .12 * uBlanket : .14 + .48 * uBlanket;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, basalt, .85 * basin * floorShade) * (1.0 + rimLight * rim + .44 * dust);
    }
    if (uStrain.w <= 0.0 && uEmbers <= 0.0 && uMelt <= 0.0 && uImpact.w <= 0.0) return;
  }

  // Anchor the fracture network to the spinning crust so it solidifies in place on cooling.
  float s = dot(vPoint, uStrain.xyz);
  float crack = abs(noise(vLocal * 6.0) + 0.26 * noise(vLocal * 25.0) + 0.14 * s);
  float heat = uStrain.w * uStrain.w + uEmbers;
  float seam = 1.0 - smoothstep(0.0, 0.02 + 0.06 * heat + fwidth(crack), crack);
  float crust = smoothstep(-0.45, 0.5, noise(vLocal * 2.3));
  gl_FragColor.rgb += vec3(1.0, 0.22, 0.035) * heat * (0.08 + 4.0 * seam) * (0.2 + crust);

  if (uMelt <= 0.0 && uImpact.w <= 0.0) return;
  float pool = 0.0;
  if (uImpact.w > 0.0) {
    float d = distance(vLocal, uImpact.xyz) / uImpact.w;
    pool = 1.0 - smoothstep(0.12, 1.0, d);
    if (uMelt <= 0.0 && pool == 0.0) return;
  }
  float melt = max(uMelt, pool);
  float rock = fbm(vLocal * 14.0 + crack * 1.7, 4);
  float edge = crack * 0.82 + rock * 0.76 + crust * 0.3;
  float lava = smoothstep(edge, edge + 0.12, melt - 0.12);
  float core = smoothstep(0.40, 1.0, melt);
  float glow = (0.26 + 2.1 * melt) * max(0.08, 0.60 - 1.15 * rock + 0.25 * seam);
  vec3 molten = mix(vec3(0.87, 0.042, 0.003), vec3(1.0, 0.48, 0.10), clamp((0.13 + core * 0.48) * glow, 0.0, 1.0));
  float facing = max(dot(normalize(vNormal), normalize(uEye - vPoint)), 0.0);
  vec3 cinder = gl_FragColor.rgb * (1.0 - 0.95 * smoothstep(0.0, 0.55, melt));
  cinder += vec3(0.54, 0.036, 0.002) * melt * (0.05 + seam + 0.42 * core);
  gl_FragColor.rgb = mix(cinder, molten * glow * (0.4 + 0.65 * facing), lava * smoothstep(0.0, 0.2, melt));
}
