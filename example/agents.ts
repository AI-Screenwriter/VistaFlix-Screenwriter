/** What the six agents found, disputed and approved in the bundled example. See the note at the top of answers.ts about who wrote it. */
import type { Panel, Refs } from './panel';
import { roadRevised, scenes, script } from './scenes';
import { six } from './six';

const r = (...a: string[]): Refs => a.map((x) => { const i = x.indexOf('|'); return { pid: x.slice(0, i), quote: x.slice(i + 1) }; });

const TORCH = 'Farquhar caught at the bridge';
export const agents: Panel = {
  ...six,
  studies: {
    story: {
      summary: 'A man who wants distinction is offered it, takes it, and dies of it. The film lives on one question: will he get home? It has to make us want that while we know what he is.',
      findings: [
        ['He is not caught by bad luck. He is offered the exact temptation he has been waiting for.', 'interpretation', r('c03.p0002|the opportunity for distinction', 'c03.p0010|would burn like tinder'), 'The gate scene is the cause of everything and cannot be shortened to exposition.'],
        ['He owns people, and the book says so in half a sentence.', 'explicit', r('c03.p0002|Being a slave owner'), 'A film that shows his house has to decide what it shows of them.'],
      ],
      proposals: [
        { topic: 'Order of telling', choice: 'Keep the book\'s three parts in the book\'s order, and cut to the gate at the instant the plank tips.', reason: 'The audience waits through the past with a man in mid-air.', refs: r('c02.p0008|The sergeant stepped aside.', 'c04.p0002|fell straight downward through the bridge'), gained: 'Suspense under a quiet scene', lost: 'The cause comes after its effect, which asks for attention.', preserved_by: 'The cut itself', book_scenes: ['B003', 'B005', 'B007'],
          alternatives: [{ title: 'Straight through in time', approach: 'Gate, bridge, escape.', gain: 'Simplest to follow', loss: 'The gate becomes a prologue that nobody has a reason to watch closely.' }],
          replies: { design: 'He is at home in shirtsleeves one evening and bound in his good coat the next time we see him. The clothes tell the order without a caption.', cinema: 'The cut on the plank is the strongest edit in the material.', structure: 'It gives the middle a clock it would not otherwise have.', dialogue: 'We listen harder to a man we have already seen on the plank.', tone: 'It keeps us wondering who he is until we have begun to pity him.' } },
        { topic: 'The man who knows', choice: 'Add Isom, a man the Farquhars hold in slavery, who sees what the rider is and tries to say so.', reason: 'It turns the narrator\'s half sentence into an event, and makes Farquhar\'s blindness the cause of his death.', refs: r('c03.p0002|Being a slave owner', 'c03.p0011|He was a Federal scout.'), gained: 'A warning given and missed', lost: 'A scene for three people gains a fourth who is not in the book.', preserved_by: 'His knowledge is the book\'s own fact about the scout, given to someone who could notice it.', book_scenes: ['B005'],
          alternatives: [{ title: 'Keep the book\'s three people', approach: 'Nobody notices the rider.', gain: 'Nothing is invented', loss: 'The film visits a slave owner\'s home and passes over the people in it.' }],
          replies: { design: 'It asks for work clothes and mud on one sleeve, and the sleeve becomes the evidence.',
            cinema: 'A hand stopping on a horse\'s shoulder is worth a page of irony.', structure: 'It prepares SC004 and gives the scene a second line of tension.',
            dialogue: { stance: 'concern', reason: 'He can only say as much as is safe for him. If he says it plainly the scene is false.' },
            tone: { stance: 'object', kind: 'creative', reason: 'The book lets no one at the gate suspect anything. If a character knows, the audience knows too early, and the narrator\'s flat last line loses its force.', refs: r('c03.p0011|He was a Federal scout.'), alternative: 'Keep three people at the gate, and let the audience learn who the rider is only when he passes the picket.' },
          } },
      ],
    },
    cinema: {
      summary: 'Most of this is already sound and picture. The three things that are only thought are the plan to escape, his vanity, and the slowing of time.',
      findings: [
        ['The book writes out his escape plan and then says it was a flash and not a thought.', 'explicit', r('c02.p0008|have here to be set down in words'), 'A film can give the flash and leave out the words.'],
        ['Time is already breaking on the bridge: the ticking grows slower as it grows louder.', 'explicit', r('c02.p0006|as slow as the tolling of a death knell'), 'It is the first fair clue, and it is a sound.'],
      ],
      proposals: [
        { topic: 'The wish to escape', choice: 'Show it as one glance along a route: hands, water, bank, trees.', reason: 'Spoken aloud, the plan would announce the ending.', refs: r('c02.p0007|If I could free my hands'), gained: 'The audience makes the plan with him', lost: 'The list of steps that a reader can check against part three', preserved_by: 'The escape follows the same order as the glance.', book_scenes: ['B003'],
          alternatives: [{ title: 'His voice', approach: 'He thinks the sentence in voice-over.', gain: 'Exact and close to the book', loss: 'It explains the trick before it is played.' }],
          replies: { design: 'Nothing here for me to object to. His hands and eyes are all it needs.', story: 'His goal is clear without a word.', structure: 'The later scenes must keep the order. I will check them against it.', dialogue: 'A man about to die would not phrase it so well.', tone: 'We share the wish without being told what to expect.' } },
        { topic: 'How little time has passed', choice: 'Let a piece of driftwood pass under him at the start and be ten yards off at the end.', reason: 'The book measures the instant with one sentence. A film needs something the eye can measure.', refs: r('c02.p0006|the piece of drift', 'c04.p0021|swung gently from side to side'), gained: 'The truth is seen and not announced', lost: 'The bluntness of the last line', preserved_by: 'The hanging body is shown first, as plainly as the book states it.', book_scenes: ['B003', 'B017'],
          replies: { design: 'The thumb under the cord can measure it too. I will keep it in the record.', story: 'It answers the dramatic question without a line.', structure: 'Planted in SC002 and paid in SC011. Clean.', dialogue: 'It saves us from anyone saying it.', tone: 'Quiet enough to leave the shock alone.' } },
      ],
    },
    structure: {
      summary: 'Fall, cause, false rescue, truth. The escape has six book scenes that all say "he got away". They have to rise and not repeat.',
      findings: [
        ['The volley and the cannon are two versions of one danger.', 'interpretation', r('c04.p0008|Aim! . . . Fire!', 'c04.p0013|The cannon had taken an hand in the game.'), 'Played apart, they stall the chase.'],
        ['The day in the forest adds distance but no new event.', 'interpretation', r('c04.p0017|The forest seemed interminable'), 'It can be read on his clothes.'],
      ],
      proposals: [
        { topic: 'The volley and the cannon', choice: 'Play them as one rising attack that ends in the whirlpool.', reason: 'One climb is stronger than two.', refs: r('c04.p0013|The cannon had taken an hand in the game.'), gained: 'About a minute, and a clear peak', lost: 'His reasoning about the officer\'s tactics', preserved_by: 'One well-timed dive shows the soldier he wishes he were.', book_scenes: ['B011', 'B012'],
          alternatives: [{ title: 'Two attacks', approach: 'Keep the pause between them, with his thoughts.', gain: 'More of his vanity', loss: 'The chase stops for a man to think.' }],
          replies: { design: 'One passage in the water is one state of his clothes. That helps continuity.', story: 'What matters is that he enjoys it, and that survives.', cinema: 'Voice, dive, metal, cannon, spin. It cuts itself.', dialogue: 'His thoughts there read well and would play badly.', tone: 'The joy in the danger is kept, so I have no objection.' } },
        { topic: TORCH, choice: 'Open with Farquhar seized at the pier with a torch in his hand.', reason: 'The book says that he tried to burn the bridge, and the audience should see the crime before the punishment.', refs: r('c03.p0010|would burn like tinder'), gained: 'Nobody has to ask why he is hanged', lost: 'The mystery of the first scene', preserved_by: 'The formal silence of the hanging follows unchanged.', book_scenes: ['B001', 'B006'],
          alternatives: [{ title: 'Leave it out', approach: 'Trust the driftwood and the notice to explain it.', gain: 'Curiosity', loss: 'Some viewers may ask how he was caught.' }],
          replies: { design: 'I have no view that the passages do not settle.',
            story: { stance: 'object', kind: 'fact', reason: 'The book never says that he tried, or how he was taken. It gives the scout\'s hint about the driftwood and then goes back to the hanging.', refs: r('c03.p0010|would burn like tinder', 'c03.p0011|He was a Federal scout.'), alternative: 'Leave the attempt off screen.' },
            cinema: { stance: 'concern', reason: 'It would spend the best image of the first scene, a man we know nothing about.' }, dialogue: 'I have no view that the passages do not settle.', tone: { stance: 'concern', reason: 'We would judge him before we had met him.' },
          } },
      ],
    },
    dialogue: {
      summary: 'Very little is said, and nearly all of it is manners. The one real conversation is a man fishing for a compliment and being handed a rope.',
      findings: [
        ['Farquhar is pleased with his own phrase.', 'explicit', r('c03.p0009|a civilian and student of hanging', 'c03.p0009|smiling'), 'The joke is his whole character in five words. It must stay.'],
        ['The lieutenant\'s orders are the only music in the book.', 'interpretation', r('c04.p0007|a monotonous singsong'), 'The same voice can close the film.'],
      ],
      proposals: [
        { topic: 'What is said at the gate', choice: 'Keep the exchange nearly line for line, with shorter answers from the Soldier.', reason: 'Farquhar talks and the Soldier lets him.', refs: r('c03.p0009|what could he accomplish?', 'c03.p0010|The soldier reflected.'), gained: 'Two clear voices', lost: 'Some of the formal sentences', preserved_by: 'The "student of hanging" and "like tinder" stay as they are.', book_scenes: ['B005'],
          replies: { design: 'The uniform and his look at it say what the shorter lines leave out.', story: 'Those two lines carry the plot.', cinema: 'The pauses give the camera something to do.', structure: 'It is the longest scene and can afford to be.', tone: 'The charm has to work on us as well as on him.' } },
      ],
    },
    tone: {
      summary: 'We should believe the escape and be ashamed afterwards that we did. That depends on clues that are fair and never pointed at.',
      findings: [
        ['From the moment he falls, everything is too large, too clear or too quiet.', 'explicit', r('c04.p0004|preternaturally keen and alert', 'c04.p0005|their forms gigantic'), 'These are the clues. They have to pass for joy.'],
        ['The tense changes to the present when he reaches home.', 'explicit', r('c04.p0020|for now he sees another scene'), 'The film can lift the picture there in the same way, very slightly.'],
      ],
      proposals: [
        { topic: 'How far to warn the audience', choice: 'Give one clue in every scene of the escape. No character and no music may react to it.', reason: 'The ending should surprise and then seem to have been there all along.', refs: r('c04.p0018|grouped in strange constellations', 'c04.p0019|he could no longer feel the roadway beneath his feet!'), gained: 'A second viewing that works differently', lost: 'Viewers who guess will guess early.', preserved_by: 'He takes each clue for good luck.', book_scenes: ['B009', 'B010', 'B014', 'B015', 'B016'],
          alternatives: [{ title: 'No clues until the road', approach: 'Play the river as straight action.', gain: 'A stronger shock', loss: 'It would cheat, and the book does not.' }],
          replies: { design: 'Neck, eyes and a coat that mends itself can carry three of the clues.', story: 'He misreads the signs here as he did at the gate. It is the same flaw.', cinema: 'Scale, silence and stars. All of it can be filmed.', structure: 'One for each scene keeps them from piling up.', dialogue: 'Then he must not remark on any of them.' } },
      ],
    },
    design: {
      summary: 'The book describes one face, one coat and almost nothing else. Two things matter: the scout must pass for a tired Confederate, and the rope has to leave its marks on a man who thinks he got away.',
      findings: [
        ['Farquhar is described in detail, and as a gentleman.', 'explicit', r('c02.p0004|of his well fitting frock coat', 'c02.p0004|a straight nose, firm mouth, broad forehead'), 'His looks are fixed by the text. Those of everybody else are choices, and have to be called choices.'],
        ['His neck, his eyes and his tongue show what is really happening to him.', 'interpretation', r('c04.p0019|found it horribly swollen', 'c04.p0019|His eyes felt congested; he could no longer close them.'), 'Make-up has to follow the rope from the river on, in stages.'],
      ],
      proposals: [
        { topic: 'The marks of the rope', choice: 'Leave a dark groove round his neck when the noose comes off, let the neck swell on the road, and let nobody mention it. His torn coat is whole again when he reaches home.', reason: 'The body and the coat can say that this is not real while he goes on being happy.', refs: r('c04.p0019|found it horribly swollen', 'c04.p0020|He stands at the gate of his own home.'), gained: 'Three clues that need no line', lost: 'A sharp viewer may guess on the road.', preserved_by: 'The signs of hanging are the book\'s own. Only the coat is added.', book_scenes: ['B008', 'B015', 'B016'],
          alternatives: [{ title: 'No mark until the road', approach: 'His neck looks normal in the river.', gain: 'Harder to guess', loss: 'The swelling would come from nowhere.' }],
          replies: { story: 'He ignores the signs on his own body as he ignored Isom. It is the same man.', cinema: 'A collar that will not close needs no explaining.', structure: 'Planted under water, grown on the road, ignored at home. I will check the order.', dialogue: 'Mrs. Farquhar must not look at it, and must not say so.', tone: 'Good, as long as it is seen and never pointed at.' } },
      ],
    },
  },
  rulings: {
    'Open with Farquhar seized': { ruling: 'withdrawn', confidence: 0.97, reason: 'I was wrong about the text. The scout says that the driftwood would burn, and the next thing we learn is that he was a Federal scout. No passage shows or reports an attempt or an arrest. The reader works it out.', refs: r('c03.p0010|It is now dry and would burn like tinder.', 'c03.p0011|He was a Federal scout.') },
  },
  reviews: {
    V001: {
      story: {
        summary: 'The chain from vanity to noose is clear and nobody states it. What is lost is his shame at not serving, which rests on one look at a uniform.',
        notes: ['Every book scene is accounted for. The history told by the narrator is the one real cut.', 'He wants distinction, then life, then home. Each can be seen.', 'The notice, the driftwood and the rope connect without a scene to explain them.', 'Nothing in the past contradicts the bridge.', 'The run up the white walk earns its cut.', 'Three movements, and the shortest is the last.', 'I believe everyone at the gate.', 'We learn who he is after we have begun to care, as in the book.', 'The one thing I cannot see is why he is not in uniform.', 'Eleven scenes, all complete.', 'He looks like the man he wants to be, which is the point.'],
        issues: [{ area: 'motivation', severity: 'note', title: 'Why he is not in uniform', scenes: ['SC003'], quotes: [['SC003', 'He is looking at the uniform the way another man looks at a horse he could not afford.']], source: r('c03.p0002|he chafed under the inglorious restraint'), problem: 'The book says that something kept him out of the army and that it galled him. The scene gives only the envy.', effect: 'Some viewers will take him for a shirker.', correction: 'A half-line about having been refused, begun and dropped.' }],
      },
      cinema: {
        summary: 'It trusts the picture almost everywhere. Then, on the night road, it stops trusting it.',
        notes: ['The images come from the page: gnats, spider, metal, stars.', 'His wish is a glance, and it reads.', 'The order of the glance is the order of the escape.', 'The noose, the cuffs and the neck can be followed.', '!The road is the loneliest place in the film until he starts to talk.', 'The escape will play longer than it reads.', '!The speech on the road says what three images have just shown.', 'We are with him from the first frame under water.', 'Nearly all of it can be photographed or heard.', 'Sound cues are clear on the page.', 'The collar on the road is the best costume moment in the film.'],
        issues: [{ area: 'filmability', severity: 'major', title: 'The road is explained as well as shown', scenes: ['SC009'], quotes: [['SC009', 'I must get home to my wife and children.']], source: r('c04.p0018|The thought of his wife and children urged him on.'), problem: 'The swollen neck, the open eyes and the silent boots already tell us. Then he tells us.', effect: 'The dread goes out of the scene, and with it the last chance to doubt what we see.', correction: 'Take the speech out and keep the hand on the watch.', affected: ['SC010'] }],
      },
      structure: {
        summary: 'The cut on the plank holds the whole film up, and it holds. Setups are paid in the order they are planted. I have one caution for the crew.',
        notes: ['The combined scenes keep the events of both halves.', 'Each act follows from the one before it.', 'Hint, notice, hanging. The gap between them is the book\'s own.', 'He falls at dawn into full daylight. It belongs to the dream and should be marked as meant.', 'The peak of joy comes just before the shot that ends it.', 'The attack rises once. The gate is the only long scene.', 'Orders and answers keep the pace.', 'The past is entered and left cleanly.', 'The falls and the whirlpool need planning, not rewriting.', 'Headings, cues and scene ids are in order.', 'Coat, neck and hand can be followed through the escape.'],
        issues: [{ area: 'continuity', severity: 'note', title: 'The light jumps from dawn to day', scenes: ['SC005'], quotes: [['SC005', 'FARQUHAR drops out of the light.']], problem: 'The plank tips at dawn and he falls into daylight.', effect: 'It is a fair clue, but a crew may correct it as a mistake.', correction: 'Say in the production notes that it is meant.' }],
      },
      dialogue: {
        summary: 'The gate is very good. Farquhar enjoys his own phrases and the Soldier lets him. The only false speech in the script is made to nobody.',
        notes: ['The lines that matter are the book\'s own.', '!A man who will not admit fear would not list his hopes aloud.', 'Isom says exactly as much as is safe for him, and it is enough.', 'Nobody knows a thing too soon.', 'What is not said at the gate does the harm.', 'Exchanges end early, which is right.', '!One speech tells the audience what it has just seen.', 'The soldiers\' courtesy is colder than cruelty would be.', 'All of it can be spoken.', 'Parentheticals are few and useful.', 'His uniform envy is played with a look.'],
        issues: [{ area: 'dialogue', severity: 'major', title: 'He explains himself to an empty road', scenes: ['SC009'], quotes: [['SC009', 'I must get home to my wife and children.']], problem: 'He says where he is going, why, and that he has won. There is no one there and we know all three.', effect: 'It asks for sympathy at the moment when we should be uneasy.', correction: 'Cut it. If he must make a sound, let it be a laugh.', affected: ['SC010'] }],
      },
      tone: {
        summary: 'We want him to get away, and that is the achievement. The clues are fair. I still think the gate shows its hand a little early, but that was decided, and it is well carried out.',
        notes: ['The irony of the narrator lives in the soldiers\' manners.', 'He is likable and wrong, both at once.', 'Joy leads him on as vanity did before.', 'Every break in continuity belongs to the dream.', 'Dread, unease, delight, joy, nothing.', 'The quiet scenes sit between the loud ones.', 'I would lose the talk on the road, and leave that to the dialogue editor\'s judgment.', 'We never leave him once he falls, until the film leaves him for good.', 'Scale and silence do the work of the prose.', 'Complete.', 'The scout passes for what he says he is until SC004.'],
        issues: [{ area: 'viewpoint', severity: 'minor', title: 'The brand spends SC004 early', scenes: ['SC003', 'SC004'], quotes: [['SC003', 'Got the letters on his shoulder.'], ['SC004', 'The shirt under it is blue.']], problem: 'By the time he opens the jacket we have been told who he is.', effect: 'SC004 confirms where it could shock.', correction: 'Show the mud coming away and not the letters.' }],
      },
      design: {
        summary: 'Clothes and make-up tell the truth a little before the story does. One thing is simply a mistake: he is hanged in polished shoes and walks the road in boots.',
        notes: ['His looks are the book\'s.', 'He dresses for the man he hopes to be.', 'Nothing in the clothes breaks the chain.', '!His shoes turn into boots on the road.', 'The neck is what stays with me.', 'No change of clothes slows it down.', 'Isom\'s "letters on his shoulder" needs no more than the mud on his sleeve.', 'The blue shirt stays hidden until SC004.', 'All of it can be made, worn and repeated for retakes.', 'Every person in a scene has a wardrobe record.', '!Everything persists except the shoes.'],
        issues: [{ area: 'appearance', severity: 'major', title: 'His shoes become boots', scenes: ['SC009'], quotes: [['SC001', 'They are very well polished.'], ['SC009', 'His boots strike the road.']], problem: 'He is hanged in polished shoes, which SC001 makes us look at, and on the road he is wearing boots.', effect: 'We listen to his feet in this very moment. The real clue there is the silence, and a wrong shoe would be a false one.', correction: 'Call them shoes on the road.' }],
      },
    },
    V002: {
      story: { summary: 'The silence on the road helps the spine. He no longer pleads for us to be on his side, so we choose it. My one reservation about the uniform stays.', notes: ['Unchanged, and sound.', 'He is still going home, and now it can only be seen.', 'The road follows from the forest and leads to the gate.', 'The hand on the watch links the road to the bridge.', 'Stronger. The smile before the gate is worse for being silent.', 'The road is shorter and loses nothing.', 'No one now explains the plot.', 'We know as much as he does, and suspect more.', 'My note on the uniform remains.', 'Eleven scenes, all complete.', 'Unchanged, and right.'] },
      cinema: { summary: 'The road now does it alone: a collar that will not close, shoes without sound, stars in the wrong places. I would shoot this.', solved: 'The speech is gone. The collar, the silent steps and the hand on the watch carry the scene.', notes: ['The images are the book\'s.', 'His hope is one smile.', 'The clues follow each other without comment.', 'Neck and collar match SC001 and SC010.', 'The road frightens because he is not frightened.', 'Leave room for the silence in the edit.', 'Nothing is said that is already seen.', 'Close on him throughout.', 'Every beat can be photographed or heard.', 'Clear on the page.', 'Collar, neck and feet are all clear in the picture.'] },
      structure: { summary: 'The change is contained. The homecoming does not refer to the lost speech, the watch still leads from the bridge to the road to the gate, and the length is unaffected.', notes: ['No event was lost with the speech.', 'His goal is still clear at the start of SC010.', 'Checked SC009 into SC010: nothing depends on the cut lines.', 'The watch is heard in SC002 and SC009 and has stopped by SC010.', 'The quiet before the gate makes the joy louder.', 'The third movement now rises without a pause.', 'No gap was left where the speech was.', 'Dream and day are kept apart by the white cut.', 'Ready to be planned.', 'Format checks pass.', 'Neck and coat agree from SC005 to SC010.'] },
      dialogue: { summary: 'He says nothing on the road, which is the best line he has. "I\'m late" is a little neat, and I would let the actor decide on the day.', solved: 'He no longer speaks on the road at all.', notes: ['The book\'s lines survive.', 'He keeps his fear to himself, as he would.', 'Isom\'s warning still lands and still fails.', 'No one knows too much.', 'The first words after the silence are to his wife.', 'Well placed.', 'Spare and distinct throughout.', 'The manners stay cold.', 'Speakable.', 'In order.', 'Nobody remarks on his neck. Good.'], issues: [{ area: 'dialogue', severity: 'note', title: '"I\'m late" is close to clever', scenes: ['SC010'], quotes: [['SC010', 'I\'m late.']], problem: 'It answers the watch a little neatly.', effect: 'Some viewers will hear the writer.', correction: 'Try it on the day with and without.' }] },
      tone: { summary: 'The unease is back on the road, and nobody on screen notices it. That is the book. My reservation about the brand stays on record and is not a reason to hold the script.', notes: ['Faithful in effect where it departs in event.', 'We like him, and we know better.', 'Joy misleads him to the last.', 'Breaks in continuity still belong to the dream.', 'The last two scenes earn their quiet.', 'Well judged.', 'Silence was the right answer.', 'We stay with him until the white.', 'The picture carries it.', 'Complete.', 'She does not look at his neck, and that is chilling enough.'] },
      design: { summary: 'The shoes are the same shoes now, so the only strange thing about his feet is that they make no sound. The coat that is whole again in SC010 is a clue on purpose, and I have it on record as one.', solved: 'He walks the road in the shoes he was hanged in.', notes: ['As in the book, where the book speaks.', 'His good coat still says who he thinks he is.', 'Cause and effect can be read on his neck.', 'Shoes, neck, coat and hand agree in every scene.', 'The healed coat is quietly terrible.', 'Nothing to add.', 'Nobody explains a costume.', 'Nothing is shown too early.', 'Neck make-up in two stages, one clean coat and one torn. It can be done.', 'Every person in a scene has a record.', 'Shoes, coat, neck and hands can be followed from the plank to the last image.'] },
    },
  },
  fixes: { SC009: { note: 'The speech is gone. He says nothing on the road, and his hand stays on the watch. He wears the shoes he was hanged in.', elements: script(roadRevised), continuity: scenes.SC009.continuity } },
};
