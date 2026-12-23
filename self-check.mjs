// BotArena determinism self-check (Node 22, no dependencies):
//   node self-check.mjs
// Verifies the rules the app promises: same seed + same bots = same log
// hash, 30 orders played twice with seats swapped, valid bids only,
// capacity never negative, totals equal the sum of order profits, the
// league table is stable, and an exported log imports back verified.

import { runDuel, createOrderSequence } from './game/src/duel-engine.js';
import { BUILT_IN_BOTS } from './game/src/built-in-bots.js';
import { roundRobinLeaderboard } from './game/src/league-and-versions.js';
import { exportDuelLogJson, importDuelLogJson } from './game/src/duel-log-export-import.js';

let failures = 0;
function check(name, condition) {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}`);
  if (!condition) failures++;
}

const [sprint, marge, taktik, zufall, hort, spiegel] = BUILT_IN_BOTS;

for (const [a, b] of [[taktik, marge], [sprint, hort], [zufall, spiegel]]) {
  const first = runDuel('20261223', a, b);
  const second = runDuel('20261223', a, b);
  check(`${a.name} vs ${b.name}: same seed, same log hash (${first.hash})`,
    first.hash === second.hash && JSON.stringify(first.log) === JSON.stringify(second.log));
  check(`${a.name} vs ${b.name}: 60 records (30 orders x 2 playings)`,
    first.log.length === 60 && first.orders.length === 30);
  check(`${a.name} vs ${b.name}: every bid valid or pass`,
    first.log.every((r) => [r.bidA, r.bidB].every(
      (bid) => bid === null || (Number.isInteger(bid) && bid > r.cost && bid <= r.ceiling))));
  check(`${a.name} vs ${b.name}: capacity never negative`,
    first.log.every((r) => r.capacityAfter.a >= 0 && r.capacityAfter.b >= 0));
  const sumA = first.log.filter((r) => r.winner === 'a').reduce((s, r) => s + r.profit, 0);
  const sumB = first.log.filter((r) => r.winner === 'b').reduce((s, r) => s + r.profit, 0);
  check(`${a.name} vs ${b.name}: totals equal summed profits (${first.totals.a}-${first.totals.b})`,
    sumA === first.totals.a && sumB === first.totals.b);
  const imported = importDuelLogJson(exportDuelLogJson(first));
  check(`${a.name} vs ${b.name}: exported log imports back verified`,
    imported.ok && imported.verified);
}

const orders = createOrderSequence('20261223');
check('order sizes within 1..5 and ceilings within 8..28',
  orders.every((o) => o.size >= 1 && o.size <= 5 && o.ceiling >= 8 && o.ceiling <= 28));

const league1 = roundRobinLeaderboard(BUILT_IN_BOTS).map((r) => `${r.bot.id}:${r.leaguePoints}`).join(' ');
const league2 = roundRobinLeaderboard(BUILT_IN_BOTS).map((r) => `${r.bot.id}:${r.leaguePoints}`).join(' ');
check(`league table stable across runs (${league1})`, league1 === league2);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
