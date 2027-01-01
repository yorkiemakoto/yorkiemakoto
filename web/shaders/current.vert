attribute vec4 path;
uniform float clock;
uniform float assembly;
varying vec3 streak;
uniform vec2 scale;
uniform float center;
uniform float pixelSize;
uniform vec3 expression;
uniform vec4 waves;
varying vec3 tint;
varying float opacity;
varying float flare;
#include "interaction.glsl"

void main(){
  float seed=path.x;
  float side=path.y;
  float band=path.z;
  float scatter=path.w;
  float speaking=expression.y;
  float thinking=expression.x;
  float t=fract(seed+clock*(.035+.014*band));
  float spread=1./scale.x;
  float x=side*mix(1.38,spread+1.,t);
  float clockSide=clock+side*.83;
  vec4 distanceToPulse = (waves-vec4(abs(x)))*1.95;
  float beat=dot(exp(-distanceToPulse*distanceToPulse),vec4(1.,.8,.55,.37))*speaking;
  float sway=.58*sin(5.3*t-clockSide*.89+band*2.8)+.28*cos(9.4*t-clockSide*1.14);
  float bend=sin(8.*t-clockSide*1.16+band*1.6);
  float y=-.63+.55*sin(t*4.3+side*.32)+sway*(.62+speaking*.65)+scatter*(.13+t*.38);
  y+=beat*.49*bend+speaking*.45+.32*band+.14*sin(11.*t+band-clockSide);
  float angle=t*6.28318+clockSide*.58+band*.42;
  float focusX=side*(1.94+(.39+band*.16)*cos(angle)+.26*scatter);
  float focusY=1.75+1.46*sin(angle)+.26*scatter+.32*band+.37*cos(angle*2.);
  float sparkle=.5+.5*sin(seed*1003.+clock*1.7);
  // A few motes separate from the trails and spiral upwards.
  float drift=smoothstep(.38,1.52,abs(scatter));
  y+=drift*(.68+.79*sin(t*9.-clock*.65)+.46*scatter+speaking*.6);
  vec2 position=mix(vec2(x,y),vec2(focusX,focusY),thinking);
  vec2 light=interact(position,fract(seed*347.28),1.);
  gl_Position=vec4(position*scale+vec2(0.,center),.68,1.);
  tint=mix(vec3(.47,.61,1.),vec3(.78,.56,1.),.48+band*.34+side*.14);
  tint=mix(tint,vec3(.36,.91,1.),speaking*(.5+.38*beat));
  tint+=vec3(.15,.11,.16)*beat;
  float edge=smoothstep(.0,.13,t)*(1.-smoothstep(.45,.92,t));
  float softness=.14+.86*exp(-abs(scatter)*1.5)+drift*sparkle*.73;
  float wisps=.18+.12*sin(angle)+.09*sin(angle*3.+clock*1.7);
  opacity=mix(edge*(.27+speaking*.21+.36*beat),wisps,thinking)*softness;
  opacity*=.78+.22*cos(t*54.+clock*2.);
  illuminate(light,softness*mix(edge,1.,thinking));
  streak=vec3(0.);
  flare=0.;
  if(assembly<1.) {
    float front = (assembly-.53)*2.85;
    float wave = exp(-pow(abs(t-front)*9.,2.));
    opacity *= smoothstep(t-.13,t+.24,front) * (1.+2.1*wave);
    tint += wave*vec3(.25,.36,.28);
  }
  gl_PointSize=pixelSize*(.45+.26*light.x+.18*light.y+.19*band+.26*softness+.18*beat+drift*.3*sparkle);
}
