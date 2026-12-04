"""Experimental offline adaptation. Only explicitly reviewed audio is eligible."""
import argparse
import hashlib
import json
import random
from pathlib import Path

from faster_whisper.audio import decode_audio


def load_split(files, folder, seen):
    rows = []
    for file in files:
        sample = json.loads(file.read_text(encoding="utf-8-sig"))
        audio = (folder / sample["recording"]).resolve(strict=True)
        text = sample["transcript"].strip()
        if audio.parent != folder.resolve() or not text:
            raise ValueError("Expected a local recording and a verified transcript")
        digest = hashlib.sha256(audio.read_bytes()).digest()
        if digest in seen:
            raise ValueError("Duplicate audio across or within splits")
        seen.add(digest)
        samples = decode_audio(str(audio), sampling_rate=16000)
        if not 0 < len(samples) <= 480000:
            raise ValueError("Review clips individually and keep each at most 30 seconds")
        rows.append((audio, text))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio", required=True, type=Path)
    parser.add_argument("--train", nargs="+", type=Path, required=True)
    parser.add_argument("--validation", nargs="+", type=Path, default=[])
    parser.add_argument("--base", type=Path, help="Local multilingual Hugging Face Whisper checkpoint")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--language", default="english")
    parser.add_argument("--check-only", action="store_true")
    args = parser.parse_args()
    seen = set()
    train = load_split(args.train, args.audio, seen)
    validation = load_split(args.validation, args.audio, seen)
    print(f"Verified file pairing and duration for {len(train)} training and {len(validation)} validation clips")
    if args.check_only:
        return
    if not validation or not args.base or not args.output or args.output.exists():
        parser.error("Provide separate validation clips, a local base checkpoint and a new output directory")

    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor
    from peft import LoraConfig, get_peft_model
    from benchmark_dictation import errors, words

    torch.manual_seed(42)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = WhisperProcessor.from_pretrained(args.base, local_files_only=True,
                                                 language=args.language, task="transcribe")
    base = WhisperForConditionalGeneration.from_pretrained(args.base, local_files_only=True).to(device)

    def features(path):
        audio = decode_audio(str(path), sampling_rate=16000)
        return processor.feature_extractor(audio, sampling_rate=16000, return_tensors="pt").input_features.to(device)

    @torch.no_grad()
    def evaluate(model):
        model.eval()
        count = total = 0
        for path, text in validation:
            ids = model.generate(input_features=features(path), language=args.language, task="transcribe")
            prediction = processor.batch_decode(ids, skip_special_tokens=True)[0]
            ref = words(text)
            count += errors(ref, words(prediction))
            total += len(ref)
        if not total:
            raise ValueError("Validation references contain no words")
        return count / total

    before = evaluate(base)
    model = get_peft_model(base, LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05,
                                            target_modules=["q_proj", "v_proj"]))
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad), lr=0.0001)
    random.Random(42).shuffle(train)
    model.train()
    for path, text in train:
        labels = processor.tokenizer(text, return_tensors="pt").input_ids[:, 1:].to(device)
        optimizer.zero_grad()
        loss = model(input_features=features(path), labels=labels).loss
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
    after = evaluate(model.get_base_model())
    print(f"Validation WER before {before:.2%}, after {after:.2%}")
    if after >= before:
        print("No improvement. No adapter saved.")
        return
    args.output.mkdir(parents=True, exist_ok=False)
    model.save_pretrained(args.output)
    print("Saved an experimental adapter only. The installed model is unchanged.")


if __name__ == "__main__":
    main()
