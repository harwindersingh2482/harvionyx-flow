# Dictation engine progress

Last updated: 2026-12-03. Current version: 0.4.0 (see the 0.4.0 follow-up at the end). Sections below up to the divider describe 0.3.0.

Related: [audit, architecture, roadmap](docs/dictation-engine/ENGINE.md) · [research and sources](docs/dictation-engine/RESEARCH.md) · [release notes](release-notes/0.3.0.md)

## Objectives

1. Pauses between ideas become separate points, with every provider, without losing words.
2. The AI editor never changes meaning; self-corrections are resolved.
3. Personal names and terms come from the user's own data, with nothing hardcoded.
4. Results are measured against a reproducible baseline, with separate development and test cases.
5. Ship as an in-place upgrade with a rollback path.

## Baseline and results

All numbers are from small sets. They show the direction of change inside this app. They are not a comparison with any other product.

### Pause boundaries

20 synthetic recordings (text-to-speech with known inserted silences), split into development and test. "Perfect" means every break in the file is in the right place and there are no extra breaks.

| Engine | 0.2.4 method (provider timestamps) | 0.3.0 smart | 0.3.0 strict |
|---|---|---|---|
| Cloud (Groq whisper-large-v3-turbo) | 13 / 20 perfect | 20 / 20 | 20 / 20 |
| Local (faster-whisper base) | 14 / 20 | 19 / 20 | not run |
| Text only, no timestamps | not possible | 20 / 20 | 18 / 20 |

71 real recordings from the profile, counts only (no text read or printed): 19 silences of 1.1 s or more in the audio; 6 visible in provider timestamps. Breaks placed: 0.2.4 method 7, smart 13, strict 19. There is no verified transcript for these, so this shows that more pauses are detected, not that every break is right.

Decoding in the real renderer: 20 / 20 recordings decoded, 95 / 96 inserted silences found, about 43 ms per recording.

### Editing with the real AI editor

36 synthetic text cases (18 development, 18 test) run through the real pipeline and the editor configured in the app. Personal dictionary was emptied for the run.

| Split | 0.2.4 | 0.3.0 |
|---|---|---|
| Development, all | 14 / 18 | 18 / 18 |
| Test, all | 13 / 18 | 18 / 18 |
| Self-corrections (both splits) | 4 / 12 | 12 / 12 |

Notes that limit these numbers:

- Two checks were loosened during the work to accept an equally correct spelling ("25" or "twenty five", "18" or "eighteen"). The 0.2.4 test figure above is re-scored with the same loosened checks (it was 12 / 18 before).
- The test split was run more than once while fixing the checker, so it is no longer a strictly unseen set. The cases themselves were not used to write rules, and none of the user's own example sentences appear in the code or prompt.
- Editor time: median about 680 ms, 95th percentile about 1.5 s per call. The benchmark hit provider rate limits, so total times in the result files are longer than normal use.

### Automated tests

58 files, 317 tests, all passing (`npx vitest run`). 36 are new, in `tests/dictation-engine.test.ts`. `npx tsc --noEmit` is clean.

A real bug was found by the new tests and fixed: the guard rejected an edit that wrote a spoken number as digits ("twenty five" → 25, "one lakh twenty five thousand rupees" → ₹1,25,000).

### Not measured

- Word error rate and name accuracy on the user's own voice. This needs recordings made with consent and a checked transcript.
- Any other dictation product on the same audio.
- Live typing into other applications after the upgrade, beyond the smoke test recorded below.

## Decisions

| Decision | Reason |
|---|---|
| Measure pauses from audio in the renderer | Provider timestamps hide two thirds of real pauses in the user's recordings |
| Smart and strict modes | A pause while thinking should not split a sentence; lists need every pause |
| Numbered parts for the editor | Keeps paragraphs without rejecting the whole edit |
| Put back swapped words rather than reject | Keeps punctuation and grammar fixes when one word was changed |
| Fact removal allowed only with a correction phrase | Lets real corrections through and blocks silent deletions |
| No personal model training, no new audio retention, no new cloud calls | No evidence of benefit; all would need opt-in |
| Capitalisation from the dictionary | Removes the one hardcoded term |

## Changed files

New: `electron/edit-guard.cjs`, `src/audio/pause-timeline.ts`, `tests/dictation-engine.test.ts`, `scripts/bench/*`, `benchmarks/results/*`, `docs/dictation-engine/*`, `release-notes/0.3.0.md`, this file.

Changed: `electron/speech-layout.cjs`, `rewrite-service.cjs`, `dictation-pipeline.cjs`, `backtrack.cjs`, `vocabulary-correction.cjs`, `correction-learning.cjs`, `settings-store.cjs`, `preload.cjs`, `main.cjs`, `diagnostics-log.cjs`, `cloud-transcription.cjs`, `history-store.cjs`; `native/FocusedContext.cs`; `src/ui/App.tsx`, `InsightsPage.tsx`, `style.css`, `src/vite-env.d.ts`; `tests/dictation-pipeline.test.ts`, `tests/speech-layout.test.ts`; `package.json`, `package-lock.json` (version only).

No dependency was added.

## Commands

```
npx vitest run                                   # tests
npx tsc --noEmit                                 # types
npm run build                                    # native helpers + app
npm run package:windows                          # installer in release/
node scripts/bench/pause-eval.mjs                # pause benchmark
npx electron scripts/bench/edit-eval.cjs <out.json> --split=test   # editor benchmark (uses the configured provider)
npx electron scripts/bench/renderer-decode.cjs   # decode check
```

## Install status

0.3.0 installed over 0.2.4 on 2026-12-03 at `C:Program FilesHarvionyx Flow` (admin prompt approved by the user). Verified: installed version 0.3.0, app starts, shortcut and keyboard helper registered, all 54 settings keys unchanged, dictionary, replacements, snippets and learned words identical, provider and history files present. Not verified: a live spoken dictation into another app.

## Personal voice test (set up 2026-12-03, waiting for recordings)

The user agreed to record about 30 short readings so accuracy can be measured on their own voice.

```
npx electron scripts/bench/voice-record.cjs      # record; consent screen first; saves to benchmarks/voice/ only
npx electron scripts/bench/voice-eval.cjs        # score with the app's real pipeline and dictionary
npx electron scripts/bench/voice-eval.cjs --no-vocab            # same, without the personal dictionary
npx electron scripts/bench/voice-eval.cjs --model=whisper-large-v3   # compare the larger speech model
```

- Prompts: `scripts/bench/voice-prompts.json` (10 plain, 6 names, 6 pauses, 4 corrections, 4 formats; half development, half test).
- Reports: word error rate, names right, breaks right, corrections and formats, time per dictation.
- Privacy: recordings stay in `benchmarks/voice/` (ignored by source control). Scoring sends each recording once to the speech provider already configured, as a normal dictation does. Nothing is trained. "Delete all recordings" in the recorder removes the folder.
- Limits: read speech is cleaner than spontaneous dictation, and 30 readings give a rough figure, not a precise one.
- Checked: recorder capture and save path with a fake microphone; scorer end to end on synthetic audio. Not checked: a real session.

## Rollback

- Application: run `release/Harvionyx-Flow-0.2.4-x64-Setup.exe`. It installs over 0.3.0.
- Settings: 0.3.0 adds `pauseMode` and the `lines` layout. 0.2.4 ignores the first; if `lines` was chosen, pick another layout after going back.
- Source: a full copy of the source before this work is in `..\harvionyx-flow-backup-2026-12-03-pre-0.3.0`.
- Learned words: unchanged in format; remove any entry in Settings.

## Next steps

See the roadmap in [ENGINE.md](docs/dictation-engine/ENGINE.md). The first item, real recordings with consent, unlocks most of the others.

---

# 0.4.0 follow-up (2026-12-03)

Release notes: [0.4.0](release-notes/0.4.0.md). Architecture additions: [ENGINE.md section 4](docs/dictation-engine/ENGINE.md).

## What was reported, and what was found

| Report | Cause found | Change |
|---|---|---|
| Six sentences with pauses gave three paragraphs | In the user's real recording the measured silences between sentences were 0.5 to 1.7 s. Only three were over the 1.1 s setting | A pause after a finished sentence needs about half the chosen length. Adaptive thresholds learn the user's own pause lengths |
| Points merged after AI editing | The editor could return fewer parts and the result was still accepted in some list layouts | Strict modes keep the point structure; a merged, split, dropped or reordered answer is refused |
| "Anatan" for n8n, "Barma" for Verma, "Arishav" for Rishabh | None of the three words is in the user's dictionary, so nothing in the app knew the right spelling. The recogniser spells an unknown name the way it sounds | Sound matching that reads letters and digits aloud, remembered mishearings, teach-by-voice, and an AI name check that must pass a sound check |
| Missing commas | The recogniser was sent a term list only, which gives sparse punctuation | The request now carries a punctuated style primer; the editor prompt names introductory and list commas |
| Amounts and percentages left in words | Only plain digit amounts were formatted | Lakh and crore amounts, percent, and clock times are formatted locally |

No user example is hardcoded. n8n, Verma and Rishabh were not added to the user's dictionary.

## Results

### Pause boundaries (synthetic speech with known silences, 20 files)

| Engine | Development (10) smart / strict | Test (10) smart / strict |
|---|---|---|
| Cloud, word times | 10 / 10 · 10 / 10 | 7 / 10 · 7 / 10 |
| Cloud, no timestamps at all | 10 / 10 · 10 / 10 | 7 / 10 · 5 / 10 |
| Local base, word times | 10 / 10 · 10 / 10 | 9 / 10 · 9 / 10 |
| 0.2.4 method, for reference | 7 / 10 | 6 / 10 |

The test figure is lower than in 0.3.0 (10 / 10). Cause: the three "hesitant" clips contain a 0.66 s hesitation where the recogniser wrote a full stop, and the new shorter sentence pause breaks there (6 breaks for 5). This is the cost of the change that fixes the user's real recording. It was not tuned away, because the clips are test data. Raising "Pause length" or leaving "Adapt to how I pause" on reduces it.

### The user's real six-sentence recording

Timing only is kept in `tests/fixtures/real-six-sentences.json` (no words). Result: 5 breaks, 6 paragraphs, in natural and strict modes, with and without provider word times. 0.3.0 gave 3 paragraphs. This is one recording.

### Names (text-level cases through the real pipeline and provider; not speech)

`scripts/bench/name-cases.json`: 7 reported mishearings, 11 unseen ones, 8 sentences that must not change.

| | Reported (7) | Unseen (11) | Must not change (8) |
|---|---|---|---|
| On-device only | 2 | 7 | 8 |
| With AI name check | 4 | 9 to 10 (varies by run) | 8 |

Failures, all expected: the term is not in the dictionary (n8n, Verma, Kubernetes, Postgres), or the heard form does not sound like the term ("Darisha" for Rishabh). Teaching the word by voice fixes the second kind. These cases start from misheard text, so they measure correction, not recognition.

### Editing

Test split, real editor: 18 / 18 (`benchmarks/results/text-test-0.4.0.json`). Editor time: median about 0.5 s, 95th percentile about 3 s.

### Automated tests

59 files, 398 tests, all passing. 81 are new in `tests/dictation-quality.test.ts`, including the regression cases asked for (expecting / experiencing, ₹2,75,000, 17.5%, Tuesday to Friday, fillers, subject-verb agreement) and "six pauses give six points" in every strict mode against an editor that merges, drops, splits or reorders. `npx tsc --noEmit` is clean.

Bugs found by the new tests and fixed: two pauses estimated onto one sentence end lost a point; the AI name check could turn an ordinary lowercase word into a name; a mid-sentence day correction ("Tuesday, actually Friday, at 4 PM") was left in.

## Acceptance scenarios: what is and is not evidence

| Scenario | Evidence |
|---|---|
| Six sentences, 2 s pauses | Real recording (one) and synthetic speech |
| Ten short points, 1 s pauses | Simulated timing only |
| Long conversational speech | Not tested |
| Pauses inside unfinished sentences | Synthetic speech |
| Corrections across paragraph boundaries | Synthetic speech and text cases |
| Unfamiliar Indian names, technical terms | Text-level cases only; no recognition measurement |
| Mixed Hindi-English | Not tested |
| Amounts and percentages | Text cases |
| Background noise | Two synthetic clips with added noise |
| Missing or wrong provider timestamps | Synthetic speech with timestamps removed; simulated wrong timestamps |

Recognition accuracy on the user's voice is still not measured. The recorder and scorer from 0.3.0 (`scripts/bench/voice-record.cjs`, `voice-eval.cjs`) are ready and need about 30 readings. Nothing here supports a claim of being better than another product.

## Privacy

- Dictation details are off by default, hold at most 30 dictations, stay in `%APPDATA%/harvionyx-flow/diagnostics/dictations`, and are not in the diagnostics export.
- The pause profile stores pause lengths only.
- Teach-by-voice sends one clip of up to 5 s to the configured speech provider, then deletes it.
- The AI name check sends the dictated text to the AI provider already used for editing, in parallel with the edit. It can be turned off in Dictionary.

## Rollback from 0.4.0

Run `release/Harvionyx-Flow-0.3.0-x64-Setup.exe`. Settings before the upgrade are in `%APPDATA%/harvionyx-flow/settings.pre-0.4.0.json`. 0.3.0 ignores the new settings keys.

## Install status (0.4.0)

Installed over 0.3.0 on 2026-12-03 at `C:/Program Files/Harvionyx Flow` from `release/Harvionyx-Flow-0.4.0-x64-Setup.exe`. Verified: installed version 0.4.0, app and keyboard helper running, the new engine modules are in the installed package, all 55 settings keys unchanged (compared by hash before and after), 13 dictionary terms, 4 replacements, 5 snippets and 4 learned words unchanged, provider file and history file identical, 371 recordings and 6 models still present. The new panels were opened and checked in a development copy with an empty profile. Not verified: a live spoken dictation in the installed app, and teach-by-voice with a real microphone.

# 0.5.0: spoken corrections, restarts, duplicates, lists, terms (2026-12-03)

Started from one real dictation (six points, about 98 s) where 0.4.0 left a spoken correction in place, merged two points, wrote a repeated word, did not make a list, and misspelled a name and three technical terms.

## What was found (evidence: the real recording replayed stage by stage)

| Symptom | Where it came from | Evidence |
|---|---|---|
| AI polish fixed none of it | The AI editor never ran. The provider answered HTTP 429: the free plan's 200,000 tokens per day were used up. The earlier benchmark runs in this project used most of that allowance. 0.4.0 showed a generic "skipped" warning. | The live request and the provider's error body |
| "…by Wednesday evening. Actually send it to the financial department. Department by Friday afternoon instead." | No offline rule handled a restated instruction with two changed parts; only the AI editor could, and it was not running | Stage text after "Self-corrections" equal to the input |
| "department. Department" | Written by the speech recogniser at an internal seam: the second "Department" is timed at 59.00–59.02 s, a 0.02 s word | Provider word times |
| Points 4 and 5 merged | The pause between them was 0.42 s, under the 0.5 s sentence pause. The break was never created; the AI editor did not remove it | Pause decisions in the trace |
| No list for "three things" | No list detection existed outside the Bullet/Numbered pause modes | Code |
| "I'm confident about our team, Sorry, I'm confident that…" | No offline restart handling | Stage text |
| Ayer, Langchain, Pinecon, N8n | Recogniser output. None were in the dictionary, so nothing could correct them | Raw transcript |
| "financial department" | Recogniser output ("finance" was said). Both are ordinary English, so nothing changes it | Raw transcript |

Adding prompt instructions would have changed nothing here: the editor was not being called.

## What changed

- `electron/speech-repair.cjs` (new): self-corrections, restarts and duplicates, offline, before the AI editor. Corrections are found by what was said again (same verb with new parts, a value of the same kind, or a restart on the same words), with cue words as supporting evidence only. Additive wording ("also", "another", "separate", "as well") and questions block a correction.
- `electron/list-format.cjs` (new): a list is made only when the speaker announced one ("three things", "the following steps") or numbered the items aloud. Setting: `autoLists`.
- `electron/speech-layout.cjs`: when most finished sentences in a dictation each end a point, a shorter pause at a remaining sentence end is a point too (bar set from that dictation's own pauses). Rupee amounts written in words become numbers.
- `electron/known-terms.cjs` and `known-terms-data.cjs` (new): bundled lists of about 780 technical terms and about 1,240 Indian names. Used for capitals, for a one-letter mishearing next to another technical term, and for a surname directly after a known first name. Setting: `knownTerms`.
- `electron/rewrite-service.cjs`: reads the provider's rate-limit answer, waits out a limit of up to 3 s once, otherwise stops calling that model until the limit resets and uses the optional backup model (`aiBackupModel`). The warning now says what happened and for how long.
- AI editing still runs after these steps and is still checked by the edit guard; it no longer has to do the corrections.

## Results

All numbers below are text cases through the real pipeline with the AI editor off. No audio and no provider is involved, except the replay row.

| Set | Correct | Expected changes made | False corrections |
|---|---|---|---|
| Assignment examples (used while building) | 11/11 | 10/10 | 0/1 |
| Held-out set 1, first run, before any fix | 64/69 | 34/39 | 0/30 |
| Held-out set 1 after fixes | 67/69 | 37/39 | 0/30 |
| Held-out set 2 (written after those fixes), first run | 29/30 | 15/16 | 0/14 |
| Held-out set 2 after one fix | 30/30 | 16/16 | 0/14 |

- Held-out set 1 by category, first run: correction 13/14, restart 6/8, duplicate 4/5, list 6/6, terms 5/6; unchanged-text cases 30/30.
- Still wrong: "Can you, could you send me the file?" and "I was going to, we should cancel the order." Both are left as spoken: a changed first word with no cue is also how ordinary sentences look ("I wanted to, they stopped me").
- The one miss in set 2 kept the meaning but changed the order ("tomorrow morning to the support team").
- Real recording replay (real recogniser output and measured pauses, AI off): six points; point 4 is "Please send the revised proposal to the financial department by Friday afternoon."; point 5 is a lead-in and three bullets; point 6 has the restart removed; Iyer, LangChain, Pinecone, n8n. "financial" stays.
- Pause benchmark (20 synthetic files, two recognisers): identical before and after the short-pause rule.
- Added processing time: median 0.2 ms per dictation for these steps.
- Automated tests: 424 pass (60 files), including 26 new ones in `tests/conversational-repair.test.ts`.

Commands: `node scripts/bench/repair-eval.cjs [out.json] [--set=dev|heldout|heldout2] [--show]`. Result files are in `benchmarks/repair/`.

## Not measured, and limits

- The AI editor path with the real provider was not rerun: the daily allowance was exhausted and rerunning would spend the user's next allowance. The limit handling is covered by tests with simulated provider answers only.
- Held-out cases were written by the same author as the rules. They are unseen sentences, not independent data, and they are text, not speech.
- Word accuracy, human editing effort and meaning preservation on real speech are not measured. One real recording was replayed.
- Pinecone, Weaviate, Milvus, ChromaDB and Snowflake were added to the bundled term list by hand after the list was generated; Pinecone is one of the words from the reported dictation. A term that is not in the bundled list and not in the dictionary is still left as heard.
- A surname is corrected only after a first name from the bundled list, and only to a surname from that list that sounds the same and differs by one letter. Other names are left as heard.
- Lists need an announcement or spoken numbering. "We need milk, eggs and bread" stays a sentence by design.
- A corrected value in the middle of a long sentence without a cue word is not detected.

## Rollback from 0.5.0

Run `release/Harvionyx-Flow-0.4.0-x64-Setup.exe`. Settings before the upgrade are in `%APPDATA%/harvionyx-flow/settings.pre-0.5.0.json`. To keep 0.5.0 but switch parts off: Settings → Pauses and points → "Write spoken lists as lists"; Dictionary → "Use built-in names and technical terms"; Settings → "Backtrack corrections" for spoken corrections.

## Install status (0.5.0)

Installed over 0.4.0 on 2026-12-04 at `C:/Program Files/Harvionyx Flow` from `release/Harvionyx-Flow-0.5.0-x64-Setup.exe`. Verified: installed version 0.5.0, app and keyboard helper running, `speech-repair.cjs`, `list-format.cjs`, `known-terms.cjs` and `known-terms-data.cjs` are in the installed package, settings, provider and history files identical by hash before and after (so dictionary, replacements, snippets and learned words are unchanged), all 55 settings keys unchanged, 374 recordings still present. The three new controls were checked in a development copy with an empty profile. Not verified: a live spoken dictation in the installed app, and the AI editor with the real provider (daily allowance was used up; rate-limit handling was tested with simulated answers only).

Note: during verification the project's `package.json` was overwritten by mistake with the trimmed copy from the installed package. It was restored from the pre-0.3.0 backup with the version set to 0.5.0; scripts and dependencies match the lock file, and the type check and all 424 tests pass after the restore.

## 0.5.1 installed on 4 December 2026

Added context-limited n8n aliases, smart discussion topic placement, a check for clauses moved across paragraphs during Clean editing, and list recognition across a paused introduction. See release-notes/0.5.1.md and tests/point-fidelity.test.ts.

Verified 437 app tests, 21 Python tests, acceptance build, and the bundled Base worker on the 17-word fixture. The separate offline text benchmark passed 108/110, with two missed restarts. The supplied example was replayed as text. Live microphone and cloud behaviour on that example remain unverified.

Installed in Program Files. The app archive, keyboard helper and speech worker matched the package. Both app and keyboard helper responded. Settings matched their pre-install hash. The previous 0.5.0 installer remains in release for rollback.

## 0.5.2 installed on 4 December 2026

Verified the installed archive, local worker and keyboard helper against the build. App and helper responded. Settings hash unchanged. Previous installer retained.

Improved timing recovery, topic separation, spontaneous restarts, and enumeration across pauses. History now offers a local second reading of saved audio with selectable changes. Original history and dictionary are preserved. See release-notes/0.5.2.md.

448 app tests plus one additional review UI test and 21 Python tests passed. Existing text benchmark passed 110/110 after changes informed by its failures, so treat it as regression coverage. Real Medium replay against the saved ten-point transcript produced ten sections and four review suggestions. Three were supported by the alternate transcription and one surname was a spelling suggestion. No fresh live cloud dictation was tested. The review is optional and can take minutes on CPU.

## 0.5.3 installed on 4 December 2026

Fixes for the 15-point long dictation test of 0.5.2. Long cloud recordings are cut at pauses in the renderer (pieces of at most 28 s, 16 kHz WAV) and recognised in parallel, with fallback to the whole file. New offline rules: multi-part corrections, withdrawn instructions, restated thoughts, lists spread over paragraphs, spoken email addresses, question marks, stray capitals and a crore written apart from its lakhs. n8n is sent to the cloud recogniser as a known term. See release-notes/0.5.3.md and tests/long-dictation-repair.test.ts.

Verified 475 app tests, 21 Python tests, the acceptance build and the offline text benchmark at 110/110. The three saved recordings from the test were cut in real Chromium (scripts/bench/renderer-chunks.cjs), recognised by Groq turbo in pieces and replayed through the pipeline with the AI editor off (scripts/bench/replay.mjs). The 15-point recording came out as 15 sections with the list, steps, question, email and corrections right. Still misheard by turbo in that recording: "expansion boom" for plans, "surveys" for service, "process" for processes, and one surname. No fresh live microphone dictation was tested.

Installed in Program Files. The app archive, keyboard helper and speech worker matched the package. App and keyboard helper started. Settings hash unchanged. The 0.5.2 installer remains in release for rollback.

## 0.5.4 installed on 4 December 2026

Follow-up to the second 15-point test. All ten wrong words came from the cloud recogniser, not from the editor or offline rules, and repeat recognition of the same audio gave the same words, so they are left as heard. Fixed: invented endings and prompt leaks where a piece breaks mid-sentence (silent-tail drop and a second request with context), a full name split by a comma in a list of full names, "posted at" as support@ in an email sentence, email and website kept in one sentence, an unmarked crore amount beside a rupee amount, a name correction followed by "and actually let's make it…" without a comma, and recogniser-numbered steps laid out as a list. See release-notes/0.5.4.md and tests/long-dictation-repair.test.ts.

## 0.5.5 installed on 4 December 2026

Meeting detection and short messages are shown as a card on the floating bar (recording-indicator `showPrompt`), with the system notification as fallback. See release-notes/0.5.5.md and tests/indicator-prompt.test.ts.

## 0.5.6 — floating bar menu and Notetaker checks (2026-12-04)

- `electron/bar-menu.cjs` builds the bar's right-click menu (dictation, notes, microphone, language, hide for 1 hour). `recording-indicator.cjs` opens it from the page's `contextmenu` event and from Windows' `system-context-menu` event (the bar is a drag area), drops the duplicate request, and adds `hideAtRest` / `showAtRest`.
- New settings: `microphoneId` (saved microphone, applied when plugged in) and `meetingAutoStart` (off by default).
- `src/ui/meeting-watch.ts` reports a microphone that sends nothing, 5 minutes of silence, and the 4-hour limit; `main.cjs` shows these as bar cards (`meeting:notice`) and a "Stop and save" button sends `meeting:command`.
- Verified: 66 test files, 508 tests; `scripts/bench/bar-menu-check.cjs` right-clicked the real bar window and saw the menu open and close on an outside click. Not verified: a real meeting, a muted microphone, and the 4-hour limit in a live recording.
