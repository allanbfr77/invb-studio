// Exportação: emendas sem buraco mudo, velocidade com a imagem na hora da voz, .srt e duração com a velocidade por
// trecho, som mono sem perder volume, vídeo da equipe na janela certa, zoom liso e centrado, HDR do iPhone com a cor
// certa e vídeo com faixa de som ilegível. Cada teste exporta de verdade (com o ffmpeg) e mede o arquivo.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, assert, HAS_FFMPEG, boot, tmp, seed, clip, waitRender } = require('./helpers');

const ff = (args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
const info = (f) => {
  const t = String(spawnSync('ffmpeg', ['-hide_banner', '-i', f]).stderr);
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  return { dur: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0, text: t };
};
const streamDur = (f, sel) =>
  +String(
    spawnSync('ffprobe', ['-v', 'error', '-select_streams', sel, '-show_entries', 'stream=duration', '-of', 'csv=p=0', f])
      .stdout,
  ).trim();
/** O som em float, só o primeiro canal (o esquerdo), 48 kHz; t0/t1 em segundos para medir só um pedaço. */
const pcm = (f, t0, t1) => {
  const a = ['-v', 'error', ...(t0 ? ['-ss', String(t0)] : []), '-i', f, ...(t1 ? ['-t', String(t1 - (t0 || 0))] : [])];
  const b = spawnSync('ffmpeg', [...a, '-map', '0:a', '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  }).stdout;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
};
/** Trechos de silêncio digital (|amostra| < 1e-4) com mais de 1 ms, ignorando o começo e o fim do arquivo. */
const holes = (s, skip = 0.05) => {
  const out = [];
  let i0 = -1;
  for (let i = 0; i <= s.length; i++) {
    const z = i < s.length && Math.abs(s[i]) < 1e-4;
    if (z && i0 < 0) i0 = i;
    if (!z && i0 >= 0) {
      if (i - i0 > 48 && i0 / 48000 > skip && i / 48000 < s.length / 48000 - skip)
        out.push([+(i0 / 48000).toFixed(3), +(((i - i0) / 48) | 0)]);
      i0 = -1;
    }
  }
  return out;
};
const rms = (s, a, b) => {
  let x = 0;
  const i0 = Math.round(a * 48000),
    i1 = Math.round(b * 48000);
  for (let i = i0; i < i1; i++) x += s[i] * s[i];
  return Math.sqrt(x / Math.max(1, i1 - i0));
};
/** Uma pregação de mentira com o arquivo e a transcrição dados (uma palavra por segundo, p0, p1...). */
const seedFile = (d, id, makeArgs, secs) => {
  const dir = seed(d, id, { duration: secs }, { clips: [clip({ start: 0, end: secs, render: null })] });
  ff([...makeArgs, path.join(dir, 'original.mp4')]);
  const words = [];
  for (let k = 0; k < secs; k++) words.push({ w: 'p' + k, s: k, e: k + 0.4 });
  fs.writeFileSync(
    path.join(dir, 'transcript.json'),
    JSON.stringify({
      language: 'pt',
      segments: [{ id: 0, speaker: 'P', start: 0, end: secs, text: words.map((w) => w.w).join(' '), words }],
    }),
  );
  return dir;
};
const tone = (secs, extra = []) => [
  '-f',
  'lavfi',
  '-i',
  `testsrc=size=320x180:rate=30:duration=${secs}`,
  '-f',
  'lavfi',
  '-i',
  `sine=frequency=300:duration=${secs}`,
  ...extra,
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-shortest',
];
const sendVid = async (s, f) => {
  const r = await fetch(s.url + '/api/videos?name=V.mp4', {
    method: 'POST',
    headers: { 'x-invb': '1', 'content-type': 'video/mp4', cookie: s.cookie },
    body: fs.readFileSync(f),
  });
  assert.equal(r.status, 201);
  return r.json();
};
const render = async (s, id, json) => {
  const r = await s.api(`/uploads/${id}/clips/m111111111111/render`, { json: { captions: false, ...json } });
  assert.equal(r.status, 202);
  return waitRender(s, id);
};

test('trechos removidos fora do compasso dos quadros: sem silêncio na emenda e duração certa', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedFile(d, 'emendaemenda', tone(8), 8);
  const s = await boot(t, d);
  const st = await render(s, 'emendaemenda', { removed: [[2.0123, 3.3717], [5.5123, 6.0617]] });
  const out = path.join(dir, 'clips', st.file);
  // no compasso: 2,0–3,3667 e 5,5–6,0667 saem (1,9333 s); sobram 6,0667 s
  assert.ok(Math.abs(streamDur(out, 'v') - 6.0667) < 0.02, `vídeo ${streamDur(out, 'v')}`);
  assert.ok(Math.abs(streamDur(out, 'a') - 6.0667) < 0.03, `som ${streamDur(out, 'a')}`);
  assert.deepEqual(holes(pcm(out)), [], 'silêncio digital numa emenda');
});

test('velocidade 1,05x: a imagem acompanha a voz (sem atraso de quadros)', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  // um clarão branco de 1 quadro e um bipe a cada segundo
  const dir = seedFile(
    d,
    'sincsincsinc',
    [
      '-f',
      'lavfi',
      '-i',
      "color=c=black:s=160x90:r=30:d=10,drawbox=c=white:t=fill:enable='lt(mod(n,30),1)'",
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=0.5*sin(2*PI*1000*t)*lt(mod(t\\,1)\\,0.08):s=48000:d=10',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-qp',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'pcm_s16le',
      '-f',
      'mov',
    ],
    10,
  );
  const s = await boot(t, d);
  const st = await render(s, 'sincsincsinc', { speed: 1.05 });
  const out = path.join(dir, 'clips', st.file);
  const fr = String(
    spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', '-f', 'lavfi', `movie=${out.replace(/([:\\'])/g, '\\$1')},signalstats`, '-show_entries', 'frame_tags=lavfi.signalstats.YAVG']).stdout,
  )
    .split('\n')
    .map((l) => l.split(',').map(Number))
    .filter((p) => p.length >= 2 && !Number.isNaN(p[0]) && !Number.isNaN(p[1]));
  const flashes = fr.filter((p, i) => p[1] > 128 && (i === 0 || fr[i - 1][1] <= 128)).map((p) => p[0]);
  const a = pcm(out);
  const beeps = [];
  for (let i = 1; i < a.length; i++)
    if (Math.abs(a[i]) > 0.1 && (!beeps.length || i / 48000 - beeps[beeps.length - 1] > 0.5)) beeps.push(i / 48000);
  assert.ok(flashes.length >= 9, `clarões: ${flashes.length}`);
  const offs = flashes.map((x) => beeps.reduce((b, y) => (Math.abs(y - x) < Math.abs(b - x) ? y : b), Infinity) - x);
  const mean = offs.reduce((x, y) => x + y, 0) / offs.length;
  assert.ok(Math.abs(mean) < 0.02, `voz ${Math.round(mean * 1000)} ms adiantada/atrasada (${offs.map((x) => Math.round(x * 1000))})`);
});

test('velocidade por trecho: .srt e duração no tempo do vídeo; trecho abaixo de 0,5x com som do tamanho do vídeo', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedFile(d, 'srtsrtsrtsrt', tone(8), 8);
  const s = await boot(t, d);
  // 0–2 a 1x, 2–6 a 2x (2 s), 6–8 a 1x: 6 s
  let st = await render(s, 'srtsrtsrtsrt', { speedRanges: [{ a: 2, b: 6, sp: 2 }] });
  assert.ok(Math.abs(st.seconds - 6) < 0.15, `duração ${st.seconds}`);
  const outT = (x) => (x <= 2 ? x : x <= 6 ? 2 + (x - 2) / 2 : 4 + (x - 6));
  const toS = (h) => {
    const [hh, mm, ss] = h.replace(',', '.').split(':').map(Number);
    return hh * 3600 + mm * 60 + ss;
  };
  const srt = fs.readFileSync(path.join(dir, 'clips', st.srt), 'utf8');
  const cues = srt
    .trim()
    .split(/\n\s*\n/)
    .map((b) => b.split('\n'));
  assert.ok(cues.length >= 2);
  for (const c of cues) {
    const k = +/p(\d+)/.exec(c[2])[1];
    const start = toS(c[1].split(' --> ')[0]);
    assert.ok(Math.abs(start - outT(k)) < 0.02, `legenda de p${k} em ${start} (devia ser ${outT(k)})`);
  }
  // 0,25x num trecho de 1 s: o vídeo e o som ficam com 4 s ali (antes o som parava em 0,5x e terminava 2 s antes)
  st = await render(s, 'srtsrtsrtsrt', { speedRanges: [{ a: 2, b: 3, sp: 0.25 }] });
  const out = path.join(dir, 'clips', st.file);
  assert.ok(Math.abs(streamDur(out, 'v') - 11) < 0.1, `vídeo ${streamDur(out, 'v')}`);
  assert.ok(Math.abs(streamDur(out, 'a') - 11) < 0.15, `som ${streamDur(out, 'a')}`);
});

test('gravação mono: a voz não perde volume com velocidade por trecho ou vídeo no fim; emenda do fim sem estalo', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedFile(d, 'monomonomono', tone(6, ['-ac', '1']), 6);
  const s = await boot(t, d);
  const vf = path.join(d, 'fim.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-ac', '1', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vf]);
  const v = await sendVid(s, vf);
  const level = async (json) => {
    const st = await render(s, 'monomonomono', json);
    const out = path.join(dir, 'clips', st.file);
    return { out, db: 20 * Math.log10(rms(pcm(out, 0.5, 1.5), 0, 1)) };
  };
  const plain = await level({});
  const rng = await level({ speedRanges: [{ a: 3, b: 5, sp: 1.5 }] });
  const end = await level({ inserts: [{ vid: v.id, end: true, from: 0, dur: 2 }] });
  assert.ok(Math.abs(rng.db - plain.db) < 0.5, `com velocidade por trecho ${rng.db.toFixed(1)} dB, sem ${plain.db.toFixed(1)} dB`);
  assert.ok(Math.abs(end.db - plain.db) < 0.5, `com vídeo no fim ${end.db.toFixed(1)} dB, sem ${plain.db.toFixed(1)} dB`);
  // a emenda com o vídeo do fim (em 6 s): sem silêncio digital e a voz já baixa no último instante (fade, não corte seco)
  const a = pcm(end.out);
  assert.deepEqual(holes(a), [], 'silêncio digital na emenda do fim');
  assert.ok(rms(a, 5.996, 5.9995) < 0.3 * rms(a, 5.5, 5.9), 'a voz para seco na emenda');
});

test('vídeo por cima com um trecho removido dentro: cobre só a janela da prévia', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedFile(d, 'janelajanela', tone(8), 8);
  const s = await boot(t, d);
  const vf = path.join(d, 'vermelho.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30:d=5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', vf]);
  const v = await sendVid(s, vf);
  // vídeo de 1 s a 5 s no tempo do corte; 2–3 removido: no arquivo ele vai de 1 a 4 (3 s), não 4 s
  const st = await render(s, 'janelajanela', { removed: [[2, 3]], inserts: [{ vid: v.id, at: 1, from: 0, dur: 4, audio: false }] });
  const out = path.join(dir, 'clips', st.file);
  const vv = String(
    spawnSync('ffprobe', ['-v', 'error', '-f', 'lavfi', `movie=${out.replace(/([:\\'])/g, '\\$1')},signalstats`, '-show_entries', 'frame=pts_time:frame_tags=lavfi.signalstats.VAVG', '-of', 'csv=p=0']).stdout,
  )
    .split('\n')
    .map((l) => l.split(',').map(Number))
    .filter((p) => p.length >= 2 && !Number.isNaN(p[1]));
  const red = vv.filter((p) => p[1] > 200).map((p) => p[0]);
  assert.ok(red.length > 10);
  assert.ok(Math.abs(red[0] - 1) < 0.05 && Math.abs(red[red.length - 1] - 4) < 0.08, `vermelho de ${red[0]} a ${red[red.length - 1]}`);
});

test('zoom lento (aproximar): anda a cada quadro e fica centrado', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  // fundo com grade cinza (textura) e um ponto branco no centro, parado
  const dir = seedFile(
    d,
    'zoomzoomzoom',
    [
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=320x180:r=30:d=6,drawgrid=w=16:h=16:c=gray@0.6,drawbox=x=154:y=84:w=12:h=12:c=white:t=fill',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=300:duration=6',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-qp',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
    ],
    6,
  );
  const s = await boot(t, d);
  const st = await render(s, 'zoomzoomzoom', { fx: [{ type: 'push', start: 1, end: 5 }] });
  const out = path.join(dir, 'clips', st.file);
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', out, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 }).stdout;
  const N = 320 * 180,
    n = Math.floor(raw.length / N);
  const fr = (i) => raw.subarray(i * N, (i + 1) * N);
  const cent = (i) => {
    let sx = 0,
      sy = 0,
      c = 0;
    const f = fr(i);
    for (let y = 60; y < 120; y++)
      for (let x = 120; x < 200; x++)
        if (f[y * 320 + x] > 120) {
          const w = f[y * 320 + x] - 120; // pesa pelo brilho: a borda suavizada também conta
          sx += x * w;
          sy += y * w;
          c += w;
        }
    return [sx / c, sy / c, c];
  };
  const c0 = cent(15),
    c1 = cent(135); // 4,5 s: quase no fim do aproximar (~7,7% maior)
  assert.ok(Math.abs(c1[0] - c0[0]) < 1 && Math.abs(c1[1] - c0[1]) < 1, `centro andou de ${c0} para ${c1}`);
  // a linha da grade em x=16 (144 px à esquerda do centro) vai para ~x=5 com 7,7% de zoom
  const row = (i) => Array.from(fr(i).subarray(40 * 320, 40 * 320 + 30));
  const line = (i) => row(i).indexOf(Math.max(...row(i).slice(1, 24)), 1);
  assert.equal(line(15), 16);
  assert.ok(line(135) >= 3 && line(135) <= 7, `não aproximou (linha da grade em x=${line(135)})`);
  // no meio do movimento (2 a 4 s), nenhum quadro igual ao anterior
  let still = 0;
  for (let i = 61; i <= 120 && i < n; i++) {
    const a = fr(i),
      b = fr(i - 1);
    let diff = 0;
    for (let k = 0; k < N; k++) diff += Math.abs(a[k] - b[k]);
    if (diff / N < 0.01) still++;
  }
  assert.equal(still, 0, `${still} quadros parados no meio do zoom`);
});

test('pregação gravada em HDR (HLG do iPhone): exporta com as cores certas', { skip: !HAS_FFMPEG }, async (t) => {
  const enc = String(spawnSync('ffmpeg', ['-hide_banner', '-encoders']).stdout);
  if (!/libx265/.test(enc)) return t.skip('ffmpeg sem libx265 para criar o vídeo HDR');
  const d = tmp(t);
  // barras de cor gravadas como HLG 10 bits (o que o iPhone grava): o verde puro tem que sair verde, não acinzentado
  const dir = seedFile(
    d,
    'hdrhdrhdrhdr',
    [
      '-f',
      'lavfi',
      '-i',
      'smptebars=size=320x180:rate=30:duration=3',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=3',
      '-vf',
      'format=gbrpf32le,zscale=tin=bt709:pin=bt709:min=bt709:t=arib-std-b67:p=bt2020:m=bt2020nc:r=tv,format=yuv420p10le',
      '-c:v',
      'libx265',
      '-x265-params',
      'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
      '-c:a',
      'aac',
      '-shortest',
      '-tag:v',
      'hvc1',
    ],
    3,
  );
  if (!/arib-std-b67/.test(info(path.join(dir, 'original.mp4')).text)) return t.skip('ffmpeg sem zscale para criar o vídeo HDR');
  const green = (out) => {
    // a 4ª barra (verde) no alto do quadro
    const px = spawnSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-vf', 'crop=10:10:150:40', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 }).stdout;
    const c = [0, 0, 0];
    for (let i = 0; i < px.length; i++) c[i % 3] += px[i];
    return c.map((x) => x / (px.length / 3));
  };
  const s = await boot(t, d);
  const st = await render(s, 'hdrhdrhdrhdr', {});
  const out = path.join(dir, 'clips', st.file);
  const [r, g, b] = green(out);
  assert.ok(g - r > 120 && g - b > 120, `verde saiu (${r.toFixed(0)}, ${g.toFixed(0)}, ${b.toFixed(0)})`);
  assert.match(info(out).text, /bt709/);
  // ffmpeg sem o zscale (alguns não têm): exporta mesmo assim, com a conversão aproximada (sem o cinza lavado)
  const fake = path.join(d, 'ffmpeg-sem-zscale.sh');
  fs.writeFileSync(fake, '#!/bin/bash\nfor a in "$@"; do [ "$a" = "-filters" ] && { ffmpeg "$@" | grep -v zscale; exit 0; }; done\nexec ffmpeg "$@"\n', { mode: 0o755 });
  const s2 = await boot(t, d, { env: { FFMPEG_PATH: fake } });
  const st2 = await render(s2, 'hdrhdrhdrhdr', {});
  const [r2, g2, b2] = green(path.join(dir, 'clips', st2.file));
  assert.ok(g2 - r2 > 100 && g2 - b2 > 100, `sem zscale, verde saiu (${r2.toFixed(0)}, ${g2.toFixed(0)}, ${b2.toFixed(0)})`);
});

test('vídeo da equipe cuja primeira faixa de som não dá para ler (áudio espacial do iPhone): exporta mesmo assim', { skip: !HAS_FFMPEG }, async (t) => {
  const d = tmp(t);
  const dir = seedFile(d, 'apacapacapac', tone(6), 6);
  const s = await boot(t, d);
  // duas faixas de som: a primeira vira "apac" (o ffmpeg não lê), a segunda é AAC normal
  const vf = path.join(d, 'dois.mov'),
    bad = path.join(d, 'apac.mov');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=700:duration=3', '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vf]);
  const b = fs.readFileSync(vf);
  const i = b.indexOf(Buffer.from('mp4a'));
  b.write('apac', i);
  const e = b.indexOf(Buffer.from('esds'), i);
  if (e > 0 && e - i < 200) b.write('xsds', e);
  fs.writeFileSync(bad, b);
  const v = await sendVid(s, bad);
  const st = await render(s, 'apacapacapac', {
    inserts: [
      { vid: v.id, at: 1, from: 0, dur: 2, audio: true },
      { vid: v.id, end: true, from: 0, dur: 2, audio: true },
    ],
  });
  const out = path.join(dir, 'clips', st.file);
  assert.ok(Math.abs(info(out).dur - 8) < 0.2, `duração ${info(out).dur}`);
  // o som do vídeo (a faixa que dá para ler) entra por cima
  assert.ok(rms(pcm(out, 1.5, 2.5), 0, 1) > 0.02, 'sem o som do vídeo por cima');
});
