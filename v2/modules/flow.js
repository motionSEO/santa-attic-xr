// flow.js — the "Dear Stranger, from Santa" experience, played inside the attic.
//
// 오프닝(니콜라스가 문을 열고 들어와 손 흔들며 인사) → 01 마음 고르기(레시피북) → 02 레시피 확인 → 03 공통 베이스 →
// 03~04 자연재료 수집·손질 → 05 젓기 → 06 틀에 붓기·누르기·열기 → 08 포장 →
// 09 손편지(modules/hand-letter.js) → 마법 수반 발송 → 다른 산타의 선물 받기
//
// Every object here is a temporary placeholder made from primitives. Each one is created through
// make('<asset id>', builder) so a real model can replace it later from assets/manifest.json
// (see ASSETS.md). Input: PC mouse/keyboard, Quest hands (pinch / fist / fingertip), Quest controllers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
// chalkboard UI kit (rush-xr-ui): Santa's dialogue board, the ingredient marker (ring + arrow) and the hand-motion guide
import { DialoguePanel, GuidePanel, boardTexture, GESTURES, UI_FONT, fontReady } from './rush-xr-ui.js';
import { SpriteGuidePanel } from './hand-motion-v2/handmotion.js';   // Hand_motion v2: the motion guide as a pre-rendered 2D chalkboard sprite (+ two-hand SNAP)
import { Marker } from './marker-v2/marker.js';                      // Marker v2: ring + arrow fitted to each kind of object
import { PourStream } from './pour-stream.js';                       // the bottle pack's liquid pour: drops running from the mouth
// the LUSH recipe book module (modules/recipe-book, used as it came): opening animation, emotion page, recipe page + quests
import { createRecipeBook } from './recipe-book/src/RecipeBook.js';
const RB_SCALE = 0.7;
const BOOK_TILT = Math.PI / 6;      // on the desk the book leans back 30° toward the player                       // the open spread is ~0.6 m wide; 0.7 keeps it the size of the old book in front of you
const RB_RECIPE = { santa: 'magicalSanta', tree: 'christmasTree', ginger: 'gingerbread', snowman: 'snowmanDreaming', silent: 'silentNight', drift: 'snowdrift' };
import { createHandLetter } from './hand-letter.js';
// Nicolas's recorded voice: each line is a clip of one recording, played as 3D sound from his head
import { SantaVoice } from './santa-voice.js';
// the three work tables pass in front of the player like on a conveyor belt (making -> wrapping -> basin)
import { createConveyor, LANE } from './conveyor.js';
// sounds of handling things: glass + liquid for bottles, rustling for herbs, wooden knocks / snaps for twigs, squelch for fruit
import { Foley, grabSound } from './foley.js';
// LUSH bath bomb models (LUSH_BathBombs_module): the real bath bomb that comes out of the mold
import { createBathBombs } from './bathbombs/BathBombs.js';
// the paper roll rack from PaperRollRack_Share (web/src/wrapping-paper.js, used as it came): pull a roll, the paper comes off it
import { WrappingPaperRack } from './paper-rack/wrapping-paper.js';
import { createRollVanish } from './roll-vanish.js';
import { tableVanish, patchTableVanish, tableVanishWarmPoints } from './table-vanish.js';
// every effect drawn on the GPU (GLSL): particles, glitter, the basin water, the bath bomb melting, candle flicker
import { GpuParticles, glitterPoints, waterMaterial, dissolveMaterial, dissolveUniforms, candleFlicker, tickShaderFX } from './shaderfx.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
// the basin: GiftBasin_Vanity's own water simulation, water look, stirring and bath bomb melting (modules/basin/)
import { BasinSim } from './basin/basin-sim.js';
import { BasinWaterFX } from './basin/basin-water.js';
import { BathBombs, BasinAudio, BOMB_PRESETS } from './basin/bath-bomb.js';
import { Stirrer } from './basin/stirrer.js';
// the snow globe's reflections (the GiftBasin_Vanity asset lights its glass with a small RoomEnvironment): made once
let _globeEnv = null;
const globeEnv = (r) => _globeEnv || (_globeEnv = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture);
const BASIN_PRESET = { tree: 'tree', santa: 'santa', gingerbread: 'gingerbread', snowflake: 'snowflake', round: 'starry', snowman: 'snowman' };
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const BOMB_OF_SHAPE = { tree: 'tree', santa: 'santa', gingerbread: 'ginger', snowflake: 'drift', round: 'silent', snowman: 'snowman' };
let bathBombs = null;
// LUSH_Mortar_module (assets/models/mortar/): the stone mortar + pestle, and one stone mold per bath bomb shape
// (mold_<id>.glb: Mold_Base, Mold_Lid, Mold_Powder; their BathBomb node was taken out, the LUSH bath bomb model above is used)
const toolGLB = {};
const loadTool = (name) => toolGLB[name] ||= new GLTFLoader().loadAsync(new URL('../assets/models/mortar/' + name + '.glb', import.meta.url).href)
  .then(g => { g.scene.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); return g.scene; })
  .catch(e => { console.warn('mortar module', name, e); return null; });
// the mortar's cavity (radius at a height, local metres: the module's Blender profile), so the contents sit inside the bowl
const CAVITY = [[0.0216, 0.0], [0.0232, 0.010], [0.026, 0.022], [0.034, 0.036], [0.046, 0.0475], [0.058, 0.050], [0.074, 0.053]];
const cavityR = y => { for (let i = 1; i < CAVITY.length; i++) { const [y0, r0] = CAVITY[i - 1], [y1, r1] = CAVITY[i];
  if (y <= y1) return r0 + (r1 - r0) * Math.max(0, (y - y0) / (y1 - y0)); } return CAVITY[CAVITY.length - 1][1]; };
const bathBomb = (shape) => {                 // Promise<THREE.Group | null>: the model for a recipe's mold shape
  const id = BOMB_OF_SHAPE[shape]; if (!id) return Promise.resolve(null);
  bathBombs ||= createBathBombs({ assetsUrl: new URL('./bathbombs/', import.meta.url).href });
  return bathBombs.load(id).then(g => {
    // the module's colours are matched to photos without tone mapping; the page uses AgX (which washes them out), so the bath bomb skips it
    g.traverse(o => { if (o.isMesh) { o.material.toneMapped = false; o.userData.dynamic = true; } });
    return g;
  }).catch(e => { console.warn('bath bomb model', id, e); return null; });
};
const RESTART_LABEL = 'Play Again';   // the LUSH font (Parkway Lush) has Latin letters only
const LAZY_FOLLOW_DEG = 30;   // v2: a floating thing in front of you re-centres only after you look this far away from it
const END_WAIT = 3;            // seconds after the bath bomb has melted before Nicolas says goodbye and leaves

// ------------------------------------------------------------------ data (from the original game)
// opening: Santa (Nicolas, the village chief) opens the door, walks in, waves and says these lines
export const OPENING = {
  name: 'Nicolas',
  // v2 setting: the player is a fairy who runs the bath bomb shop in Santa's village; Santa comes to pick up bath bombs as
  // Christmas gifts for the children, and the player picks the feeling they want to give a child and makes one.
  lines: ['Ho ho ho! Hello there, little fairy! It’s me, Santa.',
    'Now then, what feeling would you like to give a child this Christmas?',
    'Pick one, and we’ll make a bath bomb full of it!'],
  // said once the recipe is picked and the book has settled back on the table (before the base step's line)
  afterBook: [],
  // the recorded voice for each line (modules/santa-voice.js CUES): one key per line above
  keys: ['hello', 'pick', 'pickOne'],
  hold: 1.2            // seconds the last line stays up after the voice ends
};
export const ING = {
  fairySugar: { name: 'Fairy Sugar', real: 'baking soda', location: 'shelf', action: 'pour', color: '#f4f1ff', base: true },
  starDust:   { name: 'Star Powder', real: 'citric acid', location: 'shelf', action: 'pour', color: '#fff1a0', base: true },
  bergamot:   { name: 'Bergamot', location: 'basket', action: 'cutSqueeze', color: '#c9d85a' },
  lemon:      { name: 'Lemon', location: 'basket', action: 'cutSqueeze', color: '#f3d64a' },
  mint:       { name: 'Mint', location: 'pot', action: 'leaves', color: '#4f9a45' },
  lemongrass: { name: 'Lemongrass', location: 'pot', action: 'leaves', color: '#8fb14a' },
  fir:        { name: 'Fir Needles', location: 'drawer', action: 'tear', color: '#2f6a3c' },
  rose:       { name: 'Rose', location: 'pot', action: 'petals', color: '#d8475f' },
  lavender:   { name: 'Lavender', location: 'pot', action: 'petals', color: '#8c74c8' },
  rosewood:   { name: 'Rosewood', location: 'drawer', action: 'break', color: '#8a3f2c' },
  cedarwood:  { name: 'Cedarwood', location: 'drawer', action: 'break', color: '#b98d5e' },
  cinnamon:   { name: 'Cinnamon', location: 'drawer', action: 'break', color: '#7a4422' },
  vanilla:    { name: 'Vanilla', location: 'drawer', action: 'break', color: '#3b2516' },
  eucalyptus: { name: 'Eucalyptus', location: 'pot', action: 'leaves', color: '#6fa59a' },
  ginger:     { name: 'Ginger', location: 'drawer', action: 'slice', color: '#d9b26e' },
  benzoin:    { name: 'Benzoin', location: 'shelf', action: 'pour', color: '#c98a3a' },
  turmeric:   { name: 'Turmeric', location: 'shelf', action: 'pour', color: '#e9a21f' },
  coconutOil: { name: 'Coconut Oil', location: 'shelf', action: 'pour', color: '#f6f1e4' }
};
const DRAWER_STOCK = 4;   // pieces of its ingredient in each drawer of the chest
const EUCA_FWD = 0.06;     // the eucalyptus pot beside the chest: this far out in front of the chest's middle (metres)
const LOC = { basket: 'fruit basket, right', pot: 'pots on the drawer chest, left', drawer: 'drawers, left', shelf: 'bottles, right' };
// the liquid bottles and the colour of what runs out of them (the pack's coconut oil drop colour; benzoin a warm amber)
const LIQUID = { coconutOil: '#ffecc0', benzoin: '#d9a050' };
const ACT = { pour: 'tilt and pour', cutSqueeze: 'cut and squeeze', slice: 'slice and add', leaves: 'pick the leaves',
  petals: 'pick the petals', break: 'snap with both hands', tear: 'tear with both hands' };
const BASE = ['fairySugar', 'starDust'];
export const EMOTIONS = [
  { id: 'fresh', label: 'Refreshment & Vitality', sub: 'A day full of energy', recipe: 'christmasTree', color: '#4caf6e' },
  { id: 'excite', label: 'Excitement & Joy', sub: 'Giggles and a fluttering heart', recipe: 'magicalSanta', color: '#e8584f' },
  { id: 'warm', label: 'Warmth & Support', sub: 'A little “you’ve got this”', recipe: 'gingerbread', color: '#d9893a' },
  { id: 'cool', label: 'Freshness & Renewal', sub: 'Cheers for a fresh start', recipe: 'snowdrift', color: '#5aa9e6' },
  { id: 'calm', label: 'Serenity & Comfort', sub: 'A quiet bit of comfort', recipe: 'silentNight', color: '#6b6fd1' },
  { id: 'cozy', label: 'Coziness & Relaxation', sub: 'A good, long rest', recipe: 'snowmanDreaming', color: '#c9a98c' }
];
export const RECIPES = {
  christmasTree:   { name: 'Christmas Tree', emotion: 'Refreshment & Vitality', naturals: ['bergamot', 'fir', 'mint'], powder: '#5fc27a', powder2: '#e9ff9a', powderDesc: 'A fresh green magic powder', shape: 'tree', moldName: 'Tree mold', decor: { mode: 'place', label: 'Golden Star', star: true, color: '#ffd34d' } },
  magicalSanta:    { name: 'Magical Santa', emotion: 'Excitement & Joy', naturals: ['turmeric', 'rosewood', 'lemon'], powder: '#f59aa8', powder2: '#ffd86a', powderDesc: 'A pink and yellow magic powder', shape: 'santa', moldName: 'Santa mold', decor: { mode: 'place', label: 'Santa’s White Beard', color: '#ffffff' } },
  gingerbread:     { name: 'Gingerbread Sparkle', emotion: 'Warmth & Support', naturals: ['ginger', 'cinnamon', 'benzoin'], powder: '#d98a3d', powder2: '#ffcf4a', powderDesc: 'An orange and gold magic powder', shape: 'gingerbread', moldName: 'Gingerbread mold', decor: { mode: 'sprinkle', label: 'Golden Sprinkles', color: '#ffd34d' } },
  snowdrift:       { name: 'Snow Drift', emotion: 'Freshness & Renewal', naturals: ['eucalyptus', 'lemongrass', 'mint'], powder: '#e8f4ff', powder2: '#7cc4ff', powderDesc: 'A white snow powder with blue sparkles', shape: 'snowflake', moldName: 'Snowflake mold', decor: { mode: 'sprinkle', label: 'Snow Crystals', color: '#bfe6ff' } },
  silentNight:     { name: 'Silent Night', emotion: 'Serenity & Comfort', naturals: ['rose', 'vanilla', 'benzoin'], powder: '#6f6fd6', powder2: '#4aa3ff', powderDesc: 'A violet-blue powder with a soft magic mist', shape: 'round', moldName: 'Round mold', decor: { mode: 'sprinkle', label: 'Rose Petals', color: '#f07a9a' } },
  snowmanDreaming: { name: 'Snowman Dreaming', emotion: 'Coziness & Relaxation', naturals: ['lavender', 'cedarwood', 'coconutOil'], powder: '#f7f1e6', powder2: '#ffd9b0', powderDesc: 'A milky white magic powder', shape: 'snowman', moldName: 'Snowman mold', decor: { mode: 'sprinkle', label: 'White Snowflakes', color: '#ffffff' } }
};
const POUNDS = 5;
const MORTAR_SCALE = 1.5;   // the stone mortar is drawn 1.5× the LUSH_Mortar_module size
// Nicolas tells you what to do at each stage (his chalkboard bubble). Short lines, edit freely.
export const STAGE_LINES = {   // v2: Santa talks like Santa (a friendly ahem, a ho ho ho)
  base:    'Ahem! Let’s begin. Tip the fairy sugar and star dust into the mortar for me.',
  naturals:'Ho ho, wonderful! Now let’s gather the natural ingredients from the recipe book, one at a time.',
  pound:   'That’s everything! Now pound the mortar five times with the pestle. Thump, thump!',
  pour:    'My, what a fine powder! Tip the mortar and pour it into the mold.',
  press:   'Now press the lid down nice and firm with both hands. Hup!',
  open:    'Ho ho, here comes the exciting part! Let’s lift the lid.',
  decorPlace: 'Oh, it needs a little something. Pick up the decoration and place it on top.',
  decorSprinkle: 'Oh, it needs a little sparkle. Tilt the shaker and sprinkle it on. Ho ho!',
  wrapPull: 'Here comes the wrapping table. Pick a paper you like and pull it off the roll.',
  wrap:    'Ooh, lovely paper! Now set the bath bomb on it.',
  wrapCover: 'Grab the edge of the paper and fold it over, nice and snug.',
  letter:  'Ahem! How about a letter for a Santa you’ve never met? Press Send when you’re done!',
  basin:   'Now take the ribbon in both hands and pull. Let’s see what’s inside!'
};
// the rest of his lines (handing over, the gift from another Santa, goodbye); voice clips under the same keys
export const SAY = {
  give:    'Ho ho ho! I’ll deliver your gift and letter myself. Hand them over!',
  thanks:  'Thank you kindly! And, ahem… this one is a gift another Santa sent just for you.',
  bye:     'Well, I’d best be off. So many gifts to deliver! Merry Christmas, little fairy!',
  chimney: 'Hmm... the chimney would be the quickest way out, wouldn’t it?',
  door:    'Ho ho ho... No, no… not with this belly. The door it is!'
};
// gift-wrap papers (PaperRollRack_Share/web/textures): tile = metres one image covers, as in its paper-config.json
const WRAPS = {
  trees:       { file: 'assets/wrap/T_GiftWrap_Trees.jpg', tile: 0.1257 },
  gingerbread: { file: 'assets/wrap/T_GiftWrap_Gingerbread.jpg', tile: 0.2513 },
  stripes:     { file: 'assets/wrap/T_GiftWrap_Stripes.jpg', tile: 0.10 }
};
const RECIPE_WRAP = { christmasTree: 'trees', magicalSanta: 'stripes', gingerbread: 'gingerbread', snowdrift: 'trees', silentNight: 'stripes', snowmanDreaming: 'gingerbread' };
// The paper roll rack on the wrapping table (PaperRollRack_Share: its own glb, textures shrunk for Quest). One roll per pattern,
// top to bottom; pull one toward you and at `pull` metres (rack units) it tears off on its own and lands flat on the table.
const RACK = {
  model: 'assets/models/PaperRollRack.glb', scale: 0.73,      // the same size the rack had in room.glb
  pull: 0.34,                                                 // how far to pull (rack units = 0.25 m in the room) before it tears
  tear: 0.45,                                                 // seconds for the tear to run across the paper
  rolls: [['Roll_01', 'trees', 0.305], ['Roll_02', 'gingerbread', 0.381], ['Roll_03', 'stripes', 0.457]]   // name, pattern, paper width
};
const LID_UP = 0.09;           // how high the mold lid hovers before the hands press it down
// hand-motion guide board: fixed on the far edge of the making desk, straight behind the recipe book (z = L.book.z) so it reads just above it, leaning back `tilt` degrees
const GUIDE = { x: 0.19, z: -0.081, lift: 0.04, tilt: 45, scale: 0.9 };

// ------------------------------------------------------------------ layout in the attic (world metres)
// The player works standing at about (1.0, 0, 0) facing -x: the long desk is in front, the back
// shelf (bottles, basket, herb tray) on the right, the bookcase drawers on the left, the fireplace behind-right.
const DESK_Y = 0.905;          // desk top in the new space (room setup lifts the desk 0.2 m)
const L = {
  // the player stands still at STAND (index.html uses the same spot: x 1.07, z 0, facing -x) and everything is laid out within
  // arm's reach on the lifted desk (x 0.16..0.82, z -0.81..0.68, top y 0.905): left (+z) basket + fir, book, mold; centre mortar;
  // right (-z) board, knife, mug and the 2-tier bottle shelf; herb tray on the bookshelf to the left; drawer cabinet behind-left
  stand:   new THREE.Vector3(1.07, 0, 0),
  book:    new THREE.Vector3(0.354, DESK_Y, -0.20),            // behind the mortar, right of the drawer chest (12 cm right of 정서's mark -0.081: the eucalyptus pot stands beside the chest)
  mortar:  new THREE.Vector3(0.63, DESK_Y, 0.02),
  pestle:  new THREE.Vector3(0.74, DESK_Y + 0.012, 0.16),     // a little further out so it clears the 1.5x mortar
  board:   new THREE.Vector3(0.647, DESK_Y, -0.512),           // board 1.5x (about 33 x 20 cm), in front of the bottle rack where 정서 marked it; the knife block stands right of it
  // knife block (assets/models/knife_block.glb) right of the cutting board, between it and the desk's right edge: its thin side
  // across the desk (z), the slot running toward the player so the knife's handle leans out toward you. The knife lives in it.
  knifeBlock: { pos: new THREE.Vector3(0.645, DESK_Y, -0.742), yaw: Math.PI },
  mold:    new THREE.Vector3(0.66, DESK_Y, -0.20),             // between the mortar and the cutting board (the fruit basket took its old spot)
  basket:  new THREE.Vector3(0.715, DESK_Y, 0.33),             // between the drawer chest and the pestle (a little out from 정서's mark 0.682, 0.384: the chest grew)
  bottles: { fairySugar: [0.765, -0.62], starDust: [0.765, -0.70], benzoin: [0.765, -0.78], turmeric: [0.68, -0.66], coconutOil: [0.68, -0.75] },   // index.html puts them on the shelf
  firPot:  new THREE.Vector3(0.40, DESK_Y + 0.241, 0.43),       // the eucalyptus pot, on top of the drawer chest (chest top = desk + 0.241)
  drawers: ['cedarwood', 'rosewood', 'ginger', 'cinnamon', 'vanilla', 'fir'],   // the chest's drawers, top row left to right, then the bottom row
  drawerOut: new THREE.Vector3(0.46, DESK_Y + 0.06, 0.33),    // drawer items fly over from the cabinet (back-left of the desk) and land here
  wrap:    new THREE.Vector3(0.60, DESK_Y, 0.02),               // the cut paper lands here, in front of the roll rack (0.3 m square: x 0.45..0.75, well inside the table's near edge at 0.818)
  letter:  new THREE.Vector3(0.58, DESK_Y, 0.02),              // centre of the letter + paint pots + buttons, flat on the wrapping table
  letterGift: new THREE.Vector3(0.5, DESK_Y, 0.42),           // the wrapped gift waits on the table's left side while you write (v2: well inside the edges)
  santa:   new THREE.Vector3(-0.45, 0, -0.55),               // where Nicolas stops to greet you (across the desk, left of the door)
  santaAside: new THREE.Vector3(-0.72, 0, -1.25),            // where he stands and watches once the recipe book is open
  // CONVEYOR: the bath bomb / received gift float here while the tables change (above the passing tables, in front of the player)
  hold:    new THREE.Vector3(0.57, 1.26, 0.02),                // 50 cm ahead of the standing spot (x 1.07), same ~30° below the 1.55 m eye line as before
  holdWrap: new THREE.Vector3(0.62, 1.24, -0.40),             // while you pick a paper the bath bomb waits to your right, clear of the roll rack
  rolls:   new THREE.Vector3(0.27, DESK_Y, 0.02),               // the paper roll rack near the wrapping table's far edge (x 0.161), its front toward the player
  // Nicolas takes / gives here: across the table from the player, facing them. A little to the right of the table's middle:
  // the fireplace mantel reaches the table on the left (z > 0.04) and the paper roll rack stands at the far edge (z -0.18..0.22),
  // so his body clears the mantel and his held-out hands (turned toward the player) come over the table right of the rack.
  santaGive: new THREE.Vector3(-0.15, 0, -0.45),
  basin:   new THREE.Vector3(0.58, DESK_Y, -0.065),            // the basin in the middle of the basin table
  chimney: new THREE.Vector3(-0.42, 0.45, 0.50)              // index.html sets it from the fireplace logs
};

// ------------------------------------------------------------------ small helpers
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = (o, off) => off ? o.localToWorld(off.clone()) : o.getWorldPosition(V());
const ease = { inOut: t => t * t * (3 - 2 * t), out: t => 1 - Math.pow(1 - t, 3), back: t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); } };
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const mesh = (geo, m, name) => { const x = new THREE.Mesh(geo, m); x.castShadow = true; x.receiveShadow = true; if (name) x.name = name; return x; };

// ------------------------------------------------------------------ canvas panels (book pages, letters, hints, buttons)
const INK = { paper: '#fbf3e4', ink: '#3d2a1e', sub: '#8a7360', red: '#b8322c', green: '#2f7a4a', line: '#e3d3bb' };
const IMAGES = {};          // assets/manifest.json "images": panel name -> background picture
const INTRO_ROW_Y0 = 285, INTRO_ROW_DY = 200;   // rows spread evenly between the subtitle and the START button
// v2: two motions the motion-guide kit has no clip for, made from its own hand poses (curl: thumb..pinky, rot in degrees)
const OPEN = { curl: [0.05, 0, 0, 0, 0], opp: 0.1, spread: 0.35 }, POINT = { curl: [0.7, 0, 0.95, 0.95, 0.95], opp: 0.5, spread: 0.05 };
const PINCHED = { curl: [0.55, 0.62, 0.95, 0.95, 0.95], opp: 0.75, spread: 0.05 };
GESTURES.palmMenu = { title: 'Menu', en: 'Menu', hint: '', duration: 2.6, view: { yaw: 0, pitch: 10, x: 0 }, keys: [
  { t: 0, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.12, -0.08, 0.04], rot: [0, 90, 0], alpha: 0 } },
  { t: 0.15, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.11, -0.08, 0.04], rot: [0, 90, 0], alpha: 1 } },
  { t: 0.5, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.075, -0.08, 0.04], rot: [0, 90, 0] } },
  { t: 0.6, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.062, -0.082, 0.04], rot: [0, 90, 0] } },
  { t: 0.72, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.075, -0.08, 0.04], rot: [0, 90, 0] } },
  { t: 0.9, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.11, -0.08, 0.04], rot: [0, 90, 0], alpha: 1 } },
  { t: 1, L: { ...OPEN, pos: [-0.03, -0.075, 0.03], rot: [80, 180, 0] }, R: { ...POINT, pos: [0.12, -0.08, 0.04], rot: [0, 90, 0], alpha: 0 } },
] };
GESTURES.pointPull = { title: 'Reach', en: 'Reach', hint: '', duration: 2.6, view: { yaw: 70, pitch: 10, x: 0.02 }, keys: [
  { t: 0, R: { ...POINT, pos: [0.02, 0, 0.02], rot: [0, 0, 0] } },
  { t: 0.35, R: { ...POINT, pos: [0.02, 0, -0.03], rot: [0, 0, 0] } },
  { t: 0.5, R: { ...PINCHED, pos: [0.02, 0, -0.03], rot: [0, 0, 0] } },
  { t: 0.85, R: { ...PINCHED, pos: [0.04, 0.01, 0.06], rot: [10, 0, 0] } },
  { t: 1, R: { ...POINT, pos: [0.02, 0, 0.02], rot: [0, 0, 0], alpha: 0.6 } },
] };

class Panel {
  constructor({ w, h, px = 1024, draw, transparent = true, name = 'Panel' }) {
    Panel.all.push(this);
    this.w = w; this.h = h; this.W = px; this.H = Math.round(px * h / w);
    this.canvas = document.createElement('canvas'); this.canvas.width = this.W; this.canvas.height = this.H;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.name = name; this.mesh.userData.panel = this;
    this.drawFn = draw; this.state = {}; this.buttons = []; this.redraw();
  }
  set(s) { Object.assign(this.state, s); this.redraw(); }
  redraw() { const g = this.g; g.clearRect(0, 0, this.W, this.H); this.buttons = []; this.bg = IMAGES[this.mesh.name]; if (this.bg) g.drawImage(this.bg, 0, 0, this.W, this.H); this.drawFn(g, this); this.tex.needsUpdate = true; }
  text(str, x, y, { size = 32, weight = 400, color = INK.ink, align = 'left', maxW = 0, lineH = 0 } = {}) {
    const g = this.g; g.font = `${weight} ${size}px "Noto Sans KR", system-ui, sans-serif`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'top';
    if (!maxW) { g.fillText(str, x, y); return y + (lineH || size * 1.35); }
    let line = '', yy = y;
    for (const ch of str) { if (g.measureText(line + ch).width > maxW && line) { g.fillText(line, x, yy); yy += lineH || size * 1.35; line = ch; } else line += ch; }
    if (line) { g.fillText(line, x, yy); yy += lineH || size * 1.35; }
    return yy;
  }
  round(x, y, w, h, r) { const g = this.g; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  card(bg = INK.paper, border = '#d9c4a3') { if (this.bg) return; const g = this.g; this.round(6, 6, this.W - 12, this.H - 12, 28); g.fillStyle = bg; g.fill(); g.lineWidth = 6; g.strokeStyle = border; g.stroke(); }
  button(id, x, y, w, h, label, { color = INK.red, size = 34, disabled = false, sub = '' } = {}) {
    const g = this.g; this.round(x, y, w, h, Math.min(24, h / 2)); g.fillStyle = disabled ? '#cfc4b6' : color; g.fill();
    this.text(label, x + w / 2, y + (sub ? h * 0.18 : h / 2 - size * 0.62), { size, weight: 700, color: '#fff', align: 'center' });
    if (sub) this.text(sub, x + w / 2, y + h * 0.58, { size: size * 0.62, color: 'rgba(255,255,255,.9)', align: 'center' });
    if (!disabled) this.buttons.push({ id, x, y, w, h });
  }
  hitUV(uv) { const x = uv.x * this.W, y = (1 - uv.y) * this.H; return this.buttons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.id ?? null; }
}

Panel.all = [];

// particles: GpuParticles (modules/shaderfx.js) — same emit() options as before, plus kind: 'glow' | 'spark' | 'bubble' | 'drop' | 'dust'

// ------------------------------------------------------------------ placeholder builders (asset ids → see ASSETS.md)
function labelPlane(text, w = 0.07, color = '#3d2a1e', bg = '#f6ead2') {
  const p = new Panel({ w, h: w * 0.36, px: 360, draw: (g, P) => { P.round(4, 4, P.W - 8, P.H - 8, 18); g.fillStyle = bg; g.fill(); P.text(text, P.W / 2, P.H / 2 - 26, { size: 40, weight: 700, color, align: 'center' }); } });
  p.mesh.material.transparent = true; return p.mesh;
}
// v2: one chalk bubble holds at most three lines. A longer line is cut into pages (whole sentences together where they fit,
// otherwise at a word) that follow one another. Measured like the DialoguePanel draws: 854 px wide at 88 px type.
function pageLines(text, maxLines = 3) {
  pageLines.ready();
  const a = pageSplit(text, maxLines, 30), b = pageSplit(text, maxLines, 14);   // sentence ends first, unless that costs a page
  return a.length <= b.length ? a : b;
}
let chalkFontIn = false; Promise.resolve(fontReady).then(() => { chalkFontIn = true; }, () => { chalkFontIn = true; });
pageLines.ready = () => chalkFontIn;
function pageSplit(text, maxLines, bonus) {
  // measured at 76 px: the board starts at 104 px and shrinks until the text fits its height, and at 76 px three lines fit
  // but four do not, so a page that wraps to at most three lines here never shows more than three lines
  const g = (pageLines.g ||= document.createElement('canvas').getContext('2d')); g.font = `76px ${UI_FONT}`;
  const W = 854, lines = (t) => { let n = 1, cur = ''; for (const w of t.split(/\s+/).filter(Boolean)) { const nx = cur ? cur + ' ' + w : w; if (g.measureText(nx).width > W && cur) { n++; cur = w; } else cur = nx; } return n; };
  if (lines(text) <= maxLines) return [text];
  const words = text.split(/\s+/).filter(Boolean);
  // how many pages at least (greedy), then even pages, each break moved to a sentence end close by when there is one
  let n = 1; { let pg = ''; for (const w of words) { const nx = pg ? pg + ' ' + w : w; if (lines(nx) > maxLines && pg) { n++; pg = w; } else pg = nx; } }
  for (; n <= words.length; n++) {
    const pages = []; let i = 0, ok = true;
    for (let k = 0; k < n; k++) {
      const left = words.slice(i), share = left.join(' ').length / (n - k);
      let best = left.length, acc = 0, bestScore = Infinity;
      if (k < n - 1) for (let j = 1; j < left.length; j++) {
        acc += left[j - 1].length + 1;
        const page = left.slice(0, j).join(' '); if (lines(page) > maxLines) break;
        const score = Math.abs(acc - share) - (/[.!?…,]["’”)]*$/.test(left[j - 1]) ? (/[,]$/.test(left[j - 1]) ? 8 : bonus) : 0);
        if (score < bestScore) { bestScore = score; best = j; }
      }
      const page = left.slice(0, best).join(' '); if (lines(page) > maxLines) { ok = false; break; }
      pages.push(page); i += best;
    }
    if (ok && i >= words.length) return pages;
  }
  return [text];
}

const PH = {
  mortar() {
    const g = new THREE.Group();
    const prof = [[0, 0], [0.03, 0], [0.068, 0.004], [0.075, 0.03], [0.072, 0.07], [0.062, 0.07], [0.06, 0.035], [0.035, 0.018], [0, 0.018]].map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(prof, 28), mat(0x9a948c, { roughness: 0.95 }), 'MortarBody'));
    return g;
  },
  pestle() {
    const g = new THREE.Group();
    const m = mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.17, 14), mat(0xb6aea2, { roughness: 0.9 }));
    m.position.y = 0.085; g.add(m);
    const tip = mesh(new THREE.SphereGeometry(0.02, 14, 10), mat(0xb6aea2, { roughness: 0.9 })); tip.position.y = 0; g.add(tip);
    return g;
  },
  board() { const m = mesh(new THREE.BoxGeometry(0.33, 0.024, 0.225), mat(0xb88552)); m.position.y = 0.012; const g = new THREE.Group(); g.add(m); return g; },
  knife() {
    const g = new THREE.Group();
    const blade = mesh(new THREE.BoxGeometry(0.11, 0.002, 0.024), mat(0xd9dde2, { metalness: 0.8, roughness: 0.25 })); blade.position.x = -0.06; g.add(blade);
    const handle = mesh(new THREE.BoxGeometry(0.07, 0.012, 0.018), mat(0x4a2d1a)); handle.position.x = 0.03; g.add(handle);
    return g;
  },
  mold(shape) {
    const g = new THREE.Group();
    const tray = mesh(new THREE.CylinderGeometry(0.07, 0.072, 0.03, 32, 1, true), mat(0xc7c9cc, { metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide })); tray.position.y = 0.015; g.add(tray);
    const bottom = mesh(new THREE.CircleGeometry(0.07, 32).rotateX(-Math.PI / 2), mat(0xb5b8bc, { metalness: 0.6, roughness: 0.4 })); bottom.position.y = 0.002; g.add(bottom);
    return g;
  },
  lid() {
    const g = new THREE.Group();
    const top = mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.012, 32), mat(0xc7c9cc, { metalness: 0.6, roughness: 0.35 })); g.add(top);
    const knob = mesh(new THREE.SphereGeometry(0.016, 14, 10), mat(0xe0a05a)); knob.position.y = 0.018; knob.name = 'LidHandle'; g.add(knob);
    return g;
  },
  basket() {
    const g = new THREE.Group();
    const prof = [[0, 0], [0.09, 0.005], [0.11, 0.06], [0.105, 0.065], [0.085, 0.012], [0, 0.012]].map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(prof, 20), mat(0x8a5a2e, { roughness: 1 })));
    return g;
  },
  fruit(id) { const g = new THREE.Group(); const m = mesh(new THREE.SphereGeometry(0.03, 18, 14), mat(ING[id].color, { roughness: 0.55 })); m.scale.set(1, 0.92, 1); m.position.y = 0.028; g.add(m); return g; },
  fruitHalf(id) {
    const g = new THREE.Group();
    const m = mesh(new THREE.SphereGeometry(0.03, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(ING[id].color, { side: THREE.DoubleSide })); g.add(m);
    const cut = mesh(new THREE.CircleGeometry(0.029, 18).rotateX(Math.PI / 2), mat(new THREE.Color(ING[id].color).lerp(new THREE.Color('#fffbe0'), 0.5))); cut.position.y = 0.0005; g.add(cut);
    // cut face up, dome underneath. v2 fix: the flipped dome used to hang below y = 0, i.e. inside the cutting board, so the
    // bergamot halves vanished right after the cut. Lift it by its radius so it rests on the board.
    g.rotation.x = Math.PI; g.position.y = 0.03;
    const w = new THREE.Group(); w.add(g); return w;
  },
  bottle(id) {
    const g = new THREE.Group(); const c = ING[id].color;
    const body = mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.085, 18), mat(0xd8e6ea, { transparent: true, opacity: 0.55, roughness: 0.1 })); body.position.y = 0.0425; g.add(body);
    const fill = mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.06, 16), mat(c, { roughness: 0.8 })); fill.position.y = 0.032; g.add(fill);
    const neck = mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.02, 14), mat(0xd8e6ea, { transparent: true, opacity: 0.55 })); neck.position.y = 0.095; g.add(neck);
    // v2: open bottle (no cork) until the new bottle asset arrives
    const lab = labelPlane(ING[id].name, 0.06); lab.position.set(0, 0.045, 0.031); g.add(lab);
    return g;
  },
  stick(id) {   // drawer items
    const g = new THREE.Group(); const c = ING[id].color;
    if (id === 'fir') {             // a fir sprig: a twig with rows of needles on both sides
      const st = mesh(new THREE.CylinderGeometry(0.0018, 0.0026, 0.11, 5), mat(0x6b4a2e)); st.rotation.z = Math.PI / 2; st.position.y = 0.006; g.add(st);
      const needle = new THREE.CylinderGeometry(0.0008, 0.0008, 0.018, 3), nm = mat(c);
      for (let i = 0; i < 22; i++) for (const sd of [-1, 1]) {
        const n = mesh(needle, nm); n.position.set(-0.05 + i * 0.0045, 0.006 + 0.002 * Math.sin(i), sd * 0.008); n.rotation.set(Math.PI / 2 - sd * 0.35, 0, sd * 0.5); g.add(n);
      }
    } else if (id === 'ginger') {
      for (let i = 0; i < 4; i++) { const b = mesh(new THREE.SphereGeometry(0.018 - i * 0.002, 12, 10), mat(c, { roughness: 0.9 })); b.position.set(-0.03 + i * 0.02, 0.016, Math.sin(i * 2) * 0.01); b.scale.set(1.2, 0.8, 0.9); g.add(b); }
    } else {
      const r = id === 'vanilla' ? 0.004 : 0.008, len = id === 'vanilla' ? 0.13 : 0.11;
      const m = mesh(new THREE.CylinderGeometry(r, r * 1.1, len, 10), mat(c, { roughness: 0.95 })); m.rotation.z = Math.PI / 2; m.position.y = r; g.add(m);
    }
    return g;
  },
  pieces(id) {
    const g = new THREE.Group(); const c = ING[id].color;
    for (let i = 0; i < 4; i++) {
      const m = id === 'fir' ? mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.022, 3).rotateZ(Math.PI / 2), mat(c))
        : id === 'ginger' ? mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 12), mat('#e9cf92'))
        : mesh(new THREE.BoxGeometry(0.03, 0.008, 0.008), mat(c));
      m.position.set((i - 1.5) * 0.018, 0.006, (i % 2) * 0.012); m.rotation.y = i; g.add(m);
    }
    return g;
  },
  eucaPot() {   // eucalyptus (was the fir pot; fir needles now live in the drawer chest): a few stems of round silver-green leaves
    const g = new THREE.Group();
    const pot = mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.06, 16), mat(0xb5603a)); pot.position.y = 0.03; g.add(pot);
    const plant = new THREE.Group(); plant.name = 'Plant_Eucalyptus'; plant.position.y = 0.06; g.add(plant);
    const leaf = new THREE.CircleGeometry(0.011, 12), lm = mat(ING.eucalyptus.color, { side: THREE.DoubleSide, roughness: 0.8 }), sm = mat(0x7d6a5a);
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * Math.PI * 2 + 0.4, lean = 0.18, h = 0.12 + (k % 2) * 0.03;
      const stem = new THREE.Group(); stem.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean); plant.add(stem);
      const st = mesh(new THREE.CylinderGeometry(0.0012, 0.0016, h, 4), sm); st.position.y = h / 2; stem.add(st);
      for (let i = 0; i < 6; i++) for (const sd of [-1, 1]) {
        const l = mesh(leaf, lm); l.position.set(sd * 0.009, 0.025 + i * (h - 0.03) / 6 + (sd > 0 ? 0.006 : 0), 0); l.rotation.set(0, a + sd * 0.3, sd * 0.4); l.scale.setScalar(1 - i * 0.07); stem.add(l);
      }
    }
    // (optimisation) the 48 leaves + 4 stems were 52 draw calls; the garden only ever wiggles / picks the plant as a whole,
    // so bake them into one leaf mesh and one stem mesh in the plant's own space
    plant.updateMatrixWorld(true);
    const inv = plant.matrixWorld.clone().invert(), parts = new Map();
    plant.traverse(o => { if (o.isMesh) (parts.get(o.material) || parts.set(o.material, []).get(o.material)).push(o); });
    for (const [m, list] of parts) {
      const geos = list.map(o => o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
      const merged = mergeGeometries(geos, false); geos.forEach(x => x.dispose()); if (!merged) continue;
      list.forEach(o => o.removeFromParent()); plant.add(mesh(merged, m));
    }
    for (const c of [...plant.children]) if (c.isGroup && !c.children.length) plant.remove(c);
    g.userData.plant = plant; return g;
  },
  bathbomb(shape, color) {
    const g = new THREE.Group(); const m = mat(color, { roughness: 0.85 });
    const add = (geo, y = 0, s) => { const x = mesh(geo, m); x.position.y = y; if (s) x.scale.copy(s); g.add(x); return x; };
    if (shape === 'tree') add(new THREE.ConeGeometry(0.04, 0.08, 18), 0.04);
    else if (shape === 'santa') { add(new THREE.SphereGeometry(0.035, 20, 16), 0.035); const hat = mesh(new THREE.ConeGeometry(0.025, 0.04, 16), mat('#d23c3c')); hat.position.y = 0.075; g.add(hat); }
    else if (shape === 'round') add(new THREE.SphereGeometry(0.038, 22, 18), 0.038);
    else if (shape === 'snowman') { add(new THREE.SphereGeometry(0.03, 18, 14), 0.03); add(new THREE.SphereGeometry(0.021, 18, 14), 0.075); }
    else {
      const sh = new THREE.Shape();
      if (shape === 'snowflake') { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, r = i % 2 ? 0.018 : 0.042; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(r, 0); } }
      else { // gingerbread person
        sh.absarc(0, 0.032, 0.015, 0, Math.PI * 2, false);
        const b = new THREE.Shape(); b.moveTo(-0.012, 0.02); b.lineTo(-0.04, 0.012); b.lineTo(-0.04, 0.0); b.lineTo(-0.014, 0.004);
        b.lineTo(-0.026, -0.04); b.lineTo(-0.012, -0.042); b.lineTo(0, -0.016); b.lineTo(0.012, -0.042); b.lineTo(0.026, -0.04);
        b.lineTo(0.014, 0.004); b.lineTo(0.04, 0.0); b.lineTo(0.04, 0.012); b.lineTo(0.012, 0.02); b.closePath();
        const geo = new THREE.ExtrudeGeometry([sh, b], { depth: 0.02, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 });
        geo.rotateX(-Math.PI / 2); geo.translate(0, 0.003, 0); add(geo); return g;
      }
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 });
      geo.rotateX(-Math.PI / 2); geo.translate(0, 0.003, 0); add(geo);
    }
    return g;
  },
  decorPlace(d) {
    const g = new THREE.Group();
    if (d.star) {
      const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.008 : 0.02; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      const m = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false }), mat(d.color, { metalness: 0.6, roughness: 0.3, emissive: new THREE.Color(d.color).multiplyScalar(0.25) })); m.position.y = 0.02; g.add(m);
    } else {
      const m = mesh(new THREE.SphereGeometry(0.022, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), mat(d.color, { side: THREE.DoubleSide, roughness: 1 })); m.position.y = 0.022; g.add(m);
    }
    return g;
  },
  shaker(d) {
    const g = new THREE.Group();
    const b = mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.07, 16), mat(0xf2ead8)); b.position.y = 0.035; g.add(b);
    const cap = mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.018, 16), mat(d.color, { metalness: 0.4, roughness: 0.4 })); cap.position.y = 0.079; g.add(cap);
    const lab = labelPlane(d.label, 0.05); lab.position.set(0, 0.035, 0.023); g.add(lab);
    return g;
  },
  wrapPaper(tex) {
    const g = new THREE.Group();
    const m = mesh(new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0xc8333a, roughness: 0.8, side: THREE.DoubleSide }));
    m.position.y = 0.002; g.add(m);
    const handle = mesh(new THREE.BoxGeometry(0.06, 0.008, 0.02), mat(0xffd34d, { emissive: new THREE.Color(0x553300) }), 'WrapHandle');
    handle.position.set(0, 0.006, 0.15); g.add(handle);
    g.userData.handle = handle; return g;
  },
  // v2: a nicer wrapped box: softly rounded edges, satin ribbon with a sheen, a two-loop bow with tails, paper creases at the edges
  giftBox(tex, ribbon = '#ffd34d') {
    const g = new THREE.Group(), B = 0.11, H = 0.09;
    const box = mesh(new RoundedBoxGeometry(B, H, B, 2, 0.006), new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0xc8333a, roughness: 0.62, metalness: 0.02 }));
    box.position.y = H / 2; g.add(box);
    const rm = new THREE.MeshPhysicalMaterial({ color: ribbon, roughness: 0.38, metalness: 0.15, sheen: 1, sheenColor: new THREE.Color('#fff6dc'), sheenRoughness: 0.35, clearcoat: 0.3, clearcoatRoughness: 0.4 });
    const r1 = mesh(new RoundedBoxGeometry(B + 0.004, H + 0.003, 0.02, 1, 0.0015), rm); r1.position.y = H / 2; g.add(r1);
    const r2 = mesh(new RoundedBoxGeometry(0.02, H + 0.003, B + 0.004, 1, 0.0015), rm); r2.position.y = H / 2; g.add(r2);
    const bow = new THREE.Group(); bow.position.y = H + 0.004; g.add(bow);
    for (const sg of [-1, 1]) {
      const loop = mesh(new THREE.TorusGeometry(0.019, 0.005, 8, 22), rm); loop.scale.set(1.25, 0.75, 0.55);
      loop.position.set(sg * 0.02, 0.012, 0); loop.rotation.set(0, 0, sg * 0.45); bow.add(loop);
      const tail = mesh(new THREE.BoxGeometry(0.012, 0.0015, 0.045), rm); tail.position.set(sg * 0.012, 0.002, 0.022); tail.rotation.set(0.25, sg * 0.5, 0); bow.add(tail);
    }
    const knot = mesh(new THREE.SphereGeometry(0.008, 12, 8), rm); knot.scale.set(1, 0.8, 0.9); knot.position.y = 0.008; bow.add(knot);
    g.userData.lidParts = [bow]; g.userData.ribbons = [r1, r2]; g.userData.bow = bow; return g;
  },
  // v2: the wrapping paper you fold yourself: a base square under the bath bomb and four flaps (a wall + a top half each) that
  // fold up one by one when you touch their tab
  foldWrap(tex) {
    const g = new THREE.Group(), B = 0.112, Hh = 0.092, T = 0.06;
    const m = new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0xc8333a, roughness: 0.7, side: THREE.DoubleSide });
    const base = mesh(new THREE.PlaneGeometry(B, B).rotateX(-Math.PI / 2), m); base.position.y = 0.002; g.add(base);
    const flaps = [];
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach((a, i) => {
      const piv = new THREE.Group(); piv.rotation.y = a; piv.position.set(Math.cos(a) * B / 2, 0.002 + i * 0.0004, -Math.sin(a) * B / 2); g.add(piv);
      const W = Hh + i * 0.0014;                                             // later flaps sit a hair higher (no z-fight); the wall reaches the hinge so there is no gap at the fold
      const wall = mesh(new THREE.PlaneGeometry(W, B).rotateX(-Math.PI / 2).translate(W / 2, 0, 0), m); piv.add(wall);
      const hinge = new THREE.Group(); hinge.position.x = W; piv.add(hinge);
      const top = mesh(new THREE.PlaneGeometry(T, B).rotateX(-Math.PI / 2).translate(T / 2, 0, 0), m); hinge.add(top);
      const tab = mesh(new THREE.BoxGeometry(0.018, 0.008, 0.05), mat(0xffd34d, { emissive: new THREE.Color(0x664400) }), 'FoldTab');
      tab.material.visible = false;                                          // not drawn: an invisible grab target at the flap's end (ring marks it)
      tab.position.set(T - 0.006, 0.004, 0); tab.visible = false; hinge.add(tab);
      flaps.push({ piv, hinge, tab });
    });
    g.userData.flaps = flaps;
    // one continuous sheet: every panel takes its texture coordinates from where it lies on the flat cross, so the pattern
    // runs on across the folds instead of restarting on each panel
    g.updateMatrixWorld(true); const pv = new THREE.Vector3();
    g.traverse(o => { if (!o.isMesh || o.material !== m) return;
      const P = o.geometry.attributes.position, U = o.geometry.attributes.uv;
      for (let k = 0; k < P.count; k++) { pv.fromBufferAttribute(P, k).applyMatrix4(o.matrixWorld); U.setXY(k, pv.x / B + 0.5, -pv.z / B + 0.5); }
      U.needsUpdate = true; });
    const spool = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 16).rotateZ(Math.PI / 2), mat(0xd8a63a, { metalness: 0.4, roughness: 0.35, emissive: new THREE.Color(0x332200) }), 'RibbonSpool');
    spool.position.set(0, Hh + 0.03, 0); spool.visible = false; g.add(spool);
    g.userData.spool = spool;
    return g;
  },
  envelope() {
    const g = new THREE.Group();
    const m = mesh(new THREE.BoxGeometry(0.12, 0.004, 0.085), mat(0xf3e6cc)); m.position.y = 0.002; g.add(m);
    const seal = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.003, 16), mat(0xb8322c)); seal.position.y = 0.0055; g.add(seal);
    return g;
  },
  basinBowl() {        // CONVEYOR: a stone basin standing on the basin table (no pedestal)
    const g = new THREE.Group();
    const prof = [[0, 0], [0.13, 0], [0.2, 0.04], [0.235, 0.12], [0.24, 0.15], [0.225, 0.15], [0.205, 0.105], [0.12, 0.05], [0, 0.05]].map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(prof, 40), mat(0x8a8276, { roughness: 0.9 })));
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.212, 40).rotateX(-Math.PI / 2), waterMaterial({ half: [0.212, 0.212, 0.212] }));   // GLSL water (shaderfx.js)
    water.position.y = 0.125; water.name = 'BasinWater'; g.add(water);
    g.userData.water = water; return g;
  },
  basin() {
    const g = new THREE.Group();
    const ped = mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.72, 16), mat(0x7d7468, { roughness: 1 })); ped.position.y = 0.36; g.add(ped);
    const prof = [[0, 0.72], [0.12, 0.72], [0.22, 0.8], [0.24, 0.86], [0.225, 0.86], [0.2, 0.81], [0.1, 0.76], [0, 0.76]].map(([r, y]) => new THREE.Vector2(r, y));
    g.add(mesh(new THREE.LatheGeometry(prof, 32), mat(0x8a8276, { roughness: 0.9 })));
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3fa7d6, emissive: 0x1a6aa0, emissiveIntensity: 0.9, roughness: 0.1, transparent: true, opacity: 0.9 }));
    water.position.y = 0.835; water.name = 'BasinWater'; g.add(water);
    g.userData.water = water; return g;
  },
  // Nicolas's speech bubble: the chalkboard DialoguePanel from rush-xr-ui (types its own text). Floats above him and
  // faces the player (works in VR). It quacks like a Panel (mesh / w / h / hitUV) so a click, a pointing pinch or a
  // fingertip anywhere on it = next line.
  talkPanel() {
    const board = new DialoguePanel();                  // the asset as it is (its own board, font, typing speed)
    const S = 1.55;                                      // only placed bigger, so it reads above Santa from the desk
    board.scale.setScalar(S);
    board.traverse(o => { if (o.isMesh) { o.material.depthTest = false; o.material.toneMapped = false; o.material.transparent = true; o.renderOrder = o.renderOrder < 0 ? 10 : 11; } });   // transparent: drawn after the frosted window, not under it
    const panel = { mesh: board, w: 0.46, h: 0.46 * 661 / 1550, board, hitUV: () => 'next' };
    board.userData.panel = panel;
    return panel;
  }
};

// real models from the space package (modules/kitchen.js): bottles, knife and lemon replace the placeholders,
// everything the flow does with them (pour, cut, squeeze) stays the same. Bergamot has no model yet.
function useSpaceModels(K) {
  if (!K || PH.spaceModels) return; PH.spaceModels = true;
  const KEY = { fairySugar: 'fairy', starDust: 'stardust', benzoin: 'benzoin', turmeric: 'turmeric', coconutOil: 'coconut' };
  const bottle = PH.bottle, fruit = PH.fruit, half = PH.fruitHalf;
  const onFloor = (o, y) => { o.position.y = y; const g = new THREE.Group(); g.add(o); return g; };   // flow models stand on y = 0
  PH.bottle = (id) => KEY[id] ? (b => onFloor(bottleFx(b, KEY[id]), b.userData.base))(K.makeBottle(KEY[id])) : bottle(id);
  PH.knife = () => onFloor(K.makeKnife(), 0.002);
  PH.fruit = (id) => id === 'lemon' ? onFloor(K.makeLemon(), K.LEMON_R()) : fruit(id);
  PH.fruitHalf = (id) => id === 'lemon' ? onFloor(K.lemonHalf(1), K.LEMON_LEN / 2) : half(id);
}

// Bottle looks on top of the oil-bottle-pack bottles (modules/oil-bottle.js keeps their glass, colours and name tags):
// twinkling glitter inside the fairy sugar and star dust bottles. (The old glass highlight streak is gone: the new frosted
// glass draws its own soft outline.)
const GLITTER = { fairy: '#fff0f6', stardust: '#f6efc8' };   // soft, a little of the powder's own tint
function bottleFx(b, key) {
  const col = GLITTER[key]; if (!col) return b;
  // glitter: points spread through the powder, each twinkling on its own beat. Pack units x S (the bottle's own scale):
  // the powder is the inner shell (half-width ~0.8) from the bottom (-1.15) up to its level (fill x 1.95 above that)
  const S = 0.056, N = 70, pos = new Float32Array(N * 3), fr = 0.78 * S, bot = -1.1 * S, lvl = (-1.15 + (b.userData.fill ?? 0.85) * 1.95) * S;
  const topY = Math.min(lvl, 0.45 * S);                                     // the straight body (the shoulder narrows above)
  for (let i = 0; i < N; i++) {
    // on the powder against the glass (squircle-ish: pushed out toward the corners), and on its top surface
    const a = Math.random() * Math.PI * 2, side = i < N * 0.75, c = Math.cos(a), sn = Math.sin(a), e = 2 / 4.6;
    const rr = side ? fr : fr * 0.8 * Math.sqrt(Math.random());
    const x = side ? rr * Math.sign(c) * Math.abs(c) ** e : Math.cos(a) * rr, z = side ? rr * Math.sign(sn) * Math.abs(sn) ** e : Math.sin(a) * rr;
    const y = side ? bot + Math.random() * (topY - bot) : lvl - 0.003;
    pos.set([x, y, z], i * 3);
  }
  // the twinkle runs in the shader (modules/shaderfx.js): each point flashes into a little star on its own beat
  const pts = glitterPoints(pos, col, 0.006);
  pts.name = 'Glitter'; pts.frustumCulled = false; pts.raycast = () => {}; b.add(pts);   // never picked (Points pick within 1 m)
  return b;
}
const bottleCap = (o, open) => o?.traverse(c => c.userData.setCapOpen?.(open));   // the cork comes out while a bottle is in hand

// which hand motion the guide board shows. Only these moments get one: pouring a bottle into the mortar (pour),
// pulling an ingredient drawer open (grab, set in naturalsHint), plucking a herb from the pots on the shelf to the left (pinch, naturalsHint), pounding in the mortar (pound = the pestle tapping straight up and down) and pressing
// the filled mold (press). Every other step hides the board.
function guideFor(title = '') {
  if (title.startsWith('03 Gather')) return 'pour';
  if (title.startsWith('05 Pound')) return 'pound';
  if (title.startsWith('06 Press')) return 'press';
  return null;
}

// ================================================================== the flow
export class Flow {
  constructor(ctx) {
    Object.assign(this, ctx);        // scene, root, camera, renderer, rig, garden, canvas, fire, toast, hintEl, P, cast
    this.toast = () => {};
    if (this.garden) { const h = this.garden.onHarvest; this.garden.onHarvest = (...a) => { h?.(...a); Foley.pluck(a[2]?.mesh ? wp(a[2].mesh) : null); }; }   // plucking leaves / petals (푝푝)           // no plain text notices ("…넣기 완료" etc.); only the red wrong-ingredient card is kept
    this.group = new THREE.Group(); this.group.name = 'Flow'; this.scene.add(this.group);
    this.fx = new GpuParticles(this.scene);
    this.stream = new PourStream(this.scene);                                 // the oil bottles' pour (bottle pack)
        this.tweens = []; this.timers = []; this.follows = []; this.floaters = []; this.markers = [];
    this.panels = []; this.grabs = []; this.zones = {};
    this.mouseObj = null; this.mouseDepth = 0.42; this.tiltKey = false; this.tiltAmt = 0;
    this.pressHold = null;
    this.s = { step: 'dark', emotion: null, recipe: null, recipeId: null, done: new Set(), pounds: 0, pourT: 0 };
    this.assets = {};
    // gift-wrap patterns from the PaperRollRack pack (assets/wrap); each recipe gets one, the gift from the other Santa another
    this.wrapBase = {};
    for (const [k, w] of Object.entries(WRAPS)) new THREE.TextureLoader().load(w.file, t => { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; this.wrapBase[k] = t; }, undefined, () => {});
    useSpaceModels(window.Kitchen);
    if (this.layout) for (const [k, v] of Object.entries(this.layout)) L[k] = v?.isVector3 ? v.clone() : v;   // index.html can move stations
    this.loadManifest();
    this.build();
    this.bindInput();
    this.setHint('', '');
    this.prewarmWhenReady();
    // the headset draws with other settings (no shadows, straight to the display): warm up again under the VR logo
    const rewarm = () => { this.warmDone = null; this.litWarmScene = true; setTimeout(() => this.prewarm(), 300); };
    this.renderer.xr.addEventListener('sessionstart', rewarm);
    this.renderer.xr.addEventListener('sessionend', rewarm);
  }

  // ---------------------------------------------------------------- asset overrides (assets/manifest.json)
  async loadManifest() {
    try {
      const r = await fetch('assets/manifest.json', { cache: 'no-cache' }); if (!r.ok) return;
      const m = await r.json(); this.manifest = m;
      if (m.content) await this.loadContent(m.content);
      for (const [name, file] of Object.entries(m.images || {})) {
        const img = new Image(); img.onload = () => { IMAGES[name] = img; Panel.all.filter(p => p.mesh.name === name).forEach(p => p.redraw()); }; img.src = file;
      }
      const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/libs/draco/');
      this.gltf = new GLTFLoader().setDRACOLoader(draco);
      for (const o of this.made || []) this.applyAsset(o);
    } catch (e) { if (this.manifest) console.warn('manifest', e); /* no manifest yet: placeholders stay */ }
  }
  async loadContent(file) {      // texts: ingredient names, emotions, recipes, Nicolas's opening lines (merged by id)
    try {
      const c = await (await fetch(file, { cache: 'no-cache' })).json();
      if (c.opening) Object.assign(OPENING, c.opening);
      for (const [id, v] of Object.entries(c.ingredients || {})) ING[id] = Object.assign(ING[id] || {}, v);
      for (const [id, v] of Object.entries(c.recipes || {})) RECIPES[id] = Object.assign(RECIPES[id] || {}, v);
      for (const e of c.emotions || []) { const o = EMOTIONS.find(x => x.id === e.id); o ? Object.assign(o, e) : EMOTIONS.push(e); }
      Panel.all.forEach(p => p.redraw());
    } catch (e) { console.warn('content', e); }
  }
  // sounds: assets/manifest.json "sounds": { event: file } (missing = silent)
  sfx(name, { loop = false, volume = 1 } = {}) {
    const f = this.manifest?.sounds?.[name]; if (!f) return null;
    try { const a = new Audio(f); a.loop = loop; a.volume = volume; a.play().catch(() => {}); return a; } catch (e) { return null; }
  }
  make(id, builder) {
    const holder = new THREE.Group(); holder.name = 'Asset_' + id; holder.userData.assetId = id;
    const ph = builder(); ph.name = 'Placeholder_' + id; holder.add(ph); holder.userData.placeholder = ph;
    (this.made ||= []).push(holder);
    if (this.manifest) this.applyAsset(holder);
    return holder;
  }
  useModel(holder, obj) {   // a LUSH module part replaces a placeholder (in the holder's place: grabbing, zones, homes stay as they are)
    if (!obj) return; obj.removeFromParent();
    const ph = holder.userData.placeholder; if (ph) ph.visible = false;
    holder.add(obj); holder.userData.swapped = true;
  }
  applyAsset(holder) {
    const id = holder.userData.assetId, file = this.manifest?.models?.[id]; if (!file || holder.userData.swapped) return;
    holder.userData.swapped = true;
    this.gltf.load(file, (g) => {
      const ph = holder.userData.placeholder, model = g.scene;
      const pb = new THREE.Box3().setFromObject(ph), size = pb.getSize(V()), mb = new THREE.Box3().setFromObject(model), ms = mb.getSize(V());
      const fit = this.manifest.fit?.[id] ?? 'contain';
      if (fit !== 'none') { const k = Math.min(size.x / ms.x || 1, size.y / ms.y || 1, size.z / ms.z || 1); model.scale.multiplyScalar(k); }
      model.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      ph.visible = false; holder.add(model);
    }, undefined, (e) => console.warn('asset', id, e));
  }

  // load a GLB into a make() holder in place of its placeholder (fix = orient / scale the model in the holder's space)
  swapModel(holder, file, fix) {
    (this.modelLoader ||= new GLTFLoader()).load(file, (g) => {
      const m = g.scene; fix?.(m);
      m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      const ph = holder.userData.placeholder; if (ph) ph.removeFromParent();
      holder.userData.swapped = true; holder.add(m);
      holder.userData.bladeLen = 0;                                          // the knife's blade length is measured again from the model
    }, undefined, (e) => console.warn('model', file, e));
  }

  // ---------------------------------------------------------------- build the stations
  build() {
    const G = this.group;
    // recipe book (open book: two page panels on a cover)
    this.book = new THREE.Group(); this.book.name = 'RecipeBook';
    const cover = this.make('book', () => { const g = new THREE.Group(); const c = mesh(new THREE.BoxGeometry(0.44, 0.012, 0.29), mat(0x7a1f22)); c.position.y = -0.007; g.add(c); return g; });
    this.book.add(cover);
    this.pages = new Panel({ w: 0.42, h: 0.27, px: 1400, transparent: false, name: 'BookPages', draw: (g, P) => this.drawBook(g, P) });
    this.pages.mesh.rotation.x = -Math.PI / 2; this.pages.mesh.position.y = 0.0015; this.book.add(this.pages.mesh);
    this.book.position.copy(L.book); this.book.rotation.y = Math.PI / 2;     // reads from the player side (+x)
    this.book.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -BOOK_TILT));   // leans back so the pages face the player
    this.book.scale.setScalar(0.75);
    G.add(this.book); this.bookHome = { pos: this.book.position.clone(), quat: this.book.quaternion.clone(), scale: this.book.scale.clone() };
    // the placeholder book (cover + canvas pages) is never shown: only the LUSH recipe book module appears (loadRecipeBook)
    for (const c of this.book.children) c.visible = false;
    this.loadRecipeBook();

    // work tools
    this.mortar = this.make('mortar', PH.mortar); this.mortar.position.copy(L.mortar); this.mortar.scale.setScalar(MORTAR_SCALE); G.add(this.mortar);   // 1.5× the module's size (contents, powder heap, zone offset scale with it)
    this.contents = new THREE.Mesh(new THREE.CircleGeometry(0.058, 24).rotateX(-Math.PI / 2), mat(0xf4f1ff, { roughness: 1 }));
    this.contents.position.y = 0.02; this.contents.visible = false; this.mortar.add(this.contents);
    this.zones.mortar = { obj: this.mortar, off: V(0, 0.07, 0), r: 0.11 * MORTAR_SCALE, hover: 0.14 + 0.07 * (MORTAR_SCALE - 1) };   // off is local: the rim at any scale
    this.pestle = this.make('pestle', PH.pestle); this.pestle.position.copy(L.pestle); this.pestle.rotation.z = Math.PI / 2; G.add(this.pestle);
    loadTool('mortar').then(m => {                                           // the stone mortar + wooden pestle replace the placeholders
      if (!m) return;
      const bowl = m.getObjectByName('Mortar_Bowl'), pestle = m.getObjectByName('Mortar_Pestle'), powder = m.getObjectByName('Mortar_Powder');
      this.useModel(this.mortar, bowl);
      if (pestle) { pestle.position.set(0, 0, 0); pestle.quaternion.identity(); this.useModel(this.pestle, pestle); }   // tip at the origin, like the placeholder
      if (powder) {                                                          // the finished powder heap, tinted per recipe (shown when the stirring is done)
        powder.material = powder.material.clone(); powder.visible = false; this.mortar.add(powder); this.mortarPowder = powder;
      }
      this.warm([this.mortar, this.pestle]);
    });
    this.board = this.make('board', PH.board); this.board.position.copy(L.board); this.board.rotation.y = Math.PI / 2; G.add(this.board);
    this.zones.board = { obj: this.board, off: V(0, 0.02, 0), r: 0.19, hover: 0.07 };
    this.knife = this.make('knife', PH.knife); G.add(this.knife);
    this.buildKnifeBlock();                                                  // the knife starts in its block (pose set there)
    // real models for the cutting board and the knife (assets/models); the placeholders stay until they have loaded
    this.swapModel(this.board, 'assets/models/doma.glb', (m) => {              // board: long side on x, lying on y = 0; scaled down to the placeholder's footprint
      m.scale.setScalar(1.5 * Math.min(0.22 / 0.464, 0.15 / 0.268, 0.016 / 0.034));   // 1.5x the old placeholder size
    });
    this.swapModel(this.knife, 'assets/models/knife.glb', (m) => {             // modelled blade +x, edge -y, on its edge: lay it flat as the
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)));   // code expects (blade -x, edge -z)
      m.position.y = 0.004;
    });
    this.mold = null;   // made once the recipe is known
    // back shelf: bottles + fruit basket + fir pot
    this.bottles = {};
    for (const [id, [x, z, y, rot]] of Object.entries(L.bottles)) {   // [x, z] on the desk, or [x, z, floorY, yaw] (shelf of the space package)
      const b = this.make('bottle_' + id, () => PH.bottle(id)); b.position.set(x, y ?? DESK_Y, z); b.rotation.y = rot ?? Math.PI / 2; G.add(b);
      b.userData.ing = id; this.bottles[id] = b;
    }
    this.basket = this.make('basket', PH.basket); this.basket.position.copy(L.basket); G.add(this.basket);
    this.fruits = {};
    [['bergamot', -0.035], ['lemon', 0.035]].forEach(([id, dz]) => this.spawnFruit(id, dz, false));
    const euca = this.make('eucaPot', PH.eucaPot); euca.position.copy(L.firPot); G.add(euca);
    if (this.drawerSet?.topPoint) {                                          // on the desk, right beside the drawer chest's Cinnamon end (the herb pots' tray is on its top)
      const ds = this.drawerSet, p = ds.topPoint(1), q = ds.topPoint(-1), r = new THREE.Box3().setFromObject(euca).getSize(V()).x / 2;
      const along = p.clone().sub(q).setY(0).normalize(), front = ds.worldDir().setY(0).normalize();
      p.addScaledVector(along, r + 0.02).addScaledVector(front, EUCA_FWD); p.y = DESK_Y; euca.position.copy(p);
    }
    const eucaPlant = euca.userData.placeholder.userData.plant; if (eucaPlant && this.garden) this.garden.addPlant(eucaPlant, 'eucalyptus');
    // drawers of the bookcase: each holds one ingredient
    this.drawers = [];
    const ds = this.drawerSet;            // the painted cabinet of the space package (drawers.js) moves front + knob + name tag together
    if (ds?.drawers?.length) {
      ds.drawers.filter(x => /^Drawer00[2-7]$/.test(x.name)).sort((a, b) => a.name.localeCompare(b.name)).forEach((x, i) => {
        const id = L.drawers[i]; if (!id) return;
        const front = x.parts[0].o, plate = x.parts.find(p => /^NameTag/.test(p.o.name))?.o || front;
        const c = new THREE.Box3().setFromObject(front).getCenter(V());
        const d = { obj: front, ds: x, id, c, tag: plate, open: false, item: null, stock: [] };
        this.drawers.push(d);
        this.knobGrab(d);
      });
    } else {
      const dObjs = []; this.root.traverse(o => { if (/^Drawer00[2-7]$/.test(o.name)) dObjs.push(o); });
      dObjs.sort((a, b) => a.name.localeCompare(b.name));
      dObjs.forEach((d, i) => {
        const id = L.drawers[i]; if (!id) return;
        d.updateWorldMatrix(true, true);
        const c = new THREE.Box3().setFromObject(d).getCenter(V());
        const tag = labelPlane(ING[id].name, 0.07); tag.position.set(c.x, c.y + 0.0, 0.738); tag.rotation.y = Math.PI; G.add(tag);
        const p0 = d.position.clone(), local = d.parent.worldToLocal(c.clone().add(V(0, 0, -0.11))).sub(d.parent.worldToLocal(c.clone()));
        this.drawers.push({ obj: d, id, c, tag, p0, open: false, delta: local, item: null, stock: [] });
      });
    }
    // CONVEYOR (modules/conveyor.js): table 1 = this desk; table 2 = wrapping (the paper rolls from the bookshelf on it);
    // table 3 = a water basin. Tables 2 and 3 wait behind the right wall. The fireplace no longer takes part: it just glows.
    this.conv = createConveyor({ scene: this.scene, root: this.root, colliders: this.colliders || [], garden: this.garden });
    this.table2 = this.conv.deskCopy('Table2_Wrapping');
    // the old paper rolls of room.glb are replaced by the interactive rack (loadPaperRack)
    this.root.getObjectByName('PaperRollRack')?.removeFromParent();
    this.loadPaperRack();
    this.table3 = this.conv.deskCopy('Table3_Basin');
    this.basin = this.make('basin', PH.basinBowl); this.basin.position.copy(L.basin); this.table3.add(this.basin); this.conv.clip(this.basin);
    // the point in the middle of the water (markers, drop zone); moved onto the vanity's water once it has loaded
    this.basinAnchor = new THREE.Object3D(); this.basinAnchor.position.copy(L.basin).add(V(0, 0.125, 0)); this.table3.add(this.basinAnchor);
    this.zones.basin = { obj: this.basinAnchor, off: V(0, 0.01, 0), r: 0.22, hover: 0.12 };
    this.loadVanity();

    // floating hint panel for VR (PC uses the DOM hint)
    this.hint = new Panel({ w: 0.5, h: 0.15, px: 1000, name: 'HintPanel', draw: (g, P) => {
      const st = P.state; if (!st.title && !st.body) return;
      P.round(6, 6, P.W - 12, P.H - 12, 26); g.fillStyle = 'rgba(20,14,10,.82)'; g.fill(); g.lineWidth = 4; g.strokeStyle = st.accent || '#e0a05a'; g.stroke();
      const y = P.text(st.title || '', 34, 26, { size: 36, weight: 700, color: st.accent || '#ffd9a8' });
      P.text(st.body || '', 34, y + 4, { size: 26, color: '#f3e7d6', maxW: P.W - 68, lineH: 34 });
    } });
    this.hint.mesh.visible = false; this.scene.add(this.hint.mesh);

    // grabbables (registered with the herb garden's input hub)
    this.grab(this.pestle, { modes: ['fist', 'pinch'], reach: 0.05, tip: V(0, 0, 0) });
    this.grab(this.knife, { modes: ['pinch', 'fist'], reach: 0.05 });
    this.grab(this.mortar, { modes: ['fist', 'pinch'], reach: 0.05, enabled: false });
    for (const b of Object.values(this.bottles)) this.grab(b, { modes: ['fist', 'pinch'], reach: 0.04 });
    for (const f of Object.values(this.fruits)) this.grab(f, { modes: ['pinch', 'fist'], reach: 0.04 });
    this.fruitDz = { bergamot: -0.035, lemon: 0.035 };
    // the herb garden tells us when a picked leaf/petal is let go: into the mortar?
    if (this.garden) this.garden.onItemDrop = (it) => this.onHerbDrop(it);
    // VR: point at something out of reach and pinch -> drawers open, buttons press (herbs.js draws the hand ray)
    if (this.garden) { this.garden.rayTargets = () => this.clickables(); this.garden.onRayPick = (h, slot) => this.clickHit(h, slot); }
    // VR: pointing and pinching only pulls things that fell on the room floor; everything else is taken by reaching for it
    if (this.garden) this.garden.rayFilter = (o) => { const b = new THREE.Box3().setFromObject(o); return !b.isEmpty() && b.max.y < 0.45; };
    if (this.garden) { this.garden.blockers.push(this.pages.mesh); }
  }

  // a whole fruit in the basket (again after one was cut: free play, the basket never runs out)
  spawnFruit(id, dz = this.fruitDz?.[id] ?? 0, grab = true) {
    const f = this.make('fruit_' + id, () => PH.fruit(id)); f.position.set(L.basket.x, DESK_Y + 0.012, L.basket.z + dz); this.group.add(f);
    f.userData.ing = id; this.fruits[id] = f;
    if (grab) { this.grab(f, { modes: ['pinch', 'fist'], reach: 0.04 }); const s0 = f.scale.clone(); f.scale.setScalar(0.01); this.tween(0.5, k => f.scale.copy(s0).multiplyScalar(Math.max(0.01, ease.back(k)))); }
    return f;
  }

  // The paper roll rack (PaperRollRack_Share): its glb (textures shrunk to 512 px, the small parts' normal maps dropped) and
  // its WrappingPaperRack module, which makes the paper come off a roll as it is pulled and tears it off. Loaded in the
  // background while the player makes the bath bomb; it stands on the wrapping table, which waits behind the right wall.
  // ---------------------------------------------------------------- the basin of table 3: the vanity from GiftBasin_Vanity
  // (assets/models/Vanity.glb, 12/07 final: wooden cabinet + tiled basin + candles / snow globe, one baked colour+AO texture, KTX2 + meshopt,
  // ~1.1만 triangles, 6 draw calls, no greenery). It stands on the floor in place of the copied desk and rides the conveyor like the other tables. Its water
  // gets the GLSL water (shaderfx.js). Loaded on the title screen and warmed up with everything else.
  basinWater() { return this.vanityWater || this.basin.userData.placeholder.userData.water; }
  // The demo's basin, as it is: BasinSim (waves + 2D fluid + dye/foam on the GPU) and BasinWaterFX (its water shader, bubbles,
  // sparkles), worked out in the vanity's own frame (= the demo's world; the vanity here stands turned and rides the belt).
  // BathBombs melts the bath bomb, BasinAudio is its sound (plop, splash, the hand-stirring slosh and bubble blips), Stirrer is the hand stirring.
  setupBasin(v, water) {
    v.updateMatrixWorld(true);
    water.geometry.boundingBox || water.geometry.computeBoundingBox();
    const lb = water.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().copy(v.matrixWorld).invert().multiply(water.matrixWorld));
    const center = V((lb.min.x + lb.max.x) / 2, lb.max.y, (lb.min.z + lb.max.z) / 2);
    const rect = { hx: water.userData.rect_hx ?? (lb.max.x - lb.min.x) / 2, hz: water.userData.rect_hz ?? (lb.max.z - lb.min.z) / 2, r: water.userData.corner_r ?? 0.008 };
    const quest = /OculusBrowser|Quest|Pico/i.test(navigator.userAgent);
    const sim = new BasinSim(this.renderer, { center, rect, quality: new URLSearchParams(location.search).get('q') || (quest ? 'mid' : 'high') });
    const fx = new BasinWaterFX(v, sim, { water: water.name, upper: null, fall: null, halo: null, spout: null, lower: null, frame: v });
    for (const m of [fx.waterMat, fx.bubbles.mat, fx.sparks.mat]) m.userData.warmShare = true;
    const pool = this.basinPool = { sim, fx, idle: 99, acc: 0, skip: 0, every: 6 };
    const audio = this.basinAudio = new BasinAudio(window.Audio3D?.ctx || null);
    // v2 perf: the candle glow light still turns on with table 3, but every shader is compiled for it ahead of time (warmTick:
    // a second pass with this light on). A light that appears changes the scene's light count, and three.js then needs a new
    // shader for every lit material in the room: compiled in that one frame, that was the long freeze when the basin came in.
    // It hangs in the scene (shown / placed in update()), so the warm-up can switch it on without showing table 3.
    const light = new THREE.PointLight(0xffcc88, 0.02, 1.6, 1.5); light.name = 'BasinGlow'; light.visible = false;
    light.userData.local = V(center.x, center.y + 0.1, center.z + 0.2); light.userData.frame = v;
    this.scene.add(light); this.basinLight = light; this.litWarmScene = true;
    this.basinBombs = new BathBombs({ scene: v, pools: [pool], audio, floorY: -10, light, onHaptic: (a, ms) => this.basinHaptic(null, a, ms) });
    this.basinStir = { mouse: new Stirrer(pool, this.basinBombs, audio), bomb: new Stirrer(pool, null, audio) };
    try { sim.step(1 / 60); fx.update(1 / 60, this.renderer); } catch (e) { console.warn('basin warm', e); }   // its shaders compile now, not on first touch
  }
  basinHaptic(hand, amp, ms) {          // hand: 'left' / 'right' (null = both)
    const list = [...(this.renderer.xr.getSession?.()?.inputSources || [])].filter(s => !hand || s.handedness === hand);
    for (const s of list) try { s.gamepad?.hapticActuators?.[0]?.pulse(amp, ms); } catch (e) { /* no haptics */ }
  }
  // world point -> the basin's frame (the vanity)
  basinLocal(p, out = V()) { return this.vanity.worldToLocal(out.copy(p)); }
  // the pointer ray on the water surface: the world point, or null when it misses the water
  basinRayHit(ray) {
    const P = this.basinPool; if (!P || !ray) return null;
    const y = this.vanity.localToWorld(V(0, P.fx.surfaceY, 0)).y;
    const hit = ray.intersectPlane(new THREE.Plane(V(0, 1, 0), -y), V()); if (!hit) return null;
    const l = this.basinLocal(hit);
    return P.sim.isInside(l.x, l.z, 0.01) ? hit : null;
  }
  // every frame while the basin table is in: stirring (fingertips / mouse / the held bath bomb), the bath bomb, the simulation
  basinTick(dt) {
    const P = this.basinPool; if (!P || !this.basinLive) return;
    this.untieTick();
    const sim = P.sim, fx = P.fx, Y = fx.surfaceY, bomb = this.recvBomb, _p = V();
    if (this.renderer.xr.isPresenting) {
      for (const s of this.garden?.hands || []) {
        if (!s.connected) continue;
        const st = s._basinStir ||= new Stirrer(P, this.basinBombs, this.basinAudio, (src, a, ms) => this.basinHaptic(src, a, ms));
        st.src = s.handedness || null;
        if (bomb && bomb.userData.holder === s) { st.reset(); continue; }          // that hand is stirring with the bath bomb
        const J = s.hand?.joints, tip = s.isHand && J?.['index-finger-tip'];
        st.feed(this.basinLocal(tip ? wp(tip) : wp(s.grip), _p), dt);           // 검지 끝 · 컨트롤러 끝으로 젓기
      }
    } else {
      const ray = this.mouseRay(), hit = this.mouseObj ? null : this.basinRayHit(ray);
      if (this.basinMouseDown && hit) this.basinStir.mouse.feed(this.basinLocal(hit, _p).setY(Y - 0.02), dt);
      else if (!this.basinMouseDown && hit) { P.idle = 0; const u = sim.toUv(...(() => { const l = this.basinLocal(hit, _p); return [l.x, l.z]; })()); sim.addWave(u.x, u.y, 0.012, -0.0012); }
    }
    // the bath bomb in the hand stirs the water like a hand does
    const b = this.basinBomb;
    if (b && b.state === 'held' && bomb?.visible) this.basinStir.bomb.feed(this.basinLocal(wp(bomb), _p), dt); else this.basinStir.bomb.reset();
    this.basinBombs.update(dt);
    P.idle += dt;
    if (P.idle < 6) { sim.step(dt); P.acc = 0; P.skip = 0; }
    else if (++P.skip >= P.every) { sim.step(P.acc + dt); P.acc = 0; P.skip = 0; }
    else P.acc += dt;
    fx.update(dt, this.renderer);
  }
  // v2: the vanity's counter comes up to the height of the other tables (0.79 m -> the desk top): everything above the
  // cabinet body moves up as it is, the cabinet body below it is stretched to fill the gap (still standing on the floor)
  liftVanity(v) {
    v.updateMatrixWorld(true);
    let top = 0; v.traverse(o => { if (o.isMesh && /^M_Vanity_Web/.test(o.material?.name || '')) top = Math.max(top, new THREE.Box3().setFromObject(o).max.y); });
    const vy = new THREE.Box3().setFromObject(v).min.y, k0 = top - vy, lift = LANE.top - (top - vy);
    if (!(top > 0) || Math.abs(lift) < 0.005) return;
    const cut = k0 - 0.09, s = (cut + lift) / cut;                         // below the counter's 9 cm: stretched; above: moved up
    const inv = new THREE.Matrix4().copy(v.matrixWorld).invert(), M = new THREE.Matrix4(), Mi = new THREE.Matrix4(), p = V(), done = new Set();
    v.traverse(o => {
      if (!o.isMesh || done.has(o.geometry)) return; done.add(o.geometry);
      const geo = o.geometry, a = geo.attributes.position;
      M.multiplyMatrices(inv, o.matrixWorld); Mi.copy(M).invert();
      const out = new Float32Array(a.count * 3);                            // (meshopt may have quantized it: always floats afterwards)
      for (let i = 0; i < a.count; i++) {
        p.fromBufferAttribute(a, i).applyMatrix4(M);
        const y = p.y - vy; p.y = vy + (y < cut ? y * s : y + lift);
        p.applyMatrix4(Mi); out[i * 3] = p.x; out[i * 3 + 1] = p.y; out[i * 3 + 2] = p.z;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
    });
  }
  async loadVanity() {
    const VAN = { model: 'assets/models/Vanity.glb?v=2' };
    try {
      const ktx2 = new KTX2Loader().setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/libs/basis/').detectSupport(this.renderer);
      const g = await new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder).loadAsync(VAN.model);
      ktx2.dispose();                                                         // its worker pool is not needed any more
      const v = g.scene; v.name = 'Vanity';
      let water = null;
      v.traverse(o => {
        if (!o.isMesh) return;
        const m = o.material; o.castShadow = o.receiveShadow = true;
        if (/^M_Vanity_Web/.test(m.name)) {                    // cabinet + tiles: one baked atlas (colour with AO baked in; the 12/07 model has no normal / ORM map)
          m.side = THREE.FrontSide; if (m.map) m.map.anisotropy = 4;
          if (m.aoMap) { m.roughnessMap = m.aoMap; m.roughness = 1; }        // ORM: green = roughness (the factor alone is 0 = mirror)
        }
        if (m.name === 'M_Web_Greens') { m.transparent = false; m.alphaTest = 0.45; m.depthWrite = true; m.side = THREE.DoubleSide; o.castShadow = false; }
        if (m.name === 'M_Web_Flame') { o.material = candleFlicker(new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff, toneMapped: false })); o.castShadow = false; }
        if (m.name === 'M_Web_Glass') {   // the snow globe, as in the asset: thin (16 %) glass that shows itself through its room reflections
          m.transparent = true; m.opacity = 0.16; m.roughness = 0.04; m.metalness = 0; m.depthWrite = false; m.side = THREE.FrontSide;
          m.envMap = globeEnv(this.renderer); m.envMapIntensity = 2.5 * 0.35;   // the asset: envMapIntensity 2.5 x scene.environmentIntensity 0.35
          o.renderOrder = 3; o.castShadow = false; }
        if (o.name === 'Vanity_Water') water = o;
      });
      this.liftVanity(v);
      // its front (+z in the model) toward the player (+x), in the middle of the lane, on the floor
      v.rotation.y = Math.PI / 2; v.position.set((LANE.x0 + LANE.x1) / 2, 0, LANE.stopZ);
      const t3 = this.table3;
      for (const c of [...t3.children]) if (/^Table3_Basin_/.test(c.name)) c.removeFromParent();   // the copied desk goes
      t3.userData.surfaces = [];
      this.basin.visible = false;
      t3.add(v); this.conv.live(v); t3.updateMatrixWorld(true);
      if (water) {
        const box = new THREE.Box3().setFromObject(water), ls = water.getWorldScale(V()).x;
        const ws = water.geometry.boundingBox || (water.geometry.computeBoundingBox(), water.geometry.boundingBox);
        const hx = Math.max(Math.abs(ws.min.x), Math.abs(ws.max.x)) * ls, hz = Math.max(Math.abs(ws.min.z), Math.abs(ws.max.z)) * ls;
        this.setupBasin(v, water);
        water.name = 'BasinWater';
        this.vanityWater = water;
        this.basinAnchor.position.copy(t3.worldToLocal(box.getCenter(V()).setY(box.max.y)));
        this.vanityTop = box.max.y + 0.03;                    // the counter around the basin (torn paper lands there)
      }
      this.conv.clip(v);
      this.vanity = v;
    } catch (e) { console.warn('vanity', e); this.vanityFailed = true; }
  }

  async loadPaperRack() {
    try {
      const rack = new WrappingPaperRack({
        model: RACK.model,
        rolls: RACK.rolls.map(([name, key, w]) => ({ name, image: WRAPS[key].file, tileWidth: WRAPS[key].tile, paperWidth: w, offsetU: 0, backColor: '#f3f0e8' })),
        interaction: { maxPull: 0.9, retractOnRelease: true, retractSpeed: 1.6, maxPieces: 2 }
      }, { renderer: this.renderer });
      await rack.load();
      this.mergeRackParts(rack);
      rack.root.scale.setScalar(RACK.scale);
      rack.root.rotation.y = Math.PI / 2;                          // the rolls lie along the table, their front (+z) toward the player
      rack.root.position.set(L.rolls.x, DESK_Y + 0.002, L.rolls.z);
      this.table2.add(rack.root);
      rack.root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      this.conv.live(rack.root); this.conv.clip(rack.root);
      rack.update(0);
      this.rack = rack;
      // once the gift is wrapped the rack melts away into golden glitter (GLSL dissolve, modules/roll-vanish.js)
      try { this.rollVanish = createRollVanish(rack.root, { renderer: this.renderer, camera: this.camera }); } catch (e) { console.warn('[roll vanish]', e); }
    } catch (e) { this.rackFailed = true; console.warn('[paper rack] not loaded, the paper unrolls by itself instead', e); }
  }
  // Quest: the rack is ~35 small meshes. The parts that never move (frame, cutters, dowels, caps) become one mesh per material
  // (35 -> ~13 draw calls); the rolls' paper and cores stay as they are (the module spins and patterns them).
  mergeRackParts(rack) {
    const root = rack.root; root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(), moving = new Set();
    for (const r of rack.rolls) for (const n of [r.spin, r.paperNode, r.coreNode, r.pivot]) n?.traverse(o => moving.add(o));
    const byMat = new Map();
    rack.model.traverse(o => {
      if (!o.isMesh || moving.has(o) || Array.isArray(o.material)) return;
      const k = o.material.uuid; if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push(o);
    });
    for (const list of byMat.values()) {
      if (list.length < 2) continue;
      const geos = list.map(m => {
        // plain float copies (the glb's attributes differ in layout, which mergeGeometries refuses)
        const src = m.geometry, g = new THREE.BufferGeometry();
        for (const [a, n] of [['position', 3], ['normal', 3], ['uv', 2]]) {
          const A = src.attributes[a], out = new Float32Array(src.attributes.position.count * n);
          if (A) for (let i = 0; i < A.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = c === 0 ? A.getX(i) : c === 1 ? A.getY(i) : A.getZ(i);
          g.setAttribute(a, new THREE.BufferAttribute(out, n));
        }
        g.setIndex(src.index ? Array.from(src.index.array) : [...Array(src.attributes.position.count).keys()]);
        return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      });
      const merged = mergeGeometries(geos, false); if (!merged) continue;
      const m = new THREE.Mesh(merged, list[0].material); m.name = 'Rack_' + (list[0].material.name || 'Merged');
      root.add(m);
      for (const o of list) { o.visible = false; o.removeFromParent(); }
    }
  }

  // ---------------------------------------------------------------- grabbing (XR hands/controllers + mouse)
  grab(obj, { modes = ['pinch', 'fist'], reach = 0.05, enabled = true, home = true, tip = null } = {}) {
    obj.updateWorldMatrix(true, true);
    obj.userData.home = { pos: wp(obj), quat: obj.getWorldQuaternion(new THREE.Quaternion()), scale: obj.getWorldScale(V()) };
    obj.userData.tip = tip;
    this.addHitProxy(obj);
    const g = this.garden?.addGrabbable({
      object: obj, modes, reach, enabled,
      distance: (p) => new THREE.Box3().setFromObject(obj).distanceToPoint(p),
      onGrab: (anchor, slot) => { this.stopTween(obj); this.unfloat(obj); obj.userData.holder = slot;
        if (obj === this.knife && this.knifeDocked) { this.startDraw(anchor, slot); return this.onGrabbed(obj); }   // pulled out of its block first
        anchor.attach(obj); this.snapGrip(obj, slot); this.onGrabbed(obj); },
      onRelease: () => { this.scene.attach(obj); this.group.attach(obj); const h = obj.userData.holder; obj.userData.holder = null; this.onReleased(obj, h); },
      onMouseDown: () => { this.stopTween(obj); this.unfloat(obj); if (obj === this.knife) this.knifeOut(); this.group.attach(obj); obj.userData.holder = 'mouse'; this.mouseObj = obj; this.tiltAmt = 0; this.onGrabbed(obj); },
      onMouseUp: () => { if (this.mouseObj === obj) this.mouseObj = null; obj.userData.holder = null; this.onReleased(obj, 'mouse'); }
    });
    obj.userData.g = g; this.grabs.push(obj);
    return g;
  }
  // ---------------------------------------------------------------- grip poses (VR): tools sit in the hand the right way
  // Wherever a tool is taken, it settles into a proper grip: the knife in a cutting grip (blade forward and a bit down, edge
  // down), the pestle in a fist with its head down, bottles and the sprinkle shaker upright in the fist. Hands and controllers.
  gripKind(o) {
    if (o === this.knife) return 'knife';
    if (o === this.pestle) return 'pestle';
    if (Object.values(this.bottles).includes(o) || (o === this.decorObj && this.s.recipe?.decor.mode === 'sprinkle')) return 'bottle';
    return null;
  }
  // the hand as three directions: u = thumb side (up in a fist held thumb-up), f = where the fingers point, p = out of the palm
  handBasis(s) {
    const J = s.hand?.joints, w = J?.wrist, k = J?.['index-finger-phalanx-proximal'], pk = J?.['pinky-finger-phalanx-proximal'];
    if (s.isHand && w && k && pk) {
      const pw = wp(w), pkn = wp(k), ppk = wp(pk);
      const f = pkn.clone().sub(pw).normalize(), a = ppk.sub(pkn);
      const u = a.addScaledVector(f, -a.dot(f)).normalize().negate();
      const p = s.handedness === 'left' ? f.clone().cross(u) : u.clone().cross(f);
      return { o: (s.palm || pkn).clone(), u, f, p, hand: true };
    }
    // controller: up out of the top of the fist, forward along the pointing direction
    const g = s.grip; g.updateWorldMatrix(true, false);
    const q = g.getWorldQuaternion(new THREE.Quaternion());
    const u = V(0, 1, 0).applyQuaternion(q), f = V(0, 0, -1).applyQuaternion(q), p = V(-1, 0, 0).applyQuaternion(q);
    return { o: wp(g), u, f, p, hand: false };
  }
  snapGrip(obj, slot) {
    const kind = this.gripKind(obj); if (!kind || !slot || slot === 'mouse' || slot.connected === undefined) return;
    const B = this.handBasis(slot), { u, f, p } = B;
    const scale = obj.getWorldScale(V());
    // the object's own (unscaled) shape: where the hand holds it, and how it is laid out
    obj.updateWorldMatrix(true, true);
    const inv = obj.matrixWorld.clone().invert(), lb = new THREE.Box3(), m4 = new THREE.Matrix4();
    obj.traverse(m => { if (m.isMesh && m.geometry && m !== obj.userData.hitProxy) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); lb.union(m.geometry.boundingBox.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld))); } });
    if (lb.isEmpty()) return;
    const deg = THREE.MathUtils.degToRad, grip = V(), X = V(), Y = V(), Z = V();
    let r = 0.012;
    if (kind === 'knife') {            // blade (local -x) forward and slightly up out of the thumb side, edge (local -z) down
      const A = deg(65), blade = u.clone().multiplyScalar(Math.cos(A)).addScaledVector(f, Math.sin(A)).normalize();
      const edge = u.clone().multiplyScalar(-Math.sin(A)).addScaledVector(f, Math.cos(A)).normalize();
      X.copy(blade).negate(); Z.copy(edge).negate(); Y.crossVectors(Z, X);
      grip.set(lb.max.x - 0.045, (lb.min.y + lb.max.y) / 2, (lb.min.z + lb.max.z) / 2); r = 0.01;
    } else if (kind === 'pestle') {    // head (local y = 0) down out of the little-finger side, handle (+y) up through the fist
      const A = deg(20), head = u.clone().multiplyScalar(-Math.cos(A)).addScaledVector(f, Math.sin(A)).normalize();
      Y.copy(head).negate(); Z.copy(p).addScaledVector(Y, -p.dot(Y)).normalize(); X.crossVectors(Y, Z);
      grip.set((lb.min.x + lb.max.x) / 2, lb.min.y + (lb.max.y - lb.min.y) * 0.72, (lb.min.z + lb.max.z) / 2); r = 0.014;
    } else {                           // bottle / shaker: upright in the fist, label toward you
      Y.copy(u); Z.copy(f).negate(); X.crossVectors(Y, Z);
      grip.set((lb.min.x + lb.max.x) / 2, lb.min.y + (lb.max.y - lb.min.y) * 0.42, (lb.min.z + lb.max.z) / 2);
      r = (lb.max.x - lb.min.x) * scale.x / 2;
    }
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    // the handle runs through the closed hand: a little in front of the palm centre, toward the curled fingers
    const at = B.o.clone(); if (B.hand) at.addScaledVector(p, r + 0.012).addScaledVector(f, 0.01);
    const pos = at.sub(grip.multiply(scale).applyQuaternion(q));
    // into the fist anchor (it follows the palm and the wrist), settling there over a moment
    const anchor = slot.fistAnchor || obj.parent; anchor.attach(obj); anchor.updateWorldMatrix(true, false);
    const aInv = anchor.matrixWorld.clone().invert(), aq = anchor.getWorldQuaternion(new THREE.Quaternion()).invert();
    const p1 = pos.applyMatrix4(aInv), q1 = aq.multiply(q), p0 = obj.position.clone(), q0 = obj.quaternion.clone();
    this.tween(0.16, k => {
      if (obj.parent !== anchor) return;
      if (this.garden?.pulls) this.garden.pulls = this.garden.pulls.filter(x => x.obj !== obj);   // no ray pull-in on top of the grip
      const e = ease.out(k); obj.position.lerpVectors(p0, p1, e); obj.quaternion.slerpQuaternions(q0, q1, e);
    }, null, obj);
  }
  // small things (vanilla pods, petals, pens) get an invisible, finger/mouse-sized hit box
  addHitProxy(obj, min = 0.05) {
    if (obj.userData.hitProxy) return;
    obj.updateWorldMatrix(true, true);
    const inv = obj.matrixWorld.clone().invert(), bb = new THREE.Box3(), m4 = new THREE.Matrix4();
    obj.traverse(m => { if (m.isMesh && m.geometry) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld))); } });
    if (bb.isEmpty()) return;
    const size = bb.getSize(V()), c = bb.getCenter(V());
    if (size.x >= min && size.y >= min && size.z >= min) return;
    const box = new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, min), Math.max(size.y, min), Math.max(size.z, min)), new THREE.MeshBasicMaterial({ visible: false }));
    box.position.copy(c); box.name = 'HitProxy'; obj.add(box); obj.userData.hitProxy = box;
  }
  ungrab(obj) { if (obj.userData.g) this.garden?.removeGrabbable(obj.userData.g); obj.userData.g = null; if (this.mouseObj === obj) this.mouseObj = null; }
  setGrabEnabled(obj, on) { if (obj.userData.g) obj.userData.g.enabled = on; }
  held(obj) { return !!obj?.userData.holder; }
  forceRelease(obj) {
    const h = obj.userData.holder; if (!h) return;
    if (h === 'mouse') { if (this.garden?.mouse) { this.garden.mouse.ext = null; } this.mouseObj = null; obj.userData.g && (obj.userData.g.held = null); }
    else { h.held = null; obj.userData.g && (obj.userData.g.held = null); }
    obj.userData.holder = null; this.group.attach(obj);
  }
  // hand a fresh object straight into the hand/mouse that held the old one
  handOver(from, to) {
    const h = from.userData.holder;
    if (h === 'mouse' && this.garden?.mouse) {
      this.forceRelease(from); to.userData.holder = 'mouse'; this.mouseObj = to;
      this.garden.mouse.ext = to.userData.g; to.userData.g.held = 'mouse';
    } else if (h && h.connected !== undefined) {
      this.forceRelease(from);
      const anchor = h.pinch ? h.pinchAnchor : h.fistAnchor; anchor.attach(to);
      to.userData.holder = h; to.userData.g.held = h; h.held = { type: 'ext', g: to.userData.g };
    }
  }
  // ---------------------------------------------------------------- knife block
  // The knife stands in its block, blade down the slot. In VR the hand that takes the handle first draws it out ALONG the slot
  // (the knife only slides on the slot's line, following the hand), and once the blade is clear it jumps into the cutting grip.
  // Let go of it anywhere (or before it is out) and it flies back over the block and slides home. PC: a click takes it straight out.
  buildKnifeBlock() {
    const B = L.knifeBlock, blk = new THREE.Group(); blk.name = 'KnifeBlock';
    blk.position.copy(B.pos); blk.rotation.y = B.yaw; this.group.add(blk); this.knifeBlock = blk;
    (this.modelLoader ||= new GLTFLoader()).load('assets/models/knife_block.glb', (g) => {
      g.scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      blk.add(g.scene);
    }, undefined, (e) => console.warn('model knife_block', e));
    // the slot in the block's own space (measured from knife_block.glb): its mouth on the slanted top and the way in (down, back)
    const d = V(0.356, -0.934, 0).normalize(), e = V(-d.y, d.x, 0), mouth = V(-0.0395, 0.218, 0);
    // the knife holder's axes (flow code: blade on local -x, edge on local -z; the model sits 4 mm up its local y): blade down
    // the slot, edge toward the low side of the block, spine on the high side, the bolster just above the mouth
    const X = d.clone().negate(), Z = e.clone(), Y = Z.clone().cross(X);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    const pos = mouth.clone().addScaledVector(e, 0.0185).addScaledVector(d, -0.004).addScaledVector(Y, -0.004);
    blk.updateMatrix();
    new THREE.Matrix4().compose(pos, q, V(1, 1, 1)).premultiply(blk.matrix).decompose(this.knife.position, this.knife.quaternion, V());
    this.knifeOutDir = X.clone().applyQuaternion(blk.quaternion);           // out of the slot (group space = world here)
    this.knifeDocked = true;
  }
  knifeOut(ring = true) {
    if (!this.knifeDocked) return;
    this.knifeDocked = false; this.draw = null;
    if (ring) Foley.sheath(wp(this.knife), true);
  }
  startDraw(anchor, slot) {
    this.group.attach(this.knife);                                           // stays in the slot until the hand pulls it out
    this.draw = { anchor, slot, h0: wp(anchor) };
    Foley.sheath(wp(this.knife), true);
  }
  updateDraw() {
    const D = this.draw, k = this.knife, hm = k.userData.home;
    if (k.userData.holder !== D.slot) { this.draw = null; return; }          // let go (onReleased slides it home)
    const dh = wp(D.anchor).sub(D.h0), along = dh.dot(this.knifeOutDir), side = dh.addScaledVector(this.knifeOutDir, -along).length();
    const OUT = 0.17;                                                         // the blade is 19 cm long; the last bit flicks out
    const t = THREE.MathUtils.clamp(along, 0, OUT);
    k.position.copy(this.group.worldToLocal(hm.pos.clone().addScaledVector(this.knifeOutDir, t)));
    if (along >= OUT || side > 0.14 || (side > 0.06 && along > 0.08)) {    // clear of the slot (or yanked out sideways): into the hand
      this.knifeOut(false);
      const anchor = D.anchor; anchor.attach(k); this.snapGrip(k, D.slot);
    }
  }
  sheathKnife() {
    this.draw = null; this.knifeDocked = false;
    const hm = this.knife.userData.home; if (!hm) return;
    this.group.attach(this.knife);
    const above = hm.pos.clone().addScaledVector(this.knifeOutDir, 0.2);
    this.tweenTo(this.knife, above, hm.quat, 0.4, () => {
      Foley.sheath(hm.pos, false);
      this.tweenTo(this.knife, hm.pos, hm.quat, 0.22, () => { this.knifeDocked = true; });
    });
  }
  goHome(obj, dur = 0.6) {
    const hm = obj.userData.home; if (!hm) return;
    if (this.bottles && Object.values(this.bottles).includes(obj)) bottleCap(obj, false);   // back on the shelf: cork back in
    this.group.attach(obj);
    this.tweenTo(obj, hm.pos, hm.quat, dur);
  }
  tweenTo(obj, pos, quat, dur = 0.6, done) {
    const par = obj.parent || this.group; par.updateWorldMatrix(true, false);
    const p0 = obj.position.clone(), q0 = obj.quaternion.clone(), p1 = par.worldToLocal(pos.clone());
    const q1 = quat ? par.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(quat) : null;
    this.stopTween(obj);
    this.tween(dur, k => { const e = ease.inOut(k); obj.position.lerpVectors(p0, p1, e); if (q1) obj.quaternion.slerpQuaternions(q0, q1, e); }, done, obj);
  }

  // where a held thing is "over": XR = really above it; mouse = the pointer ray passes near it
  zonePoint(z) { return wp(z.obj, z.off); }
  over(obj, z) {
    if (!z) return false;
    const c = this.zonePoint(z);
    if (obj.userData.holder === 'mouse') {
      const ray = this.mouseRay(); if (!ray) return false;
      return ray.distanceToPoint(c) < z.r * 1.25 && c.distanceTo(ray.origin) < 2.6;
    }
    const p = wp(obj), dx = p.x - c.x, dz = p.z - c.z;
    return Math.hypot(dx, dz) < z.r && p.y > c.y - 0.04 && p.y < c.y + 0.4;
  }
  tilted(obj) {
    if (obj.userData.holder === 'mouse') return this.tiltAmt > 0.7;
    const up = V(0, 1, 0).applyQuaternion(obj.getWorldQuaternion(new THREE.Quaternion()));
    return up.y < 0.45;
  }
  mouseRay() {
    if (!this.garden?.mouse) return null;
    const r = new THREE.Raycaster(); r.setFromCamera(this.garden.mouse.ndc, this.camera); return r.ray;
  }

  // ---------------------------------------------------------------- input: keys, clicks, fingertips
  bindInput() {
    const c = this.canvas;
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.repeat) return;
      if ((e.code === 'Escape' || e.code === 'KeyM') && this.s.step !== 'dark') { e.preventDefault(); return this.menuOpen ? (this.menuView !== 'intro' && this.closeMenu()) : this.openMenu('main'); }
      if (this.menuOpen) return;
      if (e.code === 'Space') { e.preventDefault(); this.action(); }
      if (e.code === 'KeyR') this.tiltKey = true;
      if (e.code === 'Enter' && this.s.step === 'intro') this.advanceTalk();   // the game itself starts only from the title screen's button
    });
    addEventListener('keyup', (e) => { if (e.code === 'KeyR') this.tiltKey = false; });
    c.addEventListener('pointerdown', (e) => {
      if (this.renderer.xr.isPresenting) return;
      if (this.s.step === 'dark') return;                                // waiting on the title screen
      if (e.button !== 0) return;
      if (this.s.step === 'intro' && !this.menuOpen) { this.advanceTalk(); return; }      // opening: a click anywhere = next line
      const r = c.getBoundingClientRect(), ndc = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera); ray.far = 3.5;
      this.onClick(ray);
    });
    addEventListener('pointerup', (e) => {
      if (e.button === 0) { this.pressHold = null; this.basinMouseDown = false; this.releasePull('mouse'); if (this.foldDrag?.who === 'mouse') this.endFoldDrag(); }
    });
    c.addEventListener('wheel', (e) => { if (this.mouseObj) this.mouseDepth = THREE.MathUtils.clamp(this.mouseDepth - e.deltaY * 0.0006, 0.25, 1.0); }, { passive: true });
    // VR: the Dear Stranger logo stays in front of the eyes for 2 s on black, fades out, then the experience begins
    this.renderer.xr.addEventListener('sessionstart', () => { if (this.s.step === 'dark') this.vrLogo(() => this.begin()); });
    // the hand letter puts itself in front of the eyes when VR starts / ends: lay it back on the table
    this.renderer.xr.addEventListener('sessionstart', () => setTimeout(() => this.layLetter(), 450));
    this.renderer.xr.addEventListener('sessionend', () => setTimeout(() => this.layLetter(true), 50));
    // VR: trigger (controller) or pinch (hand) anywhere = Nicolas's next line
    for (let i = 0; i < 2; i++) this.renderer.xr.getController(i).addEventListener('select', () => { if (this.s.step === 'intro' && !this.menuOpen) this.advanceTalk(); });
  }
  clickables() {
    if (this.menuOpen) return [this.menu.mesh];
    const list = [];
    for (const p of this.panels) if (p.mesh.visible && p.mesh.parent) list.push(p.mesh);
    if (this.rb && this.s.step === 'emotion') list.push(...this.rb.pageMeshes);
    // PC clicks drawers, the lid and the wrap handle; in VR those are done with the hands (no pointing from afar)
    if (!this.renderer.xr.isPresenting) {
      for (const d of this.drawers) list.push(d.obj, d.tag);
      if (this.lid && this.lid.visible) list.push(this.lid);
      if (this.wrapHandle && this.wrapHandle.visible) list.push(this.wrapHandle);
      if (this.foldTab?.visible && ['wrapFold', 'wrapRibbon'].includes(this.s.step)) list.push(this.foldTab);
    }
    if (this.rack && this.s.step === 'wrapPull' && !this.paperDrag) this.rack.rolls.forEach((r, i) => list.push(...this.rack.getRollMeshes(i)));   // paper rolls: press and pull
    if (this.recvBox && this.recvBox.visible && ['receive', 'basin'].includes(this.s.step)) list.push(this.recvBox);   // receive: take it; basin: untie its ribbon (PC)
    return list;
  }
  onClick(ray) {
    if (this.s.step === 'basin' && this.recvBox && ray.intersectObject(this.recvBox, true).length) { this.untieRibbon(); return true; }   // PC: the ribbon (before the water behind it)
    if (this.basinLive && this.basinRayHit(ray.ray)) {             // PC: press on the water and drag = stir (the demo's mouse stirring)
      this.basinMouseDown = true; this.basinStir.mouse.reset();
      const P = this.basinPool, l = this.basinLocal(this.basinRayHit(ray.ray)), u = P.sim.toUv(l.x, l.z);
      P.idle = 0; this.basinStir.mouse.feed(l.setY(P.fx.surfaceY - 0.02), 1 / 60); P.sim.addWave(u.x, u.y, 0.02, -0.012); this.basinAudio.splash(0.15);
      return true;
    }
    if (this.rb && this.s.step === 'emotion' && this.rb.pickFromRay(ray)) { this.sfx('click'); return true; }
    const hits = ray.intersectObjects(this.clickables(), true); if (!hits.length) return false;
    return this.clickHit(hits[0], 'mouse');
  }
  // a click (PC) or a pointing pinch from afar (VR hand ray) on a drawer, button, lid, handle, gift or ink pot
  clickHit(h, who = 'mouse') {
    const o = h.object;
    const owner = (x) => { for (let q = x; q; q = q.parent) { if (q.userData.panel) return { panel: q.userData.panel }; if (this.drawers.some(d => d.obj === q || d.tag === q)) return { drawer: this.drawers.find(d => d.obj === q || d.tag === q) };
      if (q === this.lid) return { lid: true }; if (q === this.wrapHandle) return { wrap: true }; if (q === this.foldTab) return { fold: true }; if (q === this.recvBox) return { recv: true }; } return {}; };
    if (this.s.step === 'wrapPull' && this.rollOfMesh(o) >= 0) {             // a paper roll: pull it (mouse: drag on a plane facing the view)
      const i = this.rollOfMesh(o);
      if (who === 'mouse') {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(V()).negate(), h.point.clone());
        return this.startPull(i, 'mouse', () => { const r = this.mouseRay(); return r ? r.intersectPlane(plane, V()) : null; });
      }
      const slot = who;
      return this.startPull(i, slot, () => slot.connected && (slot.pinch || slot.fist) ? (slot.pinch ? slot.point : slot.palm || slot.point).clone() : null);
    }
    if (this.rb && this.rb.pageMeshes.includes(o)) {                         // VR hand ray on the book's emotion page
      if (h.uv && this.rb.pick(h.uv.x, h.uv.y)) { this.sfx('click'); return true; } return false;
    }
    const w = owner(o);
    if (w.panel) {
      const id = w.panel.hitUV(h.uv); if (id) this.press(w.panel, id); return !!id;
    } else if (w.drawer) this.toggleDrawer(w.drawer);
    else if (w.lid) this.lidClick();
    else if (w.wrap) this.coverWrap();
    else if (w.fold) this.s.step === 'wrapRibbon' ? this.tieRibbon() : this.startFoldDrag(who, h.point);
    else if (w.recv) { if (this.s.step === 'basin') this.untieRibbon(); else this.takeGift(); }
    else return false;
    return true;
  }
  // XR: fingertips press panel buttons, touch drawers/lid/handles (the hand letter reads the hands itself)
  fingertips() {
    const out = [];
    for (const s of this.garden?.hands || []) {
      if (!s.connected) continue;
      const J = s.hand.joints, tip = s.isHand && J?.['index-finger-tip'];
      out.push({ slot: s, p: tip ? wp(tip) : wp(s.grip) });
    }
    return out;
  }
  updateTouch(dt) {
    for (const f of this.fingertips()) {
      if (this.rb && this.s.step === 'emotion') this.touchBook(f.p);
      const st = (f.slot._touch ||= {});
      for (const pnl of this.panels) {
        if (!pnl.mesh.visible || !pnl.mesh.parent) continue;
        const lp = pnl.mesh.worldToLocal(f.p.clone());
        const inside = Math.abs(lp.x) < pnl.w / 2 && Math.abs(lp.y) < pnl.h / 2;
        const key = pnl.mesh.uuid;
        if (inside && Math.abs(lp.z) < 0.014) {
          const uv = new THREE.Vector2(lp.x / pnl.w + 0.5, lp.y / pnl.h + 0.5);
          if (!st[key]) { st[key] = true; const id = pnl.hitUV(uv); if (id) this.press(pnl, id); }
        } else if (!inside || lp.z > 0.03 || lp.z < -0.03) { st[key] = false; }
      }
      // (drawers: no touch-to-open any more; their knob is held and pulled, see drawers.js)
      // received gift: touch it
      if (this.recvBox?.visible && this.s.step === 'receive' && f.p.distanceTo(wp(this.recvBox, V(0, 0.05, 0))) < 0.12) this.takeGift();
      // wrap handle: pinch it and lay it over the bath bomb (or just touch it)
      if (this.wrapHandle?.visible && this.s.step === 'wrapCover' && f.p.distanceTo(wp(this.wrapHandle)) < 0.05) this.coverWrap();
      if (this.foldTab?.visible && f.p.distanceTo(wp(this.foldTab)) < 0.045 && this.s.step === 'wrapRibbon') this.tieRibbon();
    }
    // pressing the mold lid: hands (palms or fingers, one or both) over the mold push the lid down; at the bottom it closes
    if (this.s.step === 'press' && this.lid && !this.held(this.lid)) {
      const m = wp(this.mold), shut = m.y + this.moldRim, top = shut + LID_UP - 0.036;
      let low = Infinity;
      for (const s of this.garden?.hands || []) {
        if (!s.connected) continue;
        const J = s.hand?.joints, pts = [s.palm, s.point, J?.['index-finger-tip'] && wp(J['index-finger-tip']), J?.['middle-finger-tip'] && wp(J['middle-finger-tip'])];
        for (const p of pts) if (p && Math.hypot(p.x - m.x, p.z - m.z) < 0.14 && p.y < top + 0.05) low = Math.min(low, p.y - 0.012);
      }
      const cur = wp(this.lid).y, goal = low < Infinity ? THREE.MathUtils.clamp(Math.min(cur, low), shut, top) : Math.min(top, cur + dt * 0.08);
      this.lid.position.copy(this.group.worldToLocal(V(m.x, goal, m.z)));
      if (goal <= shut + 0.005) this.closeLid();
    }
  }

  // PC: Space = the hand action for whatever you hold (cut, squeeze, break, pound, press)
  action() {
    const o = this.mouseObj, st = this.s.step;
    if (st === 'intro') return this.advanceTalk();
    if (o === this.knife) return this.tryCut();
    if (o === this.pestle) return this.pound();
    if (o?.userData.breakable) return this.breakItem(o);
    if (o?.userData.squeeze) { if (this.over(o, this.zones.mortar)) return this.addToMortar(o, o.userData.ing); return this.toast('Bring it over the mortar and press Space'); }
    if (st === 'press') return this.closeLid();
    if (st === 'open') return this.openLid();
    if (st === 'wrapCover') return this.coverWrap();
    if (st === 'receive') return this.takeGift();
    if (this.board.userData.item && !o) this.toast('Pick up the knife first');
  }

  // ---------------------------------------------------------------- tiny engine: tweens, timers, follow, float, markers
  tween(dur, upd, done, owner) { const t = { t: 0, dur, upd, done, owner }; this.tweens.push(t); return t; }
  stopTween(owner) { this.tweens = this.tweens.filter(t => t.owner !== owner); }
  later(sec, fn) { this.timers.push({ t: sec, fn }); }
  viewTarget(dist, yOff = 0) {
    const cam = this.camera;
    const p = wp(cam), d = cam.getWorldDirection(V()); d.y = THREE.MathUtils.clamp(d.y, -0.65, 0.15); d.normalize();
    return p.addScaledVector(d, dist).add(V(0, yOff, 0));
  }
  // the view without head roll: position + straight-ahead / up / right axes
  // NB: always the user camera. In VR three keeps it (a child of the rig) in sync with the headset; renderer.xr.getCamera()
  // has no parent, so its getWorldQuaternion() would drop the rig's turn and the UI would face sideways.
  viewFrame() {
    const cam = this.camera;
    const e = new THREE.Euler().setFromQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()), 'YXZ'); e.z = 0;
    const q = new THREE.Quaternion().setFromEuler(e);
    return { head: wp(cam), q, f: V(0, 0, -1).applyQuaternion(q), u: V(0, 1, 0).applyQuaternion(q), r: V(1, 0, 0).applyQuaternion(q) };
  }
  viewFront(dist, up = 0, right = 0) { const v = this.viewFrame(); return v.head.addScaledVector(v.f, dist).addScaledVector(v.u, up).addScaledVector(v.r, right); }
  headPos() { const cam = this.camera; return wp(cam); }
  follow(obj, opts = {}) { this.unfollow(obj); this.follows.push({ obj, dist: 0.5, yOff: -0.1, speed: 4, face: true, ...opts }); }
  unfollow(obj) { this.follows = this.follows.filter(f => f.obj !== obj); }
  float(obj, base) { this.unfloat(obj); this.floaters.push({ obj, base: base.clone(), ph: Math.random() * 6 }); }
  unfloat(obj) { this.floaters = this.floaters.filter(f => f.obj !== obj); }
  // where to go next: the chalk Marker (Marker v2). marker.fitTo() measures the object and fits the chalk ring to it, per kind:
  //  - on the desk / shelf (bottles, pestle, mold, ...): 'down', the ring lies flat round the object's foot, the arrow spins above its top
  //  - something floating in the air (a gift, a bath bomb): 'forward', the ring lies flat round its underside, the arrow above it
  //  - a drawer's name tag on the cabinet front ({ obj, mode: 'forward' }): the ring stands up round the tag, facing the player
  // The ring is redrawn for each size, so the chalk line and the arrow stay the same size whatever it goes round.
  setMarkers(targets) {
    for (const m of this.markers) { m.obj.removeFromParent(); m.obj.ring.material.map?.dispose(); m.obj.arrow.material.map?.dispose(); }
    this.markers = targets.filter(Boolean).map(t => {
      const target = t.obj || t, upright = t.mode === 'forward', floating = upright || this.floaters.some(f => f.obj === target);
      target.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(target);
      if (box.isEmpty()) box.setFromCenterAndSize(wp(target), V(0.06, 0.06, 0.06));
      const g = new Marker({ mode: floating ? 'forward' : 'down', arrowHeight: 0, gap: 0.03, pad: 0.035 });
      g.arrow.scale.setScalar(0.32);                                         // an ~11 cm arrow instead of the demo's 34 cm
      g.traverse(o => { if (o.isMesh) { o.material.toneMapped = false; o.renderOrder = 5; } });
      this.scene.add(g);
      g.fitTo(box, { lay: upright ? 'upright' : 'flat' });
      if (!floating) g.position.y += 0.009;                                  // +1 cm: rounded models dip into the desk
      if (upright) {                                                         // a tag on a cabinet front: stand the ring 5 cm out toward the player so it never cuts into the cabinet
        const out = this.camera.getWorldPosition(V()).sub(g.position).setY(0); if (out.lengthSq() > 1e-6) g.position.addScaledVector(out.normalize(), 0.05);
      }
      g.update(0, this.camera);
      return { obj: g, target, rel: g.position.clone().sub(wp(target)), floating };
    });
  }

  // ---------------------------------------------------------------- notices (in front of the eyes, PC and VR)
  notice(title, body = '', warn = false) {
    if (!this.noticePanel) {
      this.noticePanel = new Panel({ w: 0.36, h: 0.09, px: 900, name: 'NoticePanel', draw: (g, P) => {
        const st = P.state; if (!st.title) return;
        P.round(6, 6, P.W - 12, P.H - 12, 30); g.fillStyle = st.warn ? 'rgba(150,28,28,.92)' : 'rgba(20,14,10,.85)'; g.fill();
        g.lineWidth = 5; g.strokeStyle = st.warn ? '#ffb3a8' : '#e0a05a'; g.stroke();
        P.text(st.title, P.W / 2, st.body ? 30 : P.H / 2 - 26, { size: 42, weight: 700, color: '#fff', align: 'center' });
        if (st.body) P.text(st.body, P.W / 2, 92, { size: 28, color: '#ffe9e2', align: 'center' });
      } });
      this.noticePanel.mesh.renderOrder = 10; this.noticePanel.mesh.material.depthTest = false; this.noticePanel.mesh.material.transparent = true; this.scene.add(this.noticePanel.mesh);
    }
    this.noticePanel.set({ title, body, warn }); this.noticeT = warn ? 2.6 : 1.8;
  }
  warn(title, body) { this.sfx('wrong'); if (this.renderer.xr.isPresenting) this.notice(title, body, true); else this.domWarn(title, body); }   // VR: card in front of the eyes, PC: red card on screen
  warnWrong(id) {           // a wrong ingredient at the mortar: the same red card every time (PC: on screen, VR: in front of the eyes)
    if (performance.now() - (this.wrongAt || 0) < 900) return; this.wrongAt = performance.now();   // pouring calls this every second
    this.warn('That’s not the right ingredient.', ING[id] ? `${ING[id].name} isn’t part of this recipe.` : '');
  }
  domWarn(title, body = '') {
    let el = document.getElementById('warnCard');
    if (!el) {
      el = document.createElement('div'); el.id = 'warnCard';
      el.style.cssText = 'position:fixed;left:50%;top:30%;transform:translate(-50%,-50%);z-index:25;min-width:min(340px,86vw);max-width:90vw;padding:16px 22px;border-radius:14px;' +
        'background:rgba(150,28,28,.94);border:2px solid #ffb3a8;color:#fff;text-align:center;pointer-events:none;opacity:0;transition:opacity .25s;box-shadow:0 8px 30px rgba(0,0,0,.45)';
      document.body.appendChild(el);
    }
    el.innerHTML = '<div style="font-size:20px;font-weight:700"></div><div style="font-size:14px;margin-top:6px;color:#ffe9e2"></div>';
    el.children[0].textContent = title; el.children[1].textContent = body; el.children[1].style.display = body ? '' : 'none';
    el.style.opacity = '1'; clearTimeout(this.domWarnT); this.domWarnT = setTimeout(() => { el.style.opacity = '0'; }, 2400);
  }
  updateNotice(dt) {
    const m = this.noticePanel?.mesh; if (!m) return;
    this.noticeT = Math.max(0, (this.noticeT || 0) - dt); m.visible = this.noticeT > 0;
    if (!m.visible) return;
    const v = this.viewFrame(); m.position.copy(v.head).addScaledVector(v.f, 0.5).addScaledVector(v.u, -0.06); m.quaternion.copy(v.q);
    m.material.opacity = Math.min(1, this.noticeT * 3); m.material.transparent = true;
  }

  // ---------------------------------------------------------------- hints
  setHint(title, body) {          // no explanation UI on screen any more: the step title only picks the hand-motion guide
    this.hintTitle = title; this.hintBody = body;
    this.setGuide(guideFor(title));
    if (this.hintEl) this.hintEl.style.display = 'none';
  }

  // hand-motion guide (rush-xr-ui GuidePanel): a chalkboard with two hands looping the motion for the current step.
  // It stands fixed on the far edge of the desk, tilted 45 degrees towards the player, and hides when the step needs no special motion.
  setGuide(name) {
    if (!this.guide) {
      const g = this.guide = new SpriteGuidePanel();                         // v2: a flat 2D sprite board (12-frame loop), no 3D hands or lights
      g.traverse(o => { if (o.isMesh) { o.renderOrder = 12; o.material.toneMapped = false; } });
      g.visible = false; this.scene.add(g);
    }
    const g = this.guide;
    if (!name) { g.visible = false; this.guideName = null; return; }
    if (name !== this.guideName) { this.guideName = name; g.playFor(name); g.userData.placed = false; }
    g.visible = true;
  }
  // the thing the current motion is done with: the next bottle (or the mortar while a bottle is in hand), the next drawer,
  // the pestle (the mortar once it is in hand), the mold
  guideTarget() {
    const n = this.guideName, next = this.nextNeeded();
    if (n === 'pour' && this.s.step === 'pour') return this.mold;
    if (n === 'pour') { const held = Object.values(this.bottles).find(b => this.held(b)); return held ? this.mortar : (ING[next]?.location === 'shelf' ? this.bottles[next] : null); }
    if (n === 'grab') { const d = this.drawers.find(d => d.id === next); return d ? (d.ds?.parts?.find(p => /^Drawer_Knob/.test(p.o.name))?.o || d.tag) : null; }
    if (n === 'pound') return this.held(this.pestle) ? this.mortar : this.pestle;
    if (n === 'grab' && this.drawers.find(d => d.id === next)?.item?.parent) return this.drawers.find(d => d.id === next).item;
    if (n === 'press') return this.mold;
    return null;
  }
  updateGuide(dt) {
    const g = this.guide; if (!g || !this.guideName) return;
    g.visible = true;
    g.update(dt);
    if (g.userData.placed) return;
    // fixed in the room: standing on the far edge of the making desk (right behind the recipe book, so it shows just above it), leaning back 45 degrees
    // like a lectern so it faces the player's eyes. v2: the board is one flat 2D sprite (0.33 x 0.30 m), drawn straight on.
    g.userData.placed = true;
    const S = GUIDE.scale, T = THREE.MathUtils.degToRad(GUIDE.tilt), h = 0.2982 * S;
    g.scale.setScalar(S);
    const foot = V(GUIDE.x, DESK_Y + GUIDE.lift, GUIDE.z);
    const toP = V(L.stand.x - foot.x, 0, L.stand.z - foot.z).normalize();
    const up = toP.clone().multiplyScalar(-Math.sin(T)).add(V(0, Math.cos(T), 0));
    const n = toP.clone().multiplyScalar(Math.cos(T)).add(V(0, Math.sin(T), 0));
    g.position.copy(foot).addScaledVector(up, h / 2);
    g.lookAt(g.position.clone().add(n));
  }

  // ================================================================ 00 opening: Nicolas opens the door, walks in, waves and talks
  // Santa is modules/santa.js (window.createSanta). The door is the room's 'DoorLeaf' node (index.html passes it as ctx.door).
  setupSanta() {
    if (this.santa || !window.createSanta) return;
    const S = this.santa = window.createSanta(THREE, { height: 1.75 });    // the rigged Santa (modules/santa/santa.glb), 1.75 m with the hat: under the 2.0 m door
    S.object.visible = false; this.scene.add(S.object);
    S.ready?.then?.(() => this.warm([S.object]));                            // v2 perf: his shaders compile in the background once the model is in
    const floorY = (x, z) => {                                               // floor height under a point (room + snow outside)
      const r = new THREE.Raycaster(V(x, 1.5, z), V(0, -1, 0), 0, 2.5);
      const h = r.intersectObject(this.root || this.scene, true).find(h => h.object.visible && !h.object.isPoints);
      return h ? h.point.y : 0;
    };
    // door frame from the closed leaf: hinge = leaf origin, the thin axis of its box is the wall normal, inside = toward the player
    const stand = L.stand.clone(), door = this.door;
    let hinge, centre, n, openAngle = 1.75;   // 100 deg: the open leaf leans back toward the wall, away from his path
    if (door) {
      door.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(door), size = b.getSize(V());
      hinge = wp(door); centre = b.getCenter(V()); centre.y = 0;
      n = size.x < size.z ? V(Math.sign(stand.x - centre.x) || 1, 0, 0) : V(0, 0, Math.sign(stand.z - centre.z) || 1);
      const free = centre.clone().sub(V(hinge.x, 0, hinge.z));               // hinge -> free edge
      const turned = free.clone().applyAxisAngle(V(0, 1, 0), openAngle);
      if (turned.dot(n) < 0) openAngle = -openAngle;                          // swing into the room
      this.doorQ0 = door.quaternion.clone();
    } else { centre = V(-1.17, 0, -1.47); n = V(1, 0, 0); }
    this.doorOpen = openAngle;
    const at = (v) => v.setY(floorY(v.x, v.z));
    const out = at(centre.clone().addScaledVector(n, -0.9));
    this.santaPath = {
      start: out,
      via: [at(centre.clone().addScaledVector(n, -0.25)), at(centre.clone().addScaledVector(n, (S.radius || 0.45) + 0.1))],   // in far enough that his belly clears the wall
      stop: at(L.santa.clone()),
      doorLook: centre.clone().setY(1.25),
      clear: null,                                                           // (set below: past the open door leaf)
      doorC: centre.clone()
    };
    // a doorway wider than his belly: he walks straight through (arms tucked in); a narrow one: sideways, belly in
    const doorW = door ? (() => { const sz = new THREE.Box3().setFromObject(door).getSize(V()); return Math.max(sz.x, sz.z); })() : 0.7;
    this.santaPath.sideways = doorW < 2 * (S.bodyHalfWidth || 0.5) + 0.04;
    // coming in, the door swings into the room: he walks straight on until he is past the open leaf's free edge, and only
    // then turns toward his spot (so he never brushes the leaf); going out it swings outward instead (see farewell)
    this.santaPath.clear = at(centre.clone().addScaledVector(n, doorW + (S.radius || 0.5)));
    this.santaPath.tuckR = doorW + 0.3;                                      // arms tucked in until he is past the open leaf
    S.object.position.copy(out); S.object.rotation.y = Math.atan2(n.x, n.z);
    // his spots, moved (once) to where his whole body fits: clear of furniture, the fireplace and the table's edge
    if (!L.snapped) {
      L.snapped = true;
      for (const k of ['santa', 'santaGive', 'santaAside']) L[k].copy(this.freeSpot(L[k]));
      this.santaPath.stop.copy(L.santa).setY(floorY(L.santa.x, L.santa.z));
    }
  }
  // the free cell (navGrid) nearest to p: where Nicolas can stand without any part of him inside something
  // margin: extra room around him on top of his body radius (e.g. in front of the fireplace)
  freeSpot(p, margin = 0) {
    const N = this.navGrid(), { C, x0, z0, nx, nz, free, solid, R } = N;
    const i0 = Math.floor((p.x - x0) / C), k0 = Math.floor((p.z - z0) / C), m = Math.ceil((R + margin) / C);
    const roomy = (i, k) => {                                                // nothing solid (nor a wall) within R + margin
      if (!free[i * nz + k]) return false;
      if (!margin) return true;
      if (i < m || k < m || i >= nx - m || k >= nz - m) return false;
      for (let a = -m; a <= m; a++) for (let b = -m; b <= m; b++) if (a * a + b * b <= m * m && solid[(i + a) * nz + k + b]) return false;
      return true;
    };
    if (i0 >= 0 && k0 >= 0 && i0 < nx && k0 < nz && roomy(i0, k0)) return p.clone();
    const cells = [];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) if (free[i * nz + k]) cells.push([(i - i0) ** 2 + (k - k0) ** 2, i, k]);
    cells.sort((a, b) => a[0] - b[0]);
    for (const [, i, k] of cells) if (roomy(i, k)) return V(x0 + (i + 0.5) * C, p.y, z0 + (k + 0.5) * C);
    return p.clone();
  }
  // sounds (a manifest file wins; otherwise a tiny synthesized one)
  tone(f, d, type = 'sine', v = 0.15, glide = 0) {
    try {
      const ac = this.actx ||= new AudioContext(); if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type; o.frequency.setValueAtTime(f, t); if (glide) o.frequency.exponentialRampToValueAtTime(f * glide, t + d);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d);
    } catch (e) { /* no audio */ }
  }
  knock() { if (this.sfx('knock')) return; this.tone(140, 0.12, 'triangle', 0.4); setTimeout(() => this.tone(140, 0.12, 'triangle', 0.4), 180); setTimeout(() => this.tone(150, 0.12, 'triangle', 0.4), 520); }
  creak() { if (this.sfx('door')) return; this.tone(180, 0.9, 'sawtooth', 0.025, 1.6); }

  // the same view every time the game starts (also after Play Again): PC = the home view; VR = the headset is put on the
  // standing spot facing the desk, wherever the player physically stands or faces
  recenter() {
    const rig = this.rig, cam = this.camera, home = this.view?.home || [Math.PI / 2, -0.95];
    if (this.renderer.xr.isPresenting && rig) {
      cam.updateMatrix();
      const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ'), yaw = home[0] - e.y;
      rig.rotation.set(0, yaw, 0);
      const off = V(cam.position.x, 0, cam.position.z).applyAxisAngle(V(0, 1, 0), yaw);
      rig.position.set(L.stand.x - off.x, rig.position.y, L.stand.z - off.z);
    } else this.view?.set(home[0], home[1]);
  }
  // head-locked title card for VR: a black shell around the head + the logo 1.2 m ahead (children of the camera)
  vrLogo(done) {
    if (this.vrLogoOn) return; this.vrLogoOn = true;
    const g = new THREE.Group(); g.name = 'VRLogo'; g.renderOrder = 20000;
    const bg = new THREE.Mesh(new THREE.SphereGeometry(2.0, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 1, depthTest: false, depthWrite: false, toneMapped: false }));
    bg.renderOrder = 20000; bg.frustumCulled = false; g.add(bg);
    const tex = new THREE.TextureLoader().load('assets/ui/dear-stranger-logo.png', t => { const a = t.image.width / t.image.height; logo.scale.set(a, 1, 1); });
    tex.colorSpace = THREE.SRGBColorSpace;
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 1, depthTest: false, depthWrite: false, toneMapped: false }));
    logo.position.set(0, 0.03, -1.2); logo.renderOrder = 20001; logo.frustumCulled = false; g.add(logo);
    this.camera.add(g);
    const HOLD = 2.0, OUT = 0.7;      // same logo as the title screen, so it is simply still there when the headset view opens
    this.later(HOLD, () => this.tween(OUT, k => { const o = 1 - ease.inOut(k); logo.material.opacity = o; bg.material.opacity = o; }, () => {
      this.camera.remove(g); bg.geometry.dispose(); bg.material.dispose(); logo.geometry.dispose(); logo.material.dispose(); tex.dispose();
      this.vrLogoOn = false; done?.();
    }));
  }
  begin() {
    if (this.s.step !== 'dark') return;
    this.recenter(); this.loadVoice();                                       // (Nicolas's voice decodes while the guide is up)
    // v2: first a short controls guide (how to grab, how to open the menu); its 시작하기 button starts the opening
    this.s.step = 'guideIntro'; this.setHint('', '');
    if (!this.bgm) this.bgm = this.sfx('bgm', { loop: true, volume: 0.5 });
    this.later(0.3, () => this.openMenu('intro'));
  }
  beginOpening() {
    if (this.s.step !== 'guideIntro') return;
    this.s.step = 'intro'; this.setHint('', '');
    this.setupSanta();
    if (this.renderer.xr.isPresenting) this.toast('Can’t reach something? Point at it, then pinch');
    if (!this.bgm) this.bgm = this.sfx('bgm', { loop: true, volume: 0.5 });
    this.later(1.0, () => this.sfx('fire'));
    this.fire?.setLevel(0.12);
    this.later(1.0, () => { this.tween(1.6, k => this.fire?.setLevel(0.12 + 0.88 * ease.out(k))); this.fx.emit(L.chimney, { color: '#ffb35a', count: 50, speed: 0.6, gravity: -0.4, life: 1.0, kind: 'glow' }); });
    const P = this.santaPath;
    if (!this.santa || !P) { this.later(1.0, () => this.showEmotionBook()); return; }      // no santa.js: straight to the book
    // no automatic camera here: the player turns to the door (and to Nicolas) themselves, on PC and in VR
    this.later(1.4, () => { this.knock(); this.setHint('Knock knock, someone’s here', this.renderer.xr.isPresenting ? 'Look at the door ahead on your right.' : 'Look at the door ahead on your right. (Hold the right mouse button and drag to look around)'); });
    this.later(2.6, () => this.openDoor());
  }
  openDoor() {
    const S = this.santa, P = this.santaPath, d = this.door;
    S.object.visible = true; this.creak();
    if (d) { const q0 = this.doorQ0, q1 = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), this.doorOpen));
      this.tween(1.3, k => d.quaternion.slerpQuaternions(q0, q1, ease.inOut(k))); }
    this.later(0.8, () => {
      this.setHint('Nicolas, chief of Santa’s village', '');
      this.santaWalking = true;
      S.walkTo(P.via[1], { via: P.via[0], speed: 0.6 })                  // through the door (straight in, across the threshold)
        .then(() => S.walkTo(P.clear, { speed: 0.6 }))                     // on past the door leaf, open into the room
        .then(() => this.santaGo(P.stop))                                  // then around the furniture to his spot
        .then(() => { this.santaWalking = false; this.closeDoor(); return S.turnTo(this.headPos(), 0.7); })
        .then(() => this.startTalk());
    });
  }
  closeDoor() {
    const d = this.door; if (!d) return;
    const q0 = d.quaternion.clone(); this.tween(1.1, k => d.quaternion.slerpQuaternions(q0, this.doorQ0, ease.inOut(k)), () => this.tone(110, 0.15, 'triangle', 0.3));
  }
  startTalk() {
    const S = this.santa;
    const panel = this.talkPre || PH.talkPanel(); this.talkPre = null;     // (made on the title screen)
    this.scene.add(panel.mesh); this.panels.push(panel);
    const T0 = this.talk = { panel, i: 0, said: -1 };
    this.talkPages(T0);                                                      // v2: at most 3 lines a bubble
    T0.fontOk = pageLines.ready();                                          // not yet: measured again once the chalk font is in
    S.setExpression('happy'); S.wave(true);
    this.setHint('Nicolas says hello', this.renderer.xr.isPresenting ? 'Pull the trigger or pinch with thumb and index to continue.' : 'Click or press Space to continue.');
  }
  advanceTalk() {
    const T = this.talk; if (!T || this.s.step !== 'intro') return;
    const now = performance.now(); if (now - (this.talkAt || 0) < 250) return; this.talkAt = now;   // one pinch can arrive as a click and a select
    const B = T.panel.board;
    if (!B.done) { B.skip(); return; }                                       // first press: finish typing the line
    this.sfx('click');
    this.nextTalkPage();                                                     // (a new line starts its own voice clip)
  }
  // the opening's bubbles: every line split into pages of at most 3 lines; map[i] = which line page i belongs to and how far
  // into that line (by letters) it ends, so a voiced line turns its pages along with the recording
  talkPages(T) {
    T.lines = []; T.map = [];
    OPENING.lines.forEach((l, li) => {
      const pg = pageLines(l), total = pg.reduce((a, t) => a + t.length, 0) || 1; let acc = 0;
      pg.forEach((t, k) => { acc += t.length; T.lines.push(t); T.map.push({ line: li, first: k === 0, last: k === pg.length - 1, end: acc / total }); });
    });
  }
  nextTalkPage() {
    const T = this.talk; if (!T) return;
    T.i++; T.wait = 0;
    if (T.i === 1) this.santa.wave(false);                                    // waves on the greeting only
    if (T.i >= T.lines.length && !T.closing) { T.closing = true; this.later(0, () => this.endTalk()); }
  }
  // where his voice comes from: his face (moves with him)
  santaMouth() { const S = this.santa, h = S?.parts?.head; return h ? wp(h) : S ? S.object.position.clone().setY(1.6) : null; }
  endTalk() {
    const T = this.talk; if (!T) return; this.talk = null;
    this.voice?.stop();
    this.panels = this.panels.filter(p => p !== T.panel);
    const m = T.panel.mesh, s0 = m.scale.clone();
    this.tween(0.35, k => m.scale.set(s0.x, s0.y * Math.max(0.05, 1 - k), s0.z), () => m.removeFromParent());
    this.santa.talk(false); this.santa.wave(false); this.santa.setExpression('happy');
    this.camLook = null;                                                     // the view stays where the player left it
    this.later(0.6, () => this.showEmotionBook());
    // he stays right where he greeted you (across the desk) and keeps watching you work
  }
  updateSanta(dt) {
    const S = this.santa; if (!S) return;
    const head = this.headPos(), T = this.talk;
    // PC: the view follows the opening (door, then Nicolas); in VR the player turns their own head
    if (this.camLook && this.view && !this.renderer.xr.isPresenting) {
      const o = S.object.position, look = !S.object.visible ? this.camLook : o.clone().setY(o.y + (T ? 1.5 : this.santaWalking ? 1.2 : 1.3));
      const c = wp(this.camera), d = look.sub(c);
      const yaw = Math.atan2(-d.x, -d.z), pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.6, 0.4);
      const [y0, p0] = this.view.get(), a = 1 - Math.exp(-dt * 2.5);
      this.view.set(y0 + Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0)) * a, p0 + (pitch - p0) * a);
    }
    if (!S.object.visible) return;
    this.voice?.at(this.santaMouth());                                      // his voice follows his face
    if (T) {
      const B = T.panel.board, now = performance.now() / 1000;
      if (!T.fontOk && T.i === 0 && pageLines.ready()) { T.fontOk = true; this.talkPages(T); T.said = -1; }
      if (T.said !== T.i) {
        T.said = T.i; B.say(T.lines[T.i] || '');
        const m = T.map[T.i];                                                // a line's first page starts its voice clip
        if (m?.first) { const key = OPENING.keys?.[m.line]; T.vdur = key && this.voice?.has(key) ? this.voice.play(key, this.santaMouth()) : 0; T.vline = m.line; T.vt0 = now; }
      }
      B.update(dt);
      const m = T.map[T.i], voiced = m && T.vline === m.line && T.vdur > 0;
      if (voiced) {                                                          // voiced: the recording sets the pace
        const vt = now - T.vt0, lastLine = T.i === T.lines.length - 1;
        S.talk(this.voice.playing, { voice: true });                         // mouth moves while he speaks
        const at = m.last ? T.vdur + (lastLine ? (OPENING.hold ?? 1) : 0.6) : m.end * T.vdur;
        if (vt >= at && !T.closing) { if (!B.done) B.skip(); this.nextTalkPage(); }   // (the text never lags behind his voice)
      } else if (m) {                                                        // no voice: each line stays up a moment after it is typed, then the next
        S.talk(!B.done);
        T.wait = B.done ? (T.wait || 0) + dt : 0;
        if (T.wait > 2.4 && !T.closing) this.nextTalkPage();
      }
      // beside his face, on the player's right if that spot is clear of the room (else the left, above him, or nearer you)
      this.placeBoard(T.panel, 1, dt);
    }
    // v2: near the doorway he turns sideways and squeezes through (the opening is narrower than his belly)
    if (this.santaPath?.doorC && S.setSqueeze) {
      const p = S.object.position, d = Math.hypot(p.x - this.santaPath.doorC.x, p.z - this.santaPath.doorC.z);
      S.setSqueeze(this.santaWalking ? THREE.MathUtils.smoothstep((this.santaPath.tuckR || 0.9) - d, 0, 0.35) : 0, head, this.santaPath.sideways);
    }
    // head follows the player once he is inside (during the walk he looks where he goes)
    S.update(dt, this.santaWalking ? null : (this.santaLook || head));
  }

  // ================================================================ 01–02 recipe book
  // The LUSH recipe book replaces the placeholder (cover + canvas pages) inside this.book, so the book still lies on the
  // desk, rises in front of you when Nicolas is done and goes back to the desk when gathering starts, exactly as before.
  async loadRecipeBook() {
    try {
      // The module reads its page images back from a canvas. When a host serves those files from another origin
      // (raw.githack.com redirects big files to raw.githubusercontent.com) the canvas would be tainted and the book
      // fails to build. So its images are requested with CORS (both hosts allow it); the module itself is untouched.
      if (!HTMLImageElement.prototype.__rbCors) {
        const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
        Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get() { return d.get.call(this); },
          set(v) { if (typeof v === 'string' && v.includes('recipe-book/assets/') && !this.crossOrigin) this.crossOrigin = 'anonymous'; d.set.call(this, v); } });
        HTMLImageElement.prototype.__rbCors = true;
      }
      const rb = await createRecipeBook({ renderer: this.renderer, assetsUrl: 'modules/recipe-book/assets/' });
      this.rb = rb;
      rb.object.scale.setScalar(RB_SCALE);
      if (this.garden) this.garden.blockers = this.garden.blockers.filter(b => b !== this.pages.mesh);
      this.book.add(rb.object);
      this.bookVrFix(rb);
      rb.on('change', (st) => { this.bookClosedDepth(st.state === 'closed'); this.onBookChange(st); });
      this.bookClosedDepth(rb.snapshot?.state !== 'open' && rb.snapshot?.state !== 'opening');
      if (['emotion', 'recipe'].includes(this.s.step)) rb.openInstant();     // loaded late: catch up
      else { this.seatBook(); this.book.position.copy(this.bookHome.pos); }   // lying on the desk: its low edge on the top
    } catch (e) {                                                            // never the placeholder book: try again
      console.warn('recipe book module:', e);
      this.rbTries = (this.rbTries || 0) + 1;
      if (this.rbTries < 5) setTimeout(() => this.loadRecipeBook(), 2000);
      else { this.rbFailed = true; this.warn('Couldn’t load the recipe book', 'Check your internet connection and refresh the page.'); }
    }
  }
  // VR (Quest) fixes for the closed book, where the cover texture broke up in the headset:
  // (1) the cover model stores its UVs as 16-bit integers stretched by a KHR_texture_transform (x38 / x16). Bake that
  //     transform into plain float UVs once, so the headset GPU samples 0..1 coordinates with no per-pixel stretch.
  // (2) the sticky notes / tabs on the page block are pulled forward in depth (polygonOffset) so they win over the pages
  //     when open. The headset depth buffer is much coarser, so with the book shut they poked through the cover: while
  //     closed that pull is switched off.
  bookVrFix(rb) {
    const todo = new Map(), texs = new Set();               // geometry -> transform (collected first: textures may be shared)
    rb.object.traverse(m => {
      if (!m.isMesh || !m.geometry?.attributes?.uv) return;
      const mats = [].concat(m.material), t = mats.map(x => x?.map).find(x => x && (x.repeat.x !== 1 || x.repeat.y !== 1 || x.offset.x || x.offset.y || x.rotation));
      if (!t) return; t.updateMatrix(); if (!todo.has(m.geometry)) todo.set(m.geometry, t.matrix.clone());
      for (const mt of mats) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (mt?.[k]) texs.add(mt[k]);
    });
    for (const [geo, M] of todo) {
      const A = geo.attributes.uv, out = new Float32Array(A.count * 2), v = new THREE.Vector2();
      for (let i = 0; i < A.count; i++) { v.fromBufferAttribute(A, i).applyMatrix3(M); out[i * 2] = v.x; out[i * 2 + 1] = v.y; }
      geo.setAttribute('uv', new THREE.BufferAttribute(out, 2));
    }
    for (const tx of texs) { tx.repeat.set(1, 1); tx.offset.set(0, 0); tx.rotation = 0; tx.updateMatrix(); }
    // (4) the front cover's feathers / buckle / beads are real geometry: a ~6 mm height field on top of the 7 mm board,
    //     painted from straight above. Seen from a low angle (sitting / crouching at the desk in VR) its steep walls
    //     stretch the painted pixels into jagged "mountains". Squash the relief to 30 % of its height: from above it
    //     looks the same (the normal map still carries the detail), from the side it stays a clean cover.
    rb.object.traverse(m => {
      if (!m.isMesh || m.name !== 'Book_FrontCover' || m.geometry.userData.reliefFlat) return;
      const g = m.geometry, P = g.attributes.position; g.computeBoundingBox();
      const top = g.boundingBox.min.y + 0.007;                // board top (the cover board is 7 mm thick)
      for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y > top) P.setY(i, top + (y - top) * 0.3); }
      P.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); g.userData.reliefFlat = true;
    });
    // (3) the cover / spine textures came as odd sizes (2850 x 1966 colour, 1425 x 983 normal + roughness). Resample them to
    //     power-of-two squares so the headset builds a clean mip chain, and filter all of them anisotropically: the book
    //     lies tilted on the desk and is seen at a slant, where the bumpy normal map shimmered and broke up without it.
    const aniso = this.renderer.capabilities.getMaxAnisotropy?.() || 8, pot = n => 2 ** Math.round(Math.log2(n)), seen = new Set();
    rb.object.traverse(m => {
      if (!m.isMesh || !/Cover|Spine/.test(m.name)) return;
      for (const mt of [].concat(m.material)) {
        if (!mt || seen.has(mt)) continue; seen.add(mt);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
          const tx = mt[k]; if (!tx || seen.has(tx)) continue; seen.add(tx);
          const im = tx.image, w = im?.width, h = im?.height;
          if (w && h && (w !== pot(w) || h !== pot(h) || w !== h)) {
            const S = Math.min(2048, pot(Math.max(w, h))), c = document.createElement('canvas'); c.width = c.height = S;
            const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, S, S);
            tx.image = c; tx.needsUpdate = true;
          }
          tx.anisotropy = aniso; tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter;
        }
        if (mt.normalMap && mt.normalScale) mt.normalScale.multiplyScalar(0.75);   // softer emboss: less sparkle with no MSAA in VR
      }
    });
    this.bookPulled = [];
    rb.object.traverse(m => { if (m.isMesh && /Scrap|Tabs|LeafB/.test(m.name)) [].concat(m.material).forEach(mt => mt?.polygonOffset && this.bookPulled.push(mt)); });
  }
  bookClosedDepth(closed) {
    for (const mt of this.bookPulled || []) if (mt.polygonOffset === closed) { mt.polygonOffset = !closed; mt.needsUpdate = true; }
  }
  // the tilted book on the desk: lift its home so the lowest edge of what it shows now (closed or open) rests on the desk top
  seatBook() {
    const b = this.book, hm = this.bookHome, p = b.position.clone(), q = b.quaternion.clone(), sc = b.scale.clone();
    b.position.copy(hm.pos); b.quaternion.copy(hm.quat); b.scale.copy(hm.scale); b.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.rb?.object || b);
    if (!box.isEmpty()) hm.pos.y += DESK_Y + 0.004 - box.min.y;
    b.position.copy(p); b.quaternion.copy(q); b.scale.copy(sc); b.updateMatrixWorld(true);
  }
  bookNormal() { return V(0, 1, 0).applyQuaternion(this.book.getWorldQuaternion(new THREE.Quaternion())); }
  // a fingertip (VR) on the emotion page: a short ray from just above the tip down onto the page
  touchBook(p) {
    const n = this.bookNormal(), ray = new THREE.Raycaster(p.clone().addScaledVector(n, 0.012), n.negate(), 0, 0.024);
    if (this.rb.pickFromRay(ray)) this.sfx('click');
  }
  onBookChange(st) {
    // an emotion was picked, marked and the page flipped to its recipe: that is the old "choose" + "recipe" step
    if (this.s.step === 'emotion' && st.state === 'open' && st.page === 'recipe' && RB_RECIPE[st.recipe]) {
      const e = EMOTIONS.find(x => x.recipe === RB_RECIPE[st.recipe]); if (e) this.chooseEmotion(e.id);
    }
  }
  syncBookQuests() {         // strike the book's ingredients as they go into the mortar (the book strikes them in its own order)
    const rb = this.rb, r = this.s.recipe; if (!rb || !r || ['emotion', 'recipe'].includes(this.s.step)) return;
    const sn = rb.snapshot; if (sn.state !== 'open' || sn.page !== 'recipe') return;
    const want = Math.min(sn.questTotal ?? 5, this.needed().filter(id => this.s.done.has(id)).length);
    if (sn.questDone < want && performance.now() - (this.rbQuestAt || 0) > 900) { this.rbQuestAt = performance.now(); rb.completeIngredient(); }
  }
  showEmotionBook() {
    // the LUSH book (GLB models + page images, ~10 MB) can still be downloading on a slow connection: wait for it instead of
    // showing anything else (the placeholder book is never shown; if the module fails, the hint says so)
    if (!this.rb) {
      if (!this.rbFailed && !this.rbWait) { this.rbWait = true; this.setHint('Opening the recipe book…', 'Loading the book. Just a moment.'); }
      if (!this.rbFailed) this.later(0.5, () => this.showEmotionBook());
      return;
    }
    this.s.step = 'emotion';
    this.pages.set({ view: 'choose', selected: null });
    this.scene.attach(this.book);
    const s0 = this.book.scale.x; this.tween(1.0, k => this.book.scale.setScalar(s0 + (1.0 - s0) * k));
    this.follow(this.book, { dist: 0.50, yOff: -0.125, speed: 6, tiltBook: true });   // ~50 cm ahead; yOff scaled with dist so it sits at the same angle below the eyes (~14°)
    this.rb?.open();                                                          // the book's own opening animation
    this.fx.emit(wp(this.book), { color: '#ffe28a', count: 30, speed: 0.5, life: 1, kind: 'spark' }); this.fx.emit(wp(this.book), { color: '#ffd9a0', count: 16, speed: 0.25, life: 1.4, kind: 'glow', size: 1.2 });
    this.setHint('01 Pick a feeling', 'The recipe book is floating above the table. Tap the feeling you’d like to share on the first page. (PC: click)');
  }
  press(panel, id) {
    this.sfx('click');
    if (panel === this.menuGear && id === 'menu') {
      // on the first guide the gear is there to try out: touching it ticks the menu row instead of opening the menu over the guide
      if (this.menuOpen && this.menuView === 'intro') {
        this.fx.emit(wp(this.menuGear.mesh), { color: '#ffd9a8', count: 18, speed: 0.25, life: 0.7, kind: 'spark' });
        if (!this.introGearTried) { this.introGearTried = true; this.menu.redraw(); }
        return;
      }
      return this.openMenu('main');
    }
    if (this.menuOpen) { if (panel === this.menu) this.menuPress(id); return; }
    if (panel === this.pages) {
      if (this.s.step === 'emotion' && EMOTIONS.some(e => e.id === id)) return this.chooseEmotion(id);
      if (id === 'begin' && this.s.step === 'recipe') return this.beginGather();
      if (id === 'back' && this.s.step === 'recipe') { this.s.step = 'emotion'; this.pages.set({ view: 'choose', selected: null }); this.setHint('01 Pick a feeling', 'Pick the feeling you’d like to share again.'); }
    }
    if (panel === this.talk?.panel && id === 'next') return this.advanceTalk();
    if (panel && panel === this.restartPanel && id === 'restart') location.reload();
  }
  chooseEmotion(id) {
    const e = EMOTIONS.find(x => x.id === id);
    this.s.emotion = e; this.s.recipeId = e.recipe; this.s.recipe = RECIPES[e.recipe]; this.s.step = 'recipe';
    this.bombModel = bathBomb(this.s.recipe.shape);                          // starts downloading now; used when the mold opens
    this.bombModel.then(m => m && this.warm([m]));                           // and its shaders / textures are ready before it appears
    this.pages.set({ selected: id });
    this.fx.emit(wp(this.book), { color: e.color, count: 24, speed: 0.35, life: 0.9, kind: 'spark' }); this.fx.emit(wp(this.book), { color: e.color, count: 12, speed: 0.2, life: 1.2, kind: 'glow', size: 1.3 });
    if (this.rb) {                                                           // the book shows the recipe itself; then it goes back to the desk
      this.setHint('02 Check the recipe', `Here’s a bath bomb recipe full of ‘${e.label}’. Check the ingredients. In a moment the book settles on the workbench and gathering begins.`);
      this.later(4.5, () => { if (this.s.step === 'recipe') this.beginGather(); });
      return;
    }
    this.later(0.6, () => { this.pages.set({ view: 'recipe' }); this.setHint('02 Check the recipe', `Here’s a bath bomb recipe full of ‘${e.label}’. Check the ingredients, then press ‘Start making’ on the right page.`); });
  }
  beginGather() {
    this.s.step = 'base';
    this.unfollow(this.book);
    this.seatBook();                                                         // the open spread is wider: rest it on its low edge
    const hm = this.bookHome, p0 = this.book.position.clone(), q0 = this.book.quaternion.clone(), s0 = this.book.scale.clone();
    this.tween(1.2, k => { const e = ease.inOut(k); this.book.position.lerpVectors(p0, hm.pos, e); this.book.quaternion.slerpQuaternions(q0, hm.quat, e); this.book.scale.lerpVectors(s0, hm.scale, e); });
    this.pages.set({ view: 'work' });
    this.makeMold();
    this.setGuide(null); this.setMarkers([]);                                // v2: the motion guide + the arrow wait until Santa's first line is over
    const showBase = () => {
      if (this.s.step !== 'base') return;
      this.setHint('03 Gather · Base', 'Pick up the Fairy Sugar and Star Powder bottles on the right of the workbench and tilt them over the mortar to pour. (PC: drag a bottle over the mortar and hold R to tilt)');
      const id = this.nextNeeded(); this.setMarkers(id && this.bottles[id] ? [this.bottles[id]] : []);   // one at a time, in recipe order
    };
    // the book is back on the table (1.2 s): Santa's last two opening lines, then the base step's line
    const lines = OPENING.afterBook || [], step = 5.2; let t = 1.3;
    lines.forEach(l => { this.later(t, () => { if (this.s.step === 'base') this.santaSay(l, step - 0.2); }); t += Math.max(step, this.sayTime(l, step - 0.2) + 0.3); });   // (a line in two bubbles takes longer)
    this.later(t, () => {
      if (this.s.step !== 'base') return;
      this.stageSay('base');
      // once he has finished saying it (the recording's length; unvoiced: the time to read it)
      this.later(this.voice?.has('base') ? this.voice.length('base') + 0.2 : this.sayTime(STAGE_LINES.base, 6) - 1.5, showBase);
    });
  }
  needed() { const r = this.s.recipe; return r ? [...BASE, ...r.naturals] : []; }
  nextNeeded() { return this.needed().find(id => !this.s.done.has(id)); }

  drawBook(g, P) {
    const st = P.state, W = P.W, H = P.H, half = W / 2;
    if (!P.bg) { g.fillStyle = INK.paper; g.fillRect(0, 0, W, H); }
    const grad = g.createLinearGradient(half - 60, 0, half + 60, 0); grad.addColorStop(0, 'rgba(120,84,50,0)'); grad.addColorStop(0.5, 'rgba(120,84,50,.35)'); grad.addColorStop(1, 'rgba(120,84,50,0)');
    g.fillStyle = grad; g.fillRect(half - 60, 0, 120, H);
    if (!st.view) { P.text('LUSH SANTA', half / 2, H / 2 - 60, { size: 56, weight: 700, color: INK.red, align: 'center' }); P.text('Santa’s Recipe Book', half / 2, H / 2 + 10, { size: 44, align: 'center' }); P.text('Opens after Nicolas says hello', half + half / 2, H / 2 - 20, { size: 30, color: INK.sub, align: 'center' }); return; }
    if (st.view === 'choose') {
      P.text('LUSH SANTA · Santa’s Recipe Book', half / 2, 40, { size: 26, weight: 700, color: INK.red, align: 'center' });
      P.text('What feeling would', half / 2, 90, { size: 42, weight: 700, align: 'center' });
      P.text('you like to share?', half / 2, 145, { size: 42, weight: 700, align: 'center' });
      P.text('Tap one feeling with your finger', half + half / 2, 40, { size: 26, color: INK.sub, align: 'center' });
      EMOTIONS.forEach((e, i) => {
        const col = i < 3 ? 0 : 1, row = i % 3, x = col * half + 50, y = (col ? 110 : 230) + row * 150;
        P.button(e.id, x, y, half - 100, 128, e.label, { color: st.selected === e.id ? '#2b2b2b' : e.color, size: 38, sub: e.sub });
      });
      return;
    }
    const r = this.s.recipe, e = this.s.emotion; if (!r) return;
    // left page: the recipe
    P.text(`‘${e.label}’ recipe`, 50, 34, { size: 30, weight: 700, color: e.color });
    const revealed = this.s.revealed;
    P.text(revealed ? `${r.name} · ${r.moldName}` : 'Name · shape: ? ? ?  (revealed when the mold opens)', 50, 80, { size: revealed ? 40 : 30, weight: 700, color: revealed ? INK.green : INK.sub });
    let y = 150;
    P.text('① Base (first)', 50, y, { size: 28, weight: 700, color: INK.red }); y += 44;
    const row = (id, locked) => {
      const it = ING[id], done = this.s.done.has(id), next = this.nextNeeded() === id && st.view === 'work';
      if (next) { P.round(30, y - 8, half - 80, 86, 16); g.fillStyle = '#fff0c4'; g.fill(); }
      const c = done ? INK.green : locked ? '#b9aa9b' : INK.ink;
      P.text(done ? '✓' : locked ? '·' : '○', 50, y, { size: 34, weight: 700, color: c });
      P.text(it.name + (it.real ? ` (${it.real})` : ''), 96, y, { size: 34, weight: 700, color: c });
      P.text(`${LOC[it.location]} · ${ACT[it.action]}${locked && !done ? ' · locked' : ''}`, 96, y + 42, { size: 24, color: done ? INK.green : INK.sub });
      y += 92;
    };
    BASE.forEach(id => row(id, false));
    y += 8; P.text('② Natural ingredients', 50, y, { size: 28, weight: 700, color: INK.red }); y += 44;
    const baseDone = BASE.every(id => this.s.done.has(id));
    r.naturals.forEach(id => row(id, !baseDone));
    // right page
    const x0 = half + 50;
    if (st.view === 'recipe') {
      P.text('Got all the ingredients?', half + half / 2, 120, { size: 40, weight: 700, align: 'center' });
      P.text('When you’re ready, press the button', half + half / 2, 190, { size: 28, color: INK.sub, align: 'center' });
      P.text('and go gather them.', half + half / 2, 230, { size: 28, color: INK.sub, align: 'center' });
      P.button('begin', half + 90, H - 260, half - 180, 110, 'Start making', { color: INK.green, size: 44 });
      P.button('back', half + 160, H - 120, half - 320, 70, 'Pick another feeling', { color: '#8a6f5e', size: 26 });
    } else {
      P.text('What to do now', x0, 50, { size: 30, weight: 700, color: INK.red });
      P.text(this.hintTitle || '', x0, 100, { size: 34, weight: 700, maxW: half - 100 });
      P.text(this.hintBody || '', x0, 160, { size: 26, color: INK.sub, maxW: half - 100, lineH: 36 });
      const left = this.needed().filter(id => !this.s.done.has(id)).length;
      P.text(left ? `${left} ingredient${left > 1 ? 's' : ''} left` : 'All ingredients ready ✓', x0, H - 160, { size: 32, weight: 700, color: left ? INK.ink : INK.green });
      if (this.s.step === 'pound' || this.s.pounds) P.text(`Pound ${this.s.pounds} / ${POUNDS}`, x0, H - 100, { size: 30, color: INK.sub });
    }
  }

  // ================================================================ 03–04 ingredients
  canAdd(id) {
    const st = this.s.step;
    if (!this.needed().includes(id)) { this.warnWrong(id); return false; }
    if (this.s.done.has(id)) { this.toast(`${ING[id].name} is already in`); return false; }
    if (!ING[id].base && !BASE.every(b => this.s.done.has(b))) { this.toast('Add the base (Fairy Sugar, Star Powder) first'); return false; }
    if (!['base', 'naturals'].includes(st)) return false;
    return true;
  }
  addToMortar(obj, id, absorb = true) {
    if (!this.canAdd(id)) return false;
    // v2: a cut fruit counts only once both halves are in the mortar
    if (obj?.userData.pairId && absorb) {
      const c = this.zonePoint(this.zones.mortar), pid = obj.userData.pairId;
      const other = this.grabs.find(x => x !== obj && x.userData.pairId === pid && x.parent);
      if (other) {
        obj.userData.pairId = null;                                          // (so cleanupPair leaves the other half alone)
        this.sfx('add'); Foley.squish(c);
        this.fx.emit(c, { color: ING[id].color, count: 18, speed: 0.22, gravity: 0.7, life: 0.6, kind: 'drop', size: 0.7 });
        this.absorb(obj, c);
        this.toast(`Half the ${ING[id].name} is in! Add the other half too`);
        if (['base', 'naturals'].includes(this.s.step)) this.setHint('04 Prep · Squeeze', `Squeeze the other ${ING[id].name} half over the mortar too.`);
        this.setMarkers([other]);
        return true;
      }
    }
    this.s.done.add(id); this.sfx(ING[id].action === 'pour' ? 'pour' : 'add');
    const c = this.zonePoint(this.zones.mortar);
    { const a = ING[id].action; (a === 'cutSqueeze' ? Foley.squish : ['leaves', 'petals', 'tear'].includes(a) ? Foley.rustle : Foley.powder)(c); }
    this.later(0.25, () => Foley.chime(c));                                  // 뾰로로옹: it is in
    this.fx.emit(c, { color: ING[id].color, count: 30, speed: 0.25, gravity: 0.6, life: 0.7, kind: 'dust' });
    if (obj && absorb) this.absorb(obj, c);
    this.updateContents();
    this.toast(`${ING[id].name} added`);
    if (this.s.step === 'base' && BASE.every(b => this.s.done.has(b))) this.toNaturals();
    else if (this.s.step === 'naturals' && this.needed().every(x => this.s.done.has(x))) this.later(0.8, () => this.toPound());
    else if (this.s.step === 'naturals') this.naturalsHint();
    else if (this.s.step === 'base') this.setMarkers([this.bottles[this.nextNeeded()]]);
    this.pages.redraw();
    return true;
  }
  absorb(obj, c) {
    this.forceRelease(obj); this.ungrab(obj);
    const p0 = wp(obj), s0 = obj.scale.clone();
    this.tween(0.45, k => { obj.position.copy(this.group.worldToLocal(p0.clone().lerp(c, k).add(V(0, Math.sin(k * Math.PI) * 0.04, 0)))); obj.scale.copy(s0).multiplyScalar(1 - k * 0.85); }, () => obj.removeFromParent(), obj);
  }
  updateContents() {
    const ids = [...this.s.done]; if (!ids.length) return;
    const col = new THREE.Color(0, 0, 0); ids.forEach(id => col.add(new THREE.Color(ING[id].color))); col.multiplyScalar(1 / ids.length);
    this.contents.material.color.copy(col); this.contents.visible = true;
    const y = 0.026 + Math.min(ids.length, 5) * 0.005; this.contents.position.y = y;   // rises inside the bowl's cavity
    const s = cavityR(y) * 0.96 / 0.058; this.contents.scale.set(s, 1, s);
  }
  toNaturals() {
    this.s.step = 'naturals';
    this.later(0.8, () => this.stageSay('naturals'));
    this.naturalsHint();
  }
  naturalsHint() {
    const left = this.s.recipe.naturals.filter(id => !this.s.done.has(id));
    const lines = left.map(id => `${ING[id].name} (${LOC[ING[id].location]})`).join(', ');
    this.setHint('03~04 Gather · Prep the naturals', `Following the recipe book, gather ${lines}, prep them and add them to the mortar.${left.some(id => ING[id].location === 'drawer') ? ' Grab a drawer handle and pull to open it (PC: click).' : ''}`);
    const next = this.nextNeeded();
    this.setMarkers([next && this.locationTarget(next)]);                     // only the next ingredient of the recipe
    // motion guide for that ingredient: a drawer one -> pull the drawer (grab), a bottle one -> pour, a herb in the pots on the left shelf -> pinch
    this.setGuide(this.naturalsGuide());
    this.pages.redraw();
  }
  // the motion the next ingredient needs right now: a drawer one -> pull the drawer (grab), a bottle -> pour, a herb in the pots -> pinch,
  // a fruit -> grab it (cut on the board once it lies there, squeeze the halves = grab)
  naturalsGuide() {
    const next = this.nextNeeded(), loc = ING[next]?.location;
    if (this.board?.userData.item) return 'cut';
    return loc === 'drawer' ? 'grab' : loc === 'shelf' ? 'pour' : loc === 'pot' ? 'pinch' : loc === 'basket' ? 'grab' : null;
  }
  // an ingredient the recipe still waits for (so picking up a wrong / finished one never switches the guide)
  stillNeeded(id) { return !!id && this.needed().includes(id) && !this.s.done.has(id); }
  locationTarget(id) {
    const loc = ING[id].location;
    if (loc === 'shelf') return this.bottles[id];
    if (loc === 'basket') return this.fruits[id] || this.basket;
    if (loc === 'pot') { const p = this.garden?.plants.find(p => p.herb === id); return p ? { obj: p.mesh, off: V(0, 0.08, 0) } : null; }
    if (loc === 'drawer') { const d = this.drawers.find(d => d.id === id); return d ? { obj: d.tag, mode: 'forward' } : null; }
  }

  onHerbDrop(it) {      // a picked leaf/petal let go: into the mortar?
    const byMouse = this.garden.mouse && this.garden.mouse.held === it;
    const z = this.zones.mortar, c = this.zonePoint(z), p = it.mesh.position;
    let over;
    if (byMouse) { const ray = this.mouseRay(); over = ray && ray.distanceToPoint(c) < z.r * 1.25; }
    else over = Math.hypot(p.x - c.x, p.z - c.z) < z.r && p.y > c.y - 0.04 && p.y < c.y + 0.4;
    if (!over || !this.canAdd(it.herb)) { this.vanishHerb(it); return true; }   // dropped on the floor / a table: it just disappears
    this.garden.items.splice(this.garden.items.indexOf(it), 1);
    const p0 = p.clone();
    this.tween(0.4, k => { it.mesh.position.copy(p0.clone().lerp(c, k)); it.mesh.scale.setScalar(1 - k * 0.8); }, () => it.mesh.removeFromParent());
    this.addToMortar(null, it.herb);                                         // (its rustle plays in addToMortar)
    return true;
  }

  vanishHerb(it) {
    const g = this.garden; g.items.splice(g.items.indexOf(it), 1); g.falling = g.falling.filter(f => f.it !== it);
    const m = it.mesh, s0 = m.scale.clone(), p0 = wp(m);
    // it flutters down onto whatever is below (table or floor), then fades away
    const r = new THREE.Raycaster(p0.clone().add(V(0, 0.01, 0)), V(0, -1, 0), 0, 3);
    const hit = r.intersectObject(this.root, true).find(h => h.object.visible && !h.object.isPoints);
    const p1 = V(p0.x, hit ? hit.point.y + 0.003 : 0.003, p0.z), dur = THREE.MathUtils.clamp(Math.sqrt(Math.max(0, p0.y - p1.y)) * 0.6, 0.15, 0.7);
    this.tween(dur, k => { m.position.copy(m.parent.worldToLocal(p0.clone().lerp(p1, k * k))); m.rotation.z += 0.08; }, () => {
      this.fx.emit(p1, { color: '#d9f2c8', count: 8, speed: 0.12, life: 0.5, kind: 'drop', size: 0.6 });
      this.tween(0.4, k => m.scale.copy(s0).multiplyScalar(Math.max(0.01, 1 - k)), () => m.removeFromParent());
    });
  }

  // drawers
  // VR: the knob is a handle of the herb garden's input hub. Close the fist (or pinch) on it and pull: the drawer slides out
  // along its rails and follows the hand (drawers.js turns the hand position into how far it is open). Let go = it stays
  // where it is (nearly shut = it closes by itself). PC keeps the click on the drawer (toggleDrawer).
  knobGrab(d) {
    const ds = this.drawerSet, x = d.ds; if (!this.garden || !ds) return;
    const knob = x.parts.find(p => /^Drawer_Knob/.test(p.o.name))?.o || d.obj;
    const src = { id: 'hand', hold: V(), hvel: V(), pos: V() }; let anchor = null;
    this.garden.addGrabbable({
      object: knob, meshes: [], modes: ['fist', 'pinch'], reach: 0.06,   // meshes: [] = the mouse does not take it (PC clicks open drawers)
      distance: (p) => Math.max(0, ds.knobPos(x).distanceTo(p) - 0.02),
      onGrab: (a) => {
        anchor = a; a.getWorldPosition(src.hold);
        ds.grabs.set(src, { d: x, t0: x.t, p0: src.hold.clone() }); x.shut = false;
      },
      onRelease: () => { if (!anchor) return; anchor = null; ds.drop(src); d.open = x.t >= 0.15; },
      update: () => { if (anchor) anchor.getWorldPosition(src.hold); }
    });
  }
  toggleDrawer(d) {
    if (d.busy) return; d.busy = true; setTimeout(() => d.busy = false, 500);
    d.open = !d.open;
    if (d.ds) { const from = d.ds.t, to = d.open ? 1 : 0; d.ds.shut = false; this.tween(0.4, k => { d.ds.t = from + (to - from) * ease.inOut(k); }); }
    else {
      const from = d.obj.position.clone(), to = d.open ? d.p0.clone().add(d.delta) : d.p0.clone();
      this.tween(0.4, k => d.obj.position.lerpVectors(from, to, ease.inOut(k)));
    }
    if (!d.ds && d.open && !(d.item && d.item.parent)) this.later(0.35, () => this.spawnDrawerItem(d));
  }
  // the ingredients lie inside their drawer and ride with it: pull the drawer open by its knob, then take them out by hand.
  // Each drawer holds DRAWER_STOCK of its ingredient side by side (d.stock = the ones still inside). Every one is its own
  // grabbable, and a pinch / fist / click takes the single nearest one, so one grab = exactly one piece. The drawer refills
  // when it is opened again after its last piece was taken.
  fillDrawer(d) {
    const ws = d.ds.slot.getWorldScale(V()).x, w = d.ds.floor.w * ws;                 // floor width in metres
    const wide = d.id === 'ginger' || d.id === 'fir', each = wide ? 0.03 : 0.022;        // room per piece across the drawer (metres)
    const n = Math.max(2, Math.min(DRAWER_STOCK, Math.floor(0.95 * w / each)));          // as many as fit side by side (ginger: 3 in a small drawer)
    const gap = Math.min(w / n, wide ? 0.05 : 0.035) / ws;                               // spacing in slot space, centred
    // a bed of paper shreds raises the floor so the pieces show over the drawer's tall front (and reach in less deep)
    if (!d.bed) {
      const f = d.ds.floor, h = f.wall * 0.55, bed = new THREE.Mesh(new THREE.BoxGeometry(f.w + 0.012, h, f.d), mat(0xc9a46a, { roughness: 1 }));
      bed.position.set(0, h / 2, 0); bed.name = 'DrawerBed'; d.ds.slot.add(bed); d.bed = h;
    }
    for (let i = 0; i < n; i++) this.spawnDrawerItem(d, (i - (n - 1) / 2) * gap, i);
  }
  spawnDrawerItem(d, u = 0, i = 0) {
    const id = d.id, it = this.make('ing_' + id, () => PH.stick(id));
    it.userData.ing = id;
    if (ING[id].action === 'break' || ING[id].action === 'tear') it.userData.breakable = true;
    if (d.ds) {
      // the chest's drawers are open boxes: it lies on the floor inside, along the drawer, and rides with it. Reach in and take it.
      const slot = d.ds.slot, jit = Math.sin(i * 12.9898 + id.length) * 0.5;   // a hair crooked each, not a perfect row
      slot.add(it); it.position.set(u, (d.bed || 0) + 0.002, -d.ds.floor.d * 0.12 + jit * 0.012);   // on the bed, a little towards the back it.rotation.set(0, Math.PI / 2 + jit * 0.18, 0);
      slot.updateWorldMatrix(true, false); it.scale.setScalar((id === 'ginger' ? 0.65 : 0.8) / slot.getWorldScale(V()).x);
      it.updateWorldMatrix(true, true);
      { // lengthwise along the drawer (front to back), so they lie side by side: the models do not all have their long side on the same axis
        const inv = slot.matrixWorld.clone().invert(), sb = new THREE.Box3().setFromObject(it).applyMatrix4(inv), sz = sb.getSize(V());
        if (sz.x > sz.z) { it.rotation.y += Math.PI / 2; it.updateWorldMatrix(true, true); }
      }
      this.conv?.clip(it);
      this.addHitProxy(it, 0.02);                                              // a slim click box: the mouse takes the piece under it, not its neighbour
      const g = this.grab(it, { modes: ['pinch', 'fist'], reach: 0.035 });
      // the hub takes the single nearest grabbable. The pieces lie close together (their boxes touch), so "nearest" is measured
      // to each piece's centre: the hand gets the one it is on, never two
      if (g) { const bx = new THREE.Box3(), c = V(); g.distance = (q) => { bx.setFromObject(it).getCenter(c); return Math.max(0, c.distanceTo(q) - 0.012); }; }
      it.userData.home = { pos: wp(it), quat: it.getWorldQuaternion(new THREE.Quaternion()) };
      it.userData.inDrawer = d; d.stock.push(it);
      return;
    }
    d.item = it;
    // no painted cabinet: the old way (flies out in front of the cabinet)
    const p = d.c.clone().add(V(0.17, 0.03, 0));
    it.position.copy(this.group.worldToLocal(p.clone())); this.group.add(it);
    this.grab(it, { modes: ['pinch', 'fist'], reach: 0.05 });
    const n = this.drawers.filter(x => x.item && x !== d).length, out = L.drawerOut.clone().add(V(0.07 * n, 0, 0));
    it.userData.home.pos = out.clone();
    this.tweenTo(it, out, null, 0.9, () => { if (!it.userData.holder) this.restBelow(it); });
  }

  // break / tear (two hands in XR, Space on PC)
  breakItem(o) {
    if (o.userData.broken) return; o.userData.broken = true; this.sfx('break');
    (ING[o.userData.ing]?.action === 'tear' ? Foley.tear : Foley.snap).call(Foley, wp(o));
    const id = o.userData.ing, pieces = this.make('pieces_' + id, () => PH.pieces(id));
    const p = wp(o); pieces.position.copy(this.group.worldToLocal(p.clone())); this.group.add(pieces);
    pieces.userData.ing = id; pieces.userData.squeeze = true;   // "Space over the mortar" also drops them in
    this.grab(pieces, { modes: ['pinch', 'fist'], reach: 0.05 });
    pieces.userData.home = { pos: p.clone(), quat: new THREE.Quaternion() };
    this.handOver(o, pieces);
    this.ungrab(o); o.removeFromParent();
    const d = this.drawers.find(x => x.id === id); if (d) d.item = pieces;
    this.fx.emit(p, { color: ING[id].color, count: 24, speed: 0.3, gravity: 0.8, life: 0.6, kind: 'dust' });
    this.toast(ING[id].action === 'tear' ? 'Torn! Now add it to the mortar' : 'Snapped! Now add it to the mortar');
    if (!pieces.userData.holder) this.restBelow(pieces);
    if (this.guideName === 'snap') this.setGuide(this.s.step === 'naturals' ? 'grab' : null);   // snapped: back to the drawer guide
  }

  // knife: cut what lies on the board
  tryCut() {
    const item = this.board.userData.item;
    if (!item) return this.toast('Put an ingredient on the cutting board first');
    const id = item.userData.ing, c = wp(this.board, V(0, 0.02, 0)); this.sfx('cut');
    try { window.Audio3D?.shot('cut', c); } catch (e) {} if (ING[id].action === 'cutSqueeze') Foley.fruit(c); else Foley.wood(c);   // a short thud: the juicy squish + drips belong to the squeeze, not the cut
    this.fx.emit(c, { color: ING[id].color, count: 24, speed: 0.25, gravity: 0.8, life: 0.5, kind: 'drop', size: 0.7 });
    this.ungrab(item); item.removeFromParent(); this.board.userData.item = null;
    if (item === this.fruits[id]) this.later(1.2, () => this.spawnFruit(id));
    this.setMarkers([]);                                                     // the knife is done: its marker goes
    if (this.s.step === 'naturals') this.setGuide('grab');                   // cut: now pick the halves / slices up (squeeze = the GRAB loop)
    const making = ['base', 'naturals'].includes(this.s.step);     // after the making steps cutting still works, the step hints stay put
    if (ING[id].action === 'cutSqueeze') {
      [-1, 1].forEach((sgn, i) => {
        const h = this.make('half_' + id, () => PH.fruitHalf(id));
        const p = c.clone().add(V(0, 0.002, sgn * 0.035)); h.position.copy(this.group.worldToLocal(p.clone())); this.group.add(h);
        h.userData.ing = id; h.userData.squeeze = true; h.userData.pairId = id;
        this.grab(h, { modes: ['pinch', 'fist'], reach: 0.04 });
      });
      this.toast('Cut in half! Squeeze both halves over the mortar');
      if (making) this.setHint('04 Prep · Squeeze', 'Pick up each half and squeeze it over the mortar by closing your hand tight. (PC: drag a half over the mortar and press Space)');
    } else {
      const s = this.make('pieces_' + id, () => PH.pieces(id));
      s.position.copy(this.group.worldToLocal(c.clone())); this.group.add(s);
      s.userData.ing = id; s.userData.squeeze = true;
      this.grab(s, { modes: ['pinch', 'fist'], reach: 0.05 });
      this.toast('Sliced! Add the ginger slices to the mortar');
      if (making) this.setHint('04 Prep · Sliced', 'Pick up the ginger slices and add them to the mortar.');
    }
  }

  // ================================================================ 05 pound
  toPound() {
    this.s.step = 'pound'; this.s.pounds = 0;
    this.setHint('05 Pound', `Lift the pestle and bring it down into the mortar ${POUNDS} times, thump thump, to make a fine powder. (PC: hold the pestle and press Space)`);
    this.pestle.userData.armed = true; this.pestle.userData.lastTip = null;
    this.setMarkers([this.pestle]); this.pages.redraw(); this.stageSay('pound');
  }
  pound() {
    if (this.s.step !== 'pound') return this.toast('Add every ingredient before pounding');
    this.s.pounds++; this.sfx('pound'); Foley.stone(this.zonePoint(this.zones.mortar), true); Foley.grind(this.zonePoint(this.zones.mortar));   // a stone thump + the crunch of the pestle head
    const c = this.zonePoint(this.zones.mortar);
    this.fx.emit(c, { color: this.s.recipe.powder, count: 18, speed: 0.3, gravity: 0.8, life: 0.6, dir: V(0, 1, 0), kind: 'dust' });
    this.toast(`Thump! ${this.s.pounds} / ${POUNDS}`);
    if (this.mouseObj === this.pestle) this.pestleDip = 1;
    this.contents.material.color.lerp(new THREE.Color(this.s.recipe.powder), 1 / (POUNDS - this.s.pounds + 1));
    this.pages.redraw();
    if (this.s.pounds >= POUNDS) {
      this.s.step = 'powder'; this.later(0.2, () => Foley.chime(c));
      const heap = this.mortarPowder;                                        // the loose powder heap of the mortar module pops up in the recipe's colour
      if (heap) {
        heap.material.color.set(this.s.recipe.powder); heap.visible = true; this.contents.visible = false;
        this.tween(0.5, k => heap.scale.set(1, Math.max(0.05, ease.back(k)), 1));
        this.fx.emit(c, { color: this.s.recipe.powder2 || '#fff3b0', count: 22, speed: 0.3, life: 0.9, kind: 'spark' });
      }
      this.toast('Powder done!');
      this.setHint('Powder done!', `You made ${this.s.recipe.powderDesc.replace(/^An? /, m => m.toLowerCase())}.`);
      this.later(0.6, () => this.showMold());                                // only now does the mold come onto the desk
      this.later(1.4, () => this.toPour());
    }
  }

  // ================================================================ 06 mold
  makeMold() {
    if (this.mold) return;
    this.mold = this.make('mold_' + this.s.recipe.shape, () => PH.mold(this.s.recipe.shape)); this.mold.position.copy(L.mold); this.group.add(this.mold);
    // the mold stays off the desk until the powder is ready (showMold): the mortar has the middle of the table to itself till then.
    // Made (and its shaders warmed) now, so it pops in later without a hitch.
    this.mold.visible = false; this.warm([this.mold]);
    this.moldRim = 0.036;                                                     // where the lid shuts (above the mold's origin)
    const mold = this.mold;
    loadTool('mold_' + (BOMB_OF_SHAPE[this.s.recipe.shape] || 'silent')).then(m => {   // the stone mold in the recipe's own shape
      if (!m || mold !== this.mold) return;
      const base = m.getObjectByName('Mold_Base'), lid = m.getObjectByName('Mold_Lid'), powder = m.getObjectByName('Mold_Powder');
      if (!base || !lid) return;
      this.useModel(mold, base); this.moldRim = base.position.y;                // the base's rim (its cavity goes down from there)
      lid.removeFromParent(); lid.position.set(0, 0, 0); this.moldLidModel = lid;
      if (powder) { powder.removeFromParent(); powder.position.y -= base.position.y; this.moldPowderModel = powder; }
      this.warm([mold, lid, powder]);                                         // ready (shaders + textures) before it appears
    });
    this.zones.mold = { obj: this.mold, off: V(0, 0.03, 0), r: 0.1, hover: 0.13 };
  }
  showMold() {               // the powder is done: the mold appears on the desk with a soft sparkle, ready for the pour
    this.makeMold(); const m = this.mold; if (m.visible) return;
    m.visible = true; m.scale.setScalar(0.01);
    this.tween(0.6, k => m.scale.setScalar(Math.max(0.01, ease.back(k))));
    const c = wp(m, V(0, 0.04, 0)), col = this.s.recipe.powder;
    this.fx.emit(c, { color: '#fff3b0', count: 26, speed: 0.35, life: 0.9, kind: 'spark' }); this.fx.emit(c, { color: col, count: 14, speed: 0.2, life: 1.2, kind: 'glow', size: 1.2 });
  }
  toPour() {
    this.s.step = 'pour';
    this.setGrabEnabled(this.mortar, true); this.forceRelease(this.pestle); this.goHome(this.pestle);
    this.setHint('06 Pour into the mold', 'Pick up the mortar and tilt it over the mold that just appeared beside it to pour the powder. (PC: drag the mortar over the mold and hold R)');
    this.setMarkers([this.mortar]); this.stageSay('pour');
  }
  moldFilled() {
    this.s.step = 'press';
    this.setGuide(null);
    this.forceRelease(this.mortar); this.setGrabEnabled(this.mortar, false); this.goHome(this.mortar);
    this.contents.visible = false;
    this.mortarPowder && (this.mortarPowder.visible = false);
    const pw = this.moldPowderModel;
    if (pw) {                                                                  // the mold module's powder heap fills the cavity from the bottom up
      this.fill = new THREE.Group(); this.fill.position.y = this.moldRim; this.fill.add(pw); this.mold.add(this.fill);
      pw.geometry.computeBoundingBox(); const y0 = pw.position.y, lo = pw.geometry.boundingBox.min.y;
      this.tween(0.5, k => { const f = Math.max(0.02, ease.out(k)); pw.scale.y = f; pw.position.y = y0 + lo - lo * f; });
    } else {
      this.fill = new THREE.Mesh(new THREE.CircleGeometry(0.068, 28).rotateX(-Math.PI / 2), mat(this.s.recipe.powder, { roughness: 1 }));
      this.fill.position.y = 0.022; this.mold.add(this.fill);
    }
    this.lid = this.make('moldLid', PH.lid); this.useModel(this.lid, this.moldLidModel);
    this.lid.position.copy(this.group.worldToLocal(wp(this.mold, V(0, this.moldRim + LID_UP - 0.036, 0)))); this.group.add(this.lid);
    this.lidPressT = 0;
    this.setHint('06 Press it together', 'Put your hands on the mold and press down to close the lid. (PC: click the lid or press Space)');
    this.setMarkers([this.lid]); this.stageSay('press');
  }
  lidClick() { if (this.s.step === 'press') this.closeLid(); else if (this.s.step === 'open') this.openLid(); }
  closeLid() {
    if (this.s.step !== 'press') return;
    this.s.step = 'closing'; Foley.press(wp(this.mold));                     // 꾸욱
    const p0 = this.lid.position.clone(), p1 = this.group.worldToLocal(wp(this.mold, V(0, this.moldRim, 0)));
    this.tween(0.5, k => this.lid.position.lerpVectors(p0, p1, ease.inOut(k)), () => {
      this.fx.emit(wp(this.mold, V(0, 0.04, 0)), { color: '#ffffff', count: 30, speed: 0.4, life: 0.6, kind: 'dust', size: 1.2 });
      this.s.step = 'open';
      this.grab(this.lid, { modes: ['pinch', 'fist'], reach: 0.05 }); this.stageSay('open');
      this.setHint('06 Open the mold', 'Grab the lid handle and lift it to open the mold. Which bath bomb will it be? (PC: click the lid)');
    });
  }
  openLid() {
    if (this.s.step !== 'open') return;
    this.s.step = 'reveal'; this.sfx('reveal');
    this.forceRelease(this.lid); this.ungrab(this.lid);
    const lid = this.lid, p0 = lid.position.clone(), p1 = p0.clone().add(V(0.05, 0.18, 0.1));
    this.tween(0.6, k => { lid.position.lerpVectors(p0, p1, ease.out(k)); lid.scale.setScalar(1 - k); }, () => lid.removeFromParent());
    this.fill.visible = false;
    const r = this.s.recipe;
    this.bomb = this.make('bathbomb_' + r.shape, () => PH.bathbomb(r.shape, r.powder));
    this.bomb.position.copy(this.group.worldToLocal(wp(this.mold, V(0, 0.004, 0)))); this.bomb.scale.setScalar(0.01); this.group.add(this.bomb);
    const holder = this.bomb;                                                // the LUSH model replaces the placeholder as soon as it is loaded
    (this.bombModel ||= bathBomb(r.shape)).then(m => {
      if (!m) return; const ph = holder.userData.placeholder; if (ph) ph.removeFromParent();
      m.rotation.y = Math.PI / 2; holder.add(m); holder.userData.swapped = true;   // its face (+z) towards the player (+x)
    });
    this.tween(0.7, k => this.bomb.scale.setScalar(Math.max(0.01, ease.back(k))));
    this.fx.emit(wp(this.mold, V(0, 0.05, 0)), { color: '#fff3b0', count: 40, speed: 0.5, life: 1.0, kind: 'spark' }); this.fx.emit(wp(this.mold, V(0, 0.05, 0)), { color: '#ffe8c0', count: 20, speed: 0.25, life: 1.3, kind: 'glow', size: 1.2 });
    this.s.revealed = true; this.pages.redraw();
    this.toast(`${r.name}!`);
    this.later(1.0, () => this.bombDone());
  }

  // the wrap pattern as a texture tiled for a surface `size` metres across (null while it is still loading: plain red paper)
  wrapTexFor(size, key = this.s.wrapKey || RECIPE_WRAP[this.s.recipeId] || 'trees') {
    const b = this.wrapBase[key]; if (!b) return null;
    // one texture per pattern and size, sharing the pattern's picture on the GPU. (Texture.clone() marks the picture as
    // changed, so every clone uploaded the whole image again, on Quest a stall right when the paper / gift box appeared.)
    const id = key + '@' + size, cache = this.wrapTexCache ||= {};
    if (cache[id]) return cache[id];
    const t = new THREE.Texture(); t.source = b.source;
    for (const k of ['colorSpace', 'wrapS', 'wrapT', 'anisotropy', 'flipY', 'magFilter', 'minFilter', 'generateMipmaps', 'premultiplyAlpha']) t[k] = b[k];
    t.repeat.setScalar(size / WRAPS[key].tile); t.version = Math.max(1, b.version);
    return cache[id] = t;
  }
  otherWrapKey() { const mine = this.s.wrapKey || RECIPE_WRAP[this.s.recipeId] || 'trees'; return Object.keys(WRAPS).find(k => k !== mine); }

  // the bath bomb is finished as it comes out of the mold (the topping step was removed): straight on to wrapping
  bombDone() {
    this.s.step = 'decorated';
    this.zones.bomb = { obj: this.bomb, off: V(0, 0.06, 0), r: 0.09, hover: 0.12 };
    this.setHint('Bath bomb done!', 'Shall we go wrap the gift?');
    this.setMarkers([]);
    this.warmStage();                                    // anything new on the desk since the title screen: ready before the belt runs
    this.prepareLeaving([this.conv.t1, ...this.t1Objects(true)]);
    this.later(1.8, () => this.toWrap());
  }

  // ================================================================ 07 decoration (no longer used: bombDone() skips it)
  toDecor() {
    this.s.step = 'decor';
    const d = this.s.recipe.decor;
    this.zones.bomb = { obj: this.bomb, off: V(0, 0.06, 0), r: 0.09, hover: 0.12 };
    if (d.mode === 'place') {
      this.decorObj = this.make('decor_' + this.s.recipeId, () => PH.decorPlace(d));
      this.decorObj.position.copy(this.group.worldToLocal(wp(this.mold).add(V(0.12, 0.0, 0.06)))); this.group.add(this.decorObj);
      this.grab(this.decorObj, { modes: ['pinch', 'fist'], reach: 0.04 });
      this.setHint('07 Final touch', `Pick up the ${d.label} and place it on the bath bomb. (PC: drag it onto the bath bomb and let go)`);
    } else {
      this.decorObj = this.make('shaker_' + this.s.recipeId, () => PH.shaker(d));
      this.decorObj.position.copy(this.group.worldToLocal(wp(this.mold).add(V(0.12, 0.0, 0.06)))); this.group.add(this.decorObj);
      this.grab(this.decorObj, { modes: ['fist', 'pinch'], reach: 0.04 });
      this.sprinkleT = 0;
      this.setHint('07 Final touch', `Pick up the shaker and tilt it over the bath bomb to sprinkle the ${d.label}. (PC: hold R)`);
    }
    this.setMarkers([this.decorObj]); this.stageSay(d.mode === 'place' ? 'decorPlace' : 'decorSprinkle');
  }
  decorDone() {
    this.s.step = 'decorated';
    this.forceRelease(this.decorObj); this.ungrab(this.decorObj);
    if (this.s.recipe.decor.mode === 'sprinkle') this.goHome(this.decorObj);
    this.fx.emit(wp(this.bomb, V(0, 0.05, 0)), { color: '#fff3b0', count: 50, speed: 0.4, life: 1.0, kind: 'spark' });
    this.setHint('Bath bomb done!', 'Shall we go wrap the gift?');
    this.setMarkers([]);
    this.warmStage();                                    // anything new on the desk since the title screen: ready before the belt runs
    this.prepareLeaving([this.conv.t1, ...this.t1Objects(true)]);
    this.later(1.8, () => this.toWrap());
  }
  sprinkleOn(n) {
    const d = this.s.recipe.decor;
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 5, 4), mat(d.color, { emissive: new THREE.Color(d.color).multiplyScalar(0.2) }));
      const a = Math.random() * 6.28, r = Math.random() * 0.03;
      s.position.set(Math.cos(a) * r, 0.04 + Math.random() * 0.04, Math.sin(a) * r);
      this.bomb.add(s);
    }
  }

  // ================================================================ pre-warm: no freeze when the next table rides in
  // The first time WebGL draws a material with given settings it compiles a shader program, and the first time it draws a
  // geometry / texture it uploads it. On Quest that is tens to hundreds of ms inside one frame, which was the freeze each
  // time a table came in: tables 2 and 3 with the rolls and the basin, every object on the outgoing table (cut off at the
  // wall = a new program variant), then the wrapping paper, gift box, hand letter, foam, ...
  // So all of it is drawn once ahead of time, during the title screen (PC) and under the VR logo (headset): a stand-in
  // that shares each mesh's geometry and textures, with a copy of its material (as is and with the wall clipping), drawn
  // for one frame, tiny and under the floor. three.js keeps compiled programs and uploaded data, so later the real object
  // finds everything ready.
  warm(objs) {
    const kit = this.warmKit ||= Object.assign(new THREE.Group(), { name: 'WarmUp' });
    // v2 perf: a material is warmed again when it changed since (material.version: a new onBeforeCompile pass such as the
    // tables' dissolve, its own clipping planes, ...), so a patch applied after the title screen is compiled ahead too
    const done = this.warmDone ||= new WeakMap();
    const sig = m => m.version + '|' + (m.clippingPlanes?.length || 0);
    for (const r of objs) r?.traverse?.(o => {
      if (!(o.isMesh || o.isPoints || o.isLine) || !o.geometry) return;
      const src = [].concat(o.material);
      if (src.some(m => m?.isShaderMaterial)) {            // (cloning those would re-upload their textures)
        // GLSL materials (shaderfx.js, the bottles' glitter, the dissolve glitter, ...) are drawn once as they are, sharing the
        // material: one program, nothing to copy (v2 perf: all of them now, not only the ones marked warmShare)
        if (src.every(m => m) && src.some(m => done.get(m) !== sig(m))) {
          src.forEach(m => done.set(m, sig(m)));
          const p = new (o.isPoints ? THREE.Points : THREE.Mesh)(o.geometry, o.material); p.frustumCulled = false; kit.add(p);
        }
        return;
      }
      if (!src.some(m => m && done.get(m) !== sig(m))) return;
      src.forEach(m => m && done.set(m, sig(m)));
      const mats = src.map(m => { if (!m) return m; const n = m.clone(); n.onBeforeCompile = m.onBeforeCompile; n.customProgramCacheKey = m.customProgramCacheKey; n.clippingPlanes = m.clippingPlanes; return n; });
      const mm = Array.isArray(o.material) ? mats : mats[0];
      let p;
      if (o.isSkinnedMesh) { p = new THREE.SkinnedMesh(o.geometry, mm); p.bindMode = o.bindMode; p.bind(o.skeleton, o.bindMatrix); }
      else if (o.isInstancedMesh) { p = new THREE.InstancedMesh(o.geometry, mm, o.count); p.instanceMatrix = o.instanceMatrix; p.instanceColor = o.instanceColor; }
      else if (o.isPoints) p = new THREE.Points(o.geometry, mm);
      else if (o.isLine) p = new (o.isLineSegments ? THREE.LineSegments : o.isLineLoop ? THREE.LineLoop : THREE.Line)(o.geometry, mm);
      else p = new THREE.Mesh(o.geometry, mm);
      p.frustumCulled = false; p.castShadow = o.castShadow; p.receiveShadow = o.receiveShadow;
      p.userData.warmClone = true;
      kit.add(p);
    });
    this.warmPending ||= kit.children.length > 0;
  }
  // called from update(). v2 (no start-up hitch): the shaders are compiled in the background first (compileAsync uses the
  // browser's parallel shader compile, so frames keep coming), then the stand-ins are drawn a few at a time under the floor,
  // one small batch per frame, so the texture uploads are spread out instead of all landing in one long frame.
  warmTick() {
    this.linkTick();
    if (this.litUndo) { this.litUndo(); this.litUndo = null; }
    const kit = this.warmKit; if (!kit) return;
    if (this.warmShown) {
      // v2 perf: each batch is drawn a second frame with the basin's candle light on (at zero brightness: nothing changes on
      // screen), so the programs for when that light is on are compiled and linked now too (see setupBasin)
      if (!this.warmShownLit && this.basinLight && !this.basinLight.visible) { this.warmShownLit = true; this.litUndo = this.lightFrame(false); return; }
      for (const o of this.warmShown) o.removeFromParent(); this.warmShown = null;
    }
    if (this.warmPending && !this.warmCompiling) {
      this.warmPending = false;
      const list = [...kit.children]; kit.clear();
      const tmp = new THREE.Group(); tmp.add(...list);
      this.warmCompiling = true;
      const done = () => { tmp.clear(); (this.warmQ ||= []).push(...list); this.warmCompiling = false; };
      try { (this.renderer.compileAsync ? this.litCompile(tmp) : Promise.resolve()).then(done, done); } catch (e) { done(); }
    } else if (this.litWarmScene && !this.warmCompiling && this.basinLight) {
      // v2 perf: the whole room once more with the basin's light on, compiled in the background, then drawn once (one frame,
      // everything, light at zero) so it is linked too; again when the headset starts (its programs differ from the page's)
      this.litWarmScene = false; this.warmCompiling = true;
      const done = () => { this.warmCompiling = false; this.litSceneFrame = true; };
      try { this.litCompile(this.scene).then(done, done); } catch (e) { done(); }
    }
    if (this.warmQ?.length) {
      const g = this.warmHolder ||= Object.assign(new THREE.Group(), { name: 'WarmUp' });
      if (!g.parent) { g.position.set((LANE.x0 + LANE.x1) / 2, -3, LANE.stopZ); g.scale.setScalar(0.001); this.scene.add(g); }
      const batch = this.warmQ.splice(0, 6); g.add(...batch); this.warmShown = batch; this.warmShownLit = false;
    } else if (this.litSceneFrame && !this.warmCompiling && !this.warmShown) {
      this.litSceneFrame = false; this.litUndo = this.lightFrame(true);
    } else if (this.warmHolder?.parent && !this.warmShown) this.warmHolder.removeFromParent();
  }
  // the basin's light on at zero brightness for one frame (all: and nothing culled, so every material in the scene draws)
  lightFrame(all) {
    const bl = this.basinLight; if (!bl || bl.visible) return null;
    const i0 = bl.intensity, unculled = [];
    bl.intensity = 0; bl.visible = true;
    if (all) this.scene.traverseVisible(o => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.frustumCulled) { o.frustumCulled = false; unculled.push(o); } });
    return () => { bl.visible = !!this.table3?.visible; bl.intensity = i0; for (const o of unculled) o.frustumCulled = true; };
  }
  // compile objs for the scene's lights as they are now, and (v2 perf) also with the basin's candle light on: three.js picks
  // the matching program when that light turns on, instead of compiling every material again in that frame
  litCompile(objs) {
    const R = this.renderer, bl = this.basinLight, jobs = [], prev = R.getRenderTarget();
    // compile() builds each program for the render target set right now. On the page the room is drawn through the bloom
    // composer (into a render target: no tone mapping, linear colour); in the headset straight to its layer (like the canvas).
    // So on the page a small stand-in target is set for the compile, or the programs would not be the ones drawn later.
    R.setRenderTarget(R.xr.isPresenting ? null : (this.compileRT ||= new THREE.WebGLRenderTarget(1, 1)));
    try {
      jobs.push(R.compileAsync(objs, this.camera, this.scene));
      if (bl && !bl.visible) {
        bl.visible = true;                                 // (compile() reads the lights now; compileAsync only waits afterwards)
        try { jobs.push(R.compileAsync(objs, this.camera, this.scene)); } finally { bl.visible = false; }
      }
    } finally { R.setRenderTarget(prev); }
    return Promise.all(jobs);
  }
  // v2 perf: without KHR_parallel_shader_compile, compileAsync() cannot wait for the driver, and a compiled program is only
  // linked when it first draws (the stall the warm-up is meant to avoid, e.g. all the programs for the basin's light). So a
  // program made ahead is linked here, one per frame, while nothing depends on it yet. (With the extension: nothing to do.)
  linkTick() {
    const R = this.renderer;
    if (this.parallelCompile ??= R.extensions.has('KHR_parallel_shader_compile')) return;
    const gl = R.getContext(), seen = this.linked ||= new WeakSet();
    for (const p of R.info.programs) {
      if (seen.has(p)) continue;
      seen.add(p); gl.getProgramParameter(p.program, gl.LINK_STATUS);
      break;
    }
  }
  // the things that only appear later, built now (kept for when their step comes)
  warmExtras() {
    const g = new THREE.Group();
    for (const k of Object.keys(WRAPS)) {
      g.add(PH.wrapPaper(this.wrapTexFor(0.3, k)), PH.giftBox(this.wrapTexFor(0.11, k)), PH.giftBox(this.wrapTexFor(0.11, k), '#bfe6ff'));
      g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.03), new THREE.MeshStandardMaterial({ map: this.wrapTexFor(1, k), roughness: 0.8, side: THREE.DoubleSide })));   // torn paper
    }
    g.add(PH.envelope());
    for (const shape of new Set(Object.values(RECIPES).map(r => r.shape))) g.add(PH.bathbomb(shape, '#ffffff'));
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.03), mat('#bfe6ff', { metalness: 0.3, roughness: 0.4 })));
    g.add(tableVanishWarmPoints());                     // v2 perf: the tables' dissolve glitter
    return g;
  }
  // everything of the coming steps; once on the title screen, again (for the headset's settings) when VR starts / ends
  prewarm() {
    try {
      const hl = this.ensureHandLetter();
      this.warmX ||= this.warmExtras();
      // the tables' dissolve pass (table-vanish.js) goes in now, so its programs are compiled with the warm-up
      patchTableVanish([this.table2, this.table3, this.group, this.book, ...['Desk', 'Cube008', 'Cube010', 'Cube023', 'Cube009', 'Cube026', 'HerbTray002', 'MaterialDrawer'].map(n => this.root.getObjectByName(n))], this.scene);
      try { this.setupSanta(); } catch (e) { console.warn('santa', e); }      // v2 perf: the rigged Santa is built and warmed here, not when the door opens
      // v2 perf: the menu / first guide and Nicolas's two chalk boards are built here too (each board draws its rough chalk
      // frame on a canvas: ~0.3 s for the menu and tens of ms a board, which landed in the first frames of the game)
      // (each in a task of its own, so they do not add up into one long frame)
      setTimeout(() => { try { this.initMenu(); this.warm([this.menuMain?.mesh, this.menuIntro?.mesh, this.menuGear?.mesh]); } catch (e) { console.warn('menu', e); } }, 50);
      setTimeout(() => { if (!this.bubble) { const p = PH.talkPanel(); p.mesh.visible = false; this.scene.add(p.mesh); this.bubble = { panel: p }; this.warm([p.mesh]); } }, 150);
      setTimeout(() => { if (!this.talkPre && !this.talk) { this.talkPre = PH.talkPanel(); this.warm([this.talkPre.mesh]); } }, 250);
      this.warm([this.table2, this.table3, this.group, this.book, hl?.anchor, this.warmX, this.santa?.object,
        ...['Desk', 'Cube008', 'Cube010', 'Cube023', 'Cube009', 'Cube026', 'HerbTray002', 'MaterialDrawer'].map(n => this.root.getObjectByName(n)),
        ...(this.garden?.items || []).map(it => it.mesh || it.obj)]);
    } catch (e) { console.warn('prewarm', e); }
  }
  // just before a table moves: whatever was added since (the bath bomb, the gift, herbs left on the desk, models that
  // finished loading late, ...). Only materials not warmed yet are drawn, so this is cheap.
  warmStage() {
    try { this.warm([this.table2, this.table3, this.group, this.book, ...(this.garden?.items || []).map(it => it.mesh || it.obj)]); } catch (e) { console.warn('warm', e); }
  }
  // title screen: wait (up to 20 s) for the wrap patterns, the paper roll rack and the recipe book, then warm up
  prewarmWhenReady() {
    const t0 = performance.now();
    const go = () => {
      const ready = Object.keys(WRAPS).every(k => this.wrapBase[k]) && (this.rack || this.rackFailed) && (this.rb || this.rbFailed) && (this.vanity || this.vanityFailed);
      if (ready || performance.now() - t0 > 20000) this.prewarm(); else setTimeout(go, 300);
    };
    go();
  }

  // ================================================================ conveyor: one table out to the left, the next one in from the right
  // modules/conveyor.js. Table 1 is the room's desk: when the bath bomb is done, the desk and everything still standing on it ride out.
  t1Objects(peek = false) {
    const keep = new Set([this.bomb, this.hint?.mesh]);
    const onT1 = (o) => { const p = wp(o); return p.x > LANE.x0 - 0.12 && p.x < LANE.x1 + 0.06 && p.z > -0.95 && p.z < 0.9 && p.y > 0.6 && p.y < 1.6; };
    const flowObjs = this.group.children.filter(o => !keep.has(o) && o.visible !== false && onT1(o));
    // the herb tray and the mug stay on the side desk (beside the lane): not in this list
    const room = ['Desk', 'Cube008', 'Cube010', 'Cube023', 'Cube009', 'Cube026', 'HerbTray002', 'MaterialDrawer'].map(n => this.root.getObjectByName(n));
    const loose = (this.garden?.items || []).map(it => it.mesh || it.obj).filter(o => o && o.parent && onT1(o));   // picked herbs left lying on the desk
    if (!peek) this.unfollow(this.book);
    return [...room, this.book, ...flowObjs, ...loose];
  }
  // v2 perf: what will leave with the next table gets its dissolve pass now and is warmed up (compiled in the background),
  // a few seconds before the swap, instead of compiling in the frame the table starts to vanish
  prepareLeaving(objs) {
    try {
      objs = objs.filter(Boolean);
      patchTableVanish(objs, this.scene);
      this.warm(objs);
    } catch (e) { console.warn('prepareLeaving', e); }
  }
  table2Leaving(box = this.recvBox) {
    return this.group.children.filter(o => o !== box && o !== this.hint?.mesh && (() => { const p = wp(o); return p.x > LANE.x0 - 0.1 && p.x < LANE.x1 + 0.05 && p.y > 0.8 && p.y < 1.3 && Math.abs(p.z - LANE.stopZ) < 0.9; })());
  }
  beltSound(dur) {
    try {
      const ac = this.actx ||= new AudioContext(); if (ac.state === 'suspended') ac.resume();
      const bufs = this.beltBufs ||= {};                 // made once (filling 6.5 s of noise took a frame on Quest)
      let buf = bufs[dur];
      if (!buf) {
        const n = ac.sampleRate * dur, d = (buf = bufs[dur] = ac.createBuffer(1, n, ac.sampleRate)).getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin(i / ac.sampleRate * 40));
      }
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
      f.type = 'lowpass'; f.frequency.value = 220; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.8);
      g.gain.setValueAtTime(0.05, t + dur - 1); g.gain.linearRampToValueAtTime(0, t + dur);
      src.buffer = buf; src.connect(f).connect(g).connect(ac.destination); src.start(t);
    } catch (e) { /* no audio */ }
  }
  // v2: the tables no longer slide past the player (motion sickness). The swap is staged so the eye stays on it:
  // v2: the old table and everything on it melts away with the paper roll rack's effect (modules/table-vanish.js: it burns away
  // from the top down with a gold edge while golden glitter swirls up off it); then the new table builds up from the floor at the
  // same spot with the same effect played backwards (the glitter swirls down and settles onto it).
  runBelt(outgoing, incoming) {
    const DUR = 2.4, IN_AT = DUR - 0.3, PRE = 0.9;
    const play = (root, mode) => { const r = tableVanish(root, { renderer: this.renderer, scene: this.scene, mode, duration: DUR }); (this.tableFx ||= []).push(r); return r; };
    if (outgoing) { play(outgoing, 'out'); Foley.chime?.(V((LANE.x0 + LANE.x1) / 2, DESK_Y, LANE.stopZ)); }
    return this.conv.swap(outgoing, incoming, {
      hideAt: DUR + 0.05, showAt: IN_AT, end: IN_AT + PRE + DUR + 0.15,
      onShow: () => { if (!incoming) return; play(incoming, 'in'); this.later(PRE, () => Foley.chime?.(V((LANE.x0 + LANE.x1) / 2, DESK_Y, LANE.stopZ))); }
    });
  }

  // ================================================================ 08 wrapping (table 2)
  toWrap() {
    this.s.step = 'wrapPrep';
    this.setHint('08 Getting ready to wrap', 'The workbench slides away past the left wall and the wrapping table comes in from the right.');
    this.setMarkers([]); this.setGuide(null);
    for (const o of [...this.grabs]) { if (o === this.bomb) continue; this.forceRelease(o); this.ungrab(o); }
    // the bath bomb floats up in front of the player (above the passing tables) and waits there
    const bomb = this.bomb; this.forceRelease(bomb); this.ungrab(bomb); this.group.attach(bomb);
    this.tweenTo(bomb, L.hold.clone(), new THREE.Quaternion(), 0.9, () => this.float(bomb, L.hold));
    this.later(1.0, () => {
      this.conv.adopt(this.conv.t1, this.t1Objects());
      this.runBelt(this.conv.t1, this.table2).then(() => this.unrollWrap());
    });
  }
  // The wrapping table has come in with the paper roll rack on it and no paper on the table. Take a roll (pinch or fist, or
  // point at it and pinch) and pull it toward you: the paper comes off the roll as you pull. Past RACK.pull it tears off by
  // itself, right to left, flies onto the table and lies flat there at the wrapping size. Let go too early and it rolls back.
  // PC: press a roll and drag down. (No rack, e.g. its glb failed to load: the paper unrolls by itself as before.)
  unrollWrap() {
    if (!this.rack) return this.layWrap(true);
    this.s.step = 'wrapPull';
    const bomb = this.bomb; this.unfloat(bomb);                      // the bath bomb moves aside, clear of the rack
    this.tweenTo(bomb, L.holdWrap.clone(), new THREE.Quaternion(), 0.7, () => this.float(bomb, L.holdWrap));
    this.setHint('08 Pick a wrapping paper', 'Pinch a paper roll you like on the wooden rack and pull it toward you. Pull far enough and a sheet is cut to size and laid on the table. (PC: hold a roll and drag down)');
    this.setMarkers([this.rack.root]); this.stageSay('wrapPull');
  }
  // the roll (index) a hand at world point p is touching, or -1
  rollAt(p, reach = 0.06) {
    if (!p || !this.rack) return -1;
    let best = -1, bd = reach;
    this.rack.rolls.forEach((r, i) => { const d = this.rack.rollDistance(i, p) * RACK.scale; if (d < bd) { bd = d; best = i; } });
    return best;
  }
  rollOfMesh(o) {
    if (!this.rack) return -1;
    for (let i = 0; i < this.rack.rolls.length; i++) { const ms = this.rack.getRollMeshes(i); for (let q = o; q; q = q.parent) if (ms.includes(q)) return i; }
    return -1;
  }
  // start pulling roll i; getPoint() = where the hand / mouse is now (world), null once it lets go
  startPull(i, who, getPoint) {
    if (this.s.step !== 'wrapPull' || this.paperDrag || !this.rack) return false;
    const p0 = getPoint(); if (!p0) return false;
    const rack = this.rack, end0 = rack.sheetEnd(i, V());
    if (!this.pullProxy) { this.pullProxy = new THREE.Object3D(); this.pullProxy.name = 'PaperPullHand'; this.scene.add(this.pullProxy); }
    this.pullProxy.position.copy(end0); this.pullProxy.updateMatrixWorld();
    rack.grabSheet(i, this.pullProxy);
    this.paperDrag = { i, who, getPoint, p0: p0.clone(), end0, tick: rack.rolls[i].pull };
    Foley.rustle(end0);
    this.setMarkers([]);
    return true;
  }
  releasePull(who) {
    const d = this.paperDrag; if (!d || (who && d.who !== who)) return;
    this.rack.release(this.pullProxy); this.paperDrag = null;      // the paper rolls back up
    if (this.s.step === 'wrapPull') this.setMarkers([this.rack.root]);
  }
  updatePull() {
    const d = this.paperDrag, rack = this.rack, p = d.getPoint();
    if (!p) return this.releasePull();
    // the paper end follows the hand's movement (also when the roll was taken by pointing at it from afar)
    const w = d.end0.clone().add(p.sub(d.p0));
    this.clearPullPath(d.i, w);
    this.pullProxy.position.copy(w); this.pullProxy.updateMatrixWorld();
    const r = rack.rolls[d.i], got = r.pull - rack.restPull(d.i);
    if (r.pull - d.tick > 0.04) { d.tick = r.pull; Foley.rustle(w); }
    if (got >= RACK.pull) this.tearPaper(d.i);
  }
  // keeps the straight paper from the roll to the hand out of the rack's front edge and the table: the pulled length stays,
  // the direction is lifted toward the player (as the pack's wrap-flow.js does)
  clearPullPath(i, w) {
    const r = this.rack.rolls[i], lp = r.pivot.worldToLocal(w.clone());
    const D = Math.max(Math.hypot(lp.y, lp.z), r.Rs + 1e-3);
    let phi = Math.atan2(lp.z, -lp.y);
    phi = Math.max(phi, (r.tiltEdge ?? 0) + 0.03 + Math.asin(Math.min(1, r.Rs / D)));
    const tableY = r.pivot.worldToLocal(V(w.x, DESK_Y + 0.012, w.z)).y;
    if (D > -tableY) phi = Math.max(phi, Math.acos(THREE.MathUtils.clamp(-tableY / D, -1, 1)));
    phi = Math.min(phi, 2.3);
    lp.y = -D * Math.cos(phi); lp.z = D * Math.sin(phi);
    return w.copy(r.pivot.localToWorld(lp));
  }
  // pulled far enough: the paper tears off below the cutter, right to left as you see it
  tearPaper(i) {
    this.paperDrag = null; this.s.step = 'wrapTear';
    this.s.wrapKey = RACK.rolls[i][1];
    const pc = this.rack.tearOff(i); if (!pc) { this.s.step = 'wrapPull'; return; }
    const m = pc.mesh, W = pc.width, Lp = pc.length;
    m.geometry.dispose(); m.geometry = new THREE.PlaneGeometry(W, Lp, 16, 2);
    this.group.attach(m);
    m.updateMatrixWorld(true);
    const xr = V(1, 0, 0).transformDirection(m.matrixWorld), right = V(1, 0, 0).transformDirection(this.camera.matrixWorld);
    this.tearing = { m, pc, W, L: Lp, s: xr.dot(right) >= 0 ? 1 : -1, t: 0, base: m.geometry.attributes.position.array.slice() };
    Foley.tear(wp(m));
  }
  // the torn part hangs down around the tear front (frontX) and curls a little; k = how much
  deformTorn(frontX, k) {
    const T = this.tearing, P = T.m.geometry.attributes.position, A = P.array, B = T.base;
    const slope = 0.42 * k, curl = 0.5 * k, topY = T.L / 2;
    for (let j = 0; j < P.count; j++) {
      const x = B[j * 3], y = B[j * 3 + 1], u = (x - frontX) * T.s;
      if (u <= 0 || k <= 0) { A[j * 3] = x; A[j * 3 + 1] = y; A[j * 3 + 2] = 0; continue; }
      const a = -T.s * slope * Math.min(1, u / 0.04), dx = x - frontX, dy = y - topY;
      A[j * 3] = frontX + dx * Math.cos(a) - dy * Math.sin(a);
      A[j * 3 + 1] = topY + dx * Math.sin(a) + dy * Math.cos(a);
      A[j * 3 + 2] = u * u * curl * (0.4 + 0.6 * (topY - y) / T.L);
    }
    P.needsUpdate = true; T.m.geometry.computeVertexNormals();
  }
  updateTear(dt) {
    const T = this.tearing, m = T.m;
    if (!T.fly) {
      T.t = Math.min(1, T.t + dt / RACK.tear);
      const e = T.t * (0.85 + 0.15 * T.t);
      this.deformTorn(T.s * (T.W / 2 - T.W * e), 1);
      if (T.t < 1) return;
      // torn off: fly onto the table, pattern up, at the wrapping size (0.3 m square), turning the short way
      const gq = this.group.getWorldQuaternion(new THREE.Quaternion()), gs = this.group.getWorldScale(V()).x;
      const flat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)));
      let to = gq.clone().invert().multiply(flat);
      const alt = gq.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI).multiply(flat));
      if (m.quaternion.angleTo(alt) < m.quaternion.angleTo(to)) to = alt;
      T.fly = { t: 0, dur: 0.8, p0: m.position.clone(), q0: m.quaternion.clone(), s0: m.scale.clone(),
                p1: this.group.worldToLocal(L.wrap.clone().setY(DESK_Y + 0.003)), q1: to, s1: V(0.3 / (T.W * gs), 0.3 / (T.L * gs), 1) };
      this.s.step = 'wrapFly'; Foley.whoosh(wp(m));
      return;
    }
    const f = T.fly; f.t = Math.min(1, f.t + dt / f.dur);
    const t = f.t, e = ease.inOut(t), eh = ease.out(Math.min(1, t * 1.1));
    m.position.set(f.p0.x + (f.p1.x - f.p0.x) * eh, f.p0.y + (f.p1.y - f.p0.y) * e + Math.sin(Math.PI * t) * 0.1, f.p0.z + (f.p1.z - f.p0.z) * eh);
    m.quaternion.slerpQuaternions(f.q0, f.q1, ease.inOut(Math.min(1, t * 1.15)));
    m.scale.lerpVectors(f.s0, f.s1, ease.out(Math.min(1, t * 1.4)));
    this.deformTorn(-T.s * T.W / 2, Math.max(0, 1 - t / 0.45));       // the hanging part flattens out on the way
    if (t >= 1) {
      m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); this.tearing = null;
      Foley.rustle(L.wrap);
      this.layWrap(false);
    }
  }
  // the wrapping paper on the table (anim: it unrolls from the rack's spot, used only when there is no rack)
  layWrap(anim) {
    this.wrap = this.make('wrapPaper', () => PH.wrapPaper(this.wrapTexFor(0.3))); this.wrap.rotation.y = Math.PI / 2; this.group.add(this.wrap);
    this.wrap.position.copy(L.wrap);
    if (anim) {
      const from = L.rolls.clone().setY(DESK_Y), to = L.wrap.clone();
      this.wrap.position.copy(from); this.wrap.scale.set(1, 1, 0.05);
      this.sfx('wrap');
      this.tween(0.9, k => { const e = ease.out(k); this.wrap.position.lerpVectors(from, to, e); this.wrap.scale.set(1, 1, 0.05 + 0.95 * e); });
    }
    this.wrapHandle = this.wrap.userData.placeholder.userData.handle;
    this.wrapHandle.visible = false;
    this.zones.wrap = { obj: this.wrap, off: V(0, 0.01, 0), r: 0.14, hover: 0.1 };
    this.later(anim ? 1.0 : 0.3, () => {
      this.s.step = 'wrap';
      const bomb = this.bomb;
      this.grab(bomb, { modes: ['pinch', 'fist'], reach: 0.05 }); bomb.userData.home = { pos: (this.rack ? L.holdWrap : L.hold).clone(), quat: new THREE.Quaternion() };
      this.setHint('08 Wrapping', 'Grab the floating bath bomb and set it on the paper on the wrapping table.');
      this.setMarkers([bomb]); this.stageSay('wrap');
    });
  }
  wrapPlaced() {
    this.s.step = 'wrapFold';
    this.forceRelease(this.bomb); this.ungrab(this.bomb); this.unfloat(this.bomb);
    this.tweenTo(this.bomb, wp(this.wrap, V(0, 0.003, 0)), new THREE.Quaternion(), 0.3);
    // v2: the flat sheet becomes a foldable one (same paper): fold the four flaps up yourself, then tie the ribbon
    const fw = this.foldW = PH.foldWrap(this.wrapTexFor(0.11));
    fw.position.copy(this.wrap.position); fw.quaternion.copy(this.wrap.quaternion); this.group.add(fw); this.conv.clip?.(fw);
    const sheet = this.wrap.userData.placeholder; this.tween(0.35, k => sheet.scale.setScalar(Math.max(0.001, 1 - k)), () => { sheet.visible = false; });
    fw.scale.setScalar(0.001); this.tween(0.35, k => fw.scale.setScalar(Math.max(0.001, ease.out(k))));
    this.foldI = 0; this.later(0.4, () => this.nextFold());
  }
  nextFold() {
    const F = this.foldW.userData.flaps;
    if (this.foldI >= F.length) return this.toRibbon();
    const tab = this.foldTab = F[this.foldI].tab; tab.visible = true; F[this.foldI].u = 0;
    this.setHint('08 Wrapping · Fold', `Pinch the circled corner of the paper and lift it over the gift to fold it. (${this.foldI + 1} / 4) (PC: drag the paper corner)`);
    this.setMarkers([tab]); if (this.foldI === 0) this.stageSay('wrapCover');
  }
  // v2: folding is done by hand. Hold the yellow tab and carry it along the fold (up the side, then over the top): the flap
  // follows the hand. Let go before the end and it springs back open; reach the end and it creases into place.
  setFoldU(f, u) {
    f.u = u;
    f.piv.rotation.z = Math.PI / 2 * Math.min(1, u * 2);
    f.hinge.rotation.z = Math.PI / 2 * Math.max(0, u * 2 - 1);
  }
  foldPath(f) {                                                              // where the tab tip goes, u = 0..1 (41 samples)
    const u0 = f.u, pts = [];
    for (let i = 0; i <= 40; i++) { this.setFoldU(f, i / 40); this.foldW.updateMatrixWorld(true); pts.push(wp(f.tab)); }
    this.setFoldU(f, u0); this.foldW.updateMatrixWorld(true);
    return pts;
  }
  startFoldDrag(who, hitPoint) {
    if (this.s.step !== 'wrapFold' || this.folding || this.foldDrag) return;
    const f = this.foldW.userData.flaps[this.foldI]; this.stopTween(f.piv);
    const hand = who === 'mouse' ? null : who;
    this.foldDrag = { who, f, path: this.foldPath(f), h0: hand ? (hand.pinch ? hand.point : hand.palm || hand.point).clone() : null, t0: wp(f.tab) };
    this.setMarkers([]); Foley.rustle(wp(f.piv)); this.sfx('click');
  }
  updateFoldDrag() {
    const D = this.foldDrag; if (!D) return;
    const { f, path } = D; let target = null, ray = null;
    if (D.who === 'mouse') { ray = this.mouseRay(); if (!ray) return; }
    else {
      const s = D.who; if (!s.connected || !(s.pinch || s.fist)) return this.endFoldDrag();
      target = D.t0.clone().add((s.pinch ? s.point : s.palm || s.point).clone().sub(D.h0));
    }
    // the closest point of the fold path, searched near where the flap is now (so it cannot jump through the gift)
    const i0 = Math.round(f.u * 40); let best = i0, bd = Infinity;
    for (let i = Math.max(0, i0 - 8); i <= Math.min(40, i0 + 8); i++) {
      const d = ray ? ray.distanceSqToPoint(path[i]) : path[i].distanceToSquared(target);
      if (d < bd) { bd = d; best = i; }
    }
    const u = THREE.MathUtils.lerp(f.u, best / 40, 0.5);
    if (Math.floor(u * 8) !== Math.floor(f.u * 8)) Foley.rustle(wp(f.tab));
    this.setFoldU(f, u);
    if (u > 0.96) { this.foldDrag = null; this.foldDone(f); }
  }
  endFoldDrag() {
    const D = this.foldDrag; if (!D) return; this.foldDrag = null;
    const f = D.f, u0 = f.u;
    if (u0 > 0.9) return this.foldDone(f);
    this.tween(0.35, k => this.setFoldU(f, u0 * (1 - ease.out(k))), () => this.setMarkers([f.tab]), f.piv);   // springs back open
  }
  foldDone(f) {
    this.folding = true; f.tab.visible = false; const u0 = f.u;
    this.tween(0.12, k => this.setFoldU(f, u0 + (1 - u0) * k), () => {
      Foley.rustle(wp(f.hinge)); this.sfx('wrap'); this.fx.emit(wp(f.hinge, V(0.02, 0, 0)), { color: '#fff3c4', count: 10, speed: 0.15, life: 0.6, kind: 'spark', size: 0.8 });
      this.folding = false; this.foldI++; this.nextFold();
    });
  }
  // (kept for the Space key on PC: folds the current flap by itself)
  foldFlap() {
    if (this.s.step !== 'wrapFold' || this.folding || this.foldDrag) return;
    const f = this.foldW.userData.flaps[this.foldI]; this.folding = true; f.tab.visible = false; this.setMarkers([]);
    Foley.rustle(wp(f.piv)); this.sfx('wrap');
    this.tween(0.6, k => this.setFoldU(f, ease.inOut(k)), () => { this.folding = false; this.foldDone(f); });
  }
  toRibbon() {
    this.s.step = 'wrapRibbon';
    const sp = this.foldW.userData.spool; sp.visible = true; sp.scale.setScalar(0.01); this.tween(0.4, k => sp.scale.setScalar(Math.max(0.01, ease.back(k))));
    this.foldTab = sp;
    this.setHint('08 Wrapping · Ribbon', 'Touch the gold ribbon spool and the ribbon wraps around and ties a bow. (PC: click)');
    this.setMarkers([sp]);
  }
  tieRibbon() {
    if (this.s.step !== 'wrapRibbon') return;
    this.foldW.userData.spool.visible = false; this.setMarkers([]);
    this.coverWrap(true);
  }
  coverWrap(tied = false) {
    if (this.s.step !== 'wrapCover' && !(tied && this.s.step === 'wrapRibbon')) return;
    this.s.step = 'wrapped'; this.sfx('wrap');
    const c = wp(this.wrap);
    this.wrap.visible = false; this.bomb.visible = false; this.wrapHandle.visible = false;
    if (this.foldW) { const fw = this.foldW; this.later(0.05, () => { fw.visible = false; }); }
    this.gift = this.make('giftBox', () => PH.giftBox(this.wrapTexFor(0.11)));
    this.gift.position.copy(this.group.worldToLocal(c.clone())); this.group.add(this.gift);
    const ph = this.gift.userData.placeholder, rb = ph?.userData.ribbons || [], bow = ph?.userData.bow;
    if (tied && rb.length) {
      // the ribbon runs round the box (bands grow out from the top), then the bow pops up
      rb.forEach(r => r.scale.set(1, 0.01, 1)); if (bow) bow.scale.setScalar(0.01);
      this.tween(0.6, k => rb.forEach(r => r.scale.set(1, Math.max(0.01, ease.out(k)), 1)), () => {
        Foley.rustle(c); if (bow) this.tween(0.45, k => bow.scale.setScalar(Math.max(0.01, ease.back(k))));
        this.fx.emit(c.clone().add(V(0, 0.1, 0)), { color: '#ffd34d', count: 40, speed: 0.4, life: 0.9, kind: 'spark' });
      });
    } else {
      this.fx.emit(c.clone().add(V(0, 0.06, 0)), { color: '#ffd34d', count: 50, speed: 0.4, life: 0.9, kind: 'spark' });
      this.gift.scale.setScalar(0.01); this.tween(0.6, k => this.gift.scale.setScalar(Math.max(0.01, ease.back(k))));
    }
    this.setHint('All wrapped!', 'Ribbon tied and everything.');
    this.setMarkers([]);
    this.later(tied ? 2.0 : 1.6, () => this.toLetter());
  }

  // ================================================================ 09 hand letter (modules/hand-letter.js, used as it came)
  // A parchment picture letter ("Dear Stranger...") lies flat on the wrapping table in front of the player. Pick up the quill
  // (pinch or fist: it settles into a writing grip), dip it in one of the five paint pots on the left and draw. On the right:
  // the [각도] handle, [지우기] (1 s) and [보내기] (0.7 s, nearest to you). Sending folds the letter on the table, slips it
  // into an envelope, closes the flap and presses a wax seal; the sealed envelope stays on the table.
  // PC: hold the left button and drag on the paper.
  toLetter() {
    this.s.step = 'letter';
    this.later(1.5, () => this.preloadRecv());                               // v2 perf: the gift you will receive, ready ahead
    // v2: Nicolas comes over to the handing-over spot now, while the letter is written, and then stays put (no walking around
    // while you hold the gift and the letter, nor after he hands you the other Santa's gift)
    if (this.santa && !this.santaWalking) this.later(1.5, () => { if (!this.santaWalking) this.santaWalk(L.santaGive); });
    // the gift moves out of the way, to the table's left end (the letter takes the middle of the table)
    // v2: set it down ON the table top (it used to hang in the air past the table's end)
    { const g = this.gift; this.unfloat(g); this.group.attach(g); g.updateWorldMatrix(true, true);
      const px = g.userData.hitProxy; if (px) g.remove(px); const bb = new THREE.Box3().setFromObject(g); if (px) g.add(px);
      const up = wp(g).y - bb.min.y, yaw = new THREE.Euler().setFromQuaternion(g.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
      this.tweenTo(g, V(L.letterGift.x, DESK_Y + up + 0.001, L.letterGift.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), 0.8); }
    this.ensureHandLetter();
    this.letterImage = null;
    // the paper rolls are done: the rack dissolves from the top down into rising golden glitter, clearing the table for the letter
    if (this.rack?.root.visible) this.later(0.35, () => {
      if (this.rollVanish) { this.rollVanish.start({ duration: 2.4 }); Foley.chime?.(wp(this.rack.root)); }
      else this.rack.root.visible = false;
    });
    this.handLetter.show(); this.layLetter(true); this.stageSay('letter', 7);
    this.setHint('09 A handmade letter', 'Pick up the quill (pinch or grab it) and draw a letter to a Santa you’ve never met. Dip the tip in a paint pot on the left to change colour. When you’re done, hold [Send] at the bottom right for a moment. (PC: hold the left mouse button on the paper and drag to draw)');
    this.setMarkers([]);
  }
  // the hand letter is built during the title screen (prewarm), not when its step starts
  ensureHandLetter() {
    if (!this.handLetter) {
      const hl = this.handLetter = createHandLetter({
        renderer: this.renderer, scene: this.scene, camera: this.camera,
        parent: this.scene,                                // placed in world space (the player rig is turned to face the desk)
        lang: 'en', storageKey: 'santa-attic-hand-letter-v2',
        deskY: DESK_Y,                                     // lies flat on the wrapping table
        addLight: false,                                   // the attic has its own lights (a hemisphere light would light the whole room)
      });
      // the room renders with AgX tone mapping: keep the parchment, paint pots and buttons at the colours of the design
      hl.anchor.traverse((m) => { if (m.isMesh && m.material.isMeshBasicMaterial) m.material.toneMapped = false; });
      hl.onBeforeSend = (img) => {
        this.letterImage = img; this.setHint('09 A handmade letter', 'Folding the letter, tucking it into the envelope and sealing it.');
        // v2: the letter goes into its envelope in the middle of the table top, and the sealed envelope stays there
        const top = new THREE.Box3(); for (const d of this.table2?.userData.surfaces || []) top.union(new THREE.Box3().setFromObject(d));
        const mid = top.isEmpty() ? V(L.letter.x, DESK_Y, L.letter.z) : top.getCenter(V()).setY(DESK_Y);
        hl.letter.envWorldAt = mid;
      };
      hl.onSend = () => this.sfx('letter');
      hl.onDone = () => this.finishLetter();
      hl.onFold = () => Foley.rustle?.(wp(hl.letter.paper));        // paper folding / sliding into the envelope
      hl.onEnvelope = () => Foley.whoosh?.(wp(hl.letter.paper));
      hl.onSeal = () => Foley.press?.(wp(hl.letter.paper));         // the wax stamp pressed down
      hl.onColor = () => Foley.press?.(wp(hl.letter.paper));   // a soft tap when a paint pot is picked
      hl.hide();                                           // made early now: nothing of it shows until its step (stand / shadow too)
    }
    return this.handLetter;
  }
  // The letter lies flat and level on the wrapping table, the whole sheet with its paint pots (left) and buttons (right)
  // on the table top, its top edge away from the player. (The module would float it in front of the eyes, tilted, and on
  // PC pull it up toward the camera, which let it hang over the table edge with the buttons cut off.) Re-done after the
  // module's own placement when VR starts or ends. PC: the view turns down onto the letter.
  layLetter(aimView = false) {
    const hl = this.handLetter; if (!hl || this.s.step !== 'letter') return;
    const lt = hl.letter, an = hl.anchor;
    lt.setViewTilt(Math.PI / 2);                                             // flat (the module's own default pose)
    an.rotation.set(0, Math.PI / 2, 0); an.position.set(L.letter.x, DESK_Y, L.letter.z); an.updateMatrixWorld(true);
    lt.group.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(lt.group), c = bb.getCenter(V());
    an.position.x += L.letter.x - c.x; an.position.z += L.letter.z - c.z; an.position.y += DESK_Y + 0.003 - bb.min.y;
    an.updateMatrixWorld(true);
    lt.place(true);                                                          // the quill back beside the sheet
    if (aimView && !this.renderer.xr.isPresenting && this.view) {
      const e = wp(this.camera), d = V(L.letter.x, DESK_Y, L.letter.z).sub(e);
      this.tween(0.8, ((y0, p0, y1, p1) => k => { const a = ease.inOut(k); this.view.set(y0 + (y1 - y0) * a, p0 + (p1 - p0) * a); })(
        ...this.view.get(), Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))));
    }
  }
  finishLetter() {
    if (this.s.step !== 'letter') return;
    this.s.step = 'givePrep';
    this.toast('Letter done');
    // the sealed envelope the letter module left on the table stays right there (the placeholder only if there is none)
    const sealed = this.handLetter?.takeEnvelope();
    this.handLetter?.hide();
    if (sealed) {
      const at = wp(sealed);
      this.env = new THREE.Group(); this.env.name = 'Envelope';
      this.env.position.copy(this.group.worldToLocal(at)); this.group.add(this.env); this.env.updateMatrixWorld(true);
      this.env.attach(sealed);
    } else { this.env = this.make('envelope', PH.envelope); this.env.position.copy(this.group.worldToLocal(L.letter.clone().add(V(0, 0.01, 0)))); this.group.add(this.env); }
    this.later(0.7, () => this.toGive());
  }

  // ================================================================ 10 hand the gift and the letter to Nicolas
  // He comes round to the table, right across from the player (around the furniture, never through it), and holds out his hands. Each thing let go over his hands goes
  // into his hands, then into his back pocket.
  sayTime(text, secs = 4, key) {
    const dur = key && this.voice?.has(key) ? this.voice.length(key) : 0, pg = pageLines(text);
    return pg.reduce((a, t, i) => a + this.pageTime(pg, i, secs, dur), 0);
  }
  // how long page i of a line stays up: voiced, the pages turn with the recording (by their share of the letters) and the last
  // one stays a moment after he stops; unvoiced, each page long enough to read
  pageTime(pg, i, secs, dur) {
    const t = pg[i];
    if (!dur) return Math.max(secs / pg.length, t.length / 28 + 2.0);
    const total = pg.reduce((a, x) => a + x.length, 0) || 1;
    return i < pg.length - 1 ? dur * t.length / total : Math.max(dur * t.length / total + 1.3, t.length / 28 + 1.5);
  }
  // key: the line's clip in the recording (modules/santa-voice.js CUES); returns how long the bubble stays up
  santaSay(text, secs = 4, key) {
    const S = this.santa; if (!S) return 0;
    if (!this.bubble) { const p = PH.talkPanel(); this.scene.add(p.mesh); this.bubble = { panel: p }; }
    // v2: at most three lines a bubble: a longer line comes page by page, each long enough to read
    const B = this.bubble; B.panel.mesh.visible = true; B.pages = pageLines(text); B.pi = 0;
    const dur = key && this.voice?.has(key) ? this.voice.play(key, this.santaMouth()) : 0;
    if (!dur) this.voice?.stop();                                            // (a new unvoiced line cuts off the old voice)
    B.voiced = dur > 0;
    B.per = (i) => this.pageTime(B.pages, i, secs, dur);
    B.until = B.per(0); B.panel.board.say(B.pages[0]);
    S.talk(true, { voice: B.voiced }); S.setExpression('happy');
    return B.pages.reduce((a, t, i) => a + B.per(i), 0);
  }
  updateBubble(dt) {
    const B = this.bubble, S = this.santa; if (!B || !S || !B.panel.mesh.visible) return;
    B.panel.board.update(dt);
    if (B.voiced) S.talk(this.voice.playing, { voice: true });              // voiced: the mouth moves while the recording plays
    else if (B.panel.board.done) S.talk(false);
    B.until -= dt;
    if (B.until <= 0 && B.pages && B.pi < B.pages.length - 1) { B.pi++; B.until = B.per(B.pi); B.panel.board.say(B.pages[B.pi]); if (!B.voiced) S.talk(true); }
    if (B.until <= 0) { B.panel.mesh.visible = false; B.panel.place = null; S.talk(false); return; }
    this.placeBoard(B.panel, -1, dt);                                       // beside his face on the player's left first
  }

  // ---------------------------------------------------------------- Nicolas's chalk boards never overlap the room
  // Candidate spots around his face, in order: beside it on the preferred side, the other side, above his head, each also
  // pulled toward the player. A spot is free when no room mesh, table, prop or Nicolas himself cuts through the board,
  // nothing stands between the player's eyes and the board (the board draws on top of everything, so a board behind a
  // shelf would look stuck in it), and the board does not cover his face or his held-out hands. The first free spot wins;
  // the current one is kept while it stays free (checked a few times a second), so the board does not jump around.
  uiObstacles() {
    const dyn = [this.santaRayProxy(), this.table2, this.table3, this.rack?.root, this.group, this.basin].filter(Boolean);
    return [...(this.colliders || []), ...dyn];
  }
  // v2 perf: a ray against a skinned mesh poses every vertex of every triangle it tests, again for each ray. The board check
  // casts ~30 rays, so Nicolas's posed vertices are worked out once per frame into plain stand-in meshes (same triangles,
  // same material, never drawn) and the rays test those. A hit reports the real mesh, so everything else stays the same.
  santaRayProxy(pose = false) {
    const S = this.santa; if (!S?.object) return null;
    const frame = this.renderer.info.render.frame;
    let P = this.santaRay;
    if (!P) {
      P = this.santaRay = { group: new THREE.Group(), list: [], frame: -1 };
      S.object.traverse(o => {
        if (!o.isSkinnedMesh) return;
        const g = new THREE.BufferGeometry(); if (o.geometry.index) g.setIndex(o.geometry.index);
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3), 3));
        g.groups = o.geometry.groups;
        const m = new THREE.Mesh(g, o.material); m.matrixAutoUpdate = false; m.userData.real = o;
        P.list.push(m); P.group.add(m);
      });
    }
    if (pose && P.frame !== frame) {
      P.frame = frame;
      const v = V();
      for (const m of P.list) {
        const o = m.userData.real, pos = m.geometry.attributes.position, n = pos.count;
        m.visible = o.visible && (() => { for (let q = o.parent; q; q = q.parent) if (!q.visible) return false; return true; })();
        if (!m.visible) continue;
        o.updateWorldMatrix(true, false); m.matrixWorld.copy(o.matrixWorld);
        for (let i = 0; i < n; i++) { o.getVertexPosition(i, v); pos.setXYZ(i, v.x, v.y, v.z); }
        pos.needsUpdate = true; m.geometry.computeBoundingSphere(); m.geometry.boundingBox = null;
      }
    }
    return P.group;
  }
  uiRayHit(from, to, objs) {
    const r = this.uiRay ||= new THREE.Raycaster(), d = V().subVectors(to, from), len = d.length(); if (len < 1e-4) return null;
    r.set(from, d.divideScalar(len)); r.near = 0; r.far = len; r.firstHitOnly = true;
    if (this.santaRay && objs.includes(this.santaRay.group)) this.santaRayProxy(true);   // pose the stand-ins (once a frame)
    const isUI = (o) => { for (let q = o; q; q = q.parent) { if (!q.visible || q.userData?.panel || q === this.guide || q === this.hint?.mesh) return true; } return false; };
    for (const h of r.intersectObjects(objs, true)) {
      if (h.object.userData.real) h.object = h.object.userData.real;          // (Nicolas's ray stand-ins)
      const o = h.object; if (!o.isMesh) continue;
      if ([].concat(o.material).every(m => m && (m.depthTest === false || m.transparent && m.opacity < 0.2))) continue;
      if (this.markers.some(m => { for (let q = o; q; q = q.parent) if (q === m.obj) return true; return false; })) continue;
      if (isUI(o)) continue;
      return h;
    }
    return null;
  }
  boardSpots(panel, side) {
    const S = this.santa, head = this.headPos(), p = S.object.position, m = panel.mesh;
    const face = S.parts?.head ? wp(S.parts.head) : V(p.x, p.y + 1.6, p.z);
    const toHead = V(head.x - face.x, 0, head.z - face.z).normalize(), right = V(toHead.z, 0, -toHead.x);
    const w = panel.w * m.scale.x, h = panel.h * m.scale.y, out = [];
    for (const pull of [0.15, 0.35, 0.55]) {
      for (const s of [side, -side]) for (const up of [0.1, 0.3]) out.push(face.clone().addScaledVector(right, s * (0.3 + w / 2)).addScaledVector(toHead, pull).add(V(0, up, 0)));
      out.push(face.clone().addScaledVector(toHead, pull).add(V(0, 0.32 + h / 2, 0)));             // above his hat
    }
    return out;
  }
  boardFree(panel, c, objs) {
    const head = this.headPos(), m = panel.mesh, w = panel.w * m.scale.x, h = panel.h * m.scale.y;
    const fwd = V().subVectors(head, c).normalize(), r = V().crossVectors(V(0, 1, 0), fwd).normalize(), u = V().crossVectors(fwd, r);
    const P = (a, b) => c.clone().addScaledVector(r, a * w / 2).addScaledVector(u, b * h / 2);
    // 1 nothing cuts through the board: its outline, its middle lines and its diagonals (2 cm in front of / behind it too)
    const segs = [[P(-1, -1), P(1, -1)], [P(-1, 1), P(1, 1)], [P(-1, 0), P(1, 0)], [P(-1, -1), P(-1, 1)], [P(1, -1), P(1, 1)], [P(0, -1), P(0, 1)], [P(-1, -1), P(1, 1)], [P(-1, 1), P(1, -1)]];
    for (const off of [0, 0.02, -0.02]) for (const [a, b] of segs) if (this.uiRayHit(a.clone().addScaledVector(fwd, off), b.clone().addScaledVector(fwd, off), objs)) return false;
    // 2 nothing between the eyes and the board
    for (const [a, b] of [[0, 0], [-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) { const q = P(a, b); if (this.uiRayHit(head, q.addScaledVector(fwd, 0.03), objs)) return false; }
    // 3 his face and held-out hands stay in sight
    const S = this.santa, keep = [S.parts?.head && wp(S.parts.head), S.anchors && wp(S.anchors.hands)].filter(Boolean);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(fwd, c), hit = V();
    for (const k of keep) {
      if (!plane.intersectLine(new THREE.Line3(head, k), hit)) continue;
      const d = hit.sub(c); if (Math.abs(d.dot(r)) < w / 2 + 0.03 && Math.abs(d.dot(u)) < h / 2 + 0.03) return false;
    }
    return true;
  }
  placeBoard(panel, side, dt) {
    const m = panel.mesh, st = panel.place ||= { t: 0, i: -1, at: null, scan: -1 }, head = this.headPos();
    st.t -= dt;
    const spots = this.boardSpots(panel, side), objs = this.uiObstacles();
    const first = st.i < 0;                                                  // first showing: look through every spot at once
    if (st.scan < 0 && (first || st.t <= 0)) { st.t = 0.3; if (first || !this.boardFree(panel, spots[st.i], objs)) st.scan = 0; }
    // the current spot got blocked: try the others in order, a few per frame (keeps each frame cheap on Quest)
    for (let n = 0; st.scan >= 0 && (first || n < 3); n++) {
      const i = st.scan++;
      if (i !== st.i && this.boardFree(panel, spots[i], objs)) { st.i = i; st.scan = -1; }
      else if (st.scan >= spots.length) { if (st.i < 0) st.i = 0; st.scan = -1; }   // nowhere fully free (rare): stay put
    }
    const goal = spots[st.i];
    if (!st.at) st.at = goal.clone(); else st.at.lerp(goal, 1 - Math.exp(-dt * 8));
    m.position.copy(st.at); m.lookAt(head);
  }

  // ---------------------------------------------------------------- Nicolas walks around the furniture, never through it
  // A floor map of the room on his side of the conveyor (5 cm cells, made once): a cell is blocked when something stands
  // in it below his height (looking straight down from 1.5 m, the first thing hit is above the floor) or it is on the
  // conveyor lane; blocked cells grow by his body's radius. A route is the shortest path over the free cells (A*), pulled
  // straight wherever the way is clear, and he walks it as one smooth curve.
  // Where Nicolas can stand: a 5 cm grid over the room's floor (inside its walls, up to the conveyor lane). A cell is blocked
  // when anything is between ankle and hat height (0.1..1.66 m) there; then every cell closer than his body radius R to a
  // blocked cell or a wall is not free. R = the rigged Santa's own footprint (santa.js: belly + mittens), so his body never
  // goes into furniture, posts, the fireplace or the tables.
  navGrid() {
    if (this.nav) return this.nav;
    const R = this.santa?.radius || 0.5, C = 0.05;
    // the room's inside from its wall frame (the old fixed box no longer matched the room); the lane edge is a wall too
    const shell = this.root?.getObjectByName('WallFrame_merged') || this.root?.getObjectByName('RoomShell');
    const sb = shell ? new THREE.Box3().setFromObject(shell) : new THREE.Box3(V(-1.2, 0, -2.05), V(0, 0, 1.12));
    const x0 = sb.min.x, x1 = LANE.x0, z0 = sb.min.z, z1 = sb.max.z;
    const nx = Math.ceil((x1 - x0) / C), nz = Math.ceil((z1 - z0) / C), solid = new Uint8Array(nx * nz);
    const skip = /^(DecoVine_|Mistletoe_|GLBWIN_|XmasLights|Rug_|DoorLeaf|DoorPanel|DoorKnob|DoorThreshold|DoorSnowRamp|Rafter_|Roof)/;
    const bb = new THREE.Box3(), sz = V();
    const objs = [], tall = [];
    for (const o of (this.colliders || [])) {
      if (skip.test(o.name)) continue;
      bb.setFromObject(o); bb.getSize(sz);
      if (Math.max(sz.x, sz.z) > 3 || bb.max.y < 0.1 || bb.min.y > 1.66) continue;           // walls / floor / shell, or out of his height
      if (bb.max.y > 1.85 && Math.min(sz.x, sz.z) < 0.4) tall.push(bb.clone());                 // posts: a ray from inside them sees nothing
      else objs.push(o);
    }
    const ray = new THREE.Raycaster(); ray.far = 1.8;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const x = x0 + (i + 0.5) * C, z = z0 + (k + 0.5) * C;
      ray.set(V(x, 1.9, z), V(0, -1, 0));
      if (ray.intersectObjects(objs, false).some(h => h.point.y > 0.1 && h.point.y < 1.66)) solid[i * nz + k] = 1;
      else for (const b of tall) if (x > b.min.x - C / 2 && x < b.max.x + C / 2 && z > b.min.z - C / 2 && z < b.max.z + C / 2) { solid[i * nz + k] = 1; break; }
    }
    const n = Math.ceil(R / C), free = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      let ok = i >= n && i < nx - n && k >= n && k < nz - n;                  // the walls and the lane edge
      for (let a = -n; ok && a <= n; a++) for (let b = -n; ok && b <= n; b++) {
        if (a * a + b * b > n * n) continue;
        if (solid[(i + a) * nz + k + b]) ok = false;
      }
      free[i * nz + k] = ok ? 1 : 0;
    }
    return (this.nav = { C, x0, z0, nx, nz, free, solid, R });
  }
  santaRoute(from, to) {
    const N = this.navGrid(), { C, x0, z0, nx, nz, free } = N;
    const cell = (p) => [Math.floor((p.x - x0) / C), Math.floor((p.z - z0) / C)];
    const ok = (i, k) => i >= 0 && k >= 0 && i < nx && k < nz && free[i * nz + k];
    const nearest = ([i, k]) => {                                         // the closest free cell (he may stand closer, e.g. at the table)
      if (ok(i, k)) return [i, k];
      for (let r = 1; r < 30; r++) { let best = null, bd = 1e9;
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.max(Math.abs(a), Math.abs(b)) === r && ok(i + a, k + b) && a * a + b * b < bd) { bd = a * a + b * b; best = [i + a, k + b]; }
        if (best) return best; }
      return null;
    };
    const s = nearest(cell(from)), g = nearest(cell(to));
    if (!s || !g) return [from.clone(), to.clone()];
    const id = (i, k) => i * nz + k, G = new Float32Array(nx * nz).fill(Infinity), prev = new Int32Array(nx * nz).fill(-1), done = new Uint8Array(nx * nz);
    const hf = (i, k) => { const dx = Math.abs(i - g[0]), dz = Math.abs(k - g[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const open = [[hf(...s), id(...s)]]; G[id(...s)] = 0;
    while (open.length) {
      let bi = 0; for (let q = 1; q < open.length; q++) if (open[q][0] < open[bi][0]) bi = q;
      const [, c] = open.splice(bi, 1)[0]; if (done[c]) continue; done[c] = 1;
      const ci = Math.floor(c / nz), ck = c % nz; if (ci === g[0] && ck === g[1]) break;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        if (!a && !b) continue; const i = ci + a, k = ck + b; if (!ok(i, k) || (a && b && (!ok(ci + a, ck) || !ok(ci, ck + b)))) continue;
        const ng = G[c] + (a && b ? 1.414 : 1), j = id(i, k);
        if (ng < G[j]) { G[j] = ng; prev[j] = c; open.push([ng + hf(i, k), j]); }
      }
    }
    if (!done[id(...g)]) return [from.clone(), to.clone()];
    const cells = []; for (let c = id(...g); c >= 0; c = prev[c]) cells.unshift(c);
    const pt = (c) => V(x0 + (Math.floor(c / nz) + 0.5) * C, to.y, z0 + (c % nz + 0.5) * C);
    const clear = (a, b) => { const d = a.distanceTo(b), n = Math.ceil(d / (C / 2)); for (let q = 0; q <= n; q++) { const p = a.clone().lerp(b, q / n), [i, k] = cell(p); if (!ok(i, k)) return false; } return true; };
    const raw = cells.map(pt), out = [from.clone().setY(to.y)];
    let a = raw[0]; out.push(a);
    for (let q = 1; q < raw.length; ) {                                    // pull the route straight where the way is clear
      let far = q; while (far + 1 < raw.length && clear(a, raw[far + 1])) far++;
      a = raw[far]; out.push(a); q = far + 1;
    }
    if (out.length > 1 && out[out.length - 1].distanceTo(to) < 0.06) out.pop();   // ends exactly on the spot asked for
    out.push(to.clone());
    return out.filter((p, q) => q === 0 || p.distanceTo(out[q - 1]) > 0.04);
  }
  santaGo(to, speed = 0.6, exact = false) {
    const S = this.santa; this.santaWalking = true;
    if (!exact) to = this.freeSpot(to);                                      // never ends with part of him inside something
    let pts; try { pts = this.santaRoute(S.object.position, to); } catch (e) { console.warn('santaRoute', e); pts = [S.object.position.clone(), to.clone()]; }
    return (S.walkPath ? S.walkPath(pts, { speed }) : S.walkTo(to, { speed }));
  }
  stageSay(key, secs = 6) { const t = STAGE_LINES[key]; return t ? this.santaSay(t, secs, key) : 0; }
  waitSanta() { return new Promise(res => { const tick = () => this.santaWalking ? this.later(0.1, tick) : res(); tick(); }); }
  santaWalk(to, opts = {}) {
    return this.santaGo(to, opts.speed || 0.6).then(() => { this.santaWalking = false; return this.santa.turnTo(this.headPos(), 0.6); });
  }
  toGive() {
    this.s.step = 'give'; this.given = 0;
    const a = wp(this.gift), b = wp(this.env);                 // the sealed envelope stays where it was sealed, on the table
    for (const o of [this.gift, this.env]) this.grab(o, { modes: ['pinch', 'fist'], reach: 0.06 });
    this.gift.userData.home = { pos: a, quat: new THREE.Quaternion() }; this.env.userData.home = { pos: b, quat: new THREE.Quaternion() };
    this.zones.santa = { obj: this.santa ? this.santa.anchors.hands : this.gift, off: V(0, 0, 0), r: 0.3, hover: 0.04 };
    this.setHint('10 Give it to Nicolas', 'Nicolas is on his way.');
    const ready = () => {
      this.santa?.pose('offer');
      this.santaSay(SAY.give, 5, 'give');
      this.setHint('10 Give it to Nicolas', 'Grab the gift and the letter one at a time and let go over Nicolas’s outstretched hand. (PC: drag onto his hand and let go)');
      this.setMarkers([this.gift, this.env, { obj: this.santa.anchors.hands, off: V(0, 0, 0) }]);
    };
    const near = this.santa && Math.hypot(this.santa.object.position.x - L.santaGive.x, this.santa.object.position.z - L.santaGive.z) < 0.15;
    if (this.santa && !near) (this.santaWalking ? this.waitSanta() : Promise.resolve()).then(() => Math.hypot(this.santa.object.position.x - L.santaGive.x, this.santa.object.position.z - L.santaGive.z) < 0.15 ? this.santa.turnTo(this.headPos(), 0.4) : this.santaWalk(L.santaGive)).then(ready);
    else if (this.santa) this.santa.turnTo(this.headPos(), 0.4).then(ready);
    else ready();
  }
  giveToSanta(o) {
    this.forceRelease(o); this.ungrab(o); this.unfloat(o); this.sfx('click');
    const S = this.santa, hands = wp(S.anchors.hands);
    S.pose('take'); S.nod?.();                                               // he catches it and pulls it to his chest ...
    this.tweenTo(o, hands, null, 0.35, () => this.tween(0.4, () => o.position.copy(this.group.worldToLocal(wp(S.anchors.hands))), () => {
      // ... then into the back pocket
      S.pose('pocket');
      this.later(0.45, () => {
        const s0 = o.scale.clone(), p0 = wp(o);
        this.tween(0.6, k => { o.position.copy(this.group.worldToLocal(p0.clone().lerp(wp(S.anchors.pocket), ease.inOut(k)))); o.scale.copy(s0).multiplyScalar(1 - 0.85 * k); },
          () => { o.visible = false; if (this.given < 2 || this.s.step === 'give') S.pose('offer'); });
      });
    }));
    this.given++;
    if (this.given === 1) this.toast('One more! Hand Nicolas the other one too.');
    if (this.given >= 2) { this.s.step = 'given'; this.setMarkers([]); this.later(1.1, () => this.receive()); }
  }

  // ================================================================ 11 Nicolas takes another Santa's gift out of his back pocket
  receive() {
    this.s.step = 'receivePrep';
    const S = this.santa;
    this.preloadRecv();                                                      // (normally already picked and loaded when the bath bomb was done)
    this.santaSay(SAY.thanks, 5.5, 'thanks');
    this.setHint('A gift from another Santa', 'Nicolas pulls something out of his back pocket.');
    S.pose('pocket');
    this.later(0.9, () => {
      this.recvBox = this.make('giftBox', () => PH.giftBox(this.wrapTexFor(0.11, this.otherWrapKey()), '#bfe6ff'));
      this.recvBox.position.copy(this.group.worldToLocal(wp(S.anchors.pocket))); this.recvBox.scale.setScalar(0.3); this.group.add(this.recvBox);
      S.pose('give');                                                        // leans in and holds it out to you
      const p0 = wp(this.recvBox);
      this.tween(0.9, k => { const e = ease.inOut(k); this.recvBox.position.copy(this.group.worldToLocal(p0.clone().lerp(wp(S.anchors.hands, V(0, -0.03, 0)), e))); this.recvBox.scale.setScalar(0.3 + 0.7 * e); },
        () => {
          this.s.step = 'receive'; this.sfx('arrive'); this.warmStage(); this.prepareLeaving([this.table2, ...this.table2Leaving()]);
          this.setHint('A gift from another Santa has arrived!', 'Touch or grab the gift box Nicolas is holding out to take it. (PC: click)');
          this.setMarkers([this.recvBox]);
        });
    });
  }
  // the box comes over and floats in front of the player; Nicolas steps back; the wrapping table leaves and the basin table comes in
  takeGift() {
    if (this.s.step !== 'receive' || !this.recvBox) return;
    this.s.step = 'toBasin';
    const box = this.recvBox; this.stopTween(box);
    this.setMarkers([]);
    this.tweenTo(box, L.hold.clone(), new THREE.Quaternion(), 0.8, () => this.float(box, L.hold));
    this.santa?.pose(null); this.santa?.nod?.();
    // v2: Nicolas stays where he handed it over (he used to walk back across the desk here)
    this.setHint('The basin table', 'The wrapping table slides away and the table with the basin comes in.');
    const rest = this.table2Leaving(box);
    this.later(1.2, () => {
      this.conv.adopt(this.table2, rest);
      this.runBelt(this.table2, this.table3).then(() => {
        this.s.step = 'basin'; this.basinLive = true; this.basinAudio?.unlock();
        // v2: the box stays floating in front of you; take the ribbon with both hands and pull it apart to open it
        this.untie = { box, armed: null };
        this.setHint('12 Open the gift', 'Grab the ribbon of the floating gift box with both hands and pull it apart. (PC: click the ribbon)');
        this.setMarkers([{ obj: box, off: V(0, 0.12, 0) }]); this.stageSay('basin');
      });
    });
  }

  // ================================================================ 12 the gift on the basin: the paper tears open, the bath bomb fizzes and melts away
  // v2: both hands near the bow, then pulled apart (6 cm more than where they took hold) = the ribbon comes undone
  untieTick() {
    const U = this.untie; if (!U || this.s.step !== 'basin' || !this.renderer.xr.isPresenting) return;
    const bow = wp(U.box.userData.placeholder?.userData.bow || U.box, V(0, 0, 0)), pts = [];
    for (const s of this.garden?.hands || []) {
      if (!s.connected) continue;
      const tip = s.isHand && s.hand?.joints?.['index-finger-tip'];
      pts.push(tip ? wp(tip) : (s.point || wp(s.grip)).clone());
    }
    if (pts.length < 2) { U.armed = null; return; }
    const [a, b] = pts, near = (p) => p.distanceTo(bow) < 0.11, far = (p) => p.distanceTo(bow) > 0.3, d = a.distanceTo(b);
    if (!U.armed) { if (near(a) && near(b)) U.armed = { d0: d }; return; }
    if (far(a) || far(b)) { U.armed = null; return; }
    if (d > U.armed.d0 + 0.06) this.untieRibbon();
  }
  untieRibbon() {
    const U = this.untie; if (!U || this.s.step !== 'basin') return;
    this.untie = null; this.s.step = 'opening'; this.setMarkers([]);
    const box = U.box; this.unfloat(box); this.stopTween(box);
    const ph = box.userData.placeholder, bow = ph?.userData.bow, ribbons = ph?.userData.ribbons || [];
    this.basinHaptic(null, 0.5, 60); Foley.rustle?.(wp(box)); this.later(0.25, () => Foley.rustle?.(wp(box)));
    this.setHint('Unwrapping…', '');
    // the ribbon slips off with a swish: the bow loops spin loose and fall away, the bands slide down and fade
    const parts = [...(bow ? [bow] : []), ...ribbons];
    for (const m of parts) m.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; } });
    const b0 = bow?.position.clone(), r0 = ribbons.map(r => r.scale.clone());
    this.tween(0.9, k => {
      const e = ease.inOut(k);
      if (bow) { bow.position.set(b0.x + 0.03 * e, b0.y + 0.04 * Math.sin(Math.PI * k) - 0.06 * e * e, b0.z); bow.rotation.set(0.8 * e, 3 * e, 0.6 * e); bow.scale.setScalar(1 - 0.5 * e); }
      ribbons.forEach((r, i) => { r.scale.set(r0[i].x * (1 + 0.15 * e), r0[i].y * (1 - 0.85 * e), r0[i].z * (1 + 0.15 * e)); r.position.y = 0.045 * (1 - 0.85 * e); });
      for (const m of parts) m.traverse(o => { if (o.material) o.material.opacity = 1 - e; });
    }, () => { for (const m of parts) m.visible = false; this.openBoxPetals(box); });
  }
  // the box itself opens to all four sides like a flower; the bath bomb sits inside
  openBoxPetals(box) {
    const ph = box.userData.placeholder, B = 0.11, H = 0.09;
    const solid = ph?.children[0];                                             // the rounded box (PH.giftBox adds it first)
    const tex = solid?.material?.map || null; if (solid) solid.visible = false;
    const pm = new THREE.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0xc8333a, roughness: 0.62, side: THREE.DoubleSide });
    const open = new THREE.Group(); open.name = 'OpenedBox'; ph.add(open);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(B, B).rotateX(-Math.PI / 2), pm); base.position.y = 0.001; open.add(base);
    const petals = [];
    for (let i = 0; i < 4; i++) {
      const hinge = new THREE.Group(); hinge.rotation.y = i * Math.PI / 2; open.add(hinge);
      const piv = new THREE.Group(); piv.position.set(0, 0, B / 2); hinge.add(piv);          // hinge along the bottom edge
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(B, H).translate(0, H / 2, 0), pm); piv.add(wall);
      const topPiv = new THREE.Group(); topPiv.position.y = H; piv.add(topPiv);              // a quarter of the lid on top of each wall
      const tri = new THREE.Shape([new THREE.Vector2(-B / 2, 0), new THREE.Vector2(B / 2, 0), new THREE.Vector2(0, B / 2)]);
      const lid = new THREE.Mesh(new THREE.ShapeGeometry(tri).rotateX(Math.PI / 2), pm); topPiv.add(lid);
      lid.rotation.x = Math.PI;                                                              // pointing in, over the box
      petals.push({ piv, topPiv, delay: i * 0.06 });
    }
    this.spawnRecvBomb(box);
    this.sfx('wrap');
    this.tween(1.1, k => {
      for (const P of petals) {
        const t = THREE.MathUtils.clamp((k * 1.1 - P.delay) / 0.9, 0, 1), e = 1 - Math.pow(1 - t, 3), over = Math.sin(Math.PI * t) * 0.12;
        P.piv.rotation.x = (Math.PI / 2 + 0.25) * e + over;                                // the wall falls outward (a little past flat, like paper)
        P.topPiv.rotation.x = -Math.PI * 0.5 * e;                                          // its lid quarter folds open with it
      }
    }, () => {
      this.s.step = 'observe';
      const bomb = this.recvBomb, r = RECIPES[this.recvId];
      this.grab(bomb, { modes: ['pinch', 'fist'], reach: 0.06 });
      this.setHint(`${r.name}`, 'Grab the bath bomb, drop it in the water and give it a stir.');
      this.setMarkers([bomb]);
      this.recvOpen = box;
    });
  }
  // the bath bomb in the opened box (the LUSH model of the recipe replaces the placeholder when it has loaded)
  spawnRecvBomb(box) {
    const r = RECIPES[this.recvId];
    const bomb = this.recvBomb = this.make('bathbomb_' + r.shape, () => PH.bathbomb(r.shape, r.powder));
    bomb.position.copy(this.group.worldToLocal(wp(box, V(0, 0.04, 0)))); bomb.scale.setScalar(1.3); this.group.add(bomb);
    (this.recvModel ||= bathBomb(r.shape)).then(m => {
      if (!m) return; const ph = bomb.userData.placeholder; if (ph) ph.removeFromParent();
      m.rotation.y = Math.PI / 2; m.scale.setScalar(1 / 1.3); bomb.add(m); bomb.userData.swapped = true; bomb.userData.melt = m.userData.melt; bomb.userData.meltRoot = m;
    });
    bomb.userData.home = { pos: this.group.worldToLocal(wp(bomb)), quat: new THREE.Quaternion() };
    this.adoptBasinBomb(bomb);
  }
  // the opened box shrinks away once the bath bomb has been taken out of it
  dropOpenBox() {
    const box = this.recvOpen; if (!box) return; this.recvOpen = null; this.unfloat(box);
    const s0 = box.scale.x; this.tween(0.6, k => box.scale.setScalar(s0 * (1 - ease.inOut(k)) + 1e-3), () => { box.visible = false; });
  }
  // 12b the bath bomb joins the demo's basin (modules/basin/bath-bomb.js). Held in the water and stirred, it gives off its colour
  // and melts as fast as it is stirred; let go over the water, it splashes in, floats and melts on (faster when the water around
  // it is stirred). When it has melted away, Nicolas says goodbye.
  adoptBasinBomb(bomb) {
    if (!this.basinBombs) return;
    const r = RECIPES[this.recvId], preset = BOMB_PRESETS.find(p => p.id === BASIN_PRESET[r.shape]) || BOMB_PRESETS[0];
    bomb.updateMatrixWorld(true);
    const sz = new THREE.Box3().setFromObject(bomb).getSize(V()), radius = THREE.MathUtils.clamp(Math.max(sz.x, sz.z) / 2, 0.025, 0.06);
    this.basinBomb = this.basinBombs.adopt(bomb, preset, {
      radius, duration: 30,
      local: (out) => this.basinLocal(wp(bomb), out),
      melt: (k) => {
        const M = bomb.userData.melt; if (!M) return;
        M.uMelt.value = Math.min(1, 0.08 + k * 1.02) * Math.min(1, k * 12);
        M.uMeltInv.value.copy(bomb.userData.meltRoot.matrixWorld).invert();
      },
      onDone: () => this.basinBombDone(bomb),
      onMiss: () => {                                                      // it fell outside the water: back in front of you
        this.group.attach(bomb); bomb.visible = true; this.s.step = 'observe';
        this.tweenTo(bomb, L.hold.clone(), new THREE.Quaternion(), 0.6, () => { this.float(bomb, L.hold); this.grab(bomb, { modes: ['pinch', 'fist'], reach: 0.06 }); this.adoptBasinBomb(bomb); });
      },
    });
  }
  // let go: in (or above) the water it goes into the basin, elsewhere it floats back in front of you
  releaseBasinBomb(bomb) {
    const b = this.basinBomb, P = this.basinPool;
    if (!b || !P) return false;
    const l = this.basinLocal(wp(bomb));
    if (!(b.wet || (P.sim.isInside(l.x, l.z, -0.02) && l.y < P.fx.surfaceY + 0.45))) return false;
    this.s.step = 'melting';
    this.forceRelease(bomb); this.ungrab(bomb); this.unfloat(bomb); this.setMarkers([]);
    this.vanity.attach(bomb);
    this.basinBombs.release(b);
    return true;
  }
  basinBombDone(bomb) {
    if (this.s.step === 'end' || this.s.step === 'farewell') return;
    if (bomb.userData.holder) { this.forceRelease(bomb); }
    this.ungrab(bomb); this.unfloat(bomb); bomb.visible = false; this.setMarkers([]);
    this.s.step = 'end'; this.later(END_WAIT, () => this.farewell());
  }
  // the received bath bomb's materials get the melting shader (shaderfx.js dissolveMaterial; untouched while uMelt = 0) and are
  // warmed up right away, so the first frame of melting doesn't stall
  // v2 perf: the other Santa's gift (a different recipe) is picked while you write the letter, and its LUSH model is
  // downloaded, prepared for melting and warmed up then, not when Nicolas hands it over
  preloadRecv() {
    if (this.recvId) return;
    const others = Object.keys(RECIPES).filter(k => k !== this.s.recipeId);
    this.recvId = others[Math.floor(Math.random() * others.length)];
    const rc = RECIPES[this.recvId];
    this.recvModel = bathBomb(rc.shape).then(m => m && this.prepMelt(m, rc.powder));
  }
  prepMelt(m, color) {
    const uni = dissolveUniforms(color);
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m), h = Math.max(1e-3, box.max.y - box.min.y);
    uni.uMeltY.value.set(box.min.y, box.max.y); uni.uMeltScale.value = 5 / h;
    m.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(x => dissolveMaterial(x, uni)) : dissolveMaterial(o.material, uni); });
    m.userData.melt = uni;
    this.warm([m]);
    return m;
  }

  // ================================================================ ending: Nicolas says goodbye and leaves through the door, fade out,
  // then back to the title screen (logo + START). showRestart() below is the old 'Play Again' button, no longer used.
  farewell() {
    if (this.s.step !== 'end') return;
    this.s.step = 'farewell';
    const S = this.santa;
    if (!S) return this.fadeOut();
    S.turnTo(this.headPos(), 0.5);
    S.wave(true);
    const byeT = this.santaSay(SAY.bye, 5.5, 'bye');
    const P = this.santaPath;
    // v2: on the way out he stops at the fireplace and wonders about the chimney (the Santa way out) ... then thinks better
    // of it and takes the door after all
    const fire = L.chimney.clone(), spot = this.freeSpot(V(fire.x + 0.55, 0, fire.z), 0.35);   // a good step back from the fireplace
    const pause = (s) => new Promise(res => this.later(s, res));
    this.later(Math.max(4.2, byeT - 1.2), () => {
      S.wave(false);
      this.santaWalking = true;
      this.santaGo(spot, 0.55, true)
        .then(() => { this.santaWalking = false; this.santaLook = fire.clone().add(V(0, 0.6, 0)); return S.turnTo(fire, 0.6); })
        .then(() => { S.pose('ponder'); S.lookUp?.(0.35); S.setExpression?.('neutral'); return pause(Math.max(3.8, this.santaSay(SAY.chimney, 3.6, 'chimney') + 0.2)); })
        .then(() => { S.lookUp?.(0.5); this.fx.emit(fire.clone().add(V(0, 0.25, 0)), { color: '#bfb7ad', count: 14, speed: 0.12, gravity: -0.25, life: 1.4, kind: 'dust', size: 1.6 }); return pause(1.4); })
        .then(() => { S.pose(null); S.lookUp?.(0); this.santaLook = null; S.setExpression?.('happy'); return S.turnTo(this.headPos(), 0.5); })
        .then(() => { return pause(Math.max(3.8, this.santaSay(SAY.door, 3.6, 'door') + 0.2)); })
        .then(() => { this.santaWalking = true; return this.santaGo(P.via[1], 0.6, true); })   // (just inside the doorway)
        .then(() => {
        this.creak();
        const d = this.door;
        if (d) { const q0 = this.doorQ0, q1 = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -this.doorOpen));   // out: the door swings outward, away from him
          this.tween(1.1, k => d.quaternion.slerpQuaternions(q0, q1, ease.inOut(k))); }
        return new Promise(res => this.later(0.9, res));
      }).then(() => S.walkTo(P.start, { via: P.via[0], speed: 0.6 }))
        .then(() => {
          S.object.visible = false; this.santaWalking = false; this.closeDoor();
          // v2: once he is out, his sleigh takes off behind the house and flies past the moon (seen through the window);
          // the room stays until it has gone
          const v = window.__village; let wait = 7;
          if (v?.sleigh) { this.later(1.6, () => v.sleigh()); wait = 1.6 + (v.sleighDuration || 13) + 0.5; }
          // his last 'Ho ho ho ho ho!' (the recording's last clip) rings out from the sleigh as it passes the moon, and follows it
          if (v?.sleighAt) this.later(1.6 + 0.38 * (v.sleighDuration || 13), () => {
            if (!this.voice?.play('laugh', v.sleighAt(), 5)) return;
            this.tween(2.6, () => { const q = v.sleighAt(); if (q) this.voice.at(q); });
          });
          this.later(wait, () => this.fadeOut());
        });
    });
  }
  // fade to black (PC: a full-screen layer; VR: a black shell around the head), then back to the title screen
  fadeOut(dur = 3) {
    this.s.step = 'fin';
    this.setHint('', ''); this.setMarkers([]);
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:9998;transition:opacity ' + dur + 's ease';
    document.body.appendChild(el); requestAnimationFrame(() => requestAnimationFrame(() => el.style.opacity = '1'));
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
    shell.renderOrder = 9999; this.camera.add(shell);
    this.tween(dur, k => shell.material.opacity = k);
    this.later(dur, () => { if (this.bgm) this.tween(1.5, k => this.bgm.volume = 0.5 * (1 - k)); try { window.jukebox?.stop?.(); } catch (e) {} });
    this.later(dur + 1.2, () => this.backToTitle());
  }
  // after the fade: leave VR (if in it) and reload, which lands on the very first screen
  // (Dear Stranger logo on black while the room loads, then the START button)
  backToTitle() {
    const go = () => location.reload();
    const sess = this.renderer.xr?.getSession?.();
    if (sess) { let done = false; const once = () => { if (!done) { done = true; go(); } };
      sess.addEventListener('end', once); sess.end().catch(once); setTimeout(once, 1500); }
    else go();
  }
  async showRestart() {
    const FONT = '"Parkway Lush"', LABEL = RESTART_LABEL;
    try { await document.fonts.load(`96px ${FONT}`); } catch (e) { /* falls back to the system font */ }
    // PC: a button in the middle of the screen
    const b = document.createElement('button'); b.id = 'restartBtn'; b.type = 'button'; b.textContent = LABEL;
    b.style.cssText = `position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;font-family:${FONT},system-ui,sans-serif;font-size:clamp(34px,6vw,56px);` +
      'padding:14px 48px;color:#fff;background:transparent;border:2px solid rgba(255,255,255,.85);border-radius:999px;cursor:pointer;letter-spacing:.02em;opacity:0;transition:opacity 1s ease';
    b.onmouseenter = () => b.style.background = 'rgba(255,255,255,.12)'; b.onmouseleave = () => b.style.background = 'transparent';
    b.onclick = () => location.reload();
    document.body.appendChild(b); requestAnimationFrame(() => requestAnimationFrame(() => b.style.opacity = '1'));
    // VR: the same button floating in front of the eyes, drawn over the black shell; press it with a finger or point and pinch
    const pnl = this.restartPanel = new Panel({ w: 0.36, h: 0.12, px: 900, name: 'RestartPanel', draw: (g, P) => {
      P.round(8, 8, P.W - 16, P.H - 16, (P.H - 16) / 2); g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
      g.font = `110px ${FONT}, system-ui, sans-serif`; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(LABEL, P.W / 2, P.H / 2 + 6);
      P.buttons.push({ id: 'restart', x: 0, y: 0, w: P.W, h: P.H });
    } });
    const m = pnl.mesh; m.material.depthTest = false; m.material.transparent = true; m.renderOrder = 10000;
    m.position.copy(this.viewFront(0.7)); m.quaternion.copy(this.viewFrame().q); this.scene.add(m);
    this.follow(m, { dist: 0.7, yOff: 0, speed: 3 });
    this.panels.push(pnl); this.garden?.blockers.push(m);
    for (const s of this.garden?.hands || []) for (const r of [s.rayLine, s.rayDot]) if (r) { r.renderOrder = 10001; [].concat(r.material).forEach(x => { x.depthTest = false; }); }
  }


  // ================================================================ v2: in-game menu (restart / settings / quit) + controls guide
  // Never on screen while playing. Opens with: PC Esc or M · controller X / Y (or A / B) · hand tracking: turn the left palm
  // toward your face and a small gear appears by the wrist; touch it with the right index finger. The game pauses while open.
  initMenu() {
    if (this.menu) return;
    this.vol ||= { bgm: 3, sfx: 4 };
    const pnl = this.menu = new Panel({ w: 0.44, h: 0.40, px: 1000, name: 'GameMenu', draw: (g, P) => this.drawMenu(g, P) });
    const m = pnl.mesh; m.material.depthTest = false; m.material.transparent = true; m.renderOrder = 10000; m.visible = false; this.scene.add(m);
    this.panels.push(pnl); this.garden?.blockers.push(m);
    // the first guide gets its own, larger chalkboard
    this.menuMain = pnl;
    const ip = this.menuIntro = new Panel({ w: 0.5, h: 0.56, px: 1000, name: 'GameMenuIntro', draw: (g, P) => this.drawIntroGuide(g, P) });
    const im = ip.mesh; im.material.depthTest = false; im.material.depthWrite = true; im.renderOrder = 10000; im.visible = false; im.scale.setScalar(0.8); this.scene.add(im);   // v2: never hidden by the table; your hands are drawn over it (introHandsOnTop); 0.8x
    this.panels.push(ip); this.garden?.blockers.push(im);
    this.introHands = ['palmMenu', 'pinch', 'pointPull'].map((name, i) => {
      const g = new GuidePanel();
      for (const c of [...g.children]) if (c !== g.stage) g.remove(c);           // just the hands: no board, title, bar or lights
      g.play(name);
      g.userData.fix = () => g.traverse(o => { if (o.material) { o.renderOrder = 10001; for (const m of [o.material].flat()) if (!m.transparent) { m.transparent = true; m.needsUpdate = true; } } });   // drawn after the (transparent) board
      const ypx = INTRO_ROW_Y0 + 70 + i * INTRO_ROW_DY;
      g.position.set((175 / 1000 - 0.5) * ip.w + 0.012, (0.5 - ypx / ip.H) * ip.h + 0.012, 0.0);
      g.scale.setScalar(i === 0 ? 0.36 : 0.45); if (i === 0) g.position.y -= 0.004; if (i === 2) g.position.x += 0.024;
      im.add(g); return g;
    });
    // the wrist gear (hand tracking)
    const gear = this.menuGear = new Panel({ w: 0.045, h: 0.045, px: 200, name: 'MenuGear', draw: (g, P) => {
      g.beginPath(); g.arc(100, 100, 92, 0, Math.PI * 2); g.fillStyle = 'rgba(8,8,8,.88)'; g.fill(); g.lineWidth = 8; g.strokeStyle = '#f4f1ea'; g.stroke();   // v2: black and white, like the chalkboard UI
      g.save(); g.translate(100, 100); g.fillStyle = '#f4f1ea';
      for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.fillRect(-11, -62, 22, 26); }
      g.beginPath(); g.arc(0, 0, 42, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.fillStyle = '#080808'; g.fill(); g.restore();
      P.buttons.push({ id: 'menu', x: 0, y: 0, w: P.W, h: P.H });
    } });
    gear.mesh.visible = false; gear.mesh.renderOrder = 9999; gear.mesh.material.depthTest = false; gear.mesh.material.transparent = true; this.scene.add(gear.mesh); this.panels.push(gear);
    this.audioMaster();
    this.loadVoice();
  }
  loadVoice() { (this.voice ||= new SantaVoice(new URL('../Sound/Voice/LUSH_Santa.mp3', import.meta.url).href)).load(); }
  // one master gain for the sound effects (everything on the shared audio context except the music), so 효과음 can be turned down
  audioMaster() {
    const A = window.Audio3D; if (!A || this.sfxGain) return;
    try {
      const c = A.ctx, real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get.call(c);
      const g = this.sfxGain = c.createGain(); g.connect(real);
      Object.defineProperty(c, 'destination', { configurable: true, get: () => g });
      const jb = window.jukebox; if (jb?.panner) { jb.panner.disconnect(); jb.panner.connect(real); }   // the music keeps its own volume
      this.actx = c;                                                         // tone() shares it too
      this.applyVolumes();
    } catch (e) { console.warn('audio master', e); }
  }
  applyVolumes() {
    const v = this.vol; if (this.sfxGain) this.sfxGain.gain.value = v.sfx / 4;
    const jb = window.jukebox; if (jb?.out) jb.out.gain.value = 0.35 * v.bgm / 3;
    if (this.bgm && 'volume' in this.bgm) try { this.bgm.volume = 0.5 * v.bgm / 3; } catch (e) {}
  }
  // v2: the menu, drawn like the first guide and Nicolas's bubble: the black chalkboard, white type, chalk-outlined buttons
  drawMenu(g, P) {
    const v = this.menuView || 'main', W = P.W, H = P.H, white = '#f4f1ea', soft = 'rgba(244,241,234,.72)';
    if (v === 'intro') return this.drawIntroGuide(g, P);
    const bt = this._menuBoard ||= boardTexture(W, H / W);
    g.drawImage(bt.image, 0, 0, W, H);
    const title = (t, sub) => { P.text(t, W / 2, 70, { size: 62, weight: 700, color: white, align: 'center' }); if (sub) P.text(sub, W / 2, 152, { size: 32, color: soft, align: 'center' }); };
    const bw = W - 280, bx = 140, bh = 112;
    if (v === 'main') {
      title('Menu', 'The game is paused');
      this.chalkButton(P, 'resume', bx, 232, bw, bh, 'Resume');
      this.chalkButton(P, 'restart', bx, 370, bw, bh, 'Restart from the beginning');
      this.chalkButton(P, 'settings', bx, 508, bw, bh, 'Settings');
      this.chalkButton(P, 'quit', bx, 646, bw, bh, 'Quit game');
    } else if (v === 'settings') {
      title('Settings', 'Volume');
      const row = (y, label, key) => {
        P.text(label, 130, y + 28, { size: 42, weight: 700, color: white });
        this.chalkButton(P, key + '-', 365, y, 100, 100, '−', 56);
        for (let i = 0; i < 5; i++) {
          P.round(492 + i * 62, y + 25, 46, 50, 10);
          if (i < this.vol[key]) { g.fillStyle = white; g.fill(); } else { g.lineWidth = 4; g.strokeStyle = 'rgba(244,241,234,.35)'; g.stroke(); }
        }
        this.chalkButton(P, key + '+', 800, y, 100, 100, '+', 56);
      };
      row(250, 'Music', 'bgm'); row(400, 'Effects', 'sfx');
      this.chalkButton(P, 'back', bx, 646, bw, bh, 'Back');
    }
  }
  // a button on the chalkboard: black, a hand-drawn white chalk outline (a few loose strokes), white type
  chalkButton(P, id, x, y, w, h, label, size = 44) {
    const g = P.g, r = Math.min(26, h / 2);
    let seed = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    P.round(x, y, w, h, r); g.fillStyle = '#0b0b0b'; g.fill();
    g.save(); g.lineJoin = g.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      const j = () => (rnd() - 0.5) * 4;
      P.round(x + j(), y + j(), w + j(), h + j(), r);
      g.lineWidth = 3 + rnd() * 3; g.strokeStyle = `rgba(244,241,234,${0.45 + rnd() * 0.4})`; g.stroke();
    }
    g.restore();
    P.text(label, x + w / 2, y + h / 2 - size * 0.62, { size, weight: 700, color: '#f4f1ea', align: 'center' });
    P.buttons.push({ id, x, y, w, h });
  }
  // v2: the first guide, drawn like the other UI assets (the chalkboard: black board, white chalk). It always teaches the
  // in-headset hand motions, the menu gesture first, whatever the device the page was opened on.
  drawIntroGuide(g, P) {
    const W = P.W, H = P.H, white = '#f4f1ea', soft = 'rgba(244,241,234,.72)';
    const bt = this._introBoard ||= boardTexture(W, H / W);
    g.drawImage(bt.image, 0, 0, W, H);
    P.text('Before you start', W / 2, 100, { size: 62, weight: 700, color: white, align: 'center' });
    P.text('No controllers needed, just your hands', W / 2, 185, { size: 34, color: soft, align: 'center' });
    // the left of each row is left empty: the 3D chalk hands of the motion-guide panel loop the motion there (introHands)
    const rows = [['Menu', 'Left palm up → tap the gear'], ['Grab', 'Pinch with thumb + index finger'], ['Reach', 'Point, then pinch']];
    let y = INTRO_ROW_Y0;
    for (const [i, [t, d]] of rows.entries()) {
      P.text(t, 330, y + 10, { size: 54, weight: 700, color: white });
      if (i === 0 && this.introGearTried) P.text('✓ Nice!', W - 70, y + 14, { size: 40, weight: 700, color: '#ffd9a8', align: 'right' });
      P.text(d, 330, y + 82, { size: 36, color: soft });
      y += INTRO_ROW_DY;
    }
    // the start button: the same START image as under the title screen logo (assets/ui/start-button.png, 480 x 223)
    const img = this._startImg ||= Object.assign(new Image(), { src: 'assets/ui/start-button.png', onload: () => this.menuIntro?.redraw() });
    const bh = 150, bw = Math.round(bh * 480 / 223), bx = (W - bw) / 2, by = H - 240;
    if (img.complete && img.naturalWidth) g.drawImage(img, bx, by, bw, bh);
    P.buttons.push({ id: 'go', x: bx, y: by, w: bw, h: bh });
  }
  openMenu(view = 'main') {
    this.initMenu(); this.menuLive = true;
    if (this.menuOpen && this.menuView === view) return;
    this.menu.mesh.visible = false; this.menu = view === 'intro' ? this.menuIntro : this.menuMain;
    this.menuView = view; this.menuOpen = true; this.menu.redraw();
    const m = this.menu.mesh, f = this.viewFrame();
    // v2: like the recipe book, the panel stays 50 cm in front of the eyes and follows the view (it used to stay where it opened,
    // which could be inside the table)
    const dist = 0.5;                                                         // v2: 50 cm ahead, following the view (up / down too)
    // the first guide is a real board in the room now (your hands in front of it hide it), so it never sinks into the table
    m.position.copy(this.viewFront(dist, 0)); m.quaternion.copy(f.q); m.visible = true;
    for (const x of [this.menuIntro, this.menuMain]) if (x) this.unfollow(x.mesh);
    this.follow(m, { dist, yOff: 0, speed: 6, strict: view === 'intro' });  // the first guide stays right in front of the eyes (no lazy re-centring)
    this.introDim(view === 'intro');
    this.menuGear.mesh.visible = false;
    this.sfx('click');
  }
  closeMenu() { if (!this.menu) return; this.introDim(false); this.menuOpen = false; this.menu.mesh.visible = false; this.unfollow(this.menu.mesh); }
  menuPress(id) {
    const v = this.vol;
    if (id === 'resume') return this.closeMenu();
    if (id === 'go') { this.closeMenu(); return this.beginOpening(); }
    if (id === 'settings') { this.menu.mesh.visible = false; this.unfollow(this.menu.mesh); const m0 = this.menu.mesh; this.menu = this.menuMain; this.menu.mesh.position.copy(m0.position); this.menu.mesh.quaternion.copy(m0.quaternion); this.follow(this.menu.mesh, { dist: 0.5, yOff: 0, speed: 5 }); this.menu.mesh.visible = true; this.menuView = 'settings'; return this.menu.redraw(); }
    if (id === 'back') { this.menuView = 'main'; return this.menu.redraw(); }
    if (/^(bgm|sfx)[+-]$/.test(id)) { const k = id.slice(0, 3); v[k] = THREE.MathUtils.clamp(v[k] + (id.endsWith('+') ? 1 : -1), 0, 5); this.applyVolumes(); return this.menu.redraw(); }
    if (id === 'restart') { try { sessionStorage.setItem('v2-autostart', '1'); } catch (e) {} this.closeMenu(); return this.fadeOut(1.2); }
    if (id === 'quit') { this.closeMenu(); return this.fadeOut(1.2); }
  }
  // v2: while the first guide is up the room is dimmed like the title screen (black at 50 %): a dark sphere around the head,
  // just behind the board, so the board and your hands (nearer) stay bright
  introDim(on) {
    if (!this.dimSphere) {
      const m = this.dimSphere = new THREE.Mesh(new THREE.SphereGeometry(0.85, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false, toneMapped: false }));
      m.name = 'IntroDim'; m.renderOrder = 9000; m.frustumCulled = false; m.visible = false; this.scene.add(m);
    }
    this.dimTarget = on ? 0.5 : 0;
  }
  // UI that follows the view (letter, recipe book, menus)
  updateFollows(dt, head = this.headPos()) {
    const vcam = this.camera;
    const ve = new THREE.Euler().setFromQuaternion(vcam.getWorldQuaternion(new THREE.Quaternion()), 'YXZ'); ve.z = 0;
    const vq = new THREE.Quaternion().setFromEuler(ve), vf = V(0, 0, -1).applyQuaternion(vq), vu = V(0, 1, 0).applyQuaternion(vq);
    // v2 (motion sickness): things in front of you (recipe book, ...) are not glued to the head any more. They stay still in
    // the room and only glide back in front of you once you have looked away from them by more than ~30° (or leaned far)
    for (const f of this.follows) {
      const a = 1 - Math.exp(-dt * f.speed);
      const target = f.face === false ? this.viewTarget(f.dist, f.yOff) : head.clone().addScaledVector(vf, f.dist).addScaledVector(vu, f.yOff);
      if (f.minY != null && target.y < f.minY) {                               // kept above the table top, still f.dist from the eyes
        const h = target.clone().sub(head).setY(0), dy = f.minY - head.y, hd = Math.sqrt(Math.max(0.04, f.dist * f.dist - dy * dy));
        if (h.lengthSq() < 1e-6) h.copy(vf).setY(0); h.setLength(hd); target.copy(head).add(h).setY(f.minY);
      }
      const qw = vq.clone();
      if (f.tiltBook) qw.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2 - BOOK_TILT));   // book: pages (local +Y) face the reader, leaning back 30° like on a stand
      if (!f.anchor) { f.anchor = wp(f.obj); f.aq = f.obj.getWorldQuaternion(new THREE.Quaternion()); f.re = true; }
      if (f.strict) f.re = true;
      if (!f.re) {
        const toA = f.anchor.clone().sub(head), d = toA.length();
        if (toA.angleTo(vf) > LAZY_FOLLOW_DEG * Math.PI / 180 || Math.abs(d - f.dist) > 0.2) f.re = true;
      }
      if (f.re) {
        f.anchor.lerp(target, a); f.aq.slerp(qw, a);
        if (f.anchor.distanceTo(target) < 0.008) f.re = false;
      }
      f.obj.position.copy(f.obj.parent.worldToLocal(f.anchor.clone()));
      if (f.face !== false) f.obj.quaternion.copy(f.aq).premultiply(f.obj.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    }
  }
  // while the first guide is up (drawn over the room), the player's own hands are drawn over the guide
  introHandsOnTop(on) {
    // Your hands are drawn over the first guide board (which ignores depth so the table never hides it). This used to turn
    // depthTest off on the hands' own materials: a double-sided skinned hand drawn without depth shows its inside and the
    // far fingers through the near ones (the "broken" hand), and since both hands share ONE skin material, the second hand
    // saved the already-switched-off value and put it back on restore, so the hands stayed broken for the rest of the game.
    // Now each hand mesh gets its own on-top copy of its material while the guide is open: still depth-tested (so the
    // hand hides its own back), just moved to the transparent pass after the board; the original is put back untouched.
    const cache = this._onTopMats || (this._onTopMats = new WeakMap());
    const onTopOf = (m) => { let c = cache.get(m); if (!c) { c = m.clone(); c.transparent = true; c.opacity = m.opacity ?? 1; c.depthTest = true; c.depthWrite = true; cache.set(m, c); } return c; };
    for (const s of this.garden?.hands || []) for (const root of [s.hand, s.grip]) root?.traverse(o => {
      if (!o.isMesh) return;
      if (on && !o.userData.onTop) { o.userData.onTop = { ro: o.renderOrder, mat: o.material }; o.renderOrder = 10003; o.material = Array.isArray(o.material) ? o.material.map(onTopOf) : onTopOf(o.material); }
      else if (!on && o.userData.onTop) { const k = o.userData.onTop; o.renderOrder = k.ro; o.material = k.mat; o.userData.onTop = null; }
    });
  }
  // per frame: controller buttons, the wrist gear
  updateMenu(dt) {
    if (!this.menuLive && this.s.step === 'dark') return;  // (the menu is built on the title screen now; it comes alive with the game)
    this.menuLive = true; this.initMenu();
    if (this.dimSphere) {
      const d = this.dimSphere, mt = d.material; mt.opacity += (this.dimTarget - mt.opacity) * Math.min(1, dt * 4);
      d.visible = mt.opacity > 0.005; if (d.visible) d.position.copy(this.headPos());
    }
    this.introHandsOnTop(this.menuOpen && this.menuView === 'intro');
    if (this.menuOpen && this.menuView === 'intro') for (const g of this.introHands || []) { g.update(dt); g.userData.fix(); }
    const sess = this.renderer.xr.isPresenting && this.renderer.xr.getSession();
    if (sess) for (const src of sess.inputSources) {
      const b = src.gamepad?.buttons, k = 'menuBtn_' + src.handedness; if (!b || src.hand) continue;
      const down = !!(b[4]?.pressed || b[5]?.pressed);
      if (down && !this[k] && this.s.step !== 'guideIntro') this.menuOpen ? this.closeMenu() : this.openMenu('main');
      this[k] = down;
    }
    // the wrist gear: left hand tracked, palm turned toward the face
    const gear = this.menuGear.mesh; let show = false;
    if (sess && (!this.menuOpen || this.menuView === 'intro')) {          // v2: also on the first guide, so the menu motion can be tried there
      const s = this.garden?.hands?.find(h => h.connected && h.isHand && h.handedness === 'left'), J = s?.hand?.joints;
      const wr = J?.['wrist'], mid = J?.['middle-finger-metacarpal'];
      if (wr && mid) {
        const head = this.headPos(), wp0 = wp(wr), q = wr.getWorldQuaternion(new THREE.Quaternion());
        const palm = V(0, -1, 0).applyQuaternion(q), toHead = head.clone().sub(wp0).normalize();
        if (palm.dot(toHead) > 0.6) {
          show = true;
          const along = wp(mid).sub(wp0).normalize();
          gear.position.copy(wp0).addScaledVector(palm, 0.035).addScaledVector(along, -0.02);
          gear.lookAt(head);
        }
      }
    }
    gear.visible = show;
  }

  // ---------------------------------------------------------------- grab / release rules
  onGrabbed(o) {
    if (o === this.recvBomb && this.recvOpen) this.later(0.4, () => this.dropOpenBox());
    this.grabSound(o);
    if (this.s.step === 'naturals' && ING[o.userData.ing]?.action === 'pour' && this.bottles[o.userData.ing] === o && this.stillNeeded(o.userData.ing)) this.setGuide('pour');   // a needed bottle in hand: pour it
    if (this.bottles && this.bottles[o.userData.ing] === o) bottleCap(o, true);   // a bottle in hand: its cork pops out
    // v2: a stick to snap in two (rosewood, cedarwood, cinnamon, vanilla) in hand: the two-hand SNAP guide
    if (o.userData.breakable && !o.userData.broken && ['break', 'tear'].includes(ING[o.userData.ing]?.action) && this.stillNeeded(o.userData.ing)) this.setGuide('snap');   // (fir needles tear the same two-hand way)
    if (o === this.fruits.bergamot || o === this.fruits.lemon) { if (this.board.userData.item === o) this.board.userData.item = null; }
    if (o.userData.onBoard) { o.userData.onBoard = false; if (this.board.userData.item === o) this.board.userData.item = null; }
    const d = this.drawers.find(x => x.item === o); if (d) this.unfloat(o);
    const dIn = o.userData.inDrawer;                                         // taken out of its drawer: one piece leaves the stock
    if (dIn) { dIn.stock = dIn.stock.filter(x => x !== o); dIn.item = o; }
    o.userData.inDrawer = null;
    // v2: the full mortar in hand: show where it goes (ring + arrow on the mold, the pour-tilt hand guide)
    if (o === this.mortar && this.s.step === 'pour') {
      this.setMarkers([this.mold]); this.setGuide('pour');
      this.setHint('06 Pour into the mold', 'Bring the mortar over the mold and turn your wrist to tilt it and pour the powder.');
    }
  }
  // the sound of picking it up: glass + liquid, rustle, wood, fruit, stone, metal
  grabSound(o) {
    const p = wp(o), id = o.userData.ing, a = ING[id]?.action;
    Foley.whoosh(p);                                                         // every pick-up: a quick swish
    if (o === this.knife) return Foley.metal(p);
    if (o === this.pestle || o === this.mortar || o === this.lid) return Foley.stone(p);
    if (!id) return;
    if (o.userData.squeeze) return (a === 'cutSqueeze' ? Foley.fruit : ['tear', 'leaves', 'petals'].includes(a) ? Foley.rustle : Foley.wood)(p);
    const k = grabSound(id); if (k) Foley[k](p);
  }
  onReleased(o, holder) {
    const st = this.s.step, id = o.userData.ing;
    // let go of a bottle / stick without using it: the guide goes back to what the next ingredient needs (no POUR / SNAP left behind)
    if (st === 'naturals' && ['pour', 'snap'].includes(this.guideName)) this.later(0, () => { if (this.s.step === 'naturals') this.setGuide(this.naturalsGuide()); });
    if (o === this.knife) return this.sheathKnife();                         // let go anywhere: the knife slides back into its block
    // ingredients that go to the board first
    if ((ING[id]?.action === 'cutSqueeze' && (o === this.fruits[id])) || (id === 'ginger' && !o.userData.squeeze)) {
      if (this.over(o, this.zones.board)) {
        if (!this.needed().includes(id)) { this.warnWrong(id); return this.homeOrFloat(o); }
        if (this.board.userData.item && this.board.userData.item !== o) { this.toast('There’s already something on the cutting board'); return this.homeOrFloat(o); }
        this.board.userData.item = o; o.userData.onBoard = true;
        this.tweenTo(o, wp(this.board, V(0, 0.024, 0)), new THREE.Quaternion(), 0.3);
        this.setHint('04 Prep · Cut', `Pull the knife from the block and bring it down once on the ${ING[id].name}. (PC: hold the knife and press Space)`);
        this.setMarkers([this.knife]); if (this.s.step === 'naturals') this.setGuide('cut');
        return;
      }
      if (this.over(o, this.zones.mortar)) { if (!this.needed().includes(id)) this.warnWrong(id); else this.toast('Prep it with the knife on the cutting board first'); }
      return this.homeOrFloat(o);
    }
    // things that go into the mortar
    if (o.userData.squeeze || (ING[id]?.action === 'pour') || o.userData.breakable) {
      if (o.userData.breakable && !o.userData.broken) { if (this.over(o, this.zones.mortar) && !this.needed().includes(id)) { this.warnWrong(id); return this.homeOrFloat(o); } if (this.over(o, this.zones.mortar)) this.toast(ING[id].action === 'tear' ? 'Tear it with both hands, then add it (PC: Space)' : 'Snap it with both hands, then add it (PC: Space)'); return this.homeOrFloat(o); }
      if (o.userData.squeeze && this.over(o, this.zones.mortar)) { if (this.addToMortar(o, id)) { this.cleanupPair(o); return; } }
      if (this.bottles[id] === o && o.userData.home) return this.goHome(o, 0.45);   // a bottle snaps back to its own spot on the shelf
      return this.homeOrFloat(o);
    }
    if (o === this.decorObj && st === 'decor' && this.s.recipe.decor.mode === 'place' && this.over(o, this.zones.bomb)) {
      this.ungrab(o); this.bomb.attach(o); this.tweenTo(o, wp(this.bomb, V(0, this.s.recipe.shape === 'tree' ? 0.075 : 0.07, 0)), new THREE.Quaternion(), 0.25);
      return this.decorDone();
    }
    if (o === this.bomb && st === 'wrap' && this.over(o, this.zones.wrap)) return this.wrapPlaced();
    if ((o === this.gift || o === this.env) && st === 'give' && this.zones.santa && this.over(o, this.zones.santa)) return this.giveToSanta(o);
    if (o === this.recvBomb && st === 'observe') { if (this.releaseBasinBomb(o)) return; if (!this.basinBombs && this.over(o, this.zones.basin)) return this.basinBombDone(o); this.tweenTo(o, L.hold.clone(), new THREE.Quaternion(), 0.5, () => this.float(o, L.hold)); return; }
    if (o === this.recvBox && (st === 'basin' || st === 'toBasin')) { this.tweenTo(o, L.hold.clone(), new THREE.Quaternion(), 0.5, () => this.float(o, L.hold)); return; }
    if (o === this.lid && st === 'open') return this.openLid();
    if (o === this.mortar && st === 'pour') { this.setGuide(null); this.setMarkers([this.mortar]); }
    return this.homeOrFloat(o);
  }
  homeOrFloat(o) {      // let go somewhere else: it drops onto the desk / shelf right below (only the floor sends it back)
    if (o === this.pestle) return this.layPestle();
    if (this.restBelow(o)) return;
    if (o.userData.home) this.goHome(o);
  }
  // the pestle lies on its side on the table, as it did at the start (rotation.z = PI/2), keeping the way it was turned
  pestleLying(yaw = null) {
    if (yaw === null) { const d = V(0, 1, 0).applyQuaternion(this.pestle.getWorldQuaternion(new THREE.Quaternion())); d.y = 0;
      yaw = d.lengthSq() > 1e-4 ? Math.atan2(d.z, -d.x) : new THREE.Euler().setFromQuaternion(this.pestle.userData.home?.quat || new THREE.Quaternion(), 'YXZ').y; }
    return new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI / 2));
  }
  // let go: it drops onto the table below and lies down (head = local origin, its 2 cm ball rests on the top). Over the mortar,
  // off the table or on the floor it goes back to its own spot, lying as at the start.
  layPestle() {
    const o = this.pestle; this.unfloat(o); this.group.attach(o);
    const p = wp(o), q = this.pestleLying();
    const r = new THREE.Raycaster(p.clone().add(V(0, 0.3, 0)), V(0, -1, 0), 0, 4);
    const own = (x) => { for (let k = x; k; k = k.parent) if (k === this.group) return true; return false; };
    const hit = r.intersectObject(this.root, true).find(h => h.object.visible && !own(h.object) && h.face && h.face.normal.y > -0.2);
    if (!hit || hit.point.y < 0.6 || this.over(o, this.zones.mortar)) return this.goHome(o, 0.5);
    // the handle points along local +y: keep the whole pestle on the surface it lands on (pull the head back if the handle would stick out)
    const along = V(0, 1, 0).applyQuaternion(q), end = hit.point.clone().addScaledVector(along, 0.17);
    const r2 = new THREE.Raycaster(end.clone().add(V(0, 0.3, 0)), V(0, -1, 0), 0, 0.6);
    const h2 = r2.intersectObject(this.root, true).find(h => h.object.visible && !own(h.object) && h.face && h.face.normal.y > -0.2);
    const at = hit.point.clone(); if (!h2 || Math.abs(h2.point.y - hit.point.y) > 0.03) at.addScaledVector(along, -0.17);
    o.userData.restAt = at.add(V(0, 0.02, 0));
    this.tweenTo(o, o.userData.restAt, q, 0.35);
  }
  // put a thing down on the furniture surface under it, upright (keeps its turn), with a short drop
  restBelow(o, dur = 0.35) {
    if (!o.parent) return false;
    this.unfloat(o); this.group.attach(o); o.updateWorldMatrix(true, true);
    const proxy = o.userData.hitProxy; if (proxy) o.remove(proxy);      // the invisible hit box is not part of the shape
    const p = wp(o), bb = new THREE.Box3().setFromObject(o); if (proxy) o.add(proxy);
    const bottom = p.y - bb.min.y;
    const r = new THREE.Raycaster(p.clone().setY(Math.max(p.y, bb.max.y) + 0.25), V(0, -1, 0), 0, 4);
    const own = (x) => { for (let q = x; q; q = q.parent) if (q === this.group) return true; return false; };
    const hit = r.intersectObject(this.root, true).find(h => h.object.visible && !own(h.object) && h.face && h.face.normal.y > -0.2);
    if (!hit) return false;
    if (hit.point.y < 0.35 && Math.hypot(hit.point.x - L.stand.x, hit.point.z - L.stand.z) > 1.4) return false;   // far away on the floor: back to its place
    const yaw = new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
    o.userData.restAt = hit.point.clone().add(V(0, bottom + 0.001, 0));
    this.tweenTo(o, o.userData.restAt, q, dur);
    return true;
  }

  // VR: a tool or ingredient that fell on the floor comes back into the hand on a pinch, no bending down. A pinch that took
  // nothing else (no grab within reach, no ray target) pulls the dropped thing nearest to where the hand points.
  pullFromFloor() {
    if (!this.garden || !this.renderer.xr.isPresenting) return;
    for (const s of this.garden.hands) {
      const aim = !!(s.connected && s.pinchAim && !s.held);
      if (aim && !s._floorAim) {
        const o0 = new THREE.Vector3(), d = new THREE.Vector3(); this.garden.pointerRay?.(s, o0, d);
        let best = null, bs = Infinity;
        for (const o of this.grabs) {
          const g = o.userData.g;
          if (!g || g.held || g.enabled === false || !o.parent || o.visible === false || o.userData.holder) continue;
          const p = wp(o); if (p.y > 0.4) continue;                           // only things lying on the floor
          const v = p.clone().sub(o0), score = d.lengthSq() ? v.angleTo(d) : p.distanceTo(s.point);
          if (score < bs) { bs = score; best = o; }
        }
        if (best) {
          const g = best.userData.g, anchor = s.pinchAnchor;
          g.held = s; g.onGrab?.(anchor, s); s.held = { type: 'ext', g }; this.garden.pullIn?.(anchor, best);
          s.pinchAim = false; if (s.rayLine) s.rayLine.visible = s.rayDot.visible = false;
          this.sfx('click');
        }
      }
      s._floorAim = !!(s.connected && s.pinchAim && !s.held);
    }
  }

  foldGrabCheck() {
    if (this.s.step !== 'wrapFold' || this.foldDrag || this.folding || !this.foldTab?.visible || !this.garden?.hands) return;
    const tp = wp(this.foldTab);
    for (const s of this.garden.hands) {
      const on = s.connected && (s.pinch || s.fist) && !s.held;
      if (on && !s._foldWas && (s.pinch ? s.point : s.palm || s.point)?.distanceTo(tp) < 0.06) { this.startFoldDrag(s); s._foldWas = on; break; }
      s._foldWas = on;
    }
  }
  cleanupPair(o) {
    if (o.userData.pairId) for (const x of [...this.grabs]) if (x !== o && x.userData.pairId === o.userData.pairId && x.parent) { this.ungrab(x); const s0 = x.scale.clone(); this.tween(0.4, k => x.scale.copy(s0).multiplyScalar(1 - k), () => x.removeFromParent()); }
    const d = this.drawers.find(x => x.item === o); if (d) d.item = null;
  }

  // does the knife's blade (not its handle) touch this thing? points along the blade, against the thing's box
  bladeTouches(item) {
    const k = this.knife;
    if (!k.userData.bladeLen) {                                              // blade = the part on local -x (handle on +x)
      const inv = k.matrixWorld.clone().invert(), lb = new THREE.Box3(), m4 = new THREE.Matrix4();
      k.updateWorldMatrix(true, true);
      k.traverse(m => { if (m.isMesh && m.geometry && m !== k.userData.hitProxy) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); lb.union(m.geometry.boundingBox.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld))); } });
      k.userData.bladeLen = Math.max(0.05, -lb.min.x); k.userData.bladeY = (lb.min.y + lb.max.y) / 2;
    }
    const box = new THREE.Box3().setFromObject(item).expandByScalar(0.006);
    for (let i = 0; i <= 8; i++) {
      const x = -0.015 - (k.userData.bladeLen - 0.02) * i / 8;
      if (box.containsPoint(k.localToWorld(V(x, k.userData.bladeY, 0)))) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, t) {
    tickShaderFX(performance.now() / 1000);              // the GLSL effects' clock (shaderfx.js)
    dt = Math.min(dt, 0.05) * (window.__timeScale || 1);   // __timeScale: test hook (fast-forward the flow)
    this.updateMenu(dt);
    if (this.menuOpen) {                                   // v2: the game waits while the menu is open
      if (this.renderer.xr.isPresenting) this.updateTouch(dt);
      this.updateFollows(dt);                                // (the open menu still follows the view)
      this.fx.update(); return;
    }
    // timers & tweens
    for (const x of [...this.timers]) { x.t -= dt; if (x.t <= 0) { this.timers.splice(this.timers.indexOf(x), 1); x.fn(); } }
    for (const x of [...this.tweens]) { x.t += dt; const k = Math.min(1, x.t / x.dur); x.upd(k); if (k >= 1) { this.tweens.splice(this.tweens.indexOf(x), 1); x.done?.(); } }
    this.conv?.update(dt);
    const bl = this.basinLight;                            // the basin's candle glow is on while table 3 is there
    if (bl && bl.visible !== !!this.table3?.visible) bl.visible = !!this.table3?.visible;
    if (bl?.visible) bl.position.copy(bl.userData.local).applyMatrix4(bl.userData.frame.matrixWorld);
    this.warmTick();
    for (const d of this.drawers) {
      if (!d.ds) continue;
      d.stock = d.stock.filter(x => x.parent && x.userData.inDrawer === d);
      const open = d.ds.t > 0.12;
      if (open && !d.wasOpen && !d.stock.length) this.fillDrawer(d);                   // opened (again) with nothing inside: it is full of its ingredient
      d.wasOpen = open;
      for (const x of d.stock) x.visible = d.ds.t > 0.1;                                 // tucked away while the drawer is shut
    }
    this.updateSanta(dt);
    this.updateBubble(dt);
    // follow the view
    const head = this.headPos();
    this.updateFollows(dt, head);
    for (const f of this.floaters) {
      if (f.obj.userData.holder || !f.obj.parent) continue;
      const p = f.base.clone(); p.y += Math.sin(t * 2 + f.ph) * 0.012;
      f.obj.position.copy(f.obj.parent.worldToLocal(p)); f.obj.rotation.y += dt * 0.5;
    }
    for (const m of this.markers) {
      if (!m.target.parent || m.target.visible === false) { m.obj.visible = false; continue; }
      if (m.target.userData.holder) { m.obj.visible = false; continue; }    // in a hand: the job is done
      m.obj.visible = true; m.obj.position.copy(wp(m.target)).add(m.rel); m.obj.update(dt, this.camera);
    }
    this.updateGuide(dt);
    this.updateFoldDrag(); this.foldGrabCheck();
    if (this.rb) {
      this.rb.update(dt); this.syncBookQuests();
      const closed = this.rb.snapshot.state === 'closed';                    // shut book: the inner pages are not drawn (they broke through the cover)
      if (closed !== this.rbShut) { this.rbShut = closed; for (const m of this.rb.pageMeshes) m.visible = !closed; }
    }
    this.hint.mesh.visible = false;                                       // the old floating explanation panel is not shown
    this.pullFromFloor();

    // mouse-held object: in front of the camera, drawn toward the station it is aimed at
    if (this.mouseObj) {
      const o = this.mouseObj, ray = this.mouseRay();
      if (ray) {
        let p = ray.origin.clone().addScaledVector(ray.direction, this.mouseDepth);
        // follow the surface under the cursor (desk, shelf, floor) so a release puts it right there; the fixed depth used
        // to leave it hanging over the gap in front of the desk, and a drop there sent it back to where it came from
        const h = this.cast?.(ray.origin, ray.direction, 2.2);
        if (h && h.distance > 0.2) {
          const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : V(0, 1, 0);
          p = h.point.clone().addScaledVector(n, 0.03).add(V(0, 0.05, 0));
        }
        const wet = o === this.recvBomb && this.basinLive ? this.basinRayHit(ray) : null;   // PC: the bath bomb over the water goes in and stirs
        if (wet) p = wet.setY(wet.y - 0.012);
        else for (const z of Object.values(this.zones)) if (z.obj?.visible !== false && this.over(o, z) && o !== z.obj) { p = this.zonePoint(z).add(V(0, z.hover || 0.12, 0)); break; }
        // PC: an oil bottle tipped over the mortar swings round its base; keep its mouth (where the stream leaves) over the bowl
        if (LIQUID[o.userData.ing] && this.bottles?.[o.userData.ing] === o && this.over(o, this.zones.mortar)) {
          const m = V(0, 0.148, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())); p.x -= m.x * 0.85; p.z -= m.z * 0.85;
        }
        if (o === this.pestle && this.pestleDip) { this.pestleDip = Math.max(0, this.pestleDip - dt * 3.2); p.y -= Math.sin(this.pestleDip * Math.PI) * 0.08; }   // PC: one strike down into the bowl and back up
        const cur = wp(o); cur.lerp(p, 1 - Math.exp(-dt * 14)); o.position.copy(this.group.worldToLocal(cur));
        this.tiltAmt += ((this.tiltKey ? 1 : 0) - this.tiltAmt) * Math.min(1, dt * 6);
        const camYaw = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ').y;
        const right = V(Math.cos(camYaw), 0, -Math.sin(camYaw));
        const q = new THREE.Quaternion().setFromAxisAngle(right, -this.tiltAmt * 2.0).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, camYaw, 0)));
        if (o === this.knife) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, -0.4)));
        if (o === this.pestle) q.identity();
        o.quaternion.slerp(q, 1 - Math.exp(-dt * 12));
      }
    }

    // continuous checks: pouring, sprinkling, knife, pestle, two-hand break, mortar into mold
    this.continuous(dt);
    if (this.renderer.xr.isPresenting) this.updateTouch(dt);
    this.basinTick(dt);
    this.updateNotice(dt);
    this.fx.update();
  }
  continuous(dt) {
    const st = this.s.step;
    // bottles pour into the mortar
    for (const b of Object.values(this.bottles)) {
      if (!this.held(b)) continue;
      const id = b.userData.ing;
      // an oil pours where its stream lands: in a headset, the bottle's mouth (not its middle) has to be over the mortar
      const mz = this.zones.mortar, overM = LIQUID[id] && b.userData.holder !== 'mouse'
        ? (m => { const c = this.zonePoint(mz); return Math.hypot(m.x - c.x, m.z - c.z) < mz.r * 1.2 && m.y > c.y - 0.04 && m.y < c.y + 0.5; })(wp(b, V(0, 0.148, 0)))
        : this.over(b, mz);
      if (this.tilted(b) && overM) {
        b.userData.pourT = (b.userData.pourT || 0) + dt; (id === 'coconutOil' ? Foley.gurgle : Foley.sand)(wp(b, V(0, 0.11, 0)));   // oil gurgles, powders hiss
        if (LIQUID[id]) {                                                     // oils: the bottle pack's stream of drops from the mouth
          const up = V(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
          this.stream.pour(dt, wp(b, V(0, 0.148, 0)), up, THREE.MathUtils.clamp((0.45 - up.y) / 0.9, 0, 1) * 0.8 + 0.2, LIQUID[id]);
        } else if (Math.random() < 0.7) this.fx.emit(wp(b, V(0, 0.11, 0)), { color: ING[id].color, count: 2, speed: 0.15, gravity: 1.5, life: 0.5, dir: V(0, -1, 0), spread: 0.4, kind: 'dust', size: 0.7 });
        if ((id === 'fairySugar' || id === 'starDust') && Math.random() < 0.5)   // magic powders sparkle on the way down
          this.fx.emit(wp(b, V(0, 0.11, 0)), { color: id === 'starDust' ? '#fff3b0' : '#ffffff', count: 1, speed: 0.12, gravity: 0.9, life: 0.8, dir: V(0, -1, 0), spread: 0.6, kind: 'spark', size: 0.6 });
        if (b.userData.pourT > 1.0) { b.userData.pourT = 0; if (this.addToMortar(null, id)) { /* bottle stays in hand */ } }
      } else b.userData.pourT = 0;
    }
    if (this.stream.drops.length) {                                          // the drops in the air run on into the mortar
      const z = this.zones.mortar, c = this.zonePoint(z);
      this.stream.update(dt, { p: c.setY(c.y - 0.035), r: z.r * 0.8 }, (p, col) => {
        if (Math.random() < 0.35) this.fx.emit(p, { color: '#' + col.getHexString(), count: 2, speed: 0.12, gravity: 1.2, life: 0.3, dir: V(0, 1, 0), spread: 0.8, kind: 'drop', size: 0.5 });
      });
    } else if (this.stream.mesh.visible) this.stream.update(dt);
    if (this.draw) this.updateDraw();                                        // a hand drawing the knife out of its block
    // knife touching what lies on the board (XR)
    if (this.held(this.knife) && this.knife.userData.holder !== 'mouse' && this.board.userData.item) {
      if (this.bladeTouches(this.board.userData.item)) this.tryCut();         // only the blade cuts, not the hand holding the knife
    }
    // XR: squeeze = make a fist over the mortar while holding a half / pieces
    for (const o of this.grabs) {
      const h = o.userData.holder;
      if (h && h !== 'mouse' && o.userData.squeeze && h.isHand && h.fist && h.held?.g === o.userData.g && h._fistWasPinch === false && this.over(o, this.zones.mortar)) this.addToMortar(o, o.userData.ing);
      if (h && h !== 'mouse') h._fistWasPinch = !h.fist;
    }
    // XR: break / tear with the other hand
    for (const o of this.grabs) {
      const h = o.userData.holder; if (!h || h === 'mouse' || !o.userData.breakable || o.userData.broken) continue;
      for (const s of this.garden.hands) if (s !== h && s.connected && (s.pinch || s.fist) && s.point.distanceTo(wp(o)) < 0.1) { this.breakItem(o); break; }
    }
    // XR: the pestle is pounded straight down into the mortar: the tip coming down fast into the bowl counts one strike;
    // it has to be lifted back up out of the bowl before the next one counts (no counting by wiggling inside the bowl)
    if (st === 'pound' && this.held(this.pestle) && this.pestle.userData.holder !== 'mouse') {
      const u = this.pestle.userData, tip = wp(this.pestle), c = this.zonePoint(this.zones.mortar);
      const vy = u.lastTip ? (tip.y - u.lastTip.y) / Math.max(dt, 1e-3) : 0; u.lastTip = tip;
      const inBowl = Math.hypot(tip.x - c.x, tip.z - c.z) < 0.085 * MORTAR_SCALE && tip.y < c.y + 0.005;
      if (u.armed !== false && inBowl && vy < -0.2) { u.armed = false; this.pound(); }
      if (tip.y > c.y + 0.035) u.armed = true;
    }
    // mortar tipped over the mold
    if (st === 'pour' && this.held(this.mortar)) {
      if (this.tilted(this.mortar) && this.over(this.mortar, this.zones.mold)) {
        this.s.pourT += dt; Foley.sand(wp(this.mortar, V(0, 0.07, 0)));
        if (Math.random() < 0.8) this.fx.emit(wp(this.mortar, V(0, 0.07, 0)), { color: this.s.recipe.powder, count: 3, speed: 0.15, gravity: 1.5, life: 0.5, dir: V(0, -1, 0), spread: 0.5, kind: 'dust', size: 0.7 });
        if (this.s.pourT > 1.2) this.moldFilled();
      } else this.s.pourT = Math.max(0, this.s.pourT - dt * 0.5);
    }
    // lid lifted (XR)
    if (st === 'open' && this.held(this.lid) && this.lid.userData.holder !== 'mouse' && wp(this.lid).y > wp(this.mold).y + 0.13) this.openLid();
    // sprinkle
    if (st === 'decor' && this.s.recipe.decor.mode === 'sprinkle' && this.held(this.decorObj)) {
      if (this.tilted(this.decorObj) && this.over(this.decorObj, this.zones.bomb)) {
        this.sprinkleT += dt;
        if (Math.random() < 0.8) this.fx.emit(wp(this.decorObj, V(0, 0.08, 0)), { color: this.s.recipe.decor.color, count: 3, speed: 0.12, gravity: 1.4, life: 0.5, dir: V(0, -1, 0), spread: 0.5, kind: 'spark', size: 0.6 });
        if (Math.random() < 0.3) this.sprinkleOn(1);
        if (this.sprinkleT > 1.4) { this.sprinkleOn(20); this.decorDone(); }
      }
    }
    // paper rolls (XR): pinch or make a fist on a roll to take its paper end
    if (st === 'wrapPull' && this.rack) {
      for (const s of this.garden?.hands || []) {
        const on = !!(s.connected && (s.pinch || s.fist)), was = s._rollOn; s._rollOn = on;
        if (!on || was || this.paperDrag) continue;
        const pt = () => s.connected && (s.pinch || s.fist) ? (s.pinch ? s.point : s.palm || s.point).clone() : null;
        const i = this.rollAt(pt()); if (i >= 0) this.startPull(i, s, pt);
      }
    }
    this.rollVanish?.update(dt);
    if (this.tableFx?.length) this.tableFx = this.tableFx.filter(f => f.update(dt));
    if (this.paperDrag) this.updatePull();
    if (this.tearing) this.updateTear(dt);
    // the rack: full update while its paper can move; otherwise only its pattern follows the table as it slides
    if (this.rack && this.table2?.visible) {
      if (this.paperDrag || ['wrapPrep', 'wrapPull', 'wrapTear'].includes(st) || this.rack.rolls.some(r => r.retracting)) this.rack.update(dt);
      else for (const r of this.rack.rolls) r.rollMat.userData.uniforms.uWorldToCtrl.value.copy(r.ctrl.matrixWorld).invert();
    }
    // wrap handle (XR): pinched handle moved over the bath bomb
    if (st === 'wrapCover' && this.wrapHandle?.visible) {
      for (const s of this.garden?.hands || []) if (s.connected && s.pinch && s.point.distanceTo(wp(this.wrapHandle)) < 0.06) { this.wrapGrab = s; }
      if (this.wrapGrab) { if (!this.wrapGrab.pinch) this.wrapGrab = null; else if (this.wrapGrab.point.distanceTo(wp(this.bomb)) < 0.1) this.coverWrap(); }
    }
    // hand letter (09): its own quill, hands / mouse
    if (this.handLetter) this.handLetter.update(dt);
  }
}

export function startFlow(ctx) { return new Flow(ctx); }
export { PH, L, LANE };   // (tests build placeholder props with it; L / LANE: the santa clearance check)
