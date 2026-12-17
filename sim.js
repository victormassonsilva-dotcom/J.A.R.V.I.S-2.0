'use strict';
// Regra única de simulação, usada pelo backtest e pelo diário de sinais:
// entrada, stop, parcial de 50% no alvo 1 (stop vai para a entrada), alvo 2 e saída por tempo.
// Ordem dentro do candle é PESSIMISTA: o stop vale antes do alvo.

// side: 1 compra, -1 venda. bars: { h:[], l:[], c:[] }. start: índice do candle da entrada (ele já pode bater no stop).
// forceClose: se faltar histórico, fecha no último candle (backtest). Sem isso, devolve done:false (operação ainda aberta).
function simulateTrade(side, entry, stop, o, bars, start, forceClose = false) {
  const dist = Math.abs(entry - stop);
  if (!(dist > 0) || (side === 1 ? entry <= stop : entry >= stop)) return { invalid: true };
  const rr = o.rr;
  const pR = Math.min(o.partialR, rr * 0.9);
  const tp1 = entry + side * dist * pR;
  const tp2 = entry + side * dist * rr;
  const n = bars.h.length;
  const last = Math.min(n - 1, start + o.maxBars - 1);
  let partial = false;
  let curStop = stop;
  let R = null;
  let exitBar = null;
  for (let j = start; j <= last; j++) {
    const stopHit = side === 1 ? bars.l[j] <= curStop : bars.h[j] >= curStop;
    if (stopHit) {
      R = partial ? 0.5 * pR : -1; // depois da parcial o stop está na entrada
      exitBar = j;
      break;
    }
    const tp1Hit = side === 1 ? bars.h[j] >= tp1 : bars.l[j] <= tp1;
    if (!partial && tp1Hit) {
      partial = true;
      curStop = entry;
      continue; // conservador: não conta o alvo 2 no mesmo candle da parcial
    }
    const tp2Hit = side === 1 ? bars.h[j] >= tp2 : bars.l[j] <= tp2;
    if (tp2Hit) {
      R = partial ? 0.5 * pR + 0.5 * rr : rr;
      exitBar = j;
      break;
    }
  }
  if (R === null) {
    const windowComplete = start + o.maxBars - 1 <= n - 1;
    if (!windowComplete && !forceClose) return { done: false };
    exitBar = last;
    const rt = (side * (bars.c[exitBar] - entry)) / dist;
    R = partial ? 0.5 * pR + 0.5 * rt : rt;
  }
  R -= ((entry * o.feePct) / 100 * 2) / dist; // taxas de ida e volta, em R
  return { done: true, R, exitBar, barras: exitBar - start + 1 };
}

function stats(trades) {
  const n = trades.length;
  if (!n) return { n: 0 };
  const wins = trades.filter((t) => t.R > 0);
  const gp = wins.reduce((a, t) => a + t.R, 0);
  const gl = Math.abs(trades.filter((t) => t.R <= 0).reduce((a, t) => a + t.R, 0));
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const t of trades) {
    eq += t.R;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  return { n, winRate: (wins.length / n) * 100, avgR: trades.reduce((a, t) => a + t.R, 0) / n, pf: gl > 0 ? gp / gl : Infinity, totalR: eq, maxDD: dd };
}

module.exports = { simulateTrade, stats };
