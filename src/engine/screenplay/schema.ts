import type { ElementType } from '../../shared/types';
import { list, obj, oneOf, str } from '../ai/schema';

const ELEMENTS: ElementType[] = ['scene_heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition'];
export const elementSchema = obj({ type: oneOf(ELEMENTS), text: str() });
export const continuitySchema = obj({
  time_elapsed: str('Time passed since the previous scene'),
  changes: list(obj({ subject: str('A person, object or place'), change: str('Injury, costume, possession, position, condition') })),
  knowledge: list(obj({ who: str(), knows: str() })),
  planted: list(str()), paid_off: list(str()),
});

export const CRAFT = `Screenplay craft:
- Write only what an audience can see or hear, in the present tense. No camera directions, shot numbers or technical notes in the script; those go in the companion notes.
- Convey thought through behavior, choice, image, sound, silence and what a person avoids saying. Voice-over only where the approved plan calls for it.
- Each scene turns: something is different at the end. Enter late and leave early.
- Dialogue is speech between people who want things. It carries subtext, it interrupts and evades, and each voice is recognizable from the bible. Nobody explains what both speakers know. Where the book's own dialogue is strong, use it.
- Keep action paragraphs to four lines or fewer. Prefer exact nouns and verbs. Do not repeat a beat the audience already has.
- Introduce each character in capitals in an action line at first appearance, with an age and one telling, visible detail.
- Put a sound or a music cue in the action only when the story turns on it.
- Mark flashbacks, imagined events, montages and intercutting clearly in headings or action, unless the film is meant to mislead the audience. If it is, write what they are meant to believe and keep the clues fair.

Format:
- elements is an ordered list. The first is a scene_heading: INT. or EXT., then place, a dash, and time of day.
- A character element is only the name, with (V.O.), (O.S.) or (CONT'D) if needed. It is followed by a parenthetical or dialogue.
- parenthetical text has no brackets. Use parentheticals and transitions sparingly.
- A scene that moves through places may contain further scene_heading elements.`;
