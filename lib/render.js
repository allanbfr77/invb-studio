// Exportar um corte com o ffmpeg: formato, legenda queimada, velocidade, trechos removidos, sincronia e remoção de música.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { cleanSpeed, atempo, cleanShift } = require('./speed');
const { cleanVoice } = require('./voice');
const { cues, toSrt, kitText } = require('./kit');
const { LIB, U, tools } = require('./config');
const FIXED = require('./fixed-arts');
const VIDS = require('./user-videos');
const VSEP = require('./voice-sep');
const { readJson, withLock, writeJson, run, getMeta, log } = require('./store');

/* ---------- Cortes (ffmpeg) ---------- */
const srtT = (s) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    x = Math.floor(s % 60),
    ms = Math.round((s % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};
function srtFor(tr, a, b) {
  const lines = [];
  let n = 1;
  for (const s of tr.segments) {
    if (s.end <= a || s.start >= b) continue;
    const st = Math.max(s.start, a) - a,
      en = Math.min(s.end, b) - a;
    lines.push(`${n++}\n${srtT(st)} --> ${srtT(Math.max(en, st + 0.4))}\n${s.text}\n`);
  }
  return lines.join('\n');
}
const FORMATS = { orig: null, '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const CS = require('../public/caption-styles.js');
const FONTS = require('./fonts');
const PEXELS = require('./pexels');
const SOM = require('./audio-lib');
// Pasta das fontes para o filtro de legenda do ffmpeg, a partir da pasta onde ele roda. O caminho relativo não tem
// ":" (que no filtro separa opções); se não der para ser relativo (outro disco no Windows), vai o absoluto escapado.
const fontsArg = (cwd, fdir) => {
  const rel = path.relative(cwd, fdir).replace(/\\/g, '/');
  return /[:,;[\]']/.test(rel) ? `'${fdir.replace(/\\/g, '/').replace(/'/g, '')}'` : rel;
};
const hex2ass = (hex, alpha = 0) => {
  const h = String(hex).replace('#', '');
  const r = h.slice(0, 2),
    g = h.slice(2, 4),
    b = h.slice(4, 6);
  return `&H${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}${b}${g}${r}`.toUpperCase();
};
const tag6 = (hex) => {
  const h = String(hex).replace('#', '');
  return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase();
};
const assT = (t) => {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    x = Math.floor(t % 60),
    cs = Math.floor((t % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
const assEsc = (t) =>
  String(t)
    .replace(/[{}\\]/g, '')
    .replace(/\r?\n/g, ' ');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FPS = 30; // quadros por segundo do vídeo exportado (velocidade, emendas e vídeos da equipe saem nesse compasso)
// Vídeo HDR (iPhone grava em HLG; alguns em PQ/Dolby Vision) convertido para o vídeo comum (SDR, BT.709). Sem isso as
// cores saíam lavadas e acinzentadas na exportação (o Safari converte sozinho na prévia, por isso lá parecia certo).
// O zscale (o conversor certo) falta em alguns ffmpeg: aí o HLG passa por uma conversão aproximada (colorspace) e o PQ
// vai sem conversão — nunca deixa a exportação falhar por causa disso.
let zsP = null;
const hasZscale = () =>
  zsP ||
  (zsP = run(tools.ffmpeg || 'ffmpeg', ['-hide_banner', '-filters'])
    .then((r) => /\bzscale\b/.test(r.out || ''))
    .catch(() => false));
const sdrOf = (trc, zs) =>
  trc === 'hlg'
    ? zs
      ? 'zscale=tin=arib-std-b67:pin=bt2020:min=bt2020nc:rin=tv:t=bt709:p=bt709:m=bt709:r=tv,format=yuv420p,'
      : // sem zscale: cores do BT.2020 para o BT.709 e uma curva reta que imita a do zscale (HLG × 1,75, medido)
        "colorspace=all=bt709:iall=bt2020:format=yuv420p,lutyuv=y='clip(1.75*(val-16)-1.5,16,235)':u='clip(128+1.75*(val-128),16,240)':v='clip(128+1.75*(val-128),16,240)',"
    : trc === 'pq' && zs
      ? 'zscale=tin=smpte2084:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,'
      : '';
// HDR pela linha do vídeo no "ffmpeg -i": arib-std-b67 = HLG, smpte2084 = PQ
const trcOf = (probeText) => {
  const vl = (/Stream #[^\n]*Video:[^\n]*/.exec(probeText || '') || [''])[0];
  return /arib-std-b67/.test(vl) ? 'hlg' : /smpte2084/.test(vl) ? 'pq' : '';
};
const isHex = (c) => /^#[0-9a-fA-F]{6}$/.test(c || '');
const num = (v, d = null) => (v === null || v === undefined || v === '' || Number.isNaN(+v) ? d : +v);

/* ----- Impacto: cor do vídeo (look), efeitos num trecho e entrada animada dos textos -----
   A prévia do editor imita os mesmos efeitos com CSS (public/editor/impacto.js). */
const LOOKS = {
  none: '',
  quente: 'colorbalance=rs=0.07:gs=0.01:bs=-0.08:rm=0.04:bm=-0.05,eq=contrast=1.06:saturation=0.92',
  filme:
    'colorbalance=rs=0.08:gs=0.02:bs=-0.07:rm=0.05:bm=-0.05,eq=contrast=1.12:saturation=0.78:gamma=0.97,noise=alls=9:allf=t,vignette=angle=PI/5',
  frio: 'colorbalance=rs=-0.05:bs=0.08:rh=-0.03:bh=0.05,eq=contrast=1.05:saturation=0.9',
  drama: 'hue=s=0,eq=contrast=1.3:brightness=-0.03,vignette=angle=PI/4',
  vivo: 'eq=saturation=1.28:contrast=1.08',
  // sombras azuladas e pele/luzes alaranjadas, o "teal & orange" de cinema
  cinema: 'colorbalance=rs=-0.08:gs=-0.01:bs=0.08:rh=0.08:gh=0.01:bh=-0.08,eq=contrast=1.1:saturation=1.08',
  dourado: 'colortemperature=temperature=4200:mix=0.7,eq=contrast=1.05:saturation=1.05',
  noite: 'colorbalance=rs=-0.04:bs=0.07,eq=brightness=-0.05:contrast=1.08:saturation=0.7,vignette=angle=PI/4.5',
  suave: 'eq=contrast=0.92:brightness=0.03:saturation=0.85',
  retro: 'curves=preset=vintage,noise=alls=6:allf=t',
  // Cinematográfico (docs/estudo/07): tira a nitidez dura do digital, curva em S suave com preto levemente levantado e
  // brancos que "dobram" em vez de estourar, sombras um pouco frias e altas quentes, cor 12% menos saturada, vinheta
  // sutil e grão de filme só no brilho, mudando a cada quadro (sentido, não visto)
  // vinho (referência da equipe): palco vermelho escuro, contraste alto, cor contida, cantos escuros
  vinho:
    "colorbalance=rs=0.12:gs=-0.04:bs=-0.02:rm=0.08:gm=-0.04,eq=contrast=1.12:saturation=0.85:brightness=-0.04,curves=master='0/0 0.3/0.24 0.7/0.72 1/0.95',vignette=angle=PI/4.5,noise=c0s=4:c0f=t+u",
  cinematico:
    "gblur=sigma=0.5,curves=master='0/0.03 0.25/0.22 0.5/0.5 0.78/0.80 0.92/0.90 1/0.95',colorbalance=rs=-0.04:bs=0.05:rh=0.04:gh=0.01:bh=-0.04,eq=saturation=0.88:contrast=1.03,vibrance=intensity=0.08,vignette=angle=PI/6,noise=c0s=5:c0f=t+u",
};
// bw: preto e branco com contraste e cantos escuros; zoom: aproxima de uma vez; shake: tremida; flash: clarão que some;
// card: cartela, a tela toda numa cor só (o texto da cartela é um texto comum por cima)
// push: zoom lento; blur: desfoque; glitch: cores separadas e chuvisco; dim: escurece; echo: rastro (frames misturados)
// pull: zoom para fora; pulse: pulsa na batida; handheld: câmera na mão; redpop: só o vermelho fica colorido;
// glow: brilho suave; warm: luz quente; reveal: surge do preto; oldfilm: filme antigo; vhs; pixel: mosaico
// blackout: a tela toda escurece (quase preto) e a frase-chave fica sozinha; entra e sai em fade mais lento
// punch: câmera mais perto (corte seco para 115%, como se fosse uma segunda câmera: o "punch-in" dos cortes virais)
const FX_TYPES = [
  'bw',
  'zoom',
  'shake',
  'flash',
  'card',
  'push',
  'blur',
  'glitch',
  'dim',
  'echo',
  'pull',
  'pulse',
  'handheld',
  'redpop',
  'glow',
  'warm',
  'reveal',
  'oldfilm',
  'vhs',
  'pixel',
  'punch',
  'panel',
  'blackout',
];
const ANIMS = ['none', 'pop', 'blur', 'slide', 'zoom', 'fade'];
const cleanFx = (list) =>
  (Array.isArray(list) ? list : [])
    .slice(0, 80)
    .map((f) => {
      const a = num(f && f.start),
        b = num(f && f.end);
      if (!f || !FX_TYPES.includes(f.type) || a === null || b === null || !(b > a)) return null;
      return { type: f.type, start: a, end: b, color: f.type === 'card' && isHex(f.color) ? f.color : '#000000' };
    })
    .filter(Boolean);
// Quanto cada zoom amplia (1 = nada), em função de tt = segundos desde o começo do efeito, L = duração (mínimo 0,1) e
// D = duração real. As mesmas contas da prévia (public/editor/impacto.js).
const ZOOMS = {
  // aproxima devagar: 0% no começo do trecho, 8% no fim
  push: (tt, L) => `(1+0.08*(0.5-0.5*cos(PI*clip(${tt}/${L},0,1))))`,
  // afasta: começa em 115% e volta a 100% (nunca menos, para não sobrar borda)
  pull: (tt, L) => `max(1,1.15-0.15*clip(${tt}/${L},0,1))`,
  pulse: (tt) => `(1.02+0.06*abs(sin(${tt}*PI*2.2)))`,
  // aproxima em 0,18 s, segura e volta em 0,18 s
  zoom: (tt, L, D) => `(1+0.08*clip(min(${tt}/0.18,(${D}-${tt})/0.18),0,1))`,
};
// filtros do look e dos efeitos, depois do enquadramento; devolve o nome da saída. fps = quadros por segundo do vídeo
// neste ponto (o zoom liso conta o tempo pelos quadros)
function fxChain(chain, cur, opt, W, H, rel, d, fps = 30) {
  let n = 0,
    fixedFps = false;
  const step = (body) => {
    const out = `fx${n++}`;
    chain.push(`[${cur}]${body}[${out}]`);
    cur = out;
  };
  if (LOOKS[opt.look]) step(LOOKS[opt.look]);
  // Faixa preta embaixo (referência da equipe): o pregador fica em cima e o texto entra no preto, que esconde o
  // púlpito e o chão. O corte inteiro (layout "painel") ou só nos trechos com o efeito "panel".
  {
    const pr = opt.fx
      .filter((f) => f.type === 'panel')
      .map((f) => `between(t,${rel(clamp(f.start, 0, d)).toFixed(3)},${rel(clamp(f.end, 0, d)).toFixed(3)})`);
    const all = CS.panelOn(opt.layout, opt.cap);
    if (all || pr.length)
      step(`drawbox=x=0:y=ih*0.62:w=iw:h=ih*0.38:color=0x0b0b0b@1:t=fill${all ? '' : `:enable='${pr.join('+')}'`}`);
  }
  // Câmera dinâmica: todos os trechos "mais perto" num ramo só (um recorte fixo de 115%, um pouco acima do centro, onde
  // fica o rosto), ligado por corte seco nos trechos. Barato: sem escala a cada quadro.
  const punches = opt.fx
    .filter((f) => f.type === 'punch')
    .map((f) => [rel(clamp(f.start, 0, d)), rel(clamp(f.end, 0, d))])
    .filter(([a, b]) => b - a >= 0.2);
  if (punches.length) {
    const k = n++,
      z = 1.15,
      cw = Math.round(W / z / 2) * 2,
      chh = Math.round(H / z / 2) * 2;
    const enP = punches.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+');
    chain.push(
      `[${cur}]split[pa${k}][pb${k}]`,
      `[pb${k}]crop=${cw}:${chh}:${Math.round((W - cw) / 2)}:${Math.round((H - chh) * 0.35)},scale=${W}:${H},setsar=1[pc${k}]`,
      `[pa${k}][pc${k}]overlay=0:0:enable='${enP}'[fx${k}]`,
    );
    cur = `fx${k}`;
  }
  // Efeito de cor com transição: a versão com o efeito entra por cima e sai em fade (0,25 s, ou menos em trecho curto),
  // em vez de ligar e desligar seco. É uma cópia do quadro com transparência, o que custa pouco para exportar.
  const smooth = (body, A, B) => {
    const k = n++,
      dt = Math.min(0.25, (B - A) / 3);
    chain.push(
      `[${cur}]split[sa${k}][sb${k}]`,
      `[sb${k}]${body},format=yuva420p,fade=t=in:st=${A.toFixed(3)}:d=${dt.toFixed(3)}:alpha=1,fade=t=out:st=${(B - dt).toFixed(3)}:d=${dt.toFixed(3)}:alpha=1[sc${k}]`,
      `[sa${k}][sc${k}]overlay=0:0:enable='between(t,${A.toFixed(3)},${B.toFixed(3)})'[fx${k}]`,
    );
    cur = `fx${k}`;
  };
  for (const f of opt.fx) {
    const A = rel(clamp(f.start, 0, d)),
      B = rel(clamp(f.end, 0, d));
    if (!(B - A >= 0.03) || f.type === 'punch' || f.type === 'panel') continue;
    const en = `enable='between(t,${A.toFixed(3)},${B.toFixed(3)})'`;
    if (f.type === 'bw') smooth('hue=s=0,eq=contrast=1.25,vignette=angle=PI/3.5', A, B);
    else if (f.type === 'card' || f.type === 'blackout') {
      // cartela: uma tela de cor que entra e sai em fade rápido (0,12 s); blackout: quase preto, fade de 0,3 s
      const bo = f.type === 'blackout',
        k = n++,
        dt = Math.min(0.12, (B - A) / 4),
        dto = Math.min(bo ? 0.18 : 0.12, (B - A) / 4); // blackout: entra em 0,12 s e sai em 0,18 s (aprovado no teste)
      chain.push(
        // não é cor chapada: cantos escurecidos (vinheta forte, o meio fica mais claro, como um degradê radial) e um
        // grão de filme leve que se mexe, o acabamento das cartelas dos cortes profissionais
        `color=c=0x${bo ? '000000' : f.color.slice(1)}:s=${W}x${H}:r=30:d=${(B + 0.2).toFixed(3)},format=yuv420p${bo ? '' : ',vignette=angle=PI/3.6,noise=alls=7:allf=t'},format=yuva420p,fade=t=in:st=${A.toFixed(3)}:d=${dt.toFixed(3)}:alpha=1,fade=t=out:st=${(B - dto).toFixed(3)}:d=${dto.toFixed(3)}:alpha=1[cd${k}]`,
        `[${cur}][cd${k}]overlay=0:0:${en}:eof_action=pass[fx${k}]`,
      );
      cur = `fx${k}`;
    } else if (f.type === 'blur') smooth('gblur=sigma=14', A, B);
    else if (f.type === 'redpop') smooth('colorhold=color=red:similarity=0.3:blend=0.05', A, B);
    else if (f.type === 'warm')
      smooth('colorbalance=rh=0.14:gh=0.04:bh=-0.1:rm=0.06:bm=-0.05,eq=brightness=0.05:saturation=1.15', A, B);
    else if (f.type === 'reveal')
      step(`eq=brightness='-1+min(1,(t-${A.toFixed(3)})/${Math.max(0.1, B - A).toFixed(3)})':eval=frame:${en}`);
    else if (f.type === 'oldfilm')
      smooth(
        `colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,noise=alls=18:allf=t,vignette=angle=PI/4,eq=brightness='0.03*sin(t*37)':eval=frame`,
        A,
        B,
      );
    else if (f.type === 'vhs')
      step(
        `rgbashift=rh=-${Math.round(W * 0.006)}:bh=${Math.round(W * 0.006)}:${en},noise=alls=14:allf=t:${en},eq=saturation=1.3:${en},drawgrid=w=iw:h=${Math.max(3, Math.round(H / 270))}:t=1:color=black@0.25:${en}`,
      );
    else if (f.type === 'pixel') step(`pixelize=width=${Math.round(W / 36)}:height=${Math.round(W / 36)}:${en}`);
    else if (f.type === 'glow') {
      const k = n++;
      chain.push(
        // em RGB: o "screen" feito direto em YUV (canais de cor) puxava o vídeo inteiro para o rosa/magenta
        `[${cur}]format=gbrp,split[ga${k}][gb${k}]`,
        `[gb${k}]gblur=sigma=${Math.round(W / 50)}[gc${k}]`,
        `[ga${k}][gc${k}]blend=all_mode=screen:all_opacity=0.45:${en},format=yuv420p[fx${k}]`,
      );
      cur = `fx${k}`;
    } else if (f.type === 'dim') smooth('eq=brightness=-0.16:saturation=0.8', A, B);
    else if (f.type === 'echo') step(`tmix=frames=6:${en}`);
    else if (f.type === 'glitch')
      step(`rgbashift=rh=-${Math.round(W * 0.012)}:bh=${Math.round(W * 0.012)}:${en},noise=alls=28:allf=t:${en}`);
    else if (f.type === 'flash')
      step(`eq=brightness='0.6*max(0,1-(t-${A.toFixed(3)})/${Math.min(0.35, B - A).toFixed(3)})':eval=frame:${en}`);
    else if (ZOOMS[f.type]) {
      // Zoom liso (aproximar, afastar, zoom, pulso): o perspective amplia com fração de pixel a cada quadro e em volta
      // do centro, como a prévia (scale do CSS). Antes o scale(eval=frame)+crop só mudava de tamanho de 2 em 2 px (a
      // imagem parava 3 a 7 quadros e pulava) e o recorte ficava preso no canto de cima. Fica ligado só no trecho
      // (enable): fora dele o quadro passa direto, sem custo. O perspective não tem "t": o tempo vem do número do quadro
      // (in, contado desde o começo do corte, a partir de 1), por isso o vídeo passa antes a um ritmo fixo de quadros.
      if (!fixedFps) {
        step(`fps=${fps}:start_time=0`);
        fixedFps = true;
      }
      const L = Math.max(0.1, B - A).toFixed(3),
        tt = `((in-1)/${fps}-${A.toFixed(3)})`, // segundos desde o começo do efeito
        Z = ZOOMS[f.type](tt, L, (B - A).toFixed(3));
      const xl = `W/2-W/2/${Z}`,
        xr = `W/2+W/2/${Z}`,
        yu = `H/2-H/2/${Z}`,
        yd = `H/2+H/2/${Z}`;
      step(
        `perspective=x0='${xl}':y0='${yu}':x1='${xr}':y1='${yu}':x2='${xl}':y2='${yd}':x3='${xr}':y3='${yd}':interpolation=cubic:eval=frame:${en}`,
      );
    } else {
      // câmera na mão e tremida: uma cópia ampliada num tamanho fixo, por cima só naquele trecho
      const k = n++,
        big = (x, z) => Math.round((x * z) / 2) * 2;
      const moved =
        f.type === 'handheld'
          ? `scale=${big(W, 1.05)}:${big(H, 1.05)},crop=${W}:${H}:x='(iw-ow)/2+sin(t*2.7)*iw*0.008+sin(t*5.3)*iw*0.004':y='(ih-oh)/2+cos(t*2.1)*ih*0.006'`
          : `scale=${big(W, 1.08)}:${big(H, 1.08)},crop=${W}:${H}:x='(iw-ow)/2+sin(t*53)*iw*0.012':y='(ih-oh)/2+cos(t*41)*ih*0.012'`;
      chain.push(
        `[${cur}]split[za${k}][zb${k}]`,
        `[zb${k}]${moved}[zc${k}]`,
        `[za${k}][zc${k}]overlay=0:0:${en}[fx${k}]`,
      );
      cur = `fx${k}`;
    }
  }
  return cur;
}
// entrada do texto (legenda ASS): \pos no lugar, ou \move no "deslizar"
// Entrada do texto (ASS). Movimento liso: 0,34 s com desaceleração (o 4º número do \\t < 1 = começa rápido e
// termina devagar), sem o "pulo" que passava do tamanho; depois o texto cresce 3% bem devagar até sair (vivo, não
// congelado), e sai em fade de 0,2 s. Antes: 0,2 s com pulo, ~6 quadros a 30 fps — parecia travar.
function animTag(anim, x, y, W, dur = 3, an = 5) {
  const pos = `\\an${an}\\pos(${x},${y})`,
    ms = Math.max(400, Math.round(dur * 1000)),
    drift = `\\t(340,${ms},\\fscx103\\fscy103)`,
    out = '\\fad(0,200)';
  // a palavra já nasce 100% visível (antes esmaecia em 0,34 s por cima da sombra preta e aparecia cinza e "suja" por
  // uns quadros até ficar branca); só o tamanho (ou o desfoque) anima, liso
  if (anim === 'pop') return pos + out + `\\fscx82\\fscy82\\t(0,300,0.5,\\fscx100\\fscy100)` + drift;
  // desfoque curto e sutil: o desfoque forte parecia defeito no começo da palavra
  if (anim === 'blur') return pos + out + `\\blur4\\t(0,200,0.5,\\blur0)` + drift;
  if (anim === 'zoom') return pos + out + `\\fscx128\\fscy128\\t(0,300,0.5,\\fscx100\\fscy100)` + drift;
  if (anim === 'fade') return pos + '\\fad(300,200)' + drift;
  if (anim === 'slide') return `\\an${an}\\move(${x},${Math.round(y + W * 0.03)},${x},${y},0,300)\\fad(70,200)` + drift;
  return pos + out;
}

// Opções do render, saneadas (vêm do navegador).
function cleanOpts(j) {
  const cj = j.captions && typeof j.captions === 'object' ? j.captions : { on: j.captions !== false };
  const ovs = (Array.isArray(j.overlays) ? j.overlays : [])
    .slice(0, 30)
    .map((o) => {
      const b = {
        id: String(o.id || '').slice(0, 24),
        x: clamp(num(o.x, 0.5), 0, 1),
        y: clamp(num(o.y, 0.5), 0, 1),
        start: num(o.start),
        end: num(o.end),
      };
      if (o.type === 'image' && /^[a-z0-9]{6,32}$/.test(o.imgId || ''))
        return {
          ...b,
          type: 'image',
          imgId: o.imgId,
          w: clamp(num(o.w, 0.3), 0.02, 1),
          op: clamp(num(o.op, 1), 0.05, 1),
        };
      if (o.type === 'text' && String(o.text || '').trim())
        return {
          ...b,
          type: 'text',
          text: String(o.text).slice(0, 200),
          size: clamp(num(o.size, 0.06), 0.02, 0.3),
          color: isHex(o.color) ? o.color : '#ffffff',
          font: CS.cleanFont(o.font),
          bold: false, // o peso vem da fonte escolhida (cada fonte é um arquivo com o seu peso)
          italic: !!o.italic,
          upper: !!o.upper,
          anim: ANIMS.includes(o.anim) ? o.anim : 'none',
          box: o.box && isHex(o.box.color) ? { color: o.box.color, alpha: clamp(num(o.box.alpha, 0), 0, 1) } : null,
          outline:
            o.outline && isHex(o.outline.color)
              ? { color: o.outline.color, w: clamp(num(o.outline.w, 2), 0, 10) }
              : null,
          shadow: clamp(num(o.shadow, 0), 0, 12), // sombra suave atrás (px em 1080)
          ab: !!o.ab,
          ...(o.al === 'l' ? { al: 'l' } : {}), // alinhado à esquerda: x é a borda esquerda
        };
      return null;
    })
    .filter(Boolean);
  const edits = {};
  if (j.edits && typeof j.edits === 'object')
    Object.entries(j.edits)
      .slice(0, 400)
      .forEach(([k, v]) => {
        if (/^\d{1,6}$/.test(k) && typeof v === 'string') edits[k] = v.slice(0, 800);
      });
  return {
    format: Object.prototype.hasOwnProperty.call(FORMATS, j.format) ? j.format : j.vertical ? '9:16' : 'orig',
    bw: !!j.bw,
    hq: !!j.hq,
    removePauses: !!j.removePauses,
    audio: !!j.audio,
    speed: cleanSpeed(j.speed),
    // velocidade por trecho (tempo do corte): ex. 1x até 2:09, 1,5x num trecho e volta a 1x; fora deles, a do corte
    speedRanges: (Array.isArray(j.speedRanges) ? j.speedRanges : [])
      .map((x) => ({ a: num(x && x.a), b: num(x && x.b), sp: cleanSpeed(x && x.sp) }))
      .filter((x) => x.a !== null && x.b !== null && x.b - x.a >= 0.3)
      .sort((x, y) => x.a - y.a)
      .filter((x, i, arr) => i === 0 || x.a >= arr[i - 1].b - 1e-6)
      .slice(0, 20),
    // enquadramento no recorte (9:16, 1:1, 4:5…): 0 = esquerda/topo, 0,5 = centro, 1 = direita/base
    crop: {
      x: clamp(num(j.crop && j.crop.x, 0.5), 0, 1),
      y: clamp(num(j.crop && j.crop.y, 0.5), 0, 1),
    },
    // aproximar no enquadramento (1 = o recorte inteiro; 1,4 = 40% mais perto), para o pregador ocupar a tela
    zoom: clamp(num(j.zoom, 1), 1, 1.6),
    // artes fixas (logo da igreja e as que a equipe importou e ligou): vêm em todo corte; false = este corte sem elas
    fixArts: j.fixArts !== false,
    // artes salvas escolhidas só para este corte ("Neste corte" na gaveta Arte)
    // vídeos da equipe no corte: num momento (por cima, com ou sem o som deles) ou no fim (depois que o corte acaba)
    inserts: (Array.isArray(j.inserts) ? j.inserts : [])
      .slice(0, 10)
      .map((x) =>
        x && VIDS.okId(x.vid)
          ? {
              vid: x.vid,
              end: !!x.end,
              at: clamp(num(x.at, 0), 0, 36000),
              from: clamp(num(x.from, 0), 0, 36000),
              dur: clamp(num(x.dur, 5), 0.3, 900),
              audio: x.audio !== false,
            }
          : null,
      )
      .filter(Boolean),
    cutArts: (Array.isArray(j.cutArts) ? j.cutArts : [])
      .filter((x) => /^[a-z0-9-]{3,40}$/.test(String(x)))
      .slice(0, 10),
    // "painel": faixa preta nos 38% de baixo o corte inteiro (o texto fica no preto)
    layout: ['painel', 'full'].includes(j.layout) ? j.layout : 'auto',
    audioShift: cleanShift(j.audioShift),
    voice: cleanVoice(j.voice),
    start: num(j.start),
    end: num(j.end),
    removed: (Array.isArray(j.removed) ? j.removed : [])
      .slice(0, 800)
      .map((r) => [num(r && r[0]), num(r && r[1])])
      .filter((r) => r[0] !== null && r[1] !== null && r[1] > r[0]),
    edits,
    overlays: ovs,
    look: Object.prototype.hasOwnProperty.call(LOOKS, j.look) ? j.look : 'none',
    // trechos em que a legenda some (onde há palavras de impacto ou cartela), em segundos desde o início do corte
    capHide: (Array.isArray(j.capHide) ? j.capHide : [])
      .slice(0, 150)
      .map((r) => [num(r && r[0]), num(r && r[1])])
      .filter((r) => r[0] !== null && r[1] !== null && r[1] > r[0]),
    // imagens de apoio (gaveta Apoio): foto ou vídeo do Pexels já baixado em data/broll
    // som (gaveta Som): efeitos num instante e música de fundo, que abaixa quando a voz fala
    sfx: (Array.isArray(j.sfx) ? j.sfx : [])
      .slice(0, 80)
      .map((o) => {
        const at = num(o && o.at);
        if (!o || !SOM.okSfx(o.type) || at === null || at < 0) return null;
        return { type: o.type, at, vol: clamp(num(o.vol, 0.8), 0, 1.5) };
      })
      .filter(Boolean),
    music:
      j.music && /^(fs\d{1,12}|up[a-z0-9]{6,16}|yt[A-Za-z0-9_-]{11})$/.test(j.music.mediaId || '')
        ? {
            mediaId: j.music.mediaId,
            vol: clamp(num(j.music.vol, 0.2), 0, 1),
            duck: j.music.duck !== false,
            from: clamp(num(j.music.from, 0), 0, 3600), // começar a música a partir deste segundo dela
            at: clamp(num(j.music.at, 0), 0, 36000), // entra neste segundo do corte
            // sai neste segundo do corte; sem valor, vai até o fim de tudo (inclusive os vídeos do encerramento)
            until: num(j.music.until, null) === null ? null : clamp(num(j.music.until), 0, 36000),
          }
        : null,
    broll: (Array.isArray(j.broll) ? j.broll : [])
      .slice(0, 24)
      .map((o) => {
        const a = num(o && o.start),
          b = num(o && o.end);
        if (!o || !/^[px][fv]\d{1,15}$/.test(o.mediaId || '') || a === null || b === null || !(b > a)) return null;
        return {
          mediaId: o.mediaId,
          start: a,
          end: b,
          mode: o.mode === 'card' ? 'card' : 'full',
          bw: !!o.bw,
          zoom: !!o.zoom,
        };
      })
      .filter(Boolean),
    fx: cleanFx(j.fx),
    cap: {
      on: cj.on !== false,
      style: CS.byName(cj.style).id,
      size: clamp(+cj.size || 16, 10, 32),
      pos: ['bottom', 'middle', 'top'].includes(cj.pos) ? cj.pos : 'bottom',
      // distância da borda, em % da altura (vazio = a do formato)
      margin: num(cj.margin) === null ? null : clamp(+cj.margin, 0, 40),
      words: num(cj.words) === null || !(+cj.words >= 1) ? null : clamp(Math.round(+cj.words), 1, 10),
      // o resto (fonte, cores, contorno, fundo, destaque...) é conferido pelo próprio catálogo de estilos
      ...CS.cleanProps(cj),
    },
  };
}

// Palavras do corte (tempo relativo ao início). Aplica texto editado/traduzido e palavras removidas.
function clipWords(tr, c, opt = {}) {
  const removed = opt.removed || [],
    edits = opt.edits || {},
    out = [];
  const gone = (w) => removed.some(([a, b]) => (w.s + w.e) / 2 >= a && (w.s + w.e) / 2 <= b);
  for (const sg of tr.segments) {
    if (sg.end <= c.start || sg.start >= c.end) continue;
    let ws;
    const spread = (text) => {
      const parts = text.split(/\s+/).filter(Boolean),
        tot = parts.reduce((a, x) => a + x.length, 0) || 1;
      let t0 = sg.start;
      return parts.map((x) => {
        const d = ((sg.end - sg.start) * x.length) / tot;
        const w = { t: x, s: t0, e: t0 + d };
        t0 += d;
        return w;
      });
    };
    const edParts = edits[sg.id] !== undefined ? edits[sg.id].split(/\s+/).filter(Boolean) : null;
    // texto corrigido com o mesmo número de palavras (maiúscula, aspas, pontuação): cada palavra mantém o tempo exato
    if (edParts && sg.words && sg.words.length === edParts.length)
      ws = sg.words.map((w, k) => ({ t: edParts[k], s: w.s, e: w.e }));
    else if (edParts) ws = spread(edits[sg.id]);
    else if (sg.words && sg.words.length) ws = sg.words.map((w) => ({ t: String(w.w).trim(), s: w.s, e: w.e }));
    else ws = spread(sg.text);
    for (const w of ws)
      if (w.t && w.e > c.start && w.s < c.end && !gone(w))
        out.push({ t: w.t, s: Math.max(w.s, c.start) - c.start, e: Math.min(w.e, c.end) - c.start, seg: sg.id });
  }
  return out;
}

function buildAss(tr, c, opt, W, H, rel, useIv) {
  // o estilo escolhido com as mudanças feitas por cima (o mesmo cálculo da prévia, em public/caption-styles.js)
  const st = CS.resolve(opt.cap),
    cp = opt.cap;
  const upper = st.upper;
  const ow = st.ow * (H / 1080),
    shadow = st.shadow * (H / 1080);
  const font = st.font,
    fs = Math.round(H * (cp.size / 288) * st.scale);
  const left = st.align === 'left';
  // com a faixa preta e a frase alinhada à esquerda, a frase começa no topo do preto e cresce para baixo
  const inPanel =
    left && CS.panelOn(opt.layout, opt.cap) && cp.pos === 'bottom' && (cp.margin === null || cp.margin === undefined);
  const al = inPanel ? 7 : (left ? { bottom: 1, middle: 4, top: 7 } : { bottom: 2, middle: 5, top: 8 })[cp.pos],
    mv = inPanel
      ? Math.round(H * 0.655)
      : cp.pos === 'middle'
        ? 0
        : Math.round(
            H *
              ((cp.margin === null || cp.margin === undefined
                ? opt.format === '9:16'
                  ? CS.panelOn(opt.layout, opt.cap)
                    ? 18
                    : 28
                  : 8
                : cp.margin) /
                100),
          );
  const box = st.box,
    primary = st.mode === 'karaoke' ? st.hi : st.color,
    edge = st.glow ? st.hi : st.outline; // com brilho, o contorno fica na cor do destaque e borrado
  const styles = [
    `Style: Default,${font},${fs},${hex2ass(primary)},${hex2ass(st.color)},${hex2ass(box ? box.color : edge, box ? box.alpha : 0)},${hex2ass(box ? box.color : '#000000', box ? box.alpha : 0.5)},0,${st.italic ? -1 : 0},0,0,100,100,${((st.sp || 0) * (W / 1080)).toFixed(1)},0,${box ? 3 : 1},${box ? Math.max(ow, fs * 0.18).toFixed(1) : ow.toFixed(1)},${shadow.toFixed(1)},${al},${Math.round(W * (left ? 0.08 : 0.06))},${Math.round(W * (left ? 0.14 : 0.06))},${mv},1`,
  ];
  // Entrada da frase. "pop" vale em todo evento (a cada palavra); os outros, só no primeiro evento da frase.
  const ay = cp.pos === 'top' ? mv : cp.pos === 'middle' ? H / 2 : H - mv,
    ax = W / 2;
  const enter = {
    pop: '\\fscx85\\fscy85\\t(0,90,\\fscx100\\fscy100)',
    fade: '\\fad(160,0)',
    slide: `\\move(${ax.toFixed(0)},${(ay + fs * 0.7).toFixed(0)},${ax.toFixed(0)},${ay.toFixed(0)},0,180)\\fad(120,0)`,
    zoom: '\\fscx55\\fscy55\\t(0,170,\\fscx100\\fscy100)',
  }[st.anim];
  const pre = (first) => (st.glow ? '\\blur6' : '') + (enter && (st.anim === 'pop' || first) ? enter : '');
  const T = (x) => (upper ? x.toUpperCase() : x);
  // uma palavra, com as cores das palavras-chave e o "cresce" da palavra falada
  const kwOn = st.kw && st.mode !== 'karaoke';
  const word = (t, { active, colored } = {}) => {
    const isKw = kwOn && CS.isKeyword(t, st.kwWords);
    // na segunda fonte (serifa itálica, caligrafia), a palavra-chave fica em minúsculas, como nos cortes editoriais
    let out = assEsc(isKw && st.kf ? t : T(t));
    // na "acumulando" com "cresce", a palavra falada também ganha a cor de destaque (o estilo dos cortes virais)
    if (active && st.grow && st.mode === 'reveal' && !colored)
      out = `{\\1c${tag6(st.hi)}}${out}{\\1c${tag6(st.color)}}`;
    else if (isKw && !colored) out = `{\\1c${tag6(CS.kwColor(st, t))}}${out}{\\1c${tag6(st.color)}}`;
    // segunda fonte nas palavras-chave (e itálico, se pedido); depois volta à fonte do estilo
    if (isKw && (st.kf || st.ki))
      out = `{${st.kf ? `\\fn${st.kf}\\bord${(ow * 0.45).toFixed(1)}` : ''}${st.ki ? '\\i1' : ''}}${out}{${st.kf ? `\\fn${font}\\bord${ow.toFixed(1)}` : ''}${st.ki ? `\\i${st.italic ? 1 : 0}` : ''}}`;
    // tamanho: a falada cresce (grow), a palavra-chave fica maior (emph); com "quique", a palavra falada entra
    // pequena e meio transparente, passa do tamanho e assenta (~0,18 s)
    let f =
      (active && st.grow ? 1.18 : 1) *
      (isKw && st.kwPop ? 1.45 : isKw && st.emph ? 1.2 : 1) *
      (isKw && st.kf && !st.kwPop ? 1.15 : 1);
    // uma palavra por vez: se ela (já com o tamanho maior) passar de 88% da largura, diminui até caber
    if (st.mode === 'words1') {
      const wpx =
        CS.textW(isKw && st.kf ? st.kf : font, t, upper && !(isKw && st.kf)) *
        fs *
        CS.emK(isKw && st.kf ? st.kf : font) *
        f *
        1.06; // 1,06 = o quique passa do tamanho
      if (wpx > W * 0.88) f *= (W * 0.88) / wpx;
    }
    const sc = (k) => `\\fscx${Math.round(100 * f * k)}\\fscy${Math.round(100 * f * k)}`;
    // surge do desfoque (referência da equipe): a palavra dita chega borrada e meio transparente e fica nítida
    if (active && st.anim === 'blur') out = `{\\blur6\\alpha&HB0&\\t(0,200,\\blur0\\alpha&H00&)}${out}{\\blur0}`;
    // palavra-chave que "explode": chega 140% e assenta (impacto), diferente do quique das palavras comuns
    else if (active && isKw && st.kwPop)
      out = `{${sc(1.4)}\\alpha&H80&\\t(0,140,${sc(1)}\\alpha&H00&)}${out}{\\fscx100\\fscy100}`;
    else if (active && st.anim === 'bounce')
      // quique sutil (o estudo: pop de 3–8% em pregação; o "explode" de 60%→112% parecia exagerado): 88% → 106% → 100%
      out = `{${sc(0.88)}\\alpha&H40&\\t(0,80,${sc(1.06)}\\alpha&H00&)\\t(80,160,${sc(1)})}${out}{\\fscx100\\fscy100}`;
    else if (f !== 1) out = `{${sc(1)}}${out}{\\fscx100\\fscy100}`;
    return out;
  };
  const ev = [];
  // Halo: uma cópia do texto em preto, borrada e meio transparente, por baixo (camada 0): escurece só em volta das
  // letras, como a sombra difusa dos cortes de cinema. Lê em qualquer fundo (parede clara, luz de palco) sem tarja.
  const haloAlpha = (v) =>
    Math.round(0x80 + (parseInt(v, 16) * (0xff - 0x80)) / 0xff)
      .toString(16)
      .toUpperCase()
      .padStart(2, '0');
  const haloOf = (s, px) =>
    s
      .replace(/\\[1-4]c&H[0-9A-Fa-f]{6}&/g, '')
      .replace(/\\bord[\d.]+/g, '')
      .replace(/\\blur[\d.]+/g, '')
      .replace(/\\alpha&H([0-9A-Fa-f]{2})&/g, (_, v) => `\\alpha&H${haloAlpha(v)}&`) + '';
  const push = (a, b, text, { first = true, layer = 1, style = 'Default', p = pre(first), halo = 0 } = {}) => {
    // a legenda nunca invade um trecho de impacto (corta antes dele ou começa depois)
    if (style === 'Default')
      for (const [x, y] of opt.capHide || []) {
        if (a < x && b > x) b = x;
        else if (a >= x && a < y) a = y;
      }
    if (!(b > a)) return;
    const A = rel(a),
      B = rel(b);
    if (!(B - A >= 0.04)) return;
    if (halo > 0) {
      // a base da sombra vem antes e a animação do texto depois: a sombra nasce junto com a letra (antes ela
      // aparecia inteira um instante antes da palavra, que parecia "suja" até se acertar)
      const hp = `\\1c&H000000&\\2c&H000000&\\3c&H000000&\\1a&H80&\\2a&H80&\\3a&H80&\\4a&HFF&\\bord${(halo * 0.22).toFixed(1)}\\shad0\\blur${(halo * 0.3).toFixed(1)}${haloOf(p || '', halo)}`;
      ev.push(`Dialogue: 0,${assT(A)},${assT(B)},${style},,0,0,0,,{${hp}}${haloOf(text, halo)}`);
    }
    ev.push(`Dialogue: ${layer},${assT(A)},${assT(B)},${style},,0,0,0,,${p ? `{${p}}` : ''}${text}`);
  };
  if (opt.cap.on) {
    // legenda: com halo, a não ser que tenha tarja
    const pushC = (a, b, text, o = {}) => push(a, b, text, { ...o, halo: box ? 0 : fs });
    const hid = opt.capHide || [];
    // As palavras ditas durante o impacto saem da legenda, e o grupo de palavras QUEBRA ali: antes, a última palavra
    // antes do impacto ficava na tela até a próxima palavra depois dele (parecia repetida por baixo da frase grande).
    const words0 = clipWords(tr, c, opt);
    let part = 0;
    const words = words0
      .map((w, i) => {
        const prev = words0[i - 1];
        if (prev && hid.some(([a, b]) => a >= (prev.s + prev.e) / 2 && a <= (w.s + w.e) / 2)) part++;
        return { ...w, seg: part ? `${w.seg}~${part}` : w.seg };
      })
      .filter((w) => !hid.some(([a, b]) => (w.s + w.e) / 2 >= a && (w.s + w.e) / 2 <= b));
    if (st.mode === 'block') {
      const bySeg = new Map();
      words.forEach((w) => {
        if (!bySeg.has(w.seg)) bySeg.set(w.seg, []);
        bySeg.get(w.seg).push(w);
      });
      for (const ws of bySeg.values()) pushC(ws[0].s, ws[ws.length - 1].e + 0.05, ws.map((w) => word(w.t)).join(' '));
    } else {
      const chunks = CS.chunkWords(words, st);
      chunks.forEach((ws, k) => {
        // a última palavra do grupo sai quando a próxima legenda entra (nunca as duas juntas na tela)
        const nextS = chunks[k + 1] ? chunks[k + 1][0].s : Infinity,
          tail = (e) => Math.min(e + 0.12, nextS);
        if (st.mode === 'mixed') {
          // referência da equipe: o texto corrido pequeno e discreto; a palavra-chave sozinha, gigante, condensada e
          // inclinada, entrando com um borrão de movimento
          const isK = ws.length === 1 && CS.isKeyword(ws[0].t, st.kwWords);
          if (isK) {
            const t = ws[0].t.replace(/[.,;:!?…]+$/, '');
            const kfont = st.kf || font;
            let big = fs * 2;
            const wpx = CS.textW(kfont, t, true, st.ki) * big * CS.emK(kfont);
            if (wpx > W * 0.86) big *= (W * 0.86) / wpx;
            pushC(
              ws[0].s,
              tail(ws[0].e),
              `{\\fn${kfont}\\fs${Math.round(big)}\\i${st.ki ? 1 : 0}\\1c${tag6(st.kc || st.color)}\\blur10\\alpha&H70&\\fscx118\\fscy118\\t(0,160,\\blur0\\alpha&H00&\\fscx100\\fscy100)}${assEsc(t.toUpperCase())}`,
            );
          } else
            pushC(
              ws[0].s,
              tail(ws[ws.length - 1].e),
              `{\\fs${Math.round(fs * 0.62)}}${ws.map((w) => assEsc(w.t)).join(' ')}`,
            );
          return;
        }
        if (st.mode === 'plain') {
          pushC(ws[0].s, tail(ws[ws.length - 1].e), ws.map((w) => word(w.t)).join(' '));
          return;
        } // grupo de palavras sem destaque
        if (st.mode === 'karaoke') {
          const last = ws[ws.length - 1];
          pushC(
            ws[0].s,
            tail(last.e),
            ws
              .map((w, i) => {
                const nxt = ws[i + 1],
                  d = Math.max(1, Math.round(((nxt ? nxt.s : w.e) - w.s) * 100));
                return `{\\kf${d}}${assEsc(T(w.t))}`;
              })
              .join(' '),
          );
          return;
        }
        ws.forEach((w, i) => {
          const a = w.s,
            b = ws[i + 1] ? ws[i + 1].s : tail(w.e);
          if (st.mode === 'words1') return pushC(a, b, word(w.t, { active: true }));
          // surgindo: as palavras que ainda não foram ditas ficam invisíveis (ocupando o lugar, a frase não pula)
          if (st.mode === 'reveal') {
            const seen = ws.slice(0, i + 1).map((x, j) => word(x.t, { active: j === i }));
            const rest = ws.slice(i + 1).map((x) => assEsc(T(x.t)));
            return pushC(a, b, seen.join(' ') + (rest.length ? ` {\\alpha&HFF&}${rest.join(' ')}` : ''), {
              first: i === 0,
            });
          }
          const text = ws
            .map((x, j) => {
              if (j !== i) return word(x.t);
              const t = word(x.t, { active: true, colored: true });
              if (st.mode === 'boxhl')
                return `{\\3c${tag6(st.hi)}\\bord${(fs * 0.2).toFixed(1)}}${t}{\\3c${tag6(st.outline)}\\bord${ow.toFixed(1)}}`;
              return `{\\1c${tag6(st.hi)}}${t}{\\1c${tag6(st.color)}}`;
            })
            .join(' ');
          pushC(a, b, text, { first: i === 0 });
        });
      });
    }
  }
  // textos sobre o corte (cada um com seu estilo), acima da legenda
  const d = c.end - c.start;
  opt.overlays
    .filter((o) => o.type === 'text')
    .forEach((o0, i) => {
      let o = o0;
      const name = `T${i}`,
        bx = o.box;
      // garantia: nenhum texto passa de 92% da largura da tela (mede com as letras reais da fonte) nem sai pela borda
      let size = Math.round(o.size * H);
      const tw = (sz) => CS.textW(o.font, o.text, o.upper, o.italic) * sz * CS.emK(o.font) + (bx ? sz * 0.9 : 0);
      if (tw(size) > W * 0.92) size = Math.floor((size * W * 0.92) / tw(size));
      const half = tw(size) / 2,
        left = o.al === 'l',
        // alinhado à esquerda: x é a borda esquerda do texto (as linhas empilhadas começam todas no mesmo ponto)
        ox = left
          ? clamp(o.x * W, W * 0.04, Math.max(W * 0.04, W * 0.96 - half * 2))
          : clamp(o.x * W, W * 0.04 + half, W * 0.96 - half);
      // garantia de leitura: contorno da mesma claridade da letra (branco com contorno claro) vira a cor oposta
      if (o.outline && !bx && CS.contrast(o.color, o.outline.color) < 3)
        o = { ...o, outline: { ...o.outline, color: CS.lum(o.color) > 0.4 ? '#000000' : '#ffffff' } };
      styles.push(
        `Style: ${name},${o.font},${size},${hex2ass(o.color)},${hex2ass(o.color)},${hex2ass(bx ? bx.color : o.outline ? o.outline.color : '#000000', bx ? bx.alpha : 0)},${hex2ass(bx ? bx.color : '#000000', bx ? bx.alpha : 0.5)},${o.bold ? -1 : 0},${o.italic ? -1 : 0},0,0,100,100,0,0,${bx ? 3 : 1},${bx ? Math.max(size * 0.24, 6).toFixed(1) : (o.outline ? o.outline.w * (H / 1080) : 0).toFixed(1)},${bx ? 0 : ((o.shadow || 0) * (H / 1080)).toFixed(1)},5,10,10,10,1`,
      );
      const a = o.start === null ? 0 : clamp(o.start, 0, d),
        b = o.end === null ? d : clamp(o.end, 0, d);
      push(a, b, assEsc(o.upper ? o.text.toUpperCase() : o.text), {
        layer: 2 + i,
        style: name,
        // sem a nuvem escura borrada em volta (nas letras grandes ela virava uma mancha suja): a leitura vem do
        // contorno fino e de uma sombra curta e nítida
        halo: 0,
        // ab = âncora embaixo (linhas empilhadas com o mesmo espaço entre elas, calculado pela altura real das letras)
        p: animTag(
          o.anim,
          Math.round(half * 2 > W * 0.92 && !left ? W / 2 : ox),
          Math.round(o.y * H),
          W,
          b - a,
          left ? (o.ab ? 1 : 4) : o.ab ? 2 : 5,
        ),
      });
    });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n${styles.join('\n')}\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n${ev.join('\n')}\n`;
}

// Trechos a manter ao "remover pausas": palavras com folga; junta lacunas curtas (pausa natural).
function keepIntervals(tr, c, gap = 0.5) {
  const d = c.end - c.start,
    pts = [];
  for (const s of tr.segments) {
    if (s.end <= c.start || s.start >= c.end) continue;
    if (s.words && s.words.length) {
      for (const w of s.words)
        if (w.e > c.start && w.s < c.end) pts.push([Math.max(w.s, c.start) - c.start, Math.min(w.e, c.end) - c.start]);
    } else pts.push([Math.max(s.start, c.start) - c.start, Math.min(s.end, c.end) - c.start]);
  }
  pts.sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a0, b0] of pts) {
    const A = Math.max(0, a0 - 0.12),
      B = Math.min(d, b0 + 0.12),
      last = out[out.length - 1];
    if (last && A - last[1] <= gap) last[1] = Math.max(last[1], B);
    else out.push([A, B]);
  }
  return out.filter(([x, y]) => y - x >= 0.2);
}
const subtractRanges = (iv, cuts) => {
  let cur = iv;
  for (const [ca, cb] of cuts) {
    const nx = [];
    for (const [a, b] of cur) {
      if (cb <= a || ca >= b) nx.push([a, b]);
      else {
        if (ca > a) nx.push([a, ca]);
        if (cb < b) nx.push([cb, b]);
      }
    }
    cur = nx;
  }
  return cur.filter(([a, b]) => b - a >= 0.08);
};

/**
 * Kit que vai com o corte para a pasta da equipe: a legenda (.srt) gravada na exportação e um texto com título,
 * descrição, hashtags e a fala do trecho. Exportações antigas, sem .srt, ganham um quando o corte não foi encurtado
 * por dentro (pausas, palavras removidas ou velocidade); nesses casos o tempo não bateria, então vai só o texto.
 */
async function clipKit(id, m, cl) {
  const dir = U(id, 'clips'),
    r = cl.render,
    ed = cl.editor || {};
  const start = r.start ?? ed.start ?? cl.start,
    end = r.end ?? ed.end ?? cl.end;
  let srt = r.srt && fs.existsSync(path.join(dir, r.srt)) ? path.join(dir, r.srt) : null,
    speech = '';
  if (srt)
    speech = (await fsp.readFile(srt, 'utf8'))
      .split(/\r?\n\r?\n/)
      .map((b) => b.split(/\r?\n/).slice(2).join(' ').trim())
      .filter(Boolean)
      .join(' ');
  else {
    const words = clipWords(
      await readJson(U(id, 'transcript.json'), { segments: [] }),
      { start, end },
      { edits: ed.edits && typeof ed.edits === 'object' ? ed.edits : {} },
    );
    speech = words.map((w) => w.t).join(' ');
    if (r.srt === undefined && !r.removePauses && !r.removedWords && (r.speed || 1) === 1 && words.length) {
      srt = path.join(dir, `${cl.id}.srt`);
      await fsp.writeFile(srt, toSrt(cues(words)));
    }
  }
  const txt = path.join(dir, `${cl.id}.txt`);
  await fsp.writeFile(
    txt,
    kitText({ sermon: m.name.replace(/\.[^.]+$/, ''), clip: { ...cl, start, end }, seconds: r.seconds, speech }),
  );
  return { srt, txt };
}

const renders = new Map(); // `${id}:${cid}` -> { proc, cancelled, progress }
const waiting = new Set(); // exportações na fila, esperando outro trabalho terminar
async function renderClip(id, cid, rawOpt) {
  const opt = cleanOpts(rawOpt || {});
  const m = await getMeta(id);
  const clips = await readJson(U(id, 'clips.json'), []);
  const c0 = clips.find((x) => x.id === cid);
  if (!c0) return;
  const key = `${id}:${cid}`,
    state = { proc: null, cancelled: false };
  waiting.delete(key);
  renders.set(key, state);
  const setR = (r) =>
    withLock('clips:' + id, async () => {
      const cl = await readJson(U(id, 'clips.json'), []);
      const t = cl.find((x) => x.id === cid);
      if (t) {
        t.render = r;
        await writeJson(U(id, 'clips.json'), cl);
      }
    });
  const runP = (cmd, args, o = {}) =>
    run(cmd, args, {
      ...o,
      onProc: (p) => {
        state.proc = p;
      },
    });
  try {
    const dur0 = m.duration || 1e9;
    const c = {
      ...c0,
      start: clamp(opt.start === null ? c0.start : opt.start, 0, dur0),
      end: clamp(opt.end === null ? c0.end : opt.end, 0, dur0),
    };
    if (!(c.end - c.start >= 1)) throw new Error('Intervalo do corte inválido (mínimo de 1 segundo).');
    const dir = U(id, 'clips');
    await fsp.mkdir(dir, { recursive: true });
    // "Só o áudio" (MP3) de uma pregação em vídeo com música, efeitos, vídeos da equipe ou velocidade por trecho: passa
    // pelo mesmo caminho do vídeo (a mesma mistura de som) e só o som é gravado. Antes o MP3 saía só com a voz.
    const mp3Mix =
      m.kind !== 'aud' &&
      !!opt.audio &&
      !!(opt.music || opt.sfx.length || opt.inserts.length || opt.speedRanges.length);
    const orig = U(id, m.file),
      audioOnly = m.kind === 'aud' || (opt.audio && !mp3Mix),
      d = c.end - c.start;
    const out = `${cid}${audioOnly || mp3Mix ? '.mp3' : '.mp4'}`;
    const tr = await readJson(U(id, 'transcript.json'), { segments: [] });
    const rm = opt.removed.map(([a, b]) => [a - c.start, b - c.start]);
    let iv = opt.removePauses ? keepIntervals(tr, c) : [[0, d]];
    if (rm.length) iv = subtractRanges(iv, rm);
    const useIv = opt.removePauses || rm.length > 0;
    // Emendas no compasso dos quadros (30 por segundo): o vídeo só corta em quadro inteiro e o som corta em qualquer
    // ponto. Com emendas fora do compasso, cada pedaço de vídeo saía até 1 quadro mais longo que o de som, o ffmpeg
    // completava com silêncio (um "tique" mudo em cada emenda) e a linha do tempo atrasava um pouco a cada emenda.
    if (useIv) {
      const snap = (t) => Math.round(t * FPS) / FPS,
        dEnd = Math.floor(d * FPS + 1e-6) / FPS;
      iv = iv.map(([a, b]) => [snap(a), Math.min(dEnd, snap(b))]).filter(([a, b]) => b - a >= 1 / FPS - 1e-9);
    }
    if (!iv.length) throw new Error('Nada sobrou depois de remover pausas/palavras.');
    const remap = (t) => {
      let acc = 0;
      for (const [a0, b0] of iv) {
        if (t < a0) return acc;
        if (t <= b0) return acc + (t - a0);
        acc += b0 - a0;
      }
      return acc;
    };
    const rel = (t) => (useIv ? remap(t) : t);
    const total = iv.reduce((s, [a0, b0]) => s + b0 - a0, 0);
    const fcFile = `${cid}.fc`;
    let aIn = '0:a'; // de onde vem o áudio: do vídeo ou, na remoção de música, do arquivo com a voz separada
    // O vídeo passa a 30 quadros certinhos antes do corte (quadro k em k/30 s, base de tempo 1/30): o trim pega
    // exatamente os quadros de a0 até antes de b0, com a mesma duração do pedaço de som.
    const trims = (video) =>
      iv
        .map(
          ([a0, b0], i) =>
            `${video ? `[0:v]fps=${FPS}:start_time=0,trim=start=${a0.toFixed(4)}:end=${b0.toFixed(4)},setpts=PTS-STARTPTS[v${i}];` : ''}[${aIn}]atrim=start=${a0.toFixed(6)}:end=${b0.toFixed(6)},asetpts=PTS-STARTPTS[a${i}];`,
        )
        .join('') +
      iv.map((_, i) => `${video ? `[v${i}]` : ''}[a${i}]`).join('') +
      `concat=n=${iv.length}:v=${video ? 1 : 0}:a=1${video ? '[v][a]' : '[a]'}`;
    const baseIn = ['-y', '-ss', String(c.start), '-t', String(d), '-i', orig];
    // imagens sobre o corte (biblioteca)
    const images = audioOnly ? [] : opt.overlays.filter((o) => o.type === 'image');
    const imgFiles = [];
    const lib = await readJson(LIB('index.json'), []);
    for (const o of images) {
      const it = lib.find((x) => x.id === o.imgId);
      if (it) imgFiles.push({ o, file: LIB(it.id + it.ext) });
    }
    const inArgs = [...baseIn, ...imgFiles.flatMap((f) => ['-i', f.file])];
    // Sincronia: o áudio é lido do mesmo arquivo, começando um pouco antes ou depois do vídeo.
    // A sincronia da pregação inteira (meta.audioShift) vale para todos os cortes; o ajuste do corte soma a ela.
    const shift = cleanShift((m.audioShift || 0) + opt.audioShift);
    const aStart = Math.max(0, c.start - shift);
    // Remover música: separa a voz do trecho com o modelo e usa esse arquivo como o áudio do corte.
    if (opt.voice === 'ia') {
      // a voz separada fica guardada (lib/voice-sep.js): se a prévia já separou este trecho, a exportação só reaproveita
      const vs = await VSEP.separate(id, orig, aStart, aStart + d, runP);
      if (state.cancelled) return void (await setR({ status: 'cancelled' }));
      const off = Math.max(0, aStart - vs.a);
      inArgs.push(...(off > 0.0005 ? ['-ss', off.toFixed(3)] : []), '-t', d.toFixed(3), '-i', vs.file);
      aIn = `${1 + imgFiles.length}:a`;
    } else if (aStart !== c.start && m.kind !== 'aud') {
      inArgs.push('-ss', String(aStart), '-t', String(d), '-i', orig);
      aIn = `${1 + imgFiles.length}:a`;
    }
    // uma leitura só do original: tamanho, se o som é mono, se o vídeo é HDR e quantos quadros por segundo tem
    const srcProbe = audioOnly ? '' : (await runP(tools.ffmpeg, ['-hide_banner', '-i', orig])).err || '';
    if (state.cancelled) return void (await setR({ status: 'cancelled' }));
    const srcTrc = trcOf(srcProbe);
    const srcFpsM = /Video:[^\n]*?([\d.]+) fps/.exec(srcProbe);
    // com trechos removidos o vídeo já vem a 30 quadros (o fps antes do trim); sem eles, o do arquivo
    const fxFps = useIv ? FPS : srcFpsM && +srcFpsM[1] >= 10 && +srcFpsM[1] <= 120 ? +(+srcFpsM[1]).toFixed(3) : FPS;
    // imagens de apoio: cada uma é uma entrada a mais (foto repetida como vídeo, ou o vídeo em laço), só pelo tempo dela
    const brolls = [];
    if (!audioOnly)
      for (const o of opt.broll) {
        const it = await PEXELS.find(o.mediaId);
        if (!it || !fs.existsSync(PEXELS.fileOf(it))) continue;
        const A = rel(clamp(o.start, 0, d)),
          B = rel(clamp(o.end, 0, d));
        if (!(B - A >= 0.1)) continue;
        const idx = inArgs.filter((x) => x === '-i').length;
        if (it.kind === 'video')
          inArgs.push('-stream_loop', '-1', '-t', (B - A + 0.5).toFixed(2), '-i', PEXELS.fileOf(it));
        else inArgs.push('-loop', '1', '-framerate', '30', '-t', (B - A + 0.5).toFixed(2), '-i', PEXELS.fileOf(it));
        brolls.push({ o, it, idx, A, B });
      }
    // vídeos da equipe: cada um é uma entrada, só o trecho usado
    const insOver = [],
      insEnd = [];
    if (!audioOnly)
      for (const o of opt.inserts) {
        const it0 = await VIDS.find(o.vid);
        if (!it0 || !fs.existsSync(VIDS.fileOf(it0))) continue;
        // detalhes do arquivo (HDR, qual faixa de som dá para ler, mono); vídeos antigos da lista são medidos agora
        let it = it0;
        if (typeof VIDS.meta === 'function')
          it =
            (await Promise.resolve()
              .then(() => VIDS.meta(it0))
              .catch(() => null)) || it0;
        const vm = {
          trc: it.trc === 'hlg' || it.trc === 'pq' ? it.trc : '',
          aIdx: Number.isInteger(it.aIdx) && it.aIdx >= 0 ? it.aIdx : 0,
          mono: !!it.mono,
        };
        const dur = Math.max(0.3, Math.min(o.dur, (it.dur || o.dur) - o.from));
        // "-ss 0" faz o ffmpeg deixar ~9 ms de silêncio no começo do som (o atraso do codificador AAC): do começo, sem -ss
        const ssFrom = o.from > 0 ? ['-ss', o.from.toFixed(3)] : [];
        if (o.end) {
          insEnd.push({ idx: inArgs.filter((x) => x === '-i').length, dur, audio: o.audio && !!it.hasAudio, ...vm });
          inArgs.push(...ssFrom, '-t', dur.toFixed(3), '-i', VIDS.fileOf(it));
          continue;
        }
        // a janela do vídeo é a mesma da prévia e da barra do tempo: de "at" a "at + dur" no tempo do corte; um trecho
        // removido dentro dela encurta o vídeo (antes o fim era somado depois da remoção e cobria segundos a mais)
        const A = rel(clamp(o.at, 0, d)),
          B = Math.min(total, rel(clamp(o.at + dur, 0, d)));
        if (!(B - A >= 0.2)) continue;
        insOver.push({ idx: inArgs.filter((x) => x === '-i').length, A, B, audio: o.audio && !!it.hasAudio, ...vm });
        inArgs.push(...ssFrom, '-t', (B - A).toFixed(3), '-i', VIDS.fileOf(it));
      }
    // som: cada efeito é uma entrada (o arquivo gerado uma vez) e a música repete se for curta
    const sounds = [];
    let musicIn = null,
      srcMono = false;
    if (!audioOnly) {
      for (const o of opt.sfx) {
        const A = rel(clamp(o.at, 0, d));
        if (A >= total - 0.05) continue;
        const f = await SOM.sfxFile(o.type).catch(() => null);
        if (!f) continue;
        sounds.push({ o, A, idx: inArgs.filter((x) => x === '-i').length });
        inArgs.push('-i', f);
      }
      const mu = opt.music && (await SOM.findMusic(opt.music.mediaId));
      // a gravação é mono? (a voz separada pela IA já sai em estéreo). Vale para toda mistura (velocidade por trecho,
      // vídeo no fim, vídeo com som), não só para efeitos e música: antes, nesses casos a voz mono perdia 3 dB.
      if (opt.voice !== 'ia') srcMono = /Audio:[^\n]*\bmono\b/.test(srcProbe);

      if (mu && fs.existsSync(SOM.musicFile(mu))) {
        musicIn = { o: opt.music, idx: inArgs.filter((x) => x === '-i').length };
        inArgs.push(
          '-stream_loop',
          '-1',
          '-ss',
          String(opt.music.from || 0),
          '-t',
          // a música entra depois da velocidade: devagar, o corte exportado fica mais longo que "total" (a 0,5x, o dobro)
          // e antes a música acabava no meio, seca, sem chegar ao fade do fim
          (
            total / Math.min(opt.speed || 1, ...opt.speedRanges.map((r) => r.sp), 1) +
            opt.inserts.filter((x) => x.end).reduce((s2, x) => s2 + (x.dur || 0), 0) +
            1
          ).toFixed(2),
          '-i',
          SOM.musicFile(mu),
        );
      }
    }
    // artes fixas: a imagem inteira, ajustada ao quadro (num formato diferente do da arte, fica centralizada sem cortar)
    const fixArts = [];
    if (!audioOnly)
      for (const f of await FIXED.forCut(opt.fixArts, opt.cutArts))
        if (fs.existsSync(f.file)) {
          fixArts.push({ idx: inArgs.filter((x) => x === '-i').length });
          // com duração: imagem repetida sem fim travava a exportação quando o trecho não tinha vídeo
          inArgs.push('-loop', '1', '-framerate', '30', '-t', (total + 0.5).toFixed(2), '-i', f.file);
        }
    // tamanho final (para a legenda/overlays)
    const fmt = FORMATS[opt.format];
    let W = fmt ? fmt[0] : 0,
      H = fmt ? fmt[1] : 0;
    if (!audioOnly && !fmt) {
      const mm = srcProbe.match(/Video:[^\n]*?(\d{2,5})x(\d{2,5})/);
      W = mm ? Math.round(+mm[1] / 2) * 2 : 1080;
      H = mm ? Math.round(+mm[2] / 2) * 2 : 1920;
    }
    const wantCaps = !audioOnly && !mp3Mix && (opt.cap.on || opt.overlays.some((o) => o.type === 'text'));
    // Velocidade: aplicada no fim, depois da legenda e das imagens, para tudo continuar sincronizado. A voz não muda de tom.
    // Velocidade por trecho: a linha do tempo (já sem os trechos removidos) vira pedaços, cada um com a sua velocidade;
    // fora dos trechos marcados vale a velocidade do corte. Sem trechos, a velocidade única de sempre.
    const spSegs = [];
    if (!audioOnly && opt.speedRanges.length) {
      let t0 = 0;
      for (const r of opt.speedRanges) {
        const A = rel(clamp(r.a, 0, d)),
          B = rel(clamp(r.b, 0, d));
        if (!(B - A >= 0.1) || A < t0 - 1e-6) continue;
        if (A - t0 >= 0.05) spSegs.push({ A: t0, B: A, sp: opt.speed });
        spSegs.push({ A, B, sp: r.sp });
        t0 = B;
      }
      if (spSegs.length && total - t0 >= 0.05) spSegs.push({ A: t0, B: total, sp: opt.speed });
      if (spSegs.every((x) => x.sp === opt.speed)) spSegs.length = 0;
    }
    const fast = opt.speed !== 1 && !spSegs.length;
    const af = fast ? atempo(opt.speed) : '';
    // Tempo do corte (já sem os trechos removidos) → tempo no vídeo exportado, com a velocidade única ou a de cada
    // trecho. Usado na legenda .srt do kit, na duração mostrada, na porcentagem e no fim da música (antes só a música
    // contava os trechos de velocidade, e o .srt saía segundos atrasado).
    const outT = (x) =>
      spSegs.length
        ? spSegs.reduce((s2, g) => (x > g.A ? s2 + (Math.min(x, g.B) - g.A) / g.sp : s2), 0)
        : x / (opt.speed || 1);
    const mainOut = outT(total), // duração do corte exportado, sem os vídeos do fim
      endDur = insEnd.reduce((s2, e) => s2 + e.dur, 0);
    // conversão de HDR só se algum vídeo for HDR (o teste do zscale roda uma vez por servidor)
    const zs = srcTrc || insOver.some((x) => x.trc) || insEnd.some((x) => x.trc) ? await hasZscale() : false;
    // O filtro vai direto na linha de comando: a opção -filter_complex_script foi retirada do ffmpeg 8 (o que o Homebrew instala hoje).
    // Só um filtro enorme (centenas de trechos) vai por arquivo, pela opção que a versão instalada aceitar.
    const fcArgs = async (fc) => {
      if (fc.length <= 20000) return ['-filter_complex', fc];
      await fsp.writeFile(path.join(dir, fcFile), fc);
      return tools.ffmpegMajor >= 7 ? ['-/filter_complex', fcFile] : ['-filter_complex_script', fcFile];
    };
    const build = async (withSubs) => {
      if (audioOnly) {
        if (useIv) {
          return [
            ...inArgs,
            ...(await fcArgs(trims(false) + (af ? `;[a]${af}[ao]` : ''))),
            '-map',
            af ? '[ao]' : '[a]',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '128k',
            out,
          ];
        }
        return [
          ...inArgs,
          '-vn',
          ...(aIn !== '0:a' ? ['-map', aIn] : []),
          ...(af ? ['-af', af] : []),
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          out,
        ];
      }
      const pre = [];
      if (fmt) {
        const ar = `${W}/${H}`;
        pre.push(
          `crop=w='if(gt(iw/ih,${ar}),ih*${ar},iw)/${opt.zoom.toFixed(3)}':h='if(gt(iw/ih,${ar}),ih,iw/(${ar}))/${opt.zoom.toFixed(3)}':x='(iw-ow)*${opt.crop.x.toFixed(3)}':y='(ih-oh)*${opt.crop.y.toFixed(3)}'`,
          `scale=${W}:${H}`,
          'setsar=1',
        );
      } else pre.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
      if (opt.bw) pre.push('hue=s=0');
      const chain = [];
      let cur = useIv ? 'v' : '0:v';
      chain.push(`[${cur}]${sdrOf(srcTrc, zs)}${pre.join(',')}[p0]`);
      cur = fxChain(chain, 'p0', opt, W, H, rel, d, fxFps);
      brolls.forEach(({ o, it, idx, A, B }, i) => {
        const en = `enable='between(t,${A.toFixed(3)},${B.toFixed(3)})'`,
          ev = (x) => Math.max(2, Math.round(x / 2) * 2);
        const f = [];
        if (o.mode === 'card') {
          // cartão: a imagem menor, com cantos arredondados (como nos apps de edição), um pouco acima do meio para
          // não cobrir a legenda; o vídeo de trás fica desfocado e escurecido
          const rr = Math.round(Math.min(W, H) * 0.035);
          f.push(
            `scale=${ev(W * 0.84)}:${ev(H * 0.5)}:force_original_aspect_ratio=decrease`,
            'format=yuva420p',
            `geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='255*lte(hypot(max(max(${rr}-X,X-(W-1-${rr})),0),max(max(${rr}-Y,Y-(H-1-${rr})),0)),${rr})'`,
          );
        } else f.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`);
        if (o.zoom && it.kind === 'photo' && o.mode !== 'card')
          // aproximação lenta (12% no tempo da imagem), só na tela cheia
          f.push(
            `zoompan=z='1+0.12*on/${Math.max(1, Math.round((B - A) * 30))}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30`,
          );
        if (o.bw) f.push('hue=s=0', 'eq=contrast=1.15');
        const fd = Math.min(0.2, (B - A) / 4);
        f.push(
          'setsar=1',
          'fps=30',
          'format=yuva420p',
          `setpts=PTS-STARTPTS+${A.toFixed(3)}/TB`,
          // entra e sai em fade (antes cortava seco)
          `fade=t=in:st=${A.toFixed(3)}:d=${fd.toFixed(3)}:alpha=1`,
          `fade=t=out:st=${(B - fd).toFixed(3)}:d=${fd.toFixed(3)}:alpha=1`,
        );
        chain.push(`[${idx}:v]${f.join(',')}[br${i}]`);
        if (o.mode === 'card') {
          chain.push(
            `[${cur}]split[ba${i}][bb${i}]`,
            `[bb${i}]gblur=sigma=${Math.round(W / 45)},eq=brightness=-0.16:saturation=0.85[bc${i}]`,
            `[ba${i}][bc${i}]overlay=0:0:${en}[bd${i}]`,
          );
          cur = `bd${i}`;
        }
        const oy = o.mode === 'card' && H > W ? '(main_h-overlay_h)*0.4' : '(main_h-overlay_h)/2';
        chain.push(`[${cur}][br${i}]overlay=x=(main_w-overlay_w)/2:y=${oy}:${en}:eof_action=pass[bo${i}]`);
        cur = `bo${i}`;
      });
      // vídeo da equipe por cima, em tela cheia, no trecho escolhido
      insOver.forEach(({ idx, A, B, trc }, i) => {
        chain.push(
          `[${idx}:v]${sdrOf(trc, zs)}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS+${A.toFixed(3)}/TB[iv${i}]`,
        );
        chain.push(
          `[${cur}][iv${i}]overlay=0:0:enable='between(t,${A.toFixed(3)},${B.toFixed(3)})':eof_action=pass[io${i}]`,
        );
        cur = `io${i}`;
      });
      imgFiles.forEach((f, i) => {
        const o = f.o,
          w = Math.max(8, Math.round(o.w * W)),
          a = o.start === null ? 0 : rel(clamp(o.start, 0, d)),
          b = o.end === null ? 1e6 : rel(clamp(o.end, 0, d));
        chain.push(`[${i + 1}:v]scale=${w}:-1,format=rgba${o.op < 1 ? `,colorchannelmixer=aa=${o.op}` : ''}[im${i}]`);
        chain.push(
          `[${cur}][im${i}]overlay=x=main_w*${o.x.toFixed(4)}-overlay_w/2:y=main_h*${o.y.toFixed(4)}-overlay_h/2:enable='between(t,${a.toFixed(3)},${b.toFixed(3)})'[p${i + 1}]`,
        );
        cur = `p${i + 1}`;
      });
      if (withSubs && wantCaps) {
        await fsp.writeFile(path.join(dir, `${cid}.ass`), buildAss(tr, c, opt, W, H, rel, useIv));
        const fd = await FONTS.renderFontsDir(dir, cid); // as fontes do app e as da equipe, iguais às da prévia
        chain.push(`[${cur}]subtitles=${cid}.ass:fontsdir=${fontsArg(dir, fd.dir)}[vo]`);
        cur = 'vo';
      }
      // artes fixas por cima de tudo (a logo da igreja fica visível até no blackout)
      fixArts.forEach(({ idx }, i) => {
        chain.push(`[${idx}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,format=rgba[fa${i}]`);
        chain.push(`[${cur}][fa${i}]overlay=x=(main_w-overlay_w)/2:y=(main_h-overlay_h)/2:shortest=1[fo${i}]`);
        cur = `fo${i}`;
      });
      let aMap = useIv ? '[a]' : aIn === '0:a' ? '0:a?' : aIn,
        aFilter = [];
      if (fast) {
        // fps=30 depois do novo relógio: escolhe o quadro mais perto de cada instante. Sem ele, o gravador descartava
        // quadros atrasado e a imagem ficava ~2 quadros (60–70 ms) atrás da voz
        chain.push(`[${cur}]setpts=PTS/${opt.speed},fps=${FPS}[vs]`);
        cur = 'vs';
      }
      const insAudio = insOver.filter((x) => x.audio);
      if (sounds.length || musicIn || insAudio.length || insEnd.length || spSegs.length) {
        // mistura: a voz, os efeitos (cada um no seu instante) e a música, que abaixa sozinha quando a voz fala
        // a voz vai para estéreo sem perder volume: gravação mono é copiada nos dois lados (a conversão padrão
        // do ffmpeg baixa 3 dB, e dentro da mistura ele não respeita a opção que evitaria isso)
        chain.push(
          `[${useIv ? 'a' : aIn === '0:a' ? '0:a' : aIn}]${srcMono ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo'},aresample=48000[vz]`,
        );
        let voice = 'vz';
        const mix = [];
        // vídeo da equipe com o som dele: a voz some naquele trecho e entra o som do vídeo
        if (insAudio.length) {
          // a voz sai e volta em 20 ms, amostra por amostra, cruzando com o som do vídeo (que entra e sai no mesmo tempo).
          // Antes o "volume=0:enable" ligava em blocos de ~21 ms: um buraco mudo e um estalo em cada ponta do vídeo.
          const gain = insAudio
            .map(({ A, B }) => `clip(max(${(A + 0.02).toFixed(3)}-t,t-${(B - 0.02).toFixed(3)})/0.02,0,1)`)
            .join('*');
          chain.push(`[vz]aeval='val(ch)*${gain}':c=same[vzm]`);
          voice = 'vzm';
          // a:aIdx = a primeira faixa de som que o ffmpeg consegue ler (o "a" sozinho pegava uma faixa ilegível, como o
          // áudio espacial do iPhone, e a exportação inteira falhava); mono vai igual para os dois lados (sem perder 3 dB)
          insAudio.forEach(({ idx, A, B, aIdx, mono }, i) => {
            const ms = `${Math.round(A * 48000)}S`, // em amostras: começa no instante exato
              len = B - A;
            chain.push(
              `[${idx}:a:${aIdx}]${mono ? 'pan=stereo|c0=c0|c1=c0,' : ''}aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:${len.toFixed(3)},afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, len - 0.02).toFixed(3)}:d=0.02,adelay=${ms}|${ms}[ia${i}]`,
            );
            mix.push(`[ia${i}]`);
          });
        }
        sounds.forEach(({ o, A, idx }, i) => {
          const ms = Math.round(A * 1000);
          chain.push(
            `[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${o.vol.toFixed(3)},adelay=${ms}|${ms}[sx${i}]`,
          );
          mix.push(`[sx${i}]`);
        });
        if (mix.length) {
          // duration=longest + corte pela contagem de amostras: com "first" o amix terminava assim que a voz acabava e,
          // conforme a ordem em que o ffmpeg processava o vídeo, jogava fora os últimos ~20-60 ms do som do vídeo
          // inserido que ia até o fim do corte (ali a voz está em silêncio): som parando seco antes do vídeo do fim
          chain.push(
            `[${voice}]${mix.join('')}amix=inputs=${mix.length + 1}:duration=longest:dropout_transition=0:normalize=0,atrim=end_sample=${Math.round(total * 48000)}[amx]`,
          );
          aMap = '[amx]';
        } else aMap = `[${voice}]`;
        if (af) {
          chain.push(`${aMap}${af}[ao]`);
          aMap = '[ao]';
        }
      } else if (af) {
        if (useIv) {
          chain.push(`[a]${af}[ao]`);
          aMap = '[ao]';
        } else aFilter = ['-af', af];
      }
      // velocidade por trecho, contínua (sem cortar e emendar, que dava uma engasgada na troca): o vídeo ganha um novo
      // relógio, trecho a trecho, e volta a 30 quadros por segundo certinhos; o som passa inteiro por um único atempo
      // que muda de velocidade no instante de cada trecho (a voz não muda de tom) — depois da legenda e dos textos
      if (spSegs.length) {
        let off = 0,
          expr = '';
        const opens = [];
        spSegs.forEach(({ A, B, sp }, i) => {
          const piece = `${off.toFixed(4)}+(T-${A.toFixed(4)})/${sp}`;
          if (i < spSegs.length - 1) {
            expr += `if(lt(T,${B.toFixed(4)}),${piece},`;
            opens.push(')');
          } else expr += piece;
          off += (B - A) / sp;
        });
        expr += opens.join('');
        chain.push(`[${cur}]setpts='(${expr})/TB',fps=30[vsp]`);
        // um atempo só aceita de 0,5x a 2x: abaixo de 0,5x entra um segundo atempo (0,5 × o resto), os dois mudando no
        // mesmo instante. Antes o som ficava preso em 0,5x enquanto o vídeo ia mais devagar, e tudo depois saía adiantado.
        const t1 = (sp) => (sp < 0.5 ? 0.5 : Math.min(2, sp)),
          t2 = (sp) => (sp < 0.5 ? +(sp / 0.5).toFixed(4) : 1),
          two = spSegs.some((x) => x.sp < 0.5);
        const cmds = spSegs
          .slice(1)
          .map(({ A, sp }) => `${A.toFixed(3)} atempo@sp1 tempo ${t1(sp)}${two ? `, atempo@sp2 tempo ${t2(sp)}` : ''}`)
          .join(';');
        chain.push(
          // asetpts no fim: na troca de velocidade o atempo erra o relógio das amostras (sobrepõe ~20 ms); a música (amix),
          // o fade e o corte da emenda do fim leem esse relógio e abriam um buraco mudo antes do vídeo do fim
          `${aMap}${cmds ? `asendcmd=c='${cmds}',` : ''}atempo@sp1=${t1(spSegs[0].sp)}${two ? `,atempo@sp2=${t2(spSegs[0].sp)}` : ''},asetpts=N/SR/TB[asp]`,
        );
        cur = 'vsp';
        aMap = '[asp]';
      }
      // vídeo(s) de encerramento: depois que o corte acaba, cada um ajustado ao quadro (sem cortar, com barras pretas
      // se o formato for outro) e com o som dele (ou silêncio)
      if (insEnd.length) {
        // Emenda com o vídeo do fim: o corte termina num quadro inteiro (vídeo e som do mesmo tamanho; antes o ffmpeg
        // completava a diferença com silêncio) e a voz sai num fade de 30 ms (antes parava seco, um estalo)
        const vMain = Math.max(1, Math.floor(mainOut * FPS + 1e-3)) / FPS;
        // com velocidade por trecho o atempo entrega o som até ~30 ms mais curto ou mais longo que o previsto: o fade
        // termina 30 ms antes, para nunca ficar pela metade (estalo) antes do silêncio que completa a diferença
        const fadeEnd = spSegs.length ? vMain - 0.03 : vMain;
        chain.push(`[${cur}]fps=${FPS},trim=end=${vMain.toFixed(4)},format=yuv420p,setsar=1[mv]`);
        chain.push(
          `${aMap}aformat=sample_rates=48000:channel_layouts=stereo,afade=t=out:st=${Math.max(0, fadeEnd - 0.03).toFixed(3)}:d=0.03,apad,atrim=0:${vMain.toFixed(6)}[ma]`,
        );
        const parts = ['[mv][ma]'];
        insEnd.forEach(({ idx, dur, audio, trc, aIdx, mono }, i) => {
          chain.push(
            `[${idx}:v]${sdrOf(trc, zs)}scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${FPS},format=yuv420p[ev${i}]`,
          );
          // som do vídeo do fim: entra e sai em fade curto (sem estalo na emenda)
          chain.push(
            audio
              ? `[${idx}:a:${aIdx}]${mono ? 'pan=stereo|c0=c0|c1=c0,' : ''}aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:d=0.02,apad,atrim=0:${dur.toFixed(3)},afade=t=out:st=${Math.max(0, dur - 0.03).toFixed(3)}:d=0.03[ea${i}]`
              : `anullsrc=r=48000:cl=stereo,atrim=0:${dur.toFixed(3)}[ea${i}]`,
          );
          parts.push(`[ev${i}][ea${i}]`);
        });
        chain.push(`${parts.join('')}concat=n=${parts.length}:v=1:a=1[cv][ca]`);
        cur = 'cv';
        aMap = '[ca]';
      }
      // Música de fundo: entra depois da velocidade (não acelera junto com a voz) e depois dos vídeos do encerramento,
      // para tocar por cima deles também. "Entra aos" e "sai aos" são do tempo do corte; sem "sai aos", vai até o fim
      // de tudo. Fade de entrada e de saída; abaixa sozinha quando a voz fala (se ligado).
      if (musicIn) {
        const mainLen = insEnd.length ? Math.max(1, Math.floor(mainOut * FPS + 1e-3)) / FPS : mainOut;
        const L = mainLen + (insEnd.length ? endDur : 0);
        const mo = musicIn.o;
        const A = mo.at > 0 ? Math.min(L, outT(rel(clamp(mo.at, 0, d)))) : 0;
        const B = mo.until === null || mo.until === undefined ? L : Math.min(L, outT(rel(clamp(mo.until, 0, d))));
        const len = B - A;
        if (len >= 0.3) {
          const fi = Math.min(0.8, len / 3),
            fo = Math.min(1.5, len / 3),
            ms = Math.round(A * 1000);
          chain.push(
            `[${musicIn.idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${mo.vol.toFixed(3)},atrim=0:${len.toFixed(3)},afade=t=in:d=${fi.toFixed(3)},afade=t=out:st=${(len - fo).toFixed(3)}:d=${fo.toFixed(3)}${ms ? `,adelay=${ms}|${ms}` : ''},apad[mu]`,
          );
          if (mo.duck) {
            chain.push(`${aMap}asplit=2[vx][vk]`);
            chain.push('[mu][vk]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=450[md]');
            chain.push('[vx][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amu]');
          } else chain.push(`${aMap}[mu]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amu]`);
          aMap = '[amu]';
        }
      }
      const enc = [
        '-c:v',
        'libx264',
        '-preset',
        opt.hq ? 'slow' : 'veryfast',
        '-crf',
        opt.hq ? '16' : '19', // 19 (era 22): grão e degradês sobrevivem à recompressão das redes
        '-pix_fmt',
        'yuv420p',
        // cores marcadas como vídeo comum (BT.709): sem a marca, cada player adivinhava
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-colorspace',
        'bt709',
        '-c:a',
        'aac',
        '-b:a',
        opt.hq ? '256k' : '160k',
        '-movflags',
        '+faststart',
        out,
      ];
      const fc = (useIv ? `${trims(true)};` : '') + chain.join(';');
      // MP3 com a mistura completa: o som vai para o arquivo; a imagem é calculada e descartada (não é codificada)
      if (mp3Mix)
        return [
          ...inArgs,
          ...(await fcArgs(fc)),
          '-map',
          aMap,
          ...aFilter,
          '-c:a',
          'libmp3lame',
          '-b:a',
          '192k',
          out,
          '-map',
          `[${cur}]`,
          '-f',
          'null',
          '-',
        ];
      return [...inArgs, ...(await fcArgs(fc)), '-map', `[${cur}]`, '-map', aMap, ...aFilter, ...enc];
    };
    // quanto já foi (o ffmpeg escreve "time=hh:mm:ss.xx"), para a tela mostrar a porcentagem
    const progress = (txt) => {
      const mm = /time=(\d+):(\d+):([\d.]+)/.exec(txt);
      if (mm)
        state.progress = Math.min(
          99,
          Math.round(((+mm[1] * 3600 + +mm[2] * 60 + +mm[3]) / (mainOut + endDur || 1)) * 100),
        );
    };
    if (wantCaps && tools.libass === false)
      throw new Error(
        'O ffmpeg deste computador não sabe desenhar legenda (falta a libass), então o vídeo sairia sem a legenda e sem os textos. No Mac, no Terminal: "brew install ffmpeg-full" (o "ffmpeg" comum do Homebrew vem sem legenda desde 2026) e abra o Studio de novo. Para exportar sem legenda, desligue a legenda e os textos do corte.',
      );
    const captions = wantCaps,
      r = await runP(tools.ffmpeg, await build(true), { cwd: dir, onStderr: progress });
    if (state.cancelled) return void (await setR({ status: 'cancelled' }));
    // Antes, se a legenda falhasse, o vídeo era exportado de novo sem ela, sem avisar. Não mais: a pessoa pediu
    // legenda, então a exportação para e mostra o motivo (o detalhe do ffmpeg vai para o log do servidor).
    if (r.code !== 0 && wantCaps) {
      // as linhas que dizem O QUE deu errado (antes o log mostrava só as últimas linhas, que são as estatísticas do
      // codificador e escondiam o erro de verdade)
      const ls = r.err.split(/[\r\n]+/).filter(Boolean);
      const bad = ls.filter(
        (l) =>
          /error|invalid|no such|unable|cannot|could not|not found|failed|unknown|denied|space left|out of memory|too many|corrupt/i.test(
            l,
          ) && !/Conversion failed/i.test(l),
      );
      const firstBad = [...new Set(bad)].slice(0, 8).join(' | ');
      log('exportação falhou', id, cid, (firstBad || ls.slice(-6).join(' | ')).slice(0, 2000));
      const capErr = /subtitles|libass|\.ass|fontconfig|font/i.test(firstBad);
      const why = (firstBad || ls.slice(-3).join(' ')).slice(0, 400);
      throw new Error(
        capErr
          ? 'A legenda (ou um texto) não conseguiu ser desenhada no vídeo, então a exportação parou para não sair sem ela. Detalhe do ffmpeg: ' +
              why
          : 'A exportação falhou. Detalhe do ffmpeg: ' + why,
      );
    }
    if (state.cancelled) return void (await setR({ status: 'cancelled' }));
    if (r.code !== 0) {
      const ls = r.err.split(/[\r\n]+/).filter(Boolean);
      throw new Error(
        (
          ls
            .filter(
              (l) => /error|invalid|no such|unable|not found|failed|unknown/i.test(l) && !/Conversion failed/i.test(l),
            )
            .slice(-2)
            .join(' ') || ls.slice(-2).join(' ')
        ).slice(0, 300),
      );
    }
    // O ffmpeg termina "com sucesso" mesmo quando o trecho fica todo depois do fim do vídeo: sai um arquivo vazio.
    const outSize = (await fsp.stat(path.join(dir, out)).catch(() => ({ size: 0 }))).size;
    if (outSize < 2048)
      throw new Error(
        'O arquivo exportado saiu vazio: confira se o começo e o fim do corte estão dentro da duração do vídeo.',
      );
    // Legenda do corte para quem edita: no tempo do vídeo exportado (sem os trechos removidos e na velocidade escolhida).
    const kc = cues(clipWords(tr, c, opt).map((w) => ({ t: w.t, s: outT(rel(w.s)), e: outT(rel(w.e)) })));
    const srt = kc.length ? `${cid}.srt` : null;
    if (srt) await fsp.writeFile(path.join(dir, srt), toSrt(kc));
    else await fsp.rm(path.join(dir, `${cid}.srt`), { force: true });
    await setR({
      status: 'done',
      file: out,
      srt,
      start: c.start,
      end: c.end,
      format: audioOnly || mp3Mix ? null : opt.format,
      vertical: opt.format === '9:16',
      bw: opt.bw,
      hq: opt.hq,
      removePauses: opt.removePauses,
      speed: opt.speed,
      audioShift: shift,
      voice: opt.voice,
      removedWords: rm.length,
      overlays: imgFiles.length + opt.overlays.filter((o) => o.type === 'text').length,
      captions,
      audio: audioOnly || mp3Mix,
      // duração real do arquivo: velocidade por trecho e vídeos do fim incluídos
      seconds: +(mainOut + endDur).toFixed(1),
      at: Date.now(),
    });
    // o corte já tem link público? ele passa a mostrar o vídeo novo, sem clicar em Compartilhar de novo
    require('./share-sync')
      .refreshAfterRender(id, cid)
      .catch(() => {});
  } catch (e) {
    await setR(state.cancelled ? { status: 'cancelled' } : { status: 'error', error: e.message });
  } finally {
    renders.delete(key);
    for (const f of [`${cid}.src.wav`, `${cid}.sep`, `${cid}.fonts`])
      await fsp.rm(U(id, 'clips', f), { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  buildAss,
  LOOKS,
  FX_TYPES,
  ANIMS,
  clamp,
  cleanOpts,
  clipWords,
  clipKit,
  renders,
  waiting,
  renderClip,
};
