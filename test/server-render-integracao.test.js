// Exportação (integração): vídeo inserido com som que vai até o fim do corte + velocidade + vídeo no fim. O som do
// vídeo inserido tem de terminar num fade completo; antes o amix ("duration=first") largava os últimos ms dele e o
// som parava seco antes do vídeo do fim (um estalo).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seed, clip, waitRender } = require('./helpers');

const ff = (args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
const pcm = (f) => {
  const b = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', f, '-map', '0:a', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'],
    {
      maxBuffer: 1 << 28,
    },
  ).stdout;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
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
  const r = await fetch(s.url + url, {
    method: 'POST',
    headers: { 'x-invb': '1', 'content-type': type, cookie: s.cookie },
    body: fs.readFileSync(f),
  });
  assert.equal(r.status, 201);
  return r.json();
};

test(
  'vídeo inserido com som até o fim do corte + velocidade + vídeo no fim: o som termina em fade, sem parar seco',
  { skip: !HAS_FFMPEG },
  async (t) => {
    const d = tmp(t);
    // o corte começa no meio do vídeo (30 s): o ffmpeg abre a pregação com -ss, como no uso real
    const secs = 80;
    const dir = seed(d, 'intintintint', { duration: secs }, { clips: [clip({ start: 30, end: 75, render: null })] });
    // fundo preto com um clarão e um bipe por segundo (vídeo leve de decodificar, como nas medições)
    const mk = (out, dur, color, f) =>
      ff([
        '-f',
        'lavfi',
        '-i',
        `color=c=${color}:s=640x360:r=30:d=${dur}`,
        '-f',
        'lavfi',
        '-i',
        `sine=f=${f}:sample_rate=48000:d=${dur}`,
        '-f',
        'lavfi',
        '-i',
        `sine=f=1000:sample_rate=48000:d=${dur}`,
        '-filter_complex',
        "[0:v]drawbox=c=white:t=fill:enable='lt(mod(t,1),0.067)',format=yuv420p[v];[1:a]volume=1[bg];[2:a]volume='if(lt(mod(t,1),0.05),0.6,0)':eval=frame[bp];[bg][bp]amix=inputs=2:normalize=0,aformat=channel_layouts=stereo[a]",
        '-map',
        '[v]',
        '-map',
        '[a]',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-g',
        '30',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        out,
      ]);
    mk(path.join(dir, 'original.mp4'), secs, 'black', 220);
    const s = await boot(t, d);
    const vf = path.join(d, 'v.mp4');
    mk(vf, 12, 'blue', 440);
    const v = await up(s, '/api/videos?name=V.mp4', vf, 'video/mp4');
    for (const speedRanges of [[{ a: 5, b: 15, sp: 1.5 }], []]) {
      const r = await s.api('/uploads/intintintint/clips/m111111111111/render', {
        json: {
          captions: false,
          start: 30,
          end: 75,
          format: '9:16',
          speed: 1.05,
          speedRanges,
          inserts: [
            { vid: v.id, end: false, at: 33, from: 0, dur: 12, audio: true }, // vai até o fim do corte (45 s)
            { vid: v.id, end: true, from: 0, dur: 12, audio: true },
          ],
        },
      });
      assert.equal(r.status, 202);
      const st = await waitRender(s, 'intintintint');
      const a = pcm(path.join(dir, 'clips', st.file));
      for (const [t0, ms, before] of holes(a)) {
        assert.ok(ms <= 40, `silêncio de ${ms} ms em ${t0} s (trechos ${speedRanges.length})`);
        assert.ok(before < 0.03, `o som parou sem fade em ${t0} s (amostra ${before}, trechos ${speedRanges.length})`);
      }
    }
  },
);
