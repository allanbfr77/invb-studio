#!/usr/bin/env python3
"""Transcrição local. Uso:
  python transcribe.py <audio> --out <saida.json> [--engine faster|mlx] [--model small] [--device cpu] [--language pt|auto]
--engine faster: faster-whisper (CPU). --engine mlx: mlx-whisper, que usa a GPU dos Macs com chip M (bem mais rápido).
Imprime linhas JSON de progresso no stdout: {"type":"progress","pct":N}
Não faz diarização (separação de falantes)."""
import argparse, json, sys


def load_audio(path):
    """O app já entrega o áudio em WAV de 16 kHz, mono, 16 bits: lemos direto, sem depender do PyAV.
    (Versões novas do PyAV quebram a leitura de arquivo do faster-whisper: "unexpected keyword argument 'metadata_errors'".)
    Se o arquivo não estiver nesse formato, devolvemos o caminho e o faster-whisper decodifica como antes."""
    try:
        import wave
        import numpy as np
        with wave.open(path, "rb") as w:
            if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getcomptype() != "NONE":
                return path
            raw = w.readframes(w.getnframes())
        return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    except Exception:  # noqa
        return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--out", required=True)
    ap.add_argument("--engine", default="faster", choices=["faster", "mlx"])
    ap.add_argument("--model", default="small")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--language", default="auto")
    ap.add_argument("--prompt", default="")  # vocabulário da igreja (dica para o Whisper)
    a = ap.parse_args()
    if a.engine == "mlx":
        return main_mlx(a)

    from faster_whisper import WhisperModel

    compute = "int8" if a.device == "cpu" else "float16"
    # Diz ao app se o modelo já está guardado neste computador ou se ainda vai ser baixado (só na primeira vez).
    cached = True
    try:
        from faster_whisper.utils import download_model
        download_model(a.model, local_files_only=True)
    except Exception:  # noqa
        cached = False
    print(json.dumps({"type": "stage", "stage": "loading_model" if cached else "downloading_model"}), flush=True)
    model = WhisperModel(a.model, device=a.device, compute_type=compute)
    lang = None if a.language == "auto" else a.language
    segments, info = model.transcribe(
        load_audio(a.audio), language=lang, word_timestamps=True, vad_filter=True,
        beam_size=5, condition_on_previous_text=False,
        initial_prompt=(a.prompt or None),
    )
    dur = float(info.duration or 0) or 1.0
    out = []
    last = -1
    for s in segments:
        words = [{"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2), "p": round(w.probability, 3)}
                 for w in (s.words or []) if w.word.strip()]
        out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(),
                    "avg_logprob": round(s.avg_logprob, 3), "words": words})
        pct = min(99, int(s.end / dur * 100))
        if pct != last:
            last = pct
            print(json.dumps({"type": "progress", "pct": pct}), flush=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({"language": info.language, "language_probability": round(info.language_probability, 3),
                   "duration": round(dur, 2), "model": a.model, "segments": out}, f, ensure_ascii=False)
    print(json.dumps({"type": "done"}), flush=True)


def main_mlx(a):
    """Mac com chip M: o mlx-whisper roda o modelo na GPU do chip. Mesma saída do faster-whisper."""
    import mlx_whisper
    try:
        from huggingface_hub import snapshot_download
        snapshot_download(a.model, local_files_only=True)
        cached = True
    except Exception:  # noqa
        cached = False
    print(json.dumps({"type": "stage", "stage": "loading_model" if cached else "downloading_model"}), flush=True)
    audio = load_audio(a.audio)
    try:
        dur = len(audio) / 16000.0 if not isinstance(audio, str) else 0.0
    except Exception:  # noqa
        dur = 0.0
    print(json.dumps({"type": "progress", "pct": 1}), flush=True)
    r = mlx_whisper.transcribe(
        audio, path_or_hf_repo=a.model, language=(None if a.language == "auto" else a.language),
        word_timestamps=True, condition_on_previous_text=False, initial_prompt=(a.prompt or None), verbose=None,
    )
    out = []
    for s in r.get("segments", []):
        words = [{"w": w["word"].strip(), "s": round(w["start"], 2), "e": round(w["end"], 2),
                  "p": round(w.get("probability", 0.0), 3)}
                 for w in (s.get("words") or []) if w["word"].strip()]
        out.append({"start": round(s["start"], 2), "end": round(s["end"], 2), "text": s["text"].strip(),
                    "avg_logprob": round(s.get("avg_logprob", 0.0), 3), "words": words})
    if not dur and out:
        dur = out[-1]["end"]
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({"language": r.get("language") or a.language, "language_probability": 1.0,
                   "duration": round(dur or 1.0, 2), "model": a.model, "segments": out}, f, ensure_ascii=False)
    print(json.dumps({"type": "progress", "pct": 99}), flush=True)
    print(json.dumps({"type": "done"}), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa
        print(json.dumps({"type": "error", "message": f"{type(e).__name__}: {e}"}), flush=True)
        sys.exit(1)
