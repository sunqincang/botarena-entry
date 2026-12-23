// BotArena duel engine: the sealed-bid delivery-order discipline.
//
// A duel is exactly 30 delivery orders. Each order needs 1-5 capacity
// units and pays at most 8-28 points (its price ceiling). Each bot starts
// a playing with 24 capacity units. On every order both bots see the
// order size, the ceiling and their own remaining capacity, and submit
// one hidden integer bid or pass. A bid is valid only above the bot's
// cost (3 points per capacity unit), not above the ceiling, and only
// with enough capacity left. The lowest valid bid wins the order; on
// equal bids the fixed seat priority decides (seat 0 wins ties). The
// winner spends the capacity and earns its bid minus its cost. The same
// order sequence is then played again with the seats swapped, so each
// bot holds the tie priority once. Higher total score wins the duel.
//
// Everything here is deterministic: the order sequence comes from the
// seed alone, and every built-in bot is a pure function of the visible
// state it is handed. Same seed + same two bots = same duel log, byte
// for byte, which is what the log hash on the replay screen proves.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 0; // seat 0 wins equal bids, in both playings

// --- seeded randomness -------------------------------------------------
// mulberry32: a tiny, well-known 32-bit PRNG. Seeds may be typed as text
// ("finals-2026") or numbers; both fold into one 32-bit state.
export function seedToState(seed) {
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(state) {
  let a = state >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A stateless draw for bots that want seeded randomness: the value depends
// only on (seed, bot, playing, order), never on how often it was called,
// so replays and version comparisons stay exact.
export function seededDraw(seed, botId, playing, orderIndex) {
  const rng = mulberry32(seedToState(`${seed}|${botId}|${playing}|${orderIndex}`));
  return rng();
}

// --- orders -------------------------------------------------------------
export function createOrderSequence(seed) {
  const rng = mulberry32(seedToState(`orders|${seed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(rng() * 5); // 1..5 capacity units
    const ceiling = 8 + Math.floor(rng() * 21); // 8..28 points
    orders.push({ index: i, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// --- one playing of the sequence ---------------------------------------
// seats[0] and seats[1] are bot objects ({ id, name, bid(state) }).
// Returns the per-order records plus each seat's score and capacity left.
export function runPlaying(seed, orders, seats, playing) {
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const history = [[], []]; // per seat, from that seat's point of view
  const records = [];

  for (const order of orders) {
    const bids = seats.map((bot, seat) => {
      const state = {
        seed,
        playing,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        capacityLeft: capacity[seat],
        score: score[seat],
        history: history[seat],
      };
      const raw = bot.bid(state);
      return normaliseBid(raw, order, capacity[seat]);
    });

    const winner = decideWinner(bids);
    let profit = 0;
    if (winner !== null) {
      profit = bids[winner] - order.cost;
      capacity[winner] -= order.size;
      score[winner] += profit;
    }

    const record = {
      playing,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids: [bids[0], bids[1]], // null = pass (or an invalid bid, treated as pass)
      winner, // seat number, or null when nobody bid validly
      profit,
      capacityAfter: [capacity[0], capacity[1]],
      scoreAfter: [score[0], score[1]],
    };
    records.push(record);

    for (let seat = 0; seat < 2; seat++) {
      history[seat].push({
        index: order.index,
        size: order.size,
        ceiling: order.ceiling,
        myBid: bids[seat],
        opponentBid: bids[1 - seat],
        iWon: winner === seat,
        profit: winner === seat ? profit : 0,
      });
    }
  }
  return { records, score, capacityLeft: capacity };
}

// A bot returns an integer bid or null to pass. Anything else - a bid at
// or below cost, above the ceiling, or beyond the capacity left - is not
// a valid bid and counts as a pass, exactly as the rules state.
export function normaliseBid(raw, order, capacityLeft) {
  if (raw === null || raw === undefined) return null;
  if (!Number.isInteger(raw)) return null;
  if (raw <= order.cost || raw > order.ceiling) return null;
  if (capacityLeft < order.size) return null;
  return raw;
}

export function decideWinner(bids) {
  const [a, b] = bids;
  if (a === null && b === null) return null;
  if (a === null) return 1;
  if (b === null) return 0;
  if (a < b) return 0;
  if (b < a) return 1;
  return TIE_PRIORITY_SEAT; // equal bids: fixed seat priority
}

// --- the full duel: two playings, seats swapped -------------------------
// botA holds seat 0 in playing 1 and seat 1 in playing 2; botB the reverse.
export function runDuel(seed, botA, botB) {
  const orders = createOrderSequence(seed);
  const first = runPlaying(seed, orders, [botA, botB], 1);
  const second = runPlaying(seed, orders, [botB, botA], 2);

  // Re-express every record from botA/botB's point of view so screens and
  // exports never have to think about seats.
  const log = [];
  for (const r of first.records) log.push(fromBotView(r, botA, botB, false));
  for (const r of second.records) log.push(fromBotView(r, botA, botB, true));

  const totalA = first.score[0] + second.score[1];
  const totalB = first.score[1] + second.score[0];
  const duel = {
    format: 'botarena-duel/1',
    seed: String(seed),
    botA: botA.id,
    botB: botB.id,
    orders,
    log,
    totals: { a: totalA, b: totalB },
    winner: totalA > totalB ? 'a' : totalB > totalA ? 'b' : 'draw',
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

function fromBotView(record, botA, botB, swapped) {
  const seatOfA = swapped ? 1 : 0;
  const seatOfB = 1 - seatOfA;
  return {
    playing: record.playing,
    index: record.index,
    size: record.size,
    ceiling: record.ceiling,
    cost: record.cost,
    bidA: record.bids[seatOfA],
    bidB: record.bids[seatOfB],
    winner:
      record.winner === null ? null : record.winner === seatOfA ? 'a' : 'b',
    profit: record.profit,
    capacityAfter: {
      a: record.capacityAfter[seatOfA],
      b: record.capacityAfter[seatOfB],
    },
    scoreAfter: {
      a: record.scoreAfter[seatOfA],
      b: record.scoreAfter[seatOfB],
    },
  };
}

// --- log hash -------------------------------------------------------------
// cyrb53 over the canonical JSON of the log: short enough to print on a
// screenshot, stable across runs and machines (no Date, no Math.random).
export function hashDuelLog(duel) {
  const canonical = JSON.stringify({
    seed: duel.seed,
    botA: duel.botA,
    botB: duel.botB,
    log: duel.log.map((r) => [
      r.playing, r.index, r.size, r.ceiling, r.bidA, r.bidB, r.winner,
      r.profit, r.capacityAfter.a, r.capacityAfter.b,
    ]),
    totals: duel.totals,
  });
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  return hex.slice(0, 12);
}

// --- why an order was won or lost ---------------------------------------
// One plain sentence per order, from the record alone. The replay screen
// shows this under the order card; the version comparison reuses it.
export function explainOrder(record, nameA, nameB) {
  const { bidA, bidB, cost, ceiling, size } = record;
  const maxProfit = ceiling - cost;
  if (bidA === null && bidB === null) {
    if (maxProfit < 1) {
      return `Nobody could profit: cost ${cost} meets the ceiling ${ceiling}, so both passed and the order went unfilled.`;
    }
    return `Both bots passed, so the order went unfilled even though up to ${maxProfit} points of profit were on the table.`;
  }
  if (bidA === null || bidB === null) {
    const winnerName = record.winner === 'a' ? nameA : nameB;
    const loserName = record.winner === 'a' ? nameB : nameA;
    const winningBid = record.winner === 'a' ? bidA : bidB;
    return `${loserName} passed, so ${winnerName} took it unopposed at ${winningBid} and banked ${record.profit} points for ${size} capacity.`;
  }
  if (bidA === bidB) {
    const winnerName = record.winner === 'a' ? nameA : nameB;
    return `Equal bids at ${bidA}: the fixed seat priority (seat 0) gave the order to ${winnerName}, who banked ${record.profit} points.`;
  }
  const winnerName = record.winner === 'a' ? nameA : nameB;
  const loserName = record.winner === 'a' ? nameB : nameA;
  const winningBid = Math.min(bidA, bidB);
  const losingBid = Math.max(bidA, bidB);
  const margin = losingBid - winningBid;
  return `${winnerName} undercut ${loserName} ${winningBid} to ${losingBid} (by ${margin}) and banked ${record.profit} points; bidding 1 lower would still have won for 1 point less.`;
}
