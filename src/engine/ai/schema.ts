// Small helpers for answer schemas. Every field is required, which all supported services accept.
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
