/**
 * Light and paint of a measured port. Tops carry the air photo. Sides were never seen from the air:
 * their place and height are measured, their colour and the ribs drawn on them are an estimate.
 */

export const COMMON = `
uniform vec3 sun;uniform float day,red;uniform sampler2D overview;uniform vec4 overviewAt;
// The overview's alpha falls off softly where the photo ends.
float inside(vec3 p){return texture2D(overview,(p.xz-overviewAt.xy)*overviewAt.zw).a;}
float grain(vec2 p){return fract(sin(dot(floor(p),vec2(12.99,78.23)))*43758.55);}
vec3 linear(vec3 c){return pow(c,vec3(2.2));}
vec3 sunlight(){return mix(vec3(1.5,.62,.26),vec3(1.32,1.24,1.12),smoothstep(.02,.45,sun.y))*smoothstep(-.02,.2,sun.y);}
vec3 lit(vec3 c,vec3 n,float open){vec3 sky=mix(vec3(.018,.028,.055),mix(vec3(.21,.22,.23),vec3(.36,.42,.50),n.y*.5+.5),day);
 return c*(sunlight()*max(dot(n,sun),0.)*mix(1.,open,.4)+sky*open);}
// The photo already holds the shadows of its own hour, so only the brightness follows the sun.
vec3 photoLit(vec3 c,vec3 n){float s=max(dot(n,sun),0.)/max(sun.y,.18);
 return c*(sunlight()*smoothstep(-.02,.5,sun.y)*mix(1.,clamp(.45+.9*s,.35,1.5),.5)+mix(vec3(.018,.028,.055),vec3(.30,.36,.45),day));}
vec3 screen(vec3 c){c=max(c,0.)*1.12;c=c*(1.+c/6.)/(1.+c*.5);c=min(pow(c,vec3(1./2.2)),1.);c=mix(c,c*c*(3.-2.*c),.35);
 // The bridge at night keeps to red light.
 return mix(c,dot(c,vec3(.3,.59,.11))*vec3(.85,.22,.13),red);}
vec3 facing(vec3 p,vec3 eye){vec3 n=normalize(cross(dFdx(p),dFdy(p)));return dot(n,eye-p)<0.?-n:n;}`;

const PHOTO = `
uniform sampler2D near;uniform vec4 nearAt;uniform float nearIn;
vec3 photo(vec2 p){vec3 c=texture2D(overview,(p-overviewAt.xy)*overviewAt.zw).rgb;
 if(nearIn>0.){vec2 u=(p-nearAt.xy)*nearAt.zw;if(u.x>=0.&&u.x<=1.&&u.y>=0.&&u.y<=1.)c=mix(c,texture2D(near,u).rgb,nearIn);}return c;}`;

export const PLAIN_VERTEX = `
centroid varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

export const GROUND_FRAGMENT = `${COMMON}${PHOTO}centroid varying vec3 w;void main(){vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(n.y<0.)n=-n;float a=inside(w);if(a<.01)discard;
 gl_FragColor=vec4(screen(photoLit(linear(photo(w.xz)),n)),a);}`;

export const SOLID_VERTEX = `
attribute vec4 face;attribute vec4 colour;centroid varying vec3 w;varying vec4 f;varying vec4 c0;
void main(){w=position;f=face;c0=colour;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

export const SOLID_FRAGMENT = `${COMMON}${PHOTO}
uniform vec3 eye;centroid varying vec3 w;varying vec4 f;varying vec4 c0;
float line(float x,float half_,float soft){return 1.-smoothstep(half_,half_+soft,abs(x));}
void main(){float a=inside(w);if(a<.01)discard;
 vec3 n=facing(w,eye);float kind=floor(f.z+.5);vec3 o;
 if(kind<.5){if(n.y<0.)n=-n;o=photoLit(linear(photo(w.xz)),n);}
 else{vec3 c=linear(c0.rgb);float u=f.x,v=f.y,len=f.w,fu=fwidth(u),fv=fwidth(v),open=1.;
  float ribs=(1.-smoothstep(.10,.30,fu))*smoothstep(-.2,.6,sin(u*22.4));
  if(kind<1.5){open=.55+.45*smoothstep(0.,3.5,v);c*=1.-.22*line(v-len,0.,.30+fv);}
  else if(kind<2.5||kind>4.5){c*=1.-.30*ribs;c*=1.-.45*(1.-smoothstep(.02,.02+fv,v))-.18*line(u,.10,fu)-.18*line(u-len,.10,fu);
   if(kind>4.5)c*=1.-.5*line(u-len*.5,.02,fu);open=c0.a*.75+.25;}
  else{vec2 cell=vec2(u/(kind<3.5?12.3:2.5),v/2.75);float r=grain(cell+floor(w.x*.02)*7.);
   c=linear(r<.42?vec3(.86,.86,.84):r<.62?vec3(.60,.27,.22):r<.76?vec3(.20,.33,.55):r<.88?vec3(.70,.72,.72):vec3(.45,.20,.18));
   vec2 t=fract(cell),e=fwidth(cell),gap=(1.-smoothstep(vec2(.02),vec2(.02)+e,min(t,1.-t)))*(1.-smoothstep(.3,.8,e));c*=(1.-.6*gap.x)*(1.-.5*gap.y)*(1.-.25*ribs);}
  o=lit(c,n,open);}
 gl_FragColor=vec4(screen(o),a);}`;

export const TREE_VERTEX = `
varying vec3 w,n,c,leaf;void main(){vec4 p=instanceMatrix*vec4(position,1.);w=p.xyz;leaf=position;n=normalize(mat3(instanceMatrix)*normal);c=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*p;}`;

export const TREE_FRAGMENT = `${COMMON}
varying vec3 w,n,c,leaf;
float puff(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float r=0.;for(int k=0;k<8;k++){vec3 d=vec3(mod(float(k),2.),mod(floor(float(k)/2.),2.),floor(float(k)/4.));vec3 q=mix(1.-f,f,d);r+=q.x*q.y*q.z*fract(sin(dot(i+d,vec3(12.98,78.2,37.7)))*43758.5);}return r;}
void main(){float a=inside(w);if(a<.01)discard;float close=1.-smoothstep(.15,.6,fwidth(w.x)+fwidth(w.z));
 float h=puff(w*1.7)*.6+puff(w*4.3)*.4;vec3 m=normalize(n+(vec3(puff(w*2.3+3.),puff(w*2.3+9.),puff(w*2.3+17.))-.5)*1.3*close);
 vec3 o=lit(linear(c)*1.75*mix(1.,.45+1.1*h,close),m,.6+.4*smoothstep(-.9,.6,leaf.y));
 if(leaf.y<-.62&&dot(leaf.xz,leaf.xz)<.012)o=lit(vec3(.10,.075,.055),n,.8);gl_FragColor=vec4(screen(o),a);}`;

export const BEAM_VERTEX = `
varying vec3 w,n,c;void main(){vec4 p=instanceMatrix*vec4(position,1.);w=p.xyz;vec3 s=vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz));
 n=normalize(mat3(instanceMatrix)*(normal/s));c=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*p;}`;

export const BEAM_FRAGMENT = `${COMMON}
varying vec3 w,n,c;void main(){if(inside(w)<.5)discard;gl_FragColor=vec4(screen(lit(linear(c),normalize(n),1.)),1.);}`;
