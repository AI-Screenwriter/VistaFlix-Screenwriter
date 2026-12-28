import { OVERRIDE_LABEL } from './approval';
import type { AgentKey, BeatRole, DecisionKind, LookbookEntry, MandateKey, OutlineKey, GuideLine, Technique, TechniqueKey, ArtifactKey, CouncilState, EvidenceKind, ResearchTopic, SkillStatus, Basis, BibleSection, ElementType, ReviewKind, Treatment } from './types';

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
export const ARTIFACT_LABEL: Record<ArtifactKey, string> = { reading: 'Interpretation', bible: 'Story bible', mandate: 'Creative mandate', outline: 'Story outline and decision register', beats: 'Beat sheet and timeline', treatment: 'Visual scene treatment', plan: 'Adaptation plan', design: 'Character design and wardrobe', guide: 'Editor Guide' };
export const MANDATE_POINTS: { key: MandateKey; label: string; ask: string }[] = [
  { key: 'lens', label: 'Protagonist and primary lens', ask: 'Whose experience the film follows first, and why that is the right lens. Exactly one person' },
  { key: 'knowledge', label: 'What the audience can know, see and hear', ask: 'What the audience may learn, see and hear, and when it may be ahead of or behind the lens' },
  { key: 'narrator', label: 'The narrator', ask: 'How reliable the telling is, what the narrator knows only in hindsight, and which ambiguities have to stay open' },
  { key: 'promise', label: 'Genre and emotional promise', ask: 'The genre, and what the film promises an audience it will feel' },
  { key: 'atmosphere', label: 'Atmosphere', ask: 'The atmosphere of the film, in terms that can be seen and heard' },
  { key: 'boundaries', label: 'Tonal boundaries', ask: 'What the film may not become in tone or content' },
  { key: 'bonds', label: 'Essential motives and relationships', ask: 'The motives and relationships without which it is another story' },
  { key: 'voiceover', label: 'Rule for voice-over', ask: 'Whether voice-over is used, when, and what it may never do' },
  { key: 'flashbacks', label: 'Rule for flashbacks', ask: 'Whether the film leaves the present of the story, when, and how the audience can tell' },
  { key: 'departures', label: 'Rule for leaving the lens', ask: 'When a scene may leave the primary lens, and what earns it' },
];
export const OUTLINE_POINTS: { key: OutlineKey; label: string; ask: string }[] = [
  { key: 'goal', label: 'Goal', ask: 'What the central character wants, and needs without knowing it' }, { key: 'conflict', label: 'Conflict', ask: 'What stands against it' }, { key: 'stakes', label: 'Stakes', ask: 'What is lost if it fails' },
  { key: 'spine', label: 'Causal spine', ask: 'The chain of causes from the first event to the last, one step after the other' }, { key: 'emotion', label: 'Emotional functions', ask: 'What the audience has to feel at each stage, and what makes it feel that' },
  { key: 'themes', label: 'Themes', ask: 'What it is about underneath, and what carries that' }, { key: 'people', label: 'People and relationships to keep', ask: 'Who the film cannot do without, and why' },
  { key: 'payoffs', label: 'Setups and payoffs to keep', ask: 'What is planted and where it lands, including what this text leaves open' },
];
export const KIND_OF_DECISION: Record<DecisionKind, string> = { retain: 'Kept', compress: 'Compressed', combine: 'Combined', composite: 'Composite character', reorder: 'Moved', cut: 'Cut' };
export const LOOKBOOK_KIND: Record<LookbookEntry['kind'], string> = { setting: 'Setting', motif: 'Motif', palette: 'Palette' };
export const BEAT_ROLE: Record<BeatRole, string> = { opening: 'Opening hook', inciting: 'Inciting incident', progression: 'Progression', turning: 'Turning point', escalation: 'Escalation', crisis: 'Crisis', climax: 'Climax', resolution: 'Resolution' };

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
  mandate: [
    { key: 'lens', label: 'There is one clear primary lens, and it is the right one for this story' },
    { key: 'knowledge', label: 'What the audience can know, see and hear follows from that lens' },
    { key: 'narrator', label: 'The narrator\'s reliability, hindsight and ambiguities are stated as the book supports them' },
    { key: 'promise', label: 'Genre, emotional promise, atmosphere and boundaries fit the book and the brief' },
    { key: 'rules', label: 'The rules for voice-over, flashbacks and leaving the lens are clear enough to follow' },
    { key: 'user', label: 'The brief and the user\'s decisions are respected' },
  ],
  outline: [
    { key: 'spine', label: 'Goal, conflict, stakes and the chain of causes are clear and come from the book' },
    { key: 'coverage', label: 'Every part of the book has a decision, and nothing disappears unexplained' },
    { key: 'costs', label: 'Each cut, combination, composite and compression says what it gives, costs and affects' },
    { key: 'function', label: 'The dramatic and emotional function of what is cut lives on, or its loss is stated and bearable' },
    { key: 'payoffs', label: 'Setups and payoffs that have to survive are named' },
    { key: 'techniques', label: 'The four craft techniques were weighed honestly, and mergers and inventions are recorded' },
    { key: 'mandate', label: 'It keeps to the approved mandate, the brief and the user\'s decisions' },
  ],
  beats: [
    { key: 'order', label: 'Each scene follows from the ones before, and the order serves the story' },
    { key: 'shape', label: 'Opening, inciting incident, turning points, escalation and climax are placed as far as this text supports them' },
    { key: 'time', label: 'Story days, travel and elapsed time are possible, and compression says what it does' },
    { key: 'knowledge', label: 'Nobody acts on what they cannot know yet' },
    { key: 'coverage', label: 'What the outline keeps is carried by a scene, and setups reach their payoffs' },
    { key: 'length', label: 'The lengths suit the material and the target runtime' },
    { key: 'user', label: 'The approved outline, the brief and the user\'s decisions are respected' },
  ],
  treatment: [
    { key: 'visible', label: 'Each scene can be understood from what is seen and heard, without its dialogue' },
    { key: 'inner', label: 'What is internal in the book has become action, image, sound or silence, with its meaning kept' },
    { key: 'purpose', label: 'Props, sound and scene partners each have a purpose' },
    { key: 'open', label: 'Silence, ambiguity and subtext that are meant are marked, and are not explained away' },
    { key: 'sources', label: 'It rests on the passages it cites, and inventions are named as such' },
    { key: 'same', label: 'It keeps to the approved beats and the mandate, and writes no lines of dialogue' },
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
