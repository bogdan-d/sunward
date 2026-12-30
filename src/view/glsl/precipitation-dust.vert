uniform vec4 uFeet[COLUMNS];
uniform vec3 uUp,uEast,uLight;
uniform float uTime,uStorm;
varying vec3 vPuff;
varying vec4 vColor;

void main() {
  int index = gl_InstanceID / PARTICLES;
  vec4 foot = uFeet[index];
  if (foot.w == 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
  float k = float(gl_InstanceID % PARTICLES), seed = float(index)*2.39996;
  float scale = 1.+.33*sin(7.*float(index));
  float lane = k/float(PARTICLES);
  bool grain = lane >= .6;
  bool skirt = lane < .13;
  float phase = fract(k*.754878 + seed);
  float speed = .84 + .3*fract(k*.56984);
  // A low spreading skirt feeds two rising, widening ropes of suspended dust.
  float age = fract(phase + uTime*speed*(skirt ? .32 : grain ? .105 : .051));
  float h = skirt ? .055*age : grain ? age*age*.59 : age;
  float radius = .005 + .013*h + .006*h*h;
  float spin = uTime*(1.12+.22*sin(seed)) + seed;
  float angle = spin + 13.*h + (grain || skirt ? k*2.4 : mod(k,2.)*3.14159);
  float orbit = skirt ? .033-.023*age : radius*(grain ? .8+1.5*phase : .45+.32*phase);
  vec2 axis = vec2(.036,-.018)*h*h + h*.009*vec2(sin(9.*h-spin*.37),cos(12.*h+seed));
  vec2 offset = axis + orbit*vec2(cos(angle),sin(angle));
  vec3 at = foot.xyz + scale*(uUp*h*.215 + uEast*offset.x + cross(uUp,uEast)*offset.y);
  vec4 centre = modelViewMatrix*vec4(at,1.);
  float unit = length(modelViewMatrix[0].xyz);
  float range = length(centre.xyz)/unit;
  float size = scale*(skirt ? .014 : radius*(1.2+.65*phase));
  if (grain) size = .00013*speed + range*.00155;
  centre.xy += position.xy * min(size,range*.16) * unit;
  gl_Position = projectionMatrix*centre;
  vPuff = vec3(position.xy,grain ? -1. : k+age);
  float rise = smoothstep(0.,skirt ? .17 : .045,age)*(1.-smoothstep(.59,1.,age));
  float cabin = max(.005,abs(projectionMatrix[3].z)*60./unit);
  float alpha = rise*uStorm*foot.w*smoothstep(cabin,cabin+.027,range)*(grain ? .83 : 51./float(PARTICLES));
  float shade = .83+.56*cos(angle)+.26*phase;
  vec3 dust = mix(vec3(.21,.054,.024),vec3(1.,.58,.26),h);
  if (grain) dust = mix(vec3(.21,.055,.018),vec3(1.7,.87,.28),phase);
  vColor = vec4(dust*(.17+1.7*uLight)*shade,alpha);
}
