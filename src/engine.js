'use strict';
// Motor de regras do Jarvis: reproduz a lógica do indicador "Preditor Sniper".
// Importante: é uma PORTA da lógica, não uma cópia idêntica. Dados, VWAP e timeframes maiores
// podem diferir um pouco do TradingView. Compare sinais lado a lado antes de confiar.
const I = require('./indicators');

const DEFAULTS = {
  minScore: 7,
  emaF: 21,
  emaS: 50,
  atrLen: 14,
  pivLen: 5,
  adxMin: 18,
  chopMax: 61.8,
  volMin: 0.8,
  slBuf: 0.25,
  minStopAtr: 0.8,
  maxStopAtr: 3,
  rr: 2,
  partialR: 1,
  minRoom: 1.5,
  feePct: 0.05,
  costMult: 4,
  useCost: true,
  useSpike: true,
  tickSize: 0,
  allowLong: true,
  allowShort: true,
};

const WARMUP = 80;

function buildSeries(candles, userParams = {}) {
  const p = { ...DEFAULTS, ...userParams };
  const n = candles.length;
  const t = candles.map((x) => x.t);
  const o = candles.map((x) => x.o);
  const h = candles.map((x) => x.h);
  const l = candles.map((x) => x.l);
  const c = candles.map((x) => x.c);
  const v = candles.map((x) => x.v);

  const emaF = I.ema(c, p.emaF);
  const emaS = I.ema(c, p.emaS);
  const atr = I.atr(h, l, c, p.atrLen);
  const rsi = I.rsi(c, 14);
  const hist = I.macdHist(c);
  const adx = I.adx(h, l, c, 14);
  const volSma = I.sma(v, 20);
  const vwap = I.vwapDaily(t, h, l, c, v);
  const chop = I.chop(h, l, c, 14);

  const rng = h.map((x, i) => x - l[i]);
  const body = c.map((x, i) => Math.abs(x - o[i]));
  const upW = h.map((x, i) => x - Math.max(o[i], c[i]));
  const loW = o.map((x, i) => Math.min(x, c[i]) - l[i]);
  const avgBody = I.sma(body, 14);
  const lo3 = I.rollingMin(l, 3);
  const hi3 = I.rollingMax(h, 3);
  const rng3max = I.rollingMax(rng, 3);
  const bull = c.map((x, i) => x > o[i]);
  const bear = c.map((x, i) => x < o[i]);

  const strongBull = new Array(n).fill(false);
  const strongBear = new Array(n).fill(false);
  const bullName = new Array(n).fill('');
  const bearName = new Array(n).fill('');
  for (let i = 0; i < n; i++) {
    strongBull[i] = bull[i] && rng[i] > 0 && c[i] >= l[i] + rng[i] * 0.65 && body[i] >= avgBody[i] * 0.8;
    strongBear[i] = bear[i] && rng[i] > 0 && c[i] <= h[i] - rng[i] * 0.65 && body[i] >= avgBody[i] * 0.8;
    if (i < 2 || Number.isNaN(avgBody[i])) continue;
    const engulfBull = bear[i - 1] && bull[i] && c[i] >= o[i - 1] && o[i] <= c[i - 1] && body[i] > body[i - 1];
    const engulfBear = bull[i - 1] && bear[i] && c[i] <= o[i - 1] && o[i] >= c[i - 1] && body[i] > body[i - 1];
    const hammer = rng[i] > 0 && body[i] > rng[i] * 0.1 && loW[i] >= 2 * body[i] && upW[i] <= body[i] * 0.6;
    const shooter = rng[i] > 0 && body[i] > rng[i] * 0.1 && upW[i] >= 2 * body[i] && loW[i] <= body[i] * 0.6;
    const morning = bear[i - 2] && body[i - 2] > avgBody[i] && body[i - 1] < body[i - 2] * 0.4 && bull[i] && c[i] > (o[i - 2] + c[i - 2]) / 2;
    const evening = bull[i - 2] && body[i - 2] > avgBody[i] && body[i - 1] < body[i - 2] * 0.4 && bear[i] && c[i] < (o[i - 2] + c[i - 2]) / 2;
    bullName[i] = morning ? 'Estrela da Manhã' : engulfBull ? 'Engolfo Alta' : hammer ? 'Martelo' : '';
    bearName[i] = evening ? 'Estrela da Tarde' : engulfBear ? 'Engolfo Baixa' : shooter ? 'Estrela Cadente' : '';
  }

  // Estrutura: pivôs, BOS e CHoCH (passada causal, sem olhar o futuro)
  const PH1 = new Array(n).fill(NaN);
  const PH2 = new Array(n).fill(NaN);
  const PL1 = new Array(n).fill(NaN);
  const PL2 = new Array(n).fill(NaN);
  const STREND = new Array(n).fill(0);
  const LASTBOSBAR = new Array(n).fill(-1e9);
  const LASTBOSTXT = new Array(n).fill('—');
  const BOSUP = new Array(n).fill(false);
  const BOSDN = new Array(n).fill(false);
  let ph1 = NaN;
  let ph2 = NaN;
  let pl1 = NaN;
  let pl2 = NaN;
  let sTrend = 0;
  let lastBosBar = -1e9;
  let lastBosTxt = '—';
  const pv = p.pivLen;
  for (let i = 0; i < n; i++) {
    if (i >= 2 * pv) {
      const idx = i - pv;
      let isH = true;
      let isL = true;
      for (let j = idx - pv; j <= idx + pv; j++) {
        if (j === idx) continue;
        if (j < idx) {
          if (!(h[idx] > h[j])) isH = false;
          if (!(l[idx] < l[j])) isL = false;
        } else {
          if (!(h[idx] >= h[j])) isH = false;
          if (!(l[idx] <= l[j])) isL = false;
        }
      }
      if (isH) {
        ph2 = ph1;
        ph1 = h[idx];
      }
      if (isL) {
        pl2 = pl1;
        pl1 = l[idx];
      }
    }
    PH1[i] = ph1;
    PH2[i] = ph2;
    PL1[i] = pl1;
    PL2[i] = pl2;
    const prevPh1 = i > 0 ? PH1[i - 1] : NaN;
    const prevPl1 = i > 0 ? PL1[i - 1] : NaN;
    const xUp = i > 0 && !Number.isNaN(ph1) && !Number.isNaN(prevPh1) && c[i] > ph1 && c[i - 1] <= prevPh1;
    const xDn = i > 0 && !Number.isNaN(pl1) && !Number.isNaN(prevPl1) && c[i] < pl1 && c[i - 1] >= prevPl1;
    const chochUp = xUp && sTrend === -1;
    const chochDn = xDn && sTrend === 1;
    const bosUp = xUp && sTrend !== -1;
    const bosDn = xDn && sTrend !== 1;
    if (bosUp || chochUp) {
      lastBosBar = i;
      lastBosTxt = chochUp ? 'CHoCH de alta' : 'BOS de alta';
      sTrend = 1;
    }
    if (bosDn || chochDn) {
      lastBosBar = i;
      lastBosTxt = chochDn ? 'CHoCH de baixa' : 'BOS de baixa';
      sTrend = -1;
    }
    STREND[i] = sTrend;
    LASTBOSBAR[i] = lastBosBar;
    LASTBOSTXT[i] = lastBosTxt;
    BOSUP[i] = bosUp;
    BOSDN[i] = bosDn;
  }

  // varreduras de liquidez, zonas e pullbacks
  const sweepBull = new Array(n).fill(false);
  const sweepBear = new Array(n).fill(false);
  const swLvlB = new Array(n).fill(NaN);
  const swLvlS = new Array(n).fill(NaN);
  const atSup = new Array(n).fill(false);
  const atRes = new Array(n).fill(false);
  const pullBull = new Array(n).fill(false);
  const pullBear = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const a = atr[i];
    if (Number.isNaN(a)) continue;
    const swBullA = !Number.isNaN(PL1[i]) && l[i] < PL1[i] && c[i] > PL1[i];
    const swBullB = !Number.isNaN(PL2[i]) && l[i] < PL2[i] && c[i] > PL2[i];
    const swBearA = !Number.isNaN(PH1[i]) && h[i] > PH1[i] && c[i] < PH1[i];
    const swBearB = !Number.isNaN(PH2[i]) && h[i] > PH2[i] && c[i] < PH2[i];
    swLvlB[i] = swBullA ? PL1[i] : PL2[i];
    swLvlS[i] = swBearA ? PH1[i] : PH2[i];
    sweepBull[i] = (swBullA || swBullB) && swLvlB[i] - l[i] <= a * 1.5 && loW[i] > rng[i] * 0.35;
    sweepBear[i] = (swBearA || swBearB) && h[i] - swLvlS[i] <= a * 1.5 && upW[i] > rng[i] * 0.35;
    atSup[i] = (!Number.isNaN(PL1[i]) && Math.abs(l[i] - PL1[i]) <= a * 0.7) || (!Number.isNaN(PL2[i]) && Math.abs(l[i] - PL2[i]) <= a * 0.7);
    atRes[i] = (!Number.isNaN(PH1[i]) && Math.abs(h[i] - PH1[i]) <= a * 0.7) || (!Number.isNaN(PH2[i]) && Math.abs(h[i] - PH2[i]) <= a * 0.7);
    if (i >= 2 && !Number.isNaN(emaF[i])) {
      let minD = Infinity;
      let maxD = -Infinity;
      for (let k = 0; k < 3; k++) {
        minD = Math.min(minD, l[i - k] - emaF[i - k]);
        maxD = Math.max(maxD, h[i - k] - emaF[i - k]);
      }
      pullBull[i] = minD <= a * 0.25 && c[i] > emaF[i];
      pullBear[i] = maxD >= -a * 0.25 && c[i] < emaF[i];
    }
  }

  return {
    p, n, t, o, h, l, c, v, emaF, emaS, atr, rsi, hist, adx, volSma, vwap, chop, rng, body, upW, loW, avgBody,
    lo3, hi3, rng3max, strongBull, strongBear, bullName, bearName, PH1, PH2, PL1, PL2, STREND, LASTBOSBAR, LASTBOSTXT,
    BOSUP, BOSDN, sweepBull, sweepBear, swLvlB, swLvlS, atSup, atRes, pullBull, pullBear,
  };
}

function fmt(x) {
  if (!Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 7;
  return Number(x.toFixed(d)).toString();
}

function join(a, b) {
  return a === '' ? b : b === '' ? a : `${a} → ${b}`;
}

function decideAt(S, i, ctx = {}) {
  const p = S.p;
  if (i < WARMUP || i >= S.n) return null;
  const need = [S.atr[i], S.emaF[i], S.emaS[i], S.rsi[i], S.adx[i], S.volSma[i], S.chop[i], S.hist[i], S.hist[i - 1], S.vwap[i]];
  if (need.some((x) => Number.isNaN(x))) return null;

  const htfUp1 = !!ctx.htfUp1;
  const htfUp2 = !!ctx.htfUp2;
  const close = S.c[i];
  const atr = S.atr[i];
  const rec = (arr, k) => {
    for (let j = 0; j < k; j++) if (i - j >= 0 && arr[i - j]) return true;
    return false;
  };

  const sweepBullR = rec(S.sweepBull, 3);
  const sweepBearR = rec(S.sweepBear, 3);
  const atSupR = rec(S.atSup, 3);
  const atResR = rec(S.atRes, 3);
  const pullBull = S.pullBull[i];
  const pullBear = S.pullBear[i];
  const patBullTxt = S.bullName[i] || S.bullName[i - 1] || '';
  const patBearTxt = S.bearName[i] || S.bearName[i - 1] || '';
  const patBullR = patBullTxt !== '';
  const patBearR = patBearTxt !== '';
  const strongBull = S.strongBull[i];
  const strongBear = S.strongBear[i];
  const sTrend = S.STREND[i];
  const bosUp = S.BOSUP[i];
  const bosDn = S.BOSDN[i];
  const volHigh = S.v[i] >= S.volSma[i] * 1.2;

  const longA = (sweepBullR || (atSupR && patBullR)) && strongBull;
  const shortA = (sweepBearR || (atResR && patBearR)) && strongBear;
  const longB = sTrend === 1 && htfUp1 && pullBull && strongBull;
  const shortB = sTrend === -1 && !htfUp1 && pullBear && strongBear;
  const longC = bosUp && volHigh && strongBull && htfUp1;
  const shortC = bosDn && volHigh && strongBear && !htfUp1;
  const setupLong = longA || longB || longC;
  const setupShort = shortA || shortB || shortC;

  const b = (x) => (x ? 1 : 0);
  const rsi = S.rsi[i];
  const hist = S.hist[i];
  const histPrev = S.hist[i - 1];
  const scoreL =
    b(htfUp1) + b(htfUp2) + b(sTrend === 1) + b(S.emaF[i] > S.emaS[i]) + b(patBullR || sweepBullR) + b(atSupR || pullBull) +
    b(volHigh) + b(rsi > 50 && rsi < 70 && hist > histPrev) + b(S.adx[i] >= 25) + b(close > S.vwap[i]);
  const scoreS =
    b(!htfUp1) + b(!htfUp2) + b(sTrend === -1) + b(S.emaF[i] < S.emaS[i]) + b(patBearR || sweepBearR) + b(atResR || pullBear) +
    b(volHigh) + b(rsi < 50 && rsi > 30 && hist < histPrev) + b(S.adx[i] >= 25) + b(close < S.vwap[i]);

  const minD = atr * p.minStopAtr;
  const slL = Math.min(S.lo3[i] - atr * p.slBuf, close - minD);
  const slS = Math.max(S.hi3[i] + atr * p.slBuf, close + minD);
  const distL = close - slL;
  const distS = slS - close;
  const stopOkL = distL <= atr * p.maxStopAtr;
  const stopOkS = distS <= atr * p.maxStopAtr;
  const ph1 = S.PH1[i];
  const ph2 = S.PH2[i];
  const pl1 = S.PL1[i];
  const pl2 = S.PL2[i];
  const resAbove = ph1 > close ? ph1 : ph2 > close ? ph2 : NaN;
  const supBelow = pl1 < close ? pl1 : pl2 < close ? pl2 : NaN;
  const roomL = Number.isNaN(resAbove) || resAbove - close >= distL * p.minRoom;
  const roomS = Number.isNaN(supBelow) || close - supBelow >= distS * p.minRoom;
  const roundCost = (close * p.feePct) / 100 * 2 + p.tickSize * 4;
  const costOkL = !p.useCost || distL * p.rr >= p.costMult * roundCost;
  const costOkS = !p.useCost || distS * p.rr >= p.costMult * roundCost;
  const extL = close - S.emaF[i] > atr * 2.5;
  const extS = S.emaF[i] - close > atr * 2.5;

  const spike = p.useSpike && S.rng3max[i] > atr * 3;
  const trending = S.adx[i] >= p.adxMin;
  const notChop = S.chop[i] <= p.chopMax;
  const volOk = S.v[i] >= S.volSma[i] * p.volMin;
  const envOk = !spike && trending && notChop && volOk;

  const longRaw = p.allowLong && setupLong && scoreL >= p.minScore && !patBearR && roomL && stopOkL && costOkL && !extL && rsi < 78 && envOk;
  const shortRaw = p.allowShort && setupShort && scoreS >= p.minScore && !patBullR && roomS && stopOkS && costOkS && !extS && rsi > 22 && envOk;

  // lado dominante
  const domBull = scoreL > scoreS || (scoreL === scoreS && htfUp1);
  let lado = domBull ? 'COMPRA' : 'VENDA';
  let confirmado = false;
  if (longRaw && !shortRaw) {
    lado = 'COMPRA';
    confirmado = true;
  } else if (shortRaw && !longRaw) {
    lado = 'VENDA';
    confirmado = true;
  } else if (longRaw && shortRaw) {
    lado = scoreL >= scoreS ? 'COMPRA' : 'VENDA';
    confirmado = true;
  }
  const isBuy = lado === 'COMPRA';
  const score = isBuy ? scoreL : scoreS;
  const confianca = Math.min(score * 9, 99);

  const recentBos = i - S.LASTBOSBAR[i] <= 8;
  const structTxt = `${sTrend === 1 ? 'estrutura de alta' : sTrend === -1 ? 'estrutura de baixa' : 'estrutura indefinida'}${recentBos ? ` (${S.LASTBOSTXT[i]})` : ''}`;
  const wick = isBuy
    ? sweepBullR ? `pavio varreu a mínima em ${fmt(S.swLvlB[i])} e voltou` : ''
    : sweepBearR ? `pavio varreu a máxima em ${fmt(S.swLvlS[i])} e voltou` : '';
  const pat = isBuy ? patBullTxt : patBearTxt;
  const setupTxt = isBuy
    ? longA ? 'reversão em liquidez' : longB ? 'pullback na tendência' : longC ? 'rompimento com volume' : ''
    : shortA ? 'reversão em liquidez' : shortB ? 'repique na tendência' : shortC ? 'rompimento com volume' : '';
  const strong = isBuy ? strongBull : strongBear;
  let motivo = join(wick, pat);
  motivo = join(motivo, setupTxt);
  motivo = join(motivo, structTxt);
  motivo = join(motivo, strong ? 'candle confirmou' : 'sem candle de confirmação');

  const falta = [];
  if (!confirmado) {
    if (isBuy) {
      if (!setupLong) falta.push('sem gatilho de compra (varredura, pullback ou rompimento)');
      if (scoreL < p.minScore) falta.push(`pontuação ${scoreL}/10, mínimo ${p.minScore}`);
      if (patBearR) falta.push('padrão de venda contra');
      if (!roomL) falta.push('alvo barrado por resistência próxima');
      if (!stopOkL) falta.push('stop distante demais');
      if (!costOkL) falta.push('alvo não paga os custos');
      if (extL) falta.push('preço esticado');
      if (rsi >= 78) falta.push('RSI esticado');
    } else {
      if (!setupShort) falta.push('sem gatilho de venda (varredura, repique ou rompimento)');
      if (scoreS < p.minScore) falta.push(`pontuação ${scoreS}/10, mínimo ${p.minScore}`);
      if (patBullR) falta.push('padrão de compra contra');
      if (!roomS) falta.push('alvo barrado por suporte próximo');
      if (!stopOkS) falta.push('stop distante demais');
      if (!costOkS) falta.push('alvo não paga os custos');
      if (extS) falta.push('preço esticado');
      if (rsi <= 22) falta.push('RSI esticado');
    }
    if (spike) falta.push('candle explosivo');
    if (!notChop) falta.push('mercado lateral');
    if (!trending) falta.push('ADX baixo, tendência fraca');
    if (!volOk) falta.push('volume baixo');
  }

  const stop = isBuy ? slL : slS;
  const dist = Math.abs(close - stop);
  const dir = isBuy ? 1 : -1;
  return {
    lado,
    confirmado,
    confianca,
    pontuacao: score,
    pontuacaoMinima: p.minScore,
    entrada: close,
    stop,
    alvo1: close + dir * dist * Math.min(p.partialR, p.rr * 0.9),
    alvo2: close + dir * dist * p.rr,
    motivo,
    gatilho: setupTxt || 'sem gatilho',
    rr: p.rr,
    partialR: p.partialR,
    oQueFalta: falta,
    estrutura: sTrend === 1 ? 'alta' : sTrend === -1 ? 'baixa' : 'indefinida',
    ultimoRompimento: recentBos ? S.LASTBOSTXT[i] : null,
    tendenciaMaior: { tf1: htfUp1 ? 'alta' : 'baixa', tf2: htfUp2 ? 'alta' : 'baixa' },
    indicadores: { rsi: Number(rsi.toFixed(1)), adx: Number(S.adx[i].toFixed(1)), chop: Number(S.chop[i].toFixed(1)) },
  };
}

function analyze(candles, ctx = {}, params = {}) {
  const S = buildSeries(candles, params);
  return decideAt(S, S.n - 1, ctx);
}

module.exports = { DEFAULTS, WARMUP, buildSeries, decideAt, analyze, fmt };
