"""Paticle Finder 로컬 번역 엔진 (영어 -> 한국어). 이 컴퓨터 안에서만 번역하고, 글을 밖으로 보내지 않는다.

GitHub Actions 가 PyInstaller 로 finder-translate.exe 로 만들어 Finder 설치 파일 안에 넣는다.
모델(약 250MB)은 Finder 가 처음 번역할 때 GitHub Release 에서 한 번 받아 사용자 폴더에 풀어 둔다.

주고받는 방식: 한 줄에 JSON 하나
  시작하면 모델을 불러온 뒤  {"ready": true, "kind": "marian"}  (실패하면 {"ready": false, "error": "..."})
  요청  {"id": 1, "texts": ["Hello", "..."]}
  응답  {"id": 1, "out": ["안녕하세요", "..."]}   또는   {"id": 1, "error": "..."}
"""
import json
import os
import sys
from pathlib import Path

MAX_TOKENS = 180   # 한 번에 번역하는 조각 길이 (넘으면 문장 끝에서 나눈다)
ENDS = (".", "!", "?", ";", ":", "▁.", "▁!", "▁?")


def split_tokens(tokens):
    """긴 글은 문장 끝 근처에서 잘라 여러 조각으로"""
    while tokens:
        end = min(MAX_TOKENS, len(tokens))
        if end < len(tokens):
            for i in range(end, end // 2, -1):
                if tokens[i - 1].endswith(ENDS):
                    end = i
                    break
        yield tokens[:end]
        tokens = tokens[end:]


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    say = lambda obj: print(json.dumps(obj, ensure_ascii=False), flush=True)
    try:
        import ctranslate2
        import sentencepiece

        folder = Path(sys.argv[1])
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        kind = manifest.get("kind", "marian")
        threads = max(1, min(4, (os.cpu_count() or 2) // 2))
        engine = ctranslate2.Translator(str(folder), device="cpu", compute_type="int8", intra_threads=threads)
        if kind == "nllb":
            src = tgt = sentencepiece.SentencePieceProcessor(model_file=str(folder / "sentencepiece.bpe.model"))
        else:
            src = sentencepiece.SentencePieceProcessor(model_file=str(folder / "source.spm"))
            tgt = sentencepiece.SentencePieceProcessor(model_file=str(folder / "target.spm"))
        prefix = manifest.get("source_prefix") or ""   # 여러 언어로 번역하는 모델이면 ">>kor<<" 같은 표시
    except Exception as error:  # 엔진·모델을 못 불러오면 이유만 알리고 끝낸다
        say({"ready": False, "error": str(error)[:300]})
        return
    say({"ready": True, "kind": kind})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            texts = [str(t)[:4000] for t in (req.get("texts") or [])][:64]
            segments, owners = [], []
            for index, text in enumerate(texts):
                tokens = src.encode(text, out_type=str)
                for chunk in split_tokens(tokens):
                    if kind == "nllb":
                        segments.append(["eng_Latn"] + chunk + ["</s>"])
                    else:
                        segments.append(([prefix] if prefix else []) + chunk + ["</s>"])
                    owners.append(index)
            results = []
            if segments:
                options = dict(beam_size=2, max_batch_size=16, max_decoding_length=320)
                if kind == "nllb":
                    options["target_prefix"] = [["kor_Hang"]] * len(segments)
                results = engine.translate_batch(segments, **options)
            parts = [[] for _ in texts]
            for index, result in zip(owners, results):
                hyp = list(result.hypotheses[0])
                if hyp and hyp[0] == "kor_Hang":
                    hyp = hyp[1:]
                parts[index].append(tgt.decode(hyp))
            say({"id": req_id, "out": [" ".join(p).strip() for p in parts]})
        except Exception as error:
            say({"id": req_id, "error": str(error)[:300]})


if __name__ == "__main__":
    main()
