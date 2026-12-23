// The bot interface, and the six built-in bots that ship with BotArena.
//
// A bot is a plain object with an id, a name, a one-line character note
// and a bid function:
//
//   {
//     id: 'my-bot',
//     name: 'My Bot',
//     character: 'What it tries to do, in one line.',
//     bid(state) { return 12; }        // integer bid, or null to pass
//   }
//
// On every order the engine calls bid(state) with everything the bot is
// allowed to see - and nothing it is not:
//
//   state.seed          the duel seed (string)
//   state.playing       1 or 2 (the sequence is played twice, seats swapped)
//   state.orderIndex    0..29
//   state.ordersLeft    orders remaining including this one
//   state.size          capacity units this order needs (1..5)
//   state.ceiling       price ceiling in points (8..28)
//   state.cost          your cost: 3 points per capacity unit
//   state.capacityLeft  your remaining capacity (starts at 24 per playing)
//   state.score         your running score in this playing
//   state.history       past orders from your seat: { index, size, ceiling,
//                       myBid, opponentBid, iWon, profit } - bids are
//                       revealed after each order, so reading the opponent
//                       is fair game; the current hidden bid is not.
//
// Return an integer strictly above state.cost and at most state.ceiling,
// or null to pass. An invalid return counts as a pass. Bots must be
// deterministic: no Math.random, no Date. If a bot wants randomness it
// derives it from the seed with seededDraw() from duel-engine.js, the way
// Zufall-fix does below. To add your own bot, write one object like these
// and push it into BUILT_IN_BOTS; every screen picks it up automatically.

import { seededDraw } from './duel-engine.js';

// Shared guard rails: never bid on an order that cannot profit or that
// the remaining capacity cannot serve.
function playable(state) {
  return state.capacityLeft >= state.size && state.ceiling > state.cost;
}

// Bid cost + a share of the profit on the table, clamped to a legal bid.
function marginBid(state, share) {
  const maxProfit = state.ceiling - state.cost;
  const profit = Math.max(1, Math.round(maxProfit * share));
  return Math.min(state.ceiling, state.cost + profit);
}

// Sprint: bids low to win volume - a flat 1.2 points of profit per
// capacity unit, whatever the ceiling says. It wins the most orders in
// the arena and banks the least per win, and it often runs dry before
// the rich late orders arrive: the volume trap, kept on purpose.
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  character: 'Bids low, wins volume, burns capacity early.',
  bid(state) {
    if (!playable(state)) return null;
    if ((state.ceiling - state.cost) / state.size < 1) return null;
    return Math.min(state.ceiling, state.cost + Math.ceil(state.size * 1.2));
  },
};

// Marge: bids for margin. It only contests orders where the ceiling
// leaves real profit, and asks for most of it. Quiet for long stretches,
// then banks the single biggest profits in the arena.
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  character: 'Holds out for margin; few wins, big profits.',
  bid(state) {
    if (!playable(state)) return null;
    const profitPerUnit = (state.ceiling - state.cost) / state.size;
    if (profitPerUnit < 1.6) return null; // not worth the capacity
    return marginBid(state, 0.72);
  },
};

// Taktik: adapts to remaining capacity and orders left. Capacity is the
// scarce resource (24 units against ~90 units of demand), so Taktik
// prices each unit: when capacity is plentiful relative to the orders
// left it bids keenly, when capacity is scarce it demands more profit
// per unit and lets poor orders go.
export function makeTaktikBot(id, name, tuning) {
  return {
    id,
    name,
    character: 'Prices capacity against the orders left; adapts every round.',
    bid(state) {
      if (!playable(state)) return null;
      const { basePerUnit, scarcityWeight, lateRelief } = tuning;
      // Expected remaining demand if it won everything: ~3 units/order.
      const demandLeft = state.ordersLeft * 3;
      const scarcity = Math.min(1, demandLeft / Math.max(1, state.capacityLeft * 2));
      let wantPerUnit = basePerUnit + scarcityWeight * scarcity;
      // Late in the playing, unspent capacity is worthless: relax.
      if (state.ordersLeft <= 6) wantPerUnit *= lateRelief;
      const maxProfit = state.ceiling - state.cost;
      const wantProfit = Math.ceil(wantPerUnit * state.size);
      if (wantProfit > maxProfit) {
        // Even the ceiling cannot pay the going rate: only take it if
        // capacity would otherwise go to waste.
        if (state.ordersLeft > 4) return null;
        return state.ceiling;
      }
      return state.cost + Math.max(1, wantProfit);
    },
  };
}

export const taktikBot = makeTaktikBot('taktik', 'Taktik', {
  basePerUnit: 0.7,
  scarcityWeight: 1.5,
  lateRelief: 0.45,
});

// Zufall-fix: seeded pseudo-random. "Fix" because the randomness is
// pinned to the duel seed - replay the seed and Zufall-fix makes exactly
// the same choices, which is what makes its losses debuggable.
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  character: 'Seeded pseudo-random bids; same seed, same choices.',
  bid(state) {
    if (!playable(state)) return null;
    const draw = seededDraw(state.seed, 'zufall-fix', state.playing, state.orderIndex);
    if (draw < 0.1) return null; // sometimes just sits one out
    // Random profit per capacity unit, 0.4 to 2.6 points.
    const perUnit = 0.4 + draw * 2.2;
    return Math.min(
      state.ceiling,
      state.cost + Math.max(1, Math.ceil(state.size * perUnit)),
    );
  },
};

// Hort: the hoarder. Passes almost everything early, guarding its 24
// units for the back half, then spends freely once the opponent is dry.
// Devastating when the rich orders come late, helpless when they come
// early - the mirror image of Sprint.
export const hortBot = {
  id: 'hort',
  name: 'Hort',
  character: 'Hoards capacity early, harvests the late orders.',
  bid(state) {
    if (!playable(state)) return null;
    const profitPerUnit = (state.ceiling - state.cost) / state.size;
    if (state.ordersLeft > 14) {
      // Early: only an exceptional order breaks the hoard.
      if (profitPerUnit < 3.4) return null;
      return marginBid(state, 0.55);
    }
    if (state.ordersLeft > 7) {
      if (profitPerUnit < 1.8) return null;
      return marginBid(state, 0.4);
    }
    // Endgame: capacity left over is profit thrown away.
    return marginBid(state, 0.22);
  },
};

// Spiegel: the mirror. It reads the revealed bids in its history and
// bids one point under whatever the opponent bid last time, bounded by
// its own floor. Against a steady bidder it shaves every order; against
// a random one it chases noise.
export const spiegelBot = {
  id: 'spiegel',
  name: 'Spiegel',
  character: 'Mirrors the opponent: bids one under their last bid.',
  bid(state) {
    if (!playable(state)) return null;
    const floor = state.cost + Math.max(1, Math.ceil(state.size * 0.8));
    const last = state.history[state.history.length - 1];
    if (!last || last.opponentBid === null) {
      // No read yet (or the opponent passed): ask a healthy margin.
      return Math.max(floor, marginBid(state, 0.5));
    }
    const mirrored = last.opponentBid - 1;
    if (mirrored < floor) {
      // Undercutting would leave too little; take the floor or pass on
      // poor orders.
      const profitPerUnit = (state.ceiling - state.cost) / state.size;
      if (profitPerUnit < 1.2) return null;
      return Math.min(state.ceiling, floor);
    }
    return Math.min(state.ceiling, mirrored);
  },
};

export const BUILT_IN_BOTS = [
  sprintBot,
  margeBot,
  taktikBot,
  zufallFixBot,
  hortBot,
  spiegelBot,
];

export function botById(id) {
  return BUILT_IN_BOTS.find((bot) => bot.id === id) || BUILT_IN_BOTS[0];
}

// --- versions, for the version-comparison screen -------------------------
// Two tunings of the same idea, so a developer can see what a parameter
// change actually did, order by order, against identical opponents.
export const BOT_VERSIONS = [
  {
    id: 'taktik-v1',
    label: 'Taktik v1 (patient)',
    bot: makeTaktikBot('taktik-v1', 'Taktik v1', {
      basePerUnit: 1.0,
      scarcityWeight: 1.9,
      lateRelief: 0.6,
    }),
  },
  {
    id: 'taktik-v2',
    label: 'Taktik v2 (keen)',
    bot: makeTaktikBot('taktik-v2', 'Taktik v2', {
      basePerUnit: 0.45,
      scarcityWeight: 1.1,
      lateRelief: 0.3,
    }),
  },
  {
    id: 'marge-v1',
    label: 'Marge v1 (greedy)',
    bot: {
      id: 'marge-v1',
      name: 'Marge v1',
      character: 'Asks for 85% of the profit on the table.',
      bid(state) {
        if (!playable(state)) return null;
        if ((state.ceiling - state.cost) / state.size < 2.0) return null;
        return marginBid(state, 0.85);
      },
    },
  },
  {
    id: 'marge-v2',
    label: 'Marge v2 (softer)',
    bot: {
      id: 'marge-v2',
      name: 'Marge v2',
      character: 'Asks for 55% of the profit; contests more orders.',
      bid(state) {
        if (!playable(state)) return null;
        if ((state.ceiling - state.cost) / state.size < 1.1) return null;
        return marginBid(state, 0.55);
      },
    },
  },
  {
    id: 'sprint-v1',
    label: 'Sprint v1 (flat-out)',
    bot: {
      id: 'sprint-v1',
      name: 'Sprint v1',
      character: 'Minimum legal profit on every order it can serve.',
      bid(state) {
        if (!playable(state)) return null;
        return state.cost + 1;
      },
    },
  },
  {
    id: 'sprint-v2',
    label: 'Sprint v2 (paced)',
    bot: {
      id: 'sprint-v2',
      name: 'Sprint v2',
      character: 'Still keen, but skips the worst profit-per-unit orders.',
      bid(state) {
        if (!playable(state)) return null;
        if ((state.ceiling - state.cost) / state.size < 0.9) return null;
        return marginBid(state, 0.3);
      },
    },
  },
];

export function versionById(id) {
  return BOT_VERSIONS.find((v) => v.id === id) || BOT_VERSIONS[0];
}
