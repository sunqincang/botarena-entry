# BotArena - replayable duels for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sunqincang/botarena-entry/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sunqincang/botarena-entry/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app in which autonomous bot strategies
compete in replayable duels. Watch a duel order by order, replay a loss
move by move to see why each order was won or lost, check the round-robin
league table, and compare two versions of your own bot on identical tasks.

## Open the app

The app is static files with no build step and no network requests.
Either open `game/index.html` directly in a desktop browser, or serve the
folder with any static server:

```sh
cd game
python3 -m http.server 8080
# then open http://localhost:8080
```

## The discipline: sealed-bid delivery orders

- A duel has exactly 30 delivery orders. Each order needs 1 to 5 capacity
  units and pays at most 8 to 28 points (its price ceiling).
- Each bot starts each playing with 24 capacity units.
- On every order both bots see the order size, the ceiling and their own
  remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only above the bot's cost (3 points per capacity unit),
  not above the ceiling, and with enough capacity left.
- The lowest valid bid wins the order. On equal bids the fixed seat
  priority decides: seat 0 wins ties, in both playings.
- The winner spends the capacity and earns its bid minus its cost.
- The same order sequence is played twice with the seats swapped, so each
  bot holds the tie priority once. Higher total score wins; equal totals
  are a draw. An order nobody bids on goes unfilled.

Everything is deterministic: the order sequence comes from the seed alone
and every built-in bot is a pure function of the visible state. The same
seed and the same two bots always produce exactly the same duel log, and
the replay screen shows the seed and the log's short hash so anyone can
verify it.

## Screens

1. **Arena / live duel** - choose bot A, bot B and a seed; play the duel
   order by order with both bids, the winner, capacity left and running
   score visible; play, pause, step forward and back, or click any order
   on the timeline to jump there.
2. **Replay** - open any finished duel from its seed and step through
   every order, with a plain-language explanation of why each order was
   won or lost. Seed and log hash are shown large.
3. **Leaderboard** - round-robin of all built-in bots (each pair, both
   seat orders, ten fixed seeds) with wins, draws, losses, league points
   (3 per win, 1 per draw) and average score.
4. **Version comparison** - run bot version X and version Y against the
   same three opponents on the same seeds, see the difference, and list
   every order where the result changed.
5. **Developer page** - the bot interface, how to add a bot, and JSON
   export/import of a full duel log. Import re-runs the seed and verifies
   the log hash before trusting the file.

## Built-in bots

Six deterministic reference bots ship with the app:

- **Sprint** - bids low (a flat profit per capacity unit) to win volume;
  wins the most orders, banks the least per win, runs dry early.
- **Marge** - bids for margin; only contests orders with real profit and
  asks for most of it.
- **Taktik** - adapts to remaining capacity and orders left, pricing each
  capacity unit against the demand still to come.
- **Zufall-fix** - seeded pseudo-random; the randomness is pinned to the
  duel seed, so replays reproduce its choices exactly.
- **Hort** - hoards capacity early and harvests the late orders.
- **Spiegel** - mirrors the opponent, bidding one point under their last
  revealed bid.

## The bot interface

A bot is a JavaScript object with a `bid(state)` function. It receives
everything it is allowed to see - and not the opponent's hidden bid:

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  character: 'What it tries to do, in one line.',
  bid(state) {
    // state: { seed, playing, orderIndex, ordersLeft, size, ceiling,
    //          cost, capacityLeft, score, history }
    // history entries: { index, size, ceiling, myBid, opponentBid,
    //                    iWon, profit } - past bids are revealed.
    if (state.capacityLeft < state.size) return null; // pass
    if (state.ceiling <= state.cost) return null;
    const profit = Math.max(1, Math.round((state.ceiling - state.cost) * 0.4));
    return state.cost + profit; // integer bid: cost < bid <= ceiling
  },
};
```

Return an integer strictly above `state.cost` and at most
`state.ceiling`, or `null` to pass. An invalid return counts as a pass.

## Add your own bot

1. Write one bot object like the built-ins in `game/src/built-in-bots.js`.
2. Push it into `BUILT_IN_BOTS` - every screen picks it up automatically.
3. Keep it deterministic: no `Math.random`, no `Date`. If it wants
   randomness, derive it from the seed with `seededDraw()` from
   `game/src/duel-engine.js`, the way Zufall-fix does.
4. Tune it against its previous version on the Version comparison screen.

## Source layout

- `game/index.html` - the five screens.
- `game/src/duel-engine.js` - seeded orders, the duel rules, log hash,
  per-order explanations.
- `game/src/built-in-bots.js` - the bot interface and the six built-ins,
  plus the versioned bots used for comparison.
- `game/src/league-and-versions.js` - round-robin leaderboard and the
  version-comparison diff.
- `game/src/duel-log-export-import.js` - duel log JSON export, import and
  hash verification.
- `game/src/app.js`, `game/src/arena.css` - the screens and styling.
- `main.ts` - the entry program (Node 22): copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json`.

## License

MIT - see [LICENSE](LICENSE).
