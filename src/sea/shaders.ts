// The sea's shaders: sky and atmosphere, cloud, wave spectrum, fast Fourier transform and the water surface.
// Carried over from the approved "ufuk" design. Coordinates: x east, y up, z north.
export const HEAD=`#version 300 es
precision highp float;precision highp int;precision highp sampler3D;
#define PI 3.14159265
`;
export const VS=HEAD+`out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
/* Tek saçılma, ozon dahil. Yön: x doğu, y yukarı, z kuzey. */
const ATMO=`
const float Re=6371e3,Ra=6451e3;const vec3 bR=vec3(5.8e-6,13.5e-6,33.1e-6);const float bM=5e-6;const vec3 bO=vec3(.65e-6,1.88e-6,.085e-6)*1.3;
float hit(vec3 o,vec3 d,float r){float b=dot(o,d),c=dot(o,o)-r*r,q=b*b-c;return q<0.?-1.:-b+sqrt(q);}
bool ground(vec3 o,vec3 d){float b=dot(o,d);return b<0.&&b*b-(dot(o,o)-Re*Re)>0.;}
vec3 dens(float h){return vec3(exp(-h/8000.),exp(-h/1200.),max(0.,1.-abs(h-25e3)/15e3));}
vec3 trans(vec3 o,vec3 d){float t=hit(o,d,Ra)/8.;vec3 s=vec3(0);for(int i=0;i<8;i++)s+=dens(length(o+d*t*(float(i)+.5))-Re)*t;return exp(-(bR*s.x+bM*1.1*s.y+bO*s.z));}
vec3 sunAt(vec3 s){vec3 o=vec3(0,Re+30.,0);return s.y<-.02?vec3(0):trans(o,normalize(vec3(s.x,max(s.y,.002),s.z)))*smoothstep(-.012,.012,s.y);}
vec3 atmo(vec3 d,vec3 s){vec3 o=vec3(0,Re+60.,0);d.y=max(d.y,.0005);d=normalize(d);float T=hit(o,d,Ra),m=dot(d,s),a=0.;
 float pr=.0597*(1.+m*m),g=.78,pm=.1194*((1.-g*g)*(1.+m*m))/((2.+g*g)*pow(1.+g*g-2.*g*m,1.5));vec3 od=vec3(0),R=vec3(0),M=vec3(0),ms=vec3(0);
 for(int i=0;i<22;i++){float b=pow(float(i+1)/22.,2.2)*T,ds=b-a;vec3 p=o+d*(a+b)*.5;a=b;vec3 q=dens(length(p)-Re)*ds;od+=q;vec3 v=exp(-(bR*od.x+bM*1.1*od.y+bO*od.z));
  vec3 l=ground(p,s)?vec3(0):trans(p,s);R+=q.x*v*l;M+=q.y*v*l;float hi=smoothstep(.10,.42,s.y);ms+=(q.x*bR+q.y*bM)*mix(v,pow(v,vec3(.3)),hi)*mix(l,vec3(1),hi*.6);}
 vec3 c=20.*(R*bR*pr+M*bM*pm+ms*.045);float L=dot(c,vec3(.3,.55,.15));return mix(c,L*vec3(.78,1.,1.5),smoothstep(.05,.22,s.y)*.85*(1.-smoothstep(.85,1.7,c.b/max(c.r,1e-9)))*(1.-.6*smoothstep(.75,1.,m)));}
`;
const NOISE=`uniform sampler3D nz;float fb(vec3 p){return texture(nz,p).r*.55+texture(nz,p*2.13+.3).r*.27+texture(nz,p*4.31+.7).r*.18;}`;
/* Gökyüzü panoraması: rgb ışık, a bulutun geçirgenliği. Bulut örtüsü tahminden, biçimi çizim. */
export const PANO=HEAD+ATMO+NOISE+`in vec2 uv;out vec4 o;uniform vec3 sun,moon,cc;uniform float ml,T;uniform vec2 wd;
float low(vec3 p,float y){float n=fb(vec3(p.xz*.00006+wd*T*6e-7,p.y*.00016))*.86+texture(nz,vec3(p.xz*.0006,p.y*.0009)).r*.14,b=texture(nz,vec3(p.xz*.000014+wd*T*2e-7,.37)).r;float e=smoothstep(0.,.18,y)*smoothstep(1.,.45,y);
 return clamp((n*.62+b*.5-mix(.86,.30,cc.x))*4.,0.,1.)*e;}
void main(){float az=uv.x*2.*PI,el=uv.y*uv.y*PI*.5;vec3 d=vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el));
 vec3 sk=atmo(d,sun);float night=smoothstep(.02,-.22,sun.y);sk+=vec3(.0011,.0016,.0030)*(1.+.8*exp(-el*5.))*night*(1.+3.*ml);
 vec3 L=sun.y>-.09?sun:moon;vec3 lc=sunAt(normalize(vec3(sun.x,max(sun.y+.045,-.01),sun.z)))*20.*smoothstep(-.09,.03,sun.y)+vec3(.55,.62,.75)*.02*ml*night;
 vec3 amb=atmo(vec3(0,1,0),sun)*2.2+atmo(normalize(vec3(sun.x,.12,sun.z)),sun)*.35+vec3(.0011,.0016,.003)*2.*night*(1.+3.*ml);vec3 c=vec3(0);float tr=1.;
 /* alçak bulut: 900-2600 m */
 float m=dot(d,L),ph=.0796*mix((1.-.64)/pow(1.64-1.6*m,1.5),(1.-.09)/pow(1.09+.6*m,1.5),.45)*1.6+.03;
 vec3 w=vec3(0,Re,0);float t0=hit(w,d,Re+900.),t1=min(hit(w,d,Re+2600.),t0+26e3);
 if(cc.x>.02&&t0<140e3){const int S=44;float ds=(t1-t0)/float(S),j=.3+.4*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
  for(int i=0;i<S;i++){float t=t0+(float(i)+j)*ds;vec3 p=d*t;float y=(length(p+w)-Re-900.)/1700.;float q=low(p,y);if(q>.01){float sh=0.;for(int k=1;k<4;k++){float u=float(k*k)*95.;vec3 r=p+L*u;sh+=low(r,(length(r+w)-Re-900.)/1700.)*u*.9;}
    float a=exp(-q*ds*.0065),be=exp(-sh*.007)+.22*exp(-sh*.0014);vec3 col=lc*ph*be*(1.-.5*exp(-q*6.))+amb*(.16+.34*y);col=mix(sk,col,exp(-t/55e3));c+=tr*(1.-a)*col;tr*=a;if(tr<.02)break;}}}
 /* orta ve yüksek bulut: ince tabakalar */
 for(int k=0;k<2;k++){float H=k==0?4200.:9000.,cv=k==0?cc.y:cc.z;if(cv<.02)continue;float t=hit(w,d,Re+H);vec2 q=d.xz*t;vec2 e=vec2(dot(q,wd),dot(q,vec2(-wd.y,wd.x)));
  float n=k==0?fb(vec3(e*vec2(.00005,.00007),.21))*.7+texture(nz,vec3(e*.000012,.6)).r*.4:fb(vec3(e*vec2(.000010,.000042)+texture(nz,vec3(e*.000008,.1)).r*.12,.83))*.75+texture(nz,vec3(e*.000006,.4)).r*.35;
  float a=smoothstep(mix(.78,.28,cv),mix(1.02,.80,cv),n)*(k==0?.72:.5)*smoothstep(0.,.05,el)*mix(.5,1.,cv);vec3 col=lc*(.035+.10*pow(max(m,0.),6.))+amb*.42;col=mix(sk,col,exp(-t/120e3));c+=tr*a*col;tr*=1.-a;}
 o=vec4(sk*tr+c,tr);}`;
/* Dalga: JONSWAP, belirgin dalga yüksekliği 4 sigma. Genlik sabit, evre rastgele. */
export const SPEC=HEAD+`out vec4 o;uniform sampler2D rnd;uniform float L,k0,k1,t;uniform vec4 A,B;uniform vec2 dA,dB;uniform float ci;
float J(float w,vec4 q){float s=w<q.y?.07:.09,r=exp(-pow(w/q.y-1.,2.)/(2.*s*s));return q.x*pow(w,-5.)*exp(-1.25*pow(q.y/w,4.))*pow(q.z,r);}
float D(vec2 k,vec2 d,float w,float wp,float s0){float s=w<wp?s0*pow(w/wp,5.):s0*pow(w/wp,-2.2);s=max(s,.6);float c=max(dot(k,d),0.);return pow(c,2.*s)*.564*sqrt(s+.25);}
float amp(vec2 k){float l=length(k);if(l<k0||l>=k1||l<1e-5)return 0.;float w=sqrt(9.81*l),dw=.5*9.81/w;vec2 n=k/l;float S=J(w,A)*D(n,dA,w,A.y,A.w)+J(w,B)*D(n,dB,w,B.y,B.w);float dk=2.*PI/L;return sqrt(max(S*dw/l,0.)*.5)*dk;}
vec2 cm(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
void main(){int N=textureSize(rnd,0).x;ivec2 x=ivec2(gl_FragCoord.xy),y=(ivec2(N)-x)%N;vec2 n=vec2(x)-vec2(N)*step(float(N)*.5,vec2(x)),k=n*2.*PI/L;float l=length(k);
 float p=texelFetch(rnd,x,0)[int(ci)]*2.*PI,q=texelFetch(rnd,y,0)[int(ci)]*2.*PI,w=sqrt(9.81*max(l,1e-6)),a=amp(k),b=amp(-k);
 vec2 h=a*vec2(cos(p-w*t),sin(p-w*t))+b*vec2(cos(q-w*t),-sin(q-w*t));vec2 u=l>0.?k/l:vec2(0),ih=vec2(-h.y,h.x);
 vec2 dx=ih*u.x,dz=ih*u.y;o=vec4(h,dx+vec2(-dz.y,dz.x));}`;
export const FFT=HEAD+`out vec4 o;uniform sampler2D s;uniform float n;uniform int v;vec2 cm(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);int N=textureSize(s,0).x,i=v==0?p.x:p.y,m=int(n),e=(i/m)*(m/2)+i%(m/2);ivec2 a=v==0?ivec2(e,p.y):ivec2(p.x,e),b=v==0?ivec2(e+N/2,p.y):ivec2(p.x,e+N/2);
 float g=2.*PI*float(i%m)/n;vec2 w=vec2(cos(g),sin(g));vec4 E=texelFetch(s,a,0),O=texelFetch(s,b,0);o=E+vec4(cm(O.xy,w),cm(O.zw,w));}`;
/* yer değiştirme (x, yükseklik, z) ve eğim, köpük */
export const PACK=HEAD+`layout(location=0)out vec4 d;layout(location=1)out vec4 g;uniform sampler2D s,old;uniform float L,ch,fd,fb;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);int N=textureSize(s,0).x;
#define Q(i,j) texelFetch(s,(p+ivec2(i,j)+N)%N,0)
 vec4 c=Q(0,0),a=Q(1,0),b=Q(-1,0),e=Q(0,1),f=Q(0,-1);float q=float(N)/(2.*L);d=vec4(c.z*ch,c.x,c.w*ch,1);
 float xx=(a.z-b.z)*q*ch,zz=(e.w-f.w)*q*ch,xz=(a.w-b.w)*q*ch,J=(1.+xx)*(1.+zz)-xz*xz;float fo=clamp((fb-J)*4.2,0.,1.);
 g=vec4((a.x-b.x)*q/max(1.+xx,.35),(e.x-f.x)*q/max(1.+zz,.35),J,max(fo,texelFetch(old,p,0).a*fd));}`;
const COM=`uniform vec3 LL;uniform float eye;uniform vec2 off;uniform mat4 vp;uniform vec2 yaw;`;
export const SVS=HEAD+COM+`in vec2 g;out vec3 W;out vec2 X;out float R;out vec3 fade;uniform sampler2D d0,d1,d2;uniform float rm,dr,rn;
void main(){float r=rn*exp(g.y*log(rm/rn)),a=yaw.x+g.x*yaw.y;vec2 x=vec2(sin(a),cos(a))*r;X=x+off;float s=r*dr;fade=clamp(vec3(1.4-s/(LL.x*.022),1.3-s/(LL.y*.03),1.2-s/(LL.z*.04)),0.,1.);
 vec3 D=texture(d0,X/LL.x).xyz*fade.x+texture(d1,X/LL.y).xyz*fade.y+texture(d2,X/LL.z).xyz*fade.z;
 W=vec3(x.x+D.x,D.y-r*r/1.4866e7,x.y+D.z);R=r;gl_Position=vp*vec4(W-vec3(0,eye,0),1);}`;
export const SKYF=`uniform sampler2D pano;uniform vec3 sun,moon,sunC,amb;uniform float ml,ex;
vec2 pu(vec3 d){return vec2(atan(d.x,d.z)/(2.*PI),sqrt(max(asin(clamp(d.y,0.,1.)),0.)/(PI*.5)));}
vec4 sky(vec3 d,float l){vec2 u=pu(d);return textureLod(pano,vec2(u.x,max(u.y,.012)),l);}
vec3 tone(vec3 c){c*=ex;c=mat3(.8425,.0423,.0424,.0784,.8785,.0784,.0792,.0792,.8791)*c;c=clamp((log2(max(c,1e-8))+12.47)/16.5,0.,1.);vec3 x2=c*c,x4=x2*x2;c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
 c=pow(max(c,0.),vec3(1.28));float l=dot(c,vec3(.21,.72,.07));c=l+(c-l)*1.30;c=mat3(1.1969,-.0529,-.0530,-.0980,1.1519,-.0980,-.0990,-.0990,1.1511)*c;c=clamp(c,0.,1.);return c;}
uniform vec2 res;uniform vec4 gg;uniform vec3 alt;uniform float deep;
/* For the words: the water deepens from the horizon towards the foot, and the sky is lifted by day or deepened by
   night only down to where its words end (alt.z), so the sky over the horizon stays as it is. */
vec3 fin(vec3 q){vec2 p=gl_FragCoord.xy/res;float b=alt.x*pow(clamp(1.-p.y/alt.y,0.,1.),deep);q=mix(q,vec3(.012,.05,.09),b);float lo=max(alt.y,alt.z-max(.2,(alt.z-alt.y)*.6));return mix(q,gg.rgb,gg.a*smoothstep(lo,alt.z,p.y));}
float dit(vec2 p){return(fract(52.98*fract(dot(p,vec2(.0671,.00584))))-.5)/200.;}`;
export const SFS=HEAD+COM+SKYF+`in vec3 W;in vec2 X;in float R;in vec3 fade;out vec4 o;uniform sampler2D g0,g1,g2,d0;uniform float U,Hs,voice,vt,vis,T;uniform vec3 vc;uniform sampler3D nz;
void main(){vec3 E=vec3(0,eye,0),V=normalize(W-E);vec4 a=texture(g0,X/LL.x),b=texture(g1,X/LL.y),c=texture(g2,X/LL.z),c2=texture(g2,X.yx/LL.z*.37+.31);vec2 s=a.xy+b.xy+c.xy+c2.yx*.35*smoothstep(400.,30.,R);
 float px=R*R/eye*.0011,lost=smoothstep(1.,60.,px);float var=(.003+.00512*U)*.5*mix(.12,1.,lost)+.0004;
 vec3 n=normalize(vec3(-s.x,1.,-s.y));float nv=dot(n,-V);if(nv<.02){n=normalize(n-V*(.02-nv));nv=.02;}
 float sg=sqrt(var),F=.02+.98*pow(1.-nv,5.*exp(-2.69*sg))/(1.+22.7*pow(sg,1.5));vec3 r=reflect(V,n);r.y=abs(r.y)+sg*.35*(1.-nv);r=normalize(r);
 vec3 rf=sky(r,1.+min(sg*9.,3.2)).rgb;
 vec3 l=sun.y>-.03?sun:moon,H=normalize(l-V);float nh=max(dot(n,H),.001),t2=(1.-nh*nh)/(nh*nh),be=exp(-t2/(2.*var))/(2.*PI*var*nh*nh*nh*nh);float Fh=.02+.98*pow(1.-max(dot(V,H)*-1.,0.),5.);
 vec3 lc=(sun.y>-.03?sunC:vec3(.62,.7,.85)*.02*ml);float ct=textureLod(pano,pu(l),2.).a;vec3 gl=lc*min(be*Fh/(4.*max(nv,.06)),60.)*.30*mix(.03,1.,ct*ct)*step(0.,l.y);
 float hh=W.y+R*R/1.4866e7,cr=clamp(hh/max(Hs*.55,.35),0.,1.6);vec3 dp=vec3(.0022,.0155,.0235),sc=vec3(.012,.085,.082);
 float th=pow(max(dot(normalize(vec3(V.x,0,V.z)),normalize(vec3(l.x,.001,l.z))),0.),3.);vec3 am=amb+lc*max(l.y,0.)*.35*mix(.2,1.,ct);
 vec3 wa=(dp*1.5+sc*cr*clamp(Hs*.28,.05,.75)*(.35+.65*nv+.9*th*ct*max(.25,1.-abs(l.y)*2.)))*am;
 vec3 col=mix(wa,rf,F)+gl;
 float fo=clamp(a.a*fade.x*1.05+b.a*.75,0.,1.);if(U>5.5&&fo>.01){float q=texture(nz,vec3(X*.055,.2)).r*.5+texture(nz,vec3(X*.21,T*.01)).r*.32+texture(nz,vec3(X*.7,.6)).r*.24;fo=smoothstep(.52,1.0,fo+(q-.52)*1.5)*smoothstep(0.,.25,fo);
  col=mix(col,vec3(.80,.85,.88)*(am*.62+lc*(.04+max(dot(n,l),0.)*.16)*mix(.4,1.,ct)),fo*.92);}else fo=0.;
 col=mix(sky(normalize(vec3(V.x,.004,V.z)),1.).rgb,col,exp(-max(R-600.,0.)/vis));
 vec3 q=tone(col);
 /* CAELUS konuşurken: eş yükseklik çizgileri suyun üstünde halka halka yayılır */
 if(voice>.002){float rr=length(W.xz-vc.xz),fr=vt*70.;float m=smoothstep(fr,fr-30.,rr)*exp(-rr/230.)*voice*smoothstep(.24,.40,gl_FragCoord.y/res.y);float ht=texture(d0,X/LL.x).y*.6+hh*.7+(texture(nz,vec3(X*.0045,T*.012)).r-.5)*(4.+Hs);float f=ht/ .34,w=fwidth(f)*1.1,ln=smoothstep(w,0.,abs(fract(f)-.5))*smoothstep(1.1,.3,w);float ring=exp(-pow((rr-fr)/7.,2.))*step(rr,900.);
  vec3 tq=vec3(.34,.88,.82);q=mix(q,q*.72,m*.6);q+=tq*(ln*m*.62+ring*voice*.10*exp(-rr/300.));}
 q=fin(q);
 o=vec4(q+dit(gl_FragCoord.xy),1);}`;
export const BFS=HEAD+SKYF+`in vec2 uv;out vec4 o;uniform mat3 cam;uniform vec2 tn;uniform sampler3D nz;
void main(){vec2 p=uv*2.-1.;vec3 d=normalize(cam*vec3(p*tn,1.));float el=asin(d.y);vec4 k=sky(d,0.);vec3 c=k.rgb;float m=dot(d,sun);
 float w=.00465,a=acos(clamp(m,-1.,1.));c+=sunC*k.a*(smoothstep(w*1.15,w*.85,a)*22.+.10*exp(-a*70.)+.018*exp(-a*14.));
 if(moon.y>-.02){float b=acos(clamp(dot(d,moon),-1.,1.));if(b<.012){vec3 u=normalize(cross(vec3(0,1,0),moon)),v=cross(moon,u);vec2 q=vec2(dot(d,u),dot(d,v))/.0062;float r=dot(q,q);if(r<1.){vec3 n=vec3(q,sqrt(1.-r));float lit=smoothstep(-.03,.12,n.x*dot(sun,u)+n.y*dot(sun,v)-n.z*dot(sun,moon));float mr=.75+.5*texture(nz,vec3(q*.21,.5)).r;c+=vec3(1.,.96,.88)*.085*lit*k.a*mr*smoothstep(1.,.86,r);}}c+=vec3(.5,.6,.8)*.0022*ml*exp(-b*22.)*k.a;}
 o=vec4(fin(tone(c))+dit(gl_FragCoord.xy),1);}`;
