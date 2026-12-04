# Harvionyx Flow dictation engine: audit, architecture, roadmap

Written for 0.3.0 (2026-12-03). Research and sources are in [RESEARCH.md](RESEARCH.md). Measured results and status are in [DICTATION_ENGINE_PROGRESS.md](../../DICTATION_ENGINE_PROGRESS.md).

## 1. Audit of 0.2.4

### Active path

Recording (renderer, WebM/Opus) → `transcription:run` (main) → speech-to-text → dictionary and replacements → spoken commands and backtrack → pause layout → AI editor (optional) → formatting → insertion → auto-learn → history.

The installed profile used cloud speech-to-text (Groq `whisper-large-v3-turbo`), an AI editor (Groq `openai/gpt-oss-20b`), English, clean formatting, paragraphs at 1.1 s pauses. This was read from the settings file; no key or dictated text was printed.

### What was wrong, with evidence

| Problem | Cause found | Evidence |
|---|---|---|
| Pauses did not become points | Breaks were taken from provider word timestamps. Whisper-family timestamps stretch a word across a silence. | 71 real recordings (counts only): 19 silences of 1.1 s or more were present in the audio, 6 were visible as gaps in provider timestamps. On 20 synthetic recordings with known pauses, 13 of 20 files had every break right. |
| Meaning changed ("expecting" → "experiencing") | The AI editor could swap a correctly spelled word and the validator only checked numbers, negation and paragraph count. | Reproduced with the configured editor on synthetic text. |
| Self-corrections kept both versions | Deterministic backtrack knew a few phrasings; the editor prompt contained one worked example (Friday → Monday) and the validator rejected an edit that dropped the first day, so a correct fix was thrown away. | Baseline text cases: corrections 4 of 12 passed. |
| Paused paragraphs merged by the editor | The editor received plain text with blank lines and was free to merge. A merged result was rejected whole, losing all tidy-up. | Baseline structure cases and code reading. |
| A product name's casing was hardcoded | `speech-layout.cjs` rewrote one specific term. | Code reading. Removed; casing now comes from the user's dictionary. |
| Auto-learn saved damaged words | The native focused-field reader wrote non-ASCII text through the console code page; the result (mojibake) looked like a user correction. | Reproduced in a test. A count-only scan of the current profile on 2026-12-03 found no damaged entries left in the dictionary, replacements or learned words. |
| No way to see engine health | Diagnostics recorded no pause, editor or timing outcome. | Code reading. |

### Assumptions in the brief that the evidence did not support

- "Better pause detection needs a better model." The model was not the limit. The audio already contains the pauses; the app was reading them from the wrong place.
- "Personal names need acoustic personal training." For a single user with tens of names, prompt hints plus deterministic sound-alike replacement and learning from the user's own fixes cover the cases found. Training on unverified recordings would add risk without a measured gain, so none was built.
- "The AI editor should handle self-corrections." It handles them better than rules, but only when it is allowed to drop the corrected fact. Without a guard that distinguishes a correction from a silent deletion it is unsafe. The fix was the guard, not a bigger model.

## 2. Architecture in 0.3.0

```
audio ──► pause timeline (renderer, local)  ─┐
      └─► speech-to-text (words optional)   ─┼─► pause layout ─► backtrack ─► AI editor ─► edit guard ─► format ─► insert
dictionary, replacements, learned words ─────┘                        (numbered parts)   (revert / reject)
```

### Pause timeline (`src/audio/pause-timeline.ts`)

The recording is decoded once in the renderer (about 43 ms per recording, measured) and reduced to a list of silences with start and end times. Only these numbers go to the main process, where `sanitizeTimeline` rejects anything malformed. No audio leaves the machine for this.

### Pause layout (`electron/speech-layout.cjs` → `pauseLayout`)

A break goes after the last word that ends before the middle of a silence. If the provider gives no word times, word positions are estimated from text length across the speech span. Two modes:

- **smart**: break only where a thought can end (sentence end, or a clause boundary on a long pause); a correction cue stays attached to what it corrects.
- **strict**: break at every pause over the threshold.

Layouts: paragraphs, lines, bullets, off. Words are never removed or reordered; a test asserts this for every mode.

### Editing with a guard (`electron/rewrite-service.cjs`, `electron/edit-guard.cjs`)

- Paragraphs are sent as numbered parts `[[n]]` and must come back with the same numbers, so structure survives. A malformed answer is discarded.
- `revertWordSwaps` aligns the text before and after editing. A one-for-one swap of a content word that is not a spelling fix, an inflection, a homophone or a dictionary term is put back, and the rest of the edit is kept.
- `editProblem` then rejects the edit if a number, day, time or negation appeared or changed. A fact may disappear only when the speaker used a correction phrase, or when a whole paragraph was the correction.
- Deterministic backtrack (`electron/backtrack.cjs`) runs first and resolves the unambiguous cases without the network.

### Personalization

Dictionary terms are sent as recognition hints, applied as sound-alike replacements, and now define capitalisation (`restoreTermCasing`). Auto-learn records the user's own in-place fixes and refuses damaged text. All of it is visible and removable in Settings. Nothing is trained and no new audio is retained.

### Observability

Each dictation stores labels and numbers only: editor outcome, pause source, pauses heard, breaks placed, words restored, confidence, timings. Insights shows the totals.

### Where this differs from what was asked, and why

1. **Audio-measured pauses instead of a better timestamp model.** Cheaper, provider-independent, and measured as more accurate.
2. **No personal acoustic model.** No held-out evidence that it would help; consent and rollback cost is high.
3. **No answer-quality claims against other products.** There is no controlled same-audio comparison, so none is claimed.
4. **Guarded, deletion-first editing instead of a freer rewrite.** A dictation tool that changes one fact silently is worse than one that leaves a filler word in.

## 3. Roadmap

| Priority | Item | Why | Needs |
|---|---|---|---|
| 1 | Record 30–50 real dictations with the user's consent and a verified transcript | Every number so far is from synthetic speech or text. Real word error rate, name accuracy and pause accuracy for this speaker are unknown. | Consent and about 30 minutes of the user's time |
| 2 | Same-audio comparison against other dictation products | Required before any "better than" statement | The recordings above, and the user running the other apps |
| 3 | Teach a name by voice ("spell it once, say it twice") | Shortens the first-time miss for unfamiliar names | Design and tests |
| 4 | Compare `whisper-large-v3` with turbo on the recorded set | Research suggests fewer name errors at higher latency; unmeasured here | Recordings; small extra provider cost |
| 5 | Review screen that flags suspicious learned words | Learned words are only as good as the fixes they came from | UI work |
| 6 | Streaming preview | Perceived speed; current end-to-end time is dominated by the two network calls | Larger change |

## 4. Additions in 0.4.0

### Pause decisions

`pauseLayout` now returns one note per measured silence: where it is, how long, whether it made a break, and why. Three thresholds are used: the chosen pause length, a shorter one after a finished sentence (about half), and a longer one inside an unfinished sentence in natural mode. `electron/pause-profile.cjs` learns the last two from the user's own measured pauses (lengths only) once there are enough samples, and only when the sentence pauses fall into two clear groups.

When word times are missing or disagree with the recording, each pause is placed by the share of speech time before it, snapped to the nearest sentence or clause end. Two full-length pauses that land on the same sentence end are spread to the neighbouring ends.

Modes in the UI map to layout and strictness: Natural (paragraphs, smart), Paragraph, Line break, Bullet points, Numbered points (all strict), Continuous (off).

### Structure that survives editing

In strict modes the editor receives numbered parts. `keepPointShape` and `editProblem` refuse an answer with a different number of parts or with parts in a different order, and the locally formatted text is used instead. A spoken correction is resolved before the parts are numbered, so it is the only thing that can remove a point.

### Names (`electron/pronunciation.cjs`)

1. `spokenForm` reads a term aloud ("n8n" → "en eight en"); `accentKey` reduces a word to consonant sounds with commonly confused sounds merged. `soundsAlike` compares both forms and needs the same syllable count within one.
2. `aliasIndex` holds forms each term was heard as: taught by voice, learned from an accepted correction, or from the user's own in-place fix. `correctVocabulary` trusts an exact alias and a close variant written as a name.
3. AI name check: the editor's provider is asked, in parallel with the edit, which name-like words may be one of the user's terms. `acceptRepairs` applies a suggestion only if the heard text was written as a name, is in the text, is not a number, and sounds like the suggestion.

Not possible: recovering a name that is in no list and was never taught. The recogniser's spelling is the only information there is.

### Dictation details (`electron/dictation-trace.cjs`, `src/ui/DictationTracePanel.tsx`)

Opt-in. One JSON file per dictation, newest 30 kept: recording length, loudness envelope, silences, provider words and segments, thresholds, pause notes, text after each stage, corrections, name check, editor outcome, warnings, final text, per-stage time. The panel draws the timeline.

## 5. Additions in 0.5.0

Order of work for one dictation:

1. Speech recognition, then pause layout (with the short-pause rule for a run of points).
2. Fillers and spoken commands.
3. `speech-repair.cjs`: seam duplicates, repeated phrases, self-corrections, restarts. Then the older `backtrack.cjs` rules.
4. Dictionary terms, then `known-terms.cjs`.
5. AI editor and AI name check, if a provider is set and not rate limited. Their output passes the edit guard as before.
6. Number, currency and time formatting.
7. `list-format.cjs`, then the pause-mode rendering.

### Why corrections moved in front of the AI editor

In 0.4.0 a restated instruction was left for the AI editor. That made the result depend on a provider being reachable and within its usage limit. The rules now run on the PC and take about 0.2 ms. The AI editor sees text that is already corrected, so the edit guard has less to judge.

### How a correction is recognised (`speech-repair.cjs`)

A cue word alone never removes text. One of these must hold:

- Restatement: the repair starts with a verb that was already said, and gives new values for parts of the same kind (same preposition, or both a day, a clock time or a span). Each restated part replaces the old one; everything else is kept. A pronoun object ("send it") keeps the original object.
- Same-kind replacement: after a cue, a short repair that is a number, a day or time, a name, or a preposition phrase replaces the last thing of that kind. After a clear cue ("I mean", "no wait", "correction", "sorry") the single name in the sentence can be replaced even when it is not the last word.
- Restart: the repair begins with two words that were just said.
- Abandoned start: a short opening that stops on a word no sentence ends with, followed by a fresh start with the same first word.

Blocked: additive wording ("also", "another", "separate", "as well", "too"), questions, conditions ("If we want to, we can"), short replies ("I wanted to, I really did").

### Duplicates

- A word written twice across a full stop is removed when the second sentence is a fragment that continues the first ("department. Department by Friday"), or when the word times show a copy lasting under 0.08 s.
- Phrases of two to five words said twice in a row are removed. "very, very", "had had", "again and again" and repeated numbers are kept.

### Lists (`list-format.cjs`)

Needs an announcement with a count or quantifier and a list noun at the end of a clause ("three things", "several issues", "the following steps"), or items numbered aloud. Items may follow in the same sentence, the next sentence, as that many short sentences, as numbered sentences, or as separate points. The count must match the items. Text after the list becomes a new paragraph. Not used in the Bullet and Numbered pause modes or when formatting is raw.

### Built-in terms (`known-terms.cjs`)

- Capitals: an exact match of a known term with different capitals is rewritten ("Postgresql" → "PostgreSQL"), also when a dot was dropped ("Nextjs", "Node js"). Acronyms of three letters or fewer and plain lowercase words are left alone.
- Near miss of a technical term: only for a capitalised word that is not first in its sentence, sounds the same, differs by one letter (two for nine letters or more) from exactly one term, and has another technical term in the same sentence.
- Surname: only directly after a known first name, when the word is not a known name and exactly one known surname sounds the same and differs by one letter.
- The user's dictionary is applied first and its words are never touched here.

### Provider usage limits (`rewrite-service.cjs`)

A 429 answer carries a wait time. Up to 3 s: wait and retry once. Longer: the model rests until that time and no requests are sent to it, so dictations are not delayed and the allowance is not used further. If `aiBackupModel` is set, it is used on the same provider while the main model rests.
