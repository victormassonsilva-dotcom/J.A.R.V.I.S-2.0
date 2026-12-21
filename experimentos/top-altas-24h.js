'use strict';
// Maiores altas cripto em pares Spot USDT, janela móvel de 24 horas.
// Dados públicos. Não exige conta e não envia ordens.
const BASE='https://data-api.binance.vision';
async function getJson(path) {
  const res=await fetch(BASE+path,{signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw Error('Binance HTTP '+res.status);
  return res.json();
}
async function main() {
  const info=await getJson('/api/v3/exchangeInfo');
  const allowed=new Set(info.symbols.filter(s=>s.status==='TRADING' && s.quoteAsset==='USDT' && s.isSpotTradingAllowed!==false).map(s=>s.symbol));
  const tickers=await getJson('/api/v3/ticker/24hr');
  if (!Array.isArray(tickers)) throw Error('Resposta inesperada da Binance.');
  const top=tickers.filter(t=>allowed.has(t.symbol) && Number.isFinite(Number(t.priceChangePercent)) && Number(t.priceChangePercent)>0)
    .sort((a,b)=>Number(b.priceChangePercent)-Number(a.priceChangePercent)).slice(0,5);
  console.log('Top 5 altas cripto Spot USDT em 24h');
  console.log('Atualizado:',new Date().toISOString());
  console.table(top.map((t,i)=>({posicao:i+1,par:t.symbol,preco_USDT:t.lastPrice,alta_24h_pct:Number(t.priceChangePercent).toFixed(2)})));
  console.log('A lista muda com o mercado e pode diferir de outras plataformas.');
}
main().catch(e=>{console.error('Erro:',e.message);process.exitCode=1;});
