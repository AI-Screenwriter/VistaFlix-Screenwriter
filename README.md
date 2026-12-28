# VistaFlix Studio Screenwriter

A Windows desktop app that turns a whole book into a feature screenplay, and that screenplay into a plain-English Editor Guide for the people who cut the film. Six editorial agents read the book, settle what it means and build a story bible. Then they work one after the other, from the creative mandate to the finished screenplay and its designs. The council of all six reviews each handoff before the next expert starts.

The work runs by itself from import to export. It stops at the place you choose, at a limit, or when a choice is really yours. You can inspect, edit, reject or lock anything, and overrule the agents.

The app never calls a draft complete because it is long or well formatted. "Complete" means the chosen text was read, the interpretation, story bible, designs and plan are approved in their present form, every scene is written, all six agents have reviewed this exact revision and at least four approve it with no proven serious defect open, the eleven further reviews leave no serious finding open, and the Editor Guide explains that same revision.

## Install

1. Get `VistaFlix-Studio-Screenwriter-Setup-1.5.0.exe` from the [latest release](https://github.com/AI-Screenwriter/VistaFlix-Screenwriter/releases/latest). `SHA256SUMS.txt` beside it holds its checksum.
2. Run it and choose a folder. It installs for your Windows account and needs no administrator rights.
3. The installer is not signed with a publisher certificate, so Windows SmartScreen may say it protected your PC. Select **More info**, then **Run anyway**, if you got the file from this repository.
4. Open the app, go to **Settings**, choose the AI service and save your key.

To update, close the app and run the new installer over the old one, in the same folder. Projects, settings and the saved key stay. The app does not update itself. An older version is not tested with projects that a newer one has saved, so keep a copy of `Documents\VistaFlix Screenwriter` if you may want to go back.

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

## The six editorial agents

| Agent | Looks after |
| --- | --- |
| Core Story and Adaptation Strategist | The dramatic spine, what to keep, cut, combine or reorder, and what each choice costs |
| Cinematic Storytelling and Externalization Specialist | Turning thought and narration into behavior, choice, image, sound and silence |
| Structure, Pacing and Continuity Architect | Turning points, escalation, chronology, setups and payoffs |
| Dialogue, Character Voice and Subtext Editor | Distinct voices, subtext, and lines an actor can speak |
| Point of View, Tone and Emotional Fidelity Director | Whose experience the audience shares, what they know, and what they feel |
| Character Design, Costume and Visual Continuity Director | How people look, what they wear and why, and that marks, injuries and clothes carry from scene to scene |

They work in this order. Each starts from the approved work of the one before:

| Position | Expert | Hands on |
| --- | --- | --- |
| 1 | Point of View, Tone | Creative Mandate and Lens Brief |
| 2 | Core Story | Stripped Story Outline and Adaptation Decision Register |
| 3 | Structure, Pacing and Continuity | Scene-by-Scene Beat Sheet and Timeline |
| 4 | Cinematic Storytelling and Externalization | Visual Scene Treatment. The assembled plan is then reviewed as a whole |
| 5 | Dialogue, Character Voice and Subtext | The complete playable screenplay |
| 6 | Character Design, Costume and Visual Continuity | Lookbook, wardrobe bible, movement notes and continuity sheets, after the screenplay is approved |

They are six roles, not six subscriptions. One service and one model answer for all of them, each in its own request, with its own duties. Ordinary code in `src/engine` runs the work. No seventh agent manages it.

1. Each agent studies the book alone. Only when all six are in does each see what the others propose, and reply.
2. Every part of the work has numbered revisions: interpretation (IR), story bible (BR), mandate (MR), outline (OR), beat sheet (SB), treatment (TR), plan (PR), designs (DR), screenplay (V) and Editor Guide (GR). All six review one revision separately, item by item.
3. A revision is approved when all six outcomes are on record, at least four are a yes, and no proven critical or major defect is open. The threshold never goes down, and a missing or failed answer is not a yes. Three to three is not an approval.
4. An objection can hold up a majority only if it names the broken requirement, quotes the text or the book, and says what would settle it. The app looks the quotation up. A preference stays on record as a reservation. A dispute about a fact goes back to the passages, however many voted for it.
5. Corrections are kept small. A change ends the approval of the revision it touches. All six then judge what changed, and their judgment of the rest is kept.
6. The next part begins only when the present one is approved, or when you take it as your final decision. That is recorded as a manual override, never as an approval. Neither is reaching a limit. Opening the later pages only to look at them approves nothing.

One function in `src/shared/approval.ts` counts the votes for the engine, the window, retries and exports. [How approval and the handoffs work](docs/ORDERED-AUTHORSHIP.md) has the details, and what happens to projects from earlier versions.

An agent cannot approve while its own serious issue is open. Agreement is an editorial check, not proof that a script is perfect: the six share a model, so they can share a blind spot.

What you lock or write yourself is never changed by the agents. Projects made with five agents keep those approvals as five-agent approvals, and the app asks for what the sixth still has to review.

If you supply only part of a book, the agents judge that part. Anything that depends on the rest is marked "Needs later source material".

## The Editor Guide

The guide is made from the approved screenplay and tied to its revision. Each scene has the same parts: details, goal, what to show, actions, dialogue, delivery, sound, editing notes and continuity. The app copies the spoken lines from the screenplay itself, and the outfit ids from the wardrobe records, so neither can drift. It measures reading level, with a target near fifth grade, and lists long sentences. When a scene changes, its part of the guide is marked out of date.

## Research and skills

With Anthropic, the agents may look up public facts on the web, if you allow it for the project. The app does not send a question that names the book or quotes it. Results keep their sources and are never treated as facts of the story. A way of working learned from research can become a skill. It moves from candidate to validated to active only after checks of its evidence, examples and conflicts, and a review by the agents. You can retire it.

## Checkpoints and the shared review ledger

Every finished step is saved when it finishes: each passage read, each agent's study, replies and reviews, each scene, correction and decision. Files that belong together are written through a journal, so a crash leaves all of a save or none of it. **Progress and recovery** lists the steps as done, interrupted, failed, outdated or next, with the reason.

- **Nothing is asked twice by accident.** An answer is saved under the exact question it answers. Resuming uses saved answers and sends only what is missing.
- **A change marks what depends on it.** Editing a passage has that passage read again, and only the readings that rest on it tested again. Later steps are marked outdated, and you choose to do them again or keep them. A new model or effort level is noted but does not discard finished work.
- **A request that was cut off is not repeated silently.** Each request is recorded before it leaves. If the line drops or the app dies, the service may already have charged for it, and requests of this kind cannot be looked up afterwards. The app says what it knows, counts an estimate against your limit, and waits for your agreement. It retries by itself only after a clear refusal.
- **Unfinished text is kept apart.** You can read what had arrived. The app never uses it as an answer.

The agents share one ledger. Each issue has an id, the passages and scenes it concerns, who raised it, what was proposed and answered, how it was settled and why, and the revisions involved. Every agent is given it before objecting or revising, except for what the others have just said about the revision it is reading, so that six reviews stay six opinions.

- Two agents with the same concern share one issue, and each has to confirm that it is solved.
- A settled issue is reopened only for a passage not considered before, a change to the scenes, a contradiction or a new decision by you. The app checks that the ground is real. Earlier agreement never outranks the book.
- A correction that would bring back an earlier version or undo a settled issue goes to you. So does an issue after two failed corrections, a third reopening or the last round.

## Build it yourself

Needs [Node.js](https://nodejs.org) 24 and, for the installer, Windows.

```
npm ci
npm run dev         # run from source
npm test            # engine tests
npm run build       # build the app
npm run test:app    # drive the real window from import to export
npm run dist        # write dist\VistaFlix-Studio-Screenwriter-Setup-1.5.0.exe
```

`npm run example` rebuilds the bundled example by running the real engine over prepared answers. `npm run licenses` refreshes [THIRD-PARTY.md](THIRD-PARTY.md). Exact versions of every dependency are in `package-lock.json`.

### Release a version

Set the version in `package.json`, write `docs/releases/<version>.md`, and merge to `main`. The workflow builds the installer from the merged commit, runs every check on it, tags that commit `v<version>` and publishes that same file with its checksum. It then downloads the published file and installs it. A version that is already published is never replaced.

### Why this stack

Electron, TypeScript and React. The hard parts of this app are document formats and a long text-heavy interface, and that ecosystem has mature, permissively licensed libraries for EPUB, Word, PDF and OCR that work offline. One language covers the engine, window and tests, and the same tests that drive the source also drive the installed program. The price is size: the app carries its own browser engine.

### Layout

| Folder | What is there |
| --- | --- |
| `src/engine/ingest` | EPUB, DOCX, TXT and PDF readers, OCR, chapter detection, coverage checks |
| `src/engine/ai` | The service interface, prompts, answer checking, retries, saved answers |
| `src/engine/checkpoints.ts`, `requests.ts` | What is finished, outdated or next, and the record of every request |
| `src/engine/pipeline` | The automatic run, reading, interpretation, story bible, plan, craft techniques, designs and wardrobe, drafting, review and the Editor Guide |
| `src/engine/agents` | The six roles, their separate studies, disputes, reviews, corrections, the shared ledger and the agreement check |
| `src/engine/skills` | Web research and the skills library |
| `src/engine/screenplay`, `exports` | Page layout and the PDF, DOCX, Fountain, FDX, Editor Guide and report writers with their read-back checks |
| `src/engine/status.ts` | The single place that decides how finished a project is |
| `src/main`, `src/preload` | The window, Windows dialogs, key encryption, and the short list of calls the window may make |
| `src/renderer` | The interface |
| `test`, `example` | Tests with a local stand-in for the AI service, and the example's source and prepared answers |

A project is a folder of JSON files written atomically through a journal, plus the original book, versions, backups and exports. To support another AI service, add a class beside the two in `src/engine/ai/provider.ts`.

## The example

**Open the example** loads a short film adapted from Ambrose Bierce's "An Occurrence at Owl Creek Bridge" (1890, public domain), from source to a script, the experts' documents and an Editor Guide, all approved. On the way one objection of taste is outvoted and kept on record, and a proven defect is corrected before the work goes on. Its answers were written by Claude during development, not by a live run of the app, and the app says so. The exported files are in [example/output](example/output).

## Test results

Version 1.5.0, on GitHub's Windows Server machines, for every push:

| Checked | How |
| --- | --- |
| Engine | 146 tests. They cover import, the automatic run and its stopping places, the order of the six experts, four-of-six approval with proven blockers, three-to-three splits and missing answers, overrides, quotations looked up, disputes, no approval over an open serious issue, limits, locks, outfits and marks followed from scene to scene, exact dialogue in the Editor Guide, outdated guide parts, research that never sends book text, the life of a skill, and exports that match the approved revision. 19 cover recovery: a crash in the middle of an answer or a save, reuse, selective reruns, billing warnings, reopened issues, and approvals after a change and after its undoing |
| Installer | The real `.exe` installs, starts from its Start menu shortcut in its own window without a terminal, and uninstalls without touching projects |
| Every control | In the installed program, a script opens every page and tab of the example and presses the buttons there, more than 500 of them, and the first two of each kind in long lists. Each has to do something or say why it cannot |
| Installed program | 25 steps in the real window, from import to export: key encryption, text recognition on a scanned page, the review of each handoff, edits and locks, a forced shutdown, the warning before a second charge, looking ahead without approving, a decision, a correction, the Editor Guide, an edit that withdraws approvals, one chosen step done again, dark mode and a small window |
| Update | Versions 1.1.0, 1.2.0, 1.3.0 and 1.4.0 are installed with projects, a saved key and an unfinished review, then this installer runs over them. Books, scene versions, reviews, answers, exports, backups, settings and the key have to be as they were. Windows has to list one app, with one shortcut in each place. The review is resumed, and an old project goes on to approval by the council and an Editor Guide |
| Exports | Each screenplay and Editor Guide file is read back and compared with the script. The VistaFlix logo, label and watermark are looked for on every page of every PDF and Word file |

In all of these a local stand-in answers for the AI service. The **test-results** artifact of each run holds the screenshots.

## Known limitations

- **No live AI run yet.** The connection code has been tested against a local server that speaks the same protocol, not against a paid service. The quality of what a live model writes, real costs and real timing are unproven.
- **Web research has not been run against the live web**, for the same reason.
- **The Final Draft file has not been opened in Final Draft.** The app checks its structure and reads it back. Open one there before you rely on it.
- The app cannot ask the service whether an interrupted request was charged. It estimates, and says so.
- Whether two concerns are the same is judged by the agents and by matching words and quotations. Two wordings of one problem can still be listed twice.
- The six agents share one model. Separate roles and requests reduce shared mistakes and do not remove them.
- The installer is unsigned, so SmartScreen warns about it.
- Text recognition reads printed English. Handwriting and other languages are not supported.
- Reading level is a formula over words and syllables. It cannot prove that every sentence is clear to every reader.
- PDFs with several columns, footnotes or sidebars can come out in the wrong order. EPUB is the better source when you have a choice.
- Coverage checks find gaps in numbering, repeats and sudden endings. They cannot notice a passage that is missing without a trace.
- Books protected by DRM cannot be opened.
- Interpretation is a reading, not the truth. The app marks what it is unsure of and can still be wrong.
- Tests ran on GitHub's Windows Server machines, not on a home Windows 10 or 11 PC.

Adapt only books you have the right to use.
