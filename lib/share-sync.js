/* INVB Studio — envia o vídeo exportado de um corte para o link público na Vercel.
   Usado pelo botão "Compartilhar" e, sozinho, ao fim de cada exportação: se o corte já tem link, o link passa a
   mostrar o vídeo novo sem precisar clicar em Compartilhar de novo. */
const fsp = require('fs').promises;
const { U, cfg } = require('./config');
const { readJson, log } = require('./store');
const SHARES = require('./shares');
const CLOUD = require('./cloud-share');

/** Envia (se mudou desde o último envio) o vídeo exportado do corte para o link `token`. Devolve true se enviou. */
async function publish(token, b, cl) {
  const file = U(b, 'clips', cl.render.file);
  const st = await fsp.stat(file).catch(() => null);
  if (!st) throw Object.assign(new Error('O vídeo exportado deste corte sumiu. Exporte de novo.'), { status: 409 });
  const info = {
    title: cl.title || 'Corte',
    vertical: !!cl.render.vertical || cl.render.format === '9:16',
    format: cl.render.format || null,
    seconds: cl.render.seconds || null,
  };
  // Só envia de novo se o vídeo exportado ou o título mudaram desde o último envio.
  const stamp = [cl.render.file, st.size, Math.round(st.mtimeMs), info.title].join('|');
  const sh = await SHARES.find(token);
  if (sh && sh.cloud && sh.cloud.stamp === stamp) return false;
  const up = await CLOUD.publish(token, file, info);
  // A ficha do link fica até 1 min em cache na Vercel: quem abre o link logo depois ainda recebe o endereço
  // do vídeo anterior. Por isso o anterior fica guardado até o próximo envio (antes era apagado na hora e o
  // link mostrava "não dá para tocar" por até 1 min); sai da Vercel o de dois envios atrás.
  const old = sh && sh.cloud ? [sh.cloud.prevVideo].filter((u) => u && u !== up.video) : [];
  if (old.length) await CLOUD.remove(old);
  const prevVideo = sh && sh.cloud && sh.cloud.video && sh.cloud.video !== up.video ? sh.cloud.video : null;
  await SHARES.setCloud(token, { ...up, prevVideo, stamp });
  return true;
}

/** Depois de exportar: se o corte já tem link público na Vercel, manda o vídeo novo para ele. */
async function refreshAfterRender(b, d) {
  if (!cfg.blobToken) return false;
  const token = await SHARES.tokenOf(b, d);
  if (!token) return false;
  const sh = await SHARES.find(token);
  if (!sh || !sh.cloud) return false; // link só local (sem Vercel): ele já serve o arquivo novo
  const clips = await readJson(U(b, 'clips.json'), []);
  const cl = clips.find((x) => x.id === d);
  if (!cl || !cl.render || cl.render.status !== 'done' || cl.render.audio) return false;
  try {
    const sent = await publish(token, b, cl);
    if (sent) log('link do corte atualizado com a exportação nova', b, d);
    return sent;
  } catch (e) {
    log('atualizar link do corte:', e.message);
    return false;
  }
}

module.exports = { publish, refreshAfterRender };
