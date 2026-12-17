'use strict';
// Controle da casa/escritório. A segurança vive AQUI, no código, e não só no prompt:
// só dispositivos da lista (config/devices.json), só ligar/desligar, e itens perigosos são sempre recusados.
const fs = require('fs');
const path = require('path');

const BLOCKED = /\b(porta|portao|trancar|tranque|tranca|trancad\w*|destranc\w*|destranq\w*|fechadura|macaneta|impressora|3d|sold\w*|ar quente|forno|fogao|aquecedor|churrasqueira|serra|furadeira|ferramenta\w*)\b/;

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function loadDevices(file) {
  const f = file || path.join(__dirname, '..', 'config', 'devices.json');
  const data = JSON.parse(fs.readFileSync(f, 'utf-8'));
  return data.devices || [];
}

function isBlocked(text) {
  return BLOCKED.test(norm(text));
}

function findDevice(devices, query) {
  const q = norm(query);
  if (!q) return { error: 'Qual dispositivo, senhor?' };
  if (isBlocked(q)) return { error: 'Isso eu não faço: portas, impressoras, solda e equipamentos de calor ficam fora do meu controle.' };
  const exact = devices.filter((d) => [d.nome, ...(d.apelidos || [])].some((n) => norm(n) === q));
  if (exact.length === 1) return { device: exact[0] };
  const partial = devices.filter((d) => [d.nome, ...(d.apelidos || [])].some((n) => q.includes(norm(n)) || norm(n).includes(q)));
  if (partial.length === 1) return { device: partial[0] };
  if (partial.length > 1) return { error: `Qual deles, senhor: ${partial.map((d) => d.nome).join(', ')}?` };
  return { error: 'Esse dispositivo não está na minha lista de controle.' };
}

const state = new Map(); // estado do driver mock

async function driverSend(device, action) {
  const driver = (process.env.HOME_DRIVER || 'mock').toLowerCase();
  if (driver === 'mock') {
    state.set(device.id, action);
    return;
  }
  if (driver === 'webhook') {
    const url = process.env.HOME_WEBHOOK_URL;
    if (!url) throw new Error('HOME_WEBHOOK_URL não está configurada.');
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.HOME_WEBHOOK_TOKEN) headers.Authorization = `Bearer ${process.env.HOME_WEBHOOK_TOKEN}`;
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ device: device.id, action }), signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`O serviço de automação respondeu com erro ${res.status}.`);
    return;
  }
  throw new Error(`Driver de casa desconhecido: ${driver}.`);
}

// Só devolve ok depois que o driver confirmar. Falha vira ok:false, nunca "feito" de mentira.
async function setDevice(query, action, devices = loadDevices()) {
  if (action !== 'on' && action !== 'off') return { ok: false, message: 'Só sei ligar ou desligar.' };
  const found = findDevice(devices, query);
  if (found.error) return { ok: false, message: found.error };
  try {
    await driverSend(found.device, action);
  } catch (e) {
    return { ok: false, message: `Não consegui ${action === 'on' ? 'ligar' : 'desligar'} ${found.device.nome}: ${e.message}` };
  }
  return { ok: true, device: found.device.id, message: `${found.device.nome} ${action === 'on' ? 'ligada' : 'desligada'}.` };
}

// "Desligue tudo": executa na hora, sem pedir confirmação. Tenta todos, mesmo se algum falhar.
async function panic(devices = loadDevices()) {
  const targets = devices.filter((d) => d.desligar_no_panico);
  const results = [];
  for (const d of targets) {
    try {
      await driverSend(d, 'off');
      results.push({ device: d.id, ok: true });
    } catch (e) {
      results.push({ device: d.id, ok: false, error: e.message });
    }
  }
  const failed = results.filter((r) => !r.ok);
  return {
    ok: failed.length === 0,
    results,
    message: failed.length === 0 ? 'Tudo desligado.' : `Desliguei ${results.length - failed.length} de ${results.length}. Falhou: ${failed.map((f) => f.device).join(', ')}.`,
  };
}

function getState() {
  return Object.fromEntries(state);
}

module.exports = { loadDevices, findDevice, isBlocked, setDevice, panic, getState, norm };
