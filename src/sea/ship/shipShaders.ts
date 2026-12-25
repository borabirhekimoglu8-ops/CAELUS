// The ship on the horizon sea: painted steel and glass under the hour's own sky, with its shadow, its reflection
// in the waves, its foam and its wake. Carried over from the approved shipyard design.
import { HEAD, SKYF } from '../shaders';

export const SHIP_VS = `${HEAD}in vec4 g;layout(location=1)in vec3 nm;layout(location=2)in vec2 tc;layout(location=3)in vec3 co;layout(location=4)in vec2 ms;uniform mat4 vp;uniform mat3 B;uniform vec3 P;uniform float eye,ay;out vec3 W,N,O,No;out vec2 q;out vec3 v;flat out vec2 m;
void main(){O=g.xyz;No=nm;W=B*g.xyz+P;N=B*nm;q=tc;v=co;m=ms;vec3 w=W;if(ay>.5)w.y=-w.y;gl_Position=vp*vec4(w-vec3(0,eye,0),1);}`;

/** `rays` directions of sky light, each with a shadow map of its own. */
export const shipFragment = (rays: number) => `${HEAD}precision highp sampler2DArrayShadow;precision highp sampler2DShadow;
${SKYF}in vec3 W,N,O,No;in vec2 q;in vec3 v;flat in vec2 m;out vec4 o;uniform mat3 B;uniform sampler2D tA,tB,tM,d0,d1,d2;uniform sampler2DArrayShadow gk;uniform sampler2DShadow gs;uniform mat4 gm;uniform vec3 gd[${rays}];uniform mat4 gy[${rays}];uniform sampler3D nz;
uniform vec3 LL,cz;uniform float eye,ay,fz,holo,kay,insa,boyu,kal;uniform vec2 off,kz,bridge;
void main(){vec2 X=W.xz+off;float hh=texture(d0,X/LL.x).y+texture(d1,X/LL.y).y+texture(d2,X/LL.z).y;if(ay>.5?W.y<.05:W.y<hh*.8-.04)discard;if(cz.x>.5&&O.z*cz.z>cz.y)discard;if(O.y>insa)discard;
 vec3 V=normalize(W-vec3(0,eye,0)),n=normalize(N),no=normalize(No);float ic=0.;if(dot(n,V)>0.){n=-n;no=-no;ic=1.;}
 vec3 al=v;float a=1.,cam=0.,ro=.42,yan=0.;
 if(m.x<.9){vec4 t=m.x<.25?texture(tA,q):texture(tB,q);al=pow(t.rgb,vec3(2.2));al*=mix(kz.x,kz.y,smoothstep(.35,.8,no.x));al=max(mix(vec3(dot(al,vec3(.3,.59,.11))),al,1.22),0.);al=min(al,vec3(.86));cam=1.-t.a;}
 else if(m.x<1.5)al=v;
 else if(m.x<2.5){vec2 p=abs(q-vec2(.5,.46))-vec2(.21,.15);float e=length(max(p,0.))+min(max(p.x,p.y),0.)-.04,w=fwidth(e);cam=smoothstep(w,-w,e);al*=1.-.35*smoothstep(.05+w,.0,abs(e))*(1.-cam);al*=1.-.18*smoothstep(.985,1.,1.-q.y);}
 else if(m.x<3.5){ro=.75;al*=.86+.28*texture(nz,vec3(O.xz*.35,.3)).r;}
 else if(m.x<4.5){float w=fwidth(q.y)*.9,wx=fwidth(q.x)*.9;float r=max(max(smoothstep(.035+w,.035,q.y),smoothstep(.02+w,.02,abs(q.y-.36))),smoothstep(.02+w,.02,abs(q.y-.68)));r=max(r,smoothstep(.03+wx,.03,abs(fract(q.x)-.5)));a=mix(r,.22,smoothstep(.15,.6,w));if(a<.02)discard;}
 else if(m.x<5.5)ro=.6;
 else{float M=texture(tM,q).r;a=smoothstep(.30,.62,M);if(a<.02)discard;al=pow(texture(tA,q).rgb,vec3(2.2))*kz.x;ro=.6;}
 if(m.x<.9&&kal>.5){/* the plates' faint waviness, seen only in the glint */vec2 p=vec2(O.x,O.y)*vec2(.055,.09);float e=.02,h0=texture(nz,vec3(p,.6)).r;n=normalize(n+B*vec3(texture(nz,vec3(p+vec2(e,0),.6)).r-h0,texture(nz,vec3(p+vec2(0,e),.6)).r-h0,0.)*.16*(1.-cam));}
 vec3 L=sun.y>-.03?sun:moon,lc=sun.y>-.03?sunC:vec3(.62,.7,.85)*.045*ml;float bu=textureLod(pano,pu(L),2.).a;
 /* light of the sky from ${rays} directions, each with the ship's own shadow */
 vec3 P0=O+no*.22;float at=0.,ag=0.;vec3 bd=vec3(0);for(int i=0;i<${rays};i++){float c=dot(no,gd[i]);if(c<=0.)continue;vec4 s=gy[i]*vec4(P0,1);vec3 u=s.xyz*.5+.5;float k=texture(gk,vec4(u.xy,float(i),u.z-.002));at+=k*c;ag+=c;bd+=gd[i]*c*(k+.08);}
 float vis=ag>0.?at/ag:.25;vis=mix(vis,1.,.05);vec3 bn=B*normalize(bd+no*.3);
 vec3 gokI=sky(normalize(vec3(bn.x,max(bn.y,.12),bn.z)),4.5).rgb*.62+amb*(.30+.36*max(n.y,0.));vec3 su=(vec3(.02,.06,.075)*.9+.05)*(amb+lc*max(L.y,0.)*.4);
 vec3 E=gokI*vis*(.62+.38*clamp(.5+.5*n.y+.25,0.,1.))+su*clamp(.5-.5*n.y,0.,1.)*1.2;
 float nl=max(dot(n,L),0.),gun=0.;if(nl>0.){vec4 s=gm*vec4(P0,1);vec3 u=s.xyz*.5+.5;vec2 px=vec2(1./2048.);for(int i=0;i<4;i++)gun+=texture(gs,vec3(u.xy+px*(vec2(i&1,i>>1)*1.6-.8),u.z-.0012));gun*=.25;}
 gun*=mix(.12,1.,bu);
 if(ic>.5&&cz.x>.5){al=vec3(.13,.15,.16);cam=0.;ro=.8;}
 ro=mix(ro,.05,cam);al=mix(al,vec3(.012,.016,.02),cam*.92);
 /* wet band above the waterline */float is=exp(-max(W.y-hh-.12,0.)*2.4)*(1.-ay);al*=mix(1.,.55,is);ro=mix(ro,.12,is);
 vec3 dif=al*(E+lc*nl*gun*.34);
 vec3 r=reflect(V,n);float nv=max(dot(n,-V),.02),F=.04+(.96-ro*.6)*pow(1.-nv,5.);if(cam>.0)F=mix(F,.05+.95*pow(1.-nv,5.),cam);
 vec3 rs=r.y>0.?sky(normalize(vec3(r.x,max(r.y,.02),r.z)),mix(1.,5.,ro)).rgb:mix(sky(normalize(vec3(r.x,.03,r.z)),3.).rgb*.55,su,min(1.,-r.y*2.5));
 {float y=dot(rs,vec3(.3,.6,.1))*ex;rs/=1.+max(y-.8,0.)*.9;}/* glass mirrors the sky, it does not glow */
 float so=mix(clamp(vis*1.25,0.,1.),1.,cam*.45);vec3 H=normalize(L-V);float a2=ro*ro*ro*ro,nh=max(dot(n,H),0.),dd=nh*nh*(a2-1.)+1.,D=a2/(3.14159*dd*dd+1e-6);
 vec3 e=dif*(1.-F)+rs*F*so*mix(.55,1.,max(cam,is))+lc*gun*nl*mix(min(D,2.5),min(D,60.),max(cam,is))*F*.34*.22/max(nv,.25);
 if(ic>.5&&cz.x>.5)e*=.5;
 float ck=cam;if(fz>.0&&m.x<.9){vec2 z=vec2(1.1)/vec2(textureSize(tA,0));ck=0.;for(int i=0;i<4;i++){vec2 u=q+z*(vec2(i&1,i>>1)*2.-1.);ck+=.3*(1.-(m.x<.25?texture(tA,u).a:texture(tB,u).a));}ck=max(ck,cam)*smoothstep(3.2,4.2,O.y);}
 /* the bridge keeps its windows dark at night, so the watch can see out */
 ck*=1.-step(bridge.x,O.y)*step(O.y,bridge.y);
 if(fz>.0&&ck>.05){float hs=fract(sin(dot(floor(vec2(O.x/2.6,O.y/2.75)),vec2(12.99,78.23)))*43758.5);e+=mix(vec3(1.,.62,.28),vec3(1.,.80,.52),hs)*fz*smoothstep(.10,.42,ck)*(hs>.22?.7+1.1*hs:.05)/ex;}
 if(fz>.0&&m.x>2.5&&m.x<3.5)e+=al*vec3(1.,.72,.42)*fz*.10/ex*(1.-vis);
 e=mix(sky(normalize(vec3(V.x,.012,V.z)),1.).rgb,e,exp(-length(W-vec3(0,eye,0))/26e3));
 vec3 k=tone(e);
 if(kay>.0){float g=dot(k,vec3(.3,.6,.1));bool sis=m.y>2.5,rul=!sis&&(m.y>1.5||(m.x>.4&&m.x<.9&&m.y>1.5));vec3 c=sis?vec3(.55,.64,.97):(rul?vec3(.96,.70,.30):(m.y<.5?vec3(.93,.95,.97):vec3(.30,.86,.80)));if(rul){float s=fract((gl_FragCoord.x+gl_FragCoord.y)/9.);c*=s<.5?1.:.72;}if(sis){float s=fract((gl_FragCoord.x-gl_FragCoord.y)/7.);c*=s<.5?1.:.74;}k=mix(k,c*(.25+.85*g),kay*.86);}
 if(holo>.0){float y=fract(W.y*.55);k=mix(k,vec3(.34,.88,.82)*(.35+.65*dot(k,vec3(.3,.6,.1))),holo);a*=mix(1.,.35+.5*smoothstep(.75,1.,y),holo);}
 float kn=insa-O.y;if(insa<boyu)k=mix(k,vec3(1.,.86,.52),smoothstep(.55,.0,kn));
 o=vec4(k*a,a);}`;

/** Depth only, for the shadow maps. Rails let the light through. */
export const DEPTH_VS = `#version 300 es
in vec4 g;layout(location=4)in vec2 ms;uniform mat4 gm;out float k;void main(){k=ms.x;gl_Position=gm*vec4(g.xyz,1);}`;
export const DEPTH_FS = `#version 300 es
precision highp float;in float k;void main(){if(k>3.5&&k<4.5)discard;}`;

/** Navigation lights: a bright core with a small halo. */
export const LIGHT_VS = `${HEAD}in vec4 g;layout(location=1)in vec3 nm;uniform mat4 vp;uniform mat3 B;uniform vec3 P;uniform float eye,ay,bp;out vec3 c;void main(){vec3 w=B*g.xyz+P;if(ay>.5)w.y=-w.y;gl_Position=vp*vec4(w-vec3(0,eye,0),1);gl_Position.z-=.6;float d=length(w-vec3(0,eye,0));gl_PointSize=clamp(bp*9./d*g.w,7.,bp*.075);c=nm;}`;
export const LIGHT_FS = `${HEAD}in vec3 c;out vec4 o;uniform float A;void main(){float r=length(gl_PointCoord-.5)*2.;float g=exp(-r*r*26.)*1.4+exp(-r*4.2)*.42*smoothstep(1.,.5,r);o=vec4(mix(c,vec3(1),clamp(exp(-r*r*60.),0.,.8))*g*A,g*A*.3);}`;

/** The lines of the wireframe. */
export const LINE_VS = `${HEAD}in vec4 g;uniform mat4 vp;uniform mat3 B;uniform vec3 P;uniform float eye,ay;out vec3 W;void main(){W=B*g.xyz+P;vec3 w=W;if(ay>.5)w.y=-w.y;gl_Position=vp*vec4(w-vec3(0,eye,0),1);}`;
export const LINE_FS = `${HEAD}in vec3 W;out vec4 o;uniform sampler2D d0,d1,d2;uniform vec3 LL;uniform vec2 off;uniform float ay;void main(){vec2 X=W.xz+off;float h=texture(d0,X/LL.x).y+texture(d1,X/LL.y).y+texture(d2,X/LL.z).y;if(ay>.5?W.y<.05:W.y<h*.8-.04)discard;o=vec4(.90,1.,.98,1)*.8;}`;

/** Lays the ship's smoothed picture over the sea. */
export const OVER_FS = `${HEAD}in vec2 uv;out vec4 o;uniform sampler2D s;uniform float A;void main(){o=texture(s,uv)*A;}`;

/** Each patch puts its text at one exact place of the sea's shader. */
const SEA_PATCHES: readonly (readonly [at: string, text: string])[] = [
  ['uniform vec3 vc', 'uniform sampler2D yT;uniform float yG;uniform vec4 gP,gD;uniform vec3 vc'],
  // Foam along the hull, the bow wave, the propeller's wash and Kelvin's waves, by the ship's real speed.
  [
    ' float px=R*R/eye*.0011',
    ` float iz=0.,duz=0.;if(gD.w>.001){vec2 p=W.xz-gP.xy,f=gP.zw;float x=dot(p,f),z=abs(p.x*f.y-p.y*f.x),v=gD.z,Lh=gD.x,Bh=gD.y,wb=Bh*pow(clamp(1.-pow(1.-clamp((Lh*.93-x)/(Lh*.70),0.,1.),1.9),0.,1.),1.1)*(.80+.2*clamp((x+Lh)/(Lh*.5),0.,1.));
  vec2 Xr=mat2(.8,.6,-.6,.8)*X;float n1=texture(nz,vec3(Xr*.031+texture(nz,vec3(X*.013,.8)).r*.35,.35)).r,n2=texture(nz,vec3(X*.113,T*.02)).r,n3=texture(nz,vec3(Xr*.47,.7)).r,nn=n1*.45+n2*.35+n3*.3;float d=z-wb,uz=step(-Lh*1.0,x)*step(x,Lh*.95),k=clamp(v/9.,0.,1.);
  iz+=uz*smoothstep(1.1+2.2*k,0.,d+(nn-.5)*2.4)*(.35+.65*k)*smoothstep(-.8,.2,d);
  if(v>.4){float ss=Lh*.93-x,cz=Bh*.10+ss*.30,g=1.2+ss*.06;if(ss>0.){float e=(z-cz)/g;iz+=exp(-e*e)*k*1.7*smoothstep(0.,4.,ss)*exp(-ss/(Lh*.75))*smoothstep(.26,.58,nn+.16);}
   float a=-Lh*.97-x;if(a>0.){float gw=Bh*.72+a*.045,m=smoothstep(gw,gw*.35,z),sz=dot(p,vec2(f.y,-f.x)),ns=texture(nz,vec3(a*.010+n1*.12,sz*.085+n1*.25,.4)).r*.6+texture(nz,vec3(a*.045,sz*.31,.15)).r*.4;nn=mix(nn,ns,.72);iz+=m*k*(1.25*exp(-a/(v*9.))+.42*exp(-a/(v*42.)))*smoothstep(.42,.74,nn+.22*exp(-a/(v*9.))+.10*exp(-pow((z-gw*.62)/(1.5+a*.012),2.)));duz=m*k*exp(-a/(v*110.));}
   float kk=9.81/(v*v),s2=Lh*.9-x;if(s2>0.){float w=s2*.3536,ic=smoothstep(w*1.05,w*.80,z),am=.055*k*exp(-s2/(Lh*7.));s+=f*cos(kk*s2)*am*ic;float cu=exp(-pow((z-w*.96)/(3.+s2*.035),2.));vec2 yn=normalize(f*.576+vec2(f.y,-f.x)*sign(p.x*f.y-p.y*f.x)*.817);s+=yn*cos(kk*1.5*(s2*.576+z*.817))*am*2.6*cu;}}
  s*=1.-.55*duz;}
 float px=R*R/eye*.0011`,
  ],
  // The waves break the ship's reflection by their slope.
  [
    ' vec3 col=mix(wa,rf,F)+gl;',
    ` if(yG>.001){vec2 p=gl_FragCoord.xy/res;float k=.10+.9*smoothstep(900.,60.,R);p+=vec2(n.x*.34,-abs(n.z)*.22-abs(n.x)*.05)*k+vec2(sin(R*.55+n.x*40.)*.0012,0);vec4 e=textureLod(yT,p,clamp(sg*26.,0.,3.));vec3 b=pow(e.rgb/max(e.a,.02),vec3(2.0))/ex*1.02;float m=e.a*yG*smoothstep(0.,.02,p.y);rf=mix(rf,b,m);F=mix(F,min(1.,F*1.35+.10),m);gl*=1.-m*.8;}
 vec3 col=mix(wa,rf,F)+gl;`,
  ],
  [
    ' col=mix(sky(normalize(vec3(V.x,.004,V.z)),1.)',
    ` if(iz>.002){iz=clamp(iz,0.,1.)*gD.w;col=mix(col,mix(col,vec3(.10,.30,.32)*am,.35),min(1.,iz*1.6));col=mix(col,vec3(.80,.86,.88)*(am*.60+lc*(.05+max(dot(n,l),0.)*.20)*mix(.3,1.,ct)),smoothstep(.12,.85,iz)*.93);}
 if(duz>.01)col=mix(col,col*1.04+vec3(.012,.05,.052)*am,duz*.6*gD.w);
 col=mix(sky(normalize(vec3(V.x,.004,V.z)),1.)`,
  ],
];

/** The sea's own shader with a ship on it. The sea without a ship keeps its shader untouched. */
export function seaWithShip(sea: string): string {
  return SEA_PATCHES.reduce((source, [at, text]) => {
    if (source.split(at).length !== 2) throw new Error(`The sea's shader changed: "${at}" is not there once.`);
    return source.replace(at, () => text);
  }, sea);
}
