# Cortes com cara de cinema

Legenda: **[C]** consenso · **[1F]** fonte única · **[INF]** valor deduzido / prática de ffmpeg.
Não há fonte que descreva a edição da Elevation/Furtick/Transformation; vagas da Elevation citam "color grading, sound
design" e DaVinci Resolve. O gênero motivacional = fala forte + trilha orquestral + imagens de banco (MEL). O resto vem de
colorismo, montagem de trailer e prática de vídeo curto.

## 1. Cor e filme
- **Corrigir antes de estilizar** (exposição, balanço de branco → igualar → look) [C]; "menos é mais"; LUT só como ponto de partida, com intensidade reduzida [C].
- **Brancos que "dobram" (roll-off) pesam mais que preto levantado** [C]; preto levantado só o suficiente para ver detalhe na sombra.
- Teal/orange sutil: fundo frio, pele na linha de pele — laranja forte deixa a pele caricata [C].
- **Suavizar a nitidez digital antes do grão** (no filme, o grão é o mais nítido) [C].
- Igreja com LED colorido: neutralizar o rosto e deixar a cor do palco no fundo [INF].
- **Cadeia usada no Studio (look "Cinematográfico")** [INF]:
  `gblur=sigma=0.5, curves=master='0/0.03 0.25/0.22 0.5/0.5 0.78/0.80 0.92/0.90 1/0.95', colorbalance=rs=-0.04:bs=0.05:rh=0.04:gh=0.01:bh=-0.04, eq=saturation=0.88:contrast=1.03, vibrance=intensity=0.08, vignette=angle=PI/6, noise=c0s=5:c0f=t+u`
- Halation (brilho âmbar nas bordas claras, blend screen 0,08–0,18) é diferente de bloom; acima disso vira "glow barato" [1F].
- **Grão "sentido, não visto"**: só no brilho, muda a cada quadro, mais nas sombras [C]. Exportar com CRF ≤ 18–19 (a plataforma "come" grão fino).

## 2. Enquadramento e movimento
- **Letterbox 2.39 dentro do 9:16: sem consenso a favor** (encolhe o rosto) — no máximo em 1–3 imagens de apoio ou numa abertura "de filme" [C/INF].
- Olhos do pregador ~1/3 da altura; zona crítica y 220–1440 [INF].
- **Aproximação lenta 5–10%** ("quase um dolly"), **com ease** (linear parece digital), na frase-chave [C]. Fórmula: `z = 1 + 0,06·(0,5 − 0,5·cos(π·t/T))`.
- Câmera na mão simulada: 2–6 px, 0,2–1,5 Hz, mais rotação que translação; nunca junto com push forte [INF].
- Profundidade de campo falsa só com máscara de pessoa bem feita (borda ruim é pior que nada).
- Não converter 30→24 fps em pregação (judder); câmera lenta só em imagem gravada em ≥ 60 fps; nada de `minterpolate`; 1 speed ramp no máximo, só em imagem de apoio.

## 3. Tipografia
- Ferramentas de legenda vendem o "hype" (caixa alta, palavra por palavra, cor) para motivacional; o **cinematográfico é serifa suave ou sans limpa, revelação e animação lentas** [1F, vários].
- Proposta [INF]: Cormorant/Playfair/EB Garamond, ou Montserrat/Inter em caixa alta com tracking; **54–64 px** (~3% da altura); **1 linha, 2–5 palavras**; sem caixa, sem contorno grosso (sombra difusa ou contorno 1 px); **fade 150–200 ms**, opcional subida lenta de 6–10 px; **sem pop, bounce ou escala**; ênfase só na palavra-chave da frase-chave, em itálico serif ou dourado/creme; silêncio sem legenda.

## 4. Música e som
- **Riser → ~0,5 s de (quase) silêncio → hit grave** na frase-chave; depois do hit, deixar a cauda de reverb morrer [C].
- Elementos: hit, suckback, whoosh, riser, drone. Trilha: piano, cordas, drone. A música segue a curva emocional: gancho → desenvolvimento → clímax (swell) → resolução [C].
- Trilha 18–22 dB abaixo da voz, subindo nas pausas; não adicionar reverb à voz [INF].

## 5. Ritmo
- 30–90 s, um pensamento completo; abrir na tensão, terminar na conclusão [1F].
- **Segurar o rosto na emoção** (planos de 4–10 s no pregador são normais); 0,4–0,8 s de pausa antes da frase-chave com a música em drop [INF].
- Corte seco ou dissolve de 8–15 quadros; nada de whip, glitch, transição de zoom [INF].

## 6. Imagens de apoio
- O tom vale mais que o literal; graduar o banco para casar com o look [C].
- Bom: natureza ampla, silhuetas em contraluz, mãos, poeira em raio de luz, chuva na janela, multidão de costas — em câmera lenta [INF].
- Barato: lens flare forte, pomba, cruz brilhante, "céu abrindo" literal, clichês de banco [INF].

## FAÇA / NÃO FAÇA
**FAÇA:** corrigir → igualar → look sutil · roll-off nos brancos, pele natural, fundo frio · grão só no brilho, temporal · push 5–10% com ease na frase-chave · legenda de 1 linha, fonte elegante, fade · riser → silêncio → hit · CRF ≤ 19.

**NÃO FAÇA:** LUT a 100%, teal/orange saturado, pele laranja · zoom > 115%, zoom linear, tremida forte, zoom a cada frase · barras 2.39 sobre o rosto · legenda que quica, caixa alta gigante colorida, caixas, emojis, contorno grosso · trilha contínua sem dinâmica, hit em toda frase · glow genérico, grão parado/colorido · transições de template · banco brega.

## No Studio
- Look **"Cinematográfico"** (lib/render.js `LOOKS.cinematico`) — padrão dos cortes novos e o preferido da direção de arte.
- Estilos de legenda **Cinema** (Cinematográfico, Cinema clássico, Cinema editorial): 3 palavras, fade, serifa, palavra-chave em itálico dourado.
- Push (aproximação lenta) com ease e 8%; exportação em CRF 19.

## Fontes
frame.io (film grain) · videovillage.com (halation) · strayspark.studio · noamkroll.com (soft clip; film look) · tvtechnology.com · churchproduction.com (color grading) · ruahcreativehouse.org · pixflow.net (teal/orange; aspect ratios) · provideocoalition.com · vindral (film grain) · ottverse.com (ffmpeg vintage) · ffmpeg.org/ffmpeg-filters · nofilmschool.com (push preset; trailer music) · quso.ai · forum.shotcut.org · docs.unity3d.com (noise profiles) · castr.com · capcut.com (cinematic editing; subtitle font) · adaptlypost.com (safe zones 2026) · ignitesocialmedia.com · moda.app · captions.ai · contra.com (cinematic vertical edit) · krotosaudio.com · boomlibrary.com · epicomposer.com · w3.org (WCAG G56) · melmagazine.com · elevation-church.breezy.hr · uppbeat.io.
