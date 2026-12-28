import type { AgentKey, AreaKey, AgentIssue } from './types';

/**
 * The six, in the order in which they write. The order is a position in the work and nothing else: the stored
 * keys are the same as in every earlier version, so old records still belong to the agent that made them.
 */
export const AGENTS: { key: AgentKey; name: string; short: string; about: string; makes: string }[] = [
  { key: 'tone', name: 'Point of View, Tone and Emotional Fidelity Director', short: 'Viewpoint', about: 'Whose experience the audience shares, what they know, and what they feel', makes: 'Creative Mandate and Lens Brief' },
  { key: 'story', name: 'Core Story and Adaptation Strategist', short: 'Story', about: 'The dramatic spine, what to keep, cut, combine or reorder, and what each choice costs', makes: 'Stripped Story Outline and Adaptation Decision Register' },
  { key: 'structure', name: 'Structure, Pacing and Continuity Architect', short: 'Structure', about: 'Turning points, escalation, rhythm, chronology, setups and payoffs', makes: 'Scene-by-Scene Beat Sheet and Timeline' },
  { key: 'cinema', name: 'Cinematic Storytelling and Externalization Specialist', short: 'Cinema', about: 'Turning thought and narration into behavior, choice, image, sound and silence', makes: 'Visual Scene Treatment' },
  { key: 'dialogue', name: 'Dialogue, Character Voice and Subtext Editor', short: 'Dialogue', about: 'Distinct voices, subtext, and lines an actor can speak', makes: 'Council-Reviewed Playable Screenplay' },
  { key: 'design', name: 'Character Design, Costume and Visual Continuity Director', short: 'Design', about: 'How each person looks, what they wear and how they move, and how that persists from scene to scene', makes: 'Lookbook, Character and Wardrobe Bible, Movement Notes and Scene Continuity Sheets' },
];
/** 1 for the first to write, 6 for the last. */
export const positionOf = (k: AgentKey) => AGENTS.findIndex((a) => a.key === k) + 1;
/** How many agents have to agree, in words. */
export const TEAM = 'six';
export const agentName = (k: AgentKey) => AGENTS.find((a) => a.key === k)!.name;
export const agentShort = (k: AgentKey) => AGENTS.find((a) => a.key === k)!.short;

/** The checklist every agent works through, whatever its specialty. `lead` is who corrects a problem of this kind. */
export const AREAS: { key: AreaKey; label: string; lead: AgentKey }[] = [
  { key: 'fidelity', label: 'Source interpretation and fidelity', lead: 'story' },
  { key: 'motivation', label: 'Character motivation', lead: 'story' },
  { key: 'causality', label: 'Cause and effect', lead: 'structure' },
  { key: 'continuity', label: 'Continuity', lead: 'structure' },
  { key: 'emotion', label: 'Emotional impact', lead: 'tone' },
  { key: 'pacing', label: 'Structure and pacing', lead: 'structure' },
  { key: 'dialogue', label: 'Dialogue', lead: 'dialogue' },
  { key: 'viewpoint', label: 'Viewpoint and tone', lead: 'tone' },
  { key: 'filmability', label: 'Filmability', lead: 'cinema' },
  { key: 'completeness', label: 'Completeness and formatting', lead: 'structure' },
  { key: 'appearance', label: 'Appearance, wardrobe and visual continuity', lead: 'design' },
];
export const areaLabel = (k: AreaKey) => AREAS.find((a) => a.key === k)!.label;

/** Every agent that raised it: the first, and any that came to the same concern on its own. */
export const raisedBy = (i: Pick<AgentIssue, 'agent' | 'also'>): AgentKey[] => [i.agent, ...(i.also ?? [])];
export const serious = (i: Pick<AgentIssue, 'severity'>) => i.severity === 'critical' || i.severity === 'major';
/** Not yet settled: it still needs a correction, a decision, or its own agent's confirmation. */
export const unsettled = (i: Pick<AgentIssue, 'status'>) => ['open', 'waiting', 'decided', 'revised'].includes(i.status);

export const SEVERITY_LABEL = { critical: 'Critical', major: 'Major', minor: 'Minor', note: 'Note' } as const;
export const DECISION_LABEL = { approved: 'Approved', acceptable: 'Acceptable within its expertise', supports: 'Approve — supporting the responsible specialist; no conflict found within my expertise.', revision: 'Revision required', 'needs-input': 'Needs source or your input' } as const;
export const PROPOSAL_LABEL = { open: 'Open', agreed: 'Agreed', withdrawn: 'Withdrawn', upheld: 'Upheld by the book', contested: 'For the plan to answer', asked: 'Put to you' } as const;
export const ISSUE_STATUS_LABEL = {
  open: 'Open', revised: 'Revised, not yet confirmed', resolved: 'Confirmed solved', withdrawn: 'Withdrawn after a source check', waiting: 'Waiting for you', decided: 'Decided by you, to be carried out', 'set-aside': 'Left as it is by your decision', later: 'Needs later source material', reserved: 'Recorded as a reservation',
} as const;
export const GROUND_LABEL = { 'source-evidence': 'New evidence in the book', revision: 'What it is about has changed', contradiction: 'A contradiction', instruction: 'A new decision by you' } as const;
export const ENTRY_LABEL = { raised: 'Raised', linked: 'Same concern', proposal: 'Proposed solution', challenge: 'Challenge', source: 'Source check', decision: 'Your decision', solved: 'Confirmed solved', stands: 'Still stands', reopened: 'Reopened', escalated: 'Put to you' } as const;
