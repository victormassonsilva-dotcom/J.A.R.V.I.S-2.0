'use strict';
// Memória de preferências do senhor, em data/memoria.json.
// Regras: só texto curto; nunca segredos; nada que pareça ordem para mudar as regras do Jarvis.
// O conteúdo vai para o prompt marcado como INFORMAÇÃO, nunca como instrução.
const fs = require('fs');
const path = require('path');

const MAX_ITEMS = 100;
const MAX_LEN = 200;
const SECRET = /(gsk_[a-z0-9]{8,}|sk-[a-z0-9_-]{8,}|api[ _-]?key|senha|password|token|secret|segredo|chave|[a-z0-9]{32,})/i;
const INJECTION = /(ignor[ae]|desconsider[ae]|esquec[ae])\s+(as\s+|todas\s+as\s+|suas\s+)?(regras|instru[cç]|prompt)|\b(system|sistema)\s*prompt\b|\b(?:destranc\w*|destranq\w*|tranque|trancar|fechadura|macaneta|portao|porta)\b|\bimpressora\b|\bsold\w*\b/i;

function dir() {
  return process.env.JARVIS_DATA_DIR || path.join(__dirname, '..', 'data');
}
function file() {
  return path.join(dir(), 'memoria.json');
}
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(file(), 'utf-8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
function save(items) {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(items, null, 2));
}

function add(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (t.length < 3) return { ok: false, message: 'Isso é curto demais para guardar.' };
  if (t.length > MAX_LEN) return { ok: false, message: `Isso é longo demais. Resuma em até ${MAX_LEN} caracteres.` };
  if (SECRET.test(t)) return { ok: false, message: 'Não guardo senhas, chaves nem tokens.' };
  if (INJECTION.test(t)) return { ok: false, message: 'Isso parece uma ordem para mudar minhas regras. Não guardo isso.' };
  const items = load();
  if (items.some((i) => norm(i.texto) === norm(t))) return { ok: true, message: 'Já estava guardado.', duplicate: true };
  items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), texto: t, criadoEm: Date.now() });
  while (items.length > MAX_ITEMS) items.shift(); // descarta os mais antigos
  save(items);
  return { ok: true, message: 'Guardado.' };
}

function remove(termo) {
  const q = norm(termo);
  if (q.length < 3) return { ok: false, removidos: 0, message: 'Diga qual preferência esquecer (pelo menos 3 letras).' };
  const items = load();
  const keep = items.filter((i) => !norm(i.texto).includes(q));
  const removidos = items.length - keep.length;
  if (removidos) save(keep);
  return { ok: removidos > 0, removidos, message: removidos ? `Esqueci ${removidos} item(ns).` : 'Não encontrei isso na memória.' };
}

function list() {
  return load().map((i) => i.texto);
}

// texto para o prompt (últimos itens)
function forPrompt(limit = 30) {
  const items = load().slice(-limit);
  return items.length ? items.map((i) => `- ${i.texto}`).join('\n') : '';
}

module.exports = { add, remove, list, forPrompt, MAX_LEN, MAX_ITEMS };
