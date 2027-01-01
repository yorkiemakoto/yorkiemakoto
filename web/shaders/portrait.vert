attribute vec4 point;
attribute vec4 surface;
attribute vec4 mouth;
attribute vec4 eyes;
attribute vec4 kinetics;
uniform vec2 scale;
uniform vec2 rotation;
uniform float center;
uniform float clock;
uniform float assembly;
varying vec3 streak;
uniform float pixelSize;
uniform vec4 sound;
uniform vec3 expression;
uniform vec3 gesture;
uniform vec4 waves;
varying vec3 tint;
varying float opacity;
varying float flare;
#include "interaction.glsl"

float bell(float x) {return exp(-x*x);}
float crest(float radius) {
  vec4 distanceToRing = (waves-vec4(radius)) * 2.9;
  return dot(exp(-distanceToRing*distanceToRing),vec4(.88,.63,.47,.35));
}

// Two coiling streams, each split into narrow strands. Radius controls
// angular lead and depth, so foreground grains travel faster in projection.
vec3 formation(vec3 target, float t, float land, float spread, float side) {
  float seed=point.w;
  float ring=kinetics.x;
  float strand=floor(kinetics.z*5.)-2.;
  float dust=kinetics.z*5.-floor(kinetics.z*5.)-.5;
  float gather=smoothstep(.0,.265,t);
  float width=.09+1.9*seed*seed;
  float fly=smoothstep(land-.43,land,t);
  float radius=(.1+.89*ring+.16*dust*seed)*(1.-.42*smoothstep(.12,.72,t));
  float theta=ring*4.65-t*(5.7+2.4*(1.-ring))+.115*strand;
  theta+=dust*(width+4.4*(1.-gather));
  float u=side*cos(theta)*radius;
  float v=side*sin(theta)*radius;
  float x=u*spread;
  float y=.78+v*2.45+u*1.12+.19*strand+1.55*width*dust;
  y+=.35*sin(2.*theta+t*4.)+(1.-gather)*(seed-.5)*3.9;
  vec3 orbit=vec3(x,y,v*4.25+width*dust);
  vec3 position=mix(orbit,target,fly);
  position.z+=3.3*sin(3.141593*fly)*seed;
  position.y+=side*1.35*sin(3.141593*fly)*cos(theta);
  return position;
}

void main() {
  vec3 p = point.xyz;
  vec3 n = normalize(surface.xyz);
  float seed = point.w;
  float thinking = expression.x;
  float speaking = expression.y;
  float blink = expression.z;
  float level = sound.x;
  float jaw = sound.y;
  float rounding = sound.z;
  float air = sound.w;

  // Jaw hinge, lip closure, rounding, and a small widening for consonants.
  // A breath raises the brows and the cheeks very slightly. Keep their
  // timing independent from the faster jaw and lip articulation.
  float side=abs(p.x);
  float cheek=bell((side-.51)*3.95)*bell((p.y-.47)*4.8)*(1.-surface.w);
  float brow=bell((side-.67)*2.25)*bell((p.y-2.13+.095*p.x*p.x)*5.)*(1.-surface.w);
  float lift=gesture.x;
  float smile=(.035+.039*speaking+.028*lift-.018*thinking-.02*rounding);
  p.y += mouth.x*jaw + eyes.x*blink + smile*cheek;
  p.y += brow*(.058*lift+.055*thinking)*(.9+.18*p.x);
  p.x += eyes.z*gesture.y;
  p.y += eyes.z*gesture.z;
  p.x *= 1.+mouth.y*(air*.10-max(rounding*.39,rounding*.18)+jaw*.04);
  p.z += mouth.y*(rounding*.136+jaw*.044)-mouth.z*jaw*.063;
  float distanceToMouth = length((p.xy-vec2(0.,.44))*vec2(.97,1.06));
  float voiceWave = crest(distanceToMouth) * speaking * smoothstep(.3,.83,distanceToMouth);
  float forehead = bell((p.y-2.45)*1.12);
  float thought = thinking*forehead*(.55+.45*sin(4.1*p.x+2.4*p.y+clock*3.));
  // Different clocks for adjacent points, with a new jump height and
  // azimuth at every landing. Both ends of the flight have zero velocity.
  float movement = surface.w;
  float mobility = kinetics.w;
  float cycle = clock*kinetics.y+kinetics.x;
  float progress = fract(cycle);
  float variation = fract(kinetics.z+floor(cycle)*.618034);
  float spring = smoothstep(0.,.31,progress)*(1.-smoothstep(.31,1.,progress));
  float pitchAngle = kinetics.z*6.283185+floor(cycle)*2.399963+progress*2.85;
  float phase = clock*(2.57+2.29*kinetics.z)+seed*32.;
  float swell = sin(2.95*p.x+1.77*p.y+clock*2.87+1.31*sin(p.z+clock*1.13));
  float eddy = sin(3.25*p.y-1.28*p.x-clock*2.17);
  float charge = .5+.31*swell+.19*eddy;
  float packet = smoothstep(.32,.89,charge);
  float freeFlight = smoothstep(.76,1.,variation);
  float height = .024+.059*variation+.68*mobility*freeFlight*freeFlight*freeFlight;
  float jump = spring*height*mobility*(.53+.9*packet+.55*voiceWave+.65*thought);
  float mote = smoothstep(.032,.4,jump);
  float mask = smoothstep(-3.78,-1.38,p.y);
  float dissolve = (1.-mask)*seed;

  // Drift continues through each landing. Small tangent offsets loosen
  // the horizontal scan rows without displacing the lip seam or the eyes.
  vec3 drift = vec3(sin(phase),cos(phase*.83+kinetics.x*12.),sin(phase*.71+seed*9.));
  vec3 flight = n*(.68+.34*seed)+vec3(.68*cos(pitchAngle)+.16*sign(p.x),
                  .54+.44*sin(pitchAngle)+.27*thought,.33*sin(pitchAngle+.9));
  flight.y *= 1.-.58*smoothstep(2.81,3.8,p.y);
  p += drift*(.004+.018*mobility) + flight*jump;
  // A swell carries neighboring grains together, including between jumps.
  vec3 flow=vec3(.036*eddy,.051*swell+.054*packet,.031*eddy);
  vec3 tangent=flow-n*dot(n,flow);
  p += mobility*(.41+.59*seed)*tangent;
  p += n*mobility*(.012*swell+.008*eddy+.032*voiceWave);
  p.x += dissolve*(seed-.5)*1.24;
  p.y += .023*sin(clock*1.45+.5*p.x)*smoothstep(1.,3.5,-p.y)-dissolve*.44;
  float yaw=rotation.x, pitch=rotation.y;
  mat3 ry=mat3(cos(yaw),0.,-sin(yaw), 0.,1.,0., sin(yaw),0.,cos(yaw));
  mat3 rx=mat3(1.,0.,0., 0.,cos(pitch),sin(pitch), 0.,-sin(pitch),cos(pitch));
  // The neck follows the head while the shoulders stay planted.
  vec3 v = mix(p,rx*ry*p,smoothstep(-2.4,-.46,p.y));
  n = rx*ry*n;
  streak=vec3(0.);
  float incoming=0., arrival=0., ignite=0.;
  float arm=kinetics.y<.895?-1.:1.;
  float land=0., spread=0.;
  vec3 target=v;
  if (assembly<1.) {
    float range=length(vec2(abs(point.x)-.57,point.y-1.73));
    land=.47+.27*smoothstep(.0,4.85,range)+.235*kinetics.x+.02*seed;
    incoming=1.-smoothstep(land-.12,land,assembly);
    arrival=bell((assembly-land+.025)*22.);
    ignite=bell((range-(assembly-.605)*15.)*2.5)*smoothstep(land-.08,land,assembly);
    spread=min(10.,.99/scale.x);
    v=formation(target,assembly,land,spread,arm);
  }
  float perspective=17./(17.-v.z);
  vec2 projected=v.xy*perspective;
  float protect=max(eyes.y,mouth.y);
  float loose=(.03+.1*movement+(.24+.57*movement)*smoothstep(.77,1.,seed))*(1.-protect);
  vec2 light=interact(projected,seed,loose);
  gl_Position=vec4(projected*scale+vec2(0.,center),-v.z*.1,1.);

  // Grazing light picks up the silhouette. Keep the front-facing features
  // legible instead of mixing the far side of the scan into the cheeks.
  float key=max(dot(n,normalize(vec3(-.77,.91,.78))),0.);
  float fill=max(dot(n,normalize(vec3(.97,.25,.14))),0.);
  float rim=pow(1.-max(n.z,0.),2.);
  float face=smoothstep(-.04,.28,n.z);
  float crown=clamp((point.y+1.1)*.23,0.,1.);
  vec3 cool=mix(vec3(.25,.37,.78),vec3(.70,.85,1.),key);
  vec3 lilac=mix(vec3(.62,.47,.96),vec3(.96,.87,1.),key);
  tint=mix(cool,lilac,smoothstep(-1.8,1.4,p.x)*.72+.12*crown);
  tint+=vec3(.24,.08,.23)*fill+vec3(.12,.15,.24)*rim;
  tint=mix(tint,vec3(.77,.51,1.),thought*.86);
  tint=mix(tint,vec3(.42,.94,1.),speaking*(.12+.22*key+.26*voiceWave));
  tint+=vec3(.08,.16,.19)*voiceWave;
  float skin=(.12+.79*key+.13*fill+.35*rim)*(.65+.35*seed);
  float glimmer=spring*(.34+.66*variation);
  float current=.73+.18*packet+.11*glimmer;
  opacity=skin*current*face*mask;
  opacity+=face*mask*(thought*.32+voiceWave*.27+speaking*.05);
  float eyeLight=eyes.w*(1.-blink);
  float sclera=max(0.,eyes.y-eyes.z)*(1.-blink);
  opacity*=1.-.27*eyes.y-.43*eyes.z;
  opacity+=eyeLight*.7+.14*sclera;
  tint+=vec3(.1,.16,.15)*sclera;
  tint+=vec3(.14,.27,.32)*eyeLight;
  tint=mix(tint,vec3(.82,.86,1.),mouth.w*(.45+.24*level));
  opacity*=1.-mouth.w*.23;
  opacity+=mouth.w*(.115+.17*jaw)*smoothstep(-.02,.6,n.z);
  // Each rising crest briefly picks up light, then cools as it falls.
  flare=smoothstep(.54,.96,glimmer)*(.21+mobility*.79)*(.61+.39*packet);
  tint+=vec3(.10,.15,.22)*glimmer*(.32+charge);
  tint=mix(tint,vec3(.79,.95,1.),flare*.49);
  opacity*=.84+.06*sin(phase*1.68)+.19*glimmer;
  opacity+=.083*glimmer*face*mask*mobility;
  opacity=mix(opacity,(.13+.24*glimmer)*face*mask,mote)+.24*flare*face*mask;
  illuminate(light,face*mask*(.78+.22*movement)*(1.-.62*protect));
  gl_PointSize=pixelSize*perspective*(.64+.16*light.y+.44*seed+rim*.16+.1*eyeLight+.23*glimmer-mote*.21+.09*voiceWave)*(1.+1.9*flare);

  if (assembly<1.) {
    float start=fract(kinetics.y*57.)*.13;
    float reveal=smoothstep(start,start+.135,assembly);
    float gem=smoothstep(.91,.995,seed);
    float thread=1.-smoothstep(.08,.36,seed);
    vec3 ice=vec3(.29,.79,1.), violet=vec3(.69,.4,1.);
    vec3 hue=mix(ice,violet,.5+.5*arm);
    float flash=(.35*arrival+.25*ignite)*(1.-smoothstep(.94,1.,assembly));
    tint=mix(tint,hue+.31*gem+vec3(.21,.20,.10)*thread,incoming)+flash*vec3(.63,1.,1.);
    float density=(.115+.135*kinetics.x+.45*gem+.43*thread)*(.76+.24*sin(seed*132.+assembly*17.));
    opacity=mix(opacity,density,incoming)*reveal + flash*face*mask;
    flare=mix(flare,.67*gem,incoming)+.26*arrival;
    gl_PointSize=mix(gl_PointSize,pixelSize*(.52+.43*seed+.34*thread+gem*.6)*perspective,incoming);
    if(incoming>.01 && seed>.91) {
      vec3 prev=formation(target,max(0.,assembly-.007),land,spread,arm);
      vec2 delta=(v.xy*perspective-prev.xy*17./(17.-prev.z))*vec2(1.,-1.);
      float distance=length(delta);
      float stretch=min(7.,distance*13.)*incoming*gem;
      if (stretch>.02) {
        streak=vec3(delta/distance,1.+stretch);
        gl_PointSize*=1.+stretch;
      }
    }
  }
}
