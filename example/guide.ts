/** The Editor Guide of the example, scene by scene in plain English. Numbers are the parts of the scene that each point restates. See the note at the top of answers.ts about who wrote it. */
import type { Section } from './panel';

/** The first goal of the gate scene. The agent for viewpoint objects to it, and it is corrected. */
export const trapGoal = 'Show the Soldier set a trap for Farquhar.';
const DREAM = 'Farquhar only imagines this scene. Do not hint at it. The viewer should believe that he is really escaping.';

export const guide: Record<string, Section> = {
  SC001: {
    goal: 'Show how Farquhar will be hanged. Do not explain who he is or what he did. The viewer should wonder.',
    show: [['Fast brown water, seen through the gaps in a railroad bridge. The water is far below.', [2]], ['A quiet railroad bridge in Alabama in 1862, with one guard at each end. The guards face away.', [5]], ['A log fort with one brass cannon on the far hill. A company of soldiers stands in line below it. The Lieutenant stands at the end of the line with both hands on his sword.', [6]], ['Farquhar, a well-dressed man of 35 with a kind face. His hands are tied behind his back.', [9]]],
    actions: [
      ['A new rope drops onto the bridge. Hands in army gloves pull it straight and measure it against a man\'s leg.', [3]], ['Loose boards are laid on the bridge. A boot tests one board. The boot moves the board a little and tests it again.', [4]], ['The Captain stands in the middle of the bridge with his arms folded.', [7]], ['The Sergeant puts the rope around Farquhar\'s neck. He gently frees some hair that is caught under it.', [8]], ['The Sergeant lifts Farquhar\'s gold watch chain with one finger. He looks at the Captain.', [10]],
      ['The Captain thinks about the question.', [13]], ['The Sergeant lets go of the chain. He puts the watch back in its pocket and pats it.', [16]], ['Farquhar looks at the cloth. Then he looks at the Sergeant.', [20]], ['The Sergeant folds the cloth and puts it away.', [23]], ['Two soldiers step off their boards and pull the boards away.', [24]], ['Now one long board is left. Farquhar stands on the end that hangs over the water. The Captain stands on the other end.', [25]], ['The Sergeant and the Captain salute. The Captain steps off the board as the Sergeant steps on. The board dips, then becomes level.', [26]], ['Farquhar looks down at his shiny shoes.', [27]],
    ],
    delivery: { 1: 'A plain, polite question. The Sergeant is not cruel.', 2: 'Calm and correct, as if this were a normal rule.', 3: 'The Sergeant speaks quietly to Farquhar. He is offering to cover his eyes.', 4: 'Polite. Leave a short pause between the two parts.' },
    sound: [['River water', 'background', 'At the start of the scene', 'It goes on into the next scene', [2]]],
    editing: ['Let the viewer see the whole board before the Captain steps off. The viewer must understand that only the Sergeant\'s weight holds Farquhar up.', 'Hold on the watch long enough to remember it.'],
    continuity: [['The Lieutenant and the cannon', 'Show them clearly. Both come back later.']],
  },
  SC002: {
    goal: 'Show that time starts to feel slow to Farquhar. Show that he wants to escape, but he never says it.',
    show: [['The river moves very fast.', [2]], ['A pale branch with a fork floats out from under the bridge. It hardly moves, but the water around it is fast.', [3]], ['The watch chain on Farquhar\'s chest shakes a little as he breathes.', [13]]],
    actions: [
      ['Farquhar looks past his shoes at the water.', [2]], ['He watches the branch. He frowns.', [3, 4]], ['He closes his eyes. His lips move as if he is saying three names.', [5]], ['He opens his eyes. The Captain is looking at the trees. Nobody else has heard the sound.', [7]], ['He looks at the fort, the hill and the soldiers. He is looking for the person who makes the sound.', [8]], ['He closes his eyes again and tries to say the names.', [9]], ['He waits for the next sound. His shoulders go up.', [10]], ['The sound comes and his body jumps.', [11]], ['He waits even longer. He looks down at his chest.', [12]], ['He sees that the sound is his own watch.', [14]],
      ['His fingers find the knot behind his back. One thumb goes under the cord.', [15]], ['He looks at the water, then down the river, then at the stones on the bank, then at the trees.', [15]], ['He almost smiles.', [16]], ['The Captain sees this. He waits a moment. Then he nods.', [17]], ['The Sergeant steps off the board.', [18]], ['The empty end of the board flies up.', [19]],
    ],
    sound: [['A loud hit of metal on metal. It is Farquhar\'s watch, but we do not know that at first.', 'effect', 'After he moves his lips', 'After the fourth hit', [6, 8, 11, 14]]],
    editing: ['Make each wait between the metal sounds longer than the last one.', 'Keep the order of his looks: water, river, stones, trees. His escape follows the same order.', 'Cut on the board as it flies up. The next scene is an earlier day.'],
    continuity: [['The pale branch with a fork', 'It must look the same in the last scene.'], ['Farquhar\'s thumb', 'It stays under the cord. We see it again in the last scene.']],
  },
  SC003: {
    goal: trapGoal,
    show: [['A white house and a white path in warm evening light. The gate is open.', [2]], ['Farquhar and Mrs. Farquhar sit on a bench by the gate. He has a newspaper and she is sewing. People work in the fields far behind them. The Farquhars do not look at them.', [3]], ['Isom is fixing the gate. He is one of the people the family holds in slavery.', [4]]],
    actions: [
      ['A Soldier in dusty gray clothes rides up. He takes off his hat to Mrs. Farquhar.', [5]], ['Mrs. Farquhar stands up before Isom can put down his hammer.', [8]], ['She hurries up the path to the house. The Soldier gets off his horse. Isom holds the horse.', [11]], ['Farquhar walks to the gate. He looks at the Soldier\'s uniform. He wishes he had one.', [12]], ['Isom wipes mud off the horse\'s shoulder. Under the mud are the letters U.S.', [17]], ['Isom stops. He looks up. The Soldier is looking right at him.', [18]], ['Both men keep still faces.', [19]], ['Farquhar folds his newspaper two times.', [32]], ['Farquhar is happy with his own joke. He waits for the Soldier to like it too.', [35]], ['The Soldier looks at Mrs. Farquhar, who is coming with a glass of water. He stops to think, or he may only be tired. We cannot tell.', [38]],
      ['Mrs. Farquhar gives the Soldier the water. He drinks all of it, gives back the glass and bows.', [45]], ['The Soldier takes the horse from Isom. For a moment both men hold the leather straps. Then the Soldier gets on the horse, bows to Farquhar, and rides away to the south.', [48]], ['Farquhar laughs. He is looking at the road and not at Isom.', [53]], ['Farquhar turns away from Isom and takes his wife\'s arm. He does not listen.', [58]], ['Mrs. Farquhar laughs, but she does not know why. Farquhar looks at his watch.', [61]], ['Isom looks at the mud on his sleeve. He goes back to work on the gate.', [62]],
    ],
    delivery: { 3: 'Eager. He wants to talk about the war.', 5: 'Plain, like a man giving a report. Pause at the end.', 6: 'Quiet. Say it after a short pause.', 7: 'He tries to sound as if he does not care.', 11: 'He is making a joke about danger. The viewer has already seen him about to be hanged.', 12: 'Light and smiling, but he really wants to know.', 13: 'Slow. Pause at the end.', 14: 'After a short pause. It means the wood would burn very easily.', 15: 'Soft. He is thinking about it.', 18: 'Careful and polite. He is hinting that the horse belongs to the army of the North.', 20: 'This is a warning. Isom cannot say it openly, because that is not safe for him.', 21: 'Excited. He has already decided to go.' },
    sound: [['Insects singing', 'background', 'At the start of the scene', 'At the end of the scene', [2]]],
    editing: ['This scene is on an earlier day. The last scene stopped as the board moved. The next river scene goes on from that moment.', 'Give Isom and the Soldier a quiet moment when they look at each other.', 'Hold on Farquhar as he turns away from Isom\'s warning.'],
    continuity: [['The gate, the path and Mrs. Farquhar with both hands out', 'We see them again near the end.'], ['The watch', 'It ticks at a normal speed here.']],
  },
  SC004: {
    goal: 'Show that the Soldier works for the army of the North. He lied about who he is.',
    show: [['Two train rails in the moonlight.', [2]], ['It is the same horse and the same Soldier.', [3]]],
    actions: [['The Soldier rides next to the rails. His hat hangs on the saddle. He opens his gray jacket. We see a blue shirt.', [3]], ['A rifle points at him from the dark.', [4]], ['A young guard in a blue uniform steps into the light. He lowers his rifle.', [9]], ['The Soldier thinks. He takes off the gray jacket, rolls it up and ties it behind him.', [12]], ['He rides away along the rails toward the lamps on the bridge.', [15]]],
    delivery: { 1: 'Sharp. The guard is nervous.', 2: 'Calm. He has done this many times.', 3: 'Relaxed now. The guard is asking if he found out anything.', 4: 'Flat. He means Farquhar. Do not show if he is sorry or pleased.' },
    sound: [['Horse steps, slow', 'effect', 'At the start of the scene', 'When the guard stops him', [2]]],
    editing: ['It is a few hours after the last scene.', 'Let the blue shirt be the surprise. Do not show it earlier.'],
  },
  SC005: {
    goal: 'Make the viewer believe that the rope broke and that Farquhar is alive.',
    show: [['The board is still going up. Farquhar falls out of the light.', [2]], ['Dark green water. Farquhar sinks with his feet first. The rope hangs from his neck. Its other end is broken.', [5]], ['A small round light, far above him.', [6]]],
    actions: [['The picture goes black.', [3]], ['The light gets smaller. Farquhar watches it calmly.', [6]], ['The light stops getting smaller. It starts to grow.', [7]], ['Farquhar turns his head to look at his hands. They come out of the cord by themselves. They float in front of his face.', [8]], ['His hands pull at the rope. Farquhar shakes his head to tell them no. Air comes out of his mouth.', [9]], ['His hands do not stop. The rope comes off over his head and sinks.', [13]], ['Farquhar needs air. His hands hit the water. The light comes closer very fast.', [14]], ['He comes up out of the water and takes a loud breath.', [15]]],
    delivery: { 1: 'He shouts under water. We can hardly hear the words. He wants his hands to put the rope back.' },
    sound: [['A loud crack', 'effect', 'As he falls', 'At once', [3]], ['A deep roar inside his head', 'effect', 'After the crack', 'When he comes up for air', [4]], ['A big splash', 'effect', 'During the roar', 'When he is under water', [4]]],
    editing: [DREAM, 'We are back at the moment when the board moved.', 'Remember the crack. The same sound comes back at the end of his dream.'],
    continuity: [['The mark on his neck', 'The rope leaves a dark line. Keep it until the end of the dream.']],
  },
  SC006: {
    goal: 'Show how happy Farquhar is to be alive. Then show that the soldiers have seen him.',
    show: [['A bright, very clear morning on the river.', [2]], ['A tree, one leaf, the lines on the leaf, a gray spider, and drops of water on its thread. All of it is much clearer than a man could really see.', [4]], ['The bridge and the men on it look black and much too big.', [8]]],
    actions: [['Farquhar floats with his mouth open and his eyes wide.', [2]], ['He looks at the river bank and sees smaller and smaller things.', [4]], ['A fish swims under his chin.', [5]], ['He laughs.', [6]], ['The water turns him around. Now he sees the bridge.', [7]], ['The Captain shouts, but we hear nothing. He points at Farquhar.', [8]], ['Blue smoke comes from the bridge. The water next to Farquhar\'s face jumps.', [9]], ['Farquhar sees the guard who fired. He sees the rifle, and then the guard\'s eye.', [10]], ['The eye is gray. It looks right at him.', [11]], ['Farquhar stops laughing.', [12]]],
    sound: [['Silence', 'background', 'At the start of the scene', 'When the first small sound comes', [2]], ['Small clear sounds, one at a time: water, one insect, then another', 'effect', 'After the silence', 'When he laughs', [3]], ['The fish moving in the water', 'effect', 'As the fish passes', 'When the fish is gone', [5]], ['A gun shot', 'effect', 'After the water jumps, not before', 'At once', [9]]],
    editing: [DREAM, 'Move closer to the leaf in small steps.'],
  },
  SC007: {
    goal: 'Show danger. Also show that Farquhar enjoys it. He feels like a real soldier.',
    show: [['The line of soldiers on the hill lifts its rifles as one group.', [5, 8]], ['Under the water it is green and quiet.', [15]]],
    actions: [['Farquhar swims.', [2]], ['He looks back at the soldiers.', [5]], ['A hundred rifles point at him. The Lieutenant stays calm.', [8]], ['Farquhar watches the Lieutenant\'s mouth. He takes a big breath and waits for the right moment.', [11]], ['He goes under water before the shots.', [14]], ['Flat, shiny bullets sink slowly around him. One lands in his collar. He takes it out. It is warm. He lets it go.', [15]], ['He comes up farther down the river. Behind him the soldiers load their rifles again.', [16]], ['The cannon fires. Water flies up and falls on him. Trees break on the bank.', [17]], ['He shakes water from his eyes. He looks at the cannon and grins.', [18]], ['The river spins him, slowly at first and then fast. The bridge, trees and sky turn into rings of color.', [19]]],
    delivery: { 1: 'High, clear and calm, almost like singing.', 2: 'The same calm voice.', 3: 'No louder than before.', 4: 'Still calm. That is what makes it scary.' },
    sound: [['The Lieutenant\'s calm voice across the water', 'effect', 'As Farquhar swims', 'When he goes under water, and we hear it again in the spin', [2, 19]], ['The shots, like far thunder', 'effect', 'When he is under water', 'Before he comes up', [15]], ['One loud cannon shot', 'effect', 'After he comes up', 'At once', [17]]],
    editing: [DREAM, 'Hold the spin until we see only color. Then go to the next scene.'],
  },
  SC008: {
    goal: 'Show Farquhar at his happiest. He thinks he is safe.',
    show: [['Farquhar lies face down on small stones, half in the water. A rock hides the river and the bridge.', [2]], ['The trees stand in straight rows, like a garden. The light behind them is pink.', [9]]],
    actions: [['The spinning stops.', [2]], ['Farquhar moves one hand. The skin is scraped. He is happy to see the blood.', [3]], ['He starts to shake. He laughs. Then he cries.', [4]], ['He lifts sand and lets it fall. It shines red and green like jewels. He pours sand on his head and coat. He kisses his hand.', [5]], ['He lies back and listens.', [10]], ['Small branches fall on his face.', [11]], ['He gets up fast, climbs the bank and runs into the trees. The trees close behind him.', [12]]],
    delivery: { 1: 'He talks to the sand. He is full of joy and almost crying.' },
    sound: [['Wind that sounds like one long musical note', 'background', 'When we see the trees', 'When the shots hit the trees', [9]], ['Many small shots hitting the leaves', 'effect', 'While he lies back', 'As he starts to run', [11]]],
    editing: [DREAM, 'Let the quiet moment last. Then break it suddenly with the shots.'],
  },
  SC009: {
    goal: 'Make the viewer feel that something is wrong. Farquhar does not want to see it.',
    show: [['A wide, straight road between very tall black trees. Far away it gets as thin as a point.', [2]], ['No fence, no field, no wheel marks and no dog. Nobody lives here.', [4]], ['Big gold stars that he does not know.', [5]]],
    actions: [['Farquhar walks out of the trees and stops in the middle of the road. His coat is torn and dirty.', [3]], ['He listens.', [4]], ['He looks up for the North Star. He turns all the way around. He cannot find any star he knows.', [5]], ['He tries to close his collar. It is too small now. He feels his neck. It is thick, with a line all around it.', [6]], ['He tries to blink. His eyes stay open. He puts out his tongue. He looks ashamed.', [7]], ['He walks. We hear his shoes. Then we do not hear them. He looks down.', [8]], ['His feet move, but they make no sound.', [9]], ['He looks up and nods politely toward the trees.', [10]], ['He puts his hand on the pocket with his watch.', [11]], ['He waits. Nothing comes.', [12]], ['He smiles and walks faster.', [13]]],
    sound: [['His steps on the road', 'effect', 'When he starts to walk', 'Suddenly, while he is still walking', [8, 9]], ['Many soft voices from the trees. We cannot understand the words.', 'background', 'After his steps go silent', 'When the watch ticks', [10]], ['One tick of the watch, far away', 'effect', 'After the voices', 'At once. There is no second tick', [11, 12]]],
    editing: [DREAM, 'It is night now. In the story he has walked all day.', 'Show each strange thing clearly and calmly. Nobody talks about them. Do not add scary music.', 'After the one tick, let the silence last longer than feels normal.'],
    continuity: [['The watch', 'We never hear it again after this scene.']],
  },
  SC010: {
    goal: 'Give Farquhar everything he wants. Then take it away in one second.',
    show: [['Behind Farquhar there is no road, only bright light.', [3]], ['The same path and house as before. The path is whiter and the house is taller. The fields are empty.', [4]], ['Something pale moves near the door of the house.', [5]]],
    actions: [['The gate opens under Farquhar\'s hand. It makes no sound.', [2]], ['Mrs. Farquhar comes down the steps. She stops on the last step and holds out both hands.', [6]], ['She smiles. She does not look at his neck.', [7]], ['She shakes her head to tell him that he is not late.', [10]], ['He walks to her. Then he runs. He holds out his arms.', [11]], ['Their hands almost touch.', [12]], ['The picture turns white.', [14]], ['There is nothing to see.', [15]]],
    delivery: { 1: 'Simple and tender. It is not a joke.' },
    sound: [['A loud crack, the same as when he fell', 'effect', 'Just before their hands touch', 'At once', [13]], ['Total silence', 'background', 'After the crack', 'When the next scene starts', [15]]],
    editing: [DREAM, 'It is morning now. We do not see how he got here. That is on purpose.', 'Do not let their hands touch.', 'Hold the empty white picture for a moment.'],
    continuity: [['His coat', 'It is whole and clean again. This is not a mistake.'], ['The hands', 'She holds them out as she did with the glass of water.'], ['The gate', 'Isom has fixed it, so it makes no sound.']],
  },
  SC011: {
    goal: 'Show the truth. Farquhar died when the board moved. He imagined his whole escape in that moment.',
    show: [['A normal morning on the river.', [2]], ['Farquhar hangs dead under the bridge. His head leans to one side. His hands are still tied behind him.', [3]], ['One thumb is under the cord.', [4]], ['The pale branch with a fork is on the bright water. It is only a short way from the bridge.', [14]]],
    actions: [['Farquhar\'s body swings gently, a little less each time.', [3]], ['The Sergeant looks down over the edge of the bridge. He counts very quietly. Then he stands up straight.', [5]], ['The Captain unfolds his arms.', [8]], ['The branch turns one time and floats away.', [15]]],
    delivery: { 1: 'A plain report. No feeling.', 2: 'Calm. The work is done.', 3: 'The same high, calm voice as in the river scene.' },
    sound: [['River water and birds', 'background', 'At the start of the scene', 'At the end of the film', [2]], ['The Lieutenant\'s voice from the hill', 'effect', 'After the Captain speaks', 'At the end of his line', [11]]],
    editing: ['This is the same moment as the end of the second scene. Almost no time has passed.', 'Keep the view of the body short. Do not show blood.', 'Stay on the branch long enough for the viewer to understand. Then slowly go to black.'],
    continuity: [['The pale branch with a fork', 'It is the same branch as before. It has moved only about ten yards.'], ['Light and mist', 'They match the first scene.']],
  },
};
