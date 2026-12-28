# VistaFlix Screenwriter: user guide

The app takes a book through six stages. You decide at each one, and nothing is skipped quietly.

## Before you start

1. Open **Settings**.
2. Choose the AI service. Anthropic (Claude) is the default. You can also use any service that accepts the chat completions format, including a model running on your own computer with Ollama or LM Studio.
3. Paste your API key and select **Save key**. Windows encrypts it for your account.
4. Select **Test the connection**.

You pay the AI service for what you use. The app shows a likely size and cost before each job and stops at the project's spending limit, which is $40 unless you change it.

To look around first, select **Open the example** in the project library. It needs no key.

## 1. Import the book

Create a project, then drop in an EPUB, Word (.docx), text or PDF file.

The import page lists every section it found and anything that looks wrong: gaps in chapter or page numbers, unreadable characters, repeated passages, text that stops suddenly, scanned pages. Problems marked **Must be settled** block the next stage. Correct them in the source reader, import a better file, or accept them with a reason.

- **Scanned pages:** select **Recognize scanned pages**. It runs on your computer, reads English, and marks words it is unsure of.
- **Leaving parts out:** select **Leave out** beside a section, such as a preface or a sample of another book. If you leave out story chapters, the project says everywhere that it covers only part of the book.

## 2. Have it read

Select **Read the book**. The whole text is read in order, then every interpretation is tested against the complete book.

Under **Interpretation** each reading shows the passage it rests on and how firm it is: stated in the book, interpretation, uncertain, or conflicting. Answer the questions the app could not settle. You can overrule any reading.

## 3. Correct the story bible

The story bible holds characters, chronology, themes, setups and payoffs, who knows what, and more. Each entry links to its passages.

- Tick **Must preserve** on anything the film has to keep. The plan cannot be approved until a scene carries it, or you say in writing that the film can do without it.
- Use **Record a change** for things that differ in the film. The book's own facts stay as they are.

Select **Confirm the bible** when it is right.

## 4. Approve the plan

Set the brief: runtime, audience, tone, limits. **Recommend a brief** suggests a length from the material.

**Make the plan** proposes each film scene, says whether it was kept, condensed, combined, moved, added or left out, and what that costs. Major changes come with alternatives and need your own decision. Agree, turn down, edit, reorder, or ask for a change.

No scene is written until you select **Approve the plan**.

## 5. Write

**Write the screenplay** drafts every scene in order. The editor shows the scene beside its passages in the book, the plan, the continuity record, shot notes and older versions. Edit by hand or ask for a revision. Every save is a new version, and you can go back.

Shot ideas, video prompts and production notes are kept out of the screenplay.

## 6. Review

**Run all ten reviews** checks fidelity, character, logic, continuity, setups, emotion, pacing, filmability, dialogue and format. A proposed correction is shown beside the present text, and you accept or refuse it. Scenes that may be affected by a change are listed under **Scenes to check**.

The app says **Complete** only when the chosen text was read, you approved the plan, every scene is written, and all ten reviews of the present version leave no serious finding open. That is a check of the work, not a verdict on its quality.

## Export

Choose PDF, Word, Fountain or Final Draft (.fdx), and any of the reports. Each file is read back and compared before it is kept. The .fdx file has been checked by this app but not opened in Final Draft itself, so try it there before you rely on it.

## Pausing, stopping and closing

- **Pause** finishes the request in progress, saves it, and waits. An AI answer cannot be held halfway.
- **Stop now** drops the request in progress. The service may still charge for it. Finished steps are kept.
- After a crash, a power cut or closing the app, open the project and select **Resume**. Finished steps are not paid for twice.

## Where your work is kept

Projects are ordinary folders in `Documents\VistaFlix Screenwriter`. **Back up now** on the overview page saves the project as one zip file in its `backups` folder. **Open a project file** in the library opens such a file on this or another computer, always as a separate project.

Uninstalling the app leaves your projects and settings in place.

## What leaves your computer

When you start AI work, text from the book and the notes and scenes made from it go to the service named in Settings, and nowhere else. The app asks once per project before the first request. Importing, text recognition, editing and exporting happen on your computer. The app collects no usage data.

Use only books you have the right to adapt.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The service refused the key | Check the key in Settings, then **Test the connection** |
| The service is busy or the connection dropped | The app retries a few times, then stops. Select **Resume** later |
| The project reached its spending limit | Change the limit on the overview page, then **Resume** |
| The book does not fit the model | Choose a model with a larger context size in Settings. Nothing is cut to make it fit |
| A button is grey with a dashed border | Select it, or hold the pointer over it, to see why |
