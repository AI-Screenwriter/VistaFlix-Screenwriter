/** The scenes of the example screenplay. See the note at the top of answers.ts about who wrote them. */
import type { ScriptElement } from '../src/shared/types';

/**
 * Compact notation: "# " heading, "@" character cue, "(" parenthetical, '"' dialogue, "> " transition, anything
 * else is action.
 */
export const script = (t: string): ScriptElement[] => t.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  if (l.startsWith('# ')) return { type: 'scene_heading', text: l.slice(2) };
  if (l.startsWith('@')) return { type: 'character', text: l.slice(1) };
  if (l.startsWith('(')) return { type: 'parenthetical', text: l };
  if (l.startsWith('"')) return { type: 'dialogue', text: l.slice(1) };
  if (l.startsWith('> ')) return { type: 'transition', text: l.slice(2) };
  return { type: 'action', text: l };
});

const p = (n: string) => n.split(' ').map((x) => `c0${x[0]}.p${x.slice(1).padStart(4, '0')}`);
const scene = (text: string, use: [string, string][], departures: [string, string][], time_elapsed: string, changes: [string, string][], knowledge: [string, string][], planted: string[], paid_off: string[], shots: string[], video_prompts: string[], sound: string[], props: string[], production: string[]) => ({
  elements: script(text), source_use: use.flatMap(([ids, how]) => p(ids).map((pid) => ({ pid, how }))), departures: departures.map(([what, why]) => ({ what, why })),
  continuity: { time_elapsed, changes: changes.map(([subject, change]) => ({ subject, change })), knowledge: knowledge.map(([who, knows]) => ({ who, knows })), planted, paid_off },
  companion: { shots, video_prompts, sound, props, production },
});

const ROAD_END = `
  He walks on. His boots strike the road. Then they do not. He hears it and looks down.
  His feet move over the ground without a sound.
  He looks up. From the trees on both sides comes whispering, close and courteous, in no language he knows. He nods to it, as a man nods to strangers on a street.
  TICK. A long way off. He puts his hand to his waistcoat and holds it there.
  He waits for the next one. The stars wait. It does not come.
  He smiles, and walks faster.`;

const ROAD_START = `
  # EXT. FOREST ROAD - NIGHT
  Black trees, very tall, on either side of a road as wide as a city street. The road runs dead straight and closes to a point.
  FARQUHAR comes out of the forest and stands in the middle of it. A day's walking is on him: torn sleeves, dried mud, bare head.
  No fence. No field. No wheel marks. He listens for a dog. There is no dog.
  Overhead, in the long gap between the trees, the stars are large and gold. He finds the place where the North Star ought to be. He turns all the way round, looking for one thing he knows.
  He tries to do up his collar. It will not meet. He feels why: the neck has swollen past it, and there is a groove all the way around.
  He tries to blink. His eyes stay open. He puts out his tongue to the cold air like a dog, and is ashamed, though there is nobody to see.`;

/** First draft of the road. The dialogue review objects to it, and it is revised. */
export const roadFirst = `${ROAD_START}
  @FARQUHAR
  "I must get home to my wife and children. It is only a little farther. I have beaten them all.
  ${ROAD_END}`;
export const roadRevised = `${ROAD_START}${ROAD_END.replace('His boots strike', 'His shoes strike')}`;

export const scenes: Record<string, ReturnType<typeof scene>> = {
  SC001: scene(`
    # EXT. OWL CREEK BRIDGE - DAWN
    Water, fast and brown, seen between railroad ties. It is twenty feet down.
    A coil of new rope drops onto the ties. Hands in army gloves pull it straight and measure the slack against a man's leg: thigh, knee. The hands are satisfied.
    Loose boards are laid across the ties. A boot tests one. It rocks. The boot shifts it an inch and tests it again. It holds.
    Nobody speaks. A railroad bridge in northern Alabama, 1862. A SENTINEL stands at each end with his rifle upright against his shoulder, facing away, as if what is happening in the middle were none of his concern.
    On the far slope is a stockade of raw logs with one brass cannon looking out of it. Below it a company of FEDERAL INFANTRY stands at parade rest. At the end of their line is the LIEUTENANT, 25, both hands on the hilt of his sword. A hundred men, and the only thing moving is the mist.
    At the center of the bridge stands the CAPTAIN, 40, arms folded. He might be waiting for a train.
    Before him the SERGEANT, 45, heavy, unhurried, a county man who has done this before in other clothes, draws the noose down over a head of long dark hair and settles the knot behind the left ear. He frees a lock of hair caught under it. It is almost kind.
    PEYTON FARQUHAR, 35, trim beard, good frock coat, wrists tied behind him. He has large gray eyes and the face of a man you would ask for directions.
    The Sergeant steps back and looks him over. A gold watch chain crosses the waistcoat. He lifts it with one finger and looks to the Captain.
    @SERGEANT
    "His watch, sir?
    The Captain considers it as a point of order.
    @CAPTAIN
    "That is his property.
    The Sergeant lets the chain fall. He tucks the watch back into its pocket and pats it flat.
    @SERGEANT
    (to Farquhar)
    "You want your eyes covered?
    Farquhar looks at the offered cloth, and at the man offering it.
    @FARQUHAR
    "Thank you. No.
    The Sergeant folds the cloth in four and puts it away.
    Two PRIVATES stand on the boards on either side of Farquhar. The Sergeant nods. Each steps off and draws his board away. They have practiced this.
    That leaves one plank. It runs out across the ties and ends in air. Farquhar stands on the air end. The Captain stands on the other.
    The Sergeant salutes. The Captain returns it and steps off as the Sergeant steps on. The plank dips under Farquhar and comes level.
    Farquhar looks down at his shoes. They are very well polished.`,
  [['22', 'The rope, boards, crossbeam and sentinels.'], ['23', 'The company, the stockade, the cannon and the silence.'], ['24', 'Farquhar\'s face, hair and coat.'], ['25', 'The one plank and the change of weight.']],
  [['The Sergeant asks about the watch and offers a blindfold.', 'The book has no dialogue here. The watch must be seen before it is heard, and the courtesy stands in for the narrator\'s irony.']],
  'First scene', [['Farquhar', 'Noose on, knot behind the left ear. Wrists tied behind him. Watch and chain in his waistcoat.'], ['Plank', 'Held down only by the Sergeant.']], [['Audience', 'One plank and one man\'s weight are holding him up.']], ['The watch', 'The plank', 'The brass cannon', 'The Lieutenant'], [],
  ['Water through the ties, looking straight down', 'Gloved hands measuring slack against a leg', 'Wide profile of the bridge, mist below', 'The plank, end to end, as the weights change'],
  ['Dawn over a wooden railroad bridge in 1862, thin mist on fast brown water twenty feet below, a line of motionless Union infantry on the far slope, cold blue light with the first gold on the timbers, locked-off wide shot, no camera movement'],
  ['River, constant', 'Rope fiber creaking', 'No birds, no music'], ['Rope with noose', 'Loose boards and one long plank', 'Gold pocket watch and chain', 'Folded white cloth', 'Period rifles', 'Officer\'s sword', 'Brass cannon'],
  ['Bridge deck with safe drop beneath', 'Stunt harness and rated rigging under the coat; supervised by a stunt coordinator', 'Stockade facade', 'Company of infantry, about 40 repeated']),

  SC002: scene(`
    # EXT. OWL CREEK BRIDGE - CONTINUOUS
    Farquhar looks past his shoes at the water. It is racing.
    A piece of DRIFTWOOD comes out from under the bridge, turning. A forked branch, pale, stripped of its bark. He follows it. The creek boils past it on both sides, but the branch takes its time. It hardly moves at all.
    He frowns.
    He shuts his eyes. His lips shape a name, then a shorter one, then another.
    CLANG. Metal on metal. Far away, or very near.
    He opens his eyes. No one else has heard it. The Captain is studying the line of the far trees.
    CLANG. A hammer on an anvil. Farquhar looks for the smith: the stockade, the slope, the company. Nothing there is moving.
    He shuts his eyes again. The names. He has lost his place in them.
    He waits for the next stroke. It is late. His shoulders rise to meet it. Still it does not come.
    CLANG. He flinches as if struck.
    Longer, now. The river itself seems to be holding back. He looks down at his own chest.
    The waistcoat pocket. The chain, trembling a little with his breath.
    CLANG. It is his watch.
    Behind his back his fingers find the knot in the cord. One thumb works under it. His eyes have changed. They go to the water below. They go along it, down the current, to the bend. The gravel at the foot of the bank. The trees above it. Beyond the trees.
    He very nearly smiles.
    The Captain sees the smile. He gives it a moment, out of politeness. He nods.
    The Sergeant steps aside.
    The empty end of the plank flies up.`,
  [['25', 'Driftwood that seems not to move on racing water.'], ['26', 'The names of his family and the hammering of the watch.'], ['27', 'The wish to escape, turned into where he looks.'], ['28', 'The nod and the step.']], [],
  'None', [['Farquhar', 'One thumb under the cord at his wrists.'], ['Driftwood', 'A pale forked branch, a few feet downstream of the bridge.']], [['Audience', 'He is thinking of the river, the gravel, the trees.']], ['The pale forked driftwood', 'The slowing tick', 'Water, gravel, trees, in that order'], ['The watch from the first scene'],
  ['His point of view of the driftwood', 'Slow push to the waistcoat pocket on the third stroke', 'His eyes, following the route', 'The plank end rising against the sky'],
  ['Extreme close view of a gold pocket watch half hidden in a waistcoat pocket, the chain trembling with breath, shallow focus, early gold light, very slow push in'],
  ['The tick built from a real anvil stroke, each gap longer than the last', 'The river thins out as the gaps lengthen', 'On the last frame, the plank and nothing else'], ['Pocket watch and chain', 'Pale forked branch', 'Wrist cord'], ['Matching driftwood for the last scene', 'Plank rigged to tip']),

  SC003: scene(`
    # EXT. FARQUHAR PLANTATION - GATE - EVENING
    Gold evening. Cicadas. A good white house at the end of a white walk, with a gate standing open.
    On a rustic bench by the gate sit FARQUHAR, in shirtsleeves and waistcoat, a newspaper open on his knee, and MRS. FARQUHAR, 30, sewing. Beyond them, far down the rows, bent figures are still at work in the last of the light. The Farquhars do not look at them.
    ISOM, 55, one of the men this family holds in slavery, is mending a hinge on the gate.
    A SOLDIER, 30, in dusty Confederate gray, rides up and stops short of the gate. He takes his hat off to the lady.
    @SOLDIER
    "Ma'am. I'd be grateful for some water.
    She is on her feet before Isom can put down his hammer.
    @MRS. FARQUHAR
    "No, Isom. I shall fetch it myself.
    She goes up the walk, almost running. The Soldier gets down. Isom takes the bridle.
    Farquhar has come to the gate. He is looking at the uniform the way another man looks at a horse he could not afford.
    @FARQUHAR
    "What news from the front?
    @SOLDIER
    "Yanks are mending the railroad. Fixing to come on again. They've got as far as Owl Creek bridge.
    Isom wipes the horse's shoulder with his sleeve. Mud comes away. Under it is a brand: U.S.
    He stops wiping. He looks up. The Soldier is looking straight at him.
    Neither man's face does anything at all.
    @SOLDIER (CONT'D)
    "Put it in order. Built a stockade on the north bank. There's a notice up on every post and tree. Any civilian caught meddling with the road, the bridges, the trains, he's to be hanged. No trial about it.
    (beat)
    "I read it myself.
    @FARQUHAR
    "How far is it to the bridge?
    @SOLDIER
    "Thirty miles.
    @FARQUHAR
    "And no force on this side of the creek?
    @SOLDIER
    "A picket half a mile out on the track. One sentinel, this end.
    Farquhar folds his newspaper. He folds it again.
    @FARQUHAR
    "Suppose a man. A civilian, and a student of hanging.
    He is pleased with that. He waits for the Soldier to be pleased with it too.
    @FARQUHAR (CONT'D)
    "Suppose he got around the picket, and got the better of the sentinel. What could he accomplish?
    The Soldier looks up the walk, where Mrs. Farquhar is coming with a glass held in both hands. He seems to decide something. Or he is only tired.
    @SOLDIER
    "I was there a month back. The winter flood left a deal of driftwood up against the pier, this end. Wood pier. It's dry now.
    (beat)
    "It'd go up like tinder.
    @FARQUHAR
    "Would it.
    Mrs. Farquhar gives the Soldier the glass. He drinks it all, slowly, and hands it back with a bow.
    @SOLDIER
    "I won't forget the kindness.
    He takes the reins from Isom. For a moment both of them have hold of the leather. The Soldier mounts, bows to Farquhar, and rides away south. They watch him go.
    @FARQUHAR
    "There is a fine animal, Isom.
    @ISOM
    "Yes, sir. Somebody's army been taking good care of him.
    Farquhar laughs. He is looking down the road.
    @FARQUHAR
    "Somebody's army.
    @ISOM
    "Yes, sir. Got the letters on his shoulder.
    But Farquhar has already turned to his wife, and has taken her arm.
    @FARQUHAR
    "Thirty miles. That's nothing. That's one night's ride.
    She laughs, not knowing at what. He takes out his watch and looks at the time.
    Isom looks at the mud on his sleeve. He goes back to the hinge.`,
  [['33', 'The bench, the gate, the water served by her own hands.'], ['34', 'The news and the posted order.'], ['35 36 37 38', 'Distance and guard.'], ['39', '"A student of hanging."'], ['32', 'His longing for the uniform, and that he owns people.']],
  [['Isom says aloud that there are letters on the horse\'s shoulder.', 'The approved plan has him say as much as he safely can. This is the plainest form of it, and Farquhar still does not listen.']],
  'Some time before the hanging', [['Farquhar', 'Carries the same gold watch.'], ['Horse', 'Federal brand on the shoulder, half cleaned.']], [['Isom', 'The rider\'s horse belongs to the Federal army.'], ['Soldier', 'Isom has seen the brand.'], ['Farquhar', 'The bridge has one sentinel and dry wood against its pier.']], ['The U.S. brand', 'Driftwood against the pier', 'The white walk and the gate', 'Mrs. Farquhar coming down with both hands out'], ['Why he is on the bridge'],
  ['The fields seen small behind the bench', 'The brand coming clear under the sleeve', 'Isom and the Soldier, held on both', 'Farquhar turning away on Isom\'s last line'],
  ['Golden evening at the gate of a white Alabama plantation house in 1862, a tired cavalryman in dusty gray holds his hat while a well-dressed planter leans toward him across the gate, field workers tiny in the distance, long shadows, still camera'],
  ['Cicadas', 'Isom\'s hammer stops when the horse stops', 'The watch ticks at an ordinary pace'], ['Newspaper', 'Sewing', 'Gate hinge and hammer', 'Glass of water', 'Saddle and bridle', 'Pocket watch', 'Confederate jacket and hat'],
  ['Same gate, walk and steps are used for the morning scene', 'Horse with handler; washable brand and mud', 'Background players in the fields']),

  SC004: scene(`
    # EXT. RAILROAD - PICKET POST - NIGHT
    Moonlight on two rails. Hoofbeats, walking.
    The same horse. The SOLDIER rides beside the track, going north, his hat on the saddle horn. He undoes the gray jacket button by button. The shirt under it is blue.
    A rifle comes up out of the dark.
    @PICKET
    "Halt there.
    @SOLDIER
    "Scout, coming in.
    The PICKET, 19, steps into the moonlight in Federal blue and lowers the rifle.
    @PICKET
    "Anything?
    The Soldier thinks about it. He takes off the gray jacket, rolls it, and ties it behind him.
    @SOLDIER
    "One gentleman.
    He rides on up the line toward the lamps of the bridge.`,
  [['311', 'He goes north after dark. He is a Federal scout.']],
  [], 'A few hours', [['Soldier', 'Out of his disguise.']], [['Audience', 'The man at the gate was a Federal scout.']], [], ['The U.S. brand'],
  ['Rails in moonlight', 'Buttons, one at a time', 'His back, riding toward small lamps'], ['A lone rider beside moonlit railroad tracks opens a gray jacket to show a blue shirt, a young Union picket lowering his rifle, deep night blue, one distant warm lamp'],
  ['Hooves on ballast', 'Night insects'], ['Gray jacket', 'Blue shirt', 'Rifle', 'Lamps'], ['Night exterior', 'Same horse, brand now clean']),

  SC005: scene(`
    # EXT. OWL CREEK - UNDERWATER - DAY
    The plank, still rising. FARQUHAR drops out of the light.
    A CRACK. Black.
    Roaring. Not water yet: blood. Then a splash, huge, and cold, and the roar closes over.
    Dark green. FARQUHAR sinks, feet first, coat spreading. The rope trails up from his neck and ends in nothing, in a frayed tuft.
    Far above is a coin of light. It shrinks. He watches it go with something like interest.
    It stops shrinking. It begins to grow.
    Behind him his wrists are at work. He turns his head to see. One hand slides out of the cord, and then the other. They float up in front of his face, white, belonging to nobody.
    The hands go for the noose. They tear at it. He shakes his head at them. No. His mouth opens and silver pours out of it.
    @FARQUHAR
    (underwater, all but lost)
    "Put it back!
    The hands take no notice. The noose comes over his head and uncoils downward like a water snake.
    Then everything in him wants air. The hands beat at the water. The light comes down on him like a wall.
    He breaks the surface and SCREAMS a breath in.`,
  [['42', 'Pain, roaring, the far light growing.'], ['43', 'The hands that work without him.']], [], 'None, as he believes', [['Farquhar', 'Hands free. Noose gone. A dark groove round his neck.']], [['Farquhar', 'He believes the rope broke.']], ['The groove round his neck', 'The crack as he falls'], ['The thumb under the cord'],
  ['One unbroken descent', 'Hands entering the frame like strangers', 'Light rushing down'], ['A man in a dark frock coat sinks through deep green water with a broken rope trailing from his neck, a small disc of light far above, drifting silt, slow and weightless'],
  ['Heartbeat under the roar', 'All sound cuts to his first breath'], ['Breakaway noose', 'Frayed rope'], ['Water tank with safety divers', 'Weighted costume copy']),

  SC006: scene(`
    # EXT. OWL CREEK - SURFACE - DAY
    Silence. FARQUHAR floats, mouth open, eyes wide. The morning is enormous.
    One by one, small sounds: water parting at his chin. A gnat. A second gnat, a slightly different note.
    He looks at the bank, a hundred yards off. He sees a tree. He sees a leaf on the tree. He sees the veins of the leaf, and a gray spider letting itself down from it on a thread, and the dew on the thread, and in each drop of the dew a small upside-down river.
    A fish goes by under his chin. He hears it.
    He laughs out loud.
    The current turns him, gently, like a hand on the shoulder. The bank slides off. The bridge slides on.
    It is black against the sky and so are the men on it. They are far too big. The CAPTAIN is shouting without a sound. An arm as long as a tree points down at him.
    A puff of blue smoke at the rail. The water by his cheek jumps. Then the shot.
    He finds the man. The nearest SENTINEL, rifle at his shoulder. The barrel, a black dot. Above the dot, the sight. Behind the sight, an eye.
    It is gray. The lashes are fair. It is looking directly into his.
    Farquhar stops laughing.`,
  [['44', 'Leaves, spider, dew, gnats and the fish heard passing.'], ['45', 'The soldiers huge and in silhouette.'], ['46', 'The shot and the gray eye.']], [], 'Moments, as he believes', [['Farquhar', 'In midstream, turned toward the bridge.']], [['Audience', 'He can see what no one could see from there.']], ['Impossible sight'], ['The Sentinels'],
  ['Closer and closer on one leaf without a visible cut', 'Silhouettes from water level', 'The eye behind the sight'], ['Extreme macro of a gray spider lowering itself from a leaf at sunrise, every dewdrop on its thread holding a tiny inverted river, crystalline detail, slow drift closer'],
  ['Silence, then single sounds placed one at a time', 'Shot heard after the splash'], ['Period rifle'], ['Macro unit', 'Water-level camera platform']),

  SC007: scene(`
    # EXT. OWL CREEK - DOWNSTREAM - DAY
    FARQUHAR swims. Over the water behind him comes a high, clear, patient voice, almost singing.
    @LIEUTENANT (O.S.)
    "Company. Attention.
    Farquhar looks back. On the slope the line of infantry comes alive as one animal.
    @LIEUTENANT (O.S.) (CONT'D)
    "Shoulder arms. Ready.
    A hundred rifles come level. The LIEUTENANT has not raised his voice or his sword.
    @LIEUTENANT (CONT'D)
    "Aim.
    Farquhar watches the man's mouth. He fills his lungs. He is timing it. For the first time he looks like the soldier he has always meant to be.
    @LIEUTENANT (CONT'D)
    "Fire.
    He is already under.
    Beneath the surface it is green and quiet. Thunder, far off. Then the bullets come down all around him, spent, flattened, bright as new coins, rocking as they sink. One settles in his collar. He picks it out. It is warm. He lets it go.
    He comes up a good way downstream. Behind him ramrods flash, all at once.
    A flat BOOM from the stockade. The river beside him stands up and falls on his head. Beyond the bank, trees crack and come down.
    He shakes the water out of his eyes. He looks back at the brass cannon and its slow smoke, and he grins at it.
    The river takes hold of him. It turns him once, lazily, and then not lazily. Bridge, trees, sky, bridge, trees. The colors run into rings, green and gold and blue, and the voice is counting somewhere inside them, and then there is only the turning.`,
  [['47 48', 'The Lieutenant\'s chant.'], ['49', 'The dive and the drifting bullets.'], ['410 411 412 413 414', 'Reloading, the cannon, and his pleasure in outthinking them.'], ['415', 'The whirlpool.']], [], 'Moments, as he believes', [['Farquhar', 'Carried far below the bridge.']], [], ['His glance to the gravel, about to come true'], ['The Lieutenant', 'The brass cannon'],
  ['The line rising as one', 'Bullets sinking past him like coins', 'The spin, held until it is only color'], ['Underwater, flattened lead bullets drift down around a swimming man like bright coins, shafts of green light, everything slow and silent'],
  ['The chant stays level and clear at any distance', 'Under water the volley is distant thunder', 'Cannon felt in the chest'], ['Rifles and ramrods', 'Cannon', 'Prop bullets weighted to rock as they sink'], ['Blank fire with an armorer', 'Water cannon effect', 'Turntable or tank rig for the spin']),

  SC008: scene(`
    # EXT. OWL CREEK - GRAVEL BANK - DAY
    The turning stops. FARQUHAR lies face down on gravel, half out of the water. Behind him a spur of rock hides the river, the bridge, everything.
    He moves one hand. It is scraped raw. He looks at the blood on it, delighted.
    He begins to shake. It might be cold. It is laughing, and then it is not.
    He digs his fingers into the sand, lifts a handful to the sun and lets it run. It falls as rubies. As emeralds. He pours it over his head and his ruined coat. He kisses his own fist with the sand in it.
    @FARQUHAR
    (to the sand)
    "Thank you. Thank you. Thank you.
    The trees above the bank stand in even rows, like a garden somebody planted. There is a pink light behind them. The wind goes through the branches and it is a chord.
    He lies back to listen. He has nowhere to be.
    A RATTLE of grapeshot high in the leaves. The chord breaks. Twigs come down on his face.
    He is up, slipping, clawing at the bank. He gets hold of a root, and then of a trunk, and the forest closes behind him like a door.`,
  [['415', 'The bank, the sand like jewels, the wind like harps.'], ['416', 'Grapeshot and the run into the forest.']], [], 'Moments, as he believes', [['Farquhar', 'Right hand scraped. Coat torn. Sand in his hair.']], [], ['Trees in even rows'], ['The gravel and the trees he looked at from the bridge'],
  ['Sand falling through sunlight', 'Trees in unnatural order', 'The forest closing'], ['A soaked man on a riverbank pours sand through his fingers into sunrise light and it glitters like rubies and emeralds as it falls, rows of perfectly ordered trees behind him under a rose-colored sky'],
  ['One held chord made from wind', 'Grapeshot like thrown gravel'], ['Colored glass sand'], ['Real location with trees dressed into rows', 'Overhead debris drop']),

  SC009: scene(roadFirst,
    [['417', 'A wilderness without a road.'], ['418', 'The straight road, the stars, the whispers.'], ['419', 'The neck, the eyes, the tongue, no ground underfoot.'], ['26', 'The watch, heard again.']], [], 'A day of walking, as he believes', [['Farquhar', 'Neck swollen, eyes fixed open, steps silent.'], ['Watch', 'Ticks once and is not heard again.']], [['Audience', 'His body is not behaving like that of a man who got away.']], ['His silent steps'], ['Impossible sight', 'The groove round his neck', 'The slowing tick'],
    ['Road to a vanishing point, dead center', 'The collar that will not close', 'His feet moving in silence'], ['A perfectly straight empty road between towering black trees converging to a single point, oversized golden stars in unfamiliar constellations overhead, one small figure standing in the center, symmetrical composition, utterly still'],
    ['Footsteps drop out in the middle of a stride', 'Whispering that is never words', 'One tick, and a wait that is never answered'], ['Torn coat', 'Pocket watch'], ['Neck makeup, second stage', 'Star field added in post']),

  SC010: scene(`
    # EXT. FARQUHAR PLANTATION - HOUSE - MORNING
    The gate. It swings open under FARQUHAR'S hand without a sound. The hinge has been mended.
    Behind him there is no road. Only brightness.
    It is morning, and everything is as he left it, but more so. The walk is whiter. The house is taller. The rows beyond it are empty.
    A door. A stir of pale cloth on the veranda.
    MRS. FARQUHAR comes down the steps, fresh as water. She stops on the last one and holds out both her hands. She has been standing there, it seems, since the evening he left.
    She smiles. She does not look at his neck.
    @FARQUHAR
    "I'm late.
    She shakes her head: no, not at all.
    He starts up the walk. He is walking, then he is running. His coat is whole. His arms go out.
    Her hands. His hands. An inch of morning between them.
    A CRACK.
    White.
    Nothing.`,
  [['420', 'The gate, the white walk, her smile, the blow and the light.'], ['33', 'The gate and her hands.']],
  [['Farquhar says "I\'m late."', 'It gives him one ordinary human line before the end. The word also belongs to the watch.']],
  'A night, as he believes', [['Farquhar', 'His coat is whole again.'], ['Rows beyond the house', 'Empty.']], [], [], ['The white walk and the gate', 'Mrs. Farquhar coming down with both hands out', 'The crack as he falls'],
  ['The gate from inside', 'Her hands held out, as with the glass', 'Two pairs of hands that never touch'], ['Bright white morning at a plantation house, a woman in a pale dress on the last step holds out both hands and smiles, a long white walk leading to her, overexposed edges, everything slightly too perfect'],
  ['Birdsong looped a little too evenly', 'The same crack as in the fall', 'Then true silence'], ['Pale dress'], ['Same set as the evening scene, brighter and emptied of people', 'Coat, clean copy']),

  SC011: scene(`
    # EXT. OWL CREEK BRIDGE - DAWN
    The river. Birds. An ordinary morning.
    FARQUHAR hangs beneath the bridge, his head on one side, his wrists still tied behind him. He swings gently, and a little less each time.
    One thumb is under the cord.
    Above him, boots. The SERGEANT looks over the edge, counts under his breath, and straightens up.
    @SERGEANT
    "That's him, sir.
    The CAPTAIN unfolds his arms.
    @CAPTAIN
    "Dismiss the company.
    From the slope comes the high, clear, patient voice.
    @LIEUTENANT (O.S.)
    "Company. Attention.
    Below, on the bright water, a piece of driftwood, forked and pale. It has gone perhaps ten yards from the bridge.
    It turns once, and the current takes it.
    > FADE OUT.`,
  [['421', 'The body under the bridge.'], ['25', 'The driftwood, to measure the time.']], [], 'None. It is the same moment the plank tipped.', [['Farquhar', 'Dead. Wrists still tied. The thumb is where we last saw it.'], ['Driftwood', 'About ten yards from the bridge.']], [['Audience', 'The escape lasted as long as the drop.']], [], ['The pale forked driftwood', 'The thumb under the cord', 'The Lieutenant'],
  ['The thumb and the cord', 'Straight down past the body to the driftwood', 'Wide profile, as in the first scene'], ['A pale forked branch turns slowly on bright river water a few yards below a wooden bridge at dawn, calm, high angle, natural light'],
  ['Birds for the first time', 'No music until after the cut'], ['Pale forked branch', 'Wrist cord'], ['Dummy or harnessed performer, shown briefly and without gore', 'Match light and mist to the first scene']),
};
