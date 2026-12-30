'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

// Carrega o .env sem dependências (funciona em Node 18+)
(function loadEnv() {
  const f = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf-8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const llm = require('./llm');
const home = require('./home');
const watcher = require('./watcher');
const memory = require('./memory');
const files = require('./files');
const voz = require('./voz');
const monitor = require('./monitor');
const vision = require('./vision');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1'; // só esta máquina; não exponha na internet sem proteção
const PUBLIC = path.resolve(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
// arquivos do Jarvis: sempre servidos como texto simples ou imagem, nunca como página executável
const FILE_MIME = { '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.json': 'text/plain; charset=utf-8', '.png': 'image/png' };

const MAX_JSON_BODY = 10_000;
const MAX_IMAGE_BODY = 6_000_000; // acomoda data URL base64 de até 4 MB + overhead JSON

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBody(req, limit = MAX_JSON_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        if (!tooBig) {
          tooBig = true;
          chunks.length = 0;
          const err = new Error('Corpo grande demais');
          err.status = 413;
          reject(err);
        }
        return; // continua consumindo para poder responder 413 sem derrubar a conexão
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!tooBig) resolve(Buffer.concat(chunks).toString('utf-8'));
    });
    req.on('error', reject);
  });
}

// limite simples de pedidos por minuto por balde (chat, voz, visão) para proteger as chaves da IA
const hitBuckets = new Map();
function rateLimited(bucket = 'geral', maxPerMin = 40) {
  const now = Date.now();
  let hits = hitBuckets.get(bucket);
  if (!hits) {
    hits = [];
    hitBuckets.set(bucket, hits);
  }
  while (hits.length && now - hits[0] > 60_000) hits.shift();
  if (hits.length >= maxPerMin) return true;
  hits.push(now);
  return false;
}

function isInsideDir(baseDir, candidate) {
  const rel = path.relative(baseDir, candidate);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(res, 200, {
        ok: true,
        ia: process.env.GROQ_API_KEY ? 'groq' : 'modo simples (sem chave)',
        visao: vision.configurada() ? 'groq' : 'desligada (sem chave)',
        casa: process.env.HOME_DRIVER || 'mock',
        mercado: process.env.MARKET_SOURCE || 'spot',
        voz: voz.configurada() ? 'elevenlabs' : 'navegador',
        casaEstado: home.getState(),
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      if (rateLimited('chat', 40)) return send(res, 429, { error: 'Muitos pedidos. Aguarde um instante.' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const out = await llm.chat(String(body.sessionId || 'padrao').slice(0, 40), body.message);
      return send(res, 200, out);
    }

    // Análise visual de print do TradingView (PNG/JPEG/WEBP em base64, até 4 MB)
    if (req.method === 'POST' && url.pathname === '/api/analisar-imagem') {
      if (rateLimited('visao', 15)) return send(res, 429, { ok: false, erro: 'Muitas análises de imagem seguidas. Aguarde um instante.' });
      const body = JSON.parse((await readBody(req, MAX_IMAGE_BODY)) || '{}');
      const out = await vision.analisarImagem({ image: body.image, contexto: body.contexto });
      return send(res, out.ok ? 200 : (out.status || 400), out);
    }

    // Botão de pânico: não passa pela IA. Desliga tudo da lista de emergência.
    if (req.method === 'POST' && url.pathname === '/api/panic') {
      const result = await home.panic();
      return send(res, 200, result);
    }

    // Análise direta (sem IA), útil para comparar com o indicador do TradingView
    if (req.method === 'GET' && url.pathname === '/api/analisar') {
      const r = await llm.analisarAtivo({ ativo: url.searchParams.get('ativo'), tempo_grafico: url.searchParams.get('tf') || undefined });
      return send(res, r.ok ? 200 : 400, r);
    }

    // Panorama do mundo para o globo: notícias, lugares (nós) e conexões (arcos)
    if (req.method === 'GET' && url.pathname === '/api/mundo') {
      if (!monitor.panorama({ horas: 24 * 30, limite: 1 }).itens.length) await monitor.atualizar().catch(() => {});
      return send(res, 200, monitor.panorama({ horas: url.searchParams.get('horas') || 24, limite: url.searchParams.get('limite') || 60, categoria: url.searchParams.get('categoria'), lugar: url.searchParams.get('lugar') }));
    }

    // Voz opcional (ElevenLabs). Sem configuração, o navegador fala sozinho.
    if (req.method === 'POST' && url.pathname === '/api/voz') {
      if (rateLimited('voz', 40)) return send(res, 429, { error: 'Muitos pedidos. Aguarde um instante.' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const out = await voz.sintetizar(body.text);
      if (!out.ok) return send(res, out.status, { error: out.message });
      res.writeHead(200, { 'Content-Type': out.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(out.audio);
    }

    // Arquivos criados pelo Jarvis (só pelo nome, sem pastas)
    if (req.method === 'GET' && url.pathname.startsWith('/arquivos/')) {
      let nome;
      try {
        nome = decodeURIComponent(url.pathname.slice('/arquivos/'.length));
      } catch {
        return send(res, 400, { error: 'Nome de arquivo inválido' });
      }
      const f = files.leitura(nome);
      if (!f) return send(res, 404, { error: 'Arquivo não encontrado' });
      res.writeHead(200, { 'Content-Type': FILE_MIME[f.ext], 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': f.ext === '.png' ? 'inline' : 'attachment' });
      return fs.createReadStream(f.caminho).pipe(res);
    }

    // Relatório do diário de sinais (confere os abertos antes) e memória do senhor
    if (req.method === 'GET' && url.pathname === '/api/relatorio') {
      return send(res, 200, await llm.relatorio(url.searchParams.get('dias')));
    }
    if (req.method === 'GET' && url.pathname === '/api/memoria') {
      return send(res, 200, { itens: memory.list() });
    }

    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.resolve(PUBLIC, rel);
      if (!isInsideDir(PUBLIC, file)) return send(res, 403, { error: 'Acesso negado' });
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const headers = {
          'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
        };
        if (url.pathname.startsWith('/vendor/')) headers['Cache-Control'] = 'public, max-age=86400';
        res.writeHead(200, headers);
        return fs.createReadStream(file).pipe(res);
      }
    }
    send(res, 404, { error: 'Não encontrado' });
  } catch (e) {
    const status = e.status || (e instanceof SyntaxError || e instanceof URIError ? 400 : 500);
    if (status === 500) console.error('Erro:', e.message);
    send(res, status, { error: status === 413 ? 'Pedido grande demais' : status === 400 ? 'Pedido inválido' : 'Erro interno' });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`JARVIS no ar em http://${HOST}:${PORT}`);
    console.log(`IA: ${process.env.GROQ_API_KEY ? 'Groq' : 'modo simples (sem chave)'} | Visão: ${vision.configurada() ? 'Groq' : 'sem chave'} | Casa: ${process.env.HOME_DRIVER || 'mock'} | Mercado: ${process.env.MARKET_SOURCE || 'spot'}`);
    watcher.start(llm.analisarAtivo);
    monitor.start();
  });
}

module.exports = { server };
