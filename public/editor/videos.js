/* INVB Studio — editor do corte: a gaveta Vídeos. A equipe envia vídeos (vinheta, encerramento, testemunho, trecho de
   louvor), que ficam salvos, e põe no corte: num momento (o vídeo entra por cima, em tela cheia, com o som dele ou só a
   imagem) ou no fim (depois que o corte acaba). A montagem de verdade é na exportação (lib/render.js); a prévia aqui
   mostra o vídeo por cima no tempo certo e deixa ver o encerramento.
   Parte de public/editor/editor.js; recebe o objeto "shared" com o estado e as funções das outras partes. */
(function () {
  const { $, $$, clamp, rid } = window.ClipEditorParts.base;
  window.ClipEditorParts.videos = function (shared) {
    const { st, esc, api, toast, commit, v, stage } = shared;
    const D = () => shared.D();
    const relT = () => (shared.relT ? shared.relT() : 0);
    const vidUrl = (id) => `/api/videos/${id}/file`;
    const mmss = (s) => {
      s = Math.max(0, s || 0);
      const m = Math.floor(s / 60);
      return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0').replace('.', ',');
    };
    const parseT = (x) => {
      const m = String(x || '')
        .trim()
        .replace(',', '.')
        .match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
      return m ? (+(m[1] || 0) * 60 + +m[2]) : NaN;
    };
    const ui = { lib: null, busy: false };
    // a legenda some durante o vídeo? (cortes antigos, sem a escolha: some quando o vídeo usa o som dele)
    const capOff = (x) => (x.hideCap !== undefined ? !!x.hideCap : !!x.audio);
    if (!Array.isArray(st.inserts)) st.inserts = [];

    /* ----- prévia: o vídeo da equipe por cima, no tempo certo ----- */
    const layer = document.createElement('video');
    layer.className = 'dlx-insert';
    layer.playsInline = true;
    layer.preload = 'auto';
    layer.style.display = 'none';
    stage.insertBefore(layer, stage.querySelector('.dlx-cap'));
    let mutedByUs = false,
      endShow = null;
    function tick() {
      if (endShow) return; // mostrando o encerramento
      const t = relT();
      const on = (st.inserts || []).find((x) => !x.end && t >= x.at && t < x.at + x.dur);
      if (!on) {
        if (layer.style.display !== 'none') {
          layer.pause();
          layer.style.display = 'none';
        }
        if (mutedByUs) {
          v.muted = false;
          mutedByUs = false;
        }
        return;
      }
      if (!layer.src.endsWith(vidUrl(on.vid))) layer.src = vidUrl(on.vid);
      layer.style.display = '';
      layer.muted = !on.audio;
      if (on.audio && !v.muted) {
        v.muted = true;
        mutedByUs = true;
      } else if (!on.audio && mutedByUs) {
        v.muted = false;
        mutedByUs = false;
      }
      const want = on.from + (t - on.at);
      if (Math.abs(layer.currentTime - want) > 0.3) layer.currentTime = want;
      if (v.paused && !layer.paused) layer.pause();
      if (!v.paused && layer.paused) layer.play().catch(() => {});
    }
    const prev = shared.applyFx || (() => {});
    shared.applyFx = () => {
      prev();
      tick();
    };
    v.addEventListener('pause', () => layer.pause());
    // ver o encerramento (ele vem depois que o corte acaba, então a prévia toca à parte)
    const showEnd = (x) => {
      v.pause();
      endShow = x;
      layer.src = vidUrl(x.vid);
      layer.muted = !x.audio;
      layer.style.display = '';
      layer.currentTime = x.from;
      layer.play().catch(() => {});
      const stop = () => {
        layer.removeEventListener('timeupdate', chk);
        layer.pause();
        layer.style.display = 'none';
        endShow = null;
      };
      const chk = () => layer.currentTime >= x.from + x.dur - 0.05 && stop();
      layer.addEventListener('timeupdate', chk);
      v.addEventListener('play', stop, { once: true });
    };

    /* ----- gaveta ----- */
    const loadLib = () =>
      api('/videos')
        .then((l) => {
          ui.lib = l;
          if (st.panel === 'videos') shared.drawDrawer();
        })
        .catch(() => (ui.lib = []));
    const nameOf = (x) => ((ui.lib || []).find((l) => l.id === x.vid) || {}).name || x.name || 'Vídeo';
    const add = (it, end) => {
      const at = end ? 0 : +clamp(relT(), 0, Math.max(0, D() - 0.3)).toFixed(2);
      const dur = +Math.min(it.dur, end ? it.dur : Math.max(0.3, D() - at)).toFixed(2);
      st.inserts.push({ id: rid(), vid: it.id, name: it.name, end: !!end, at, from: 0, dur, audio: !!it.hasAudio, hideCap: true, vdur: it.dur });
      st.inserts.sort((a, b) => (a.end - b.end) || a.at - b.at);
      commit();
      if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
      shared.applyFx();
      shared.drawDrawer();
      toast(end ? `“${it.name}” entra depois que o corte acaba.` : `“${it.name}” entra aos ${mmss(at)} do corte.`);
    };
    function html() {
      if (ui.lib === null) loadLib();
      const lib = ui.lib || [];
      const ins = st.inserts || [];
      return `<h3>Vídeos</h3>
        <p class="dlx-sub" style="margin-top:0">Ponha vídeos seus no corte: <b>num momento</b> (entra por cima, em tela cheia) ou <b>no fim</b>, depois que o corte acaba (encerramento, vinheta, convite). Em cada um, escolha se usa o <b>som do vídeo</b> ou não.</p>
        <div class="fx-drop" id="vd-drop" role="button" tabindex="0">⬆ <b>Enviar vídeo</b> — clique ou arraste aqui (MP4, MOV ou WebM)<input type="file" id="vd-file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" hidden></div>
        <div class="apo-q" style="margin-top:8px"><input id="vd-drive" type="url" inputmode="url" placeholder="Ou cole o link do vídeo no Google Drive" value="${esc(ui.drive || '')}"><button class="ap-btn" id="vd-drivego" ${ui.busy ? 'disabled' : ''}>Trazer</button></div>
        ${ui.busy ? `<p class="dlx-sub">${ui.busy === 'drive' ? 'Baixando do Google Drive… (vídeo grande leva alguns minutos)' : 'Enviando o vídeo…'}</p>` : ''}
        ${
          ins.length
            ? `<h4>No corte</h4><p class="dlx-hint" style="margin-top:0">Dica: o vídeo aparece como um bloco laranja na barra do tempo, embaixo do vídeo. Arraste o bloco para mudar onde ele entra e puxe a ponta direita para mudar quanto tempo ele fica.</p><div class="vd-ins">${ins
                .map(
                  (x) => `<div class="vd-in" data-ins="${x.id}">
                  <div class="vd-h"><b>${esc(nameOf(x))}</b><button class="del" data-vd-rmi="${x.id}" aria-label="Tirar do corte" title="Tirar do corte">✕</button></div>
                  ${
                    x.end
                      ? `<div class="vd-row"><small>No fim, depois que o corte acaba · ${mmss(x.dur)}</small><button class="ap-btn" data-vd-end="${x.id}">▶ Ver o encerramento</button></div>`
                      : `<div class="vd-row"><label>Entra aos <input class="vd-t" data-vd-at="${x.id}" value="${mmss(x.at)}" aria-label="Momento do corte"></label><button class="ap-btn" data-vd-go="${x.id}">Ir até lá</button></div>`
                  }
                  <div class="vd-row"><label>Do vídeo, a partir de <input class="vd-t" data-vd-from="${x.id}" value="${mmss(x.from)}"></label><label>Duração <input class="vd-t" data-vd-dur="${x.id}" value="${mmss(x.dur)}"></label></div>
                  <div class="dlx-row"><div><b>Som do vídeo</b><small>${x.end ? 'Desligado, o encerramento fica em silêncio' : 'Desligado, fica a voz do pregador por baixo'}</small></div>${shared.sw('vd-au-' + x.id, !!x.audio)}</div>
                  ${x.end ? '' : `<div class="dlx-row"><div><b>Esconder a legenda</b><small>Enquanto o vídeo aparece, a legenda some</small></div>${shared.sw('vd-cap-' + x.id, capOff(x))}</div>`}
                </div>`,
                )
                .join('')}</div>`
            : ''
        }
        <h4>Meus vídeos</h4>
        ${
          ui.lib === null
            ? '<p class="dlx-sub">Carregando…</p>'
            : lib.length
              ? `<div class="vd-lib">${lib
                  .map(
                    (it) =>
                      `<div class="vd-it"><video src="${vidUrl(it.id)}#t=0.5" muted preload="metadata"></video><div class="nm"><b>${esc(it.name)}</b><small>${mmss(it.dur)}${it.hasAudio ? ' · com som' : ' · sem som'}</small><div class="vd-btns"><button class="ap-btn" data-vd-here="${it.id}">+ Neste momento</button><button class="ap-btn" data-vd-atend="${it.id}">+ No fim</button></div></div><button class="del" data-vd-rml="${it.id}" aria-label="Excluir o vídeo ${esc(it.name)}" title="Excluir o vídeo">✕</button></div>`,
                  )
                  .join('')}</div>`
              : '<p class="dlx-sub">Nenhum vídeo ainda. Envie o primeiro acima: ele fica salvo para os próximos cortes.</p>'
        }`;
    }
    function bind(dr) {
      const on = (sel, fn) => $$(sel, dr).forEach((b) => b.addEventListener('click', () => fn(b)));
      const up = async (f) => {
        if (!f) return;
        if (f.size > 400 * 1024 * 1024) return toast('Vídeo grande demais (até 400 MB).');
        ui.busy = true;
        shared.drawDrawer();
        try {
          const r = await fetch('/api/videos?name=' + encodeURIComponent(f.name), {
            method: 'POST',
            headers: { 'x-invb': '1', 'content-type': f.type || 'video/mp4' },
            body: f,
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || 'Não consegui enviar o vídeo.');
          toast(`“${j.name}” salvo. Agora escolha: neste momento ou no fim.`);
        } catch (e) {
          toast(e.message);
        }
        ui.busy = false;
        loadLib();
      };
      const drop = $('#vd-drop', dr),
        fin = $('#vd-file', dr);
      if (drop && fin) {
        drop.onclick = (e) => e.target !== fin && fin.click();
        drop.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fin.click());
        fin.onchange = () => up(fin.files[0]);
        drop.ondragover = (e) => (e.preventDefault(), drop.classList.add('over'));
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = (e) => {
          e.preventDefault();
          drop.classList.remove('over');
          up(e.dataTransfer.files[0]);
        };
      }
      const driveGo = async () => {
        const inp = $('#vd-drive', dr);
        const url = ((inp && inp.value) || '').trim();
        ui.drive = url;
        if (!url) return toast('Cole o link do vídeo no Google Drive.');
        ui.busy = 'drive';
        shared.drawDrawer();
        try {
          let j;
          try {
            j = await api('/videos/drive', { json: { url } });
          } catch (e) {
            const I = window.INVB || {},
              cid = I.S && I.S.status && I.S.status.driveClientId;
            if (!(e.data && e.data.needsLogin) || !cid || !I.googleToken) throw e;
            toast('Esse vídeo é privado: entre com a conta Google que tem acesso a ele.');
            j = await api('/videos/drive', { json: { url, token: await I.googleToken(cid) } });
          }
          ui.drive = '';
          toast(`“${j.name}” veio do Drive e ficou salvo. Agora escolha: neste momento ou no fim.`);
        } catch (e) {
          toast(
            e.data && e.data.needsLogin
              ? 'Esse vídeo é privado. No Drive, deixe o compartilhamento como “Qualquer pessoa com o link” e tente de novo.'
              : e.message,
          );
        }
        ui.busy = false;
        loadLib();
      };
      const dg = $('#vd-drivego', dr);
      if (dg) dg.onclick = driveGo;
      const di = $('#vd-drive', dr);
      if (di)
        di.onkeydown = (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') driveGo();
        };
      const byLib = (id) => (ui.lib || []).find((x) => x.id === id);
      on('[data-vd-here]', (b) => byLib(b.dataset.vdHere) && add(byLib(b.dataset.vdHere), false));
      on('[data-vd-atend]', (b) => byLib(b.dataset.vdAtend) && add(byLib(b.dataset.vdAtend), true));
      on('[data-vd-rml]', async (b) => {
        const it = byLib(b.dataset.vdRml);
        if (!it || !window.confirm(`Excluir “${it.name}” dos vídeos salvos? Os cortes que já usam deixam de ter esse vídeo.`)) return;
        try {
          await api('/videos/' + it.id, { method: ['DEL', 'ETE'].join('') });
        } catch (e) {
          toast(e.message);
        }
        st.inserts = st.inserts.filter((x) => x.vid !== it.id);
        commit();
        if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
        loadLib();
      });
      const ins = (id) => st.inserts.find((x) => x.id === id);
      on('[data-vd-rmi]', (b) => {
        st.inserts = st.inserts.filter((x) => x.id !== b.dataset.vdRmi);
        commit();
        if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
        shared.applyFx();
        shared.drawDrawer();
      });
      on('[data-vd-go]', (b) => {
        const x = ins(b.dataset.vdGo);
        if (x) v.currentTime = st.start + x.at;
      });
      on('[data-vd-end]', (b) => {
        const x = ins(b.dataset.vdEnd);
        if (x) showEnd(x);
      });
      $$('.vd-t', dr).forEach((inp) => {
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') inp.blur();
        });
        inp.addEventListener('change', () => {
          const k = inp.dataset.vdAt ? 'at' : inp.dataset.vdFrom ? 'from' : 'dur';
          const x = ins(inp.dataset.vdAt || inp.dataset.vdFrom || inp.dataset.vdDur);
          const val = parseT(inp.value);
          if (!x || !(val >= 0)) return toast('Use minutos:segundos, por exemplo 0:12,5.');
          const vdur = (byLib(x.vid) || {}).dur || x.vdur || 900;
          if (k === 'at') x.at = +clamp(val, 0, Math.max(0, D() - 0.3)).toFixed(2);
          if (k === 'from') x.from = +clamp(val, 0, Math.max(0, vdur - 0.3)).toFixed(2);
          if (k === 'dur') x.dur = +clamp(val, 0.3, vdur - x.from).toFixed(2);
          if (!x.end) x.dur = +Math.min(x.dur, Math.max(0.3, D() - x.at)).toFixed(2);
          commit();
          if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
          shared.applyFx();
          shared.drawDrawer();
        });
      });
      for (const x of st.inserts)
        if (x && !x.end) {
          const cs = $('#vd-cap-' + x.id, dr);
          if (cs)
            cs.onclick = () => {
              x.hideCap = !capOff(x);
              commit();
              if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
              if (shared.paintCap) shared.paintCap();
              shared.drawDrawer();
            };
        }
      for (const x of st.inserts)
        if (x) {
          const sw = $('#vd-au-' + x.id, dr);
          if (sw)
            sw.onclick = () => {
              x.audio = !x.audio;
              commit();
              if (shared.drawTrim) shared.drawTrim(); // o bloco do vídeo na barra do tempo
              shared.applyFx();
              shared.drawDrawer();
            };
        }
    }
    shared.panels = { ...(shared.panels || {}), videos: { html, bind } };
  };
})();
