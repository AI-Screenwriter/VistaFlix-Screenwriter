// Small helpers for answer schemas. Every field is required, which all supported services accept.
import type { ResearchTopic } from '../../shared/types';
import { TOPIC_LABEL } from '../../shared/labels';

type S = Record<string, unknown>;
export const str = (description?: string): S => ({ type: 'string', ...(description ? { description } : {}) });
export const num = (description?: string): S => ({ type: 'number', ...(description ? { description } : {}) });
export const bool = (description?: string): S => ({ type: 'boolean', ...(description ? { description } : {}) });
export const oneOf = (values: readonly string[], description?: string): S => ({ type: 'string', enum: [...values], ...(description ? { description } : {}) });
export const list = (items: S, description?: string): S => ({ type: 'array', items, ...(description ? { description } : {}) });
export const obj = (properties: Record<string, S>): S => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const BASES = ['explicit', 'interpretation', 'uncertain', 'conflicting'] as const;
export const ref = obj({ pid: str('Paragraph id exactly as shown, such as c03.p0012'), quote: str('A few words copied exactly from that paragraph') });
export const refs = list(ref);

/** Something an agent lacks that is not in the book. It is asked for in general terms, and checked before it is sent anywhere. */
export interface Gap { question: string; evidence: string; topic: ResearchTopic; items: string[] }
export const gapSchema = list(obj({
  question: str('A general question an outside source could answer. No title, no author, no names from the book, no quotations from it'), evidence: str('What would settle it'),
  topic: oneOf(Object.keys(TOPIC_LABEL)), items: list(str(), 'Ids of what you need it for'),
}), 'Only for a real gap in your knowledge of language, culture, history, convention or craft. Usually empty. The book itself is never looked up');
