'use strict';
// Gera candles sintéticos determinísticos para os testes (nada de internet).
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCandles(n, { seed = 1, start = 100, drift = 0, vol = 0.004, tfMs = 900000, t0 = 1700000000000 } = {}) {
  const r = rng(seed);
  const out = [];
  let price = start;
  for (let i = 0; i < n; i++) {
    const o = price;
    const c = o * (1 + drift + (r() - 0.5) * 2 * vol);
    const h = Math.max(o, c) * (1 + r() * vol * 0.6);
    const l = Math.min(o, c) * (1 - r() * vol * 0.6);
    const v = 1000 + r() * 500;
    const t = t0 + i * tfMs;
    out.push({ t, o, h, l, c, v, closeTime: t + tfMs - 1 });
    price = c;
  }
  return out;
}

module.exports = { rng, makeCandles };
