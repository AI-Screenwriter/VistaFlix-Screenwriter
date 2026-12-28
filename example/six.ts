/**
 * What the unified six-agent edition adds to the bundled example: settled readings, what must survive, character
 * designs, wardrobe, craft techniques, and how each agent judged each stage. See the note at the top of answers.ts
 * about who wrote it.
 */
import type { More, Opinion, Panel, Refs, Settled } from './panel';
import { guideSection, lookRow } from './panel';
import { chainCouncil, chainObjections, roadMended } from './chain';
import { guide, trapGoal } from './guide';

const r = (...a: string[]): Refs => a.map((x) => { const i = x.indexOf('|'); return { pid: x.slice(0, i), quote: x.slice(i + 1) }; });
const F = 'Peyton Farquhar';
const S = 'Gray-clad soldier';

// ---------- Interpretation ----------

export const settled: Record<string, Settled> = {
  I001: ['interpretation', 'Let the soldiers be correct and courteous while they prepare a killing.', 'A sentence that boasts of fairness in who may be hanged is praise only on its surface.'],
  I002: ['interpretation', 'Use silence and posture. No line of dialogue should state the joke.', 'The passage goes on to call silence and stillness forms of politeness.'],
  I003: ['interpretation', 'Show the rope close enough to see its fibers.', 'Hemp was the usual rope fiber, and the sentence is about his neck.'],
  I004: ['interpretation', 'Let the driftwood hold still on fast water before the plank tips.', 'The same sentence pair calls the water racing and the stream sluggish.'],
  I005: ['interpretation', 'Carry it in sound alone, with each gap longer than the last.', 'The passage names the watch only after describing what it does to him.'],
  I006: ['interpretation', 'Show the wish as a glance along a route. Never say it aloud.', 'Hands, noose, dive, swim, woods and home come back in that order in the third part.'],
  I007: ['interpretation', 'Play him as likable and vain at once.', 'The praise has a condition attached, and the condition is that he need not serve.', 'How far the narrator dislikes him is a matter of ear.'],
  I008: ['interpretation', 'Show the people held in slavery. Do not explain them.', 'Her own hands are worth remarking on only if other hands usually do it.'],
  I009: ['statement', 'Keep the words as they are and let him enjoy them.', 'He says it smiling, and the reader has already seen the rope.', 'Whether he hears the danger in it himself.', F],
  I011: ['statement', 'Commit to what he believes, and never claim more than he sees and hears.', 'The last sentence gives his broken neck as fact, so the belief was false.', '', F],
  I012: ['interpretation', 'Play the hands as strangers. He watches them with interest.', 'He looks on as if at a juggler, and objects to what the hands do.'],
  I013: ['ambiguity', 'Let the first impossible detail pass as joy. Nobody on screen, and no music, may point at it.', 'The narrator supplies a bodily cause, and the ending undoes it. A first reading and a second one differ here on purpose.', 'How early an audience will suspect. The book lets each reader find the moment.'],
  I014: ['interpretation', 'One close view of the eye, held for a moment too long.', 'He remembers having read about gray eyes, so the detail may come from him.'],
  I015: ['interpretation', 'Make the road calm and exact, not a nightmare.', 'The comparison is to a drawing lesson, and the stars are arranged as if with a purpose.'],
  I016: ['interpretation', 'Show the signs on his body and let nobody remark on them.', 'Each sign is one of hanging, and the last sentence describes the body they belong to.'],
  I017: ['interpretation', 'Cut from the road to the gate without any travel.', 'The narrator says "perhaps", and the last sentence rules out both explanations.'],
  I018: ['interpretation', 'Rhyme the two offers in performance: he leans toward the rider as he later runs toward his wife.', 'In both parts he is given exactly what he wants to be true.', 'The book does not state a judgment of him.'],
};

// ---------- Story bible ----------

const NE = 'Not established in the book.';
export const more: Record<string, More> = {
  'A false rescue told in good faith': { matters: 'It is the whole design of the story.', risk: 'The clues have to be placed in every scene of the escape, and played down in each.', related: ['The escape is not happening', 'The rope'], interpretations: ['I011', 'I013'], keep: ['The audience believes in the escape, and could have known better.', 'The last image has force only if we wanted it to be false.', 'A twist that surprises and means nothing.', 'Another kind of false comfort, as long as every sign is in plain view.'] },
  'Dry, courteous irony': { matters: 'It keeps the reader from taking either side.', risk: 'Actors have to play it straight.', related: ['Captain', 'Sergeant'], interpretations: ['I001', 'I002'] },
  'Time pulled out of shape': { matters: 'It makes a long escape inside one instant believable.', risk: 'It needs a sound designer from the start.', related: ['The watch'], interpretations: ['I004', 'I005'], keep: ['Time slows for him before the drop, and the audience can notice it.', 'It prepares the ending fairly.', 'The ending would come from nowhere.', 'Sound, water or light. It need not be the watch and the driftwood.'] },
  'The story a man tells himself': { matters: 'It joins the gate to the escape.', risk: 'Said aloud, it becomes a lesson.', related: [F, 'The gate'], interpretations: ['I007', 'I018'], keep: ['He is given twice what he wants to believe.', 'It is why the story is more than a trick.', 'He becomes an unlucky man.', 'Any two offers that he accepts for the same reason.'] },
  'A man escapes his own hanging': { matters: 'It is the question the audience carries.', risk: 'If they stop asking, the third part is only running.', interpretations: ['I006'], keep: ['We ask whether he will get home.', 'Every scene of the escape depends on it.', 'The chase loses its pull.', 'None that keeps the story.'] },
  'The gate': { matters: 'It causes the hanging.', risk: 'It can look like mere explanation.', related: [S, F], interpretations: ['I009', 'I010'], keep: ['He takes a stranger\'s hint because it flatters him.', 'It makes him the author of his own death.', 'The hanging would have no cause.', 'A letter or an overheard talk could carry the hint, but not his pleasure in it.'] },
  'The plank': { matters: 'It is the instant in which everything after it happens.', risk: 'If the audience does not understand the plank, it misses the moment.', related: ['Sergeant', 'The bridge'], keep: ['One man\'s weight holds another man up, and then he steps away.', 'It is the cause of death and the hinge of the film.', 'The drop would be an event without a hand in it.', 'None as clear.'] },
  'The embrace': { matters: 'It ends the dream at its best moment.', risk: 'A hint of sweetness would spoil it.', related: ['Mrs. Farquhar', 'The rope'], keep: ['He is about to touch her when the blow comes.', 'The wish has to be complete before it is taken.', 'The end would hurt less.', 'Another homecoming cut off at the same point.'] },
  [F]: { matters: 'The story is his, and so is the mistake.', risk: 'He fights to keep people enslaved. He must not become a hero by being hanged.', related: ['Mrs. Farquhar', S], interpretations: ['I007', 'I009', 'I018'], keep: ['He is kind to look at, vain, and devoted to his family, all at once.', 'We have to want his escape and be uneasy about it.', 'A villain or a martyr. Either one ends the story early.', 'None. He is the story.'], appearance: 'About thirty-five. Straight nose, firm mouth, broad forehead. Long dark hair combed back to the collar. A moustache and pointed beard. Large dark gray eyes with a kindly look. A well-fitting frock coat, in a planter\'s style.' },
  [S]: { matters: 'He brings the hint, and he is not what he looks like.', risk: 'If he looks sly, the reveal is lost.', related: ['The visitor\'s side'], interpretations: ['I010'], keep: ['He passes for a tired friend until he turns north.', 'The reveal rewrites the talk at the gate.', 'The gate becomes chance.', 'Any proof of his side that comes after he leaves.'], appearance: 'In gray and dusty from the road. Face, age and build: ' + NE },
  'Mrs. Farquhar': { matters: 'She is where he is going.', risk: 'She can turn into a picture. At the gate she should be a person.', related: [F, 'The embrace'], interpretations: ['I008'], appearance: 'White hands. A look "fresh and cool and sweet" on the steps. Everything else: ' + NE },
  Captain: { matters: 'He makes the killing orderly.', risk: 'An actor may want to show feeling.', related: ['Dry, courteous irony'], interpretations: ['I002'], appearance: 'The uniform of his rank, armed. Folded arms. Everything else: ' + NE },
  Sergeant: { matters: 'His one step ends a life.', risk: 'He must not be made cruel.', related: ['The plank'], appearance: NE },
  'Farquhar\'s children': { kind: 'not-established', matters: 'He thinks of them before he drops.', risk: 'A film that shows them has to invent them.', related: [F], appearance: NE },
  'The evening at the gate': { matters: 'It starts the chain.', risk: 'The gap of time before the hanging is not given.', related: ['The attempt'], uncertainty: 'How many days pass before the hanging.', keep: ['It comes before the hanging and is shown after the plank moves.', 'The order of telling makes us wait.', 'Suspense under the talk.', 'Told in order, as the plan\'s alternative describes.'] },
  'The attempt': { matters: 'It is the crime he hangs for.', risk: 'A film may feel it has to show it.', related: ['The gate', 'The hanging'], uncertainty: 'What he did, and how he was taken. The book goes from the hint to the hanging.' },
  'The hanging': { matters: 'It frames everything.', risk: 'It must be short and without relish.', related: ['The plank', 'The rope'], keep: ['The hanging starts the film and its result ends it.', 'The frame is what shows how little time went by.', 'The ending would need a line to explain it.', 'None.'] },
  'The visitor\'s side': { matters: 'It turns a friendly talk into a sentence of death.', risk: 'Hinting too early spends it.', related: [S], interpretations: ['I010'], keep: ['We learn it, and Farquhar never does.', 'We know more than he does from then on.', 'The irony goes.', 'Any clear image of his true side.'] },
  'The escape is not happening': { matters: 'It is the secret of the film.', risk: 'Too few clues cheat. Too many tell.', related: ['A false rescue told in good faith'], interpretations: ['I011', 'I013', 'I016'], keep: ['The signs are all there and nobody points at them.', 'The audience must be able to look back and find them.', 'A cheat.', 'Other signs, if they are as plain and as quiet.'] },
  'After the gate': { matters: 'It gives the audience its one advantage.', risk: 'The camera must not hint that Farquhar suspects.', related: ['The visitor\'s side'], keep: ['We know that he was deceived and he does not.', 'It colors all that follows.', 'Our unease about him.', 'None.'] },
  'During the escape': { matters: 'Nobody is ahead of anybody.', risk: 'A knowing camera would give it away.', related: ['The escape is not happening'], interpretations: ['I011'], keep: ['We believe what he believes.', 'The end has to happen to us as well.', 'We would watch him from outside.', 'None.'] },
  'The rope': { matters: 'It is what the story was always about to say.', risk: 'Lingering on the body would turn it into horror.', related: ['The hanging', 'The embrace'], interpretations: ['I016', 'I017'], keep: ['He is under the bridge and never left it.', 'It changes the meaning of everything since the plank.', 'The story.', 'None.'] },
  'The posted order': { kind: 'secondhand', uncertainty: 'We have only the soldier\'s word for the notice.', matters: 'He knows the price before he goes.', risk: 'It is told quickly and can be missed.', related: ['The gate'], keep: ['He hears that anyone who meddles will be hanged.', 'Without it he is a victim of surprise.', 'His own share in his death.', 'A notice seen on a post.'] },
  'The bridge': { matters: 'It is the first and the last place.', risk: 'Its layout has to be understood in one look.', related: ['The plank'], keep: ['We know the height, the plank and the water before he falls.', 'The fall has to be clear.', 'Confusion at the main moment.', 'None.'] },
  'The watch': { matters: 'It is time running out, heard from inside.', risk: 'Heard before it is seen, it is only a noise.', related: ['Time pulled out of shape'], interpretations: ['I005'], keep: ['We find out late that the hammering is his own watch.', 'It is the first sign that his senses have come loose.', 'The clue that is easiest to feel.', 'Another small sound that grows as it slows.'] },
  'Gold light': { matters: 'It is what his mind makes for him.', risk: 'It can turn into prettiness.', interpretations: ['I015'] },
};

// ---------- Craft techniques ----------

const techniques = [
  { technique: 'opening', decision: 'use', finding: 'Open on the hanging, which is the central disruption, and hold back who he is and what he did. The event that sets it off, the hint at the gate, comes second in the telling, as in the book.', gained: 'A question in the first image and no need for explanation.', lost: 'We meet the cause after the effect, and must trust the film for a few minutes.', effects: 'The gate plays under suspense. No outfit or later payoff is disturbed.', refs: r('c02.p0002|A rope closely encircled his neck.', 'c03.p0010|It is now dry and would burn like tinder.'), entries: [], book_scenes: ['B001', 'B005'], mergers: [], inventions: [] },
  { technique: 'time', decision: 'decline', finding: 'The story already does the reverse: it stretches one instant. The time between the gate and the hanging is not given, and naming it would answer a question nobody asks.', gained: 'Nothing that the cut on the plank does not give already.', lost: 'The story\'s own play with time would be blurred.', effects: 'None, because it is left as it is.', refs: r('c02.p0006|The intervals of silence grew progressively longer', 'c04.p0021|Peyton Farquhar was dead'), entries: [], book_scenes: ['B003'], mergers: [], inventions: [] },
  { technique: 'composite', decision: 'decline', finding: 'There are few people and each does one thing. The captain gives the sign and the sergeant steps away. One man doing both would lose the order passed down in silence.', gained: 'One role fewer.', lost: 'The chain of command, which is the irony of the scene.', effects: 'None, because nobody is combined.', refs: r('c02.p0008|the captain nodded to the sergeant'), entries: [], book_scenes: ['B003'], mergers: [], inventions: [] },
  { technique: 'partner', decision: 'use', finding: 'Give Farquhar someone at the gate who could save him: Isom, whom the family holds in slavery, sees the brand on the horse. Use the watch as the object that carries time from the bridge to the road to the gate.', gained: 'His blindness becomes something he does, and slowed time can be heard.', lost: 'A scene for three people gains a fourth who is not in the book.', effects: 'Isom needs work clothes with mud on one sleeve. The watch has to be seen in SC001 before it is heard.', refs: r('c03.p0002|Being a slave owner', 'c02.p0006|What he heard was the ticking of his watch.'), entries: [], book_scenes: ['B003', 'B005'], mergers: [], inventions: ['Isom, and everything he says and sees', 'The Federal brand on the horse', 'The sergeant asking about the watch'] },
];

// ---------- Character design ----------

type D = [feature: string, value: string, why: string, ...refs: string[]];
const src = (x: D) => ({ feature: x[0], value: x[1], origin: 'source', why: x[2], refs: r(...x.slice(3)) });
const film = (x: D) => ({ feature: x[0], value: x[1], origin: x[2].startsWith('As in the book') ? 'source' : x.length > 3 ? 'interpretation' : 'choice', why: x[2], refs: r(...x.slice(3)) });
const wear = (name: string, garments: [string, string][], palette: string[], footwear: string, accessories: string, grooming: string, why: string, ...refs: string[]) =>
  ({ name, garments: garments.map(([piece, description]) => ({ piece, description })), palette, footwear, accessories, grooming, why, origin: refs.length ? 'interpretation' : 'choice', refs: r(...refs) });
const person = (role: string, personality: string, background: string, source: D[], looks: D[], approach: string, palette: string[], signature: string, changes: string, outfits: object[], withhold: { what: string; until: string }[] = []) =>
  ({ role, personality, background, entries: [], source: source.map(src), film: looks.map(film), approach, palette, signature, changes, withhold, outfits });
const silent = 'The book is silent.';
const GROOVE = 'Dark groove round the neck';
const WRISTS = 'Wrists tied behind him';
const NOOSE = 'Noose round the neck';

const cast: Panel['cast'] = {
  [F]: person('Protagonist', 'Gracious, vain, restless.', 'A well-to-do planter who holds people in slavery and wishes he were a soldier.',
    [['Age', 'About thirty-five', 'Stated', 'c02.p0004|apparently about thirty-five years of age'], ['Face', 'Straight nose, firm mouth, broad forehead', 'Stated', 'c02.p0004|a straight nose, firm mouth, broad forehead'], ['Hair', 'Long and dark, combed straight back to the collar', 'Stated', 'c02.p0004|dark hair was combed straight back'], ['Eyes and brows', 'Large, dark gray, kindly', 'Stated', 'c02.p0004|his eyes were large and dark gray'], ['Grooming and makeup', 'A moustache and pointed beard, no whiskers', 'Stated', 'c02.p0004|but no whiskers']],
    [['Age', '35', 'As in the book', 'c02.p0004|apparently about thirty-five years of age'], ['Face', 'Open and regular: straight nose, firm mouth, broad forehead', 'As in the book', 'c02.p0004|a straight nose, firm mouth, broad forehead'], ['Skin', 'Fair, lightly tanned, smooth', 'He owns fields and does not work in them.'], ['Hair', 'Dark, to the collar, combed straight back', 'As in the book', 'c02.p0004|dark hair was combed straight back'], ['Height and build', 'Tall, slim, soft in the hands', 'He looks the part of a soldier and has never done the work.'], ['Posture and movement', 'Upright, as if somebody were painting him', 'His idea of himself shows in how he stands.'], ['Eyes and brows', 'Large, dark gray, kind', 'As in the book', 'c02.p0004|his eyes were large and dark gray'], ['Distinguishing marks', 'A dark groove round the neck, from SC005 on', 'The rope leaves it. It is a clue nobody mentions.'], ['Grooming and makeup', 'Moustache and pointed beard, freshly trimmed', 'As in the book', 'c02.p0004|but no whiskers']],
    'He owns good clothes and wears them as a costume for the man he wants to be.', ['deep blue', 'cream', 'gold'], 'The frock coat, the pointed beard and the gold watch chain', 'His body changes in the dream as the rope does its work.',
    [
      wear('Evening at home', [['Shirt', 'White linen, sleeves rolled once'], ['Waistcoat', 'Cream silk, buttoned, with the watch pocket'], ['Trousers', 'Dark wool, well cut']], ['cream', 'white', 'deep blue'], 'Black leather shoes, polished', 'Gold watch and chain', 'Combed and neat', 'A warm evening on his own bench, with nobody to impress until a uniform arrives.'),
      wear('Good frock coat', [['Frock coat', 'Dark blue wool, well fitting, worn to the knee'], ['Waistcoat', 'Cream silk, the same one as at home'], ['Shirt', 'White linen with a soft collar'], ['Trousers', 'Dark wool, the same ones as at home']], ['deep blue', 'cream', 'gold'], 'Black leather shoes, very well polished', 'Gold watch and chain', 'Combed straight back, beard trimmed', 'He dressed as a gentleman for the thing he hoped to be remembered for.', 'c02.p0004|of his well fitting frock coat'),
    ]),
  [S]: person('The one who sets events going', 'Patient, exact, unreadable.', 'A Federal scout who can pass for a tired Confederate horseman.',
    [],
    [['Age', '30', silent], ['Face', 'Plain, narrow, easy to forget', 'A scout lives by not being remembered.'], ['Skin', 'Sunburned, road dust in the lines', 'He has ridden a long way.', 'c03.p0003|a gray-clad soldier rode up to the gate'], ['Hair', 'Sandy, flat from the hat', silent], ['Height and build', 'Middling, wiry', silent], ['Posture and movement', 'Tired on the surface, exact underneath', 'His body tells the truth a little sooner than his words.'], ['Voice and delivery', 'Low, even, no waste', 'He gives numbers and distances.', 'c03.p0008|Only a picket post half a mile out']],
    'One disguise, worn hard. What is under it is the reveal.', ['gray', 'dust', 'blue underneath'], 'The gray jacket and the hat he takes off to a lady', 'He takes the disguise off on the railroad.',
    [wear('Gray disguise', [['Shell jacket', 'Confederate gray wool, dusty, worn at the elbows'], ['Shirt', 'Federal issue, blue'], ['Trousers', 'Faded, no stripe'], ['Hat', 'Gray felt, sweat-stained']], ['gray', 'dust', 'blue'], 'Cavalry boots, scuffed', 'Belt, canteen', 'Unshaven for three days', 'He crosses lines for a living, and he keeps his own shirt on because he means to go home.', 'c03.p0003|a gray-clad soldier rode up to the gate')],
    [{ what: 'blue shirt', until: 'SC004' }]),
  'Mrs. Farquhar': person('What he is trying to reach', 'Warm, proud, quick to serve a uniform.', 'Mistress of a house run by people she does not look at.',
    [['Skin', 'White hands', 'Stated', 'c03.p0003|with her own white hands']],
    [['Age', '30', silent], ['Face', 'Round, bright, quick to smile', 'The dream keeps only the smile, so the gate has to show it first.', 'c04.p0020|with a smile of ineffable joy'], ['Skin', 'Fair, with unmarked hands', 'As in the book', 'c03.p0003|with her own white hands'], ['Hair', 'Light brown, pinned up, one strand loose at the gate', 'At home it is real. In the dream no strand is loose.'], ['Height and build', 'Small and quick', silent], ['Posture and movement', 'Leans forward when she is pleased', 'We see it with the glass and again on the steps.']],
    'One good pale dress. The second time it is too perfect.', ['ivory', 'pale green'], 'The pale dress and both hands held out', 'In the dream she has no crease and no loose hair.',
    [wear('Pale house dress', [['Day dress', 'Ivory cotton, long sleeves, small pale green print, creased from sitting'], ['Collar', 'White, hand-worked']], ['ivory', 'pale green'], 'Light indoor shoes', 'Thimble at the gate, wedding ring', 'Hair pinned up', 'A warm evening of sewing at home.')]),
  Captain: person('The face of military order', 'Correct and distant.', 'A regular officer who has done this before.',
    [['Posture and movement', 'Folded arms, silent', 'Stated', 'c02.p0003|The captain stood with folded arms, silent']],
    [['Age', '40', silent], ['Face', 'Long, closed, clean', silent], ['Skin', 'Weathered', 'Long service outdoors.'], ['Hair', 'Dark, graying at the sides, short', silent], ['Height and build', 'Tall and spare', silent], ['Posture and movement', 'Arms folded, nothing wasted', 'As in the book', 'c02.p0003|The captain stood with folded arms, silent']],
    'The cleanest uniform on the bridge.', ['dark blue', 'brass'], 'Folded arms and a clean sash', 'None in the text.',
    [wear('Captain\'s uniform', [['Frock coat', 'Federal dark blue, single row of brass buttons, captain\'s shoulder straps'], ['Sash', 'Crimson, tied low'], ['Trousers', 'Sky blue with a dark stripe'], ['Hat', 'Black felt officer\'s hat']], ['dark blue', 'crimson', 'brass'], 'Black boots, clean', 'Holstered pistol, white gloves', 'Shaved that morning', 'He dresses properly for a formal duty.', 'c02.p0002|in the uniform of his rank, armed')]),
  Sergeant: person('The hand that does it', 'Unhurried, thorough, almost kind.', 'Perhaps a deputy sheriff before the war, as the narrator guesses.',
    [],
    [['Age', '45', silent], ['Face', 'Heavy, creased, patient', silent], ['Skin', 'Ruddy', silent], ['Hair', 'Gray, cropped under the cap', silent], ['Height and build', 'Broad and solid', 'His weight holds the plank, so we should feel it.'], ['Posture and movement', 'Slow and sure, feet flat', 'He has done this in other clothes.', 'c02.p0002|directed by a sergeant who in civil life may have been a deputy sheriff']],
    'A uniform that has settled round him like work clothes.', ['dark blue', 'worn brown'], 'His bulk and his careful hands', 'None in the text.',
    [wear('Sergeant\'s uniform', [['Sack coat', 'Federal dark blue, three stripes, faded at the shoulders'], ['Trousers', 'Sky blue, bagged at the knee'], ['Cap', 'Forage cap, brim bent']], ['dark blue', 'sky blue'], 'Army shoes, dusty', 'Leather gloves, a folded white cloth in his pocket', 'Mustache, not trimmed', 'Daily service. He keeps it clean and no more than that.')]),
  Lieutenant: person('The voice of the order to fire', 'Young, level, exact.', 'A junior officer proud of his voice.',
    [['Voice and delivery', 'A deliberate, drawling chant', 'Stated', 'c04.p0007|that deliberate, drawling, aspirated chant']],
    [['Age', '25', silent], ['Face', 'Smooth and solemn', silent], ['Skin', 'Pale', silent], ['Hair', 'Fair, neatly parted', 'It sets him apart from the captain at a distance.'], ['Height and build', 'Slight', silent], ['Posture and movement', 'Both hands on the sword hilt, still', 'As in the book', 'c02.p0003|the point of his sword upon the ground'], ['Voice and delivery', 'High, clear, almost sung', 'As in the book', 'c04.p0007|that deliberate, drawling, aspirated chant']],
    'New clothes on a new officer.', ['dark blue', 'brass'], 'The sword held point down', 'None in the text.',
    [wear('Lieutenant\'s uniform', [['Frock coat', 'Federal dark blue, nearly new, lieutenant\'s shoulder straps'], ['Trousers', 'Sky blue, pressed'], ['Cap', 'Officer\'s forage cap']], ['dark blue', 'brass'], 'Black boots, bright', 'Officer\'s sword', 'Clean-shaven', 'He has not had the coat long.')]),
  Sentinels: person('The guards who look away', 'Blank by duty.', 'Private soldiers of the Federal army.',
    [['Eyes and brows', 'One of them has a gray eye', 'Seen by Farquhar in the escape', 'c04.p0006|it was a gray eye']],
    [['Age', 'Early twenties', silent], ['Face', 'Young and shut', silent], ['Skin', 'Sunburned', 'Weeks of outdoor duty.'], ['Hair', 'Fair, under the cap', 'The script gives the marksman fair lashes.'], ['Height and build', 'Alike in height, so that they read as a pair', 'The book compares them to statues.', 'c02.p0003|might have been statues to adorn the bridge'], ['Posture and movement', 'Rifle upright at the left shoulder, back straight', 'As in the book', 'c02.p0002|vertical in front of the left shoulder'], ['Eyes and brows', 'The nearer one has gray eyes', 'As in the book', 'c04.p0006|it was a gray eye']],
    'The common soldier\'s uniform. The two privates and the company wear the same.', ['dark blue', 'sky blue'], 'Two still backs', 'None in the text.',
    [wear('Private\'s uniform', [['Sack coat', 'Federal dark blue, four brass buttons'], ['Trousers', 'Sky blue wool'], ['Cap', 'Forage cap']], ['dark blue', 'sky blue'], 'Army shoes', 'Rifle, belt, cartridge box', 'Regulation', 'Issued, and worn as ordered.')]),
  Isom: person('The man who knows', 'Watchful, careful, dry.', 'Held in slavery by the Farquhars. He is not in the book.', [],
    [['Age', '55', 'He has outlived several masters\' certainties.'], ['Face', 'Lined, still, hard to read', 'He keeps his thoughts to himself because he has to.'], ['Skin', 'Dark brown, weathered', 'A Black man who has worked outdoors all his life.'], ['Hair', 'Close-cropped, gray', 'It shows his years.'], ['Height and build', 'Lean and strong', 'He does heavy work.'], ['Posture and movement', 'Economical. He stops completely when he thinks.', 'His stopping is the warning the audience can see.']],
    'Work clothes, mended by a careful hand. Never picturesque.', ['undyed cotton', 'earth brown'], 'The mud on his sleeve', 'His right sleeve is muddy after he wipes the horse.',
    [wear('Work clothes', [['Shirt', 'Undyed heavy cotton, patched at the elbow'], ['Trousers', 'Brown homespun, held with cord']], ['undyed cotton', 'brown'], 'Rough leather shoes, resoled', 'Hammer', 'Plain and clean', 'Issued cloth, mended over years, on a man who works with tools.')]),
  Picket: person('The guard who shows the scout\'s side', 'Nervous, then easy.', 'A young private on night duty.', [],
    [['Age', '19', 'The script says so.'], ['Face', 'Soft, still a boy\'s', silent], ['Skin', 'Freckled', silent], ['Hair', 'Red-brown', 'He can be told from the sentinels.'], ['Height and build', 'Long and thin', silent], ['Posture and movement', 'Stiff until he hears the voice he knows', 'It tells us the rider is expected.']],
    'The same uniform as the sentinels, a size too large.', ['dark blue', 'sky blue'], 'The uniform that does not fit yet', 'None in the text.',
    [wear('Picket\'s uniform', [['Sack coat', 'Federal dark blue, sleeves too long'], ['Trousers', 'Sky blue wool'], ['Cap', 'Forage cap']], ['dark blue', 'sky blue'], 'Army shoes', 'Rifle, blanket roll', 'Regulation', 'Night duty in the open.')]),
};

const DAWN = { day: 2, time: 'Dawn', weather: 'Cool, light mist' };
const DREAM = { strand: 'the escape', day: 2 };
const army = (outfit: string, activity: string, hair: string, carries: string) => ({ ...DAWN, outfit, activity, hair, carries });
const soldierAtGate = { outfit: 'Gray disguise', day: 1, time: 'Evening', weather: 'Warm and dry', activity: 'Asking for water and talking', hair: 'Flat from the hat', carries: 'Hat in his hand, jacket open at the collar over the shirt', leaving: [] };
const looks: Panel['looks'] = {
  SC001: {
    [F]: { ...DAWN, outfit: 'Good frock coat', activity: 'Standing to be hanged', entering: [WRISTS], leaving: [NOOSE, WRISTS], hair: 'Combed back, one lock freed from the rope', carries: 'Gold watch and chain in the waistcoat', changes: 'He is a prisoner now.', reason: 'It is a later day. He put on his good coat before he went to the bridge.' },
    Captain: army('Captain\'s uniform', 'Overseeing', 'Neat', 'Pistol in its holster'), Sergeant: army('Sergeant\'s uniform', 'Setting the noose', 'Under the cap', 'Folded white cloth'),
    Lieutenant: army('Lieutenant\'s uniform', 'Standing with the company', 'Neat', 'Sword, point down'), Sentinels: army('Private\'s uniform', 'Guarding both ends', 'Under the cap', 'Rifles upright'),
  },
  SC002: {
    [F]: { ...DAWN, outfit: 'Good frock coat', activity: 'Waiting on the plank', entering: [NOOSE, WRISTS], leaving: [NOOSE, WRISTS, 'One thumb under the cord'], hair: 'Combed back', carries: 'Gold watch and chain in the waistcoat' },
    Captain: army('Captain\'s uniform', 'Waiting, then nodding', 'Neat', 'Pistol in its holster'), Sergeant: army('Sergeant\'s uniform', 'Standing on the plank', 'Under the cap', 'Folded white cloth'),
  },
  SC003: {
    [F]: { outfit: 'Evening at home', day: 1, time: 'Evening', weather: 'Warm and dry', activity: 'Reading, then talking at the gate', hair: 'Combed back', carries: 'Newspaper, gold watch and chain' },
    [S]: { ...soldierAtGate },
    'Mrs. Farquhar': { outfit: 'Pale house dress', day: 1, time: 'Evening', weather: 'Warm and dry', activity: 'Sewing, then serving water', hair: 'Pinned up, one strand loose', carries: 'Sewing, then a glass of water' },
    Isom: { outfit: 'Work clothes', day: 1, time: 'Evening', weather: 'Warm and dry', activity: 'Mending a hinge, holding the horse', leaving: ['Mud on the right sleeve'], hair: 'Close-cropped', carries: 'Hammer' },
  },
  SC004: {
    [S]: { outfit: 'Gray disguise', day: 1, time: 'Night', weather: 'Clear, moonlit', activity: 'Riding north', leaving: ['Gray jacket off, tied behind the saddle'], hair: 'Bare-headed', carries: 'Hat on the saddle horn, blue shirt now plain to see', changes: 'He takes the disguise off.' },
    Picket: { outfit: 'Picket\'s uniform', day: 1, time: 'Night', weather: 'Clear, moonlit', activity: 'Standing guard', hair: 'Under the cap', carries: 'Rifle' },
  },
  SC005: { [F]: { ...DREAM, outfit: 'Good frock coat', time: 'Day', weather: 'Under water', activity: 'Sinking, then fighting up', entering: [NOOSE, WRISTS], leaving: [GROOVE, 'Clothes soaked'], hair: 'Loose in the water', carries: 'Gold watch and chain', changes: 'Hands free and noose gone.' } },
  SC006: {
    [F]: { ...DREAM, outfit: 'Good frock coat', time: 'Day', weather: 'Bright', activity: 'Floating', entering: [GROOVE, 'Clothes soaked'], leaving: [GROOVE, 'Clothes soaked'], hair: 'Wet, flat', carries: 'Gold watch and chain' },
    Captain: { ...DREAM, outfit: 'Captain\'s uniform', time: 'Day', weather: 'Bright', activity: 'Shouting without a sound', hair: 'In shadow', carries: 'Nothing we can make out' },
    Sentinels: { ...DREAM, outfit: 'Private\'s uniform', time: 'Day', weather: 'Bright', activity: 'Aiming', hair: 'Fair lashes', carries: 'Rifle' },
  },
  SC007: {
    [F]: { ...DREAM, outfit: 'Good frock coat', time: 'Day', weather: 'Bright', activity: 'Swimming and diving', entering: [GROOVE, 'Clothes soaked'], leaving: [GROOVE, 'Clothes soaked'], hair: 'Wet, flat', carries: 'Gold watch and chain' },
    Lieutenant: { ...DREAM, outfit: 'Lieutenant\'s uniform', time: 'Day', weather: 'Bright', activity: 'Giving orders', hair: 'Neat', carries: 'Sword' },
  },
  SC008: { [F]: { ...DREAM, outfit: 'Good frock coat', time: 'Day', weather: 'Bright', activity: 'Lying on the gravel, then running', entering: [GROOVE, 'Clothes soaked', 'Right hand scraped', 'Coat torn'], leaving: [GROOVE, 'Clothes soaked', 'Right hand scraped', 'Coat torn', 'Sand in his hair'], hair: 'Wet, full of sand', carries: 'Gold watch and chain', changes: 'The whirlpool has torn the coat and scraped his hand.' } },
  SC009: { [F]: { ...DREAM, outfit: 'Good frock coat', time: 'Night', weather: 'Cold and still', activity: 'Walking', entering: [GROOVE, 'Right hand scraped', 'Coat torn', 'Dried mud on his clothes'], leaving: [GROOVE, 'Right hand scraped', 'Coat torn', 'Dried mud on his clothes', 'Neck swollen', 'Eyes will not close'], cleared: [{ mark: 'Clothes soaked', how: 'A day of walking has dried them' }, { mark: 'Sand in his hair', how: 'It has fallen out on the way' }], hair: 'Dry and tangled', carries: 'Gold watch and chain', changes: 'His body shows the first plain signs of the rope.' } },
  SC010: {
    [F]: { ...DREAM, day: 3, outfit: 'Good frock coat', time: 'Morning', weather: 'Very bright', activity: 'Running to her', entering: [GROOVE, 'Neck swollen', 'Eyes will not close'], leaving: [GROOVE, 'Neck swollen', 'Eyes will not close'], cleared: [{ mark: 'Coat torn', how: 'No cause is given. The dream has made it whole, and it is a clue on purpose' }, { mark: 'Dried mud on his clothes', how: 'Gone in the same way' }, { mark: 'Right hand scraped', how: 'Gone in the same way' }], hair: 'Combed back again', carries: 'Gold watch and chain, silent', changes: 'He looks as he did on the evening he left, except for his neck.' },
    'Mrs. Farquhar': { ...DREAM, day: 3, outfit: 'Pale house dress', time: 'Morning', weather: 'Very bright', activity: 'Waiting on the last step', hair: 'Pinned up, nothing loose', carries: 'Nothing. Both hands are held out', changes: 'The dress has no crease.' },
  },
  SC011: {
    [F]: { ...DAWN, outfit: 'Good frock coat', activity: 'Hanging, dead', entering: [NOOSE, WRISTS, 'One thumb under the cord'], leaving: [NOOSE, WRISTS, 'One thumb under the cord'], hair: 'As in SC002', carries: 'Gold watch and chain' },
    Captain: army('Captain\'s uniform', 'Dismissing the company', 'Neat', 'Pistol in its holster'), Sergeant: army('Sergeant\'s uniform', 'Looking down', 'Under the cap', 'Folded white cloth'),
  },
};

// ---------- How each agent judged each stage ----------

const o = (summary: string, notes: Record<string, string>, verdicts: Record<string, string> = {}, again?: string): Opinion => ({ summary, notes, verdicts, ...(again ? { again } : {}) });

export const six: Pick<Panel, 'answers' | 'techniques' | 'cast' | 'looks' | 'guide' | 'council' | 'objections' | 'mends'> = {
  answers: {
    'The man who knows': { outcome: 'revise', choice: 'Add Isom, a man the Farquhars hold in slavery. He sees the brand and says only what is safe for him to say, and Farquhar does not hear it.', reason: 'The objection is right that nobody at the gate may expose the rider. Isom does not. He says one careful sentence, and the scene goes on as in the book. The audience gains a doubt and not an answer.', gained: 'A warning given and missed', lost: 'A scene for three people gains a fourth who is not in the book.', preserved_by: 'Farquhar learns nothing, as in the book, and the picket scene still settles who the rider is.' },
  },
  techniques, cast, looks, guide,
  council: {
    ...chainCouncil,
    reading: {
      story: o('The readings add up to one man who is flattered to death twice. The open question about the scout is left open, which is right.', { evidence: 'I went back to the passages behind I006, I010 and I018. Each supports what is said and no more.', specialty: 'The spine is there: a wish, an offer, a false grant of the wish.' }, { I010: 'The book calls him a scout and never says he set a trap. The user\'s decision keeps both.', I018: 'It is a theme and is called an interpretation.' }),
      cinema: o('Nearly all of these readings already have a form that can be seen or heard. I would not add to them.', { meaning: 'The road, the stars and the watch are read as images and not as puzzles.' }, { I005: 'A sound can do all of this.' }),
      structure: o('The wish in the second part and the order of the escape match step by step. That is the hinge of any plan.', { evidence: 'Checked I004 and I006 against the last sentence.' }, { I006: 'The order is the same in both places.' }),
      dialogue: o('The jokes are read as jokes. The "student of hanging" is recorded as something he says about himself, not as a fact about him.', { meaning: 'Irony in I001 and I007 is dry in the text and dry here.', voice: 'I009 names who says it.' }, { I009: 'His own words, and his own pleasure in them.' }),
      tone: o('What he believes and what is true are kept apart throughout. That is the thing most likely to go wrong, and it has not.', { voice: '"He knew that the rope had broken" is recorded as his belief.', ambiguity: 'How early we may suspect is left open, with a treatment.' }, { I011: 'A belief told as fact, and called a belief.', I013: 'Left open, as it should be.' }),
      design: o('The signs of hanging on his body are recorded as such. They will have to be followed scene by scene.', { specialty: 'I016 lists what has to appear on his neck, eyes and feet.' }, { I016: 'All four signs can be seen on an actor.' }),
    },
    bible: {
      story: o('It would let me rebuild the story without the book. The gap between the gate and the hanging is named as a gap.', { complete: 'The attempt on the bridge and the children are marked as not established or not told.', preservation: 'The plank and the gate say what has to survive and what else could carry it.' }, { 'The gate': 'The cause of everything, and called an interpretation where it is one.' }),
      cinema: o('Places and objects are tied to what they do. The watch is the most useful entry here.', { preservation: 'The watch allows for another sound, which is fair.' }, { 'The watch': 'It says that we have to find out late.' }),
      structure: o('Every secret has its reveal and its planting. The order of telling is kept apart from the order of events.', { contradictions: 'I compared the chronology with the knowledge entries. They agree.' }, { 'The hanging': 'Begun in the first part, ended in the last line. Correct.' }),
      dialogue: o('The voices can be told apart from the entries alone. The posted order is rightly recorded as something we hear from the soldier.', { kinds: 'The notice is secondhand, and marked so.' }, { 'The posted order': 'We never see it. We are told.' }),
      tone: o('It keeps hold of the discomfort: we want him to live, and the book will not let us forget what he is.', { support: 'The irony entries quote the lines they rest on.' }, { 'During the escape': 'Reader and man believe the same false thing. This is the heart of it.' }),
      design: o('The book describes one face and almost nothing else. The entries say so, which leaves the rest to us as choices.', { complete: 'Appearance is given where the text gives it, and called not established everywhere else.' }, { [F]: 'His looks are quoted from the text.' }),
    },
    plan: {
      story: o('The spine is whole. The one real invention, Isom, is named as one and pays for himself.', { omissions: 'The narrator\'s history is the one real cut. Its work is done at the gate, except for why he is not in uniform, and that loss is stated.', costs: 'SC003 has two real alternatives.' }, { SC003: 'The warning is the best addition. It turns his blindness into an act.', CT3: 'Few people, each with one task. Nothing to combine.' }),
      cinema: o('The wish as a glance and the driftwood as a clock are what make this a film.', { filmable: 'Each thought in the book has a form here: a glance, a sound, a hand, a collar.' }, { SC002: 'The glance carries the plan without a word.', CT4: 'The watch and Isom both do something. Neither explains.' }),
      structure: o('Three movements, one cut in time, and it is placed on the plank. The escape rises once and does not repeat itself.', { causality: 'Hint, order, hanging. The missing step is the book\'s own.', whole: 'The cuts take about two minutes from the chase and nothing from the spine.' }, { SHAPE: 'The jump back is where the tension can carry it.', CT1: 'The disruption is the first image.', CT2: 'Shortening time would work against a story that stretches it.' }),
      dialogue: o('The gate keeps its lines. The rest is nearly silent, which suits soldiers.', { techniques: 'Isom may not explain, and the plan says so.' }, { SC003: 'He says what is safe, and no more. That is right for him and for the scene.' }),
      tone: o('I objected to someone at the gate knowing. The revised version answers me: nobody is exposed there, and the last word stays with the picket.', { ambiguity: 'The scout is playable both ways.', experience: 'We believe the escape, and could have known better.' }, { SC003: 'My objection is met. We gain a doubt and not an answer.' }),
      design: o('Everything asked of clothes and make-up can be done. The neck and the coat need a careful record through the escape.', { looks: 'The watch must be seen in SC001. The neck changes from SC005 on. The coat is torn in SC008 and whole in SC010, on purpose.' }, { SC009: 'The collar that will not close is the best use of clothes in the film.' }),
    },
    design: {
      story: o('Each of them looks like the part they play in his story, and he looks like the part he would like to play.', { identity: 'Captain, lieutenant and sergeant differ in age, build and hair.' }, { [F]: 'Good clothes on a man who dresses for a role.' }),
      cinema: o('The signatures can be read from a distance: folded arms, a sword held point down, a gold chain.', { wardrobe: 'Nothing here needs a close view except the chain and the sleeve.' }),
      structure: o('The marks run without a break in both strands. The coat that heals itself in SC010 is recorded as meant.', { continuity: 'I followed neck, coat, hand and wrists from SC001 to SC011.' }),
      dialogue: o('The clothes say who has power and who has to be careful. Nobody needs a line for it.', { labels: 'Isom and the picket are choices for the film, and marked so.' }, { Isom: 'Mended, clean, never picturesque. That is right.' }),
      tone: o('The gate has a hole in it. If the blue shirt shows at the soldier\'s collar, the audience knows before it should.', { user: 'The brief asks for no prettified plantation, and Isom\'s clothes keep to that.' }, {}, 'The jacket is closed now and he is a tired horseman again. The reveal is back where it belongs.'),
      design: o('The book gives us Farquhar and little more. The other designs are choices, made to be told apart and to last through the film.', { source: 'His nose, forehead, hair, beard and eyes are taken from the text word by word.', wardrobe: 'Two outfits for him, one for everybody else. Nobody changes without a reason.' }, { 'Good frock coat': 'The one garment the book describes.' }),
    },
    guide: {
      story: o('Someone who has never read the script would know what each scene is for.', { order: 'The jump back in time is stated at SC003 and the return at SC005.' }, { 'EG-SC002': 'It says what he wants and that he never says it.' }),
      cinema: o('Each step is something that can be seen or heard. I found nothing that asks an editor to interpret.', { show: 'I read each action as an instruction. All of them can be carried out.' }),
      structure: o('The order is clear, and so is which scenes are not real.', { order: 'SC005 to SC010 say that they are imagined and that the viewer must not know it yet.', same: 'I compared each action with its parts in the scene. None is missing.' }),
      dialogue: o('The delivery notes explain what is under the lines and leave it under them.', { delivery: 'Isom\'s last line is explained as a warning he cannot say openly.' }, { 'EG-SC010': 'It keeps the line simple and does not make a joke of it.' }),
      tone: o('Most of it keeps the unease in plain words. One goal does not: it decides something the film leaves open.', { plain: 'Short sentences, and still not childish.' }, {}, 'The goal of the gate scene now says that we do not know what the soldier intends, and that this is on purpose.'),
      design: o('Outfits and marks are named the same way in every scene.', { carry: 'The neck, the coat, the chain and the thumb can be followed through the guide alone.' }, { 'EG-SC009': 'It says what is wrong with his neck and that nobody mentions it.' }),
    },
  },
  objections: [
    ...chainObjections,
    { artifact: 'design', agent: 'tone', while: 'jacket open at the collar over the shirt', to: [`SC003 ${S} wears`], check: 'reveals', area: 'viewpoint', severity: 'major', title: 'The soldier\'s collar gives him away', source: r('c03.p0011|He was a Federal scout.'), problem: 'With the jacket open, his Federal shirt can be seen at the gate. The book tells us who he is only after he has ridden off.', effect: 'The audience would know before Isom does, and SC004 would have nothing left to show.', correction: 'Button the jacket to the throat in SC003.', solved: 'The jacket is closed at the gate and opens in SC004.' },
    { artifact: 'guide', agent: 'tone', while: trapGoal, to: ['EG-SC003'], check: 'delivery', area: 'viewpoint', severity: 'major', title: 'The guide decides what the soldier wants', source: r('c03.p0011|He was a Federal scout.'), problem: 'The goal says that he sets a trap. The scene leaves that open, and you asked for it to stay open.', effect: 'An editor would cut to his face as if he were lying in wait.', correction: 'Say that we cannot tell whether he means to trap Farquhar, and that this is on purpose.', solved: 'The goal now leaves it open and says so.' },
  ],
  mends: {
    treatment: { text: 'The rope is taken out of the sound. What is left are the signs he can notice himself.', changes: () => [{ id: 'SC009', inner_to_outer: 'The symptoms are seen on his body and heard as missing sound.', looks: 'The neck has swollen past the collar. The eyes stay open. Coat torn, mud dried.', ...roadMended }] },
    design: { text: 'The jacket is buttoned to the throat at the gate. It opens on the railroad.', changes: (id) => [{ id: id(`SC003 ${S} wears`), character: [], outfit: [], lookbook: [], movement: [], look: [lookRow('SC003', S, { ...soldierAtGate, carries: 'Hat in his hand, jacket buttoned to the throat' }, id('"Gray disguise"'))] }] },
    guide: { text: 'The goal no longer decides what he intends. It says that the scene leaves it open.', changes: () => [{ id: 'EG-SC003', ...guideSection({ ...guide.SC003, goal: 'Show why Farquhar goes to the bridge. A stranger tells him how it is guarded, and he likes what he hears. We do not learn if the Soldier wants to trap him. That is left open on purpose.' }) }] },
  },
};
