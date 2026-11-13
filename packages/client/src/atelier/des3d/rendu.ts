/**
 * Les dés en buis, dessinés en WebGL écrit à la main (aucune bibliothèque).
 *
 * Chaque dé est un champ de distance : un cube aux arêtes arrondies moins des
 * sphères pour les points (de vrais creux, avec leur paroi assombrie). On ne
 * calcule que dans le carré qui entoure chaque dé. Le buis a ses cernes
 * calculés en 3D — continus d'une face à l'autre — et un halo roussi autour
 * des points pyrogravés.
 *
 * Les ombres sont calculées sur la fonte par le même champ de distance, dans la
 * direction de la lampe d'atelier, et mélangées en `MAX` pour que deux ombres
 * qui se croisent ne foncent pas deux fois.
 *
 * Le shader travaille en « kilopixels » (coordonnées divisées par 1 000) :
 * aucun nombre n'y dépasse 4, sûr même en demi-précision.
 */

import { DEMI, LAMPE, OEIL, SCENE, projeter } from '../geometrie.js';
import { appliquer, ARRONDI, type Pose3 } from './mouvements.js';

const K = 1 / 1000;

/** Ce que coûte un palier. */
export interface Reglage {
  /** Résolution du canvas, en part de la résolution de la scène à l'écran. */
  resolution: number;
  /** Pas de la marche de rayon dans le dé. */
  pas: number;
  /** Pas de l'ombre douce ; 0 = ombre de contact seule. */
  ombre: number;
}

export const REGLAGES: Record<'moyen' | 'haut', Reglage> = {
  moyen: { resolution: 1, pas: 46, ombre: 10 },
  haut: { resolution: 1.25, pas: 64, ombre: 22 },
};

/** La lumière de la lampe d'atelier : ampoule chaude, crépuscule bleu de la verrière. */
const LUMIERE = {
  couleur: [1.45, 1.18, 0.86],
  ambiante: [0.22, 0.27, 0.37],
  rebond: [0.42, 0.34, 0.25],
  ombre: 0.72,
  contact: 0.55,
  douceur: 12,
  teinte: [0.03, 0.03, 0.06],
  chute: 1150,
};

/** Le buis huilé et ses points pyrogravés. */
const BUIS = { a: [0.87, 0.71, 0.45], b: [0.6, 0.4, 0.19], point: [0.12, 0.065, 0.03], spec: 0.2, brillance: 24 };

const VS = `attribute vec2 aP;uniform vec2 uRes;varying vec2 vP;void main(){vP=aP;vec2 c=aP/uRes*2.-1.;gl_Position=vec4(c.x,-c.y,0.,1.);}`;

const TETE = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vP;uniform vec3 uEye,uC;uniform float uHalf;uniform mat3 uRt;uniform vec3 uL;uniform float uFall,uK,uAlpha;
const float RR=${ARRONDI.toFixed(2)};
float sdBox(vec3 p){vec3 q=abs(p)-vec3(1.-RR);return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-RR;}
void face(vec3 p,out float n,out vec2 uv,out float h){vec3 a=abs(p);
 if(a.z>=a.x&&a.z>=a.y){n=p.z>0.?1.:6.;uv=p.xy;h=a.z;}else if(a.x>=a.y){n=p.x>0.?2.:5.;uv=p.yz;h=a.x;}else{n=p.y>0.?3.:4.;uv=p.xz;h=a.y;}}
float pipD2(vec2 uv,float n){float d=1e3;
 if(n==1.||n==3.||n==5.)d=dot(uv,uv);
 if(n==2.||n==3.){vec2 q=uv*(uv.x<0.?-1.:1.)-vec2(.5);d=min(d,dot(q,q));}
 if(n>3.5){vec2 q=abs(uv)-vec2(.5);d=min(d,dot(q,q));}
 if(n>5.5){vec2 q=vec2(abs(uv.x)-.5,uv.y);d=min(d,dot(q,q));}
 return d;}
float pipR(float n){return n==1.?.27:.19;}
float sdDie(vec3 p){float b=sdBox(p);if(b>.25)return b;float n,h;vec2 uv;face(p,n,uv,h);
 float pr=pipR(n),k=pr*.55,dz=h-(1.+k);return max(b,-(sqrt(pipD2(uv,n)+dz*dz)-pr));}
vec3 lightDir(vec3 pw){return normalize(uL-pw);}
float lightAtt(vec3 pw){float d=length(uL-pw)/uFall;return 1./(1.+d*d);}
`;

const FS_DE =
  TETE +
  `uniform float uSteps,uPx,uSeed,uLift,uGlow;uniform vec3 uLCol,uAmb,uBounce,uMatA,uMatB,uPip;uniform vec2 uSpec;
vec3 nrm(vec3 p){const vec2 e=vec2(.0015,-.0015);return normalize(e.xyy*sdDie(p+e.xyy)+e.yyx*sdDie(p+e.yyx)+e.yxy*sdDie(p+e.yxy)+e.xxx*sdDie(p+e.xxx));}
void main(){
 vec3 pv=vec3(vP*uK,0.);vec3 rdw=normalize(pv-uEye);
 vec3 ro=uRt*(uEye-uC)/uHalf,rd=uRt*rdw;
 float b=dot(ro,rd),c=dot(ro,ro)-3.1,disc=b*b-c;if(disc<0.)discard;
 float sq=sqrt(disc),t=max(-b-sq,0.),tEnd=-b+sq,md=1e3,mt=t;bool hit=false;
 for(int i=0;i<72;i++){if(float(i)>=uSteps)break;float d=sdDie(ro+rd*t);if(d<md){md=d;mt=t;}if(d<.0012){hit=true;break;}t+=d*.92;if(t>tEnd)break;}
 float a=hit?1.:1.-smoothstep(0.,uPx*1.4,md);if(a<.01)discard;
 vec3 p=ro+rd*(hit?t:mt);
 vec3 nl=nrm(p);vec3 nw=normalize(nl*uRt);vec3 pw=uC+(p*uRt)*uHalf;
 vec3 L=lightDir(pw);float att=lightAtt(pw);vec3 V=normalize(uEye-pw);
 float fn,fh;vec2 uv;face(p,fn,uv,fh);
 float pd=sqrt(pipD2(uv,fn)),pr=pipR(fn),rim=pr*.835;
 float pip=(1.-smoothstep(rim-.015,rim+.008,pd))*step(.78,fh);
 float wall=pip*smoothstep(rim-.09,rim,pd);
 float r=length(p.xz+vec2(1.3+uSeed*.17,2.6))*7.+.7*sin(p.y*3.+uSeed*2.)+.25*sin(p.x*13.);
 float w=fract(r);float late=smoothstep(.72,.93,w)*(1.-smoothstep(.93,1.,w));
 vec3 base=mix(uMatA,uMatB,late*.75);base*=.95+.05*sin(p.y*70.+sin(p.x*6.+p.z*4.)*4.);
 float halo=(1.-smoothstep(rim,rim+.1,pd))*step(.78,fh)*(1.-pip);base=mix(base,uMatB*.62,halo*.55);
 base=mix(base,uPip,pip);
 float dif=max(dot(nw,L),0.);
 float hemi=nw.z*.5+.5;vec3 amb=mix(uBounce,uAmb,hemi);
 float ao=mix(.5,1.,smoothstep(0.,uHalf*1.05,pw.z))*(1.-wall*.55)*(1.-pip*.15);
 vec3 H=normalize(L+V);float fr=.04+.96*pow(1.-max(dot(nw,V),0.),5.);
 float sp=pow(max(dot(nw,H),0.),mix(uSpec.y,uSpec.y*.5,pip))*mix(uSpec.x,uSpec.x*.12,pip);
 vec3 col=base*(amb*ao+uLCol*dif*att);
 col+=uLCol*sp*att*(1.-wall);
 vec3 rf=reflect(-V,nw);vec3 env=mix(uBounce*.6,uAmb*1.3,smoothstep(-.2,.8,rf.z));
 col+=env*fr*mix(.25,.08,pip)*uSpec.x;
 col*=1.+uLift*.05;
 col+=vec3(1.,.78,.36)*uGlow*(1.-pip)*(.35+.65*hemi);
 gl_FragColor=vec4(col*a*uAlpha,a*uAlpha);}`;

const FS_OMBRE =
  TETE +
  `uniform float uSS,uShadow,uAO,uSoft;uniform vec3 uTint;
void main(){
 vec3 pw=vec3(vP*uK,0.);vec3 p=uRt*(pw-uC)/uHalf;vec3 Lw=lightDir(pw),Ll=uRt*Lw;
 float res=1.;
 if(uSS>.5){float t=.04;for(int i=0;i<28;i++){if(float(i)>=uSS)break;float h=sdBox(p+Ll*t);res=min(res,uSoft*h/t);if(res<.002)break;t+=clamp(h,.05,.5);if(t>8.)break;}}
 else{float tc=(uC.z/uHalf)/max(Lw.z,.25);float h=sdBox(p+Ll*tc);res=smoothstep(-.1,.9,h);}
 float sh=1.-clamp(res,0.,1.);
 float ao=1.-smoothstep(0.,.85,sdBox(p));
 float a=max(sh*uShadow,ao*ao*uAO)*uAlpha;
 if(a<.004)discard;
 gl_FragColor=vec4(uTint*a,a);}`;

/** Un dé à dessiner : sa pose, et de quoi le distinguer. */
export interface DeADessiner {
  pose: Pose3;
  graine: number;
  /** Soulevé au survol, en pixels. */
  leve: number;
  /** Lueur de fête, 0 à 1. */
  lueur: number;
}

export interface RenduDes {
  dessiner(des: readonly DeADessiner[], reglage: Reglage): void;
  /** Taille du canvas, en pixels d'écran pour une scène à l'échelle `echelle`. */
  dimensionner(echelle: number, reglage: Reglage): void;
  liberer(): void;
}

const COINS: number[][] = [];
for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) COINS.push([a, b, c]);

/** Crée le rendu, ou `null` sans WebGL : la table reprend alors le cube CSS. */
export function creerRenduDes(canvas: HTMLCanvasElement): RenduDes | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const g = gl;
  const shader = (type: number, src: string): WebGLShader | null => {
    const o = g.createShader(type);
    if (!o) return null;
    g.shaderSource(o, src);
    g.compileShader(o);
    if (!g.getShaderParameter(o, g.COMPILE_STATUS)) {
      console.warn('Dés en buis : shader refusé', g.getShaderInfoLog(o));
      return null;
    }
    return o;
  };
  const programme = (fs: string): WebGLProgram | null => {
    const v = shader(g.VERTEX_SHADER, VS);
    const f = shader(g.FRAGMENT_SHADER, fs);
    const p = g.createProgram();
    if (!v || !f || !p) return null;
    g.attachShader(p, v);
    g.attachShader(p, f);
    g.linkProgram(p);
    return g.getProgramParameter(p, g.LINK_STATUS) ? p : null;
  };
  const pDe = programme(FS_DE);
  const pOmbre = programme(FS_OMBRE);
  if (!pDe || !pOmbre) return null;

  const U: Record<string, WebGLUniformLocation | null> = {};
  const US: Record<string, WebGLUniformLocation | null> = {};
  const communs = ['uRes', 'uEye', 'uC', 'uHalf', 'uRt', 'uL', 'uFall', 'uK', 'uAlpha'];
  for (const n of communs.concat(['uSteps', 'uPx', 'uSeed', 'uLift', 'uGlow', 'uLCol', 'uAmb', 'uBounce', 'uMatA', 'uMatB', 'uPip', 'uSpec']))
    U[n] = g.getUniformLocation(pDe, n);
  for (const n of communs.concat(['uSS', 'uShadow', 'uAO', 'uSoft', 'uTint'])) US[n] = g.getUniformLocation(pOmbre, n);

  const tampon = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, tampon);
  g.bufferData(g.ARRAY_BUFFER, 8 * 4, g.DYNAMIC_DRAW);
  g.enable(g.BLEND);
  g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  const minmax = g.getExtension('EXT_blend_minmax');

  const preparer = (p: WebGLProgram, u: Record<string, WebGLUniformLocation | null>) => {
    g.useProgram(p);
    g.uniform2f(u.uRes!, SCENE.w, SCENE.h);
    g.uniform3f(u.uEye!, OEIL.x * K, OEIL.y * K, OEIL.z * K);
    g.uniform1f(u.uHalf!, DEMI * K);
    g.uniform1f(u.uFall!, LUMIERE.chute * K);
    g.uniform1f(u.uK!, K);
    g.uniform3f(u.uL!, LAMPE.x * K, LAMPE.y * K, LAMPE.z * K);
    const loc = g.getAttribLocation(p, 'aP');
    g.enableVertexAttribArray(loc);
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  };
  preparer(pDe, U);
  g.uniform3fv(U.uLCol!, LUMIERE.couleur);
  g.uniform3fv(U.uAmb!, LUMIERE.ambiante);
  g.uniform3fv(U.uBounce!, LUMIERE.rebond);
  g.uniform3fv(U.uMatA!, BUIS.a);
  g.uniform3fv(U.uMatB!, BUIS.b);
  g.uniform3fv(U.uPip!, BUIS.point);
  g.uniform2f(U.uSpec!, BUIS.spec, BUIS.brillance);
  preparer(pOmbre, US);
  g.uniform3fv(US.uTint!, LUMIERE.teinte);
  g.uniform1f(US.uSoft!, LUMIERE.douceur);
  g.uniform1f(US.uShadow!, LUMIERE.ombre);
  g.uniform1f(US.uAO!, LUMIERE.contact);

  let res = 1;
  const quad = (x0: number, y0: number, x1: number, y1: number) => {
    g.bufferSubData(g.ARRAY_BUFFER, 0, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]));
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  };

  return {
    dimensionner(echelle, reglage) {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      res = Math.min(2, reglage.resolution * Math.max(0.5, echelle) * dpr);
      canvas.width = Math.round(SCENE.w * res);
      canvas.height = Math.round(SCENE.h * res);
      g.viewport(0, 0, canvas.width, canvas.height);
    },
    dessiner(des, reglage) {
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      const visibles = des.filter((d) => d.pose.a > 0.01);
      if (visibles.length === 0) return;
      // Les ombres d'abord, mélangées au maximum.
      g.useProgram(pOmbre);
      g.bindBuffer(g.ARRAY_BUFFER, tampon);
      g.uniform1f(US.uSS!, reglage.ombre);
      if (minmax) g.blendEquation(minmax.MAX_EXT);
      for (const d of visibles) {
        const p = d.pose;
        const z = p.z + d.leve;
        g.uniformMatrix3fv(US.uRt!, false, p.R);
        g.uniform3f(US.uC!, p.x * K, p.y * K, z * K);
        g.uniform1f(US.uAlpha!, p.a);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const c of COINS) {
          const v = appliquer(p.R, c);
          const P = [p.x + v[0] * DEMI, p.y + v[1] * DEMI, Math.max(0, z + v[2] * DEMI)] as const;
          const f = LAMPE.z / Math.max(1, LAMPE.z - P[2]);
          const fx = LAMPE.x + (P[0] - LAMPE.x) * f;
          const fy = LAMPE.y + (P[1] - LAMPE.y) * f;
          x0 = Math.min(x0, fx, P[0]);
          y0 = Math.min(y0, fy, P[1]);
          x1 = Math.max(x1, fx, P[0]);
          y1 = Math.max(y1, fy, P[1]);
        }
        const m = DEMI * (0.9 + z / 260);
        quad(x0 - m, y0 - m, x1 + m, y1 + m);
      }
      if (minmax) g.blendEquation(g.FUNC_ADD);
      // Les dés, du plus bas au plus haut.
      g.useProgram(pDe);
      g.uniform1f(U.uSteps!, reglage.pas);
      g.uniform1f(U.uPx!, 1 / (DEMI * res));
      const tries = [...visibles].sort((a, b) => a.pose.z + a.leve - (b.pose.z + b.leve));
      for (const d of tries) {
        const p = d.pose;
        const z = p.z + d.leve;
        g.uniformMatrix3fv(U.uRt!, false, p.R);
        g.uniform3f(U.uC!, p.x * K, p.y * K, z * K);
        g.uniform1f(U.uAlpha!, p.a);
        g.uniform1f(U.uSeed!, d.graine);
        g.uniform1f(U.uLift!, d.leve / 8);
        g.uniform1f(U.uGlow!, d.lueur * 0.35);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const c of COINS) {
          const v = appliquer(p.R, c);
          const s = projeter(p.x + v[0] * DEMI, p.y + v[1] * DEMI, z + v[2] * DEMI);
          x0 = Math.min(x0, s.x);
          y0 = Math.min(y0, s.y);
          x1 = Math.max(x1, s.x);
          y1 = Math.max(y1, s.y);
        }
        quad(x0 - 3, y0 - 3, x1 + 3, y1 + 3);
      }
    },
    liberer() {
      g.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
