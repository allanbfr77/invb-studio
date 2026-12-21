#!/bin/bash
# INVB Studio: instala a transcrição Local rápida neste Mac (chip M1, M2, M3...). Rode uma vez, com dois cliques.
# Usa o mlx-whisper, que roda o Whisper na GPU do chip: várias vezes mais rápido que a versão só de CPU.
# Baixa as bibliotecas e o modelo (cerca de 1,6 GB) para a pasta .venv-whisper do projeto. O áudio não sai do computador.
cd "$(dirname "$0")/.." || exit 1

parar() { echo; echo "$1"; echo; read -r -p "Aperte Enter para fechar." _; exit 1; }

echo "== INVB Studio: transcrição Local (chip do Mac) =="

[ "$(uname -m)" = "arm64" ] || parar "Este Mac não tem chip M (Apple Silicon). A transcrição rápida só funciona nos Macs M1, M2, M3 ou mais novos."

for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
  if [ -x "$b" ]; then eval "$("$b" shellenv)"; break; fi
done

# Precisa de Python 3.10 ou mais novo.
py=""
for c in python3.12 python3.11 python3.13 python3.10 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then py="$c"; break; fi
done
if [ -z "$py" ]; then
  command -v brew >/dev/null 2>&1 || parar "É preciso o Python 3.10 ou mais novo. Instale o Homebrew em https://brew.sh e rode este arquivo de novo."
  echo "Instalando o Python..."
  brew install python@3.12 || parar "Não consegui instalar o Python. Veja a mensagem acima."
  py="python3.12"
fi
echo "Usando $($py --version)"

echo "Criando a pasta da transcrição (.venv-whisper)..."
"$py" -m venv .venv-whisper || parar "Não consegui criar a pasta .venv-whisper."

echo "Baixando as bibliotecas (pode levar alguns minutos)..."
.venv-whisper/bin/python -m pip install --quiet --upgrade pip
.venv-whisper/bin/python -m pip install --quiet mlx-whisper numpy || parar "A instalação das bibliotecas falhou. Veja a mensagem acima e confira a internet."

modelo="${WHISPER_MLX_MODEL:-mlx-community/whisper-large-v3-turbo}"
echo "Baixando o modelo ($modelo, cerca de 1,6 GB)..."
.venv-whisper/bin/python -c "from huggingface_hub import snapshot_download; snapshot_download('$modelo')" || parar "Não consegui baixar o modelo. Confira a internet e rode este arquivo de novo."

.venv-whisper/bin/python -c "import mlx_whisper" || parar "A instalação terminou, mas a transcrição não respondeu. Rode este arquivo de novo."

echo
echo "Pronto. Feche o INVB Studio, abra de novo, e escolha \"Local\" na transcrição: agora ela usa o chip do Mac."
read -r -p "Aperte Enter para fechar." _
