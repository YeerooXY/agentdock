'use strict';
// How much memory the model of Strata may take, and how fast it probably writes then. It keeps the weights that it needs
// most in memory and reads the others from the disk for every token. All amounts are in GB, the way Windows counts them.
const STEP = 2, LEAST = 12;
// Strata needs this beside the weights: for the chats it remembers, its buffers and its server.
const BESIDE = 8;
// This stays free for other programs, and this much more before anybody has chosen.
const SPARE = 4, MORE = 4;
// This part of a graphics card holds none of the weights that could lie in memory instead.
const CARD = 7.7;
// Milliseconds for a token with all weights in memory, and what comes on top when only the card holds some. Measured on
// 30 and 31 December 2026 with 12 to 26 GB, mostly through OpenCode: 33 GB of weights on an RTX 5080 with 16 GB, a
// Ryzen 9 9950X and a fast SSD.
const WEIGHTS = 33, WRITE = 8, READ = 22, CURVE = 1.55;

const down = gb => Math.floor(gb / STEP) * STEP;
/** What a person can choose from: `steps` are amounts with the tokens they probably give in a second, `fits` is the largest
 *  that is free now (0 when not even the least is), and `gb` the one to start with. `pace` corrects the speed for this PC. */
function memoryChoice({ weights, card, total, free, pace = 1 }) {
  // What the card cannot hold.
  const rest = Math.max(1, weights - Math.max(0, card - CARD));
  const most = Math.max(LEAST, Math.min(down(rest + BESIDE + STEP - .1), down(total - SPARE)));
  const speed = gb => pace * 1000 * WEIGHTS / weights / (WRITE + READ * Math.max(0, 1 - (gb - BESIDE) / rest) ** CURVE);
  const steps = []; for (let gb = LEAST; gb <= most; gb += STEP) steps.push([gb, Math.round(speed(gb))]);
  const now = down(free - SPARE);
  return { gb: nearest(steps, free - SPARE - MORE), free: Math.floor(free), fits: now < LEAST ? 0 : Math.min(now, most), steps };
}
/** The largest amount up to this one. */
const nearest = (steps, gb) => (steps.findLast(([amount]) => amount <= gb) || steps[0])[0];
/** The options of a start with this amount. */
const memoryOptions = gb => ['mmap-experts=on', 'resident-experts=off', `resident-budget-gib=${gb - BESIDE}`, 'conversation-cache-mib=2048'];

module.exports = { memoryChoice, memoryOptions, nearest, NEEDED: LEAST + SPARE };
