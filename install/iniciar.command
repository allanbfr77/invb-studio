#!/bin/bash
# INVB Studio no Mac: dê dois cliques neste arquivo.
# Instala o que faltar (Node, ffmpeg, yt-dlp), atualiza o yt-dlp e abre o app no navegador.
cd "$(dirname "$0")/.." || exit 1

parar() { echo; echo "$1"; echo; read -r -p "Aperte Enter para fechar." _; exit 1; }

echo "== INVB Studio =="

# Atualização automática: quando a pasta veio do GitHub (git clone), busca a versão nova antes de abrir.
# Sem internet ou com arquivos alterados à mão, segue com a versão que já está aqui.
# O bloco fica entre chaves para o bash ler tudo antes de o arquivo mudar; depois de atualizar, o arquivo novo é executado do começo.
if [ -z "$INVB_ATUALIZADO" ] && [ -d .git ] && command -v git >/dev/null 2>&1; then {
  echo "Procurando atualização do app..."
  antes=$(git rev-parse HEAD 2>/dev/null)
  # O npm às vezes reescreve o package-lock.json sozinho, e essa alteração barrava a atualização. Ninguém edita esse arquivo à mão: volta ao original.
  git checkout -- package-lock.json >/dev/null 2>&1
  if git pull --ff-only --quiet >/dev/null 2>&1; then
    if [ "$antes" != "$(git rev-parse HEAD 2>/dev/null)" ]; then echo "App atualizado."; INVB_ATUALIZADO=1 exec /bin/bash "$0"; fi
  else
    echo "Não deu para atualizar agora (sem internet ou com arquivos alterados à mão). Abrindo a versão atual."
  fi
}; fi

# O Homebrew pode estar instalado sem estar no PATH desta janela.
for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
  if [ -x "$b" ]; then eval "$("$b" shellenv)"; break; fi
done

falta=""
command -v node >/dev/null 2>&1 || falta="$falta node"
command -v ffmpeg >/dev/null 2>&1 || falta="$falta ffmpeg"
command -v yt-dlp >/dev/null 2>&1 || falta="$falta yt-dlp"

if [ -n "$falta" ]; then
  command -v brew >/dev/null 2>&1 || parar "Falta instalar:$falta
Para instalar automaticamente é preciso o Homebrew. Abra https://brew.sh, copie o comando da página
inicial, cole no Terminal e, quando terminar, dê dois cliques neste arquivo de novo."
  echo "Instalando:$falta (só na primeira vez; pode levar alguns minutos)"
  # shellcheck disable=SC2086
  brew install $falta || parar "Não consegui instalar:$falta. Veja a mensagem acima."
else
  # O YouTube muda com frequência: yt-dlp desatualizado para de baixar.
  if command -v brew >/dev/null 2>&1 && brew list yt-dlp >/dev/null 2>&1; then
    echo "Atualizando o yt-dlp..."
    brew upgrade yt-dlp >/dev/null 2>&1 || true
  else
    yt-dlp -U >/dev/null 2>&1 || true
  fi
fi

# O Homebrew às vezes atualiza uma biblioteca (x265, por exemplo) sem atualizar o ffmpeg que depende dela. O ffmpeg
# continua instalado, mas não abre ("Library not loaded"). Reinstalar baixa a versão que combina com a biblioteca nova.
if command -v brew >/dev/null 2>&1; then
  for f in ffmpeg ffmpeg-full; do
    bin="$(brew --prefix)/opt/$f/bin/ffmpeg"
    if [ -x "$bin" ] && ! "$bin" -version >/dev/null 2>&1; then
      echo "O $f parou de abrir depois de uma atualização do Homebrew. Consertando (pode levar alguns minutos)..."
      brew update >/dev/null 2>&1
      brew reinstall "$f" >/dev/null 2>&1
      if "$bin" -version >/dev/null 2>&1; then echo "$f consertado."; else echo "Não consegui consertar o $f. No Terminal, rode: brew update && brew upgrade && brew reinstall $f"; fi
    fi
  done
fi

# Legenda no vídeo exportado precisa do ffmpeg com a libass. Desde jan/2026 o "ffmpeg" do Homebrew vem enxuto, sem
# ela; a versão completa é o "ffmpeg-full" (instalado à parte; o Studio encontra sozinho).
if command -v ffmpeg >/dev/null 2>&1 && ! ffmpeg -hide_banner -filters 2>/dev/null | grep -q " subtitles "; then
  ff=""
  for c in /opt/homebrew/opt/ffmpeg-full/bin/ffmpeg /usr/local/opt/ffmpeg-full/bin/ffmpeg; do [ -x "$c" ] && ff="$c"; done
  if [ -z "$ff" ] && command -v brew >/dev/null 2>&1; then
    echo "Instalando o ffmpeg completo (com legenda), só na primeira vez; pode levar alguns minutos..."
    brew install ffmpeg-full || echo "Não consegui instalar o ffmpeg-full agora. A legenda não sai no vídeo até instalar."
  fi
fi

versao=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null)
[ "${versao:-0}" -ge 20 ] || parar "O Node instalado é antigo (versão ${versao:-desconhecida}). É preciso a versão 20 ou mais nova.
No Terminal, rode: brew upgrade node"

# O equipe.env é a fonte da configuração: sempre que ele mudar, a mudança vale no próximo início.
if [ -f install/equipe.env ]; then
  if ! cmp -s install/equipe.env .env; then
    cp install/equipe.env .env
    echo "Configuração da equipe aplicada."
  fi
elif [ ! -f .env ]; then
  parar "Falta o arquivo de configuração da equipe.
Peça o arquivo equipe.env a quem configurou o INVB Studio e coloque na pasta install.
Depois dê dois cliques neste arquivo de novo."
fi

# Biblioteca do Claude: só é usada por quem tem a chave na configuração pessoal, mas instalar não custa nada.
if [ ! -d node_modules/@anthropic-ai/sdk ]; then
  echo "Instalando bibliotecas do app..."
  npm install --omit=dev --no-audit --no-fund --no-package-lock >/dev/null 2>&1 || echo "Aviso: não consegui instalar as bibliotecas. O app abre normalmente, só sem os recursos de IA."
fi

porta=$(grep -E '^PORT=' .env 2>/dev/null | tail -1 | cut -d= -f2 | tr -d '[:space:]')
porta=${porta:-4321}

echo "Abrindo http://127.0.0.1:$porta"
echo "Deixe esta janela aberta enquanto usa o app. Para encerrar, feche a janela."
(sleep 2; open "http://127.0.0.1:$porta") &
NODE_ENV= HOST=127.0.0.1 exec node server.js
