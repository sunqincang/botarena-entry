// League table and version comparison, built on the duel engine.
//
// Leaderboard: a round-robin of every built-in bot - each pair meets in
// both seat orders, over a fixed set of seeds so the table is stable and
// reproducible. League points are 3 per duel won, 1 per draw.
//
// Version comparison: bot version X and version Y each face the same
// three opponents on the same seeds. Because the engine is deterministic,
// any difference is caused by the version change alone, and the orders
// where the result changed can be listed one by one.

import { runDuel } from './duel-engine.js';

export const LEAGUE_SEEDS = [
  'league-01', 'league-02', 'league-03', 'league-04', 'league-05',
  'league-06', 'league-07', 'league-08', 'league-09', 'league-10',
];

export function roundRobinLeaderboard(bots, seeds = LEAGUE_SEEDS) {
  const rows = new Map(
    bots.map((bot) => [
      bot.id,
      {
        bot,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        leaguePoints: 0,
        totalScore: 0,
        totalConceded: 0,
      },
    ]),
  );

  for (let i = 0; i < bots.length; i++) {
    for (let j = 0; j < bots.length; j++) {
      if (i === j) continue; // both seat orders: (A,B) and (B,A) both run
      const a = bots[i];
      const b = bots[j];
      for (const seed of seeds) {
        const duel = runDuel(seed, a, b);
        const rowA = rows.get(a.id);
        const rowB = rows.get(b.id);
        rowA.played++;
        rowB.played++;
        rowA.totalScore += duel.totals.a;
        rowA.totalConceded += duel.totals.b;
        rowB.totalScore += duel.totals.b;
        rowB.totalConceded += duel.totals.a;
        if (duel.winner === 'a') {
          rowA.wins++; rowA.leaguePoints += 3; rowB.losses++;
        } else if (duel.winner === 'b') {
          rowB.wins++; rowB.leaguePoints += 3; rowA.losses++;
        } else {
          rowA.draws++; rowB.draws++;
          rowA.leaguePoints += 1; rowB.leaguePoints += 1;
        }
      }
    }
  }

  // Every ordered pair met on every seed, so each bot has played
  // (bots - 1) x 2 seat orders x seeds duels.
  const table = [...rows.values()].map((row) => ({
    ...row,
    averageScore: row.totalScore / row.played,
    averageConceded: row.totalConceded / row.played,
  }));
  table.sort(
    (x, y) =>
      y.leaguePoints - x.leaguePoints ||
      y.averageScore - x.averageScore ||
      x.bot.name.localeCompare(y.bot.name),
  );
  return table;
}

// --- version comparison ---------------------------------------------------

export const COMPARISON_SEEDS = ['compare-01', 'compare-02', 'compare-03', 'compare-04'];

export function compareBotVersions(versionX, versionY, opponents, seeds = COMPARISON_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  let summaryX = freshSummary();
  let summaryY = freshSummary();

  for (const opponent of opponents) {
    const row = {
      opponent,
      x: freshSummary(),
      y: freshSummary(),
      changed: 0,
    };
    for (const seed of seeds) {
      const duelX = runDuel(seed, versionX.bot, opponent);
      const duelY = runDuel(seed, versionY.bot, opponent);
      tally(row.x, duelX);
      tally(row.y, duelY);
      tally(summaryX, duelX);
      tally(summaryY, duelY);

      // Walk both logs in lockstep: same seed, same opponent, so the
      // order sequence is identical and only the version's bids differ.
      for (let k = 0; k < duelX.log.length; k++) {
        const rx = duelX.log[k];
        const ry = duelY.log[k];
        const outcomeX = outcomeOf(rx);
        const outcomeY = outcomeOf(ry);
        if (outcomeX !== outcomeY || rx.profit !== ry.profit) {
          row.changed++;
          changedOrders.push({
            opponent: opponent.name,
            seed,
            playing: rx.playing,
            index: rx.index,
            size: rx.size,
            ceiling: rx.ceiling,
            xBid: rx.bidA,
            yBid: ry.bidA,
            opponentBidX: rx.bidB,
            opponentBidY: ry.bidB,
            xResult: describeOutcome(rx, versionX.bot.name, opponent.name),
            yResult: describeOutcome(ry, versionY.bot.name, opponent.name),
          });
        }
      }
    }
    perOpponent.push(row);
  }

  return { versionX, versionY, opponents, seeds, perOpponent, summaryX, summaryY, changedOrders };
}

function freshSummary() {
  return { played: 0, wins: 0, draws: 0, losses: 0, totalScore: 0, totalConceded: 0 };
}

function tally(summary, duel) {
  summary.played++;
  summary.totalScore += duel.totals.a;
  summary.totalConceded += duel.totals.b;
  if (duel.winner === 'a') summary.wins++;
  else if (duel.winner === 'b') summary.losses++;
  else summary.draws++;
}

function outcomeOf(record) {
  if (record.winner === null) return 'unfilled';
  return record.winner === 'a' ? 'version-won' : 'opponent-won';
}

function describeOutcome(record, versionName, opponentName) {
  if (record.winner === null) return 'unfilled';
  if (record.winner === 'a') return `${versionName} +${record.profit}`;
  return `${opponentName} +${record.profit}`;
}
