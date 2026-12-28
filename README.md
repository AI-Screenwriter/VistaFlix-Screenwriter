# VistaFlix-Screenwriter

A Windows desktop app that takes a whole book and works with you to turn it into a feature screenplay. It reads the full text in order, builds a story bible linked to the passages it rests on, proposes a scene-by-scene plan with the cost of every cut, and writes the script only after you approve that plan. Ten separate reviews then look for what is wrong with it.

The app never calls a draft complete because it is long or well formatted. "Complete" means the chosen text was read, you approved the plan, every scene is written, and all ten reviews of the present version leave no serious finding open.

## Install

1. Get `VistaFlix-Screenwriter-Setup-1.0.0.exe`. Each run of the **Windows installer** workflow, under Actions, keeps one as an artifact.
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

A whole novel is read, then checked again against itself, planned, drafted and reviewed ten times, so a full run on a long book can cost tens of dollars with the default model. The estimates are rough.

Text inside a book is always treated as source material. The prompts mark it as such, and nothing in it can operate the app.

## Build it yourself

Needs [Node.js](https://nodejs.org) 24 and, for the installer, Windows.

```
npm ci
npm run dev         # run from source
npm test            # engine tests
npm run build       # build the app
npm run test:app    # drive the real window from import to export
npm run dist        # write dist\VistaFlix-Screenwriter-Setup-1.0.0.exe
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
| `src/engine/screenplay`, `exports` | Page layout and the PDF, DOCX, Fountain and FDX writers with their read-back checks |
| `src/engine/status.ts` | The single place that decides how finished a project is |
| `src/main`, `src/preload` | The window, Windows dialogs, key encryption, and the short list of calls the window may make |
| `src/renderer` | The interface |
| `test`, `example` | Tests with a local stand-in for the AI service, and the example's source and prepared answers |

A project is a folder of JSON files written atomically, plus the original book, versions, backups and exports. To support another AI service, add a class beside the two in `src/engine/ai/provider.ts`.

## The example

**Open the example** loads a short film adapted from Ambrose Bierce's "An Occurrence at Owl Creek Bridge" (1890, public domain), from source to reviewed script. Its answers were written by Claude during development, not by a live run of the app, and the app says so. The exported files are in [example/output](example/output).

## Test results

Being filled in from the first Windows run.

## Known limitations

- **No live AI run yet.** The connection code has been tested against a local server that speaks the same protocol, not against a paid service. The quality of what a live model writes, real costs and real timing are unproven.
- **The Final Draft file has not been opened in Final Draft.** The app checks its structure and reads it back. Open one there before you rely on it.
- The installer is unsigned, so SmartScreen warns about it.
- Text recognition reads printed English. Handwriting and other languages are not supported.
- PDFs with several columns, footnotes or sidebars can come out in the wrong order. EPUB is the better source when you have a choice.
- Coverage checks find gaps in numbering, repeats and sudden endings. They cannot notice a passage that is missing without a trace.
- Books protected by DRM cannot be opened.
- Interpretation is a reading, not the truth. The app marks what it is unsure of and can still be wrong.
- Tests ran on GitHub's Windows Server machines, not on a home Windows 10 or 11 PC.

Adapt only books you have the right to use.
