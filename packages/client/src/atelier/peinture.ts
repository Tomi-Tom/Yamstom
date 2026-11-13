/**
 * L'établi, peint une fois.
 *
 * Tout est fabriqué ici, sans image téléchargée ni générée : des bruits
 * `feTurbulence` rendus en tuiles, puis du dessin canvas — lamellé-collé de
 * hêtre et sa vie (traits de crayon, colle, sciure, rond de café, trous de
 * valet), marbre de traçage en fonte grattée, casier à vis en tôle bleue. La
 * lumière de la lampe d'atelier est cuite dedans, avec le jour bleu de la
 * verrière à droite.
 *
 * La peinture se fait en coordonnées de scène (1920 × 1080). Hors 16:9, la
 * fenêtre déborde de la scène : l'établi continue au-delà (`bornes`), le
 * marbre et le casier restent où ils sont.
 */

import { CASIER, LAMPE, MARBRE, SCENE } from './geometrie.js';

export interface Bornes {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Ctx = CanvasRenderingContext2D;

export function hasard(graine: number): () => number {
  let s = graine >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

interface Bruit {
  fx: number;
  fy?: number;
  oct?: number;
  graine?: number;
  w?: number;
  h?: number;
}

const tuiles = new Map<string, Promise<HTMLCanvasElement>>();

/** Une tuile de bruit en niveaux de gris, rendue une fois par la machine SVG du navigateur. */
function bruit(o: Bruit): Promise<HTMLCanvasElement> {
  const cle = JSON.stringify(o);
  const deja = tuiles.get(cle);
  if (deja) return deja;
  const w = o.w ?? 256;
  const h = o.h ?? 256;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><filter id="f" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${o.fx} ${o.fy ?? o.fx}" numOctaves="${o.oct ?? 4}" seed="${o.graine ?? 1}" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#f)"/></svg>`;
  const p = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')?.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  tuiles.set(cle, p);
  return p;
}

async function bruitAlpha(o: Bruit, bas: number, haut: number, rgb: [number, number, number], amax: number): Promise<HTMLCanvasElement> {
  const src = await bruit(o);
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const x = c.getContext('2d');
  if (!x) return c;
  x.drawImage(src, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = d.data[i]! / 255;
    d.data[i] = rgb[0];
    d.data[i + 1] = rgb[1];
    d.data[i + 2] = rgb[2];
    d.data[i + 3] = Math.max(0, Math.min(255, ((v - bas) / (haut - bas)) * 255 * amax));
  }
  x.putImageData(d, 0, 0);
  return c;
}

function arrondi(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function paver(c: Ctx, img: HTMLCanvasElement, b: Bornes): void {
  const motif = c.createPattern(img, 'repeat');
  if (!motif) return;
  c.save();
  c.fillStyle = motif;
  c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  c.restore();
}

/** Le hêtre, la fonte, le casier et la lumière, dans `x` déjà mis à l'échelle et décalé. */
export async function peindreEtabli(x: Ctx, b: Bornes, avecMarbre = true): Promise<void> {
  const r = hasard(23);
  const W = SCENE.w;
  const H = SCENE.h;

  /* --- établi : lamellé-collé de hêtre --- */
  let y = b.y0 - 40;
  while (y < b.y1) {
    const h = 70 + r() * 40;
    const l = 60 + r() * 10;
    const teinte = 30 + r() * 6;
    const sat = 42 + r() * 14;
    x.fillStyle = `hsl(${teinte},${sat}%,${l}%)`;
    x.fillRect(b.x0, y, b.x1 - b.x0, h);
    x.save();
    x.beginPath();
    x.rect(b.x0, y, b.x1 - b.x0, h);
    x.clip();
    for (let k = 0; k < 26; k++) {
      const yy = y + r() * h;
      x.strokeStyle = `rgba(110,62,25,${0.05 + r() * 0.1})`;
      x.lineWidth = 0.6 + r() * 1.4;
      x.beginPath();
      x.moveTo(b.x0, yy);
      for (let xx = b.x0; xx <= b.x1; xx += 60) x.lineTo(xx, yy + Math.sin(xx * 0.004 + k) * 3 + Math.sin(xx * 0.021 + k * 3) * 1.2);
      x.stroke();
    }
    let jx = b.x0 + r() * 600;
    while (jx < b.x1) {
      x.fillStyle = 'rgba(80,45,20,.35)';
      x.fillRect(jx, y, 2, h);
      jx += 500 + r() * 900;
    }
    x.restore();
    x.fillStyle = 'rgba(70,40,15,.35)';
    x.fillRect(b.x0, y + h - 1.5, b.x1 - b.x0, 1.5);
    y += h;
  }
  paver(x, await bruitAlpha({ fx: 0.004, fy: 0.09, oct: 4, graine: 12, w: 512, h: 512 }, 0.4, 0.85, [120, 70, 30], 0.25), b);

  /* --- la vie de l'établi --- */
  x.save();
  x.strokeStyle = 'rgba(60,60,70,.45)';
  x.lineWidth = 1.4;
  for (let i = 0; i < 18; i++) {
    const px = r() * W, py = r() * H, a = r() * 3, l = 30 + r() * 140;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
    if (r() < 0.4) {
      x.beginPath();
      x.moveTo(px - 6, py - 6);
      x.lineTo(px + 6, py + 6);
      x.moveTo(px + 6, py - 6);
      x.lineTo(px - 6, py + 6);
      x.stroke();
    }
  }
  x.font = '400 26px "Caveat Brush"';
  x.fillStyle = 'rgba(60,60,70,.5)';
  x.save();
  x.translate(1240, 1050);
  x.rotate(-0.1);
  x.fillText('742 × 18', 0, 0);
  x.restore();
  for (let i = 0; i < 9; i++) {
    const gx = r() * W, gy = r() * H, rr = 4 + r() * 12;
    x.fillStyle = 'rgba(214,170,60,.5)';
    x.beginPath();
    x.ellipse(gx, gy, rr * 1.6, rr, r() * 3, 0, 7);
    x.fill();
    x.fillStyle = 'rgba(255,240,200,.4)';
    x.beginPath();
    x.ellipse(gx - rr * 0.4, gy - rr * 0.3, rr * 0.5, rr * 0.3, 0, 0, 7);
    x.fill();
  }
  for (let i = 0; i < 60; i++) {
    x.fillStyle = `rgba(70,40,15,${0.2 + r() * 0.3})`;
    x.beginPath();
    x.arc(r() * W, r() * H, 1 + r() * 2.5, 0, 7);
    x.fill();
  }
  x.fillStyle = 'rgba(60,30,10,.5)';
  x.fillRect(80, 40, 3, 300);
  x.strokeStyle = 'rgba(90,50,20,.3)';
  x.lineWidth = 5;
  x.beginPath();
  x.arc(1250, 820, 46, 0.5, 5.8);
  x.stroke();
  // Trous de valet, le long du bord avant.
  for (let k = 0; k < 11; k++) {
    const hx = 90 + k * 180;
    x.fillStyle = '#2a1a0e';
    x.fillRect(hx, H - 30, 26, 26);
    x.fillStyle = 'rgba(255,230,190,.2)';
    x.fillRect(hx, H - 30, 26, 3);
  }
  x.restore();
  // La sciure en tas, au pied du marbre.
  for (let i = 0; i < 700; i++) {
    const a = r() * 6.28, d = 30 + r() * 120;
    const cx = 1300 + Math.cos(a) * d * 1.4, cy = 820 + Math.sin(a) * d * 0.7;
    x.fillStyle = `rgba(${235 - r() * 30},${205 - r() * 30},${150 - r() * 30},${0.5 + r() * 0.4})`;
    x.fillRect(cx, cy, 1 + r() * 3, 1 + r() * 2);
  }

  if (avecMarbre) {
    /* --- marbre de traçage en fonte --- */
    const { x: px, y: py, w: pw, h: ph } = MARBRE;
    x.save();
    x.filter = 'blur(14px)';
    x.fillStyle = 'rgba(25,15,10,.6)';
    x.fillRect(px + 30, py + 26, pw + 10, ph + 14);
    x.restore();
    x.fillStyle = '#3c4045';
    x.fillRect(px, py, pw, ph);
    const e = 14;
    let g = x.createLinearGradient(px, 0, px + e, 0);
    g.addColorStop(0, '#8d9298');
    g.addColorStop(1, '#5c6167');
    x.fillStyle = g;
    x.fillRect(px, py, e, ph);
    g = x.createLinearGradient(0, py, 0, py + e);
    g.addColorStop(0, '#9aa0a6');
    g.addColorStop(1, '#60656b');
    x.fillStyle = g;
    x.fillRect(px, py, pw, e);
    x.fillStyle = '#2c2f33';
    x.fillRect(px + pw - e, py, e, ph);
    x.fillStyle = '#34373b';
    x.fillRect(px, py + ph - e, pw, e);
    x.save();
    x.beginPath();
    x.rect(px + e, py + e, pw - 2 * e, ph - 2 * e);
    x.clip();
    x.fillStyle = '#585d63';
    x.fillRect(px, py, pw, ph);
    paver(x, await bruitAlpha({ fx: 0.6, oct: 2, graine: 6, w: 128, h: 128 }, 0.4, 0.95, [20, 22, 26], 0.35), { x0: px, y0: py, x1: px + pw, y1: py + ph });
    // Le grattage : un croissant brillant par case, orientation alternée.
    const C = 30;
    for (let gy = py + e; gy < py + ph; gy += C)
      for (let gx = px + e; gx < px + pw; gx += C) {
        const alt = ((gx - px) / C + (gy - py) / C) % 2 < 1;
        const cx = gx + C / 2 + (r() - 0.5) * 4, cy = gy + C / 2 + (r() - 0.5) * 4;
        x.strokeStyle = `rgba(200,206,212,${0.12 + r() * 0.14})`;
        x.lineWidth = 2.2;
        x.beginPath();
        x.arc(cx, cy, 9, alt ? 0.3 : 1.9, (alt ? 0.3 : 1.9) + 2.2);
        x.stroke();
        x.strokeStyle = 'rgba(15,16,18,.18)';
        x.lineWidth = 1.4;
        x.beginPath();
        x.arc(cx + 1, cy + 1.5, 10, alt ? 0.3 : 1.9, (alt ? 0.3 : 1.9) + 2.2);
        x.stroke();
      }
    // Rouille, et marques de traçage au bleu.
    for (let i = 0; i < 14; i++) {
      const rx = px + r() * pw, ry = py + r() * ph;
      x.save();
      x.filter = 'blur(3px)';
      x.fillStyle = `rgba(150,70,25,${0.12 + r() * 0.2})`;
      x.beginPath();
      x.ellipse(rx, ry, 6 + r() * 22, 4 + r() * 12, r() * 3, 0, 7);
      x.fill();
      x.restore();
    }
    x.save();
    x.filter = 'blur(5px)';
    x.fillStyle = 'rgba(40,70,140,.22)';
    x.fillRect(px + pw - 230, py + ph - 150, 170, 90);
    x.restore();
    x.strokeStyle = 'rgba(220,225,235,.35)';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(px + pw - 220, py + ph - 110);
    x.lineTo(px + pw - 70, py + ph - 110);
    x.moveTo(px + pw - 150, py + ph - 145);
    x.lineTo(px + pw - 150, py + ph - 70);
    x.stroke();
    x.restore();
    x.fillStyle = '#b08a3e';
    x.fillRect(px + pw / 2 - 60, py + ph - 12, 120, 10);

    /* --- le casier à visserie en tôle bleue --- */
    const { x: cx0, pas: cw, n } = CASIER;
    const cy0 = CASIER.y;
    const ch = CASIER.h;
    x.save();
    x.filter = 'blur(10px)';
    x.fillStyle = 'rgba(25,15,10,.55)';
    x.fillRect(cx0 + 18, cy0 + 18, cw * n + 20, ch + 10);
    x.restore();
    arrondi(x, cx0 - 10, cy0 - 10, cw * n + 20, ch + 20, 10);
    x.fillStyle = '#2c4f86';
    x.fill();
    x.strokeStyle = '#6d8fc6';
    x.lineWidth = 3;
    arrondi(x, cx0 - 8, cy0 - 8, cw * n + 16, ch + 16, 9);
    x.stroke();
    for (let k = 0; k < n; k++) {
      const bx = cx0 + k * cw;
      x.fillStyle = '#1d375f';
      x.fillRect(bx + 5, cy0 + 4, cw - 10, ch - 8);
      const ig = x.createLinearGradient(0, cy0, 0, cy0 + ch);
      ig.addColorStop(0, 'rgba(0,0,0,.45)');
      ig.addColorStop(0.25, 'rgba(0,0,0,0)');
      x.fillStyle = ig;
      x.fillRect(bx + 5, cy0 + 4, cw - 10, ch - 8);
      x.fillStyle = 'rgba(160,190,235,.25)';
      x.fillRect(bx + 5, cy0 + ch - 8, cw - 10, 3);
      if (k < n - 1) {
        x.fillStyle = '#4f74ad';
        x.fillRect(bx + cw - 3, cy0 - 6, 6, ch + 12);
      }
    }
    // Le dernier compartiment garde ses vis.
    for (let i = 0; i < 14; i++) {
      const sx = cx0 + 5 * cw + 22 + r() * 70, sy = cy0 + 20 + r() * 125, a = r() * 6.28;
      x.save();
      x.translate(sx, sy);
      x.rotate(a);
      x.fillStyle = '#c9b170';
      x.fillRect(0, -2.5, 30, 5);
      x.fillStyle = '#d9c483';
      x.beginPath();
      x.arc(0, 0, 6, 0, 7);
      x.fill();
      x.strokeStyle = '#7d6a30';
      x.lineWidth = 1.5;
      x.beginPath();
      x.moveTo(-4, 0);
      x.lineTo(4, 0);
      x.stroke();
      x.restore();
    }
  }

  /* --- la lumière de la lampe : chute, cosinus, crépuscule bleuté --- */
  const cx = LAMPE.x + 200, cy = LAMPE.y + 110;
  const R = Math.hypot(Math.max(b.x1 - cx, cx - b.x0), Math.max(b.y1 - cy, cy - b.y0));
  const lg = x.createRadialGradient(cx, cy, 0, cx, cy, R);
  for (let i = 0; i <= 14; i++) {
    const d = (R * i) / 14;
    const cs = LAMPE.z / Math.hypot(d, LAMPE.z);
    const a = cs / (1 + (d / 1150) ** 2);
    const c = [0.24, 0.29, 0.4].map((amb, j) => Math.min(255, Math.round(255 * (amb + [1.12, 0.94, 0.7][j]! * a))));
    lg.addColorStop(i / 14, `rgb(${c.join(',')})`);
  }
  x.save();
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = lg;
  x.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  x.restore();
  // Le jour bleu de la verrière, à droite.
  x.save();
  x.globalCompositeOperation = 'screen';
  const wg = x.createLinearGradient(Math.max(W, b.x1), 0, Math.max(W, b.x1) - 700, 0);
  wg.addColorStop(0, 'rgba(90,120,170,.25)');
  wg.addColorStop(1, 'rgba(90,120,170,0)');
  x.fillStyle = wg;
  x.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  x.restore();
}
