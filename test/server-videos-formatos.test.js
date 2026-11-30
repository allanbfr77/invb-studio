// Vídeos da equipe em formatos que o Safari (Mac da igreja) não toca direto ou que o envio recusava: MKV do OBS,
// HEVC "hev1", WebM gravado no navegador (sem duração), MOV antigo sem "ftyp", som que o ffmpeg não lê (APAC) e
// HDR do iPhone. Também: envio grande demais responde 413 com mensagem, em vez de derrubar a conexão.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp } = require('./helpers');

const ff = (...a) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
const SRC = [
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=320x180:rate=25:duration=2',
  '-f',
  'lavfi',
  '-i',
  'sine=duration=2',
  '-shortest',
];
const banner = (f) => String(spawnSync('ffmpeg', ['-hide_banner', '-i', f]).stderr);
// troca a primeira ocorrência de um nome de caixa (4 letras) por outro do mesmo tamanho
const patch = (buf, from, to) => {
  const i = buf.indexOf(from);
  if (i >= 0) buf.write(to, i, 'latin1');
  return buf;
};

test('vídeos da equipe: formatos que o Safari não toca viram cópia tocável', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const s = await boot(t, d);
  const up = async (file, name) => {
    const r = await fetch(s.url + '/api/videos?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'x-invb': '1', cookie: s.cookie },
      body: fs.readFileSync(file),
    });
    return { status: r.status, body: await r.json() };
  };
  const stored = (v) => path.join(d, 'videos', v.id + v.ext);

  // MKV do OBS (H.264 + AAC): vira MP4 sem recodificar, servido como video/mp4 com Range
  const mkv = path.join(d, 'obs.mkv');
  ff(...SRC, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', mkv);
  const a = await up(mkv, 'obs.mkv');
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.ext, '.mp4');
  assert.match(banner(stored(a.body)), /Input #0, mov,mp4/);
  const rg = await fetch(s.url + '/api/videos/' + a.body.id + '/file', {
    headers: { cookie: s.cookie, range: 'bytes=0-99' },
  });
  assert.equal(rg.status, 206);
  assert.equal(rg.headers.get('content-type'), 'video/mp4');
  assert.match(rg.headers.get('content-range'), /^bytes 0-99\/\d+$/);
  assert.equal((await rg.arrayBuffer()).byteLength, 100);

  // HEVC marcado hev1 (padrão do ffmpeg/libx265): passa a hvc1, que o Safari aceita
  const hev = path.join(d, 'hev1.mp4');
  ff(...SRC, '-c:v', 'libx265', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p', '-c:a', 'aac', hev);
  assert.match(banner(hev), /hev1 \//);
  const b = await up(hev, 'hev1.mp4');
  assert.equal(b.status, 201, JSON.stringify(b.body));
  assert.match(banner(stored(b.body)), /hevc[^\n]*\(hvc1 \//);

  // MPEG-4 antigo dentro de MOV: recodifica para H.264
  const mp4v = path.join(d, 'velho.mov');
  ff(...SRC, '-c:v', 'mpeg4', '-c:a', 'aac', mp4v);
  const c = await up(mp4v, 'velho.mov');
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(c.body.ext, '.mp4');
  assert.match(banner(stored(c.body)), /Video: h264/);

  // WebM gravado ao vivo (MediaRecorder): sem duração no cabeçalho; antes dava 415
  const live = path.join(d, 'ao-vivo.webm');
  fs.writeFileSync(
    live,
    ff(...SRC, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-b:v', '300k', '-c:a', 'libopus', '-f', 'webm', '-')
      .stdout,
  );
  assert.match(banner(live), /Duration: N\/A/);
  const w = await up(live, 'ao-vivo.webm');
  assert.equal(w.status, 201, JSON.stringify(w.body));
  assert.equal(w.body.ext, '.webm');
  assert.ok(w.body.dur > 1.5 && w.body.dur < 2.5, 'duração ' + w.body.dur);

  // MOV clássico sem "ftyp" (QuickTime 7 / Final Cut 7): a caixa ftyp vira "free" e o arquivo continua válido
  const mov = path.join(d, 'src.mov');
  ff(...SRC, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mov', mov);
  const old = path.join(d, 'qt7.mov');
  fs.writeFileSync(old, patch(fs.readFileSync(mov), 'ftyp', 'free'));
  const q = await up(old, 'qt7.mov');
  assert.equal(q.status, 201, JSON.stringify(q.body));
  assert.equal(q.body.ext, '.mov');

  // som que o ffmpeg não lê (APAC, áudio espacial do iPhone) como única faixa: não conta como "com som"
  const apac = path.join(d, 'apac.mov');
  fs.writeFileSync(apac, patch(patch(fs.readFileSync(mov), 'mp4a', 'apac'), 'esds', 'xsds'));
  assert.match(banner(apac), /Audio: none/);
  const ap = await up(apac, 'apac.mov');
  assert.equal(ap.status, 201, JSON.stringify(ap.body));
  assert.equal(ap.body.hasAudio, false);
  assert.equal(ap.body.aIdx, 0);

  // HDR do iPhone (HEVC HLG): guarda trc para a exportação converter as cores
  const hlg = path.join(d, 'hlg.mov');
  ff(
    ...SRC,
    '-vf',
    'format=yuv420p10le',
    '-c:v',
    'libx265',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'arib-std-b67',
    '-colorspace',
    'bt2020nc',
    '-c:a',
    'aac',
    '-f',
    'mov',
    hlg,
  );
  const h = await up(hlg, 'hlg.mov');
  assert.equal(h.status, 201, JSON.stringify(h.body));
  assert.equal(h.body.trc, 'hlg');
  assert.equal(h.body.ext, '.mov', 'HEVC hvc1 já toca no Safari: fica como veio');
  assert.equal(h.body.mono, true);

  // MKV com VP9 + Opus: o Safari só abre a embalagem marcada "webm", então é reembalado (sem recodificar)
  const vp9 = path.join(d, 'vp9.mkv');
  ff(...SRC, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-c:a', 'libopus', '-f', 'matroska', vp9);
  const k = await up(vp9, 'vp9.mkv');
  assert.equal(k.status, 201, JSON.stringify(k.body));
  assert.equal(k.body.ext, '.webm');
  const kh = fs.readFileSync(stored(k.body)).subarray(0, 64);
  assert.ok(kh.includes('webm') && !kh.includes('matroska'), 'DocType do EBML vira "webm"');
  assert.match(banner(stored(k.body)), /Video: vp9/);

  // H.264 de 10 bits em HLG: recodifica para 8 bits já em SDR (bt709)
  const h10 = path.join(d, 'h10.mp4');
  ff(
    ...SRC,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p10le',
    '-color_trc',
    'arib-std-b67',
    '-color_primaries',
    'bt2020',
    '-colorspace',
    'bt2020nc',
    '-c:a',
    'aac',
    h10,
  );
  const t10 = await up(h10, 'h10.mp4');
  assert.equal(t10.status, 201, JSON.stringify(t10.body));
  assert.equal(t10.body.trc, '');
  assert.match(banner(stored(t10.body)), /h264 \(High\)[^\n]*yuv420p\(tv, bt709/);
});

test('vídeos da equipe: meta() completa itens antigos e salva na lista', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const prev = process.env.DATA_DIR;
  process.env.DATA_DIR = d;
  const keys = Object.keys(require.cache).filter((k) => /[\\/]lib[\\/]/.test(k));
  keys.forEach((k) => delete require.cache[k]);
  t.after(() => {
    process.env.DATA_DIR = prev;
    Object.keys(require.cache)
      .filter((k) => /[\\/]lib[\\/]/.test(k))
      .forEach((k) => delete require.cache[k]);
  });
  const VIDS = require('../lib/user-videos');
  const { cfg } = require('../lib/config');
  assert.equal(cfg.dataDir, d);
  fs.mkdirSync(path.join(d, 'videos'), { recursive: true });
  // item salvo por uma versão antiga: só dur/w/h/hasAudio (e hasAudio errado, porque a faixa é APAC)
  const mov = path.join(d, 'src.mov');
  ff(...SRC, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-f', 'mov', mov);
  fs.writeFileSync(
    path.join(d, 'videos', 'uvantigo0001.mov'),
    patch(patch(fs.readFileSync(mov), 'mp4a', 'apac'), 'esds', 'xsds'),
  );
  const old = {
    id: 'uvantigo0001',
    ext: '.mov',
    name: 'Antigo',
    size: 1,
    dur: 2,
    w: 320,
    h: 180,
    hasAudio: true,
    at: 1,
  };
  fs.writeFileSync(path.join(d, 'videos', 'index.json'), JSON.stringify([old]));
  const full = await VIDS.meta(await VIDS.find('uvantigo0001'));
  assert.deepEqual([full.trc, full.aIdx, full.hasAudio, full.mono], ['', 0, false, false]);
  const saved = JSON.parse(fs.readFileSync(path.join(d, 'videos', 'index.json'), 'utf8'))[0];
  assert.equal(saved.hasAudio, false);
  assert.equal(saved.trc, '');
  // já completo: devolve o mesmo objeto, sem medir de novo
  assert.equal(await VIDS.meta(saved), saved);
  // arquivo sumiu: devolve com os padrões, sem lançar
  const ghost = await VIDS.meta({ id: 'uvsumiu00001', ext: '.mp4', hasAudio: true });
  assert.deepEqual([ghost.trc, ghost.aIdx, ghost.mono], ['', 0, false]);
});

test('envio grande demais: 413 com mensagem (sem derrubar a conexão)', async (t) => {
  const d = tmp(t);
  const s = await boot(t, d, { tools: false });
  const big = Buffer.alloc(9 * 1024 * 1024, 1);
  big.write('\x89PNG', 0, 'latin1');
  // com Content-Length (como o fetch do navegador manda um arquivo)
  const r = await fetch(s.url + '/api/fixed-arts?name=big.png', {
    method: 'POST',
    headers: { 'x-invb': '1', 'content-type': 'image/png', cookie: s.cookie },
    body: big,
  });
  assert.equal(r.status, 413);
  assert.match((await r.json()).error, /máx\. 8 MB/);
  // sem Content-Length (corpo em pedaços): só descobre no meio do caminho
  const u = new URL(s.url + '/api/library?name=big.png');
  const res = await new Promise((ok, bad) => {
    const rq = http.request(
      {
        host: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: 'POST',
        headers: { 'x-invb': '1', cookie: s.cookie, 'transfer-encoding': 'chunked' },
      },
      (rs) => {
        let b = '';
        rs.on('data', (x) => (b += x));
        rs.on('end', () => ok({ status: rs.statusCode, body: b }));
      },
    );
    rq.on('error', bad);
    for (let i = 0; i < 9; i++) rq.write(big.subarray(i * 1048576, (i + 1) * 1048576));
    rq.end();
  });
  assert.equal(res.status, 413);
  assert.match(JSON.parse(res.body).error, /grande demais/);
  // fontes: limite de 10 MB na mensagem
  const f = await fetch(s.url + '/api/fonts?name=x.ttf', {
    method: 'POST',
    headers: { 'x-invb': '1', cookie: s.cookie },
    body: Buffer.alloc(11 * 1024 * 1024),
  });
  assert.equal(f.status, 413);
  assert.match((await f.json()).error, /máx\. 10 MB/);
  // o servidor segue de pé e um envio pequeno passa
  const ok = await fetch(s.url + '/api/fixed-arts', { headers: { 'x-invb': '1', cookie: s.cookie } });
  assert.equal(ok.status, 200);
});
