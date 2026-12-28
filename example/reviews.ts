/** The critical reviews of the example screenplay. See the note at the top of answers.ts about who wrote them. */
const f = (severity: string, title: string, scenes: string[], problem: string, impact: string, evidence: [string, string][], correction: string, affected: string[] = []) =>
  ({ severity, title, scenes, problem, impact, evidence: evidence.map(([scene, quote]) => ({ scene, quote })), correction, affected });

/** `first` is the review of the first draft; `again` is the review after the correction. */
export const reviews = (pass: 'first' | 'again'): Record<string, { summary: string; findings: object[] }> => ({
  fidelity: {
    summary: 'The order of telling, the plank, the watch, the gate and the ending all stand. The loss is Farquhar\'s shame at not serving, which now rests on one look at a uniform.',
    findings: [f('minor', 'Why he is not in uniform is never touched', ['SC003'], 'The book says he chafed at being kept out of the army. The scene shows that he envies the uniform, but not that something keeps him from wearing one.', 'Some viewers will take him for a coward or a shirker, which is simpler than the book.', [['SC003', 'He is looking at the uniform the way another man looks at a horse he could not afford.']], 'One half-line from Farquhar, begun and not finished, about having been refused.')],
  },
  character: {
    summary: 'Farquhar, the Soldier and Isom are distinct and each wants something. Mrs. Farquhar is close to a device.',
    findings: [f('minor', 'Mrs. Farquhar has no thought of her own', ['SC003', 'SC010'], 'She fetches water, laughs without knowing why, and later stands on a step. The second use of her is meant to be an ideal. The first should be a person.', 'The embrace would hurt more if we had met her.', [['SC003', 'She laughs, not knowing at what.']], 'Let her notice something at the gate that he does not, such as how tired the Soldier is not.', ['SC010'])],
  },
  logic: {
    summary: 'Cause and effect hold. The film leaves out the attempt on the bridge, as the book does, and trusts the driftwood to explain it.',
    findings: [f('note', 'How he was caught is left open', ['SC001', 'SC003'], 'Nothing shows Farquhar reaching the bridge or being taken. An attentive viewer can join the driftwood to the noose. A distracted one may ask.', 'A moment of doubt, no more.', [['SC003', 'It\'d go up like tinder.']], 'None needed. If early viewers are lost, put an unlit torch among the army\'s things in SC001.')],
  },
  continuity: {
    summary: 'Hands, noose, neck, coat and watch can be followed from scene to scene. Every break in continuity belongs to the dream.',
    findings: [f('note', 'The light jumps from dawn to full day', ['SC002', 'SC005'], 'The plank tips at dawn and he falls into daylight.', 'It works as an early clue, but a crew may take it for a mistake and correct it.', [['SC005', 'FARQUHAR drops out of the light.']], 'Say in the production notes that the jump is meant.')],
  },
  payoffs: {
    summary: 'Watch, driftwood, thumb, gate and outstretched hands are planted and paid. One reveal is spent too early.',
    findings: [f('minor', 'The brand gives away the picket scene', ['SC003', 'SC004'], 'By the time the Soldier opens his jacket in SC004, the brand and Isom\'s last line have already told us who he is.', 'SC004 confirms where the book shocks.', [['SC003', 'Got the letters on his shoulder.'], ['SC004', 'The shirt under it is blue.']], 'Let the mud come away without showing the letters, and keep Isom\'s line. SC004 can then show the brand and the shirt together.', ['SC004'])],
  },
  emotion: {
    summary: 'Dread, unease, exhilaration and joy follow each other without repeating, and the last two scenes earn their quiet.',
    findings: [],
  },
  pacing: {
    summary: 'Tight throughout. The gate is the longest scene and the only one with much talk, which suits its place between two passages of almost none.',
    findings: [f('note', 'The escape may play longer than it reads', ['SC005', 'SC006', 'SC008'], 'Short lines of action describe images that want time. A page here is likely to run more than a minute.', 'The film could pass its target length by two or three minutes.', [['SC006', 'One by one, small sounds']], 'Time these scenes from storyboards before you lock the schedule.')],
  },
  filmability: {
    summary: 'Nearly everything can be seen or heard. A few lines are written for a reader.',
    findings: [f('minor', 'Lines only a reader can enjoy', ['SC001', 'SC003', 'SC008'], 'Comparisons such as this one state an attitude that an actor cannot play directly.', 'Harmless on the page, no help on set.', [['SC001', 'He might be waiting for a train.'], ['SC008', 'He has nowhere to be.']], 'Keep them in a reading draft. Trim them from the shooting script.')],
  },
  dialogue: pass === 'first' ? {
    summary: 'Spare and distinct at the bridge and the gate. The one speech on the night road is false.',
    findings: [
      f('major', 'He explains himself aloud on the empty road', ['SC009'], 'Farquhar tells nobody where he is going, why, and that he has won. We know all three.', 'It breaks the quiet that the scene depends on, and it asks for sympathy instead of letting us worry.', [['SC009', 'I must get home to my wife and children.']], 'Cut the speech. The collar, the silent steps and the hand on the watch say it.', ['SC010']),
      f('note', '"I\'m late" is close to clever', ['SC010'], 'It answers the watch a little neatly.', 'Some viewers will hear the writer.', [['SC010', 'I\'m late.']], 'Try it on the day with and without the line.'),
    ],
  } : {
    summary: 'Spare and distinct. The night road is now silent and better for it. One line near the end is a little neat.',
    findings: [f('note', '"I\'m late" is close to clever', ['SC010'], 'It answers the watch a little neatly.', 'Some viewers will hear the writer.', [['SC010', 'I\'m late.']], 'Try it on the day with and without the line.')],
  },
});
