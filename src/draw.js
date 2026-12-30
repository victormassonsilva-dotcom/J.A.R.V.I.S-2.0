'use strict';
// Desenho: o Jarvis NÃO controla mouse nem teclado. Ele descreve formas simples (retângulo, círculo, elipse,
// linha, polígono), este código gera um PNG na pasta do Jarvis e, no Windows, abre o arquivo no Paint.
const zlib = require('zlib');
const path = require('path');
const { spawn } = require('child_process');
const files = require('./files');

const SS = 2; // supersampling 2x para suavizar as bordas
const LIM = { minSize: 64, maxSize: 1600, maxShapes: 300, maxPoints: 60, maxCoord: 6000 };

const NAMED = { vermelho: '#d32f2f', verde: '#388e3c', azul: '#1976d2', amarelo: '#fdd835', preto: '#000000', branco: '#ffffff', rosa: '#f06292', laranja: '#fb8c00', roxo: '#7b1fa2', marrom: '#6d4c41', cinza: '#9e9e9e', ceu: '#87ceeb' };

function parseColor(c) {
  if (typeof c !== 'string') return null;
  const k = c.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const m = /^#([0-9a-f]{6})$/.exec(NAMED[k] || k);
  return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : null;
}

const num = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= LIM.maxCoord;

// ───────── PNG ─────────
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgb) {
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ───────── validação e renderização ─────────
function validate(spec) {
  const w = spec.largura === undefined ? 800 : spec.largura;
  const h = spec.altura === undefined ? 600 : spec.altura;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < LIM.minSize || h < LIM.minSize || w > LIM.maxSize || h > LIM.maxSize) {
    return { error: `Tamanho inválido: use números inteiros entre ${LIM.minSize} e ${LIM.maxSize}.` };
  }
  const bg = parseColor(spec.fundo === undefined ? '#ffffff' : spec.fundo);
  if (!bg) return { error: 'Cor de fundo inválida. Use #RRGGBB ou um nome como azul, verde, branco.' };
  const shapes = Array.isArray(spec.formas) ? spec.formas : [];
  if (!shapes.length) return { error: 'Faltam as formas do desenho.' };
  if (shapes.length > LIM.maxShapes) return { error: `Formas demais (máximo ${LIM.maxShapes}).` };
  const out = [];
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i] || {};
    const cor = parseColor(s.cor);
    const bad = (m) => ({ error: `Forma ${i + 1}: ${m}` });
    if (!cor) return bad('cor inválida.');
    switch (s.tipo) {
      case 'retangulo':
        if (![s.x, s.y, s.w, s.h].every(num) || s.w <= 0 || s.h <= 0) return bad('retângulo precisa de x, y, w e h.');
        break;
      case 'circulo':
        if (![s.cx, s.cy, s.r].every(num) || s.r <= 0) return bad('círculo precisa de cx, cy e r.');
        break;
      case 'elipse':
        if (![s.cx, s.cy, s.rx, s.ry].every(num) || s.rx <= 0 || s.ry <= 0 || (s.angulo !== undefined && !num(s.angulo))) return bad('elipse precisa de cx, cy, rx e ry.');
        break;
      case 'linha':
        if (![s.x1, s.y1, s.x2, s.y2].every(num) || (s.espessura !== undefined && (!num(s.espessura) || s.espessura <= 0))) return bad('linha precisa de x1, y1, x2 e y2.');
        break;
      case 'poligono':
        if (!Array.isArray(s.pontos) || s.pontos.length < 3 || s.pontos.length > LIM.maxPoints || !s.pontos.every((p) => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]))) return bad(`polígono precisa de 3 a ${LIM.maxPoints} pontos [x, y].`);
        break;
      default:
        return bad('tipo desconhecido. Use retangulo, circulo, elipse, linha ou poligono.');
    }
    out.push({ ...s, cor });
  }
  return { w, h, bg, shapes: out };
}

function render(v) {
  const W = v.w * SS;
  const H = v.h * SS;
  const big = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    big[i * 3] = v.bg[0];
    big[i * 3 + 1] = v.bg[1];
    big[i * 3 + 2] = v.bg[2];
  }
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 3;
    big[o] = c[0];
    big[o + 1] = c[1];
    big[o + 2] = c[2];
  };
  const clampX = (x) => Math.max(0, Math.min(W - 1, Math.floor(x)));
  const clampY = (y) => Math.max(0, Math.min(H - 1, Math.floor(y)));
  for (const s of v.shapes) {
    const c = s.cor;
    if (s.tipo === 'retangulo') {
      for (let y = clampY(s.y * SS); y <= clampY((s.y + s.h) * SS - 1); y++) for (let x = clampX(s.x * SS); x <= clampX((s.x + s.w) * SS - 1); x++) put(x, y, c);
    } else if (s.tipo === 'circulo' || s.tipo === 'elipse') {
      const rx = (s.tipo === 'circulo' ? s.r : s.rx) * SS;
      const ry = (s.tipo === 'circulo' ? s.r : s.ry) * SS;
      const cx = s.cx * SS;
      const cy = s.cy * SS;
      const a = ((s.angulo || 0) * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const R = Math.max(rx, ry);
      for (let y = clampY(cy - R); y <= clampY(cy + R); y++) {
        for (let x = clampX(cx - R); x <= clampX(cx + R); x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const xr = dx * cos + dy * sin;
          const yr = -dx * sin + dy * cos;
          if ((xr * xr) / (rx * rx) + (yr * yr) / (ry * ry) <= 1) put(x, y, c);
        }
      }
    } else if (s.tipo === 'linha') {
      const x1 = s.x1 * SS;
      const y1 = s.y1 * SS;
      const x2 = s.x2 * SS;
      const y2 = s.y2 * SS;
      const half = ((s.espessura || 3) * SS) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      for (let y = clampY(Math.min(y1, y2) - half); y <= clampY(Math.max(y1, y2) + half); y++) {
        for (let x = clampX(Math.min(x1, x2) - half); x <= clampX(Math.max(x1, x2) + half); x++) {
          const t = len2 ? Math.max(0, Math.min(1, ((x + 0.5 - x1) * dx + (y + 0.5 - y1) * dy) / len2)) : 0;
          const px = x1 + t * dx - (x + 0.5);
          const py = y1 + t * dy - (y + 0.5);
          if (px * px + py * py <= half * half) put(x, y, c);
        }
      }
    } else if (s.tipo === 'poligono') {
      const pts = s.pontos.map((p) => [p[0] * SS, p[1] * SS]);
      const ys = pts.map((p) => p[1]);
      for (let y = clampY(Math.min(...ys)); y <= clampY(Math.max(...ys)); y++) {
        const yc = y + 0.5;
        const xs = [];
        for (let i = 0; i < pts.length; i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[(i + 1) % pts.length];
          if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = clampX(xs[k]); x <= clampX(xs[k + 1]); x++) if (x + 0.5 >= xs[k] && x + 0.5 <= xs[k + 1]) put(x, y, c);
      }
    }
  }
  // reduz de volta ao tamanho final (média dos blocos): bordas suaves
  const out = Buffer.alloc(v.w * v.h * 3);
  for (let y = 0; y < v.h; y++) {
    for (let x = 0; x < v.w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const o = ((y * SS + j) * W + (x * SS + i)) * 3;
          r += big[o];
          g += big[o + 1];
          b += big[o + 2];
        }
      }
      const o2 = (y * v.w + x) * 3;
      out[o2] = Math.round(r / (SS * SS));
      out[o2 + 1] = Math.round(g / (SS * SS));
      out[o2 + 2] = Math.round(b / (SS * SS));
    }
  }
  return out;
}

// ───────── modelos prontos ─────────
function rosa() {
  const f = [{ tipo: 'linha', x1: 300, y1: 360, x2: 300, y2: 690, cor: '#2e7d32', espessura: 14 }];
  f.push({ tipo: 'elipse', cx: 245, cy: 560, rx: 62, ry: 22, angulo: -35, cor: '#388e3c' });
  f.push({ tipo: 'elipse', cx: 355, cy: 500, rx: 62, ry: 22, angulo: 35, cor: '#2e7d32' });
  for (let k = 0; k < 5; k++) {
    const a = k * 72 - 90;
    const r = (a * Math.PI) / 180;
    f.push({ tipo: 'elipse', cx: 300 + Math.cos(r) * 72, cy: 300 + Math.sin(r) * 72, rx: 84, ry: 56, angulo: a, cor: '#b71c1c' });
  }
  for (let k = 0; k < 5; k++) {
    const a = k * 72 - 54;
    const r = (a * Math.PI) / 180;
    f.push({ tipo: 'elipse', cx: 300 + Math.cos(r) * 44, cy: 300 + Math.sin(r) * 44, rx: 62, ry: 42, angulo: a, cor: '#d32f2f' });
  }
  f.push({ tipo: 'circulo', cx: 300, cy: 300, r: 40, cor: '#e53935' });
  f.push({ tipo: 'circulo', cx: 300, cy: 300, r: 24, cor: '#c62828' });
  f.push({ tipo: 'circulo', cx: 300, cy: 300, r: 10, cor: '#8e0000' });
  return { largura: 600, altura: 720, fundo: '#fff8e1', formas: f };
}

function casa() {
  return {
    largura: 800,
    altura: 600,
    fundo: '#87ceeb',
    formas: [
      { tipo: 'circulo', cx: 690, cy: 110, r: 55, cor: '#fdd835' },
      { tipo: 'retangulo', x: 0, y: 440, w: 800, h: 160, cor: '#43a047' },
      { tipo: 'retangulo', x: 240, y: 270, w: 320, h: 220, cor: '#ffe0b2' },
      { tipo: 'poligono', pontos: [[210, 280], [400, 140], [590, 280]], cor: '#b71c1c' },
      { tipo: 'retangulo', x: 365, y: 360, w: 70, h: 130, cor: '#6d4c41' },
      { tipo: 'retangulo', x: 275, y: 320, w: 65, h: 60, cor: '#90caf9' },
      { tipo: 'retangulo', x: 460, y: 320, w: 65, h: 60, cor: '#90caf9' },
      { tipo: 'circulo', cx: 423, cy: 428, r: 5, cor: '#fdd835' },
    ],
  };
}

const MODELOS = { rosa, casa };

function abrirNoPaint(caminho, { platform = process.platform, spawnFn = spawn } = {}) {
  if (process.env.JARVIS_OPEN_APPS === 'off') return { aberto: false, motivo: 'a abertura de programas está desligada' };
  if (platform !== 'win32') return { aberto: false, motivo: 'abrir no Paint só funciona no Windows' };
  const real = path.resolve(caminho);
  if (!real.startsWith(path.resolve(files.dir()) + path.sep) || path.extname(real).toLowerCase() !== '.png') {
    return { aberto: false, motivo: 'só abro imagens PNG da pasta do Jarvis' };
  }
  try {
    const child = spawnFn('mspaint.exe', [real], { detached: true, stdio: 'ignore' }); // sem shell, argumentos fixos
    if (child && child.on) child.on('error', () => {});
    if (child && child.unref) child.unref();
    return { aberto: true };
  } catch (e) {
    return { aberto: false, motivo: e.message };
  }
}

// args: { titulo, modelo, largura, altura, fundo, formas, abrir }
function desenhar(args = {}, opts = {}) {
  let spec = args;
  if (args.modelo) {
    if (!MODELOS[args.modelo]) return { ok: false, message: `Não tenho esse modelo. Tenho: ${Object.keys(MODELOS).join(', ')}.` };
    spec = MODELOS[args.modelo]();
  }
  const v = validate(spec);
  if (v.error) return { ok: false, message: v.error };
  const png = encodePng(v.w, v.h, render(v));
  const saved = files.salvarPng(args.titulo || args.modelo || 'desenho', png);
  const paint = args.abrir === false ? { aberto: false, motivo: 'abertura não pedida' } : abrirNoPaint(saved.caminho, opts);
  return {
    ok: true,
    ...saved,
    largura: v.w,
    altura: v.h,
    formas: v.shapes.length,
    abertoNoPaint: paint.aberto,
    message: paint.aberto ? `Desenho ${saved.arquivo} criado e aberto no Paint.` : `Desenho ${saved.arquivo} criado na pasta do Jarvis (não abri no Paint: ${paint.motivo}).`,
  };
}

module.exports = { desenhar, abrirNoPaint, validate, render, encodePng, parseColor, MODELOS, LIM };
