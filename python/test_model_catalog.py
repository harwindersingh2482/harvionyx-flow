import tempfile
import unittest
import json
import os
import subprocess
import sys
from pathlib import Path

from model_catalog import is_model_cached, supported_models


class ModelCatalogTests(unittest.TestCase):
    def test_models_are_reported_available_only_after_snapshot_has_model_files(self):
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            self.assertFalse(is_model_cached(cache, "base"))
            snapshot = cache / "models--Systran--faster-whisper-base" / "snapshots" / "revision"
            snapshot.mkdir(parents=True)
            (snapshot / "config.json").write_text("{}", encoding="utf8")
            self.assertFalse(is_model_cached(cache, "base"))
            (snapshot / "model.bin").write_bytes(b"model")
            self.assertTrue(is_model_cached(cache, "base"))

    def test_model_catalog_reports_local_availability(self):
        with tempfile.TemporaryDirectory() as temporary:
            catalog = supported_models(Path(temporary))
            self.assertEqual([item["id"] for item in catalog], ["tiny", "base", "small", "small.en", "medium", "medium.en", "distil-large-v3", "large-v3-turbo"])
            self.assertFalse(any(item["downloaded"] for item in catalog))

    def test_worker_lists_download_state_without_network_access(self):
        with tempfile.TemporaryDirectory() as temporary:
            env = {**os.environ, "HARVIONYX_MODEL_DIR": temporary}
            result = subprocess.run([sys.executable, str(Path(__file__).with_name("transcribe.py")), "--list-models"], capture_output=True, text=True, env=env, check=True)
            payload = json.loads(result.stdout)
            self.assertEqual([item["id"] for item in payload["models"]], ["tiny", "base", "small", "small.en", "medium", "medium.en", "distil-large-v3", "large-v3-turbo"])
            self.assertFalse(any(item["downloaded"] for item in payload["models"]))

    def test_worker_reports_runtime_version_for_diagnostics(self):
        result = subprocess.run([sys.executable, str(Path(__file__).with_name("transcribe.py")), "--runtime-status"], capture_output=True, text=True, check=True)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["available"])
        self.assertRegex(payload["version"], r"^\d+\.\d+")

    def test_transcription_refuses_to_fetch_missing_model_implicitly(self):
        with tempfile.TemporaryDirectory() as temporary:
            audio = Path(temporary) / "sample.wav"
            audio.write_bytes(b"non-empty test fixture")
            env = {**os.environ, "HARVIONYX_MODEL_DIR": str(Path(temporary) / "empty-model-cache")}
            result = subprocess.run([sys.executable, str(Path(__file__).with_name("transcribe.py")), str(audio), "base"], capture_output=True, text=True, env=env)
            self.assertNotEqual(result.returncode, 0)
            error = json.loads(result.stderr)
            self.assertIn("not downloaded", error["error"])


if __name__ == "__main__":
    unittest.main()
