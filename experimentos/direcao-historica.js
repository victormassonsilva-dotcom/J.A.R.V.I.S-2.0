'use strict';
// Estudo educacional de direção. Usa somente candles públicos fechados da Binance Spot.
// Uso: node experimentos/direcao-historica.js BTCUSDT 15m 3000 3
// O horizonte é medido em candles. Não envia ordens nem usa conta de negociação.
const INTERVALS = { '1m': 60000, '3m': 180000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '2h': 7200000, '4h': 14400000, '1d': 86400000 };
const LABELS = ['alta', 'baixa', 'lateral'];
function validate(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw Error('Candles inválidos.');
  return rows.filter(x => Number.isFinite(x.t) && Number.isFinite(x.closeTime) && x.closeTime < now && Number.isFinite(x.c) && x.c > 0)
    .sort((a,b) => a.t-b.t).filter((x,i,a) => !i || x.t !== a[i-1].t);
}
function ema(values, period) {
  const a=2/(period+1), out=[]; let last=values[0];
  for (const v of values) { last=a*v+(1-a)*last; out.push(last); }
  return out;
}
function direction(change, threshold) {
  return change > threshold ? 'alta' : change < -threshold ? 'baixa' : 'lateral';
}
function evaluate(rows, { horizon=3, threshold=0.001, intervalMs=900000, now=Date.now() }={}) {
  if (!Number.isInteger(horizon) || horizon<1 || horizon>24 || !Number.isFinite(threshold) || threshold<0 || !Number.isFinite(intervalMs) || intervalMs<=0) throw Error('Parâmetros inválidos.');
  const c=validate(rows,now), prices=c.map(x=>x.c), fast=ema(prices,12), slow=ema(prices,26);
  const samples=[];
  for(let i=39;i+horizon<c.length;i++) {
    // Desconsidera janelas com candles ausentes. A regra usa apenas valores até i.
    let contiguous=true;
    for(let j=i-39;j<i+horizon;j++) if(c[j+1].t-c[j].t!==intervalMs) {contiguous=false;break;}
    if(!contiguous) continue;
    const momentum=prices[i]/prices[i-3]-1, spread=fast[i]/slow[i]-1;
    const pred=spread>threshold && momentum>0 ? 'alta' : spread < -threshold && momentum<0 ? 'baixa' : 'lateral';
    const actual=direction(prices[i+horizon]/prices[i]-1,threshold);
    samples.push({i,pred,actual,naive:direction(prices[i]/prices[i-1]-1,threshold)});
  }
  if(samples.length<100) throw Error('Poucos dados válidos. Use pelo menos 150 candles.');
  const split=Math.floor(c.length*0.7);
  // Rótulos do treino nunca atravessam o início do período de teste.
  const train=samples.filter(s=>s.i+horizon<split), test=samples.filter(s=>s.i>=split);
  if(!train.length || !test.length) throw Error('Amostra insuficiente para separar treino e teste.');
  const counts=Object.fromEntries(LABELS.map(k=>[k,0]));
  for(const s of train) counts[s.actual]++;
  const majority=LABELS.reduce((a,b)=>counts[b]>counts[a]?b:a);
  const matrix=Object.fromEntries(LABELS.map(a=>[a,Object.fromEntries(LABELS.map(b=>[b,0]))]));
  let correct=0, baseline=0, naive=0;
  for(const s of test) {matrix[s.actual][s.pred]++; correct+=s.pred===s.actual; baseline+=majority===s.actual; naive+=s.naive===s.actual;}
  const blocks=[];
  for(let start=0;start<test.length;start+=Math.max(1,Math.ceil(test.length/4))) {
    const part=test.slice(start,start+Math.max(1,Math.ceil(test.length/4)));
    blocks.push({n:part.length,accuracy:part.filter(s=>s.pred===s.actual).length/part.length});
  }
  return { candles:c.length, train:train.length, test:test.length, horizon, threshold, majority,
    accuracy:correct/test.length, baseline:baseline/test.length, naive:naive/test.length,
    matrix, blocks, firstTestTime:c[test[0].i].t, lastTestTime:c[test[test.length-1].i].t };
}
async function fetchHistory(symbol,interval,total) {
  if(!/^[A-Z0-9]{4,20}$/.test(symbol) || !INTERVALS[interval] || !Number.isInteger(total) || total<150 || total>20000) throw Error('Use símbolo, período e quantidade válidos.');
  let end=Date.now(), rows=[];
  while(rows.length<total) {
    const url=new URL('https://data-api.binance.vision/api/v3/klines');
    url.searchParams.set('symbol',symbol); url.searchParams.set('interval',interval);
    url.searchParams.set('limit',String(Math.min(1000,total-rows.length))); url.searchParams.set('endTime',String(end));
    const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw Error('Binance respondeu HTTP '+response.status+'. Tente novamente mais tarde.');
    const data=await response.json();
    if(!Array.isArray(data) || !data.length) break;
    const batch=data.map(k=>({t:Number(k[0]),c:Number(k[4]),closeTime:Number(k[6])}));
    const next= batch[0].t-1; if(!Number.isFinite(next) || next>=end) throw Error('Resposta histórica inválida.');
    rows=batch.concat(rows); end=next;
    if(data.length<Math.min(1000,total-(rows.length-data.length))) break;
  }
  return rows;
}
function print(r) {
  const pct=x=>(100*x).toFixed(1)+'%';
  console.log('ESTUDO HISTÓRICO — sem previsão garantida');
  console.log('Candles fechados:',r.candles,'| treino:',r.train,'| teste:',r.test);
  console.log('Horizonte:',r.horizon,'candles | faixa lateral:',pct(r.threshold));
  console.log('Acerto no teste:',pct(r.accuracy));
  console.log('Referência classe majoritária do treino ('+r.majority+'):',pct(r.baseline));
  console.log('Referência direção do candle anterior:',pct(r.naive));
  console.log('Acerto em blocos temporais:',r.blocks.map(b=>pct(b.accuracy)+' (n='+b.n+')').join(' | '));
  console.log('Matriz linhas=real, colunas=estimativa:',LABELS.join(', '));
  for(const label of LABELS) console.log(label, LABELS.map(p=>r.matrix[label][p]).join(' | '));
  console.log('Período de teste:',new Date(r.firstTestTime).toISOString(),'até',new Date(r.lastTestTime).toISOString());
  console.log('Janelas podem se sobrepor. Custos e execução não são simulados. Resultados passados não garantem resultados futuros.');
}
async function main(args) {
  if(args[0]==='--teste') {
    const assert=require('node:assert/strict');
    assert.equal(direction(0.002,0.001),'alta'); assert.equal(direction(-0.002,0.001),'baixa'); assert.equal(direction(0,0.001),'lateral');
    const rows=Array.from({length:500},(_,i)=>({t:i*60000,closeTime:(i+1)*60000-1,c:100*Math.pow(1.001,i)}));
    const r=evaluate(rows,{horizon:3,intervalMs:60000,now:99999999999});
    assert.equal(r.accuracy,1); assert.equal(r.baseline,1); assert.ok(r.test>0);
    assert.throws(()=>evaluate(rows,{horizon:0}));
    console.log('Testes básicos concluídos.'); return;
  }
  const symbol=String(args[0]||'BTCUSDT').toUpperCase(), interval=args[1]||'15m';
  const total=Number(args[2]||3000), horizon=Number(args[3]||3);
  if(!INTERVALS[interval]) throw Error('Período inválido: '+Object.keys(INTERVALS).join(', '));
  const rows=await fetchHistory(symbol,interval,total);
  console.log(symbol,interval); print(evaluate(rows,{horizon,intervalMs:INTERVALS[interval]}));
}
module.exports={validate,ema,direction,evaluate,fetchHistory};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{console.error('Erro:',e.message);process.exitCode=1;});
