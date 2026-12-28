# How approval and the handoffs work

For people who change the code. The [user guide](USER-GUIDE.md) says the same in plain words.

## Why work used to stall

| Version | What the code did | Effect |
| --- | --- | --- |
| 1.0 to 1.2 | `planBlockers()` returned "N major changes need your decision" for each larger pending change. The planning prompt promised that the user would decide every one of them. No agent reviewed the plan | Ordinary creative trade-offs became questions, and nothing was written until each was clicked |
| 1.3, 1.4 | The council approved by itself, but only when all six said yes. Two separate functions decided that, one for the documents and one for the screenplay, and the prompts said "there is no vote" | One objection, even of taste, ended in a limit or in a question |
| 1.3, 1.4 | An acceptance by the user counted as settled, so `runCouncil` returned at once. Accepting the plan also marked every pending item as decided by the user | After clicking through to see later pages, the reviews never took place and the agents could not correct anything |

## The one rule

`src/shared/approval.ts` holds the rule. The engine, the window, a retry, a resumed run, exports and shared methods all ask it.

A revision is approved when

1. all six outcomes for exactly this revision are on record,
2. at least four are affirmative: `approved`, `acceptable` (sound within my expertise) or `supports` (no conflict found, I support the specialist), and
3. no blocking issue is open, and the app's own checks of coverage, quotations and locks find nothing.

### Deference

`RESPONSIBLE` names the specialist who leads each piece of work, and every agent is told who that is. `deference()` holds each answer against one rule: **an agent supports the responsible specialist unless its own review finds a specific problem, with evidence, in its own field.** `AREAS` says which field belongs to whom.

- `supports` is recorded as "Approve — supporting the responsible specialist; no conflict found within my expertise.", with the specialist's name and what the agent checked. An answer without that check is sent back.
- A no that rests on a preference, on something the agent cannot show, or on another field is sent back with the reason. If the agent insists, the no stays on record as dissent. The app never turns a no into a yes.
- A defect that an agent proves in another field is raised as an issue beside its support. It goes to the specialist for that field and blocks until it is settled.

### What blocks

An issue blocks when it is critical or major, names a requirement other than `preference`, and rests on at least one quotation that the app found. An objection without evidence is sent back once with a request for it, and then kept as a reservation. A missing, failed or late answer is not a yes, and the threshold never goes down. An answer counts only for the revision and policy version it was given for.

These four things are stored apart: whether something is made, how its review stands, whether it is approved, and whether a job is running. "Generated, review pending" is a normal state.

## The order

| Position | Agent id | Document | Record |
| --- | --- | --- | --- |
| 1 | `tone` | Creative Mandate and Lens Brief | `handoffs.mandate`, MR |
| 2 | `story` | Stripped Story Outline and Adaptation Decision Register | `handoffs.outline`, OR |
| 3 | `structure` | Scene-by-Scene Beat Sheet and Timeline | `plan.scenes[].beat`, SB |
| 4 | `cinema` | Visual Scene Treatment, then the whole plan | `plan.scenes[].visual`, TR, PR |
| 5 | `dialogue` | The screenplay | `drafts`, V |
| 6 | `design` | Lookbook, Character and Wardrobe Bible, Movement Notes, Scene Continuity Sheets | `design`, DR |

Interpretation and story bible come first. Designs of the people made before the plan are provisional and block nothing. After position 6 the app compares the documents with each other, then the Editor Guide is made. The agent ids are the ones earlier versions stored. Only the order is new.

`src/engine/pipeline/workflow.ts` is the only place that moves the work on. Each review that ends writes a handoff record (HO) with scope, sources, revision, expert, the approved versions it was made from, findings, decisions, votes, reservations, blockers, what it covers, and what comes next.

If movement notes show that a scene cannot be staged, that becomes an issue of the scene. The scene is corrected and reviewed, and the designs follow. The notes never change the script.

A change ends the approval of what it touches and of what was made from it. Items that did not change keep their judgments.

## Overrides

**Only to look at later stages** (`inspect`) opens the later steps, settles no objection, and is replaced by the review when the work goes on. **It is my final decision** (`final`) lets the work build on the item, and is shown as "Manual override: council review incomplete or overridden". Neither is ever counted or shown as a vote.

## Projects from earlier versions

`bringUp()` in `src/engine/project.ts` runs when a project is opened. It only adds.

- `story/handoffs.json` is new. `beat`, `visual`, `purpose`, `votes` and `policy` are new optional fields. No id, folder or file is renamed.
- Approvals by five, by all six, or by the user keep their record, date and name.
- An acceptance by the user from before 1.5 has no stated purpose. It stays on record and no longer stands in for a review. Items it swept along are open for the agents again. Items the user edited, locked or commented on stay settled.
- Votes from before 1.5 were given under unanimity. An old "yes" still counts for its revision. An old "no" is asked again before a majority can pass.
- A plan the council had approved is not sent through positions 1 to 4. The documents can be asked for.
- A written scene keeps the wording it was written from when a treatment is added, so that adding one does not call for a new draft. Earlier drafts stay in the history.

### Going back

There is no tested way back to an older program with the same project files. An older version does not know the new fields and may take scenes for changed. Before updating, copy `Documents\VistaFlix Screenwriter`. To go back, uninstall, install the older version, and put that copy in place. Settings and the saved key are not changed by the update.
