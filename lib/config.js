// Configuração: lê o .env e o pessoal.env, as chaves, os serviços de transcrição e de IA, e a versão do app.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { pickProvider } = require('./ai');

const ROOT = path.join(__dirname, '..'); // pasta do projeto
// Versão do app neste computador: o código e a data da última atualização (git); sem git, a versão do package.json.
const VERSION = (() => {
  // commit e quando ele foi feito (data e hora): mudam sozinhos a cada atualização do app
  const v = { name: 'v' + require('../package.json').version, commit: '', date: '', at: '' };
  try {
    const o = execFileSync('git', ['log', '-1', '--format=%h|%cs|%cI'], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 4000,
      windowsHide: true,
    })
      .toString()
      .trim()
      .split('|');
    if (/^[0-9a-f]{6,12}$/.test(o[0] || '')) {
      v.commit = o[0];
      v.date = o[1] || '';
      v.at = o[2] || '';
    }
  } catch {
    /* pasta baixada em ZIP ou sem git: fica a versão do package.json */
  }
  return v;
})();

/* ---------- Configuração (.env opcional) ----------
   install/pessoal.env é a configuração só deste computador (ex.: a chave do Claude). Ela nunca é copiada
   nem compartilhada com a equipe, e vale sobre o .env, que vem do equipe.env de todos. */
// install/equipe.env também é lido direto (por último): assim uma chave nova nele vale mesmo quando o Studio é aberto
// sem o arquivo de início (que é quem copia o equipe.env para o .env).
for (const envFile of [
  path.join(ROOT, 'install', 'pessoal.env'),
  path.join(ROOT, '.env'),
  path.join(ROOT, 'install', 'equipe.env'),
])
  try {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined)
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* sem .env */
  }
const E = process.env;
const cfg = {
  port: +E.PORT || 4321,
  host: E.HOST || (E.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
  secureCookies: E.COOKIE_SECURE === '1',
  trustProxy: E.TRUST_PROXY === '1',
  dataDir: path.resolve(E.DATA_DIR || path.join(ROOT, 'data')),
  // Endereço público do Studio (ex.: um túnel da Cloudflare), usado nos links de "Compartilhar" de um corte.
  publicUrl: String(E.PUBLIC_URL || '').replace(/\/+$/, ''),
  // Link de "Compartilhar" na internet (Vercel): chave do Blob e endereço da página do link (pasta vercel/).
  blobToken: /^vercel_blob_rw_[A-Za-z0-9]+_/.test(E.BLOB_READ_WRITE_TOKEN || '') ? E.BLOB_READ_WRITE_TOKEN : '',
  blobApi: String(E.VERCEL_BLOB_API_URL || 'https://vercel.com/api/blob').replace(/\/+$/, ''),
  cloudShareUrl: String(E.CLOUD_SHARE_URL || 'https://nv-cortes.vercel.app').replace(/\/+$/, ''),
  // Editor avançado: arquivos exportados do invb-editor (build:studio). INVB_EDITOR_DIR só existe para os testes.
  editorDir: path.resolve(E.INVB_EDITOR_DIR || path.join(ROOT, 'public', 'editor-avancado')),
  python: E.PYTHON || 'python',
  ffmpeg: E.FFMPEG_PATH || '',
  ytdlp: E.YTDLP_PATH || '',
  whisperModel: E.WHISPER_MODEL || 'small',
  whisperDevice: E.WHISPER_DEVICE || 'cpu',
  // Modelo da versão MLX (Mac com chip M): o large-v3-turbo é preciso e, na GPU do chip, rápido.
  whisperMlxModel: E.WHISPER_MLX_MODEL || 'mlx-community/whisper-large-v3-turbo',
  language: E.TRANSCRIBE_LANGUAGE || 'pt', // português por padrão; TRANSCRIBE_LANGUAGE=auto deixa o serviço adivinhar o idioma
  provider: (E.TRANSCRIBE_PROVIDER || (E.GROQ_API_KEY ? 'groq' : 'openai')).toLowerCase(),
  openaiKey: E.OPENAI_API_KEY || '',
  // Qual IA usar quando houver as duas chaves: 'claude' (padrão) ou 'openai'. 'off' desliga a IA neste computador.
  aiProvider: (E.AI_PROVIDER || '').toLowerCase(),
  openaiBase: (E.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  openaiModel: E.OPENAI_MODEL || 'gpt-4o-mini',
  openaiTranscribeModel: E.OPENAI_TRANSCRIBE_MODEL || 'whisper-1',
  googleClientId: E.GOOGLE_CLIENT_ID || '',
  // Recursos de IA com o Claude: só aparecem em quem tem esta chave (na configuração pessoal).
  anthropicKey: E.ANTHROPIC_API_KEY || '',
  // Editor avançado: busca de efeitos sonoros (aba Sons). Chave em https://freesound.org/apiv2/apply
  freesoundKey: E.FREESOUND_API_KEY || '',
  // Editor do corte, gaveta Apoio: fotos e vídeos grátis do Pexels. Chave em https://www.pexels.com/api/
  pexelsKey: String(E.PEXELS_API_KEY || '').trim(),
  pexelsApi: String(E.PEXELS_API_URL || 'https://api.pexels.com').replace(/\/+$/, ''), // outro endereço só nos testes
  // ou do Pixabay (vale quando não há a do Pexels). Chave em https://pixabay.com/api/docs/ depois de entrar na conta
  pixabayKey: String(E.PIXABAY_API_KEY || '').trim(),
  pixabayApi: String(E.PIXABAY_API_URL || 'https://pixabay.com').replace(/\/+$/, ''),
  // Pasta compartilhada do Drive onde os cortes prontos ficam disponíveis para a equipe editar.
  driveCutsFolder: /^[\w-]{10,}$/.test(E.DRIVE_CUTS_FOLDER_ID || '') ? E.DRIVE_CUTS_FOLDER_ID : '',
  // Fica salvo só o link: o vídeo original sai do computador depois de N dias sem uso (negativo desliga a limpeza).
  keepOriginalMs:
    (E.KEEP_ORIGINAL_DAYS === undefined || E.KEEP_ORIGINAL_DAYS === '' || isNaN(+E.KEEP_ORIGINAL_DAYS)
      ? 7
      : +E.KEEP_ORIGINAL_DAYS) * 86400000,
  maxUploadBytes: (+E.MAX_UPLOAD_GB || 4) * 1024 ** 3,
};
/* Chaves da Groq: a principal (GROQ_API_KEY) e reservas (GROQ_API_KEY_RESERVA, GROQ_API_KEY_RESERVA_2...).
   Quando uma bate no limite (429), o app passa para a próxima na hora, sem esperar o limite voltar. */
const groqKeys = () => {
  const ks = [E.GROQ_API_KEY];
  for (const k of Object.keys(E).sort()) if (/^GROQ_API_KEY_RESERVA(_\d+)?$/.test(k)) ks.push(E[k]);
  return [...new Set(ks.map((k) => (k || '').trim()).filter(Boolean))];
};
let groqIdx = 0;
const groqKey = () => {
  const ks = groqKeys();
  return ks.length ? ks[groqIdx % ks.length] : '';
};
/** Passa para a próxima chave da Groq. Devolve false se não houver outra. */
const nextGroqKey = () => {
  const n = groqKeys().length;
  if (n < 2) return false;
  groqIdx = (groqIdx + 1) % n;
  return true;
};
// Transcrição na nuvem: Groq (Whisper, camada gratuita) ou OpenAI. Ambas usam a mesma API.
const cloud = (p = cfg.provider) =>
  p === 'groq'
    ? {
        name: 'Groq',
        base: E.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
        key: groqKey(),
        keys: groqKeys().length,
        // large-v3 (completo) erra menos que o turbo, principalmente nomes e palavras da Bíblia; custa um pouco mais
        model: E.GROQ_WHISPER_MODEL || 'whisper-large-v3',
      }
    : { name: 'OpenAI', base: cfg.openaiBase, key: cfg.openaiKey, model: cfg.openaiTranscribeModel };
const isCloud = (p = cfg.provider) => p === 'groq' || p === 'openai';
/* A tela alterna entre Local (faster-whisper neste computador) e a nuvem (Groq, ou OpenAI se for a configurada).
   A escolha fica em data/settings.json e vale sobre o TRANSCRIBE_PROVIDER do .env. */
const cloudId = isCloud() ? cfg.provider : groqKeys().length || !cfg.openaiKey ? 'groq' : 'openai';
const settingsFile = () => path.join(cfg.dataDir, 'settings.json');
const transcribers = () => [
  {
    id: 'local',
    name: 'Local',
    ok: !!tools.whisper,
    model: tools.whisperEngine === 'mlx' ? `${cfg.whisperMlxModel.split('/').pop()} (chip do Mac)` : cfg.whisperModel,
    why: tools.whisper
      ? null
      : 'Transcrição local não instalada neste computador (faster-whisper, ou mlx-whisper no Mac com chip M).',
  },
  {
    id: cloudId,
    name: cloud(cloudId).name,
    ok: !!cloud(cloudId).key,
    model: cloud(cloudId).model,
    why: cloud(cloudId).key ? null : (cloudId === 'groq' ? 'GROQ_API_KEY' : 'OPENAI_API_KEY') + ' não configurada.',
  },
];
/* IA dos recursos inteligentes (cortes, texto do corte, capítulos e emoções): Claude ou OpenAI, a que tiver chave.
   Cuidado com quem usa a chave da OpenAI só para transcrever: ali a IA não liga sozinha (seria um gasto novo sem
   ninguém pedir). Para ligar nesse caso, defina AI_PROVIDER=openai. */
const openaiForAI =
  cfg.openaiKey && (cfg.provider !== 'openai' || cfg.aiProvider === 'openai' || E.ANALYSIS_LLM === '1');
const AI = cfg.aiProvider === 'off' ? null : pickProvider({ ...cfg, openaiKey: openaiForAI ? cfg.openaiKey : '' });
// Capítulos e emoções pela IA custam uma chamada a mais por pregação; AI_ANALYSIS=0 deixa só os cortes e o texto.
if (AI && E.AI_ANALYSIS !== '0') {
  cfg.aiAsk = AI.ask;
  cfg.aiLabel = AI.label;
}
const LIB = (...p) => path.join(cfg.dataDir, 'library', ...p);
const IMG_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
/* Corpo cru de um envio, até `max` bytes. Passou do limite: recusa com 413 e continua lendo (jogando fora) o resto,
   em vez de derrubar a conexão. Derrubar faz o Safari mostrar só "Load failed", sem a mensagem do servidor. */
const rawBody = (req, max) =>
  new Promise((ok, bad) => {
    let n = 0,
      over = false;
    const c = [];
    const tooBig = () => {
      over = true;
      c.length = 0;
      const mb = Math.round(max / 1048576);
      bad(Object.assign(new Error(`Arquivo grande demais (máx. ${mb} MB).`), { status: 413 }));
    };
    // o navegador diz o tamanho antes de mandar: já recusa sem esperar o arquivo inteiro
    if (+req.headers['content-length'] > max) tooBig();
    req.on('data', (d) => {
      if (over) return;
      n += d.length;
      if (n > max) tooBig();
      else c.push(d);
    });
    req.on('end', () => !over && ok(Buffer.concat(c)));
    req.on('error', bad);
  });
const sniffImage = (b) =>
  b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    ? '.png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? '.jpg'
      : b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP'
        ? '.webp'
        : null;
const LANGS = {
  Inglês: 'English',
  Espanhol: 'Spanish',
  Francês: 'French',
  Alemão: 'German',
  Italiano: 'Italian',
  Japonês: 'Japanese',
  Coreano: 'Korean',
  Chinês: 'Chinese (Simplified)',
  Russo: 'Russian',
  Português: 'Brazilian Portuguese',
};
async function groqChat(messages) {
  if (!groqKeys().length)
    throw Object.assign(new Error('A tradução precisa de um modelo de linguagem: defina GROQ_API_KEY.'), {
      status: 501,
    });
  let r;
  for (let tries = 0; ; tries++) {
    r = await fetch(`${E.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${groqKey()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: E.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b', temperature: 0.2, messages }),
    });
    // chave no limite: tenta com a reserva antes de desistir
    if (r.status === 429 && tries < groqKeys().length - 1 && nextGroqKey()) continue;
    break;
  }
  if (!r.ok) throw Object.assign(new Error(`Groq ${r.status}: ${(await r.text()).slice(0, 160)}`), { status: 502 });
  const j = await r.json();
  if (j.usage)
    await require('./usage').add({
      api: 'groq',
      model: E.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b',
      feature: 'traducao',
      inTok: j.usage.prompt_tokens,
      outTok: j.usage.completion_tokens,
    });
  return j.choices[0].message.content;
}
const U = (...p) => path.join(cfg.dataDir, 'uploads', ...p);
const gb = (n) => (n / 1024 ** 3).toFixed(n < 1024 ** 3 / 10 ? 3 : 1).replace('.', ',') + ' GB';
/** Mensagem de arquivo acima do limite: diz o tamanho (quando conhecido), o limite e onde aumentar. */
const tooBig = (size) =>
  `Arquivo grande demais${size ? ' (' + gb(size) + ')' : ''}: o limite atual é de ${gb(cfg.maxUploadBytes)}. Para aumentar, defina MAX_UPLOAD_GB no arquivo de configuração (equipe.env) e abra o app de novo.`;
const manualClip = (title, start, end) => ({
  id: 'm' + crypto.randomBytes(6).toString('hex'),
  title: String(title || 'Corte manual').slice(0, 120),
  description: 'Corte criado manualmente.',
  tags: ['Manual'],
  score: 0,
  type: 'Manual',
  start,
  end,
  emotion: null,
  fav: false,
  hid: false,
  manual: true,
  downloaded: false,
  render: null,
});
const tools = { ffmpeg: null, whisper: false, ytdlp: null, checked: false };

module.exports = {
  VERSION,
  ROOT,
  E,
  cfg,
  cloud,
  isCloud,
  cloudId,
  settingsFile,
  transcribers,
  AI,
  LIB,
  IMG_EXT,
  rawBody,
  sniffImage,
  LANGS,
  groqChat,
  groqKeys,
  nextGroqKey,
  U,
  tooBig,
  manualClip,
  tools,
};
