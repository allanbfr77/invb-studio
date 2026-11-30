// Exportação (revisão): música até o fim com velocidade lenta, e a emenda com o vídeo do fim sem estalo quando há
// velocidade por trecho e música (o atempo errava o relógio do som e abria um buraco mudo antes do vídeo do fim).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seed, clip, waitRender } = require('./helpers');

const ff = (args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
const pcm = (f) => {
  const b = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  }).stdout;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
};
const rms = (s, a, b) => {
  let x = 0;
  const i0 = Math.round(a * 48000),
    i1 = Math.round(b * 48000);
  for (let i = i0; i < i1; i++) x += s[i] * s[i];
  return Math.sqrt(x / Math.max(1, i1 - i0));
};
/** Silêncios (|amostra| < 1e-4) com mais de 1 ms no meio do arquivo: [início, ms, maior amostra nos 4 ms antes]. */
const holes = (s) => {
  const out = [];
  let i0 = -1;
  for (let i = 0; i <= s.length; i++) {
    const z = i < s.length && Math.abs(s[i]) < 1e-4;
    if (z && i0 < 0) i0 = i;
    if (!z && i0 >= 0) {
      if (i - i0 > 48 && i0 > 2400 && i < s.length - 2400) {
        let m = 0;
        for (let k = Math.max(0, i0 - 192); k < i0; k++) m = Math.max(m, Math.abs(s[k]));
        out.push([+(i0 / 48000).toFixed(3), ((i - i0) / 48) | 0, +m.toFixed(4)]);
      }
      i0 = -1;
    }
  }
  return out;
};
const up = async (s, url, f, type) => {
  const r = await fetch(s.url + url, { method: 'POST', headers: { 'x-invb': '1', 'content-type': type, cookie: s.cookie }, body: fs.readFileSync(f) });
  assert.equal(r.status, 201);
  return r.json();
};
const render = async (s, id, json) => {
  const r = await s.api(`/uploads/${id}/clips/m111111111111/render`, { json: { captions: false, ...json } });
  assert.equal(r.status, 202);
  return waitRender(s, id);
};

test('música com velocidade lenta vai até o fim; emenda do fim sem estalo com velocidade por trecho e música', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const secs = 12;
  const dir = seed(d, 'revrevrevrev', { duration: secs }, { clips: [clip({ start: 0, end: secs, render: null })] });
  ff(['-f', 'lavfi', '-i', `testsrc=size=320x180:rate=30:duration=${secs}`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${secs}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(dir, 'original.mp4')]);
  const s = await boot(t, d);
  const mf = path.join(d, 'm.mp3');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=2000:duration=4', mf]);
  const mu = await up(s, '/api/music?name=M', mf, 'audio/mpeg');
  const vf = path.join(d, 'fim.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=2', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vf]);
  const v = await up(s, '/api/videos?name=V.mp4', vf, 'video/mp4');

  // 0,5x: o corte exportado tem 24 s; a música (que repete) tem de tocar até o fade do fim, não parar em ~13 s
  let st = await render(s, 'revrevrevrev', { speed: 0.5, music: { mediaId: mu.id, vol: 1, duck: false } });
  let a = pcm(path.join(dir, 'clips', st.file));
  const L = a.length / 48000;
  assert.ok(L > 23.5, `duração ${L}`);
  assert.ok(rms(a, L - 5, L - 2.5) > rms(a, 2, 4.5) * 0.95, `a música parou antes do fim (${rms(a, L - 5, L - 2.5)} × ${rms(a, 2, 4.5)})`);

  // velocidade por trecho (1,5x e 0,3x) + música com ducking + vídeo no fim: no fim do corte o som acaba num fade
  // completo (sem parar pela metade) e nenhum silêncio passa de 40 ms
  st = await render(s, 'revrevrevrev', {
    removed: [[2.0123, 2.517]],
    speedRanges: [{ a: 3, b: 5, sp: 1.5 }, { a: 7, b: 8, sp: 0.3 }],
    music: { mediaId: mu.id, vol: 0.3, duck: true },
    inserts: [{ vid: v.id, end: true, from: 0, dur: 2, audio: true }],
  });
  a = pcm(path.join(dir, 'clips', st.file));
  for (const [t0, ms, before] of holes(a)) {
    assert.ok(ms <= 40, `silêncio de ${ms} ms em ${t0} s`);
    assert.ok(before < 0.03, `o som parou sem fade em ${t0} s (amostra ${before})`);
  }
});
