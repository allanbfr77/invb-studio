// Rotas dos cortes de uma pregação (/api/uploads/<id>/clips/... e as de IA): criar, ajustar, exportar,
// enviar ao Drive, gerar texto e sugerir cortes. Chamado por lib/routes.js.

const fsp = require('fs').promises;
const path = require('path');
const { analyze } = require('./analyze');
const { ensureFolder, uploadFile } = require('./drive');
const { splitLines } = require('./lines');
const { parseCutList, buildPrompt } = require('./cutlist');
const { canRefetch } = require('./cleanup');
const {
  altTitles,
  shortenCut,
  describeCut,
  suggestCuts,
  toAutoClips,
  impactEdit,
  brollPlan,
  brollPick,
  musicMood,
  designEdit,
} = require('./claude');
const SOM = require('./audio-lib');
const PEXELS = require('./pexels');
const { AI, U, cfg, manualClip, tools } = require('./config');
const { readJson, log, withLock, writeJson, mime, enqueue } = require('./store');
const { send, body, serveFile, NEXT } = require('./http');
const { aiBusy, cleanPost, driveBusy, isGone, touchUsed } = require('./media');
const { autoClips } = require('./transcribe');
const { clipKit, renders, waiting, renderClip, clipWords } = require('./render');
const SHARES = require('./shares');
const VSEP = require('./voice-sep');
const voiceErr = new Map(); // corte → erro da última separação da voz para a prévia (mostrado uma vez)
const CLOUD = require('./cloud-share');

// miniatura de banco de imagens → JPEG base64 pequeno (o Claude só recebe JPEG); null se não der
async function thumbJpeg(url) {
  if (!url || !tools.ffmpeg) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 4e6) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf.length < 400000) return buf.toString('base64');
    // outro formato (PNG/WebP) ou grande: converte com o ffmpeg
    return await new Promise((resolve) => {
      const p = require('child_process').spawn(tools.ffmpeg, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-vf',
        "scale='min(512,iw)':-2",
        '-frames:v',
        '1',
        '-f',
        'image2',
        '-c:v',
        'mjpeg',
        'pipe:1',
      ]);
      const out = [];
      p.stdout.on('data', (x) => out.push(x));
      p.on('error', () => resolve(null));
      p.on('close', (code) => resolve(code === 0 && out.length ? Buffer.concat(out).toString('base64') : null));
      p.stdin.on('error', () => {});
      p.stdin.end(buf);
    });
  } catch {
    return null;
  }
}

// 4 quadros do corte, já recortados no formato final (a mesma conta da exportação), em JPEG base64
const FMT = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:5': [4, 5] };
async function clipFrames(file, start, end, format, crop) {
  if (!tools.ffmpeg) return [];
  const f = FMT[format],
    cx = Math.min(1, Math.max(0, +(crop && crop.x) || 0.5)),
    cy = Math.min(1, Math.max(0, +(crop && crop.y) || 0.5));
  const vf = [];
  if (f) {
    const ar = `${f[0]}/${f[1]}`;
    vf.push(
      `crop=w='if(gt(iw/ih,${ar}),ih*${ar},iw)':h='if(gt(iw/ih,${ar}),ih,iw/(${ar}))':x='(iw-ow)*${cx}':y='(ih-oh)*${cy}'`,
    );
  }
  vf.push("scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'");
  const out = [];
  for (const k of [0.12, 0.38, 0.62, 0.88]) {
    const t = start + (end - start) * k;
    const r = await new Promise((ok) => {
      const p = require('child_process').spawn(tools.ffmpeg, [
        '-v',
        'error',
        '-ss',
        t.toFixed(2),
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        vf.join(','),
        '-q:v',
        '4',
        '-f',
        'image2',
        '-c:v',
        'mjpeg',
        'pipe:1',
      ]);
      const bufs = [];
      p.stdout.on('data', (x) => bufs.push(x));
      p.on('close', () => ok(Buffer.concat(bufs)));
      p.on('error', () => ok(Buffer.alloc(0)));
    });
    if (r.length > 1000) out.push(r.toString('base64'));
  }
  return out;
}
// claridade (0 a 1) de cada faixa do quadro (alto, meio, baixo) em cada momento, para a legenda ficar legível:
// média e o ponto mais claro de cada faixa
async function bandLight(file, start, end, format, crop) {
  if (!tools.ffmpeg) return null;
  const f = FMT[format],
    cx = Math.min(1, Math.max(0, +(crop && crop.x) || 0.5)),
    cy = Math.min(1, Math.max(0, +(crop && crop.y) || 0.5));
  const vf = [];
  if (f) {
    const ar = `${f[0]}/${f[1]}`;
    vf.push(
      `crop=w='if(gt(iw/ih,${ar}),ih*${ar},iw)':h='if(gt(iw/ih,${ar}),ih,iw/(${ar}))':x='(iw-ow)*${cx}':y='(ih-oh)*${cy}'`,
    );
  }
  vf.push('scale=8:24', 'format=gray');
  const bands = { top: [], middle: [], bottom: [] };
  for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const t = start + (end - start) * k;
    const px = await new Promise((ok) => {
      const p = require('child_process').spawn(tools.ffmpeg, [
        '-v',
        'error',
        '-ss',
        t.toFixed(2),
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        vf.join(','),
        '-f',
        'rawvideo',
        'pipe:1',
      ]);
      const bufs = [];
      p.stdout.on('data', (x) => bufs.push(x));
      p.on('close', () => ok(Buffer.concat(bufs)));
      p.on('error', () => ok(Buffer.alloc(0)));
    });
    if (px.length !== 8 * 24) continue;
    // 24 linhas: alto = 2 a 7, meio = 8 a 15, baixo = 15 a 21 (onde a legenda costuma ficar)
    const row = (a, b) => [...px.slice(a * 8, b * 8)].map((v) => v / 255);
    bands.top.push(...row(2, 7));
    bands.middle.push(...row(8, 15));
    bands.bottom.push(...row(15, 21));
  }
  const st = (l) =>
    l.length
      ? {
          mean: l.reduce((a, b) => a + b, 0) / l.length,
          max: l.slice().sort((a, b) => a - b)[Math.floor(l.length * 0.9)],
        }
      : null;
  return { top: st(bands.top), middle: st(bands.middle), bottom: st(bands.bottom) };
}

async function clipRoutes({ c, d, b, m, parts, method, q, req, res }) {
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'design' && method === 'POST') {
    // direção de arte: o Claude vê 4 quadros do corte (no formato final) e desenha legenda, impacto, efeitos e cor
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    const j = await body(req);
    const words = (Array.isArray(j.words) ? j.words : []).slice(0, 900).map((w) => String(w || '').slice(0, 40));
    const times = (Array.isArray(j.times) ? j.times : [])
      .slice(0, words.length)
      .map((x) => [+(x && x[0]) || 0, +(x && x[1]) || 0]);
    if (times.length !== words.length) return send(res, 400, { error: 'Pedido inválido.' });
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'A IA já está trabalhando neste corte.' });
    aiBusy.add(b + ':' + d);
    try {
      const format = String(j.format || '');
      const start = +j.start >= 0 ? +j.start : 0,
        end = +j.end > start ? +j.end : start + 30;
      // a IA da OpenAI (sem imagens neste fluxo) recebe só o texto
      const images =
        AI.name === 'claude' && m.kind !== 'aud' ? await clipFrames(U(b, m.file), start, end, format, j.crop) : [];
      const light = m.kind !== 'aud' ? await bandLight(U(b, m.file), start, end, format, j.crop) : null;
      // estilos de legenda dos outros cortes desta pregação, para a IA variar (cada corte com a sua identidade)
      const recent = [
        ...new Set(
          (await readJson(U(b, 'clips.json'), []))
            .filter((x) => x.id !== d && x.editor && x.editor.cap && x.editor.cap.on !== false)
            .map((x) => x.editor.cap.style)
            .filter((x) => typeof x === 'string'),
        ),
      ].slice(0, 12);
      return send(
        res,
        200,
        await designEdit({
          ask: AI.ask,
          name: m.name.replace(/\.[^.]+$/, ''),
          words,
          times,
          format,
          images,
          light,
          recent,
          free: !!j.free, // liberdade total: ignora estilos prontos, paletas e preferências
          keep: j.keep && typeof j.keep === 'object' ? j.keep : null, // manter a legenda já aprovada
        }),
      );
    } catch (e) {
      log('erro na direção de arte pela IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'music' && method === 'POST') {
    // música de fundo sugerida pelo Claude, já com as opções do Freesound
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    if (!cfg.freesoundKey) return send(res, 501, { error: 'Falta a chave FREESOUND_API_KEY (veja o README).' });
    const j = await body(req);
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'A IA já está trabalhando neste corte.' });
    aiBusy.add(b + ':' + d);
    try {
      const mood = await musicMood({
        ask: AI.ask,
        name: m.name.replace(/\.[^.]+$/, ''),
        text: (Array.isArray(j.words) ? j.words : []).slice(0, 900).join(' '),
      });
      let items = [],
        error = null;
      try {
        items = await SOM.searchMusic(mood.query);
      } catch (e) {
        error = e.message;
      }
      return send(res, 200, { ...mood, items, error });
    } catch (e) {
      log('erro na música pela IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'broll' && method === 'POST') {
    // imagens de apoio sugeridas pelo Claude, já com as opções do Pexels para cada momento
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    if (!PEXELS.provider()) return send(res, 501, { error: 'Falta a chave do Pixabay ou do Pexels (veja o README).' });
    const j = await body(req);
    const words = (Array.isArray(j.words) ? j.words : []).slice(0, 900).map((w) => String(w || '').slice(0, 40));
    const times = (Array.isArray(j.times) ? j.times : [])
      .slice(0, words.length)
      .map((x) => [+(x && x[0]) || 0, +(x && x[1]) || 0]);
    if (times.length !== words.length) return send(res, 400, { error: 'Pedido inválido.' });
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'A IA já está trabalhando neste corte.' });
    aiBusy.add(b + ':' + d);
    try {
      const format = String(j.format || '');
      const plan = await brollPlan({
        ask: AI.ask,
        name: m.name.replace(/\.[^.]+$/, ''),
        words,
        times,
        format,
        concept: String(j.concept || '').slice(0, 200),
        look: String(j.look || ''),
        avoid: (Array.isArray(j.avoid) ? j.avoid : []).slice(0, 30).map((x) => [+(x && x[0]) || 0, +(x && x[1]) || 0]),
      });
      const orientation =
        format === '9:16' || format === '4:5' ? 'portrait' : format === '1:1' ? 'square' : 'landscape';
      for (const mo of plan.moments) {
        try {
          mo.items = (await PEXELS.search(mo.query, mo.kind, orientation, 'en')).slice(0, 6);
        } catch (e) {
          mo.items = [];
          mo.error = e.message;
        }
      }
      // O Claude VÊ as 4 primeiras opções de cada momento e escolhe a que casa com a frase (ou nenhuma). Antes, ia a
      // primeira do banco, às vezes sem nada a ver com o que estava sendo falado.
      if (AI.name === 'claude' && plan.moments.some((mo) => mo.items.length)) {
        try {
          const ms = [],
            images = [];
          for (const mo of plan.moments) {
            const cands = [];
            for (const it of mo.items.slice(0, 4)) {
              const img = await thumbJpeg(it.thumb);
              if (img) cands.push([it, img]);
            }
            mo.items = [...cands.map((c) => c[0]), ...mo.items.filter((it) => !cands.some((c) => c[0] === it))];
            ms.push({ phrase: words.slice(mo.from, mo.to + 1).join(' '), label: mo.label, n: cands.length });
            images.push(...cands.map((c) => c[1]));
          }
          const picks = await brollPick({ ask: AI.ask, moments: ms, images });
          plan.moments = plan.moments.filter((mo, i) => {
            if (!ms[i].n) return false;
            if (picks[i] < 0) return false; // nenhuma opção serve: sem imagem neste momento
            mo.items = [mo.items[picks[i]], ...mo.items.filter((_, j) => j !== picks[i])];
            mo.checked = true;
            return true;
          });
        } catch (e) {
          log('conferência das imagens de apoio falhou (segue sem ela)', b, d, e.message);
        }
      }
      return send(res, 200, plan);
    } catch (e) {
      log('erro nas imagens de apoio pela IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'impact' && method === 'POST') {
    // edição de impacto sugerida pelo Claude: as palavras vêm do editor (já com o texto editado e o que foi removido)
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    const j = await body(req);
    const words = (Array.isArray(j.words) ? j.words : []).slice(0, 900).map((w) => String(w || '').slice(0, 40));
    const times = (Array.isArray(j.times) ? j.times : [])
      .slice(0, words.length)
      .map((x) => [+(x && x[0]) || 0, +(x && x[1]) || 0]);
    if (times.length !== words.length) return send(res, 400, { error: 'Pedido inválido.' });
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'A IA já está trabalhando neste corte.' });
    aiBusy.add(b + ':' + d);
    try {
      return send(
        res,
        200,
        await impactEdit({
          ask: AI.ask,
          name: m.name.replace(/\.[^.]+$/, ''),
          words,
          times,
          format: String(j.format || ''),
        }),
      );
    } catch (e) {
      log('erro na edição de impacto pela IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'refine' && method === 'POST') {
    // outros títulos ou uma versão mais curta do corte, pela IA
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    const j = await body(req),
      cl = (await readJson(U(b, 'clips.json'), [])).find((x) => x.id === d);
    if (!cl) return send(res, 404, { error: 'Corte não encontrado' });
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'A IA já está trabalhando neste corte.' });
    const lines = splitLines(tr.segments),
      name = m.name.replace(/\.[^.]+$/, '');
    aiBusy.add(b + ':' + d);
    try {
      if (j.mode === 'titles')
        return send(res, 200, {
          titles: await altTitles({
            ask: AI.ask,
            name,
            text: lines
              .filter((l) => l.end > cl.start && l.start < cl.end)
              .map((l) => l.text)
              .join(' '),
            current: cl.title,
          }),
        });
      if (j.mode === 'shorter')
        return send(res, 200, await shortenCut({ ask: AI.ask, name, lines, start: cl.start, end: cl.end }));
      return send(res, 400, { error: 'Pedido inválido.' });
    } catch (e) {
      log('erro no ajuste do corte pela IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'ai' && parts[5] === 'post' && method === 'POST') {
    // título, descrição e hashtags do corte, pelo Claude
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    const cl = (await readJson(U(b, 'clips.json'), [])).find((x) => x.id === d);
    if (!cl) return send(res, 404, { error: 'Corte não encontrado' });
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    if (aiBusy.has(b + ':' + d)) return send(res, 409, { error: 'O texto deste corte já está sendo gerado.' });
    const text = splitLines(tr.segments)
      .filter((l) => l.end > cl.start && l.start < cl.end)
      .map((l) => l.text)
      .join(' ');
    // {only:'youtube'}: gera só o texto do YouTube e mantém a legenda do Instagram que já existe (e foi revisada)
    const only = String((await body(req).catch(() => ({}))).only || '');
    aiBusy.add(b + ':' + d);
    try {
      const fresh = await describeCut({
        ask: AI.ask,
        name: m.name.replace(/\.[^.]+$/, ''),
        text,
        seconds: cl.end - cl.start,
      });
      const post = cleanPost(only === 'youtube' && cl.post ? { ...cl.post, youtube: fresh.youtube } : fresh);
      await withLock('clips:' + b, async () => {
        const l = await readJson(U(b, 'clips.json'), []);
        const t = l.find((x) => x.id === d);
        if (t) {
          t.post = post;
          await writeJson(U(b, 'clips.json'), l);
        }
      });
      return send(res, 200, { post });
    } catch (e) {
      log('erro na IA', b, d, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      aiBusy.delete(b + ':' + d);
    }
  }
  if (c === 'clips' && d && parts[4] === 'drive' && method === 'POST') {
    // envia o corte pronto para a pasta da equipe
    if (!cfg.driveCutsFolder)
      return send(res, 501, { error: 'Pasta da equipe não configurada (DRIVE_CUTS_FOLDER_ID).' });
    const j = await body(req);
    const token = typeof j.token === 'string' && /^[\w.\-]{20,2048}$/.test(j.token) ? j.token : null;
    if (!token) return send(res, 403, { error: 'Entre com o Google para enviar ao Drive.', needsLogin: true });
    const cl = (await readJson(U(b, 'clips.json'), [])).find((x) => x.id === d);
    if (!cl) return send(res, 404, { error: 'Corte não encontrado' });
    if (!cl.render || cl.render.status !== 'done')
      return send(res, 409, { error: 'Exporte o corte antes de enviar ao Drive.' });
    if (driveBusy.has(b))
      return send(res, 409, { error: 'Já há um envio ao Drive em andamento para esta pregação. Aguarde terminar.' });
    driveBusy.add(b);
    const clean = (s, fb) =>
      String(s || '')
        .replace(/[^\p{L}\p{N} _.-]/gu, '')
        .trim()
        .slice(0, 80) || fb;
    const ext = path.extname(cl.render.file),
      file = U(b, 'clips', cl.render.file);
    try {
      const folder = await ensureFolder(token, cfg.driveCutsFolder, clean(m.name.replace(/\.[^.]+$/, ''), 'Culto'));
      // Primeiro o texto e a legenda (pequenos): se o Google recusar, o vídeo não chega a subir pela metade do kit.
      const base = clean(cl.title, 'corte'),
        kit = await clipKit(b, m, cl);
      await uploadFile(token, { folderId: folder, name: `${base} - texto.txt`, filePath: kit.txt, mime: 'text/plain' });
      if (kit.srt)
        await uploadFile(token, {
          folderId: folder,
          name: `${base}.srt`,
          filePath: kit.srt,
          mime: 'application/x-subrip',
        });
      const up = await uploadFile(token, {
        folderId: folder,
        name: base + ext,
        filePath: file,
        mime: mime[ext] || 'application/octet-stream',
      });
      const drive = { link: up.webViewLink, at: Date.now(), srt: !!kit.srt };
      await withLock('clips:' + b, async () => {
        const l = await readJson(U(b, 'clips.json'), []);
        const t = l.find((x) => x.id === d);
        if (t) {
          t.drive = drive;
          delete t.driveError;
          await writeJson(U(b, 'clips.json'), l);
        }
      });
      return send(res, 200, { webViewLink: up.webViewLink, drive });
    } catch (e) {
      log('erro ao enviar ao Drive', b, d, e.message, e.reason || '', e.detail || '');
      // O motivo fica guardado no corte: aparece no cartão e dá para conferir depois, sem depender do aviso na tela.
      const driveError = {
        msg: String(e.message || '').slice(0, 400),
        google: [e.status, e.reason, e.detail].filter(Boolean).join(' | ').slice(0, 400),
        at: Date.now(),
      };
      await withLock('clips:' + b, async () => {
        const l = await readJson(U(b, 'clips.json'), []);
        const t = l.find((x) => x.id === d);
        if (t) {
          t.driveError = driveError;
          await writeJson(U(b, 'clips.json'), l);
        }
      }).catch(() => {});
      return send(res, e.status === 401 ? 403 : e.status || 502, {
        error: e.message,
        needsLogin: !!e.needsLogin,
        wrongAccount: !!e.wrongAccount,
      });
    } finally {
      driveBusy.delete(b);
    }
  }
  if (c === 'clips') {
    await withLock('clips:' + b, async () => {
      let clips = await readJson(U(b, 'clips.json'), []);
      if (!d && method === 'GET') {
        // exportação em andamento: na fila ou a porcentagem. "Renderizando" sem nada rodando é sobra de um Studio
        // fechado no meio da exportação: volta para "não exportado", para dar para exportar de novo.
        let stale = false;
        for (const k of clips)
          if (k.render && k.render.status === 'rendering') {
            const key = `${b}:${k.id}`;
            if (renders.has(key)) k.render.progress = renders.get(key).progress || 0;
            else if (waiting.has(key)) k.render.queued = true;
            else {
              k.render = null;
              stale = true;
            }
          }
        if (stale)
          await writeJson(
            U(b, 'clips.json'),
            clips.map(({ render, ...k }) =>
              render && (render.queued || 'progress' in render)
                ? { ...k, render: { status: 'rendering' } }
                : { ...k, render },
            ),
          );
        return send(res, 200, clips);
      }
      if (!d && method === 'POST') {
        const j = await body(req);
        const dur = m.duration || 0;
        const st = Math.max(0, +j.start || 0),
          en = Math.min(dur || 1e9, +j.end || 0);
        if (!(en - st >= 3)) return send(res, 400, { error: 'Corte precisa ter ao menos 3 segundos.' });
        const cl = manualClip(j.title, st, en);
        clips.push(cl);
        await writeJson(U(b, 'clips.json'), clips);
        return send(res, 201, cl);
      }
      if (d === 'bulk' && !parts[4] && method === 'POST') {
        // lista de minutagens colada (ex.: sugestões do Claude)
        const j = await body(req);
        const r = parseCutList(j.text, m.duration || 0);
        const created = r.cuts.map((c) => manualClip(c.title, c.start, c.end));
        if (created.length) {
          clips.push(...created);
          await writeJson(U(b, 'clips.json'), clips);
        }
        return send(res, 201, { created, rejected: r.rejected, adjusted: r.adjusted });
      }
      const cl = clips.find((x) => x.id === d);
      if (!cl) return send(res, 404, { error: 'Corte não encontrado' });
      if (!parts[4] && method === 'PATCH') {
        const j = await body(req);
        for (const k of ['fav', 'hid']) if (typeof j[k] === 'boolean') cl[k] = j[k];
        if (typeof j.title === 'string' && j.title.trim()) cl.title = j.title.trim().slice(0, 120);
        if (+j.start >= 0 && +j.end > +j.start) {
          cl.start = +j.start;
          cl.end = +j.end;
          cl.render = null;
          delete cl.drive;
          delete cl.post;
          if (cl.editor) {
            delete cl.editor.start;
            delete cl.editor.end;
            cl.editor.removed = [];
          }
        }
        // Edição salva do corte (formato, legenda, velocidade, trechos removidos...): o editor reabre do jeito que ficou.
        // Edição diferente da anterior: a exportação antiga deixa de valer (o próximo download sai com a edição nova).
        const sameEdit = (x, y) => {
          const f = (o) => JSON.stringify({ ...(o || {}), at: 0 });
          return f(x) === f(y);
        };
        if (j.editor === null) delete cl.editor;
        else if (
          j.editor &&
          typeof j.editor === 'object' &&
          !Array.isArray(j.editor) &&
          JSON.stringify(j.editor).length <= 400000
        ) {
          if (!sameEdit(cl.editor, j.editor) && !(cl.render && cl.render.status === 'rendering')) {
            cl.render = null;
            delete cl.drive;
          }
          cl.editor = { ...j.editor, at: Date.now() };
        }
        if (j.post && typeof j.post === 'object') cl.post = cleanPost(j.post);
        await writeJson(U(b, 'clips.json'), clips);
        return send(res, 200, cl);
      }
      if (!parts[4] && method === 'DELETE') {
        // excluir o corte: para a exportação em andamento e apaga os arquivos dele (vídeo, legenda, temporários)
        const stt = renders.get(`${b}:${d}`);
        if (stt) {
          stt.cancelled = true;
          try {
            stt.proc && stt.proc.kill();
          } catch {
            /* ok */
          }
        }
        await writeJson(
          U(b, 'clips.json'),
          clips.filter((x) => x.id !== d),
        );
        const files = await fsp.readdir(U(b, 'clips')).catch(() => []);
        for (const f of files)
          if (f.startsWith(d + '.') || f.startsWith(d + '-'))
            await fsp.rm(U(b, 'clips', f), { recursive: true, force: true }).catch(() => {});
        await SHARES.unshare(b, d); // o link público do corte deixa de abrir
        return send(res, 200, { ok: true });
      }
      // "Compartilhar": link público só deste corte (/v/<código>), sem login. O corte precisa estar exportado.
      // Com BLOB_READ_WRITE_TOKEN o link é o da Vercel (CLOUD_SHARE_URL); sem ela, o do próprio Studio.
      if (parts[4] === 'share') {
        if (method === 'GET') return send(res, 200, { token: await SHARES.tokenOf(b, d) });
        if (method === 'DELETE') {
          await SHARES.unshare(b, d);
          return send(res, 200, { ok: true });
        }
        if (method === 'POST') {
          if (!cl.render || cl.render.status !== 'done')
            return send(res, 409, { error: 'Exporte o corte antes de compartilhar (botão Baixar corte).' });
          const token = await SHARES.share(b, d);
          if (!cfg.blobToken) return send(res, 200, { token, path: '/v/' + token });
          // com a chave da Vercel: o corte vai para a internet e o link abre mesmo com este computador desligado.
          // Só envia de novo se o vídeo exportado ou o título mudaram desde o último envio.
          const file = U(b, 'clips', cl.render.file);
          const st = await fsp.stat(file).catch(() => null);
          if (!st) return send(res, 409, { error: 'O vídeo exportado deste corte sumiu. Exporte de novo.' });
          const info = {
            title: cl.title || 'Corte',
            vertical: !!cl.render.vertical || cl.render.format === '9:16',
            format: cl.render.format || null,
            seconds: cl.render.seconds || null,
          };
          const stamp = [cl.render.file, st.size, Math.round(st.mtimeMs), info.title].join('|');
          const sh = await SHARES.find(token);
          if (!(sh && sh.cloud && sh.cloud.stamp === stamp)) {
            try {
              const up = await CLOUD.publish(token, file, info);
              // A ficha do link fica até 1 min em cache na Vercel: quem abre o link logo depois ainda recebe o endereço
              // do vídeo anterior. Por isso o anterior fica guardado até o próximo envio (antes era apagado na hora e o
              // link mostrava "não dá para tocar" por até 1 min); sai da Vercel o de dois envios atrás.
              const old = sh && sh.cloud ? [sh.cloud.prevVideo].filter((u) => u && u !== up.video) : [];
              if (old.length) await CLOUD.remove(old);
              const prevVideo = sh && sh.cloud && sh.cloud.video && sh.cloud.video !== up.video ? sh.cloud.video : null;
              await SHARES.setCloud(token, { ...up, prevVideo, stamp });
            } catch (e) {
              log('compartilhar na Vercel:', e.message);
              return send(res, 502, { error: 'Não deu para enviar o corte para a internet: ' + e.message + '.' });
            }
          }
          return send(res, 200, { token, url: cfg.cloudShareUrl + '/v/' + token, cloud: true });
        }
      }
      // Prévia sem a música de fundo ("Deixar só a voz"): separa a voz do trecho do corte (com 3 s de folga dos dois
      // lados, para ajustar começo/fim e sincronia sem separar de novo) em segundo plano; o editor pergunta de novo
      // até ficar pronto e toca esse arquivo no lugar do som original. A exportação reaproveita o mesmo arquivo.
      if (parts[4] === 'voice' && !parts[5] && method === 'POST') {
        if (!tools.demucs) return send(res, 501, { error: 'A remoção de música não está instalada neste computador.' });
        if (isGone(m)) return send(res, 410, { error: 'A pregação saiu deste computador para liberar espaço.' });
        const j = await body(req);
        const dur0 = m.duration || 1e9;
        const st0 = Math.max(0, Math.min(dur0, +j.start >= 0 ? +j.start : cl.start));
        const en0 = Math.max(st0 + 1, Math.min(dur0, +j.end > 0 ? +j.end : cl.end));
        if (en0 - st0 > 20 * 60) return send(res, 400, { error: 'Trecho longo demais para separar a voz (até 20 min).' });
        const ready = await VSEP.covering(b, st0, en0);
        if (ready) return send(res, 200, { status: 'done', url: `/api/uploads/${b}/clips/${d}/voice/${ready.name}`, a: ready.a, b: ready.b });
        const key = `${b}:${d}`;
        if (voiceErr.has(key) && !j.retry) {
          const e = voiceErr.get(key);
          voiceErr.delete(key);
          return send(res, 500, { status: 'error', error: e });
        }
        if (!VSEP.working(b, st0, en0)) {
          const a = Math.max(0, st0 - 3),
            z = Math.min(dur0, en0 + 3);
          voiceErr.delete(key);
          VSEP.separate(b, U(b, m.file), a, z).catch((e) => {
            voiceErr.set(key, e.message);
            log('prévia da voz falhou', b, e.message);
          });
        }
        return send(res, 202, { status: 'working' });
      }
      if (parts[4] === 'voice' && parts[5] && method === 'GET') {
        if (!VSEP.okName(parts[5])) return send(res, 404, { error: 'Arquivo não encontrado.' });
        const f = path.join(VSEP.vdir(b), parts[5]);
        try {
          await fsp.access(f);
        } catch {
          return send(res, 404, { error: 'Arquivo não encontrado.' });
        }
        return serveFile(req, res, f, 'audio/wav');
      }
      if (parts[4] === 'render' && parts[5] === 'cancel' && method === 'POST') {
        const stt = renders.get(`${b}:${d}`);
        if (stt) {
          stt.cancelled = true;
          try {
            stt.proc && stt.proc.kill();
          } catch {
            /* ok */
          }
        }
        return send(res, 200, { ok: true });
      }
      if (parts[4] === 'render' && method === 'POST') {
        if (!tools.ffmpeg) return send(res, 501, { error: 'ffmpeg indisponível.' });
        if (m.refetching || isGone(m))
          return send(res, 410, {
            error: 'A pregação saiu deste computador para liberar espaço. Abra o envio e clique em "Baixar de novo".',
            originalGone: true,
            canRefetch: canRefetch(m),
          });
        touchUsed(b, true);
        const j = await body(req);
        cl.render = { status: 'rendering' };
        delete cl.drive;
        await writeJson(U(b, 'clips.json'), clips);
        waiting.add(`${b}:${d}`);
        enqueue(() => renderClip(b, d, j));
        return send(res, 202, cl);
      }
      if (parts[4] === 'file' && method === 'GET') {
        if (!cl.render || cl.render.status !== 'done') return send(res, 404, { error: 'Corte ainda não renderizado.' });
        cl.downloaded = true;
        await writeJson(U(b, 'clips.json'), clips);
        return serveFile(
          req,
          res,
          U(b, 'clips', cl.render.file),
          mime[path.extname(cl.render.file)],
          `${(cl.title || 'corte').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60) || 'corte'}${path.extname(cl.render.file)}`,
        );
      }

      if (!res.writableEnded) send(res, 404, { error: 'Rota não encontrada' });
    });
    return;
  }
  if (c === 'ai' && d === 'cuts' && method === 'POST') {
    // sugestões de corte pelo Claude, só para quem tem a chave
    if (!AI) return send(res, 501, { error: 'Os recursos de IA não estão ativos neste computador.' });
    if (aiBusy.has(b)) return send(res, 409, { error: 'Já há uma análise com IA em andamento para esta pregação.' });
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    const j = await body(req);
    aiBusy.add(b);
    try {
      const cuts = await suggestCuts({
        ask: AI.ask,
        name: m.name,
        lines: splitLines(tr.segments),
        duration: m.duration || 0,
        count: j.count,
      });
      const created = toAutoClips(cuts, 'i'); // vão para a aba Automáticos; a aba Manuais é só do que a pessoa cria
      if (created.length)
        await withLock('clips:' + b, async () => {
          const l = await readJson(U(b, 'clips.json'), []);
          await writeJson(U(b, 'clips.json'), [...l, ...created]);
        });
      log('IA sugeriu cortes', b, created.length);
      return send(res, 201, { created });
    } catch (e) {
      log('erro na IA', b, e.message);
      return send(res, e.status === 401 ? 502 : e.status || 502, { error: e.message });
    } finally {
      // 401 da API do Claude não pode derrubar a sessão do app
      aiBusy.delete(b);
    }
  }
  if (c === 'claude' && method === 'GET') {
    // transcrição em linhas curtas, pronta para colar no Claude
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    return send(res, 200, { text: buildPrompt(m.name, splitLines(tr.segments)) });
  }
  if (c === 'words' && method === 'GET') {
    // palavras (com tempo) de um trecho, para a prévia da legenda
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    const st0 = Math.max(0, +q.get('start') || 0),
      ws0 = clipWords(tr, { start: st0, end: +q.get('end') || 1e9 });
    return send(
      res,
      200,
      q.get('abs') ? ws0.map((w) => ({ ...w, s: +(w.s + st0).toFixed(3), e: +(w.e + st0).toFixed(3) })) : ws0,
    );
  }
  if (c === 'reanalyze' && method === 'POST') {
    const tr = await readJson(U(b, 'transcript.json'), null);
    if (!tr) return send(res, 409, { error: 'Sem transcrição.' });
    enqueue(async () => {
      const an = await analyze(cfg, tr, log);
      await writeJson(U(b, 'analysis.json'), an);
      const fresh = await autoClips(b, tr, an);
      await withLock('clips:' + b, async () => {
        const old = await readJson(U(b, 'clips.json'), []);
        await writeJson(U(b, 'clips.json'), [...fresh, ...old.filter((x) => x.manual || x.versionOf)]);
      });
    });
    return send(res, 202, { ok: true });
  }
  return NEXT;
}

module.exports = { clipRoutes };
