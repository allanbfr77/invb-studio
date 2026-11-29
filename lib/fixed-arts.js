// Artes fixas: imagens (PNG transparente, do tamanho do vídeo) que entram em TODO corte exportado — a logo da igreja,
// uma moldura, um selo. A equipe importa quantas quiser e liga/desliga cada uma; a logo Nova Vida Botafogo vem junto
// com o app (public/img/arte-logo-igreja.png), salva na lista e desligada. A lista fica em data/fixed-arts.json; as imagens
// importadas ficam na biblioteca (data/library), marcadas como kind "fixed" (não aparecem na Mídia).
const path = require('path');
const { cfg, LIB } = require('./config');
const { readJson, writeJson } = require('./store');

const FILE = () => path.join(cfg.dataDir, 'fixed-arts.json');
const BUILTIN = {
  id: 'logo-igreja',
  name: 'Logo Nova Vida Botafogo',
  builtin: true,
  on: false, // salva na lista, mas desligada: a equipe liga quando quiser (pedido da equipe)
  file: path.join(__dirname, '..', 'public', 'img', 'arte-logo-igreja.png'),
  url: '/img/arte-logo-igreja.png',
};

/** A lista (a logo da igreja primeiro), com o caminho do arquivo e o endereço para a prévia. */
async function list() {
  const saved = await readJson(FILE(), []);
  const lib = await readJson(LIB('index.json'), []);
  const b = saved.find((x) => x.id === BUILTIN.id);
  const out = [{ ...BUILTIN, on: b ? b.on === true : BUILTIN.on }];
  for (const x of saved) {
    if (x.id === BUILTIN.id) continue;
    const it = lib.find((l) => l.id === x.imgId);
    if (!it) continue;
    out.push({
      id: x.id,
      name: x.name,
      on: x.on !== false,
      imgId: x.imgId,
      file: LIB(it.id + it.ext),
      url: `/api/library/${it.id}/file`,
    });
  }
  return out;
}
const save = (items) =>
  writeJson(
    FILE(),
    items.map(({ id, name, on, imgId, builtin }) => (builtin ? { id, on } : { id, name, on, imgId })),
  );
/** As que entram neste corte: as ligadas para todo corte (se o corte não tirou) e as escolhidas só para ele. */
const forCut = async (all = true, ids = []) => (await list()).filter((x) => (all && x.on) || ids.includes(x.id));
const active = () => forCut(true, []);
const pub = ({ file, ...x }) => x;

module.exports = { list, save, active, forCut, pub, BUILTIN };
