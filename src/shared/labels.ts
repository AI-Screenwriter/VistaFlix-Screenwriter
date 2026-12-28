import { OVERRIDE_LABEL } from './approval';
import type { AgentKey, GuideLine, Technique, TechniqueKey, ArtifactKey, CouncilState, EvidenceKind, ResearchTopic, SkillStatus, Basis, BibleSection, ElementType, ReviewKind, Treatment } from './types';

/** The name people see. The program file, its folders and its Windows ids keep the older name, so that an update finds them. */
export const APP_NAME = 'VistaFlix Studio Screenwriter';

export const BIBLE_SECTIONS: { key: BibleSection; label: string; about: string; details: string[] }[] = [
  { key: 'engine', label: 'What makes it work', about: 'The voice, techniques and pleasures that make the book itself', details: ['Technique', 'Effect on the reader', 'Risk on screen'] },
  { key: 'premise', label: 'Premise', about: 'The central situation and dramatic question', details: ['Dramatic question', 'Stakes'] },
  { key: 'themes', label: 'Themes and emotional promise', about: 'What the book is about underneath, and what it promises the reader will feel', details: ['How it is dramatized', 'Emotional promise'] },
  { key: 'characters', label: 'Characters', about: 'Who they are, what drives them and how they change', details: ['Role', 'Goal', 'Motivation', 'Flaw', 'Relationships', 'Arc', 'Voice', 'Appearance'] },
  { key: 'chronology', label: 'Chronology', about: 'Events in story order, with where the book tells them', details: ['When', 'Told in the book at', 'Causes'] },
  { key: 'world', label: 'World and history', about: 'Rules and facts the story depends on', details: ['Why it matters'] },
  { key: 'conflicts', label: 'Conflicts and turning points', about: 'What opposes whom, and the moments that change direction', details: ['Forces', 'What changes'] },
  { key: 'subplots', label: 'Subplots', about: 'Secondary lines and what they give the main story', details: ['Contribution', 'Can it be cut'] },
  { key: 'secrets', label: 'Secrets, setups and payoffs', about: 'What is withheld, where it is planted and when it lands', details: ['Planted', 'Pays off', 'Known to'] },
  { key: 'places', label: 'Places, objects and imagery', about: 'Settings, props and images that carry meaning', details: ['Meaning', 'Recurs'] },
  { key: 'knowledge', label: 'Who knows what', about: 'What each character and the reader knows at each point', details: ['Point in the story', 'Knows', 'Does not know'] },
  { key: 'ending', label: 'The ending', about: 'How it ends and what has to happen first for it to convince', details: ['Must be in place first', 'What it leaves the audience with'] },
];

/** The parts in which the story bible is made, each by one agent. */
export const BIBLE_GROUPS: { key: string; label: string; sections: BibleSection[] }[] = [
  { key: 'effect', label: 'What makes it work', sections: ['engine', 'themes'] },
  { key: 'story', label: 'Premise, conflicts and subplots', sections: ['premise', 'conflicts', 'subplots'] },
  { key: 'people', label: 'Characters', sections: ['characters'] },
  { key: 'order', label: 'Order, secrets, knowledge and ending', sections: ['chronology', 'secrets', 'knowledge', 'ending'] },
  { key: 'world', label: 'World, places and imagery', sections: ['world', 'places'] },
];

export const BASIS_LABEL: Record<Basis, string> = {
  explicit: 'Stated in the book', interpretation: 'Interpretation', uncertain: 'Uncertain', conflicting: 'Readings conflict', proposal: 'Proposed for the film',
};

export const KIND_LABEL: Record<EvidenceKind, string> = {
  fact: 'Explicit fact', statement: 'What a character says or believes', secondhand: 'Secondhand', interpretation: 'Supported interpretation', ambiguity: 'Left open', 'not-established': 'Not established',
};
export const ARTIFACT_LABEL: Record<ArtifactKey, string> = { reading: 'Interpretation', bible: 'Story bible', plan: 'Adaptation plan', design: 'Character design and wardrobe', guide: 'Editor Guide' };
/** The only words the app uses for where a review stands. An approval is named by its votes: see approvalLabel. */
export const COUNCIL_LABEL: Record<CouncilState, string> = {
  none: 'Not made yet', waiting: 'Awaiting specialist analysis', reviewing: 'Under council review', revising: 'Revision in progress', approved: 'Approved', accepted: OVERRIDE_LABEL,
  source: 'Blocked: source required', user: 'Blocked: user instruction required', limit: 'Paused: configured limit reached', changed: 'Outdated: related approved content changed',
};
export const BRIEF_FIELDS: { key: import('./types').BriefField; label: string }[] = [
  { key: 'runtime', label: 'Target runtime' }, { key: 'audience', label: 'Audience' }, { key: 'genre', label: 'Genre' }, { key: 'tone', label: 'Tone' }, { key: 'fidelity', label: 'Fidelity' },
  { key: 'boundaries', label: 'Content boundaries' }, { key: 'scope', label: 'Production scope and budget' }, { key: 'essentials', label: 'Essential characters, scenes and elements' }, { key: 'look', label: 'Visual design requirements' },
];
export const ORIGIN_LABEL = { source: 'In the book', interpretation: 'Supported interpretation', choice: 'Choice for the film' } as const;
/** The parts of a person's look, in the order they are shown. The first six are always designed. */
export const FEATURES = ['Age', 'Face', 'Skin', 'Hair', 'Height and build', 'Posture and movement', 'Eyes and brows', 'Nose and mouth', 'Expressions and mannerisms', 'Voice and delivery', 'Distinguishing marks', 'Grooming and makeup'];
export const TOPIC_LABEL: Record<ResearchTopic, string> = {
  language: 'Language and usage', culture: 'Culture', history: 'History', convention: 'Screenplay convention', technique: 'Adaptation technique', technical: 'Technical detail',
};
export const SKILL_LABEL: Record<SkillStatus, string> = { candidate: 'Candidate', validated: 'Validated', active: 'Active', retired: 'Retired' };

/** What each agent checks before it approves an artifact. The app adds its own checks of the evidence. */
export const CHECKS: Record<ArtifactKey, { key: string; label: string }[]> = {
  reading: [
    { key: 'evidence', label: 'Every reading follows from the passages it cites' },
    { key: 'voice', label: 'What a narrator or character believes, or was told, is not recorded as fact' },
    { key: 'ambiguity', label: 'What the text leaves open is left open, and what is unsure is said' },
    { key: 'meaning', label: 'Idiom, sarcasm, irony, humor and subtext are read as they are meant' },
    { key: 'specialty', label: 'Nothing that matters to your own specialty is missing' },
  ],
  bible: [
    { key: 'support', label: 'Every entry is supported by the passages it cites' },
    { key: 'kinds', label: 'Facts, beliefs, secondhand reports, interpretations and open questions are kept apart' },
    { key: 'complete', label: 'It is complete for the text supplied, and says what that text does not establish' },
    { key: 'contradictions', label: 'No two entries contradict each other' },
    { key: 'preservation', label: 'Each essential element says what must survive, why, and what else could carry it' },
    { key: 'user', label: 'What the user decided or wrote is respected' },
  ],
  plan: [
    { key: 'experience', label: 'The film keeps the emotional experience of the book' },
    { key: 'causality', label: 'Each scene follows from the ones before, and setups reach their payoffs' },
    { key: 'preservation', label: 'What must be preserved is carried by a scene, or its loss is stated' },
    { key: 'costs', label: 'Each change says honestly what it gives and costs, and major ones have real alternatives' },
    { key: 'omissions', label: 'What is left out had its function weighed. It survives elsewhere, a smaller substitute was considered, or its loss is stated and bearable' },
    { key: 'techniques', label: 'The four craft techniques were weighed honestly, are used only where they help, and mergers and inventions are recorded' },
    { key: 'whole', label: 'The cuts, taken together, leave the spine, the motives, the order, the pace and the tone intact' },
    { key: 'ambiguity', label: 'What the book leaves open stays open, and no later significance is ruled out without support' },
    { key: 'looks', label: 'What scenes ask of appearance and wardrobe is possible and consistent' },
    { key: 'filmable', label: 'What is internal in the book has a form that can be seen or heard' },
    { key: 'user', label: 'The brief and the user\'s decisions are respected' },
  ],
  design: [
    { key: 'source', label: 'What the book says about each person\'s appearance is accurate, and nothing contradicts it unannounced' },
    { key: 'labels', label: 'What the book does not say is marked as a choice for the film' },
    { key: 'identity', label: 'Each person stays recognizable, and can be told apart from the others' },
    { key: 'wardrobe', label: 'Clothes suit the period, place, weather, means, personality and activity, and look owned and worn' },
    { key: 'continuity', label: 'Outfits, damage, dirt, injuries and carried things persist from scene to scene' },
    { key: 'reveals', label: 'Nothing in the look gives away what the audience should not know yet' },
    { key: 'user', label: 'The brief, the user\'s decisions and locked choices are respected' },
  ],
  guide: [
    { key: 'who', label: 'An editor can tell who acts and who speaks, without guessing' },
    { key: 'show', label: 'What to show is concrete and visible, in plain words' },
    { key: 'hear', label: 'What to hear is there, with when it starts and stops, and voices that are not on screen are marked' },
    { key: 'delivery', label: 'How a line is spoken is clear, and subtext and what is left open are kept' },
    { key: 'order', label: 'What happens next is clear, and time jumps are stated' },
    { key: 'same', label: 'Nothing is added to the approved scene, changed in it, or lost from it' },
    { key: 'carry', label: 'What must stay the same is stated: outfits, props, injuries and changes' },
    { key: 'plain', label: 'The words are familiar, the sentences short, and nothing is unexplained or padded' },
  ],
};

/** The four craft techniques that are weighed for every film. Each has one lead; the others named look at it closely, and all six vote on it. */
export const TECHNIQUES: { id: string; key: TechniqueKey; label: string; lead: AgentKey; with: AgentKey[]; ask: string }[] = [
  { id: 'CT1', key: 'opening', label: 'Opening hook and inciting incident', lead: 'structure', with: ['story', 'tone'], ask: 'Does the opening create interest, establish the situation it needs, and bring in the central disruption at an effective point for this runtime, genre and experience? Consider placing it early, but do not set a page deadline. If the supplied text does not contain an inciting incident, say so and do not make one up.' },
  { id: 'CT2', key: 'time', label: 'Compression of story time', lead: 'structure', with: ['story', 'design'], ask: 'Would shortening months or years of story time into days or weeks add urgency and pace? Check cause and effect, development, travel, relationships, injuries, aging, wardrobe and later payoffs. Keep the original span where compression would weaken meaning or plausibility.' },
  { id: 'CT3', key: 'composite', label: 'Composite supporting characters', lead: 'story', with: ['dialogue', 'tone', 'design'], ask: 'Would combining two or more supporting characters save screen time or strengthen relationships? Compare their functions, motives, voices, knowledge, relationships, looks and payoffs. Keep them separate where their differences matter. Give every merger under mergers, with the people of the book it is made from.' },
  { id: 'CT4', key: 'partner', label: 'Confidants, scene partners and meaningful props', lead: 'cinema', with: ['dialogue', 'tone', 'design'], ask: 'Could someone who is already there, a suitable new scene partner, or an object that means something express an inner conflict, a plan, a memory or a theme through visible action or active dialogue? Do not add people, explanatory talk or props that are not needed. Give everything the book does not have under inventions, and keep subtext, viewpoint and what is left open.' },
];
export const TECHNIQUE_DECISION: Record<Technique['decision'], string> = { use: 'Used', partly: 'Used in part', decline: 'Not used' };

/** How the Editor Guide says where a voice comes from. */
export const HEARD_LABEL: Record<GuideLine['heard'], string> = { 'on-screen': '', 'off-screen': 'Speaks but is not visible', 'voice-over': 'Voice-over narration', device: 'Heard through a phone, radio or screen' };
export const GUIDE_TERMS: [short: string, plain: string][] = [
  ['INT.', 'Inside'], ['EXT.', 'Outside'], ['O.S.', 'The character speaks but is not visible'], ['V.O.', 'Voice-over narration'], ['SFX', 'Sound effect'],
];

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
  { key: 'appearance', label: 'Appearance and wardrobe', about: 'Looks, clothes, marks and injuries from scene to scene' },
  { key: 'formatting', label: 'Format and completeness', about: 'Checked by the app itself, without AI' },
];

export const ELEMENT_LABEL: Record<ElementType, string> = {
  scene_heading: 'Scene heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
};
