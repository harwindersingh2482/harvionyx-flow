import unittest
from types import SimpleNamespace
from transcribe import _decode


class TimingTest(unittest.TestCase):
    def test_partial_prompt_echo_is_checked_again_without_losing_real_speech(self):
        calls = []

        class Model:
            def transcribe(self, source, **options):
                calls.append(options)
                phrase = "thanks for the update tomorrow" if len(calls) == 1 else "thanks for the update"
                words = [SimpleNamespace(word=w, start=i, end=i+0.3) for i, w in enumerate(phrase.split())]
                return [SimpleNamespace(text=phrase, start=0, end=5, words=words)], SimpleNamespace(language="en", language_probability=1)

        result = _decode(Model(), [0]*16000, "en", ["Example"], [], lambda _: None)
        self.assertEqual(len(calls), 2)
        self.assertTrue(calls[0]["word_timestamps"])
        self.assertEqual(calls[1]["hotwords"], "Example")
        self.assertEqual(result["text"], "thanks for the update")
        self.assertEqual(result["segments"][0]["words"][1]["start"], 1)
