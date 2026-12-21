# INVB Studio

Transcrição e cortes de pregações. Roda no computador de cada pessoa; os cortes prontos vão para uma
pasta compartilhada do Google Drive, de onde a equipe pega para editar.

O visual segue a identidade da Nova Vida Botafogo (preto e dourado). Na barra lateral, embaixo, ficam o interruptor
**Claro / Noturno** e a **versão** do app neste computador (data da última atualização e código dela).

## Como a equipe trabalha

Cada culto tem um responsável, que faz sozinho da transcrição aos cortes.

| Etapa | Onde | Quem |
|---|---|---|
| 1. Transcrição | INVB Studio | Responsável pelo culto |
| 2. Sugestões de cortes | Claude | Responsável pelo culto |
| 3. Cortes (1 a 4 por pregação) | INVB Studio | Responsável pelo culto |
| 4. Cortes disponíveis para edição | Pasta do Drive | Equipe |
| 5. Edição | CapCut (projeto compartilhado) | Equipe |

## Passo a passo de um culto

1. **Cole o link** da pregação (YouTube ou Google Drive) na tela inicial. O app baixa e transcreve.
   - Se o vídeo é o culto inteiro, preencha **Só a pregação: de … até …** (ex.: `1:05:30` a `1:52:00`). Só esse
     trecho fica no computador e é transcrito, o que poupa tempo e a cota do Groq. Link do YouTube com o tempo
     marcado (`&t=...`) já sugere o início. Vale também para arquivo enviado do computador.
2. Abra **Transcrição**. O texto aparece em linhas curtas, cada uma com o seu tempo. Clicar em uma
   palavra leva o vídeo ao segundo exato dela.
3. Clique em **Copiar para o Claude**, cole no Claude e envie. A resposta vem como uma lista:
   `12:40 - 14:05 Título do corte`.
4. Abra **Cortes** e clique em **Colar minutagens**. Cole a lista e confirme: os cortes são criados
   de uma vez. Linhas que não deram certo voltam com o motivo, para corrigir.
   - Também dá para criar um corte por vez em **+ Novo corte**, ou na Transcrição com
     **Selecionar** → marque as linhas → **Criar corte da seleção**.
   - Ou marque ouvindo: com a pregação tocando, a tecla **I** marca o início e **O** marca o fim; o corte aparece em Manuais.
   - **Ajustar**, em cada corte, aumenta ou tira uma frase do começo ou do fim. Com IA, também sugere uma versão mais curta e outros títulos.
   - No editor (**Editar**), arraste as pontas da linha do tempo para acertar o começo e o fim. Cortes que repetem o mesmo trecho ganham um aviso.
5. Em cada corte, clique em **Baixar corte**, confira o trecho e exporte. A legenda vem desligada,
   porque a edição é feita no CapCut; dá para ligar no editor.
6. Com o corte exportado, clique em **Enviar ao Drive**. Ele vai para uma subpasta com o nome
   da pregação, dentro da pasta da equipe, junto com o kit de edição:
   - `Título.srt`: a legenda no tempo do corte exportado, em blocos curtos, pronta para importar no CapCut;
   - `Título - texto.txt`: título, descrição e hashtags (quando gerados com **✨ Gerar texto**), o trecho de
     onde o corte veio e a fala transcrita.

Para fazer tudo de uma vez, use **Baixar todos** ou **Enviar todos ao Drive** no alto da lista: o app exporta o que
faltar e baixa (ou envia) cada corte da aba, um por vez.

### Legenda e visual do corte (gavetas do editor)

- **Legendas**: a aba **Estilos** tem 24 estilos prontos, por categoria (Essenciais, Destaque, Com fundo, Impacto,
  Elegante). Em **Personalizar** dá para mudar tudo: fonte, tamanho, maiúsculas, itálico, como a palavra falada aparece
  (inclusive **surgindo palavra por palavra**), quantas palavras por vez, cores, contorno, sombra, brilho, fundo,
  posição e distância da borda. Em **Efeitos**: como a frase entra (pulo a cada palavra, aparece suave, sobe, zoom),
  **palavra falada cresce** e **palavras-chave da fé** (Deus, Jesus, fé, graça…) sempre numa cor à parte.
  **Salvar como meu estilo** guarda o visual com um nome (em `data/caption-styles.json`). A ★ (ou a caixa “Usar como
  padrão”) faz os cortes novos já começarem com aquele estilo.
- **Fontes**: as fontes do app ficam em `public/fonts/` (com as licenças). A prévia e o vídeo exportado usam os mesmos
  arquivos, então o que aparece no editor é o que sai no vídeo, em qualquer computador.
  **+ Adicionar fonte** (em Legendas > Personalizar e em Texto) envia um arquivo `.ttf` ou `.otf`. Ele fica em
  `data/fonts/` e passa a valer para a legenda, os textos e as artes. O nome é o que vem dentro do arquivo.
- **Templates**: 13 modelos de igreja (Pregação, Versículo, Reflexão, Impacto, Igreja), cada um com legenda e faixa de
  título. **+ Criar template com o visual deste corte** guarda a legenda e tudo o que está por cima (textos, imagens e
  artes). O ⟳ num template seu troca o visual dele pelo do corte aberto.
- **Arte**: desenhos feitos com HTML e CSS (faixas, selos, molduras, setas), com prévia ao vivo e modelos para começar.
  Ao salvar, a arte vira uma imagem PNG transparente (gerada no navegador) que vai para o vídeo como as imagens da Mídia.
  O código fica em `data/arts.json`; dá para editar depois, e o corte que já usa a arte recebe a versão nova.
  Não vão para o vídeo: animações e imagens de links externos.
- **Ganchos**: frases curtas para o começo do corte (“OUÇA ATÉ O FIM”, “UMA PALAVRA PARA VOCÊ”…), nas cores da igreja.
- **Texto**, **Mídia** e **Camadas**: texto livre por cima, imagens enviadas e a lista do que está no quadro.
- **Painel da esquerda**: formato (Original, 16:9, 9:16, 1:1, 4:5) com **enquadramento**: nos formatos que recortam,
  arraste o vídeo na prévia (ou use Esquerda/Centro/Direita) para escolher que parte fica no quadro; a exportação usa
  a mesma posição. “Usar … nos cortes novos” deixa um formato como padrão (`data/editor-prefs.json`), inclusive para
  quem exporta pela lista sem abrir o editor. Velocidade de 0,5x a 2x; sincronia em segundos.
- **Da live ao YouTube** (o fluxo recomendado):
  1. Em **Nova pregação**, cole o link da live inteira. Com **"Depois de baixar: cortar no Editor avançado antes de
     transcrever"** (o padrão, lembrado), o Studio só baixa e fica **Aguardando o editor**. "Transcrever agora"
     segue direto, como antes.
  2. No **Editor avançado**, a seção **Pregações do Studio** (ou "Abrir no Editor avançado" na pregação) abre o
     projeto dela: na primeira vez o vídeo vem sozinho do Studio para o começo da linha do tempo; depois, o mesmo
     projeto com as edições. A ligação pregação → projeto fica no navegador.
  3. **Exportar → "Para onde vai?"**: antes de começar, escolha os destinos (**Computador**, **INVB Studio**,
     **YouTube**, **Google Drive** na pasta da equipe) e como gerar o vídeo. No fim, cada destino é executado sozinho,
     com o resultado de cada um na tela. **Só cortou?** A opção **⚡ Cortar no Studio** já vem marcada: o editor manda só os trechos que ficaram e o
     Studio corta com o ffmpeg (`lib/cut.js`) — **rápido** (cópia direta, segundos; o corte pode cair até ~2 s antes)
     ou **exato** (gera de novo só o que ficou, com o codificador do Mac quando houver; minutos). A pregação passa a
     ser a versão cortada e é transcrita; dá para publicar no YouTube em seguida. Exportar pelo navegador gera o
     vídeo quadro por quadro e, numa live inteira, leva horas: fica para quando há texto, música ou efeitos.
  4. Com texto, música ou efeitos, edite e **exporte**. A janela **Vídeo exportado** já sugere **substituir o vídeo
     desta pregação** (o Studio transcreve só a pregação, minutagem a partir de 0:00) e pode **publicar no YouTube**:
     título, descrição, visibilidade e **thumbnail** (modelo da igreja, quadro do vídeo ou imagem pronta).
  5. O link do YouTube fica na pregação ("Ver no YouTube"). Pública ou não listada, a versão editada volta à
     limpeza dos 7 dias (o link do YouTube vira a fonte); privada, fica guardada.
- **Configurar o YouTube (uma vez)**: no projeto do Google Cloud do `GOOGLE_CLIENT_ID` (o mesmo do Drive), ative a
  **YouTube Data API v3** e acrescente o escopo `https://www.googleapis.com/auth/youtube.upload` na tela de
  consentimento. Projetos não verificados pelo Google podem ter os vídeos limitados a **privado** até passarem pela
  auditoria gratuita do YouTube. Thumbnail personalizada exige o canal **verificado por telefone**.
- **Editor avançado → Studio**: ao exportar no Editor avançado, abre a janela **Vídeo exportado** com três saídas:
  enviar pro Studio como **pregação nova**, **substituir o vídeo de uma pregação** (a versão editada vira a base da
  transcrição e dos cortes, a minutagem começa no início dela, e os cortes antigos saem) ou **só baixar**. A versão
  editada fica marcada como vinda do editor e não entra na limpeza dos 7 dias (não há link para baixá-la de novo).
  Isso fica em `public/app/editor-avancado-tema.js` (o mesmo script que dá ao editor a cara do Studio) e na rota
  `POST /api/uploads/<id>/edited`.
- **Compartilhar um corte por link** (🔗 no cartão do corte exportado): gera um link que mostra **só aquele corte**,
  sem login e sem acesso ao resto do Studio. "Parar de compartilhar" (ou apagar o corte ou a pregação) derruba o link.
  Os códigos ficam em `data/shares.json` (`lib/shares.js`).
  - **Na internet, com o computador desligado (recomendado):** com `BLOB_READ_WRITE_TOKEN=` no `install/equipe.env`,
    o Studio envia o vídeo do corte e o título para o Vercel Blob (`lib/cloud-share.js`) e o link fica
    `https://nv-cortes.vercel.app/v/<código>`. A página desse link é a pasta `vercel/` (projeto **nv-cortes** na
    Vercel). Para pegar a chave: Vercel → **Storage** → **nv-cortes** → aba **.env.local** → copie a linha
    `BLOB_READ_WRITE_TOKEN=...`. Ela dá acesso de escrita ao armazenamento: só no `equipe.env`, nunca no GitHub.
    O plano grátis tem limite de espaço e de tráfego; pare de compartilhar o que não precisa mais ficar no ar.
  - **Sem a chave**, o link é `/v/<código>` no próprio Studio (página `public/assistir.html`) e só abre enquanto este
    computador está ligado com o Studio aberto: só nele (padrão), no mesmo Wi-Fi (`HOST=0.0.0.0` no
    `install/pessoal.env`) ou de qualquer lugar com um túnel (`PUBLIC_URL=` no `install/pessoal.env`).
- **Gaveta Impacto** (⚡ no editor do corte), para cortes no estilo "Reels de pregação":
  - **Palavras de impacto:** marque a primeira e a última palavra de uma frase; cada parte entra grande, no tempo em
    que é falada, com a palavra mais forte em destaque. Estilos (vermelho forte, serifa, amarelo, branco alto, tarja),
    lado e entrada (pop, desfocado, de perto, deslizar, suave). O tamanho se ajusta para caber no quadro.
  - **Cartela:** a mesma frase em tela cheia numa cor (preto, branco, vermelho, dourado), sem o pregador.
  - **Efeitos no trecho** (19, em grupos): **Câmera** — zoom, zoom lento, zoom para fora, pulso, tremida, câmera na
    mão; **Cor e luz** — P&B, só vermelho, escurecer, brilho, luz quente, flash, surgir do preto; **Estilo** — filme
    antigo, VHS, glitch, desfoque, rastro, mosaico. Só no pedaço marcado.
  - **Estilos das palavras:** vermelho forte, serifa elegante, revista, cinema, manuscrito (caligrafia + bloco),
    pincel, moderno, caderno, amarelo, branco alto e tarja dourada.
  - **Esconder a legenda no impacto** (ligado por padrão): enquanto a frase de impacto ou a cartela está na tela, a
    legenda normal some, para não repetir a frase.
  - A disposição das palavras se ajusta ao formato: no horizontal ficam num terço da tela (o pregador livre), no
    vertical acima da área da legenda e longe dos botões da direita, no quadrado mais ao centro.
  - **Cor do vídeo:** cinema (sombras azuladas, pele alaranjada), dourado, quente, noite, suave, filme (com grão),
    retrô, frio, P&B dramático ou vivo.
  - **✨ Direção de arte com o Claude** (com a IA ligada): ele **vê 4 quadros do corte** já no formato final (onde está o
    pregador, cores e luz da cena) e desenha a identidade do corte inteiro: a **legenda de todas as falas** (fonte,
    cores, contorno/tarja, palavras por vez, animação, posição e palavras-chave em destaque), a **tipografia das frases
    de impacto** (um par de fontes que contrasta e cores do conceito, sempre do mesmo lado — o oposto ao do pregador —
    e com a mesma entrada), qual palavra de cada frase entra grande, cartelas, efeitos com respiro e a cor do vídeo.
    O servidor confere tudo (fontes iguais, texto em cima do pregador, frases coladas, efeitos sobrepostos).
  - **Leitura garantida:** em toda legenda sem tarja, o contorno sempre contrasta com a letra (letra branca → contorno
    escuro) e tem espessura mínima. Na direção de arte, o Studio mede a claridade do fundo onde a legenda e as frases
    ficam e, se a letra não contrastar, engrossa o contorno e põe uma tarja suave (fundo branco com letra branca não
    passa).
  - **✨ Sugerir tudo com o Claude** (versão anterior, mesma ideia): ele lê a fala e monta a edição inteira — frases, cartelas,
    efeitos e cor e, conforme as opções **Com/Sem**, imagens de apoio, efeitos sonoros e música. O que você fez à mão
    fica. Ctrl+Z desfaz.
  - A prévia imita os efeitos; a exportação faz o mesmo com o ffmpeg (`lib/render.js`: `LOOKS`, `fxChain`,
    `animTag`). O código da gaveta fica em `public/editor/impacto.js`. Cada palavra também aparece em Texto e
    Camadas para ajustes finos, e todo texto ganhou a opção **Entrada** (animação).
- **Gaveta Apoio** (imagens de apoio / B-roll, no editor do corte): fotos e vídeos grátis do **Pexels** que ilustram a
  frase, em **tela cheia** ou num **cartão** com borda branca (o vídeo de trás escurece), em **P&B** por padrão e,
  na foto em tela cheia, com **zoom lento**.
  - **✨ Sugerir imagens com o Claude:** ele escolhe de 2 a 5 momentos com imagem concreta (mãos, queda, tempestade),
    já busca no Pexels e mostra as opções de cada um; um toque escolhe.
  - **Buscar** à mão (fotos ou vídeos); um toque põe no ponto onde o vídeo está. Início, fim, tela cheia/cartão, P&B
    e zoom se ajustam na lista "No corte".
  - Precisa de uma chave grátis no `install/equipe.env`: **Pixabay** (`PIXABAY_API_KEY=`; crie a conta em pixabay.com
    e copie a chave em pixabay.com/api/docs) ou **Pexels** (`PEXELS_API_KEY=`; o Pexels pausou as chaves novas em
    nov/2026). Com as duas, vale o Pexels. A chave fica só no servidor. O que é usado é baixado uma vez para `data/broll/` (`lib/pexels.js`); a gaveta é
    `public/editor/apoio.js` e a exportação está em `lib/render.js`.
- **Gaveta Som** (no editor do corte):
  - **Efeitos sonoros** de verdade, do Freesound, só em domínio público (CC0): whoosh, boom, batida, subida,
    reverso, pop, clique, sino, coração, coral, vento e trovão. Cada tipo tem uma busca pronta e o melhor som vira o
    da equipe; **⇄ Trocar** mostra outras opções (vale para todos os cortes) e dá para **buscar qualquer efeito**
    (aplausos, passos…). Sem a chave do Freesound, os seis básicos são gerados no Studio. `lib/audio-lib.js`,
    guardados em `data/sfx/`. ▶ ouve, + põe no ponto do vídeo; tempo e volume ajustáveis.
  - **⚡ Som automático:** whoosh nas palavras de impacto e nas imagens de apoio, boom nas cartelas, batida no zoom e na
    tremida, clique no flash e subida antes do P&B.
  - **Música de fundo:** do **Freesound** (só licenças livres: CC0 ou CC BY, com o crédito pronto para copiar) usando a
    mesma `FREESOUND_API_KEY` do Editor avançado, ou enviada do computador (MP3, M4A, WAV, OGG). Volume, "abaixar
    quando ele fala" (a música abaixa sozinha sob a voz) e de que segundo da música começar. Fica em `data/music/`.
  - **✨ O Claude escolhe a música:** ele lê a fala, diz o clima e já busca as opções.
  - Na exportação, a voz, os efeitos e a música são misturados com o ffmpeg (`amix` e `sidechaincompress`), sem
    mudar o volume da voz. A gaveta é `public/editor/som.js`.
- **Legenda palavra por palavra (padrão):** estilos prontos na categoria *Palavra por palavra* (Branco forte, Amarelo
  viral, Acumulando, Etiqueta, Dourado, Revista, Limpo acumulando, Neon, Escrita à mão, Condensada). Cada palavra entra
  no tempo em que é dita com um **quique** (entra pequena, passa do tamanho e assenta em ~0,18 s), as palavras-chave da
  fala ganham cor e ficam maiores, e no 9:16 a legenda fica a 22% da borda de baixo (fora da área que o Instagram cobre).
  A direção de arte do Claude escolhe um desses estilos pelo conceito e **varia entre os cortes** da mesma pregação.
- **Direção de arte no padrão dos cortes virais de pregação:**
  - **Câmera dinâmica (punch-in):** a cada frase (pontuação ou pausa, planos de 2,2 a 6 s) o vídeo corta seco para
    115% (um pouco acima do centro, no rosto) e volta, como se fossem duas câmeras. Tipo de efeito `punch`, num ramo só
    do ffmpeg; na gaveta Impacto aparece como "Câmera dinâmica" (✕ tira tudo) e dá para pôr à mão ("Câmera perto").
  - **Título-gancho no topo:** a IA escreve a promessa do corte (3 a 7 palavras) e a palavra de destaque fica sozinha
    no meio, maior e na cor do conceito; fica o corte todo ou só os 4 primeiros segundos.
  - **Menos e melhor:** a IA só usa efeitos sóbrios (push, P&B, escurecer, luz quente, brilho, só vermelho, pull,
    zoom curto, surgir do preto) — de 0 a 3 por corte, com 3 s entre eles; 2 a 4 frases de impacto com 4,5 s de
    respiro e no máximo 1 cartela. Glitch, VHS, mosaico, tremida, flash, rastro e filme antigo ficam só na mão.
  - **Sons comedidos:** whoosh discreto nas frases, batida grave na cartela, subida antes do P&B; 2 s entre sons.
- **Referências da equipe (os dois cortes que a equipe gravou como modelo):**
  - **Frase que se revela:** a frase de 3 a 6 palavras numa sans pesada de letras juntas, minúscula, alinhada à esquerda;
    cada palavra surge do desfoque quando é dita e a frase vai se completando.
  - **Faixa preta embaixo** (Formato → "Faixa preta embaixo", ou layout `painel` da direção de arte, ou o efeito
    "Faixa preta" num trecho): o pregador em cima e o texto no preto, que esconde púlpito, chão e flores; com a frase
    alinhada à esquerda, ela começa no topo do preto e cresce para baixo.
  - **Palavra gigante:** o texto corrido pequeno e discreto, e a palavra-chave sozinha, gigante, em Anton inclinada e
    maiúscula, entrando com borrão de movimento (modo de legenda `mixed`).
  - **Look Vinho (palco):** vermelho escuro, contraste alto, cantos escuros.
  - A direção de arte trata esses como os favoritos da equipe (estilos `Referência/…`, `layout`, look `vinho`).
- **Modo cinematográfico (docs/estudo/07):** look **Cinematográfico** (tira a nitidez dura do digital, curva em S suave,
  brancos que não estouram, sombras frias e altas quentes, cor 12% menos saturada, vinheta sutil, grão de filme só no
  brilho) — padrão dos cortes novos e o preferido da direção de arte; estilos de legenda **Cinema** (serifa elegante,
  3 palavras em fade, palavra-chave em itálico dourado); aproximação lenta com ease (8%); exportação em CRF 19.
- **Estudo de design (docs/estudo/):** guia mestre + 6 relatórios (ofício do editor, tipografia, cores, marketing,
  mercado de cortes BR, animação e som) com as fontes. O que entrou no Studio a partir dele: escolha de trechos com as
  regras dos editores (uma ideia, começa na frase mais forte, termina na recompensa, 30–60 s, teste dos 60 s, sem
  "corte gotcha"); texto do post com palavra-chave, pergunta/"envie para alguém" e 2–5 hashtags específicas; quique da
  legenda sutil (88%→106%→100%); zoom de ênfase 8%; palavras-chave em ~1 a cada 10; legenda no 9:16 a 28% da borda
  (fora da interface); imagens de apoio de 1–3 s a partir dos 3 s; música padrão a ~−18 dB; até 3 efeitos sonoros.
- **Design v4 (pedidos da equipe):**
  - **Sem título fixo no topo e sem os mini zooms automáticos** (a câmera dinâmica saiu da IA; "Câmera perto" ainda
    existe à mão no Impacto).
  - **Enquadramento mais aberto:** rosto com ~12% da altura no vertical, aproximação de no máximo 25%.
  - **Nenhum texto passa da tela:** `public/fonts/metrics.json` tem a largura real de cada letra de cada fonte (tirada
    dos arquivos com fontTools). As frases de impacto são medidas com isso; e, na exportação e na prévia, um texto que
    passaria de 92% da largura diminui e é puxado para dentro da borda — em qualquer formato.
  - **Cores:** a IA pode usar uma segunda cor de destaque (`kc2`), alternando nas palavras-chave, e cores diferentes
    na palavra grande e nas pequenas do impacto — quando valorizar; num corte sóbrio, uma cor só.
  - **Imagens de apoio:** cartão com cantos arredondados, um pouco acima do meio (não cobre a legenda), com o vídeo
    de trás desfocado e escurecido; foto em tela cheia com aproximação lenta. A IA põe de 1 a 3 imagens, na palavra
    concreta, nunca nos 2 primeiros nem nos 2 últimos segundos.
- **Design v3:**
  - **Enquadramento automático:** a IA diz onde está o rosto nos quadros; o editor aproxima (Formato → Aproximar,
    até 60%) e põe o rosto no terço de cima. As frases de impacto vão para fora do rosto (no peito, acima da
    legenda) e a palavra grande ocupa a largura da tela.
  - **Cartela** com vinheta e grão de filme, em tons curados (preto, café, vinho, azul noite, verde, creme).
  - **Cores curadas:** destaque e cartela saem de paletas que funcionam sobre vídeo (amarelo ouro, dourado, vermelho,
    creme, azul céu...).
  - **40 fontes** (17 novas: Fraunces, Bodoni Moda, Cinzel, Teko, Big Shoulders, Unbounded, Bricolage, Libre
    Baskerville, Instrument Serif, Yeseva One, Alfa Slab One, Allura, Pinyon Script, Sacramento, Lobster, Marcellus,
    Prata), todas OFL, instância estática com o nome de família do app.
  - **Duas fontes na legenda:** as palavras-chave podem entrar numa segunda fonte (`kf`, e itálico `ki`), em
    minúsculas e um pouco maiores: estilos Editorial, Clássico, Cartaz e Acumulando editorial; em Personalizar →
    "Fonte das palavras-chave".
  - **Liberdade total** (Impacto → Direção de arte): o Claude ignora estilos prontos, paletas e o que a equipe já
    tinha feito, e desenha a legenda do zero (qualquer fonte, mistura, cores livres).
  - **Imagens de apoio conferidas:** a busca vai em inglês (antes o Pixabay buscava o texto em inglês como se fosse
    português) e o Claude **vê** as 4 primeiras opções de cada momento e escolhe a que ilustra a frase, ou nenhuma.
- **ffmpeg com legenda:** se o ffmpeg encontrado não tem a libass, o Studio procura outro no Mac (Homebrew em
  `/opt/homebrew/bin` ou `/usr/local/bin`) que desenhe legenda e usa esse. Desde jan/2026 o `ffmpeg` do Homebrew vem enxuto, sem libass: o completo é o
  `ffmpeg-full` (o `iniciar.command` instala sozinho quando falta; o Studio acha em `/opt/homebrew/opt/ffmpeg-full`).
- **Transcrição mais precisa:**
  - Na Groq, o modelo padrão passou a ser o **whisper-large-v3** (completo), que erra menos que o turbo em nomes e
    palavras da Bíblia (`GROQ_WHISPER_MODEL` troca).
  - **Vocabulário da igreja** (Transcrição → Vocabulário, em `data/vocabulario.txt`): nomes de pastores, ministérios
    e termos da casa vão como dica para o Whisper, junto com os livros da Bíblia e termos comuns.
  - **Áudio tratado** antes de enviar: corta o grave do ar-condicionado e o chiado e iguala o volume (64 kbps).
  - A transcrição **não passa mais pelo Claude**: a revisão de texto que existia tirava a legenda do tempo do áudio
    (quando a correção mudava a quantidade de palavras, o tempo de cada uma era estimado). A IA fica só nos cortes e
    no editor do corte. Numa pregação que já tinha sido revisada, **↩ Desfazer revisão da IA** (Transcrição) volta o
    texto original e os tempos do reconhecimento de voz.
- **Aba Gastos** (menu lateral): quanto o Studio gastou no mês com cada API — Claude (tokens × preço oficial), OpenAI,
  Groq (minutos de áudio da transcrição e tradução) — e o uso dos serviços grátis (Pixabay, Pexels, Freesound, Vercel
  Blob). Por serviço, por recurso do Studio (direção de arte, cortes, transcrição…), por dia, as últimas chamadas,
  limite mensal com aviso e cotação do dólar. Os preços ficam editáveis (os da OpenAI/Groq são estimativas). Registro em
  `data/usage.jsonl` (`lib/usage.js`); a fatura oficial continua no painel de cada empresa.
- **Barra da prévia**: Ímã, Raio-X (X), Guias (G: centro, terços e, no 9:16, a área que o Instagram/TikTok cobre) e
  Centralizar. A legenda se arrasta direto no vídeo.
- **Disposição da frase de impacto** (gaveta Impacto → Disposição; a direção de arte escolhe sozinha por frase):
  **Editorial** (frase pesada branca + parte-chave em serifa itálica dourada, alinhada à esquerda), **Bloco** (uma
  palavra por linha, todas da mesma largura, condensada), **Na faixa preta** (o pregador em cima, a frase grande à
  esquerda no preto embaixo) e **Blackout** (a tela escurece, só a frase-chave fica, a voz continua). Blackout: no
  máximo 1 por corte, só numa frase curta e forte (até 7 palavras), nunca nos 3 primeiros segundos — se o corte não
  tem essa frase, não leva. Linhas empilhadas pela altura real das letras, prévia igual à exportação. O padrão é o
  Empilhado, com o par de fontes do corte (frases de até 8 palavras, como no corte que a equipe aprovou).
  Tela cheia por padrão (a faixa preta só nas frases "Na faixa preta"); blackout em preto 100% sólido, entrando em
  0,12 s e saindo em 0,18 s. Limite por corte (para não parecer que usou todo recurso): além do empilhado, no máximo
  uma frase com outra disposição e um blackout; no máximo 2 famílias de fonte (as frases de impacto usam as fontes da
  legenda). Ao refazer a direção de arte, "Manter a legenda atual" (ligado por padrão quando o corte já tem desenho)
  deixa a legenda aprovada e refaz só frases, blackout e efeitos. Na prévia, legenda e textos atualizam a cada quadro (antes, ~4 vezes por segundo: entravam aos trancos).
- **Salvar grava no próprio corte** (editou, ficou): sem cópias "· versão N".
- **Sem mudar a luz no meio do corte**: a direção de arte só usa movimento de câmera (push/pull) — nada de escurecer,
  clarear, P&B ou cor trocando no meio. Os textos entram já 100% visíveis (só o tamanho ou o desfoque anima): antes
  esmaeciam por cima da sombra e apareciam cinza por uns quadros.
- **Frase de impacto (escolha da equipe)**: padrão **Linhas** — a frase em linhas inteiras e centralizadas (o que vem
  antes da palavra forte numa linha, a palavra forte grande na cor de destaque, o resto numa linha); **Bloco** — as
  linhas todas na mesma largura, em maiúsculas, para no máximo 1 frase forte por corte; **Blackout** — no máximo 1.
  Editorial e Na faixa preta continuam na gaveta para usar à mão (a IA não usa).
- **Fontes padrão da legenda**: Poppins ExtraBold, com as palavras-chave em Playfair Display Black itálica (a direção de
  arte usa sempre estas, fora da Liberdade total; o estilo padrão "Branco forte" também). Uma cor só nas
  palavras-chave, a mesma no vídeo inteiro (sem a segunda cor alternando).
- **Artes salvas** (gaveta Arte → "Artes salvas"): a logo Nova Vida Botafogo vem com o app e as artes importadas
  (clique, arraste ou cole um PNG transparente; do Canva, *Compartilhar → Baixar → PNG* com *Fundo transparente*) ficam
  salvas e **desligadas**. Em cada uma: **Neste corte** (só no corte aberto) ou **Em todo corte** (entra sozinha em
  todos; no painel da esquerda, "Artes fixas" tira de um corte). Lista em `data/fixed-arts.json` (`lib/fixed-arts.js`).
- **Música do YouTube**: na gaveta Som, cole o link e o Studio baixa só o áudio (yt-dlp, até 15 min) para a biblioteca
  de músicas. "Começar a música em" é uma barra em min:seg, com "Ouvir daqui".
- **Vídeos da equipe no corte** (gaveta **Vídeos**): envie vinhetas, encerramentos, testemunhos (MP4, MOV ou WebM, até
  400 MB); ficam salvos em `data/videos/` (`lib/user-videos.js`). Em cada um: **+ Neste momento** (entra por cima, em tela
  cheia, no tempo atual do corte; "Som do vídeo" liga o som dele e silencia a voz naquele trecho; "Esconder a legenda", ligado por padrão, tira a legenda enquanto o vídeo aparece) ou
  **+ No fim** (encerramento, depois que o corte acaba, com o som dele; num formato diferente ganha barras pretas). Dá
  para escolher de que ponto do vídeo começar e quanto tempo usar. A prévia mostra o vídeo por cima; o encerramento tem
  "▶ Ver o encerramento".
- **Vídeo do Google Drive** (gaveta Vídeos): cole o link do arquivo; público baixa direto, privado pede o login do Google
  (com o cliente OAuth configurado) — senão, deixe como "Qualquer pessoa com o link". Até 1 GB. "Som do vídeo" vale
  também no encerramento (desligado, fica em silêncio).
- **Velocidade por trecho** (painel Velocidade → "Velocidade por trecho"): ex. de 2:09 a 3:00 em 1,5x; antes e depois
  vale a velocidade do corte. A prévia toca cada trecho na velocidade dele; a exportação muda a velocidade de forma
  contínua (sem cortar e emendar, sem mudar o tom da voz), depois da legenda e dos textos. A música de fundo entra
  depois da velocidade, sempre no ritmo normal (não acelera e volta junto com a voz). O contador embaixo do vídeo fica
  no tempo do corte (a mesma referência dos trechos e dos vídeos); quanto o vídeo final vai ter aparece à parte,
  em "Final: m:ss" (velocidade, trechos removidos e encerramento).
- **Vídeo inserido na barra do tempo**: cada vídeo posto "Neste momento" vira um bloco laranja na barra embaixo do
  vídeo. Arraste para mudar onde entra; puxe a ponta direita para mudar quanto tempo fica (até o fim do vídeo).
  O encerramento ("No fim") aparece na barra logo depois do fim do corte, e a prévia toca o corte e segue direto
  para o encerramento. O vídeo inserido e a música acompanham a velocidade da prévia (sem pular).
- **Música de fundo — quando toca**: na gaveta Som, "Entra aos" e "Sai aos" (minutos:segundos do corte, ou "Agora"
  para usar o ponto do vídeo). Com "Até o fim de tudo" ligado (o padrão), a música vai até o vídeo acabar, inclusive
  por cima do encerramento. A prévia segue a mesma minutagem. O MP3 ("só o áudio") sai com a mesma mistura do vídeo:
  música, efeitos, vídeos da equipe e encerramento (antes saía só a voz).
- **Prévia sem a música original** ("Deixar só a voz", painel Remover música): na primeira vez o Studio separa a voz
  do trecho do corte em segundo plano (`lib/voice-sep.js`, guardada em `clips/voz/`) e a prévia passa a tocar só a voz,
  para ouvir a música nova sem a antiga por baixo. A exportação reaproveita a mesma voz separada (não roda o modelo de
  novo). Rotas: `POST /api/uploads/<id>/clips/<corte>/voice` (202 enquanto separa, 200 com o endereço quando pronta).
- **Som sem buracos nas emendas**: trechos removidos e pausas tiradas são cortados no quadro exato (30 por segundo),
  então não sobra silêncio nem atraso em cada emenda; na velocidade única (ex.: 1,05x) o som fica junto da boca; a
  passagem para o encerramento tem um fade curto, sem estalo; gravação mono não perde volume.
- **Zoom lento (aproximar/afastar/pulso)** anda suave e centralizado, quadro a quadro, sem saltos.
- **Vídeos de celular**: MOV antigo, MKV, HEVC e WebM gravado no navegador são aceitos e, quando o Safari não toca o
  formato, o Studio converte na hora do envio. Vídeos HDR do iPhone saem com a cor certa (sem ficar lavados).
- A sugestão de efeitos do Claude não usa mais o "Mosaico" (no rosto do pregador parecia defeito); ele continua
  disponível para escolher na mão.
- **Versículos na legenda**: a direção de arte reconhece a citação ("Mateus capítulo 2, verso 3") e corrige a escrita
  — livro com maiúscula, vírgula, texto lido entre aspas — só mudando maiúscula, pontuação e aspas da mesma palavra,
  então cada palavra mantém o tempo exato da fala (texto corrigido com o mesmo número de palavras não perde a sincronia).

### A pregação inteira não fica guardada

Fica salvo só o link. O vídeo baixado continua no computador enquanto você estiver usando, então dá
para fazer quantos cortes quiser sem baixar de novo. Depois de 7 dias sem uso ele é apagado; a
transcrição, a minutagem e os cortes prontos continuam. Se precisar do vídeo outra vez, o app mostra
um aviso com o botão **Baixar de novo**.

- Para apagar antes: em **Pregações**, menu `⋮` do envio → **Liberar espaço**.
- Arquivos enviados direto do computador (sem link) nunca são apagados automaticamente.
- Se o vídeo sair do ar na origem, os cortes já feitos continuam, mas não dá para baixar de novo.

## Editor avançado

Um editor de vídeo livre, para quando alguém quiser editar um vídeo qualquer: importar mídias, montar na linha do
tempo, pôr textos, legendas, sons e efeitos, e exportar. Ele soma ao fluxo de cortes; a edição dos cortes continua no
CapCut.

- Abre pelo item **Editor avançado** na barra lateral, numa aba nova (`/editor-avancado/`).
- Os projetos e as mídias ficam salvos no navegador daquele computador. Não vão para o Drive nem para outros
  computadores; o vídeo exportado é baixado como qualquer arquivo.
- A aba **Sons** busca efeitos sonoros no Freesound com a chave `FREESOUND_API_KEY` do `equipe.env`. Sem a chave, só
  essa aba fica sem busca.
- O editor é o projeto [invb-editor](https://github.com/allanbfr77/invb-editor) (baseado no OpenCut). Os arquivos
  dele ficam prontos em `public/editor-avancado/`, gerados, nunca editados à mão. Para atualizar: no invb-editor, rode
  `bun run build:studio` (com o invb-studio na pasta ao lado); depois commite `public/editor-avancado/` aqui.

## Instalação em cada computador

1. Baixe o projeto (botão **Code → Download ZIP** no GitHub) e descompacte.
2. Coloque o arquivo `equipe.env`, recebido de quem configurou, dentro da pasta `install`.
3. Dê dois cliques em:
   - **Windows:** `install\iniciar.bat`
   - **Mac:** `install/iniciar.command`
     (na primeira vez o Mac pode bloquear: clique com o botão direito → **Abrir**)
     Se o Mac disser que o arquivo não pode ser executado, ele perdeu a permissão no caminho (acontece
     com ZIP criado no Windows ou pasta sincronizada). Abra o Terminal, digite `chmod +x ` (com o
     espaço no fim), arraste o arquivo `iniciar.command` para a janela e aperte Enter.

Na primeira vez o arquivo instala o que faltar (Node, ffmpeg e yt-dlp). No Windows ele pede para
fechar a janela e abrir de novo depois de instalar. Nas vezes seguintes ele atualiza o yt-dlp e
abre o app no navegador. Se a pasta veio do GitHub por `git clone`, ele também busca a versão nova do app sozinho. Deixe a janela preta aberta enquanto usa.

Se a configuração da equipe mudar, basta trocar o `equipe.env` na pasta `install`: o arquivo de início
aplica a versão nova na próxima vez que for aberto. Por isso, não edite o `.env` à mão quando houver
um `equipe.env`; a alteração seria substituída.

Pré-requisitos do instalador automático: **winget** no Windows (já vem no Windows 11 e no 10
atualizado) e **Homebrew** no Mac (https://brew.sh).

> Estes dois arquivos de início ainda não foram executados em um Windows nem em um Mac de verdade.
> Na primeira instalação, se algo falhar, a mensagem na janela diz o que faltou.

## Configuração única da equipe

Feita uma vez, por uma pessoa. O resultado é o arquivo `install/equipe.env`
(modelo em `install/equipe.env.example`), repassado aos colegas por um canal privado.

1. **Senha do app:** escolha uma com pelo menos 10 caracteres (`INVB_PASSWORD`).
2. **Transcrição:** crie uma chave gratuita em https://console.groq.com/keys (`GROQ_API_KEY`).
   Para não ficar parado quando ela bater no limite, coloque uma chave reserva de outra conta em
   `GROQ_API_KEY_RESERVA` (e, se quiser, `GROQ_API_KEY_RESERVA_2`…): o app troca para ela na hora.
3. **Pasta dos cortes:** crie a pasta no Drive, compartilhe com a equipe como **Editor** e copie o
   final do link (`https://drive.google.com/drive/folders/ESTE_TRECHO`) para `DRIVE_CUTS_FOLDER_ID`.
4. **Login do Google** (https://console.cloud.google.com):
   1. Crie um projeto.
   2. Em **APIs e serviços → Biblioteca**, ative a **Google Drive API**.
   3. Em **Tela de permissão OAuth**, escolha **Interno** se todos usam contas da mesma organização
      Google Workspace. Caso contrário, escolha **Externo**, deixe em modo de teste e adicione os
      e-mails da equipe como **usuários de teste**.
   4. Em **Credenciais → Criar credenciais → ID do cliente OAuth**, tipo **Aplicativo da Web**.
      Em **Origens JavaScript autorizadas**, adicione `http://127.0.0.1:4321`.
   5. Copie o **ID do cliente** para `GOOGLE_CLIENT_ID`.

O envio ao Drive pede acesso completo ao Drive da conta, porque a permissão mais restrita do Google
não deixa gravar em uma pasta criada por outra pessoa. O acesso vale só enquanto a aba está aberta
e não fica salvo em disco.

> O envio real ao Drive foi testado apenas contra uma simulação da API do Google. Faça um envio de
> teste depois de configurar.

## Recursos de IA (opcional, por computador)

Quem tiver uma chave da API do Claude ou da OpenAI pode ativar os recursos de IA só no próprio computador.
O app usa a que tiver chave; com as duas, vale o Claude, e `AI_PROVIDER=openai` troca.

1. Copie `install/pessoal.env.example` para `install/pessoal.env`.
2. Preencha `ANTHROPIC_API_KEY` (Claude) ou `OPENAI_API_KEY` (OpenAI) com a sua chave.
3. Feche e abra o app.

Com a chave, os cortes da aba **Automáticos** passam a ser escolhidos pelo Claude logo depois da
transcrição: até 6 trechos, cada um com uma nota de 0 a 100 pela força como pregação. A IA procura momentos
de ensino, exortação e reflexão sobre a Palavra, e não escolhe oração, louvor, avisos nem ofertas. Os trechos
de texto pré-feito da análise local deixam de aparecer; se a IA falhar, a aba fica vazia e a tela mostra o
motivo com o botão **Tentar de novo com IA**. A aba **Manuais** guarda só os cortes que você cria.

A página **Cortes** ganha também o botão **✨ Sugerir cortes com IA**: o Claude lê a transcrição e
acrescenta mais cortes à aba Automáticos, cada um com título, nota e o motivo da escolha. Cada corte ganha também o botão
**✨ Legenda**, que escreve a legenda do Instagram a partir do que foi dito naquele trecho, no modelo aprovado pela
equipe. Ela sempre abre com o convite "Esse vídeo falou com você? Te esperamos no culto de [dia], às [horário]! 🙏"
(a equipe troca [dia] e [horário] pelo culto certo; o app avisa ao copiar se ainda estiverem lá) e segue com a pergunta
ou verdade central (🤔), a mensagem do pregador com 🙌 e o versículo entre parênteses quando ele foi citado, e
"Compartilhe com alguém que precisa…" 🤍. São 5 hashtags (o limite do Instagram), em minúsculas e com acentos
(#palavradedeus, #fé): 2 das mais buscadas do conteúdo cristão e 3 do tema, sem #fyp/#viral. "Copiar legenda do
Instagram" copia a legenda com as hashtags no fim, pronta para colar; dá para
ajustar, usar o título no corte ou pedir outra versão.

Na mesma janela vem o texto do **YouTube Shorts**, separado do Instagram, porque lá as pessoas acham os vídeos pela
busca: um título que começa pela palavra-chave do tema, uma descrição com essa palavra na 1ª frase e o convite para
se inscrever, 3 hashtags (#shorts e 2 do tema, que aparecem acima do título) e de 10 a 15 **tags** (as buscas reais do
tema, sem #, até 500 caracteres) para o campo "Tags" do YouTube Studio. Cada campo tem o seu botão de copiar. Cortes que
já tinham legenda ganham o botão **Gerar texto do YouTube**, que cria só essa parte e mantém a legenda do Instagram como
está. O texto que vai para o Drive junto do corte traz as duas partes. Sem a chave, esses botões não aparecem.

- O `pessoal.env` é só seu: não vai para o GitHub e não deve ser repassado junto com o `equipe.env`.
- Cada pregação processada faz uma chamada ao Claude, cobrada na conta dona da chave, mesmo que você não
  use os cortes. Cada "Sugerir cortes", "Gerar texto" e "Tentar de novo" é outra chamada. O modelo usado é o Claude Opus 5.5.
- A transcrição da pregação é enviada à API da Anthropic para ser analisada.

## Transcrição Local rápida no Mac com chip M (opcional)

A transcrição **Local** roda no próprio computador, sem limite de uso. No Mac com chip M (M1, M2, M3...), ela pode
usar a GPU do chip (mlx-whisper), o que a deixa várias vezes mais rápida que a versão só de CPU. Assim ela serve de
reserva de verdade quando a Groq estiver no limite.

Para instalar, rode uma vez, com dois cliques: `install/instalar-transcricao-local.command`. Ele baixa cerca de
1,6 GB para a pasta `.venv-whisper` do projeto (modelo `whisper-large-v3-turbo`; `WHISPER_MLX_MODEL` troca).
Depois feche e abra o app e escolha **Local** na transcrição. Se a pasta não existir, o Local continua usando o
faster-whisper, como antes.

## Remover música (opcional, por computador)

No editor do corte, na seção **Áudio**, a chave **Remover música** usa um modelo de IA que separa a voz da
música e roda no próprio computador, sem enviar áudio para fora e sem custo por uso.

Para liberar essa opção, rode uma vez, com dois cliques:

- **Mac:** `install/instalar-voz-ia.command`
- **Windows:** `install\instalar-voz-ia.bat`

Ele baixa cerca de 1 GB para a pasta `.venv-voz` do projeto. Depois, feche e abra o app. A exportação com
**Remover música** demora mais: nos testes, perto de 12 segundos para um corte de 20 segundos.

## Sincronia automática (opcional, por computador)

Quando o som do vídeo vem adiantado ou atrasado em relação à boca, o editor do corte acha e corrige sozinho: na
seção **Sincronia do áudio**, clique em **✨ Detectar automaticamente**; para a pregação inteira (vale para todos os cortes), use o botão **🔊 Sincronia** na página **Cortes**. O app compara o movimento da boca com o som
(modelo SyncNet, no próprio computador) e, se a medida for segura, já deixa o ajuste no controle; confira com
**Testar** e exporte. Se não der para medir (rosto pequeno ou de lado, microfone na frente da boca, sem fala, atraso
que muda ao longo do vídeo), ele explica o motivo e não mexe em nada.

Para liberar o botão, rode uma vez, com dois cliques:

- **Mac:** `install/instalar-autosync.command`
- **Windows:** `install\instalar-autosync.bat`

Baixa cerca de 1 GB para a pasta `.venv-sync` e dois modelos (55 MB) para `models/autosync`. Depois, feche e abra o
app. Cada análise leva de 25 a 45 segundos. Detalhes, testes e limitações em `docs/autosync.md`.

## Para quem desenvolve

- Uma única dependência npm, o SDK oficial da Anthropic, carregada só quando há chave. `npm start` sobe o servidor; `npm test` roda os testes (`node --test`).
- Variáveis de ambiente: veja `.env.example`.
- Onde fica cada coisa no servidor:
  - `server.js`: só liga o app (telas de `public/`, encaminha `/api`, preparação ao abrir).
  - `lib/config.js`: configuração, chaves, serviços de transcrição e de IA, versão.
  - `lib/store.js`: dados das pregações em disco, execução de programas (ffmpeg, yt-dlp) e a fila de trabalhos.
  - `lib/http.js`: login e respostas (JSON, corpo do pedido, envio de arquivos).
  - `lib/media.js`: o vídeo original (YouTube, Drive, cópia de prévia, capa, limpeza).
  - `lib/transcribe.js`: transcrição local ou na nuvem e o passo a passo de uma pregação nova.
  - `lib/render.js`: exportação do corte com o ffmpeg.
  - `lib/routes.js`: as rotas da API. As do vídeo e da sincronia ficam em `lib/routes-media.js`; as de cortes e IA, em `lib/routes-clips.js`.
- Onde fica cada tela (`public/app/`, carregadas nessa ordem pelo `index.html`; conversam pelo objeto `window.INVB`):
  - `core.js`: atalhos de DOM, ícones, estado, chamadas ao servidor, avisos, janelas e menus.
  - `shell.js`: o vídeo e o player de baixo, o menu lateral e os atalhos I/O.
  - `home.js`: início, lista de pregações, envio do link ou arquivo, resumo e a tela de entrada.
  - `transcript.js`: transcrição. `clips.js` e `clips-actions.js`: cortes. `extras.js`: capítulos, emoções e diagramas.
  - `public/app.js`: o roteador (qual endereço abre qual tela).
- O editor do corte (`public/editor/`): `editor.js` (estado, estrutura, salvar e exportar), `preview.js` (prévia, teste de
  sincronia, linha do tempo e imagens por cima), `left.js` (painel da esquerda) e `drawers.js` (gavetas da direita). As
  partes dividem o objeto `shared`.
- Testes do servidor: `test/server-*.test.js`, por assunto, com os ajudantes em `test/helpers.js`.
- Formato do código: o JavaScript segue o Prettier, com as regras de `.prettierrc.json`. Para reformatar depois de mexer:
  `npx prettier --write .` (o CSS e os arquivos de texto ficam de fora, pelo `.prettierignore`).
- Estilos (`public/css/`, nessa ordem): `base.css` (variáveis e o básico), `app.css` (as telas), `editor.css` (o editor do
  corte) e `theme.css` (identidade da igreja e os modos claro e noturno).
- Legenda: `public/caption-styles.js` é a fonte única dos estilos e das fontes, usada pela prévia (navegador) e pela
  exportação (`lib/render.js`). `public/css/fonts.css` carrega as fontes de `public/fonts/`; as da equipe estão em `lib/fonts.js` (servidor) e em
  `public/editor/arte.js` (editor, junto com a gaveta Arte).
- Lógica testável em `lib/`: `lines.js` (linhas curtas), `cutlist.js` (ida e volta com o Claude),
  `drive.js` (importar e enviar), `kit.js` (legenda e texto do corte), `cleanup.js` (limpeza do original), `claude.js` (IA), `autosync.js` (sincronia automática), `analyze.js`.
- O projeto e o plano desta mudança estão em `docs/superpowers/`.

## Skills do Claude Code (para quem programa o Studio)

O projeto traz as skills do [HyperFrames](https://github.com/heygen-com/hyperframes) (HeyGen, código aberto,
Apache 2.0) em `.claude/skills/`: fazer vídeo a partir de HTML/CSS/JS (vinhetas, cartelas, títulos animados,
legendas, gráficos) e renderizar em MP4 no próprio computador. Ao abrir o Claude Code nesta pasta, elas aparecem
sozinhas: `/hyperframes` (fazer ou editar um vídeo), `/hyperframes-cli`, `/hyperframes-registry` (uns 450 blocos
prontos: transições, legendas, títulos), `/media-use` (música, voz, imagens), `/reverse-any-video` (refazer um vídeo de
referência) e `/style-sampling`.

- Precisam de Node.js 22.19+ e FFmpeg (os mesmos do Studio). O que usa a HeyGen (avatar, voz) pede conta; o resto é
  grátis e local.
- Na primeira vez, a skill pergunta se pode mandar uma nota de uso para a HeyGen; dá para dizer que não.
- A versão instalada fica anotada em `skills-lock.json`. Para atualizar: `npx skills update -p`.
