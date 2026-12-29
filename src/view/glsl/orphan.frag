uniform float uPhase;
varying vec3 vNormal, vEye;

void main() {
  vec3 n = normalize(vNormal);
  float limb = 1. - max(0.,dot(n,normalize(vEye)));
  vec3 warp = vec3(noise(n*3.1),noise(n*3.1+25.),noise(n*4.9-36.));
  vec3 p = n * 4.9 + warp * .88;
  float ridges = fbm(p*3.6,5);
  float rock = noise(p) + .59 * ridges;
  float ice = smoothstep(.56,.96, abs(n.y) + .48 * ridges - .12 * rock);
  vec3 albedo = mix(vec3(.005,.007,.015),vec3(.022,.048,.077),smoothstep(-.4,.42,rock));
  albedo = mix(albedo,vec3(.07,.12,.17),ice) * (.68 + ridges);
  vec3 light = albedo + vec3(.046,.145,.32)*pow(limb,5.);

  // The molten fissures follow folded boundaries within patches of young crust.
  float seam = abs(noise(p*1.35 + ridges*.52));
  float hot = smoothstep(.02,.53,noise(p*.49+18.)+.31*ridges);
  float pulse = .76 + .24*cos(uPhase*6. + rock*9. + n.x*18.);
  float width = .018 + hot * pulse * .045 + .009 * sin(33.*ridges);
  float core = 1. - smoothstep(.0,width + min(fwidth(seam),.065),seam);
  vec3 lava = vec3(1.,.091,.011) * (.33*exp(-9.*seam) + 1.8*core);
  lava += vec3(3.2,1.08,.12)*core*core*hot*pulse;
  light += lava * hot * (.37 + .63*pulse) * (1. - ice);

  float lat = abs(.943*n.y + .333*n.z);
  float reflection = exp(-150.*square(lat-.89))*(.5+.32*cos(uPhase*2.+n.x*17.));
  light += vec3(.009,.17,.13)*reflection*(.48+ridges);
  gl_FragColor = vec4(light,1.);
}
