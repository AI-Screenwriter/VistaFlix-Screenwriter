# VistaFlix Studio Screenwriter: user guide

The app takes a book to a finished screenplay and a plain-English Editor Guide. Six experts work one after the other. Each hands on finished work, and the council of all six reviews it before the next one begins. You do not have to approve anything along the way. You can stop, look, change, lock or overrule anything at any time.

## Before you start

1. Open **Settings**.
2. Choose the AI service. Anthropic (Claude) is the default. You can also use any service that accepts the chat completions format, including a model on your own computer with Ollama or LM Studio. Only Anthropic can also search the web for the agents.
3. Paste your API key and select **Save key**. Windows encrypts it for your account.
4. Select **Test the connection**.

You pay the AI service for what you use. The app shows a likely size and cost before each job, and stops at the project's spending limit, which is $40 unless you change it.

To look around first, select **Open the example** in the project library. It needs no key.

## 1. Import the book

Create a project, then drop in an EPUB, Word (.docx), text or PDF file.

The import page lists every section and anything that looks wrong: gaps in chapter or page numbers, unreadable characters, repeated passages, text that stops suddenly, scanned pages. Problems marked **Must be settled** hold up the reading. Correct them in the source reader, import a better file, or accept them with a reason.

- **Scanned pages:** select **Recognize scanned pages**. It runs on your computer, reads English, and marks words it is unsure of.
- **Leaving parts out:** select **Leave out** beside a section, such as a preface. If you leave out story chapters, the project says everywhere that it covers only part of the book.

## 2. Start

Select **Start the adaptation**, or **Start** on the overview. The window that opens shows what is sent, to whom, and the likely cost. It asks for your agreement once per project.

The app then works through this order by itself:

First the book is read, its meaning is settled, and the story bible is built. Then the six experts take their turns:

| Turn | Expert | Makes |
| --- | --- | --- |
| 1 | Point of view and tone | The creative mandate: whose film it is, and the rules the others follow |
| 2 | Core story | The story outline, and a decision for every part of the book: keep, combine, cut or invent |
| 3 | Structure and continuity | The beat sheet and the timeline |
| 4 | Internal to external | The visual treatment: what is seen and heard in place of what is thought |
| 5 | Dialogue and subtext | The complete screenplay |
| 6 | Visuals, wardrobe and choreography | The lookbook, wardrobe, movement notes and continuity sheets |

The outline, beat sheet and treatment are also reviewed together as one adaptation plan before a scene is written. The sixth expert starts after the screenplay is approved. At the end the app checks the documents against each other and writes the Editor Guide.

### How something is approved

All six agents review the same revision. It is approved when at least **four** of them say yes and no proven serious defect is open. Three against three is not enough. An agent that has not answered counts as neither yes nor no, and the work waits for it.

A yes can be "I approve", "acceptable within my expertise", or "I support the specialist". The page shows the count, such as "Approved by majority — 4/6", and what the others objected to.

An objection can hold up a majority only if it quotes the book or the work, names the requirement that is broken, and says what would settle it. A matter of taste is written down and does not hold up the work.

To look before it goes on, choose a stopping place beside the button: once the story bible, the plan or the screenplay is approved. **Continue** carries on from there.

The work also stops when a limit is reached, or when a choice is really yours. It says so and names what to do next. Reaching a limit never counts as approval.

## 3. Look and change

Each page of the preparation shows where the six agents stand on it, by revision, such as "Approved by majority — 5/6, Revision BR002".

| Page | What you can do there |
| --- | --- |
| Interpretation | See what each reading rests on and how firm it is. Use a different reading |
| Story bible | Edit, add, lock or delete entries. Tick **I want this preserved** on what the film must keep |
| Adaptation plan | Read the mandate, outline, beat sheet and treatment, each on its own tab. Edit or lock a point or a decision. Change the brief. Approve, turn down, edit, move or lock a scene. See what was left out and why, which craft techniques are used, and the record of every handoff |
| Characters, wardrobe | See what the book says about how someone looks, apart from what the film chooses. Change, lock or turn down a feature, edit outfits, and see who wears what by scene and by story day. After the screenplay: the lookbook, movement notes and continuity sheets |

- **Lock** keeps something exactly as it is. The agents may comment on it but never change it. What you edit yourself is locked for you where the page says so.
- **Ask to reconsider** gives the agents your question. They take it up when the work continues.
- **Have the six review it** asks for a review now.
- **Accept as it stands** asks what you mean by it. **Only to look at later stages** opens the later pages, and the agents still do their review. **It is my final decision** lets the work go on without it. Neither is ever recorded as an approval by the agents.
- **Build again** says what each choice makes again and what it keeps. Redoing everything is a separate choice marked **Full rebuild**, and is never the one chosen for you.

A change ends the approval of what it touches. The next time the work continues, only that part and what depends on it is done again.

## 4. Read the screenplay and the Editor Guide

They are two views of the same film. The switch at the top of the page goes between them and keeps the same scene open. Show one scene or the whole film.

**The screenplay** shows each scene beside its passages in the book, the plan, the wardrobe, the continuity record, shot notes and older versions. Edit by hand or ask for a revision. Every save is a new version, and you can go back.

**The Editor Guide** is for the people who cut the film. It uses short sentences and everyday words. Each scene has the same parts in the same order: details, goal, what to show, actions, dialogue, delivery, sound, editing notes and continuity. A part with nothing in it says "None required". Dialogue is copied word for word from the screenplay. How to say a line is always marked **Delivery**, apart from the words.

The guide names the screenplay revision it explains. If a scene changes later, its part of the guide is marked **OUT OF DATE** until it is brought up to date.

## 5. The editorial council

| Tab | What it is for |
| --- | --- |
| Agreement | Who approves which part, and with how many votes. Choose an agent to read its latest review |
| Meetings | Every recorded review of every revision |
| Review ledger | Every issue once: who raised it, what was tried, how it was settled and why. Ask for a revision, correct it by hand, or leave it as it is and say why |
| Decisions | Questions for you, and what you decided |
| Scene changes | The original and the revised scene side by side |
| First findings | What each agent saw in the book on its own, and what it proposed |
| Limits and cost | Rounds, spending, requests, minutes and web questions for one run, and what each agent has used |

An approval means that at least four of six said yes and nobody could prove a serious defect. They share one model, so they can miss the same thing. Read the script yourself.

If you supplied only part of the book, questions about the rest are marked **Needs later source material**. They do not hold up approval.

**Continuity and review** has eleven further reviews, each looking for one kind of fault. They run as part of the work, and you can run any of them again.

## 6. Research and skills

With Anthropic, the agents may look up facts on the public web, such as what a word meant in 1862. You allow it for each project, and can switch it off under **Research and skills**. A question that names the book or quotes it is not sent. Each result shows its sources, and is never treated as a fact of the story.

When research shows a useful way of working, the app may write it down as a skill. A skill is used only after it passes checks of its evidence and examples and a review by the agents. You can retire any skill.

## 7. Export

Choose any of these:

- **Screenplay:** PDF, Word, Fountain or Final Draft (.fdx).
- **Editor Guide:** PDF or Word, for the whole film or for one scene.
- **The experts' documents:** creative mandate, story outline and decisions, beat sheet and timeline, visual treatment, lookbook, movement notes, continuity sheets, handoff records.
- **Supporting documents:** story bible, plan and source map, decisions, character designs, outfit catalog, costume sheet (also as a spreadsheet file), continuity, open issues, council report, production breakdown and shot notes.

Each file names the revision and says how it was approved, with the number of votes. Each is read back and compared before it is kept. The .fdx file has been checked by this app but not opened in Final Draft itself, so try it there before you rely on it.

### The VistaFlix logo in exported files

| Format | Logo and label | Watermark |
| --- | --- | --- |
| PDF | On every page, larger on the screenplay's title page | "VistaFlix Property" behind the text of every page |
| Word | On every page, larger on the screenplay's title page | "VistaFlix Property" behind the text of every page |
| Markdown | The label and a link to the logo picture, at the end | None: the format has no pages |
| Fountain | The label in a note at the end that screenwriting programs leave out. No logo | None: plain text |
| Final Draft (.fdx) | None, so that the file stays exactly what Final Draft expects | None |
| CSV | None: an added line would become a row of data | None |
| Project backup (.zip) | The logo and a short manifest in a `VistaFlix` folder, which is left out when the backup is opened | None: it holds the project's own files |

If an export has formats that cannot carry all of this, the logo picture and a page called **About These Files** are put beside them. The watermark says where a file came from. It is not a lock and does not stop copying.

## Progress and recovery

This page lists every step with where it stands, and has the button for what comes next.

| State | What it means |
| --- | --- |
| Done | Saved and used. It is not asked or paid for again |
| Interrupted | It was cut off after it had been sent. See below |
| Failed | It ended with a problem. **Resume** starts there |
| Outdated | Something it was made from has changed. The line says what. Select **Do again**, or **Keep it** if the change makes no difference |
| Next | What the app does next |

**A request that was cut off.** The service may already have charged for it, and the app cannot look that up. It tells you what it knows and what it has counted as an estimate. Check your account page with the service if you want to be sure, then select **Ask again**. Nothing is sent a second time before you do. You can read the part of the answer that had arrived, but the app does not use it.

## Pausing, stopping and closing

- **Pause** finishes the request in progress, saves it, and waits.
- **Stop now** drops the request in progress. The service may still charge for it. Finished steps are kept.
- After a crash, a power cut or closing the app, open the project and select **Resume**.

## Where your work is kept

Projects are ordinary folders in `Documents\VistaFlix Screenwriter`. **Back up now** on the overview saves the project as one zip file in its `backups` folder. **Open a project file** in the library opens such a file on this or another computer, always as a separate project.

Projects from earlier versions open as they are. Approvals by five agents, or by all six under the older rule, stay on record as what they were.

Uninstalling the app leaves your projects and settings in place.

### Update the app

1. Close the app. If a job is running, let it stop first. It can be resumed after the update.
2. Copy the folder `Documents\VistaFlix Screenwriter` somewhere safe.
3. Run the new installer and keep the same folder. Do not uninstall the old version first.
4. Open the app. Your projects, settings and saved key are still there.

A project from before version 1.3.0 keeps its five approvals as five. **Continue** on the overview has the agents finish the work.

If you accepted a story bible or a plan yourself in an earlier version, that stays on record as yours, and the agents now do the review that did not take place. Your scenes, edits and locks are kept. A scene is written again only if its plan has to change, and the earlier version stays in its history. A plan that the agents had approved is not sent through the new steps. You can ask for them under **Build again**.

There is no tested way back: an older version may not read a project correctly once version 1.5.0 has saved it. The copy from step 2 is the way to return.

## What leaves your computer

When you start AI work, text from the book and the notes and scenes made from it go to the service named in Settings, and nowhere else. If you allow web research, the agents' questions go through that same service. Importing, text recognition, editing and exporting happen on your computer. The app collects no usage data.

Use only books you have the right to adapt.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The service refused the key | Check the key in Settings, then **Test the connection** |
| The service is busy or the connection dropped | If the service turned the request away, the app retries a few times, then stops. If the line broke partway, it stops at once. Select **Resume** |
| The project reached its spending limit | Change the limit on the overview page, then **Resume** |
| A review reached its limit | Read what is open under **Editorial council**. Raise the limit, or decide the open point yourself |
| The book does not fit the model | Choose a model with a larger context size in Settings. Nothing is cut to make it fit |
| A button has a dashed border | Select it, or hold the pointer over it, to see why |
