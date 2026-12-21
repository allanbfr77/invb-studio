const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

// Groq falsa: a chave principal está sempre no limite (429); a reserva responde.
function fakeGroq(t) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const key = (req.headers.authorization || '').replace('Bearer ', '');
      seen.push({ url: req.url, key });
      if (key === 'gsk-principal') {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3600' });
        return res.end('{"error":{"message":"rate limit"}}');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.endsWith('/chat/completions'))
        return res.end(JSON.stringify({ choices: [{ message: { content: 'traduzido pela reserva' } }] }));
      res.end(
        JSON.stringify({
          language: 'portuguese',
          segments: [{ start: 0, end: 1, text: ' Pare de fugir.' }],
          words: [
            { word: 'Pare', start: 0, end: 0.3 },
            { word: 'de', start: 0.3, end: 0.5 },
            { word: 'fugir.', start: 0.5, end: 1 },
          ],
        }),
      );
    });
  });
  return new Promise((ok) =>
    srv.listen(0, '127.0.0.1', () => {
      t.after(() => srv.close());
      ok({ base: `http://127.0.0.1:${srv.address().port}`, seen });
    }),
  );
}

function runChild(code, env) {
  return new Promise((ok, ko) => {
    const c = spawn(process.execPath, ['-e', code], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ...env },
    });
    let out = '',
      err = '';
    c.stdout.on('data', (b) => (out += b));
    c.stderr.on('data', (b) => (err += b));
    const tm = setTimeout(() => c.kill(), 60000);
    c.on('close', (code) => {
      clearTimeout(tm);
      code === 0 ? ok(out.trim().split('\n').pop()) : ko(new Error(err || out));
    });
  });
}

test('a chave reserva entra na hora quando a principal bate no limite (tradução)', async (t) => {
  const g = await fakeGroq(t);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'groq-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const out = await runChild(
    `require('./lib/config').groqChat([{role:'user',content:'oi'}]).then((x)=>console.log(JSON.stringify(x)))`,
    { GROQ_API_KEY: 'gsk-principal', GROQ_API_KEY_RESERVA: 'gsk-reserva', GROQ_BASE_URL: g.base, DATA_DIR: d },
  );
  assert.equal(JSON.parse(out), 'traduzido pela reserva');
  assert.deepEqual(
    g.seen.map((s) => s.key),
    ['gsk-principal', 'gsk-reserva'],
  );
});

test('a transcrição troca para a chave reserva sem esperar o limite', async (t) => {
  let ffmpeg;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    ffmpeg = true;
  } catch {
    ffmpeg = false;
  }
  if (!ffmpeg) return t.skip('ffmpeg não instalado');
  const g = await fakeGroq(t);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'groq-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const id = 'aaaaaaaaaaaa';
  fs.mkdirSync(path.join(d, 'uploads', id), { recursive: true });
  const audio = path.join(d, 'a.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '2', audio]);
  const code = `require('./lib/store').detectTools().then(() => require('./lib/transcribe').transcribeOpenAI(${JSON.stringify(id)}, ${JSON.stringify(audio)}, 2, () => {}, 'groq'))
    .then((r) => console.log(JSON.stringify(r)))`;
  const t0 = Date.now();
  const out = await runChild(code, {
    GROQ_API_KEY: 'gsk-principal',
    GROQ_API_KEY_RESERVA: 'gsk-reserva',
    GROQ_BASE_URL: g.base,
    DATA_DIR: d,
    TRANSCRIBE_PROVIDER: 'groq',
  });
  assert.ok(Date.now() - t0 < 30000, 'não ficou esperando o retry-after de 1 hora');
  assert.match(out, /Pare/);
  const tr = g.seen.filter((s) => s.url.endsWith('/audio/transcriptions')).map((s) => s.key);
  assert.deepEqual(tr, ['gsk-principal', 'gsk-reserva']);
});
