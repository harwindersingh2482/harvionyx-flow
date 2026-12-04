import unittest
from unittest.mock import patch
import tempfile

from transcribe import _transcribe, WHISPER_LANGUAGES


class FakeModel:
    def __init__(self, language):
        self.language = language
        self.calls = []

    def transcribe(self, _source, **kwargs):
        self.calls.append(kwargs)
        segment = type("Segment", (), {"text": " ਸਤ ਸ੍ਰੀ ਅਕਾਲ ", "start": 0.0, "end": 1.5})()
        return iter([segment]), type("Info", (), {"language": self.language, "language_probability": 0.91, "duration": 1.5})()


def run(language, detected):
    model = FakeModel(detected)
    with tempfile.NamedTemporaryFile() as audio, patch("transcribe.is_model_cached", return_value=True), patch("transcribe.WhisperModel", return_value=model):
        audio.write(b"fixture")
        audio.flush()
        result = _transcribe(audio.name, "small", language, [], {})
    return result, model.calls


class LanguageSupportTests(unittest.TestCase):
    def test_every_whisper_language_is_accepted_including_punjabi(self):
        self.assertIn("pa", WHISPER_LANGUAGES)
        self.assertIn("ur", WHISPER_LANGUAGES)
        result, calls = run("pa", "pa")
        self.assertEqual(calls[0]["language"], "pa")
        self.assertEqual(result["language"], "pa")
        self.assertEqual(result["text"], "ਸਤ ਸ੍ਰੀ ਅਕਾਲ")

    def test_auto_detects_from_several_windows_and_keeps_a_non_primer_language(self):
        result, calls = run("auto", "ur")
        self.assertEqual(len(calls), 1)
        self.assertIsNone(calls[0]["language"])
        self.assertEqual(calls[0]["language_detection_segments"], 4)
        self.assertEqual(result["language"], "ur")

    def test_unknown_language_codes_are_rejected(self):
        with self.assertRaises(ValueError):
            run("xx", "en")


if __name__ == "__main__":
    unittest.main()
