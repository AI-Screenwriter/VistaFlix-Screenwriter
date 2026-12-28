import type { Seen } from './fakeService';

/** Which question the app is asking, worked out from the request as a real service would see it. */
export function kindOf(s: Seen): string {
  const p = Object.keys(s.schema.properties ?? {});
  if (p.includes('primary_lens') && p.includes('points')) return 'mandate';
  if (p.includes('decisions')) return 'outline';
  if (p.includes('timeline')) return 'timeline';
  if (p.includes('treatment') && p.length === 1) return 'treatment';
  if (p.includes('lookbook')) return 'lookbook';
  if (p.includes('movement')) return 'movement';
  if (p.includes('beats')) return 'sequence';
  if (p.includes('checks')) return 'council';
  if (p.includes('changes') && p.includes('answers')) return 'mend';
  if (p.includes('answers')) return 'answer';
  if (p.includes('readings')) return 'resolve';
  if (p.includes('techniques')) return 'techniques';
  if (p.includes('answered')) return 'research';
  if (p.includes('cases')) return 'cases';
  if (p.includes('conflicts_with')) return 'judge';
  if (p.includes('looks')) return 'looks';
  if (p.length === 1 && p[0] === 'characters') return 'cast';
  if (p.length === 1 && p[0] === 'scenes') return 'guide';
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
  if (p.includes('inner_to_outer')) return 'rework';
  if (p.includes('companion')) return 'draft';
  if (p.includes('findings')) return 'review';
  if (p.includes('change_note') || (p.includes('scenes') && p.includes('affected'))) return 'revise';
  if (p.includes('time_elapsed')) return 'continuity';
  return 'unknown';
}

export const AREAS = ['fidelity', 'motivation', 'causality', 'continuity', 'emotion', 'pacing', 'dialogue', 'viewpoint', 'filmability', 'completeness', 'appearance'];
const ROLES = { story: 'Core Story', cinema: 'Cinematic Storytelling', structure: 'Structure, Pacing', dialogue: 'Dialogue, Character', tone: 'Point of View', design: 'Character Design' };
/** Which of the six agents a request is addressed to. */
export const roleOf = (s: Seen) => Object.entries(ROLES).find(([, n]) => s.text.includes(`Your role: ${n}`))?.[0];
export const earlier = (s: Seen) => [...(s.text.split('<your_earlier_issues>')[1]?.split('</your_earlier_issues>')[0] ?? '').matchAll(/^(A\d+) \[/gm)].map((m) => m[1]);
export const noQuestion = { ask: '', why: '', scenes: [], source: [], options: [], recommended: 0 };
export const approval = (s: Seen) => ({ decision: 'approved', own_field: 'Compared with my own field.', summary: 'It holds.', areas: AREAS.map((area) => ({ area, works: true, note: 'Read and found sound.' })), earlier_issues: earlier(s).map((issue) => ({ issue, status: 'resolved', reason: 'The page now shows it.' })), issues: [], question: noQuestion });

export const passage = (s: Seen) => {
  const t = s.text.split('The passage to read now')[1] ?? '';
  return [...t.matchAll(/^\[(c\d+\.p\d+)\] (.*)$/gm)].map((m) => ({ pid: m[1], text: m[2] }));
};
/** The text between two tags of the request. */
export const within = (s: Seen, tag: string) => s.text.split(`<${tag}>`).slice(1).map((x) => x.split(`</${tag}>`)[0]).join('\n').trim();
/** Which artifact and revision a council review is about, such as ['bible', 'BR001']. */
export const councilOn = (s: Seen) => { const rev = s.text.match(/Review ((?:IR|BR|MR|OR|SB|TR|PR|DR|GR)\d+) now/)?.[1] ?? ''; return { rev, key: { IR: 'reading', BR: 'bible', MR: 'mandate', OR: 'outline', SB: 'beats', TR: 'treatment', PR: 'plan', DR: 'design', GR: 'guide' }[rev.slice(0, 2)] ?? '' }; };
export const toJudge = (s: Seen) => within(s, 'to_judge_one_by_one').split(', ').filter((x) => x && x !== '(none)');
export const councilApproval = (s: Seen) => ({
  decision: 'approved', own_field: 'Compared with my own field.', summary: 'It holds.', checks: [...s.system.matchAll(/^- (\w+): /gm)].map((m) => ({ check: m[1], holds: true, note: 'Checked.' })), verdicts: toJudge(s).map((item) => ({ item, agrees: true, note: 'It follows from the passage.' })),
  earlier_issues: earlier(s).map((issue) => ({ issue, status: 'resolved', reason: 'It is right now.' })), issues: [], gaps: [],
});
const quote = (t: string) => t.split(/\s+/).slice(0, 5).join(' ');

/** The first quotable passage in the request. */
export const anywhere = (s: Seen) => { const f = s.text.match(/^\[(c\d+\.p\d+)\] (.*)/m)!; return { pid: f[1], quote: quote(f[2]) }; };
export const outfitAnswer = (character: string, name = 'Everyday clothes') => ({ character, name, garments: [{ piece: 'Wool coat', description: 'Long, worn at the cuffs' }], palette: ['grey'], footwear: 'Boots', accessories: 'None', grooming: 'Plain', why: 'It is cold by the water.', origin: 'choice', refs: [] });
/** The scenes the Editor Guide is asked to explain, as the numbered parts an agent sees. */
export const scenesIn = (s: Seen) => [...s.text.matchAll(/^\[(SC\d+)\]\n<scene>\n([\s\S]*?)\n<\/scene>/gm)].map((m) => ({ id: m[1], parts: [...m[2].matchAll(/^(\d+) \[([a-z ]+?)(?:, line (\d+))?\] (.*)$/gm)].map((x) => ({ n: Number(x[1]), type: x[2], line: x[3], text: x[4] })) }));

const keysOf = (s: Seen, list: string): string[] => (s.schema as any).properties[list].items.properties.key.enum;
const bookScenes = (s: Seen) => [...new Set([...within(s, 'scenes_of_the_book').matchAll(/^(B\d+) /gm)].map((m) => m[1]))];
/** Ids after "Give one entry for each of these:". */
export const askedFor = (s: Seen) => s.text.split('Give one entry for each of these: ').at(-1)!.split('.')[0].split(', ');
const point = (key: string, s: Seen) => ({ key, text: `What the film does about ${key}.`, origin: 'interpretation', refs: [anywhere(s)], entries: [] });
const twoWays = [{ title: 'A', approach: 'a', gain: 'g', loss: 'l' }, { title: 'B', approach: 'b', gain: 'g', loss: 'l' }];
export const decision = (kind: string, b: string) => ({ kind, title: `${kind} ${b}`, what: 'It is used as it is.', why: 'Slows or serves the film.', function: 'A pause', gained: 'Pace', lost: 'Texture.', effects: 'None found', preserved_by: 'The light in the first scene', substitute: kind === 'cut' ? 'A single image' : '', book_scenes: [b], entries: [], people: [], refs: [], major: false, alternatives: [] });
export const beatAnswer = (opening = false) => ({ role: opening ? 'opening' : 'progression', day: 'Day 1', elapsed: opening ? '' : 'An hour', cause: 'What came before.', knowledge: 'Nobody learns anything new.', threads: 'The window', compression: '' });
export const visualAnswer = (scene: string) => ({ actions: [`A person sits by the window in ${scene}.`, 'The light moves on.'], setting: 'A bare room with one window', props: ['Chair'], sound: [{ cue: 'Wind', purpose: 'It says that time passes.' }], inner: [{ state: 'Worry', shown: 'The hands do not rest.' }], partners: '', silence: 'What the person waits for', speech: ['Say as little as possible'], refs: [], inventions: ['The hands'] });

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
      return { entries: want.map((m) => ({ section: m[1], title: `Entry for ${m[1]}`, summary: 'Summary.', details: m[2].split('; ').map((label) => ({ label, value: 'Value.' })), basis: 'explicit', refs: [{ pid: first[1], quote: quote(first[2]) }], importance: 'essential', kind: 'fact', uncertainty: '', matters: 'It drives the story.', risk: 'It could be lost.', related: [], interpretations: [], preserve: { what: 'Its function', why: 'The story needs it.', loss: 'Clarity', alternatives: 'An image' } })) };
    }
    case 'brief': return { ...(s.text.includes('This is not a full feature') ? { runtime_min: 1, runtime_max: 5, runtime: 5 } : { runtime_min: 90, runtime_max: 120, runtime: 100 }), runtime_reason: 'Enough story.', audience: 'Adults', genre: 'Drama', tone: 'Serious', fidelity: 'balanced', fidelity_reason: 'It suits it.', boundaries: 'None', scope: 'Modest', essentials: 'The ending', look: 'Muted and worn', risks: 'Interior voice' };
    case 'mandate': return { primary_lens: 'Narrator', points: keysOf(s, 'points').map((key) => point(key, s)) };
    case 'outline': {
      const ids = bookScenes(s);
      const settled = new Set([...(s.text.match(/so (.*?) needs no decision/)?.[1] ?? '').matchAll(/B\d+/g)].map((m) => m[0]));
      const out = ids.length > 4 && !settled.has(ids.at(-1)!) ? [ids.pop()!] : [];
      const must = [...within(s, 'bible').matchAll(/^(E\d+) \[[^\]]*MUST PRESERVE/gm)].map((m) => m[1]);
      return { points: keysOf(s, 'points').map((key, i) => ({ ...point(key, s), entries: i ? [] : must })), decisions: [...ids.map((b) => decision('retain', b)), ...out.map((b) => decision('cut', b))].filter((d) => !settled.has(d.book_scenes[0])) };
    }
    case 'structure': {
      const cut = new Set([...within(s, 'story_outline_and_decision_register').matchAll(/^AD\d+ \[cut[^\]]*\].*? Book scenes: ([^.]*)\./gm)].flatMap((m) => m[1].split(', ')));
      const ids = bookScenes(s).filter((b) => !cut.has(b));
      const target = Number(s.text.match(/Target runtime[^:]*: (\d+)/)![1]);
      const n = Math.min(4, ids.length);
      const size = Math.ceil(ids.length / n);
      const q = Array.from({ length: n }, (_, i) => ids.slice(i * size, (i + 1) * size)).filter((x) => x.length);
      return { structure_note: 'In order.', sequences: q.map((book_scenes, i) => ({ title: `Sequence ${i + 1}`, purpose: 'Advance', turning_point: 'A turn', minutes: target / q.length, book_scenes })) };
    }
    case 'sequence': {
      const ids = [...s.text.split('<book_scenes_for_this_sequence>')[1].matchAll(/^(B\d+) /gm)].map((m) => m[1]);
      const entries = [...s.text.matchAll(/^(E\d+) \[/gm)].map((m) => m[1]);
      const first = s.text.includes('Plan sequence Q1,');
      return { beats: ids.map((b, i) => ({ heading: `INT. ROOM ${b} - DAY`, treatment: 'condensed', what_happens: `What happens in ${b}`, dramatic_purpose: 'Turn', emotional_purpose: 'Feel', experience: 'Unease', gained: 'Focus', characters: ['Narrator'], serves: entries, minutes: Number(s.text.match(/, about ([\d.]+) minutes/)![1]) / ids.length, book_scenes: [b], refs: [], explanation: 'Because.', cost: 'Some detail.', consequences: { continuity: '', pacing: '', character: '', payoffs: '' }, major: i === 0, alternatives: i === 0 ? twoWays : [], beat: beatAnswer(first && i === 0) })) };
    }
    case 'timeline': return { timeline: askedFor(s).map((scene, i) => ({ scene, ...beatAnswer(i === 0) })) };
    case 'treatment': return { treatment: askedFor(s).map((scene) => ({ scene, inner_to_outer: '', looks: '', ...visualAnswer(scene) })) };
    case 'lookbook': return { lookbook: [{ kind: 'setting', name: 'The room', text: 'Bare boards and one window.', scenes: [s.text.match(/^\[(SC\d+)\]$/m)![1]], origin: 'choice', refs: [] }, { kind: 'palette', name: 'Winter light', text: 'Grey and pale blue.', scenes: [], origin: 'choice', refs: [] }] };
    case 'movement': return { movement: askedFor(s).map((scene) => ({ scene, blocking: 'By the window, seated.', entrances: 'Nobody comes or goes.', interactions: 'None. The person is alone.', choreography: '', camera: '', required: ['The chair faces the window.'], optional: ['A hand on the glass.'] })), screenplay_needs: [] };
    case 'draft': {
      const id = s.text.match(/Write (SC\d+) now/)![1];
      const minutes = Number(s.text.match(/Aim for about ([\d.]+)/)![1]);
      const pid = s.text.match(/\[(c\d+\.p\d+)\]/)?.[1];
      const elements = [{ type: 'scene_heading', text: `INT. ROOM ${id} - DAY` }, { type: 'action', text: 'THE NARRATOR, 40, sits by a window & listens.' }];
      for (let i = 0; i < minutes * 6; i++) elements.push({ type: 'action', text: `Beat ${i + 1} of ${id}. The light moves across the floor, slow as water. Something shifts outside and is gone before it can be named or seen at all.` }, { type: 'character', text: 'NARRATOR' }, { type: 'dialogue', text: `I remember it <differently>, "${id}" — or I say I do.` });
      return { elements, source_use: pid ? [{ pid, how: 'basis' }] : [], departures: [], continuity: { time_elapsed: 'a day', changes: [{ subject: 'Narrator', change: `seated in ${id}` }], knowledge: [{ who: 'Narrator', knows: `fact of ${id}` }], planted: [], paid_off: [] }, companion: { shots: ['Wide'], video_prompts: ['A room'], sound: ['Wind'], props: ['Chair'], production: ['Room set'] } };
    }
    case 'study': {
      const f = s.text.match(/\[(c\d+\.p\d+)\] (.*)/)!;
      const r = [{ pid: f[1], quote: quote(f[2]) }];
      const who = roleOf(s);
      return { summary: `The view of ${who}.`, findings: [{ point: `Finding by ${who}`, basis: 'explicit', refs: r, matters: 'It shapes the film.' }], proposals: [{ topic: `Choice of ${who}`, choice: 'Keep it.', reason: 'It carries the story.', refs: r, gained: 'Clarity', lost: 'Little', preserved_by: 'An image', book_scenes: [], significant: false, alternatives: [] }], questions: [] };
    }
    case 'challenge': return { replies: [...s.text.split('<proposals>')[1].matchAll(/^(AP\d+) by/gm)].map((m) => ({ proposal: m[1], stance: 'agree', kind: 'creative', reason: 'It serves the film.', refs: [], alternative: '' })) };
    case 'council': return councilApproval(s);
    case 'mend': return { changes: [], remove: [], answers: [...within(s, 'issues').matchAll(/^(A\d+) \[/gm)].map((m) => ({ issue: m[1], outcome: 'contested-creative', text: 'It is better as it is, for a good reason.', source: [] })) };
    case 'answer': return { answers: [...within(s, 'proposals').matchAll(/^(AP\d+) on/gm)].map((m) => ({ proposal: m[1], outcome: 'keep', choice: 'Keep it.', reason: 'The film needs it.', gained: 'Clarity', lost: 'Little', preserved_by: 'An image' })) };
    case 'resolve': return { gaps: [], readings: [...within(s, 'to_settle').matchAll(/^(I\d+) \[/gm)].map((m) => { const f = anywhere(s); return { id: m[1], reading: `Settled reading of ${m[1]}`, kind: 'interpretation', basis: 'interpretation', holder: '', justification: 'The words show it.', uncertainty: '', alternatives: '', treatment: 'Play it in behavior.', consequential: false, refs: [f] }; }) };
    case 'techniques': return { techniques: [...s.text.matchAll(/^- (opening|time|composite|partner) \(/gm)].map((m) => ({ technique: m[1], decision: 'decline', finding: 'The story does not call for it.', gained: 'Nothing', lost: 'Nothing', effects: 'None', refs: [anywhere(s)], entries: [], book_scenes: [], mergers: [], inventions: [] })) };
    case 'cast': return { characters: s.text.split('Design these people now: ')[1].split('. Give each')[0].split('; ').map((n) => n.replace(/ \(also called.*/, '')).map((name) => ({
      name, role: 'Lead', personality: 'Watchful', background: 'Harbor town', entries: [], source: [], film: ['Age', 'Face', 'Skin', 'Hair', 'Height and build', 'Posture and movement'].map((feature) => ({ feature, value: `${feature} of ${name}`, origin: 'choice', refs: [], why: 'The text is silent.' })),
      approach: 'Plain and worn', palette: ['grey'], signature: 'A long coat', changes: 'None in the supplied text', withhold: [], outfits: [outfitAnswer(name)],
    })) };
    case 'looks': {
      const wants = s.text.split('Give one entry for each of these: ')[1].split('.')[0].split('; ').map((x) => { const [scene, ...n] = x.split(' '); return { scene, character: n.join(' ') }; });
      const of = (n: string) => within(s, 'outfits').match(new RegExp(`^(OF\\d+) ${n},`, 'm'))![1];
      return { outfits: [], looks: wants.map((w) => ({ ...w, outfit: of(w.character), day: 1, strand: 'main', time: 'Day', weather: 'Dry', activity: 'Waiting', entering: [], leaving: [], cleared: [], hair: 'Tied back', carries: '', changes: '', reason: '' })) };
    }
    case 'guide': return { scenes: scenesIn(s).map(({ id, parts }) => ({
      scene: id, goal: 'Show that the person is waiting.', show: [{ text: 'A room with a window.', from: [1] }], actions: parts.filter((x) => x.type === 'action').map((x) => ({ text: `The person waits and looks at the light. This is part ${x.n}.`, from: [x.n] })),
      delivery: parts.flatMap((x, i) => (x.type === 'parenthetical' ? [{ line: Number(parts[i + 1].line), text: 'Speak quietly.' }] : [])), sound: [], editing: [], continuity: [], unclear: [],
    })) };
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
