import type { Basis, BibleSection, ElementType, ReviewKind, Treatment } from './types';

export const BIBLE_SECTIONS: { key: BibleSection; label: string; about: string; details: string[] }[] = [
  { key: 'engine', label: 'What makes it work', about: 'The voice, techniques and pleasures that make the book itself', details: ['Technique', 'Effect on the reader', 'Risk on screen'] },
  { key: 'premise', label: 'Premise', about: 'The central situation and dramatic question', details: ['Dramatic question', 'Stakes'] },
  { key: 'themes', label: 'Themes and emotional promise', about: 'What the book is about underneath, and what it promises the reader will feel', details: ['How it is dramatized', 'Emotional promise'] },
  { key: 'characters', label: 'Characters', about: 'Who they are, what drives them and how they change', details: ['Role', 'Goal', 'Motivation', 'Flaw', 'Relationships', 'Arc', 'Voice'] },
  { key: 'chronology', label: 'Chronology', about: 'Events in story order, with where the book tells them', details: ['When', 'Told in the book at', 'Causes'] },
  { key: 'world', label: 'World and history', about: 'Rules and facts the story depends on', details: ['Why it matters'] },
  { key: 'conflicts', label: 'Conflicts and turning points', about: 'What opposes whom, and the moments that change direction', details: ['Forces', 'What changes'] },
  { key: 'subplots', label: 'Subplots', about: 'Secondary lines and what they give the main story', details: ['Contribution', 'Can it be cut'] },
  { key: 'secrets', label: 'Secrets, setups and payoffs', about: 'What is withheld, where it is planted and when it lands', details: ['Planted', 'Pays off', 'Known to'] },
  { key: 'places', label: 'Places, objects and imagery', about: 'Settings, props and images that carry meaning', details: ['Meaning', 'Recurs'] },
  { key: 'knowledge', label: 'Who knows what', about: 'What each character and the reader knows at each point', details: ['Point in the story', 'Knows', 'Does not know'] },
  { key: 'ending', label: 'The ending', about: 'How it ends and what has to happen first for it to convince', details: ['Must be in place first', 'What it leaves the audience with'] },
];

export const BASIS_LABEL: Record<Basis, string> = {
  explicit: 'Stated in the book', interpretation: 'Interpretation', uncertain: 'Uncertain', conflicting: 'Readings conflict', proposal: 'Proposed for the film',
};

export const TREATMENT_LABEL: Record<Treatment, string> = {
  retained: 'Kept', condensed: 'Condensed', combined: 'Combined', reordered: 'Moved', omitted: 'Left out', new: 'New for the film',
};

export const REVIEWS: { key: ReviewKind; label: string; about: string }[] = [
  { key: 'fidelity', label: 'Fidelity', about: 'Against the book, the story bible and the approved plan' },
  { key: 'character', label: 'Character and voice', about: 'Motivation, behavior and distinct speech' },
  { key: 'logic', label: 'Plot logic', about: 'Cause and effect from scene to scene' },
  { key: 'continuity', label: 'Timeline and continuity', about: 'Time, place, injuries, props and who knows what' },
  { key: 'payoffs', label: 'Setups and payoffs', about: 'What is planted, revealed and paid off' },
  { key: 'emotion', label: 'Emotional progression', about: 'Whether feeling builds and turns' },
  { key: 'pacing', label: 'Pacing and runtime', about: 'Length, rhythm and repetition' },
  { key: 'filmability', label: 'Filmability', about: 'Whether everything on the page can be seen or heard' },
  { key: 'dialogue', label: 'Dialogue', about: 'Subtext, exposition and speakability' },
  { key: 'formatting', label: 'Format and completeness', about: 'Checked by the app itself, without AI' },
];

export const ELEMENT_LABEL: Record<ElementType, string> = {
  scene_heading: 'Scene heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
};
