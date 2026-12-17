'use strict';
// Indicadores técnicos sem dependências externas.
// Todos retornam arrays do mesmo tamanho da entrada, com NaN onde ainda não há dados.

function firstValid(v) {
  for (let i = 0; i < v.length; i++) if (!Number.isNaN(v[i])) return i;
  return -1;
}

function sma(v, len) {
  const n = v.length;
  const out = new Array(n).fill(NaN);
  const s = firstValid(v);
  if (s < 0) return out;
  let sum = 0;
  for (let i = s; i < n; i++) {
    sum += v[i];
    if (i - s >= len) sum -= v[i - len];
    if (i - s >= len - 1) out[i] = sum / len;
  }
  return out;
}

function ema(v, len) {
  const n = v.length;
  const out = new Array(n).fill(NaN);
  const s = firstValid(v);
  if (s < 0 || n - s < len) return out;
  const k = 2 / (len + 1);
  let sum = 0;
  for (let i = s; i < s + len; i++) sum += v[i];
  let prev = sum / len;
  out[s + len - 1] = prev;
  for (let i = s + len; i < n; i++) {
    prev = v[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

// Média móvel de Wilder (usada em ATR, RSI e ADX)
function rma(v, len) {
  const n = v.length;
  const out = new Array(n).fill(NaN);
  const s = firstValid(v);
  if (s < 0 || n - s < len) return out;
  let sum = 0;
  for (let i = s; i < s + len; i++) sum += v[i];
  let prev = sum / len;
  out[s + len - 1] = prev;
  for (let i = s + len; i < n; i++) {
    prev = (prev * (len - 1) + v[i]) / len;
    out[i] = prev;
  }
  return out;
}

function trueRange(h, l, c) {
  const out = new Array(h.length).fill(NaN);
  for (let i = 0; i < h.length; i++) {
    if (i === 0) out[i] = h[i] - l[i];
    else out[i] = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  }
  return out;
}

function atr(h, l, c, len) {
  return rma(trueRange(h, l, c), len);
}

function rsi(c, len) {
  const n = c.length;
  const up = new Array(n).fill(NaN);
  const dn = new Array(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const ch = c[i] - c[i - 1];
    up[i] = Math.max(ch, 0);
    dn[i] = Math.max(-ch, 0);
  }
  const au = rma(up, len);
  const ad = rma(dn, len);
  return au.map((x, i) => {
    if (Number.isNaN(x) || Number.isNaN(ad[i])) return NaN;
    if (ad[i] === 0) return 100;
    return 100 - 100 / (1 + x / ad[i]);
  });
}

function macdHist(c, fast = 12, slow = 26, sig = 9) {
  const ef = ema(c, fast);
  const es = ema(c, slow);
  const macd = ef.map((x, i) => (Number.isNaN(x) || Number.isNaN(es[i]) ? NaN : x - es[i]));
  const signal = ema(macd, sig);
  return macd.map((x, i) => (Number.isNaN(x) || Number.isNaN(signal[i]) ? NaN : x - signal[i]));
}

function adx(h, l, c, len = 14) {
  const n = h.length;
  const pdm = new Array(n).fill(NaN);
  const mdm = new Array(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const up = h[i] - h[i - 1];
    const dn = l[i - 1] - l[i];
    pdm[i] = up > dn && up > 0 ? up : 0;
    mdm[i] = dn > up && dn > 0 ? dn : 0;
  }
  const tr = trueRange(h, l, c);
  tr[0] = NaN;
  const trS = rma(tr, len);
  const pS = rma(pdm, len);
  const mS = rma(mdm, len);
  const dx = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(trS[i]) || Number.isNaN(pS[i]) || Number.isNaN(mS[i]) || trS[i] === 0) continue;
    const pdi = (100 * pS[i]) / trS[i];
    const mdi = (100 * mS[i]) / trS[i];
    dx[i] = pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
  }
  return rma(dx, len);
}

// VWAP que reinicia a cada dia UTC (aproximação do VWAP de sessão do TradingView em cripto)
function vwapDaily(t, h, l, c, v) {
  const out = new Array(t.length).fill(NaN);
  let day = null;
  let pv = 0;
  let vv = 0;
  for (let i = 0; i < t.length; i++) {
    const d = Math.floor(t[i] / 86400000);
    if (d !== day) {
      day = d;
      pv = 0;
      vv = 0;
    }
    const tp = (h[i] + l[i] + c[i]) / 3;
    pv += tp * v[i];
    vv += v[i];
    out[i] = vv > 0 ? pv / vv : tp;
  }
  return out;
}

function rollingMax(v, len) {
  const out = new Array(v.length).fill(NaN);
  for (let i = len - 1; i < v.length; i++) {
    let m = -Infinity;
    for (let k = i - len + 1; k <= i; k++) if (v[k] > m) m = v[k];
    out[i] = m;
  }
  return out;
}

function rollingMin(v, len) {
  const out = new Array(v.length).fill(NaN);
  for (let i = len - 1; i < v.length; i++) {
    let m = Infinity;
    for (let k = i - len + 1; k <= i; k++) if (v[k] < m) m = v[k];
    out[i] = m;
  }
  return out;
}

// Choppiness Index (14): acima de ~61,8 = mercado lateral
function chop(h, l, c, len = 14) {
  const tr = trueRange(h, l, c);
  const trSum = sma(tr, len).map((x) => x * len);
  const hi = rollingMax(h, len);
  const lo = rollingMin(l, len);
  return trSum.map((x, i) => {
    if (Number.isNaN(x) || Number.isNaN(hi[i]) || Number.isNaN(lo[i])) return NaN;
    if (hi[i] <= lo[i]) return 50;
    return (100 * Math.log10(x / (hi[i] - lo[i]))) / Math.log10(len);
  });
}

module.exports = { sma, ema, rma, trueRange, atr, rsi, macdHist, adx, vwapDaily, rollingMax, rollingMin, chop, firstValid };
