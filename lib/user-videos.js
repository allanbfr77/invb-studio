// Vídeos da equipe (gaveta Vídeos do editor): vinhetas, encerramentos, testemunhos, trechos de louvor. Ficam salvos em
// data/videos/ e entram no corte em qualquer momento (por cima do vídeo, com ou sem o som deles) ou depois que o
// corte acaba (encerramento). A exportação usa (lib/render.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { cfg, tools } = require('./config');
const { readJson, writeJson, withLock, run } = require('./store');

const fail = (status, message) => Object.assign(new Error(message), { status });
const DIR = (...p) => path.join(cfg.dataDir, 'videos', ...p);
const okId = (id) => /^uv[a-z0-9]{8,16}$/.test(String(id || ''));
const index = () => readJson(DIR('index.json'), []);
const find = async (id) => (okId(id) ? (await index()).find((x) => x.id === id) || null : null);
const fileOf = (it) => DIR(it.id + it.ext);
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

// formato pelo começo do arquivo: MP4/MOV (caixa "ftyp"), MOV antigo sem "ftyp" (QuickTime 7, Final Cut 7 e algumas
// câmeras começam direto em wide/mdat/moov/free) ou WebM/MKV (EBML). Só um filtro rápido: o ffmpeg confere depois.
const QT_ATOMS = ['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'];
function sniff(b) {
  if (b.length < 12) return null;
  const t = b.slice(4, 8).toString('latin1');
  if (t === 'ftyp') return /qt {2}/.test(b.slice(8, 12).toString()) ? '.mov' : '.mp4';
  const sz = b.readUInt32BE(0);
  if (QT_ATOMS.includes(t) && (sz === 0 || sz === 1 || sz >= 8)) return '.mov';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
  return null;
}

/** Lê o que o ffmpeg conta do arquivo: duração, tamanho, codecs, HDR e as faixas de som. */
async function inspect(file) {
  const r = await run(tools.ffmpeg || 'ffmpeg', ['-hide_banner', '-i', file]);
  const t = r.err || '';
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  const streams = [...t.matchAll(/^\s*Stream #0:\d+[^:\n]*: (Video|Audio): ([^\n]*)/gm)];
  // capa embutida (attached pic) não é o vídeo
  const vl = (streams.find((m) => m[1] === 'Video' && !/attached pic/.test(m[2])) || [])[2] || '';
  const v = /(\d{2,5})x(\d{2,5})/.exec(vl.replace(/\b0x[0-9a-f]+/gi, ''));
  // faixas de som na ordem do arquivo; "none" = o ffmpeg não sabe ler (ex.: áudio espacial APAC do iPhone)
  const auds = streams.filter((m) => m[1] === 'Audio').map((m) => m[2]);
  const aIdx = auds.findIndex((l) => !/^none\b/.test(l));
  const al = aIdx >= 0 ? auds[aIdx] : '';
  return {
    dur: d ? +(+d[1] * 3600 + +d[2] * 60 + +d[3]).toFixed(2) : 0,
    w: v ? +v[1] : 0,
    h: v ? +v[2] : 0,
    hasAudio: aIdx >= 0,
    aIdx: Math.max(0, aIdx), // posição entre as faixas de SOM (o ":a:N" do ffmpeg)
    mono: /, (mono|1 channels),/.test(al),
    // HDR do iPhone (HLG / Dolby Vision 8.4) ou HDR10 (PQ): a exportação converte para SDR
    trc: /arib-std-b67/.test(vl) ? 'hlg' : /smpte2084/.test(vl) ? 'pq' : '',
    fmt: (/Input #0, ([^\n]*?), from/.exec(t) || [])[1] || '',
    vcodec: (/^(\w+)/.exec(vl) || [])[1] || '',
    vtag: (/\((\w{4}) \/ 0x/.exec(vl) || [])[1] || '',
    pix: (/\b(yuvj?\d{3}p\w*|gbrp\w*|nv12|p010\w*|rgb\w+|bgr\w+|argb|rgba|gray\w*)\b/.exec(vl) || [])[1] || '',
    acodec: (/^(\w+)/.exec(al) || [])[1] || '',
  };
}
/** Duração, tamanho, som e HDR (pelo ffmpeg). É o que fica salvo na lista. */
async function probe(file) {
  const p = await inspect(file);
  return { dur: p.dur, w: p.w, h: p.h, hasAudio: p.hasAudio, aIdx: p.aIdx, mono: p.mono, trc: p.trc };
}

/* A gaveta e a prévia do editor mostram o arquivo direto num <video>. O Safari (Mac da igreja) não abre MKV, HEVC
   marcado "hev1", MPEG-4 antigo, H.264 de 10 bits nem VP9 fora do WebM: o vídeo fica preto e não aparece na prévia.
   Por isso o envio vira uma cópia que o Safari toca: só troca a embalagem quando dá (rápido, sem perder nada) e
   só recodifica quando não tem jeito. */
const SAFE_A_MP4 = ['aac', 'mp3', 'alac', 'ac3', 'eac3'];
const SAFE_A_WEBM = ['opus', 'vorbis'];
function safariPlan(p, ext) {
  const aOk = !p.hasAudio || (ext === '.webm' ? SAFE_A_WEBM : SAFE_A_MP4).includes(p.acodec) || /^pcm_/.test(p.acodec);
  if (ext === '.webm') {
    // WebM de verdade (VP8/VP9 + Opus/Vorbis) o Safari toca; MKV com H.264/HEVC vira MP4 sem recodificar o vídeo
    if (['vp8', 'vp9'].includes(p.vcodec)) return aOk ? null : { v: 'encode', a: 'encode' };
    if (p.vcodec === 'h264' && /^yuvj?420p$/.test(p.pix))
      return { v: 'copy', a: SAFE_A_MP4.includes(p.acodec) || !p.hasAudio ? 'copy' : 'encode' };
    if (p.vcodec === 'hevc')
      return { v: 'copy', tag: 'hvc1', a: SAFE_A_MP4.includes(p.acodec) || !p.hasAudio ? 'copy' : 'encode' };
    return { v: 'encode', a: 'encode' };
  }
  let v = null;
  if (p.vcodec === 'h264' && /^yuvj?420p$/.test(p.pix)) v = 'ok';
  else if (p.vcodec === 'hevc') v = p.vtag === 'hev1' ? 'tag' : 'ok';
  else if (p.vcodec === 'prores' && ext === '.mov') v = 'ok';
  if (v === 'ok' && aOk) return null;
  if (!v) return { v: 'encode', a: 'encode' };
  return { v: 'copy', tag: v === 'tag' ? 'hvc1' : '', a: aOk ? 'copy' : 'encode' };
}
// HDR → SDR ao recodificar (HLG é compatível: conversão direta; PQ precisa de tone mapping)
const SDR = {
  hlg: 'zscale=tin=arib-std-b67:pin=bt2020:min=bt2020nc:t=bt709:p=bt709:m=bt709:r=tv,format=yuv420p,',
  pq: 'zscale=tin=smpte2084:pin=bt2020:min=bt2020nc:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,',
};
async function convert(src, out, p, plan) {
  const ff = tools.ffmpeg || 'ffmpeg';
  const args = ['-hide_banner', '-v', 'error', '-y', '-i', src, '-map', '0:v:0'];
  if (p.hasAudio) args.push('-map', `0:a:${p.aIdx}`);
  if (plan.v === 'copy') {
    args.push('-c:v', 'copy');
    if (plan.tag) args.push('-tag:v', plan.tag);
  } else {
    // keepHdr: ffmpeg sem zscale. Recodifica sem converter e sem marcar bt709, então o arquivo continua marcado como
    // HLG/PQ e a exportação faz a conversão dela (lib/render.js tem um plano B para isso)
    const sdr = plan.keepHdr ? '' : SDR[p.trc] || '';
    args.push('-vf', sdr + 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
    if (!plan.keepHdr) args.push('-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709');
  }
  if (p.hasAudio) args.push(...(plan.a === 'copy' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']));
  args.push('-sn', '-dn', '-movflags', '+faststart', out);
  const r = await run(ff, args);
  if (r.code !== 0) await fsp.rm(out, { force: true });
  return r.code === 0;
}
/** Deixa o arquivo enviado tocável no Safari e com duração. Devolve a extensão final (pode virar .mp4). */
async function makeSafe(id, ext, p) {
  const src = DIR(id + ext);
  const plan = safariPlan(p, ext);
  if (plan) {
    const out = DIR(id + '.safe.mp4');
    // troca de embalagem falhou (ex.: faixa estranha)? tenta recodificar tudo antes de desistir
    // e se o ffmpeg não tiver o zscale (conversão de HDR), recodifica sem converter as cores
    const ok =
      (await convert(src, out, p, plan)) ||
      (plan.v === 'copy' && (await convert(src, out, p, { v: 'encode', a: 'encode' }))) ||
      (!!SDR[p.trc] && (await convert(src, out, p, { v: 'encode', a: 'encode', keepHdr: true })));
    if (ok && (await inspect(out)).w) {
      await fsp.rm(src, { force: true });
      await fsp.rename(out, DIR(id + '.mp4'));
      return '.mp4';
    }
    await fsp.rm(out, { force: true });
    // sem cópia: fica o original (a exportação ainda funciona; só a prévia do Safari pode não abrir)
  }
  // MKV com VP8/VP9 passa pelo plano acima sem mudar, mas o Safari só abre a embalagem marcada "webm"
  const head = Buffer.alloc(64);
  const fh = await fsp.open(src, 'r');
  await fh.read(head, 0, 64, 0);
  await fh.close();
  const mkv = ext === '.webm' && !head.includes('webm');
  if ((!p.dur && p.w) || mkv) {
    // WebM gravado no navegador (MediaRecorder) ou ao vivo não tem duração nem índice: o ffmpeg reescreve com os
    // dois sem recodificar, e o <video> passa a saber o tamanho e a pular para qualquer ponto
    const fixed = DIR(id + '.fix' + ext);
    const r = await run(tools.ffmpeg || 'ffmpeg', [
      '-hide_banner',
      '-v',
      'error',
      '-y',
      '-i',
      src,
      // só o vídeo e o som que dá para ler: legenda/anexo do MKV fariam o WebM falhar
      '-map',
      '0:v:0',
      ...(p.hasAudio ? ['-map', `0:a:${p.aIdx}`] : []),
      '-c',
      'copy',
      '-sn',
      '-dn',
      '-f',
      ext === '.webm' ? 'webm' : 'mov',
      fixed,
    ]);
    if (r.code === 0 && (await inspect(fixed)).dur) await fsp.rename(fixed, src);
    else await fsp.rm(fixed, { force: true });
  }
  return ext;
}

async function add(buf, name) {
  await fsp.mkdir(DIR(), { recursive: true });
  const tmp = DIR('envio-' + Date.now() + '.tmp');
  await fsp.writeFile(tmp, buf);
  return addFile(tmp, name, buf.length);
}
/** Guarda um arquivo já gravado em disco (envio ou download do Drive): confere o formato, mede e põe na lista. */
async function addFile(tmp, name) {
  const fh = await fsp.open(tmp, 'r');
  const head = Buffer.alloc(16);
  await fh.read(head, 0, 16, 0);
  await fh.close();
  let ext = sniff(head);
  if (!ext) {
    await fsp.rm(tmp, { force: true });
    throw fail(415, 'Use um vídeo MP4, MOV ou WebM.');
  }
  const id = 'uv' + Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  await fsp.rename(tmp, DIR(id + ext));
  const first = await inspect(DIR(id + ext));
  if (!first.w) {
    await fsp.rm(DIR(id + ext), { force: true });
    throw fail(415, 'Não consegui ler esse vídeo. Tente exportar de novo em MP4.');
  }
  try {
    ext = await makeSafe(id, ext, first);
  } catch (e) {
    console.error('vídeo da equipe: não deu para preparar a cópia para o Safari:', e.message);
  }
  const p = await probe(DIR(id + ext));
  if (!p.dur || !p.w) {
    await fsp.rm(DIR(id + ext), { force: true });
    throw fail(415, 'Não consegui ler esse vídeo. Tente exportar de novo em MP4.');
  }
  const it = {
    id,
    ext,
    name: String(name || 'Vídeo')
      .replace(/\.[a-z0-9]+$/i, '')
      .slice(0, 80),
    size: (await fsp.stat(DIR(id + ext))).size, // a cópia para o Safari pode ter outro tamanho
    ...p,
    at: Date.now(),
  };
  await withLock('videos', async () => {
    const all = await index();
    all.push(it);
    await writeJson(DIR('index.json'), all);
  });
  return it;
}
/** O item da lista com trc/aIdx/hasAudio/mono conferidos. Vídeos enviados antes destes campos são medidos agora e a
    lista é atualizada, para a exportação não errar o som (faixa ilegível) nem as cores (HDR). */
async function meta(it) {
  if (!it || (it.trc !== undefined && it.aIdx !== undefined && it.mono !== undefined)) return it;
  const f = fileOf(it);
  const p = fs.existsSync(f) ? await probe(f) : null;
  if (!p || !p.w) return { ...it, trc: it.trc || '', aIdx: it.aIdx || 0, mono: !!it.mono };
  const extra = { hasAudio: p.hasAudio, aIdx: p.aIdx, mono: p.mono, trc: p.trc };
  await withLock('videos', async () => {
    const all = await index();
    const x = all.find((y) => y.id === it.id);
    if (!x) return;
    Object.assign(x, extra);
    await writeJson(DIR('index.json'), all);
  });
  return { ...it, ...extra };
}
async function drop(id) {
  const it = await find(id);
  if (!it) throw fail(404, 'Vídeo não encontrado.');
  await fsp.rm(fileOf(it), { force: true });
  await withLock('videos', async () =>
    writeJson(
      DIR('index.json'),
      (await index()).filter((x) => x.id !== id),
    ),
  );
}

/** Baixa um vídeo do Google Drive (link público, ou privado com o token do Google de quem pediu). Até 1 GB. */
async function fromDrive(url, token) {
  const { parseDriveLink, openDrive } = require('./drive');
  const { Readable } = require('stream');
  const ref = parseDriveLink(url);
  if (!ref.ok) throw fail(400, ref.error);
  const dlr = await openDrive(ref, token); // lança com .needsLogin quando o arquivo é privado
  const LIMIT = 1024 * 1024 * 1024;
  if (dlr.size > LIMIT) {
    try {
      dlr.res.body.cancel();
    } catch {
      /* ok */
    }
    throw fail(413, 'Esse vídeo passa de 1 GB. Use um arquivo menor.');
  }
  await fsp.mkdir(DIR(), { recursive: true });
  const tmp = DIR('drive-' + Date.now() + '.tmp');
  let n = 0;
  const ws = fs.createWriteStream(tmp);
  try {
    const rs = Readable.fromWeb(dlr.res.body);
    rs.on('data', (ch) => {
      n += ch.length;
      if (n > LIMIT) rs.destroy(fail(413, 'Esse vídeo passa de 1 GB. Use um arquivo menor.'));
    });
    await new Promise((ok, bad) => {
      rs.on('error', bad);
      ws.on('error', bad);
      ws.on('finish', ok);
      rs.pipe(ws);
    });
  } catch (e) {
    ws.destroy();
    await fsp.rm(tmp, { force: true });
    throw e.status ? e : fail(502, 'O download do Drive parou no meio. Tente de novo.');
  }
  if (!n) {
    await fsp.rm(tmp, { force: true });
    throw fail(502, 'O arquivo do Drive veio vazio.');
  }
  return addFile(tmp, dlr.name);
}

module.exports = { index, find, fileOf, add, addFile, fromDrive, drop, probe, meta, sniff, TYPES, okId };
