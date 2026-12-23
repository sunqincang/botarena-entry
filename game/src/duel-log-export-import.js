// Duel log export and import: the full record of a duel as JSON.
//
// Export produces one self-describing JSON document - seed, both bots,
// the order sequence, every order's bids and outcome, the totals and the
// log hash. Import parses such a document back, re-runs the duel from its
// seed with the named built-in bots, and verifies that the re-run matches
// the imported log hash. A log that verifies can be opened in the replay
// screen; a log that does not is reported, never silently trusted.

import { runDuel, hashDuelLog } from './duel-engine.js';
import { botById } from './built-in-bots.js';

export function exportDuelLogJson(duel) {
  return JSON.stringify(
    {
      format: duel.format,
      seed: duel.seed,
      botA: duel.botA,
      botB: duel.botB,
      orders: duel.orders,
      log: duel.log,
      totals: duel.totals,
      winner: duel.winner,
      hash: duel.hash,
    },
    null,
    2,
  );
}

export function importDuelLogJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Not valid JSON: ${err.message}` };
  }
  const problem = validateDuelLogShape(parsed);
  if (problem) return { ok: false, error: problem };

  // Re-run from the seed: determinism means the fresh log must match the
  // imported one exactly. This catches hand-edited logs and logs from a
  // different rules version alike.
  const rerun = runDuel(parsed.seed, botById(parsed.botA), botById(parsed.botB));
  const importedHash = hashDuelLog(parsed);
  const verified =
    importedHash === parsed.hash && rerun.hash === parsed.hash;
  return {
    ok: true,
    verified,
    duel: rerun,
    importedHash,
    rerunHash: rerun.hash,
    note: verified
      ? `Verified: re-running seed "${parsed.seed}" reproduces log hash ${parsed.hash} exactly.`
      : `Hash mismatch: the file claims ${parsed.hash}, its own contents hash to ${importedHash}, and re-running the seed gives ${rerun.hash}. The replay shows the re-run.`,
  };
}

function validateDuelLogShape(value) {
  if (!value || typeof value !== 'object') return 'The log is not a JSON object.';
  if (value.format !== 'botarena-duel/1') {
    return `Unknown format "${value.format}"; expected "botarena-duel/1".`;
  }
  if (typeof value.seed !== 'string') return 'The log has no seed string.';
  if (typeof value.botA !== 'string' || typeof value.botB !== 'string') {
    return 'The log does not name both bots.';
  }
  if (!Array.isArray(value.orders) || value.orders.length !== 30) {
    return 'The log must contain exactly 30 orders.';
  }
  if (!Array.isArray(value.log) || value.log.length !== 60) {
    return 'The log must contain 60 order records (30 orders x 2 playings).';
  }
  if (!value.totals || typeof value.totals.a !== 'number' || typeof value.totals.b !== 'number') {
    return 'The log has no numeric totals.';
  }
  if (typeof value.hash !== 'string') return 'The log has no hash.';
  return null;
}
