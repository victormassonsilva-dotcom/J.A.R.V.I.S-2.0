'use strict';
// Estudo retrospectivo. Sem ordens ou acesso a conta de negociação.
// node experimentos/avaliacao-seletiva.js BTCUSDT 15m 3000 3
const { validate, ema, direction, fetchHistory } = require('./direcao-historica');
const LABELS = ['alta', 'baixa', 'lateral'];
const MS = { '1m':60000, '3m':180000, '5m':300000, '15m':900000, '30m':1800000, '1h':3600000, '2h':7200000, '4h':14400000, '1d':86400000 };
const LEVELS = [0.40, 0.50, 0.60, 0.70, 0.75, 0.80, 0.90];
const TARGET = 0.75;
function samplesFrom(rows, horizon, intervalMs, now) {
  const c = validate(rows, now), p = c.map(x => x.c);
  const fast = ema(p, 12), slow = ema(p, 26), out = [];
  // Uma observação a cada horizonte reduz a sobreposição dos rótulos.
  for (let i=40; i+horizon<c.length; i+=horizon) {
    let ok = true;
    for (let j=i-40; j<i+horizon; j++) if (c[j+1].t-c[j].t!==intervalMs) { ok=false; break; }
    if (!ok) continue;
    const spread = fast[i]/slow[i]-1, momentum = p[i]/p[i-3]-1;
    const returns = [];
    for (let j=i-13; j<=i; j++) returns.push(p[j]/p[j-1]-1);
    const vol = Math.sqrt(returns.reduce((s,x)=>s+x*x,0)/returns.length);
    const scale = Math.max(vol, 0.00001);
    const bin = x => x/scale>0.5 ? '+' : x/scale< -0.5 ? '-' : '0';
    const key = [bin(spread), bin(momentum), vol>0.002 ? 'alta' : 'baixa'].join('|');
    out.push({i, time:c[i].t, key, actual:direction(p[i+horizon]/p[i]-1,0.001)});
  }
  return {c, out};
}
function fit(train) {
  const prior = Object.fromEntries(LABELS.map(k=>[k,0])), bins = new Map();
  for (const s of train) {
    prior[s.actual]++;
    if (!bins.has(s.key)) bins.set(s.key, Object.fromEntries(LABELS.map(k=>[k,0])));
    bins.get(s.key)[s.actual]++;
  }
  return {prior, bins, n:train.length};
}
function estimate(s, model) {
  const counts = model.bins.get(s.key);
  if (!counts) return null;
  const n = LABELS.reduce((a,k)=>a+counts[k],0);
  if (n<20) return null;
  // Suavização pelas frequências do treino. A pontuação não é probabilidade calibrada.
  const scores = LABELS.map(k=>({label:k, score:(counts[k]+20*model.prior[k]/model.n)/(n+20)}));
  scores.sort((a,b)=>b.score-a.score);
  return scores[0];
}
function measure(part, model, level) {
  const majority = LABELS.reduce((a,b)=>model.prior[b]>model.prior[a]?b:a);
  let emitted=0, correct=0, baseline=0;
  const matrix = Object.fromEntries(LABELS.map(a=>[a,Object.fromEntries(LABELS.map(b=>[b,0]))]));
  for (const s of part) {
    const pred = estimate(s,model);
    if (!pred || pred.score<level) continue;
    emitted++; correct+=pred.label===s.actual; baseline+=majority===s.actual;
    matrix[s.actual][pred.label]++;
  }
  return {total:part.length, emitted, correct, coverage:part.length?emitted/part.length:0,
    accuracy:emitted?correct/emitted:null, baseline:emitted?baseline/emitted:null, matrix};
}
function evaluateSelective(rows, {horizon=3, intervalMs=900000, now=Date.now()}={}) {
  if (!Number.isInteger(horizon)||horizon<1||horizon>24||!Number.isFinite(intervalMs)||intervalMs<=0) throw Error('Parâmetros inválidos.');
  const {c,out} = samplesFrom(rows,horizon,intervalMs,now);
  const a=Math.floor(c.length*0.50), b=Math.floor(c.length*0.70);
  const train=out.filter(s=>s.i+horizon<a);
  const validation=out.filter(s=>s.i>=a && s.i+horizon<b);
  const test=out.filter(s=>s.i>=b);
  if (train.length<50 || validation.length<30 || test.length<30) throw Error('Poucos dados. Aumente a quantidade de candles ou reduza o horizonte.');
  const model=fit(train);
  const candidates=LEVELS.map(level=>({level,...measure(validation,model,level)}));
  const eligible=candidates.filter(x=>x.emitted>=50 && x.accuracy>=TARGET).sort((x,y)=>y.emitted-x.emitted);
  // Se a validação não atingir a meta, avalia um limiar fixo apenas para diagnóstico.
  const level=eligible.length?eligible[0].level:0.75;
  return {train:train.length, validation:validation.length, test:test.length, selected:eligible.length>0, level,
    validationResult:measure(validation,model,level), result:measure(test,model,level),
    firstTest: test[0].time, lastTest:test[test.length-1].time};
}
function print(r) {
  const pct=x=>x===null?'sem amostras':(x*100).toFixed(1)+'%';
  console.log('ESTUDO HISTÓRICO SELETIVO — sem garantia de 75%');
  console.log('Treino:',r.train,'| validação:',r.validation,'| teste:',r.test);
  console.log('Limiar:',r.level,'|',r.selected?'selecionado na validação':'meta não atingida na validação; limiar fixo para diagnóstico');
  for (const [name,m] of [['Validação',r.validationResult],['Teste final',r.result]]) {
    console.log(name,'| acerto:',pct(m.accuracy),'| cobertura:',pct(m.coverage),'| emitidos:',m.emitted,'/',m.total,'| referência no mesmo conjunto:',pct(m.baseline));
  }
  console.log('Matriz do teste: linhas reais, colunas estimadas',LABELS.join(', '));
  for (const k of LABELS) console.log(k,LABELS.map(x=>r.result.matrix[k][x]).join(' | '));
  console.log('Teste:',new Date(r.firstTest).toISOString(),'até',new Date(r.lastTest).toISOString());
  console.log('Sem sinal quando faltam dados ou confiança. Pontuação não calibrada. Dados históricos não garantem resultados futuros.');
}
async function main(args) {
  if (args[0]==='--teste') {
    const assert=require('node:assert/strict');
    const rows=Array.from({length:3000},(_,i)=>({t:i*60000,closeTime:(i+1)*60000-1,c:100*Math.pow(1.001,i)}));
    const r=evaluateSelective(rows,{horizon:3,intervalMs:60000,now:99999999999});
    assert.ok(r.result.emitted>0); assert.equal(r.result.accuracy,1);
    assert.ok(r.result.coverage<=1); assert.throws(()=>evaluateSelective(rows,{horizon:0}));
    console.log('Testes sintéticos concluídos.'); return;
  }
  const symbol=String(args[0]||'BTCUSDT').toUpperCase(), interval=args[1]||'15m';
  const total=Number(args[2]||3000), horizon=Number(args[3]||3);
  if (!MS[interval]) throw Error('Período inválido.');
  const rows=await fetchHistory(symbol,interval,total);
  print(evaluateSelective(rows,{horizon,intervalMs:MS[interval]}));
}
module.exports={evaluateSelective};
if (require.main===module) main(process.argv.slice(2)).catch(e=>{console.error('Erro:',e.message);process.exitCode=1;});
