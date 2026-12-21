'use strict';
// Lista pública dos 5 pares Spot USDT com maior volume em 24h.
// Não usa conta, chave ou ordens.
const BASE = 'https://data-api.binance.vision';
async function getJson(path) {
  const res = await fetch(BASE + path, {signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw Error('Binance HTTP ' + res.status);
  return res.json();
}
async function main() {
  const info = await getJson('/api/v3/exchangeInfo');
  const allowed = new Set(info.symbols.filter(s=>s.status==='TRADING' && s.quoteAsset==='USDT' && s.isSpotTradingAllowed!==false).map(s=>s.symbol));
  const tickers = await getJson('/api/v3/ticker/24hr');
  if (!Array.isArray(tickers)) throw Error('Resposta inesperada da Binance.');
  const top = tickers.filter(t=>allowed.has(t.symbol) && Number.isFinite(Number(t.quoteVolume)) && Number(t.quoteVolume)>0)
    .sort((a,b)=>Number(b.quoteVolume)-Number(a.quoteVolume)).slice(0,5);
  console.log('Top 5 Spot USDT por volume nas últimas 24 horas');
  console.log('Atualizado:',new Date().toISOString());
  console.table(top.map((t,i)=>({posicao:i+1,par:t.symbol,volume_USDT:Number(t.quoteVolume).toFixed(2),variacao_24h_pct:Number(t.priceChangePercent).toFixed(2)})));
  console.log('Volume mede negociação passada e não prevê a direção do preço.');
}
main().catch(e=>{console.error('Erro:',e.message);process.exitCode=1;});
