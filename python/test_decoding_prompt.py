import unittest
from unittest.mock import patch
import tempfile

from transcribe import decoding_prompt, is_primer_echo, STYLE_PRIMERS, _transcribe


class DecodingPromptTests(unittest.TestCase):
    def test_english_gets_a_punctuated_primer_with_vocabulary(self):
        prompt = decoding_prompt("en", ["Harvionyx Flow", " ", "Wispr Flow"])
        self.assertTrue(prompt.startswith(STYLE_PRIMERS["en"]))
        self.assertTrue(prompt.endswith("Names and terms: Harvionyx Flow, Wispr Flow."))

    def test_other_languages_only_get_vocabulary(self):
        self.assertEqual(decoding_prompt("fr", ["Harvionyx"]), "Harvionyx")
        self.assertIsNone(decoding_prompt("fr", []))

    def test_primer_echo_is_detected_but_real_speech_is_kept(self):
        self.assertTrue(is_primer_echo(" Hi, thanks for the update. I'll review the plan today. "))
        self.assertTrue(is_primer_echo("and we can discuss the next steps tomorrow"))
        self.assertFalse(is_primer_echo("Thanks for the update."))
        self.assertFalse(is_primer_echo("Thanks"))
        self.assertFalse(is_primer_echo("Please review the launch plan with Maya."))

    def test_auto_language_redecodes_english_with_the_primer_and_drops_echoes(self):
        calls = []

        class FakeModel:
            def transcribe(self, _source, **kwargs):
                calls.append(kwargs)
                segments = [type("Segment", (), {"text": " Hello, team. ", "start": 0.0, "end": 1.0})(),
                            type("Segment", (), {"text": " Thanks for the update. I'll review the plan today.", "start": 1.0, "end": 2.0})()]
                return iter(segments), type("Info", (), {"language": "en", "language_probability": 0.97, "duration": 2.0})()

        with tempfile.NamedTemporaryFile() as audio, patch("transcribe.is_model_cached", return_value=True), patch("transcribe.WhisperModel", return_value=FakeModel()):
            audio.write(b"fixture")
            audio.flush()
            result = _transcribe(audio.name, "small", "auto", ["Harvionyx"], {})
        self.assertEqual(len(calls), 2)
        self.assertIsNone(calls[0]["language"])
        self.assertEqual(calls[0]["hotwords"], "Harvionyx")
        self.assertEqual(calls[1]["language"], "en")
        self.assertIn(STYLE_PRIMERS["en"], calls[1]["hotwords"])
        self.assertFalse(calls[1]["condition_on_previous_text"])
        self.assertEqual(result["text"], "Hello, team.")
        self.assertEqual(result["segments"], [{"start": 0.0, "end": 1.0, "text": "Hello, team."}])


if __name__ == "__main__":
    unittest.main()
