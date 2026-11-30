"""Paticle Finder 회의 받아쓰기 엔진 (이 컴퓨터 안에서만 소리를 글로 바꾼다).

faster-whisper (CTranslate2) 를 쓴다. GitHub Actions 가 PyInstaller 로 finder-stt.exe 로 만들어 Finder 설치 파일 안에 넣는다.
모델은 Finder 가 처음 받아쓰기를 켤 때 GitHub Release "stt-model-1" 에서 한 번 받아 사용자 폴더에 풀어 둔다.
소리는 파일로 저장하지 않고, 메모리에서 글로 바꾼 뒤 바로 버린다.

주고받는 방식: 한 줄에 JSON 하나 (translation-worker.py 와 같다)
  시작하면 모델을 불러온 뒤  {"ready": true, "model": "..."}   (실패하면 {"ready": false, "error": "..."})
  요청  {"id": 1, "pcm": "<16kHz mono int16 PCM 을 base64 로>", "lang": "ko"}     lang 은 "ko"(기본) 또는 "auto"
  응답  {"id": 1, "text": "안녕하세요", "lang": "ko"}   또는   {"id": 1, "error": "..."}
"""
import base64
import json
import os
import sys
from pathlib import Path

MAX_SECONDS = 30          # 한 번에 받는 소리 길이 (넘으면 앞의 30초만)
RATE = 16000


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    say = lambda obj: print(json.dumps(obj, ensure_ascii=False), flush=True)
    try:
        import numpy as np
        from faster_whisper import WhisperModel

        folder = Path(sys.argv[1])
        manifest = {}
        try:
            manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        except Exception:
            pass
        threads = max(1, min(4, (os.cpu_count() or 2) // 2))
        model = WhisperModel(str(folder), device="cpu", compute_type="int8", cpu_threads=threads, num_workers=1)
    except Exception as error:  # 엔진 · 모델을 못 불러오면 이유만 알리고 끝낸다
        say({"ready": False, "error": str(error)[:300]})
        return
    say({"ready": True, "model": str(manifest.get("model") or folder.name)})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            raw = base64.b64decode(req.get("pcm") or "")
            raw = raw[: RATE * 2 * MAX_SECONDS]
            if len(raw) < RATE // 5 * 2:      # 0.2초보다 짧으면 글이 없다고 본다
                say({"id": req_id, "text": "", "lang": ""})
                continue
            audio = np.frombuffer(raw[: len(raw) // 2 * 2], dtype=np.int16).astype(np.float32) / 32768.0
            lang = req.get("lang") or "ko"
            segments, info = model.transcribe(
                audio,
                language=None if lang == "auto" else lang,
                task="transcribe",
                beam_size=1,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 400},
                condition_on_previous_text=False,
                without_timestamps=True,
            )
            text = " ".join(s.text.strip() for s in segments if s.text and s.text.strip())
            say({"id": req_id, "text": text[:4000], "lang": getattr(info, "language", "") or ""})
        except Exception as error:
            say({"id": req_id, "error": str(error)[:300]})


if __name__ == "__main__":
    main()
