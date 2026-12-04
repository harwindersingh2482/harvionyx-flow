from pathlib import Path


# Local Whisper models. "repo" is the Hugging Face repository faster-whisper
# downloads for that name; the cache folder is derived from it. Keep in sync
# with electron/local-models.cjs.
MODEL_SPECS = {
    "tiny": {"approximateGb": 0.08, "repo": "Systran/faster-whisper-tiny", "label": "Tiny · fastest, lowest accuracy"},
    "base": {"approximateGb": 0.15, "repo": "Systran/faster-whisper-base", "label": "Base · fast, basic accuracy"},
    "small": {"approximateGb": 0.5, "repo": "Systran/faster-whisper-small", "label": "Small · good balance"},
    "small.en": {"approximateGb": 0.5, "repo": "Systran/faster-whisper-small.en", "label": "Small English · better for English only"},
    "medium": {"approximateGb": 1.5, "repo": "Systran/faster-whisper-medium", "label": "Medium · accurate, slower"},
    "medium.en": {"approximateGb": 1.5, "repo": "Systran/faster-whisper-medium.en", "label": "Medium English · accurate English only"},
    "distil-large-v3": {"approximateGb": 1.5, "repo": "Systran/faster-distil-whisper-large-v3", "label": "Distil large v3 · near-best English, fast"},
    "large-v3-turbo": {"approximateGb": 1.6, "repo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo", "label": "Large v3 Turbo · best accuracy, all languages"},
}


def model_cache_dir(model_dir: Path, model_id: str) -> Path:
    return Path(model_dir) / ("models--" + MODEL_SPECS[model_id]["repo"].replace("/", "--"))


def is_model_cached(model_dir: Path, model_id: str) -> bool:
    """Return true only when a complete faster-whisper snapshot is present."""
    if model_id not in MODEL_SPECS:
        return False
    snapshots = model_cache_dir(model_dir, model_id) / "snapshots"
    if not snapshots.is_dir():
        return False
    for snapshot in snapshots.iterdir():
        if snapshot.is_dir() and all((snapshot / name).is_file() for name in ("config.json", "model.bin")):
            return True
    return False


def supported_models(model_dir: Path):
    return [
        {"id": model_id, "approximateGb": spec["approximateGb"], "label": spec["label"], "downloaded": is_model_cached(model_dir, model_id)}
        for model_id, spec in MODEL_SPECS.items()
    ]
