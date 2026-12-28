import type { Seen } from './fakeService';

/** Which question the app is asking, worked out from the request as a real service would see it. */
export function kindOf(s: Seen): string {
  const p = Object.keys(s.schema.properties ?? {});
  if (p.includes('proposals')) return 'study';
  if (p.includes('replies')) return 'challenge';
  if (p.includes('ruling')) return 'ruling';
  if (p.includes('earlier_issues')) return 'agentReview';
  if (p.includes('changes_approved')) return 'fix';
  if (p.includes('story_so_far')) return 'read';
  if (p.includes('verdicts')) return 'crosscheck';
  if (p.includes('entries')) return 'bible';
  if (p.includes('runtime_reason')) return 'brief';
  if (p.includes('structure_note')) return 'structure';
  if (p.includes('scenes') && p.includes('omissions')) return 'sequence';
  if (p.includes('omissions')) return 'leftout';
  if (p.includes('inner_to_outer')) return 'rework';
  if (p.includes('companion')) return 'draft';
  if (p.includes('findings')) return 'review';
  if (p.includes('change_note') || (p.includes('scenes') && p.includes('affected'))) return 'revise';
  if (p.includes('time_elapsed')) return 'continuity';
  return 'unknown';
}

export const AREAS = ['fidelity', 'motivation', 'causality', 'continuity', 'emotion', 'pacing', 'dialogue', 'viewpoint', 'filmability', 'completeness'];
const ROLES = { story: 'Core Story', cinema: 'Cinematic Storytelling', structure: 'Structure, Pacing', dialogue: 'Dialogue, Character', tone: 'Point of View' };
/** Which of the five agents a request is addressed to. */
export const roleOf = (s: Seen) => Object.entries(ROLES).find(([, n]) => s.text.includes(`Your role: ${n}`))?.[0];
export const earlier = (s: Seen) => [...(s.text.split('<your_earlier_issues>')[1]?.split('</your_earlier_issues>')[0] ?? '').matchAll(/^(A\d+) \[/gm)].map((m) => m[1]);
export const noQuestion = { ask: '', why: '', scenes: [], source: [], options: [], recommended: 0 };
export const approval = (s: Seen) => ({ decision: 'approved', summary: 'It holds.', areas: AREAS.map((area) => ({ area, works: true, note: 'Read and found sound.' })), earlier_issues: earlier(s).map((issue) => ({ issue, status: 'resolved', reason: 'The page now shows it.' })), issues: [], question: noQuestion });

export const passage = (s: Seen) => {
  const t = s.text.split('The passage to read now')[1] ?? '';
  return [...t.matchAll(/^\[(c\d+\.p\d+)\] (.*)$/gm)].map((m) => ({ pid: m[1], text: m[2] }));
};
const quote = (t: string) => t.split(/\s+/).slice(0, 5).join(' ');

/** Structurally valid answers built from whatever text arrives, for testing the machinery on any book. */
export function mechanical(s: Seen): unknown {
  const kind = kindOf(s);
  switch (kind) {
    case 'read': {
      const ps = passage(s);
      const scenes = [];
      for (let i = 0; i < ps.length; i += 12) {
        const g = ps.slice(i, i + 12);
        scenes.push({ title: `Passage at ${g[0].pid}`, from: g[0].pid, to: g.at(-1)!.pid, kind: 'scene', story_time: 'in sequence', mode: 'present', place: 'somewhere', characters: ['Narrator'], what_happens: quote(g[0].text), dramatic_function: 'moves the story', emotional_movement: 'steady', screen_note: 'visible' });
      }
      const r = [{ pid: ps[0].pid, quote: quote(ps[0].text) }];
      return {
        scenes, interpretations: [{ type: 'subtext', reading: `A reading of ${ps[0].pid}`, basis: 'interpretation', refs: r, alternatives: '', why_it_matters: 'tone' }],
        character_notes: [{ character: 'Narrator', aspect: 'voice', note: 'plain', refs: r }], knowledge: [{ who: 'Reader', what: 'the opening', state: 'learns', refs: r }],
        threads: [{ kind: 'setup', label: `Thread ${ps[0].pid}`, note: 'planted', refs: r, answers: '' }], facts: [{ kind: 'location', note: 'a place', refs: r }],
        revisions: [], characters: [{ name: 'Narrator', aliases: [], description: 'tells it' }], unclear: [], story_so_far: `Story up to ${ps.at(-1)!.pid}.`,
      };
    }
    case 'crosscheck': {
      const list = s.text.split('<to_check>')[1].split('</to_check>')[0];
      return { lookups: [], links: [], added: [], verdicts: [...list.matchAll(/^(I\d+) \[/gm)].map((m) => ({ id: m[1], verdict: 'stands', reading: '', basis: 'interpretation', reason: '', question: '', refs: [] })) };
    }
    case 'bible': {
      const first = s.text.match(/<book_text>\s*\[(c\d+\.p\d+)\] (.*)/)!;
      const want = [...s.text.split('Sections to write now')[1].matchAll(/^- (\w+) \([^\n]*\): ([^\n]+)$/gm)];
      return { entries: want.map((m) => ({ section: m[1], title: `Entry for ${m[1]}`, summary: 'Summary.', details: m[2].split('; ').map((label) => ({ label, value: 'Value.' })), basis: 'explicit', refs: [{ pid: first[1], quote: quote(first[2]) }], importance: 'essential' })) };
    }
    case 'brief': return { runtime_min: 90, runtime_max: 120, runtime: 100, runtime_reason: 'Enough story.', audience: 'Adults', genre: 'Drama', tone: 'Serious', fidelity: 'balanced', fidelity_reason: 'It suits it.', boundaries: 'None', scope: 'Modest', essentials: 'The ending', risks: 'Interior voice' };
    case 'structure': {
      const ids = [...new Set([...s.text.split('<scenes_of_the_book>')[1].matchAll(/^(B\d+) /gm)].map((m) => m[1]))];
      const target = Number(s.text.match(/Target runtime: (\d+)/)![1]);
      const n = Math.min(4, ids.length);
      const size = Math.ceil(ids.length / n);
      const out = ids.length > 4 ? [ids.pop()!] : [];
      return { structure_note: 'In order.', left_out: out, sequences: Array.from({ length: n }, (_, i) => ({ title: `Sequence ${i + 1}`, purpose: 'Advance', turning_point: 'A turn', minutes: target / n, book_scenes: ids.slice(i * size, (i + 1) * size) })).filter((q) => q.book_scenes.length) };
    }
    case 'sequence': {
      const ids = [...s.text.split('<book_scenes_for_this_sequence>')[1].matchAll(/^(B\d+) /gm)].map((m) => m[1]);
      const entries = [...s.text.matchAll(/^(E\d+) \[/gm)].map((m) => m[1]);
      return { omissions: [], scenes: ids.map((b, i) => ({ heading: `INT. ROOM ${b} - DAY`, treatment: 'condensed', what_happens: `What happens in ${b}`, dramatic_purpose: 'Turn', emotional_purpose: 'Feel', inner_to_outer: '', characters: ['Narrator'], serves: entries, minutes: 2, book_scenes: [b], refs: [], explanation: 'Because.', cost: 'Some detail.', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: i === 0, alternatives: i === 0 ? [{ title: 'A', approach: 'a', gain: 'g', loss: 'l' }, { title: 'B', approach: 'b', gain: 'g', loss: 'l' }] : [] })) };
    }
    case 'leftout': {
      const ids = [...s.text.split('<scenes_left_out>')[1].matchAll(/^(B\d+) /gm)].map((m) => m[1]);
      return { omissions: [{ title: 'Left out', what_is_left_out: 'A passage', serves: [], book_scenes: ids, refs: [], explanation: 'Slows the film.', cost: 'Texture.', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: false, alternatives: [] }] };
    }
    case 'draft': {
      const id = s.text.match(/Write (SC\d+) now/)![1];
      const minutes = Number(s.text.match(/Aim for about ([\d.]+)/)![1]);
      const pid = s.text.match(/\[(c\d+\.p\d+)\]/)?.[1];
      const elements = [{ type: 'scene_heading', text: `INT. ROOM ${id} - DAY` }, { type: 'action', text: 'THE NARRATOR, 40, sits by a window & listens.' }];
      for (let i = 0; i < minutes * 5; i++) elements.push({ type: 'action', text: `Beat ${i + 1} of ${id}. The light moves across the floor, slow as water. Something shifts outside and is gone before it can be named or seen at all.` }, { type: 'character', text: 'NARRATOR' }, { type: 'dialogue', text: `I remember it <differently>, "${id}" — or I say I do.` });
      return { elements, source_use: pid ? [{ pid, how: 'basis' }] : [], departures: [], continuity: { time_elapsed: 'a day', changes: [{ subject: 'Narrator', change: `seated in ${id}` }], knowledge: [{ who: 'Narrator', knows: `fact of ${id}` }], planted: [], paid_off: [] }, companion: { shots: ['Wide'], video_prompts: ['A room'], sound: ['Wind'], props: ['Chair'], production: ['Room set'] } };
    }
    case 'study': {
      const f = s.text.match(/\[(c\d+\.p\d+)\] (.*)/)!;
      const r = [{ pid: f[1], quote: quote(f[2]) }];
      const who = roleOf(s);
      return { summary: `The view of ${who}.`, findings: [{ point: `Finding by ${who}`, basis: 'explicit', refs: r, matters: 'It shapes the film.' }], proposals: [{ topic: `Choice of ${who}`, choice: 'Keep it.', reason: 'It carries the story.', refs: r, gained: 'Clarity', lost: 'Little', preserved_by: 'An image', book_scenes: [], significant: false, alternatives: [] }], questions: [] };
    }
    case 'challenge': return { replies: [...s.text.split('<proposals>')[1].matchAll(/^(AP\d+) by/gm)].map((m) => ({ proposal: m[1], stance: 'agree', kind: 'creative', reason: 'It serves the film.', refs: [], alternative: '' })) };
    case 'ruling': { const f = s.text.match(/\[(c\d+\.p\d+)\] (.*)/)!; return { ruling: 'stands', reason: 'The passage says so.', refs: [{ pid: f[1], quote: quote(f[2]) }], confidence: 0.9 }; }
    case 'agentReview': return approval(s);
    case 'fix': {
      const scenes = JSON.parse(s.text.split('Scenes to revise:\n<screenplay>\n')[1].split('\n</screenplay>')[0]) as { sceneId: string; elements: { type: string; text: string }[] }[];
      const ids = [...(s.text.split('<issues>')[1]?.split('</issues>')[0] ?? '').matchAll(/^(A\d+) \[/gm)].map((m) => m[1]);
      return { scenes: scenes.map((x) => ({ scene: x.sceneId, change_note: `Corrected ${x.sceneId}.`, elements: [...x.elements, { type: 'action', text: `The correction for ${ids.join(' and ') || 'the user'} is on the page.` }], continuity: { time_elapsed: 'a day', changes: [], knowledge: [], planted: [], paid_off: [] } })), addressed: ids, contested: [], changes_approved: [], undoes: [], affected: [] };
    }
    case 'continuity': return { time_elapsed: 'a day', changes: [], knowledge: [], planted: [], paid_off: [] };
    case 'review': return { summary: 'Works in the main.', findings: [] };
    default: throw new Error(`No mechanical answer for ${kind}`);
  }
}
