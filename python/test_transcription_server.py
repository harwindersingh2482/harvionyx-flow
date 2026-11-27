import io
import json
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch

from transcribe import serve, _transcribe


class TranscriptionServerTests(unittest.TestCase):
    def test_server_processes_multiple_requests_and_keeps_stdout_as_json_lines(self):
        requests = [
            {"id": "first", "recordingPath": "one.webm", "model": "medium"},
            {"id": "second", "recordingPath": "two.webm", "model": "medium"},
        ]
        source = io.StringIO("".join(json.dumps(item) + "\n" for item in requests))
        output = io.StringIO()
        seen = []

        def fake_transcribe(request):
            seen.append(request["id"])
            return {"text": "spoken words", "language": "en"}

        serve(source, output, fake_transcribe)
        results = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(seen, ["first", "second"])
        self.assertEqual([result["id"] for result in results], ["first", "second"])
        self.assertTrue(all(result["ok"] for result in results))
        self.assertEqual(results[0]["result"]["text"], "spoken words")

    def test_server_returns_a_structured_error_and_continues_after_failure(self):
        source = io.StringIO('{"id":"bad"}\n{"id":"good"}\n')
        output = io.StringIO()

        def fake_transcribe(request):
            if request["id"] == "bad":
                raise RuntimeError("audio decode failed")
            return {"text": "recovered"}

        serve(source, output, fake_transcribe)
        results = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(results[0], {"id": "bad", "ok": False, "error": "audio decode failed"})
        self.assertEqual(results[1]["result"]["text"], "recovered")

    def test_cached_model_is_reused_for_repeat_dictations(self):
        class FakeModel:
            def transcribe(self, *_args, **_kwargs):
                return iter([type("Segment", (), {"text": " hello "})()]), type("Info", (), {"language": "en", "language_probability": 0.99})()

        model_cache = {}
        with tempfile.NamedTemporaryFile() as audio, patch("transcribe.is_model_cached", return_value=True), patch("transcribe.WhisperModel", return_value=FakeModel()) as model_loader:
            audio.write(b"fixture")
            audio.flush()
            first = _transcribe(audio.name, "medium", "auto", [], model_cache)
            second = _transcribe(audio.name, "medium", "auto", [], model_cache)
        self.assertEqual(first["text"], "hello")
        self.assertEqual(second["text"], "hello")
        model_loader.assert_called_once()


if __name__ == "__main__":
    unittest.main()
