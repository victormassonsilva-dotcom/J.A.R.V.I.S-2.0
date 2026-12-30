'use strict';
// Vigilância em segundo plano: é ela que faz o Jarvis juntar experiência mesmo quando o senhor não está perguntando.
// Só LÊ dados e ANOTA no diário. Não envia ordem nenhuma.
const market = require('./market');
const journal = require('./journal');

// "BTCUSDT:15m,ETHUSDT:1h" -> [{ativo, tf}]  (entradas inválidas são ignoradas)
function parseWatchlist(text) {
  const out = [];
  for (const part of String(text || '').split(',')) {
    const [a, t] = part.split(':').map((x) => (x || '').trim());
    if (!a) continue;
    try {
      out.push({ ativo: market.normalizeSymbol(a), tf: market.normalizeInterval(t || '15m') });
    } catch {
      /* ignora item inválido */
    }
  }
  return out;
}

// analyze(args) deve devolver o mesmo objeto de analisarAtivo (que já registra sinais confirmados no diário)
async function scanOnce(list, analyze) {
  let sinais = 0;
  let falhas = 0;
  for (const item of list) {
    const r = await analyze({ ativo: item.ativo, tempo_grafico: item.tf });
    if (!r.ok) falhas++;
    else if (r.confirmado) sinais++;
  }
  const res = await journal.resolveOpen();
  return { varridos: list.length, sinais, falhas, ...res };
}

function start(analyze) {
  const list = parseWatchlist(process.env.WATCHLIST);
  if (!list.length) return null;
  const minutes = Math.max(1, Number(process.env.SCAN_MINUTES) || 5);
  const tick = () => scanOnce(list, analyze).catch((e) => console.error('Vigilância:', e.message));
  tick();
  const timer = setInterval(tick, minutes * 60000);
  timer.unref();
  console.log(`Vigilância ligada: ${list.map((x) => `${x.ativo} ${x.tf}`).join(', ')} a cada ${minutes} min.`);
  return timer;
}

module.exports = { parseWatchlist, scanOnce, start };
