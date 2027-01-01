precision mediump float;
varying vec3 tint;
varying float opacity;
varying float flare;
void main(){
  vec2 uv=gl_PointCoord*2.-1.;
  float radius=dot(uv,uv);
  if(radius>=1. || opacity<.012) discard;
  float core=1.+1.9*flare;
  float light=1.-smoothstep(.09,1.,radius*core*core);
  light+=flare*.28*(1.-radius)*(1.-radius);
  gl_FragColor=vec4(tint,opacity*light);
}
