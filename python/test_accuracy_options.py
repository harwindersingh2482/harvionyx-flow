import tempfile
import unittest
from unittest.mock import patch

import numpy

from transcribe import _transcribe, decoding_prompt, STYLE_PRIMERS, VOCABULARY_BUDGET_CHARS


def segment(text, no_speech=0.0):
    return type("Segment", (), {"text": text, "start": 0.0, "end": 1.0, "no_speech_prob": no_speech})()


class DetectingModel:
    """Fake model that supports separate language detection."""

    def __init__(self, probs, segments=None, seconds=5):
        self.probs = probs
        self.segments = segments or [segment(" Hello there. ")]
        self.seconds = seconds
        self.calls = []

    def detect_language(self, audio=None, **_kwargs):
        best = max(self.probs, key=self.probs.get)
        return best, self.probs[best], list(self.probs.items())

    def transcribe(self, _source, **kwargs):
        self.calls.append(kwargs)
        info = type("Info", (), {"language": kwargs.get("language") or "en", "language_probability": 1.0, "duration": float(self.seconds)})()
        return iter(self.segments), info


def run(model, language="auto", preferred=None, seconds=5):
    samples = numpy.zeros(16000 * seconds, dtype=numpy.float32)
    with tempfile.NamedTemporaryFile() as audio, \
            patch("transcribe.is_model_cached", return_value=True), \
            patch("transcribe.WhisperModel", return_value=model), \
            patch("transcribe.faster_whisper.decode_audio", return_value=samples):
        audio.write(b"fixture")
        audio.flush()
        return _transcribe(audio.name, "small", language, [], {}, None, preferred or [])


class AccuracyOptionTests(unittest.TestCase):
    def test_preferred_languages_restrict_detection(self):
        model = DetectingModel({"cy": 0.5, "en": 0.3, "hi": 0.2})
        result = run(model, preferred=["en", "hi"])
        self.assertEqual(len(model.calls), 1)
        self.assertEqual(model.calls[0]["language"], "en")
        self.assertIn(STYLE_PRIMERS["en"], model.calls[0]["hotwords"])
        self.assertAlmostEqual(result["languageProbability"], 0.6)

    def test_detection_without_preferences_decodes_once_with_primer(self):
        model = DetectingModel({"hi": 0.9, "en": 0.1})
        run(model)
        self.assertEqual(len(model.calls), 1)
        self.assertEqual(model.calls[0]["language"], "hi")
        self.assertIn(STYLE_PRIMERS["hi"], model.calls[0]["hotwords"])

    def test_short_clips_use_gentler_speech_detection(self):
        short = DetectingModel({"en": 1.0})
        run(short, language="en", seconds=5)
        self.assertEqual(short.calls[0]["vad_parameters"]["threshold"], 0.35)
        long = DetectingModel({"en": 1.0}, seconds=60)
        run(long, language="en", seconds=60)
        self.assertNotIn("threshold", long.calls[0]["vad_parameters"])

    def test_silence_hallucinations_are_dropped_but_real_thanks_kept(self):
        model = DetectingModel({"en": 1.0}, segments=[segment(" Thanks for watching! ", 0.6), segment(" Thank you. ", 0.05)])
        result = run(model, language="en")
        self.assertEqual(result["text"], "Thank you.")

    def test_vocabulary_stops_at_budget_without_cutting_a_term(self):
        terms = [f"Term{index:03d}LongName" for index in range(100)]
        prompt = decoding_prompt("fr", terms)
        self.assertLessEqual(len(prompt), VOCABULARY_BUDGET_CHARS)
        self.assertTrue(prompt.endswith("LongName"))
        self.assertTrue(prompt.startswith("Term000"))


if __name__ == "__main__":
    unittest.main()
