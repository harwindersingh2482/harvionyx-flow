# Dictation engine research brief

**Date:** 2026-12-03
**Scope:** How leading dictation products and current ASR research handle vocabulary biasing, context, self-correction, formatting, accents/Hinglish, timestamps, error correction, personalisation and VAD — to decide what to build for a Windows Electron dictation app (Groq `whisper-large-v3-turbo` + LLM editor, local faster-whisper fallback).

## Method and limits (read first)

- Read-only web research on public pages, no sign-in. Pages were fetched and summarised through an automated fetch tool that converts the page to text and extracts answers. **Numbers below are as extracted by that tool; spot-check any figure you intend to ship a decision on.**
- Every point carries one label:
  - **OBSERVED** — stated on a primary source (official docs, the vendor's own engineering post, a paper abstract/README). For vendor engineering posts, "OBSERVED" means *the page says this*, not that the result is independently reproduced.
  - **CLAIMED** — marketing or self-reported benchmark claim, unverified.
  - **INFERRED** — my reasoning from the above.
- For papers I read the arXiv abstract page (or README) only, not the full text, unless noted.
- Quotes are kept under 15 words; everything else is paraphrased.
- **Could not fetch / could not verify** items are listed in section 6. Do not treat anything in section 6 as established.

---

## 1. Wispr Flow

Sources:
- W1 Technical challenges post (CTO, Sep 2025): https://wisprflow.ai/post/technical-challenges
- W2 Speech recognition challenges post: https://wisprflow.ai/post/speech-recognition-challenges
- W3 Canto research post (17 Sep 2026): https://wisprflow.ai/canto (the `/research/canto` URL returned only navigation, no body)
- W4 Canto-1 results (9 Nov 2026): https://wisprflow.ai/canto-1-results
- W5 Canto-2 research post (23 Nov 2026): https://wisprflow.ai/canto-2
- W6 Introducing Canto-2 (24 Nov 2026): https://wisprflow.ai/post/introducing-canto-2
- W7 Dictionary doc: https://docs.wisprflow.ai/articles/4052411709-teach-flow-your-words-with-the-dictionary
- W8 Smart Formatting & Backtrack doc: https://docs.wisprflow.ai/articles/5373093536-how-do-i-use-smart-formatting-and-backtrack
- W9 Context Awareness doc: https://docs.wisprflow.ai/articles/4678293671-feature-context-awareness
- W10 Auto Cleanup doc: https://docs.wisprflow.ai/articles/4283510616-auto-cleanup-control-how-much-flow-edits-your-dictation-beta
- W11 Multiple languages doc: https://docs.wisprflow.ai/articles/3191899797-use-flow-with-multiple-languages
- W12 Accuracy & known limitations doc: https://docs.wisprflow.ai/articles/4048537120-what-to-expect-from-flow-accuracy-and-known-limitations
- W13 Data sharing doc: https://docs.wisprflow.ai/articles/9609615338-private-cloud-sync-and-data-sharing-preferences-in-wispr-flow
- W14 Data controls: https://wisprflow.ai/data-controls

### 1.1 ASR model and latency budget
- OBSERVED (W1): Target is transcription plus LLM formatting within 700 ms of the user stopping; budget split is ASR < 200 ms, LLM < 200 ms, network up to 200 ms.
- OBSERVED (W4): Before Canto-1, Flow ran several recognisers per dictation; Canto-1 replaced them with a single model after A/B testing. A one-second wait is treated as the "noticeable pause" threshold.
- CLAIMED (W4): After Canto-1, dictations taking over one second fell 54% on desktop and 37% on mobile; desktop "Dictation Edit Rate" fell 13%.
- OBSERVED (W3): Canto starts from a model pretrained on "millions of hours" of speech and text, then supervised fine-tuning, then reinforcement learning (GRPO: sample several candidate transcripts per clip, reward e.g. 1 − WER, standardise within group). Architecture and parameter count are not disclosed.
- OBSERVED (W3): User edits are used as training signal only when judged likely to be recognition errors, using forced-alignment confidence plus the location and shape of the edit; only the likely correction is grafted into the reference.
- OBSERVED (W3): Their own challenge set shows short dictations (1–2 words) have the highest error rate across all models tested; Gemini 3.1 Pro beat Canto on noisy audio.
- CLAIMED (W3, W5, W6): Lowest WER on their internal 10-hour / 2,300-speaker real-dictation set versus Google, OpenAI, AssemblyAI, Deepgram; Canto-2 > 15% relative WER reduction over Canto-1 in English. Exact WERs are only in figures (not extracted).
- OBSERVED (W5): Canto-2 is about ten times larger than Canto-1. Latency is not reported for Canto-2.

### 1.2 Personalisation / dictionary
- OBSERVED (W7): Dictionary entries are added manually or by bulk import (up to 1,000 items / 3 MB per import; 60-character entries). The dictionary doc does **not** describe automatic learning from corrections.
- OBSERVED (W7): Two separate mechanisms: (a) dictionary words that help recognition; (b) "Correct a misspelling" replacements applied to finished text — whole-word, case-insensitive match, saved casing on output, longest phrase wins, literal (not language-aware), possessives rewritten.
- OBSERVED (W3, W5): At runtime the model receives the user's dictionary as context. RL training initially made the model over-trust context: phonetically similar distractor terms were adopted roughly five times as often as before RL. Canto-2 adds a reward bonus for recovering a spoken entity and a penalty for copying a context entry that was not spoken, and trains with distractor / withheld-term / no-context mixtures.
- OBSERVED (W5): They measure two things: recall of hard terms when the entry is present, and "false-flip rate" (an unspoken similar entry replacing the spoken word). Their design principle: context should help interpret audio "without overriding it".
- CLAIMED (W5, W6): Hard-term recall 69.2% (Canto-1: 41.2%). Recall falls as the list grows — 54.4% hard / 91.7% easy at 1,000 entries, 46.1% / 87.1% at 2,000. Their table shows the same decay for every competitor they tested.
- INFERRED: Even a purpose-trained model recovers only about half to two-thirds of hard terms and degrades with list size. A prompt-biased stock Whisper will do worse; a **short, relevance-selected** list plus deterministic replacements is the realistic design.

### 1.3 Context from the active app
- OBSERVED (W9): Reads app name and category, limited relevant text from the focused app, text near the cursor (on-device even when the feature is off), selected text with surrounding text, and on-screen names / file and variable names. Screenshots only if a separate off-by-default option is enabled.
- OBSERVED (W9): Uses: spelling of names, matching capitalisation/spacing/punctuation to surrounding text, and choosing a style by app category (AI, Email, Work messaging, Personal messaging, Document, Other).
- OBSERVED (W9): Not read: password fields, sensitive and numeric-only fields, browser URL bars, banking/financial apps, Flow itself. On Windows, textbox context is unavailable in Google Docs. Windows needs no special permission; macOS needs Accessibility.
- OBSERVED (W9): Even with Context Awareness off, dictionary words, name, languages, styles and app identity/category still go to the server.
- OBSERVED (W5): For coding, Flow dynamically captures file and directory names as context entries.

### 1.4 Auto-edits, Backtrack, formatting, lists
- OBSERVED (W10): Auto Cleanup levels: None (raw transcript), Light (default; filler removal and grammar), Medium (also rewords for clarity). Earlier "High" and "Full" levels are no longer selectable.
- OBSERVED (W8): Backtrack triggers include "actually", "scratch that", "never mind", or simply restating. The whole abandoned phrase is removed. Ordinary uses of "actually" are kept; ambiguous corrections and cut-offs without a replacement are deliberately left in.
- OBSERVED (W8): Lists: spoken "one… two…" / "first… second…" become a list and the spoken markers are dropped. Spoken punctuation and "new line"/"new paragraph" commands override automatic punctuation; a mark discussed by name (e.g. "remove the comma") stays as words. Flow avoids inserting em dashes on its own.
- OBSERVED (W8): Trailing-period removal depends on writing style and app category (messaging apps).
- OBSERVED (W8, W10): Safety valves: if formatting fails the unformatted transcript is pasted; "Undo AI edit" restores the raw transcript; formatting is skipped for Command Mode and when dictating into recognised AI apps / coding-agent terminals; URLs, emails and file names are pasted as spoken.
- OBSERVED (W1): The CTO post describes LLMs as high recall but "very low precision" for edits, and lists calibrated uncertainty (telling users what to review) as an unsolved goal.

### 1.5 Accents, multilingual, Hinglish
- OBSERVED (W11): 100+ languages; auto-detect on Mac/Windows/iOS; 23 languages identifiable from speech alone. Flow detects **one language per dictation, not per word**.
- OBSERVED (W11): Hinglish (Hindi in Latin script, English formatted normally) must be **selected explicitly**; it is not auto-detected, and selecting Hindi + English does not produce Latin-script Hindi. Hindi/Urdu get an extra language check.
- OBSERVED (W12): Mixed-language speech is described as less reliable. Less common languages add roughly a second.
- OBSERVED (W1, W2): Code-switching and accent adaptation are named as open problems; W2 proposes target app, topic history, common names and voice embeddings as context.
- OBSERVED (W5): Code-switching example is a Hindi sentence containing the English word "file", where the script choice for that word is the hard part.
- CLAIMED (W5): Hindi internal WER 11.8% (Canto-1: 14.2%) — the smallest relative gain of the 14 languages listed; conversational Hindi 7.01% on a third-party set.
- INFERRED: Wispr's own docs treat Hinglish as an explicit output-script mode, not something detection solves. That is the pattern to copy.

### 1.6 Privacy
- OBSERVED (W14): "Privacy Mode" was renamed; the current control governs whether audio, transcripts and edits are used for model improvement. The page states zero-data-retention agreements with third-party AI providers (providers not named).
- OBSERVED (W13): Turning model-improvement off does not stop cloud processing; metadata (word count, duration, app, URL, timestamp, mic, detected language, edit statistics) is still uploaded. Dictation cloud storage is a separate toggle. Audio for retry is kept 14 days (W8).

---

## 2. Other dictation products (documented behaviour only)

### Superwhisper
Sources: https://superwhisper.com/docs/get-started/interface-vocabulary.md , https://superwhisper.com/docs/models/voice.md , https://superwhisper.com/docs/modes/custom.md , https://superwhisper.com/docs/common-issues/context.md , https://superwhisper.com/docs/common-issues/hallucinations.md
- OBSERVED: Vocabulary words are sent with the audio as recognition hints (mechanism not specified). Docs advise keeping the list short: too many words can confuse the model and affect language detection.
- OBSERVED: Replacements run after transcription as plain case-insensitive text substitution; docs present them as the only mechanism with guaranteed output. One replacement per mis-hearing variant is recommended.
- OBSERVED: Voice models offered include its own cloud model, Deepgram Nova-2/3, ElevenLabs Scribe v2, and local Whisper (whisper.cpp), Parakeet and Cohere Transcribe. Docs note Parakeet can hallucinate on single words.
- OBSERVED: Context is per-mode and has three sources: selected text (captured at record start), clipboard (copied within three seconds before recording or during it), application (active input field text plus window name/title, captured after transcription and before the LLM step).
- OBSERVED: Hallucination causes listed by the docs: silence in audio, long vocabulary lists, vague or conflicting prompts, small LLMs, and excess context. Fixes: silence removal (on by default), trimming vocabulary, limiting context, and comparing raw vs AI output in history.
- OBSERVED: Custom-mode prompts support 2–3 spoken-input → output example pairs.

### Aqua Voice
Sources: https://aquavoice.com/faq (blog post https://aquavoice.com/blog/building-voice-model-for-code returned 404)
- OBSERVED: Optional "Deep Context" uses on-screen context; a Dictionary exists; transcription model is user-selectable (own "Avalon 1.5" or Whisper); auto-detect uses "Instant" rather than "Realtime" mode on desktop.
- CLAIMED: Median 365 ms from key release to final text in the vendor's own Nov 2026 Mac test.
- CLAIMED (third-party review pages, unverified): dictionary size caps by plan (5 free / 800 Pro).

### Willow Voice
Source: https://willowvoice.com/privacy-policy (no public technical docs found; other pages are marketing)
- OBSERVED (policy): Context Awareness is optional; when on, relevant active-window text is processed briefly for that transcription and not retained. Privacy Mode is the default; providers are under zero-retention / no-training controls.
- CLAIMED (marketing): Auto-dictionary learns from corrections; open file/variable names are picked up in Cursor/Windsurf.

### Typeless
Sources: https://www.typeless.com/ , https://www.typeless.com/help/quickstart/history-and-dictionary
- OBSERVED (help page): Dictionary has "Manually-added" and "Auto-added" lists; correcting a word after dictation adds the preferred spelling automatically; CSV import; history is stored on-device with a configurable retention period.
- CLAIMED (homepage): filler and repetition removal, self-correction handling, auto-formatting of lists, per-app tone, 100+ languages with mixing, zero cloud retention.

### MacWhisper
Sources: https://macwhisper.helpscoutdocs.com/article/37-find-and-replace-in-transcriptions (via search excerpt), https://docs.macwhisper.com/article/31-app-specific-dictation-prompts
- OBSERVED: Global Replace rules apply to future transcripts, with whole-word and case options. A dictation prompt can be bound to a specific app (e.g. translate in a chat app, tone check in email).
- Not found: documentation confirming a Whisper initial-prompt vocabulary field.

### OpenAI dictation / transcription models
See 3(b). No public doc describing ChatGPT's in-app dictation pipeline was found.

### Apple and Google
Sources: https://support.apple.com/guide/mac-help/use-dictation-mh40584/mac , https://support.google.com/gboard/answer/2781851
- OBSERVED (Apple): Auto-punctuation (commas, periods, question marks) can be toggled; spoken punctuation and "new line"/"new paragraph" commands; dictation stops after 30 s without speech; ambiguous words are underlined for the user to pick alternatives (an uncertainty UI). No custom vocabulary is documented for standard Dictation (a separate Voice Control vocabulary page exists).
- OBSERVED (Google Gboard help): Spoken punctuation commands; word replacement by long-pressing a word and re-speaking. The page does not document auto-punctuation, on-device processing or personalisation.

### Cross-product pattern
- INFERRED: Every product that documents its internals separates **(1) recognition hints** (probabilistic, keep short) from **(2) deterministic post-replacements** (guaranteed). Every product with an LLM step documents **a raw fallback and an undo**. Context is always opt-in or scoped, and excluded from sensitive fields.

---

## 3. Provider facts

### (a) Groq speech-to-text
Sources: https://console.groq.com/docs/speech-to-text , https://console.groq.com/docs/models , https://console.groq.com/docs/deprecations , https://github.com/openai/whisper/discussions/2363 , https://developers.openai.com/cookbook/examples/whisper_prompting_guide
- OBSERVED: Production STT models today are `whisper-large-v3` ($0.111/hour) and `whisper-large-v3-turbo` ($0.04/hour). `distil-whisper-large-v3-en` was shut down 23 Aug 2025 with turbo as the replacement.
- OBSERVED: Turbo is transcription-only; large-v3 also translates. Groq's page lists WER 12% (turbo) vs 10.3% (large-v3) and recommends large-v3 for error-sensitive multilingual use. The benchmark behind those WERs is not stated on the page.
- OBSERVED: `prompt` is limited to 224 tokens and is described as guiding style and spelling, not as instructions.
- OBSERVED: `response_format` is `json`, `verbose_json` or `text`. `timestamp_granularities[]` accepts `segment` and/or `word`.
- OBSERVED: `verbose_json` segments carry `avg_logprob`, `no_speech_prob`, `compression_ratio`, `temperature`, `tokens`, start/end. Word granularity returns only word, start, end — **no per-word probability**.
- OBSERVED: Groq's guidance: `avg_logprob` around −0.5 or lower may signal a problem; `no_speech_prob` near 1 suggests non-speech; unusual `compression_ratio` suggests repetition.
- OBSERVED: File limits 25 MB (free) / 100 MB (dev) with a 25 MB direct-attachment cap; **minimum billed length is 10 seconds per request**. Passing `language` improves accuracy and latency. Temperature 0 is the recommended default.
- OBSERVED (doc inconsistency): the parameter table says word timestamps need `verbose_json`, while a code comment on the same page mentions `json`. Test against the live API.
- OBSERVED (OpenAI turbo announcement): turbo has 4 decoder layers versus 32; it was fine-tuned on transcription data only; accuracy is similar to large-v2 overall with larger degradation on some languages (Thai and Cantonese named); it does better on clean FLEURS audio than on Common Voice.
- OBSERVED (OpenAI Whisper prompting guide): only the final 224 prompt tokens are used; Whisper imitates the prompt's style and does not obey instructions; listing names fixes spellings; short prompts are less dependable; the guide itself calls the techniques not especially reliable.
- INFERRED: At a 10 s billing floor, a 3-second dictation costs the same as 10 s (about $0.00011 on turbo, $0.00031 on large-v3). Cost is negligible for one user, so the turbo-vs-v3 choice should be made on accuracy and latency for your voice, not price. Hindi/Hinglish is the case where large-v3 is most likely to be worth it.

### (b) OpenAI transcription models
Sources: https://developers.openai.com/api/docs/guides/speech-to-text , https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create , https://developers.openai.com/api/docs/models/gpt-transcribe
- OBSERVED: The guide now recommends `gpt-transcribe` and marks `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` and `gpt-4o-transcribe-diarize` as deprecated with a stated shutdown date of 26 Feb 2027.
- OBSERVED: `timestamp_granularities[]` is supported only for `whisper-1` (requires `verbose_json`). For `gpt-4o-transcribe` / `gpt-4o-mini-transcribe` the only response format is `json` — so no timestamps.
- OBSERVED: `include: ["logprobs"]` works with `json` on `gpt-4o-transcribe` and `gpt-4o-mini-transcribe` (token log-probabilities). Both support `prompt` and streaming.
- OBSERVED: `gpt-transcribe` is priced at $0.0045/minute, supports streaming, and accepts context, keyword hints and multiple language hints (described as helping code-switching). Logprob and timestamp support are not stated on its model page.
- INFERRED: Do not build on `gpt-4o-transcribe`: it is on a published shutdown path. `gpt-transcribe` costs about $0.27/hour versus Groq turbo's $0.04/hour.

### (c) Custom-vocabulary mechanisms elsewhere
- **Deepgram Nova-3** — https://developers.deepgram.com/docs/keyterm , https://developers.deepgram.com/docs/models-languages-overview
  - OBSERVED: `keyterm` parameter, repeated per term, 500-token cap per request, 20–50 focused terms recommended, casing preserved, updatable mid-stream. Very common words are discouraged.
  - OBSERVED: Nova-3 lists `hi` and `en-IN`. The fetched page showed the `multi` code-switching option (which includes Hindi) under nova-3-medical only — verify for general Nova-3.
- **AssemblyAI** — https://www.assemblyai.com/docs/speech-to-text/pre-recorded-audio/keyterms-prompting , https://www.assemblyai.com/docs/getting-started/supported-languages
  - OBSERVED: `keyterms_prompt` takes up to 1,000 words/phrases, up to 6 words each, with real capacity possibly lower; a separate free-text `prompt` describes the domain. Legacy "word boost" is not mentioned on the current page.
  - OBSERVED: Hindi is supported; in Universal-2 it sits in the >10% to ≤25% WER tier. No `en_in` code — a single Global English.
- **Speechmatics** — https://docs.speechmatics.com/speech-to-text/features/custom-dictionary , https://docs.speechmatics.com/speech-to-text/languages
  - OBSERVED: `additional_vocab` with `content` plus optional `sounds_like` pronunciations; 1,000 entries recommended, entries over 6 words dropped. This is the only provider here documenting explicit pronunciation hints.
  - OBSERVED: Hindi supported; no Hindi–English bilingual pack listed; one Global English model for accents.
- **ElevenLabs Scribe** — https://elevenlabs.io/docs/capabilities/speech-to-text
  - OBSERVED: Keyterm prompting: batch up to 1,000 keyterms of 50 characters; realtime up to 100 keyterms / 1,000 characters; costs extra. Word-level timestamps provided. English in the ≤5% WER tier and Hindi in the >5% to ≤10% tier for Scribe v2 (vendor tiers).

---

## 4. Research literature

### Contextual biasing / hotwords for Whisper
- **Robust Speech Recognition via Large-Scale Weak Supervision** (Whisper), 2022 — https://arxiv.org/abs/2212.04356 — *not re-fetched in this session*; background reference for the prompt mechanism and segment-level timestamps.
- **Whisper prompting guide** (OpenAI cookbook) — https://developers.openai.com/cookbook/examples/whisper_prompting_guide — OBSERVED: 224-token window, style imitation only, name lists help but unreliably.
- **Can Contextual Biasing Remain Effective with Whisper and GPT-2?** (Sun et al., Interspeech 2023) — https://arxiv.org/abs/2306.01942 — OBSERVED: TCPGen neural biasing with a 1,000-word list considerably reduces errors on biasing words. Needs a trained biasing component and decoder access.
- **CB-Whisper: Contextual Biasing Whisper using Open-Vocabulary Keyword-Spotting** (Li et al., LREC-COLING 2024) — https://aclanthology.org/2024.lrec-main.262 ; related arXiv record https://arxiv.org/abs/2309.09552 (later versions retitled as a multitask "KWS-Whisper" approach, Interspeech 2024) — OBSERVED: spot entity words in encoder states, then feed only detected entities as the prompt; improves entity recall; cost grows with list size. Takeaway: **filter the list before prompting**.
- **Prompting the Hidden Talent of Web-Scale Speech Models** (Peng et al., Interspeech 2023) — https://arxiv.org/abs/2305.11095 — OBSERVED: task-specific prompts gave 10–45% gains on zero-shot tasks including code-switched ASR.
- Wispr Canto / Canto-2 posts (W3, W5) — OBSERVED: biasing raises recall and false substitutions together; needs explicit penalties to control; recall decays with list size.

### Whisper word timestamps and silence
- **WhisperX** (Bain et al., Interspeech 2023) — https://arxiv.org/abs/2303.00747 — OBSERVED: Whisper's utterance timestamps can be inaccurate, word timestamps are not native, and long-form decoding is prone to drift, hallucination and repetition. Fix: VAD pre-segmentation plus forced phoneme alignment.
- **CrisperWhisper** (Wagner et al., Interspeech 2024) — https://arxiv.org/abs/2408.16589 — OBSERVED: tokenizer changes plus DTW on cross-attention improve word timestamps; fine-tuned for verbatim output that keeps fillers; also reduces hallucination.
- **whisper-timestamped** (README) — https://github.com/linto-ai/whisper-timestamped — OBSERVED: Whisper was trained for roughly one-second segment timestamps; skipped fillers and repetitions shift the next word's timestamp; offers per-word confidence, a VAD pre-pass and a disfluency marker.
- **Whisper Has an Internal Word Aligner** (Yeh et al., ASRU 2025) — https://arxiv.org/abs/2509.09987 — OBSERVED: only some attention heads align well; earlier evaluations used loose (>200 ms) tolerances.
- INFERRED: Word start/end times from stock Whisper (including Groq's) are unreliable exactly at pauses and dropped disfluencies. Do not use them to decide where a self-correction or pause occurred.

### Hallucination
- **Careless Whisper** (Koenecke et al., 2024) — https://arxiv.org/abs/2402.08021 — OBSERVED: about 1% of transcriptions contained wholly hallucinated phrases; more common with longer non-vocal durations.
- **Investigation of Whisper ASR Hallucinations Induced by Non-Speech Audio** (Barański et al., ICASSP 2025) — https://arxiv.org/abs/2501.11378 — OBSERVED: a small recurring set of hallucinated strings; a "bag of hallucinations" post-filter reduces WER.
- **Calm-Whisper** (Interspeech 2025) — https://arxiv.org/abs/2505.12969 — OBSERVED via search excerpt: three decoder heads cause most non-speech hallucination; fine-tuning them cuts it by over 80%. Requires training.

### LLM error correction / N-best rescoring
- **HyPoradise** (Chen et al., NeurIPS 2023) — https://arxiv.org/abs/2309.15701 — OBSERVED: 334k+ N-best/reference pairs; LLM correction from N-best lists can beat the re-ranking upper bound.
- **Can Generative LLMs Perform ASR Error Correction?** (Ma et al., 2023) — https://arxiv.org/abs/2307.04172 — OBSERVED: compares unconstrained generation with constrained selection from the N-best list.
- **ASR Error Correction using Large Language Models** (Ma et al., 2024) — https://arxiv.org/abs/2409.09554 — OBSERVED: unconstrained decoding can hurt, e.g. on unseen domains; N-best- or lattice-constrained decoding is proposed as the remedy.
- OBSERVED (W1; Superwhisper hallucination doc): practitioners report the same failure — LLM edits are low-precision and can add content or answer the dictated text.
- INFERRED: The literature's safe form is *choose among ASR hypotheses*, not *rewrite freely*. Groq returns one hypothesis, so true N-best is unavailable there; a second hypothesis from a second model/temperature is the only approximation.

### Disfluency and self-repair
- **Conversational Speech Reveals Structural Robustness Failures in SpeechLLM Backbones / DRES** (Teleki et al., 2025) — https://arxiv.org/abs/2509.20321 — OBSERVED: disfluency removal as a deletion-only probe; reasoning models systematically over-delete fluent content; fine-tuning helps but generalises poorly. Search excerpt adds that segmenting input improved results.
- CrisperWhisper and whisper-timestamped (above) — OBSERVED: stock Whisper tends to drop fillers on its own, which removes evidence the editor might need for repairs.
- INFERRED: Frame cleanup as *deletion-only by default* with a non-reasoning model, short segments, and explicit examples; treat rewording as a separate, opt-in level (this is what Wispr's None/Light/Medium does).

### Indian-English and Indic robustness
- **Svarah** (Javed et al., 2023) — https://arxiv.org/abs/2305.15760 — OBSERVED: 9.6 h, 117 speakers, 65 locations; finds clear room for improvement on Indian accents across six open and two commercial systems.
- **Vistaar / IndicWhisper** (Bhogale et al., Interspeech 2023) — https://arxiv.org/abs/2305.15386 — OBSERVED: Whisper fine-tuned on 10.7k hours over 12 Indian languages is best on 39 of 59 benchmarks.
- **IndicVoices** (Javed et al., 2024) — https://arxiv.org/abs/2403.01926 — OBSERVED: 7,348 h, 16,237 speakers, 22 languages, mostly extempore speech.
- **IndicConformer 600M** (model card) — https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual — OBSERVED: 22 Indian languages, CTC + RNNT, MIT licence, gated files; English is not in its language list.
- INFERRED: Indic-specialised open models do not cover English or English-dominant Hinglish dictation, so they are not a drop-in for your use.

### Speaker adaptation with few samples
- **Enhancing Quantised End-to-End ASR Models via Personalisation** (Zhao et al., 2023) — https://arxiv.org/abs/2309.09136 — OBSERVED: LoRA speaker adaptation on quantised Whisper gives 15.1% relative WER reduction with about 1% extra parameters. Per-speaker data requirement not stated in the abstract.
- **ASR Personalization in Pathological Voice** (Giaimis et al., 2026) — https://arxiv.org/abs/2610.24572 — OBSERVED: LoRA on all attention layers was most reliable; gains depend on utterance length, and short utterances remain hard.
- OBSERVED via search excerpts only: papers on atypical speech describe full fine-tuning as overfitting-prone with only a few hours from one speaker, and present LoRA as the mitigation.
- INFERRED: Benefits are demonstrated mainly for atypical speech or with hours of data; gains for a typical speaker from minutes of audio are not established by anything I found. Adapted weights also cannot be loaded into Groq.

### VAD
- **Silero VAD quality metrics** (project wiki) — https://github.com/snakers4/silero-vad/wiki/Quality-Metrics — OBSERVED (self-reported): on the multi-domain set, ROC-AUC 0.97 (v6), 0.96 (v5), 0.73 (WebRTC); accuracy on 31.25 ms chunks 0.92 / 0.91 / 0.74. On noise-only audio, v6 is far better than v5 (0.87 vs 0.61 on ESC-50). Thresholds should be tuned per domain.

---

## 5. What to build (single user, no training infrastructure)

All items in this section are INFERRED recommendations from the evidence above.

### Worth doing, in priority order

1. **Two-tier vocabulary: short prompt hints + deterministic replacements.** Replacements (whole-word, case-insensitive, longest match wins, saved casing) are the only mechanism any vendor documents as guaranteed. Let one dictionary entry hold several "heard as" variants.
2. **Relevance-selected Whisper prompt, not the whole dictionary.** The window is 224 tokens and only the tail counts; Superwhisper warns long lists cause errors; Canto data shows recall decays and false substitutions rise with list size. Pick roughly 20–50 terms per request (recently used, app-relevant, names visible near the cursor), written as a natural sentence, most important last. Track false flips: if a dictionary term appears where the user then corrects it back, demote it from the prompt but keep its replacement rule.
3. **Guarded LLM editor.** Deletion-only by default (fillers, repeats, explicit backtracks); rewording only at an opt-in level. Give it the dictionary and app category. Add mechanical guards: reject output whose length or content diverges too far from the raw transcript, or that introduces words absent from raw + dictionary; on any failure or timeout paste the raw transcript. Keep an undo-to-raw. Skip the editor for very short utterances, URLs/emails/file names, and when dictating into AI chat or terminals.
4. **Backtrack rules copied from documented behaviour.** Explicit triggers ("actually", "scratch that", "never mind") plus restatement; remove the whole abandoned phrase; when ambiguous, leave it in. Use few-shot examples including the non-correction use of "actually". Decide from text, not from word timestamps.
5. **Silence and hallucination hygiene.** Silero VAD (v5 or later) to trim leading/trailing silence and to refuse to send non-speech; then gate on `no_speech_prob`, `avg_logprob`, `compression_ratio` from `verbose_json`; add a small blocklist of known hallucinated strings; detect the prompt being echoed back as the transcript.
6. **Segment-level uncertainty as a review cue.** Groq gives no per-word probability. Use segment metrics to flag a dictation for review. If you later want word-level cues, your local faster-whisper path or a second-model disagreement check are the available routes (see section 6 caveat).
7. **App context, kept local and narrow.** App/process name → category → style and trailing-punctuation rules; text before the cursor → casing/spacing continuity; visible names → prompt candidates. Exclude password and numeric fields, URL bars and financial apps. Skip screenshots.
8. **Learn from corrections conservatively.** If you can observe the user's edit after paste: only auto-add when the change is a single word or short phrase, phonetically or orthographically close to what was pasted, and seen more than once. Show auto-added entries in a separate list the user can delete (Typeless's documented pattern; Wispr filters with alignment confidence and edit shape).
9. **Explicit Hinglish mode.** Do not rely on language detection — Wispr itself requires explicit selection and one language per dictation. Offer a per-mode setting: language hint, output script (Latin vs Devanagari), and whether the LLM transliterates. Evaluate `whisper-large-v3` against turbo for this mode on your own recordings; Groq's docs point to v3 for error-sensitive multilingual work.
10. **Latency budget as a design constraint.** Use Wispr's published split (≈200 ms ASR, ≈200 ms LLM, ≈200 ms network, 700 ms total) as the target; one second is the perceptual limit they cite. Always pass `language` when known.
11. **A small personal regression set.** Record 50–100 of your own utterances (names, Hinglish, short commands, self-corrections). Track term recall and false-flip rate separately, plus an edit-rate metric — the same three measures Wispr reports. This is what makes items 2, 3 and 9 decidable.

### Worth a cheap evaluation, not a commitment
- A provider with first-class keyterm biasing as an alternative ASR for name-heavy dictation: Deepgram Nova-3 (`keyterm`, `en-IN`, `hi`), ElevenLabs Scribe (keyterms, word timestamps), or `gpt-transcribe` (keyword and multi-language hints). Run them through the regression set before deciding.

### Not worth it
- **LoRA / speaker fine-tuning of Whisper.** Evidence is for atypical speech or hours of data; overfitting risk; needs training and evaluation infrastructure; cannot run on Groq, so it would only help the fallback path.
- **TCPGen, CB-Whisper/KWS-Whisper, attention-head surgery (Calm-Whisper).** All need training or decoder/encoder access that a hosted API does not give.
- **Training-time context policies (Canto-style RL).** Requires a data flywheel and rollout infrastructure.
- **True N-best rescoring.** Groq returns one hypothesis; emulating N-best doubles ASR calls for uncertain gain. A guarded single-hypothesis editor captures most of the benefit.
- **Free-form "fix the transcript" LLM prompts or reasoning models for cleanup.** Documented over-deletion and added-content failure modes.
- **Using Whisper word timestamps to locate pauses, repairs or cut points.** Unreliable precisely at silences and dropped fillers. Forced alignment (WhisperX-style) fixes this but adds a model and latency that dictation does not need.
- **Per-word language detection for code-switching.** No product surveyed documents it working; even Wispr detects one language per dictation.
- **Building on `gpt-4o-transcribe` / `gpt-4o-mini-transcribe`.** Published shutdown date of 26 Feb 2027.
- **Indic-only models (IndicConformer) for the fallback.** No English support.
- **Screenshot-based context.** Off by default even at Wispr; high privacy cost; accessibility text gives most of the value.

---

## 6. Not fetched / not verified

- `https://wisprflow.ai/research/canto` returned navigation only; Canto details come from `https://wisprflow.ai/canto`.
- Wispr's exact WER values for Canto/Canto-2 on English are in figures and were not extracted. All Wispr benchmark comparisons are self-run and unverified. The independent "Voice Arena Dictation Bench" result they cite (79.4% ready-to-send) was not opened.
- Wispr's LLM and ASR third-party providers are not named publicly; whether any hosted LLM is still in the formatting path after Canto is not stated.
- Wispr's dictionary doc does not describe auto-learning from edits; the Canto post describes using edits for **model training**, which is a different thing. Whether the consumer app auto-adds dictionary words was not confirmed.
- `https://aquavoice.com/blog/building-voice-model-for-code` and `https://www.typeless.com/help/quickstart/key-features` returned 404. Aqua's dictionary caps and Typeless's self-correction behaviour rest on marketing or third-party pages.
- No public technical documentation found for Willow Voice; only its privacy policy and marketing.
- MacWhisper: no documentation found confirming an initial-prompt vocabulary field; the find-and-replace page was read only as a search excerpt.
- Superwhisper does not say how vocabulary hints are passed to each engine.
- Groq: the dataset behind the 12% / 10.3% WER figures is not stated; the page is internally inconsistent about whether word timestamps need `verbose_json`; whether the 224-token prompt is truncated from the front exactly as in open-source Whisper was not tested. No live API calls were made.
- OpenAI: logprob and timestamp support for `gpt-transcribe` not stated on the pages read; response formats for `gpt-transcribe` not specified.
- Deepgram: whether `multi` code-switching is available on general Nova-3 (the fetched page showed it under nova-3-medical only). AssemblyAI legacy `word_boost` status not confirmed. ElevenLabs pricing and Scribe latency not on the page read.
- Apple: what contact/vocabulary data standard Dictation uses was not on the page read. Google: on-device processing and auto-punctuation for Gboard / Pixel voice typing not documented on the page read.
- Papers: only abstracts or READMEs were read. The Whisper paper (2212.04356) was not re-fetched. Calm-Whisper, DRES detail and the LoRA overfitting statements come from search excerpts. No paper found that quantifies faster-whisper word-timestamp drift across silences, or how many minutes of audio LoRA speaker adaptation needs for a typical speaker.
- The statement that faster-whisper exposes per-word probabilities is from prior knowledge, not checked in this session — confirm in your installed version before designing around it.
- All fetched content was machine-summarised; individual figures may contain extraction errors.
