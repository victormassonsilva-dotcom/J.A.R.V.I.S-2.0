'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
process.env.JARVIS_FILES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-files-'));
const files = require('../src/files');
const email = require('../src/email');
const draw = require('../src/draw');
const voz = require('../src/voz');

// ───────── arquivos ─────────
test('arquivos: cria texto e nunca sobrescreve (o segundo ganha sufixo)', () => {
  const a = files.criar('lista compras.txt', 'leite\npão');
  const b = files.criar('lista compras.txt', 'outra');
  assert.strictEqual(a.ok, true);
  assert.strictEqual(a.arquivo, 'lista-compras.txt');
  assert.strictEqual(b.arquivo, 'lista-compras-1.txt');
  assert.strictEqual(fs.readFileSync(a.caminho, 'utf-8'), 'leite\npão');
});

test('arquivos: caminho malicioso não sai da pasta do Jarvis', () => {
  for (const nome of ['../../etc/passwd', '/tmp/x.txt', '.bashrc']) {
    const r = files.criar(nome, 'x');
    assert.strictEqual(r.ok, true, nome);
    assert.ok(path.resolve(r.caminho).startsWith(path.resolve(files.dir()) + path.sep), `${nome} -> ${r.caminho}`);
    assert.ok(!r.arquivo.startsWith('.'));
  }
  // extensão não permitida (.ini) é recusada; se algum dia for aceita, ainda tem de ficar dentro da pasta
  const w = files.criar('..\\..\\Windows\\win.ini', 'x');
  assert.strictEqual(w.ok, false);
});

test('arquivos: scripts e executáveis são recusados', () => {
  for (const nome of ['virus.bat', 'run.ps1', 'pagina.html', 'programa.exe', 'app.js', 'atalho.lnk', 'x.vbs', 'arquivo.txt.bat']) {
    assert.strictEqual(files.criar(nome, 'x').ok, false, nome);
  }
});

test('arquivos: JSON inválido e conteúdo gigante são recusados', () => {
  assert.strictEqual(files.criar('a.json', '{quebrado').ok, false);
  assert.strictEqual(files.criar('a.json', '{"ok":true}').ok, true);
  assert.strictEqual(files.criar('grande.txt', 'x'.repeat(files.MAX_BYTES + 1)).ok, false);
});

test('arquivos: fórmulas de planilha em CSV são neutralizadas, números negativos não', () => {
  const r = files.criar('dados.csv', 'nome,valor\n=HYPERLINK("http://x"),-5\n@cmd,+x\nok,3.5');
  const t = fs.readFileSync(r.caminho, 'utf-8');
  assert.match(t, /'=HYPERLINK/);
  assert.match(t, /,-5/);
  assert.match(t, /'@cmd/);
  assert.match(t, /,'\+x/);
  assert.match(t, /ok,3\.5/);
});

test('arquivos: leitura só por nome simples e extensão permitida', () => {
  const a = files.criar('visivel.txt', 'oi');
  assert.ok(files.leitura(a.arquivo));
  assert.strictEqual(files.leitura('../package.json'), null);
  assert.strictEqual(files.leitura('sub/visivel.txt'), null);
  assert.strictEqual(files.leitura('.env'), null);
  assert.strictEqual(files.leitura('nao-existe.txt'), null);
  fs.writeFileSync(path.join(files.dir(), 'malvado.html'), '<script>1</script>');
  assert.strictEqual(files.leitura('malvado.html'), null);
});

// ───────── e-mail ─────────
test('e-mail: monta os links do rascunho e deixa claro que não envia', () => {
  const r = email.rascunhar({ para: 'maria@exemplo.com', assunto: 'Reunião de sexta', corpo: 'Olá, Maria!\nPodemos marcar às 10h?' });
  assert.strictEqual(r.ok, true);
  assert.ok(r.gmail.startsWith('https://mail.google.com/mail/?view=cm'));
  assert.ok(r.mailto.startsWith('mailto:maria@exemplo.com?subject='));
  assert.match(r.gmail, /su=Reuni%C3%A3o%20de%20sexta/);
  assert.match(r.message, /não envio/);
  assert.strictEqual(r.truncado, false);
});

test('e-mail: endereço inválido, injeção de cabeçalho e lista grande são recusados', () => {
  assert.strictEqual(email.rascunhar({ para: 'sem-arroba', assunto: 'x', corpo: 'y' }).ok, false);
  assert.strictEqual(email.rascunhar({ para: 'a@b.com\nBcc: vitima@x.com', assunto: 'x', corpo: 'y' }).ok, false);
  assert.strictEqual(email.rascunhar({ para: 'a@b.com,c@d.com,e@f.com,g@h.com,i@j.com,k@l.com', assunto: 'x', corpo: 'y' }).ok, false);
  const r = email.rascunhar({ assunto: 'Oi\r\nBcc: vitima@x.com', corpo: 'texto' });
  assert.ok(!/%0D|%0A/i.test(r.gmail.split('&su=')[1].split('&body=')[0]), 'o assunto não pode ter quebra de linha');
});

test('e-mail: texto longo é cortado no link mas o completo continua na resposta; absurdo é recusado', () => {
  const longo = 'palavra '.repeat(500).trim();
  const r = email.rascunhar({ assunto: 'Longo', corpo: longo });
  assert.strictEqual(r.truncado, true);
  assert.strictEqual(r.corpo, longo);
  assert.ok(r.gmail.length < 2600);
  assert.strictEqual(email.rascunhar({ assunto: 'x', corpo: 'y'.repeat(4001) }).ok, false);
  assert.strictEqual(email.rascunhar({}).ok, false);
});

// ───────── voz ─────────
test('voz: sem configuração devolve 501 e não chama a internet', async () => {
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_VOICE_ID;
  let chamou = false;
  const r = await voz.sintetizar('olá', async () => { chamou = true; });
  assert.strictEqual(r.status, 501);
  assert.strictEqual(chamou, false);
  assert.strictEqual(voz.configurada(), false);
});

test('voz: com configuração envia o texto limitado e devolve o áudio; erros não vazam a chave', async () => {
  process.env.ELEVENLABS_API_KEY = 'chave-super-secreta';
  process.env.ELEVENLABS_VOICE_ID = 'AbCdEf1234567890';
  let corpo;
  let url;
  const ok = async (u, o) => { url = u; corpo = JSON.parse(o.body); return { ok: true, arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer }; };
  const r = await voz.sintetizar('a'.repeat(900), ok);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual([...r.audio], [1, 2, 3]);
  assert.strictEqual(corpo.text.length, 600);
  assert.match(url, /\/v1\/text-to-speech\/AbCdEf1234567890$/);
  const falha = await voz.sintetizar('oi', async () => ({ ok: false, status: 401 }));
  assert.strictEqual(falha.status, 502);
  assert.ok(!JSON.stringify(falha).includes('chave-super-secreta'));
  process.env.ELEVENLABS_VOICE_ID = '../../admin';
  assert.strictEqual((await voz.sintetizar('oi', ok)).ok, false);
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_VOICE_ID;
});

// ───────── desenho ─────────
const px = (rgb, w, x, y) => [...rgb.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
const spec = (formas, extra = {}) => ({ largura: 200, altura: 200, fundo: '#ffffff', formas, ...extra });
const draw1 = (formas, extra) => { const v = draw.validate(spec(formas, extra)); assert.ok(!v.error, v.error); return { v, rgb: draw.render(v) }; };

test('desenho: cores por nome e #RRGGBB; inválidas são recusadas', () => {
  assert.deepStrictEqual(draw.parseColor('Vermelho'), [211, 47, 47]);
  assert.deepStrictEqual(draw.parseColor('#00ff7f'), [0, 255, 127]);
  assert.strictEqual(draw.parseColor('vermelho-claro-demais'), null);
  assert.strictEqual(draw.parseColor('#12345'), null);
  assert.strictEqual(draw.parseColor(42), null);
});

test('desenho: retângulo, círculo, elipse girada, polígono e linha pintam onde devem', () => {
  const { v, rgb } = draw1([
    { tipo: 'retangulo', x: 10, y: 10, w: 40, h: 40, cor: '#ff0000' },
    { tipo: 'circulo', cx: 120, cy: 40, r: 20, cor: '#00ff00' },
    { tipo: 'poligono', pontos: [[20, 100], [80, 100], [50, 160]], cor: '#0000ff' },
    { tipo: 'linha', x1: 110, y1: 120, x2: 190, y2: 120, espessura: 10, cor: '#000000' },
    { tipo: 'elipse', cx: 150, cy: 170, rx: 40, ry: 8, angulo: 90, cor: '#ff00ff' },
  ]);
  assert.deepStrictEqual(px(rgb, v.w, 30, 30), [255, 0, 0]);
  assert.deepStrictEqual(px(rgb, v.w, 120, 40), [0, 255, 0]);
  assert.deepStrictEqual(px(rgb, v.w, 50, 115), [0, 0, 255]);
  assert.deepStrictEqual(px(rgb, v.w, 150, 120), [0, 0, 0]);
  assert.deepStrictEqual(px(rgb, v.w, 150, 150), [255, 0, 255], 'a elipse girada 90° deve ficar em pé');
  assert.deepStrictEqual(px(rgb, v.w, 190, 190), [255, 255, 255], 'fora das formas fica o fundo');
  assert.deepStrictEqual(px(rgb, v.w, 120, 75), [255, 255, 255]);
});

test('desenho: a ordem importa (a última forma fica por cima) e as bordas são suavizadas', () => {
  const { v, rgb } = draw1([
    { tipo: 'retangulo', x: 0, y: 0, w: 200, h: 200, cor: '#0000ff' },
    { tipo: 'circulo', cx: 100, cy: 100, r: 50, cor: '#ffff00' },
  ]);
  assert.deepStrictEqual(px(rgb, v.w, 100, 100), [255, 255, 0]);
  assert.deepStrictEqual(px(rgb, v.w, 5, 5), [0, 0, 255]);
  // na diagonal, a fronteira do círculo cai no meio de um pixel: tem de haver tons intermediários
  let misto = false;
  for (let x = 130; x <= 142; x++) {
    const p = px(rgb, v.w, x, x);
    if (p[0] > 0 && p[0] < 255) misto = true;
  }
  assert.ok(misto, 'sem suavização na borda');
});

test('desenho: formas e tamanhos inválidos são recusados com mensagem clara', () => {
  const ruim = (formas, extra) => draw.validate(spec(formas, extra)).error;
  assert.match(ruim([{ tipo: 'retangulo', x: 0, y: 0, w: 10, h: 10, cor: 'xx' }]), /cor inválida/);
  assert.match(ruim([{ tipo: 'estrela', cor: 'azul' }]), /tipo desconhecido/);
  assert.match(ruim([{ tipo: 'circulo', cx: NaN, cy: 0, r: 5, cor: 'azul' }]), /círculo/);
  assert.match(ruim([{ tipo: 'circulo', cx: 1e9, cy: 0, r: 5, cor: 'azul' }]), /círculo/);
  assert.match(ruim([{ tipo: 'poligono', pontos: [[0, 0], [1, 1]], cor: 'azul' }]), /polígono/);
  assert.match(ruim([{ tipo: 'retangulo', x: 0, y: 0, w: 5, h: 5, cor: 'azul' }], { largura: 99999 }), /Tamanho inválido/);
  assert.match(ruim([{ tipo: 'retangulo', x: 0, y: 0, w: 5, h: 5, cor: 'azul' }], { fundo: 'transparente' }), /fundo inválida/);
  assert.match(ruim([]), /Faltam as formas/);
  assert.match(ruim(Array.from({ length: 301 }, () => ({ tipo: 'circulo', cx: 5, cy: 5, r: 2, cor: 'azul' }))), /Formas demais/);
});

test('PNG gerado é válido: assinatura, tamanho e dados que descomprimem certinho', () => {
  const r = draw.desenhar({ modelo: 'rosa', abrir: false });
  assert.strictEqual(r.ok, true);
  const png = fs.readFileSync(r.caminho);
  assert.deepStrictEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.strictEqual(png.readUInt32BE(16), 600);
  assert.strictEqual(png.readUInt32BE(20), 720);
  const idatLen = png.readUInt32BE(33);
  const raw = zlib.inflateSync(png.subarray(41, 41 + idatLen));
  assert.strictEqual(raw.length, (600 * 3 + 1) * 720);
  assert.strictEqual(png.subarray(png.length - 8, png.length - 4).toString('hex'), '49454e44');
});

test('modelos prontos: a rosa tem o miolo escuro no centro e a casa tem céu e telhado', () => {
  const rosa = draw.validate(draw.MODELOS.rosa());
  assert.ok(!rosa.error);
  assert.deepStrictEqual(px(draw.render(rosa), rosa.w, 300, 300), [142, 0, 0]);
  const casa = draw.validate(draw.MODELOS.casa());
  const c = draw.render(casa);
  assert.deepStrictEqual(px(c, casa.w, 20, 20), [135, 206, 235]);
  assert.deepStrictEqual(px(c, casa.w, 400, 220), [183, 28, 28]);
  assert.strictEqual(draw.desenhar({ modelo: 'dragao' }).ok, false);
});

test('Paint: abre só PNG da pasta do Jarvis, no Windows, sem shell; desligável', () => {
  const chamadas = [];
  const fake = (cmd, args, opts) => { chamadas.push({ cmd, args, opts }); return { on() {}, unref() {} }; };
  const png = draw.desenhar({ modelo: 'casa', abrir: false }).caminho;
  assert.strictEqual(draw.abrirNoPaint(png, { platform: 'win32', spawnFn: fake }).aberto, true);
  assert.strictEqual(chamadas[0].cmd, 'mspaint.exe');
  assert.deepStrictEqual(chamadas[0].args, [path.resolve(png)]);
  assert.ok(!chamadas[0].opts.shell, 'não pode usar shell');
  assert.strictEqual(draw.abrirNoPaint(png, { platform: 'linux', spawnFn: fake }).aberto, false);
  assert.strictEqual(draw.abrirNoPaint('/tmp/fora.png', { platform: 'win32', spawnFn: fake }).aberto, false);
  const txt = files.criar('nota.txt', 'x').caminho;
  assert.strictEqual(draw.abrirNoPaint(txt, { platform: 'win32', spawnFn: fake }).aberto, false);
  assert.strictEqual(chamadas.length, 1, 'nenhuma abertura indevida');
  process.env.JARVIS_OPEN_APPS = 'off';
  assert.strictEqual(draw.abrirNoPaint(png, { platform: 'win32', spawnFn: fake }).aberto, false);
  delete process.env.JARVIS_OPEN_APPS;
  const r = draw.desenhar({ modelo: 'rosa' }, { platform: 'win32', spawnFn: fake });
  assert.strictEqual(r.abertoNoPaint, true);
  assert.match(r.message, /aberto no Paint/);
});
