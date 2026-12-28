import type { Alternative, Beat, DecisionKind, DesignDetail, HandoffPoint, Visual } from '../../shared/types';
import { BEAT_ROLE, KIND_OF_DECISION } from '../../shared/labels';
import { bool, list, obj, oneOf, refs, str } from '../ai/schema';

/** The parts of the handoff documents as the agents fill them in. Kept apart, because the plan and the handoffs both use them. */
export type R = { pid: string; quote: string }[];
const ORIGINS: DesignDetail['origin'][] = ['source', 'interpretation', 'choice'];
export const pointFields = (keys: string[]) => ({
  key: oneOf(keys), text: str('One to four concrete sentences that the next expert can follow'), origin: oneOf(ORIGINS, 'source: the book says so. interpretation: the passages support it. choice: a decision for the film'), refs, entries: list(str(), 'Ids of the bible entries it rests on'),
});
export const decisionFields = {
  kind: oneOf(Object.keys(KIND_OF_DECISION), 'retain: kept much as it is. compress: kept in less time. combine: scenes that become one. composite: people who become one. reorder: told at another point. cut: left out'),
  title: str(), what: str('What the film does with it'), why: str(), function: str('What it does in the book, dramatically and emotionally'), gained: str(), lost: str('Say "Nothing significant" only if true'), effects: str('What it does to motives, relationships, continuity and payoffs elsewhere'),
  preserved_by: str('What carries its function in the film. Say plainly if nothing does'), substitute: str('For a cut: the smaller substitute you considered, and why it is or is not better. Otherwise empty'), book_scenes: list(str(), 'Ids of the book scenes it covers'), entries: list(str(), 'Ids of the bible entries it carries or weakens'),
  people: list(str(), 'Names it is about'), refs, major: bool('True if a reader of the book would notice it'), alternatives: list(obj({ title: str(), approach: str(), gain: str(), loss: str() }), 'At least two for a major change. Otherwise may be empty'),
};
export interface PointAnswer { key: string; text: string; origin: HandoffPoint['origin']; refs: R; entries: string[] }
export interface DecisionAnswer {
  kind: DecisionKind; title: string; what: string; why: string; function: string; gained: string; lost: string; effects: string; preserved_by: string; substitute: string; book_scenes: string[]; entries: string[]; people: string[]; refs: R; major: boolean; alternatives: Alternative[];
}
export const beatFields = {
  role: oneOf(Object.keys(BEAT_ROLE) as Beat['role'][], 'What the scene does for the shape of the film'), day: str('The day of the story, such as "Day 1"'), elapsed: str('Story time and travel since the scene before'), cause: str('What makes it happen, and which earlier scene that is'),
  knowledge: str('Who learns what, and where the audience knows more or less than a character'), threads: str('What it sets up and what it pays off'), compression: str('How story time is shortened here and what follows from that. Empty if it is not'),
};
export const visualFields = {
  actions: list(str(), 'What is seen, in order. Each action and the reaction to it'), setting: str('The place and how it is staged'), props: list(str(), 'Only props that do something'), sound: list(obj({ cue: str(), purpose: str() })),
  inner: list(obj({ state: str('The thought or feeling'), shown: str('What makes it visible or audible') })), partners: str('Who or what the character acts against or confides in'), silence: str('Silence, ambiguity and subtext that are meant'),
  speech: list(str(), 'What speech has to achieve here. Never the lines themselves'), refs, inventions: list(str(), 'What the book does not have'),
};
export interface VisualAnswer { actions: string[]; setting: string; props: string[]; sound: Visual['sound']; inner: Visual['inner']; partners: string; silence: string; speech: string[]; refs: R; inventions: string[] }
