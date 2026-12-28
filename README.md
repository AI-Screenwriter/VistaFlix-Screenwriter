# VistaFlix-Screenwriter

A Windows desktop app that takes a whole book and works with you to turn it into a feature screenplay. It reads the full text in order, builds a story bible linked to the passages it rests on, proposes a scene-by-scene plan with the cost of every cut, and writes the script only after you approve that plan. Five editorial agents study the book, challenge each other's ideas, and review the script until all five approve the same revision or something needs your decision. Ten further reviews look for what is still wrong with it.

The app never calls a draft complete because it is long or well formatted. "Complete" means the chosen text was read, you approved the plan, every scene is written, all five agents approve this exact revision, and the ten reviews have been run and leave no serious finding open.

## Install

1. Get `VistaFlix-Screenwriter-Setup-1.1.0.exe`. Each run of the **Windows installer** workflow, under Actions, keeps one as an artifact.
2. Run it and choose a folder. It installs for your Windows account and needs no administrator rights.
3. The installer is not signed with a publisher certificate, so Windows SmartScreen may say it protected your PC. Select **More info**, then **Run anyway**, if you got the file from this repository.
4. Open the app, go to **Settings**, choose the AI service and save your key.

Needs 64-bit Windows 10 or 11, about 700 MB of disk space, and an account with an AI service. The [user guide](docs/USER-GUIDE.md) walks through the rest.

## AI service, privacy and cost

| | |
| --- | --- |
| Default | Anthropic, model `claude-opus-5-6`. Claude Fable 5.2 and Sonnet 5.6 are in the list, and any other model name can be entered |
| Alternatives | Any service with the chat completions format, over https, or a model on your own computer (Ollama, LM Studio) |
| Key | Encrypted by Windows for your account (DPAPI). Never written to logs, exports or project folders |
| What is sent | Book text and the notes and scenes made from it, only to the service in Settings, only after you agree once per project |
| What stays local | Import, text recognition, editing, exports, projects, backups. The app collects no usage data |
| Cost | You pay the service. The app estimates each job before it starts, records what was used, and stops at a limit you set per project ($40 at first) |

A whole novel is read, then checked again against itself, planned, drafted and reviewed many times, so a full run on a long book can cost tens of dollars with the default model. The estimates are rough.

Text inside a book is always treated as source material. The prompts mark it as such, and nothing in it can operate the app.

## The five editorial agents

| Agent | Looks after |
| --- | --- |
| Core Story and Adaptation Strategist | The dramatic spine, what to keep, cut, combine or reorder, and what each choice costs |
| Cinematic Storytelling and Externalization Specialist | Turning thought and narration into behavior, choice, image, sound and silence |
| Structure, Pacing and Continuity Architect | Turning points, escalation, chronology, setups and payoffs |
| Dialogue, Character Voice and Subtext Editor | Distinct voices, subtext, and lines an actor can speak |
| Point of View, Tone and Emotional Fidelity Director | Whose experience the audience shares, what they know, and what they feel |

They are five roles, not five subscriptions. One service and one model answer for all of them, each in its own request, with its own duties. Ordinary code in `src/engine/agents` runs the work. No sixth agent manages it.

1. Each agent studies the book alone. Only when all five are in does each see what the others propose, and reply.
2. A dispute about a fact goes back to the original passages. A dispute of taste goes to you. Nothing is settled by a vote.
3. Each scene is written by the agent it suits best, by a fixed rule.
4. All five review one numbered revision separately, through the same ten-area checklist. A serious objection has to quote the script or the book, and the app looks the quotation up.
5. Corrections are kept small. Any change to the script, plan, brief, bible or a decision ends every earlier approval, and all five read again.
6. The run ends when all five approve the same revision, when something needs you, or at your limit on rounds, spending or requests. Then the app names the open issues and the decision to take first.

An agent cannot approve while its own serious issue is open. Agreement is an editorial check, not proof that a script is perfect: the five share a model, so they can share a blind spot.

Each round is at least five requests that carry the whole script and, where it fits, the book. The limits at first are 3 rounds, $15 and 60 requests for each run, and you can change them.

If you supply only part of a book, the agents judge that part. Anything that depends on the rest is marked "Needs later source material".

## Build it yourself

Needs [Node.js](https://nodejs.org) 24 and, for the installer, Windows.

```
npm ci
npm run dev         # run from source
npm test            # engine tests
npm run build       # build the app
npm run test:app    # drive the real window from import to export
npm run dist        # write dist\VistaFlix-Screenwriter-Setup-1.1.0.exe
```

`npm run example` rebuilds the bundled example by running the real engine over prepared answers. `npm run licenses` refreshes [THIRD-PARTY.md](THIRD-PARTY.md). Exact versions of every dependency are in `package-lock.json`.

### Why this stack

Electron, TypeScript and React. The hard parts of this app are document formats and a long text-heavy interface, and that ecosystem has mature, permissively licensed libraries for EPUB, Word, PDF and OCR that work offline. One language covers the engine, window and tests, and the same tests that drive the source also drive the installed program. The price is size: the app carries its own browser engine.

### Layout

| Folder | What is there |
| --- | --- |
| `src/engine/ingest` | EPUB, DOCX, TXT and PDF readers, OCR, chapter detection, coverage checks |
| `src/engine/ai` | The service interface, prompts, answer checking, retries, saved answers |
| `src/engine/pipeline` | Reading, cross-check, story bible, plan, drafting, continuity, review and revision |
| `src/engine/agents` | The five roles, their separate studies, disputes, reviews, corrections and the agreement check |
| `src/engine/screenplay`, `exports` | Page layout and the PDF, DOCX, Fountain and FDX writers with their read-back checks |
| `src/engine/status.ts` | The single place that decides how finished a project is |
| `src/main`, `src/preload` | The window, Windows dialogs, key encryption, and the short list of calls the window may make |
| `src/renderer` | The interface |
| `test`, `example` | Tests with a local stand-in for the AI service, and the example's source and prepared answers |

A project is a folder of JSON files written atomically, plus the original book, versions, backups and exports. To support another AI service, add a class beside the two in `src/engine/ai/provider.ts`.

## The example

**Open the example** loads a short film adapted from Ambrose Bierce's "An Occurrence at Owl Creek Bridge" (1890, public domain), from source to a script that all five agents approve, with one dispute settled by the book and one by a decision. Its answers were written by Claude during development, not by a live run of the app, and the app says so. The exported files are in [example/output](example/output).

## Test results

Version 1.1.0, on GitHub's Windows Server machines, for every push:

| Checked | How |
| --- | --- |
| Engine | 58 tests, 17 of them for the agents: separate requests, quotations looked up, disputes, renewed review after any change, no approval over an open serious issue, limits, recovery after an interruption, and an export that matches the approved revision |
| Installer | The real `.exe` installs, starts from its Start menu shortcut in its own window without a terminal, and uninstalls without touching projects |
| Installed program | 19 steps in the real window, from import to export: key encryption, text recognition on a scanned page, the five agents, a decision, a correction, agreement, a forced shutdown and resume, dark mode and a small window |
| Exports | Each PDF, DOCX, Fountain and FDX file is read back and compared with the script |

In all of these a local stand-in answers for the AI service. The **test-results** artifact of each run holds the screenshots.

## Known limitations

- **No live AI run yet.** The connection code has been tested against a local server that speaks the same protocol, not against a paid service. The quality of what a live model writes, real costs and real timing are unproven.
- **The Final Draft file has not been opened in Final Draft.** The app checks its structure and reads it back. Open one there before you rely on it.
- The five agents share one model. Separate roles and requests reduce shared mistakes and do not remove them.
- The installer is unsigned, so SmartScreen warns about it.
- Text recognition reads printed English. Handwriting and other languages are not supported.
- PDFs with several columns, footnotes or sidebars can come out in the wrong order. EPUB is the better source when you have a choice.
- Coverage checks find gaps in numbering, repeats and sudden endings. They cannot notice a passage that is missing without a trace.
- Books protected by DRM cannot be opened.
- Interpretation is a reading, not the truth. The app marks what it is unsure of and can still be wrong.
- Tests ran on GitHub's Windows Server machines, not on a home Windows 10 or 11 PC.

Adapt only books you have the right to use.
