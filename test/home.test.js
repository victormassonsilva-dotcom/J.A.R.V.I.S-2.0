'use strict';
const test = require('node:test');
const assert = require('node:assert');
const home = require('../src/home');

test('itens perigosos são sempre recusados', async () => {
  delete process.env.HOME_DRIVER;
  for (const frase of ['destranque a porta', 'destranque tudo', 'tranque a casa', 'destrancar', 'ligue a impressora 3d', 'ligar o ferro de solda', 'abrir a fechadura', 'ligue o forno']) {
    const r = await home.setDevice(frase, 'on');
    assert.strictEqual(r.ok, false, frase);
    assert.match(r.message, /não faço/);
  }
});

test('palavra parecida não causa recusa indevida', () => {
  assert.strictEqual(home.isBlocked('é importante apagar a luz do escritório'), false);
  assert.strictEqual(home.isBlocked('fique tranquilo e apague a luz'), false);
});

test('liga e desliga um dispositivo da lista (driver mock)', async () => {
  process.env.HOME_DRIVER = 'mock';
  const on = await home.setDevice('acenda a luz do escritório', 'on');
  assert.strictEqual(on.ok, true);
  assert.match(on.message, /ligada/);
  assert.strictEqual(home.getState().luz_escritorio, 'on');
  const off = await home.setDevice('luz do escritorio', 'off');
  assert.strictEqual(off.ok, true);
  assert.strictEqual(home.getState().luz_escritorio, 'off');
});

test('dispositivo fora da lista e ação inválida são recusados', async () => {
  assert.strictEqual((await home.setDevice('geladeira', 'on')).ok, false);
  assert.strictEqual((await home.setDevice('luz do escritório', 'abrir')).ok, false);
  assert.strictEqual((await home.setDevice('luz', 'on')).ok, false); // genérico demais: não está na lista
});

test('desligar tudo executa em todos os dispositivos de emergência', async () => {
  process.env.HOME_DRIVER = 'mock';
  await home.setDevice('luz da oficina', 'on');
  const r = await home.panic();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.results.length, 3);
  assert.strictEqual(home.getState().luz_oficina, 'off');
});

test('se o driver falha, o Jarvis NÃO diz que fez', async () => {
  process.env.HOME_DRIVER = 'webhook';
  delete process.env.HOME_WEBHOOK_URL;
  const r = await home.setDevice('luz do escritório', 'on');
  assert.strictEqual(r.ok, false);
  assert.match(r.message, /Não consegui/);
  const p = await home.panic();
  assert.strictEqual(p.ok, false);
  assert.match(p.message, /Falhou/);
  process.env.HOME_DRIVER = 'mock';
});
