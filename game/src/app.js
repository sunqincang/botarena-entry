// BotArena screens: arena (live duel), replay, leaderboard, version
// comparison and the developer page. All five are views over the same
// deterministic engine - the arena plays a duel the engine has already
// settled, the replay steps through its log, and the league and version
// screens aggregate whole batches of duels.

import { runDuel, explainOrder, START_CAPACITY } from './duel-engine.js';
import { BUILT_IN_BOTS, BOT_VERSIONS, botById, versionById } from './built-in-bots.js';
import { roundRobinLeaderboard, compareBotVersions, LEAGUE_SEEDS } from './league-and-versions.js';
import { exportDuelLogJson, importDuelLogJson } from './duel-log-export-import.js';

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

// --- screen tabs ----------------------------------------------------------
for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => showScreen(tab.dataset.screen));
}
function showScreen(name) {
  for (const tab of document.querySelectorAll('.tab')) {
    tab.classList.toggle('active', tab.dataset.screen === name);
  }
  for (const section of document.querySelectorAll('.screen')) {
    section.classList.toggle('active', section.id === `screen-${name}`);
  }
  if (name !== 'arena') stopArenaPlayback();
}

// --- shared duel stage ------------------------------------------------------
// One renderer for the arena and the replay: given a settled duel and how
// many of its 60 order records are revealed, draw both corners, the order
// card with its explanation, and the 60-cell timeline.
function cumulativeScores(duel, revealed) {
  let a = 0;
  let b = 0;
  for (let i = 0; i < revealed; i++) {
    const r = duel.log[i];
    if (r.winner === 'a') a += r.profit;
    else if (r.winner === 'b') b += r.profit;
  }
  return { a, b };
}

function capacityCells(left, spentNow) {
  let cells = '';
  for (let i = 0; i < START_CAPACITY; i++) {
    const full = i < left;
    const spent = spentNow > 0 && i >= left && i < left + spentNow;
    cells += `<span class="cap-cell${full ? ' full' : ''}${spent ? ' spent-now' : ''}"></span>`;
  }
  return cells;
}

function cornerHtml(side, bot, score, playingScore, capacityLeft, spentNow, bid, record) {
  const won = record && record.winner === side;
  let bidHtml;
  if (!record) {
    bidHtml = '<div class="bid sealed">&#9679;&#9679;&#9679;</div><div class="lost-note">sealed bid</div>';
  } else if (bid === null) {
    bidHtml = '<div class="bid pass">PASS</div>';
  } else {
    bidHtml = `<div class="bid">${bid}</div>`;
  }
  const stamp = won
    ? `<span class="won-stamp">WINS ORDER +${record.profit}</span>`
    : record && record.winner !== null
      ? '<div class="lost-note">outbid - lowest valid bid wins</div>'
      : '';
  return `
  <div class="card corner ${side}${won ? ' won' : ''}">
    <div class="seat">${side === 'a' ? 'Cyan corner' : 'Orange corner'}</div>
    <div class="bot-name">${esc(bot.name)}</div>
    <div class="character">${esc(bot.character)}</div>
    <div class="score-row"><div class="score">${score}</div><div class="score-label">duel<br>score</div></div>
    <div class="playing-score">this playing: ${playingScore} pts</div>
    <div class="capacity">
      <div class="cap-head"><span>Capacity left</span><span class="cap-num">${capacityLeft} / ${START_CAPACITY}</span></div>
      <div class="cap-bar">${capacityCells(capacityLeft, spentNow)}</div>
    </div>
    <div class="bid-reveal">
      <div class="bid-label">${record ? `Bid on order #${record.index + 1}` : 'Next bid'}</div>
      ${bidHtml}${stamp}
    </div>
  </div>`;
}

function renderDuelStage(container, duel, revealed, options = {}) {
  const botA = botById(duel.botA);
  const botB = botById(duel.botB);
  const record = revealed > 0 ? duel.log[revealed - 1] : null;
  const next = revealed < duel.log.length ? duel.log[revealed] : null;
  const shown = record || next;
  const scores = cumulativeScores(duel, revealed);
  const finished = revealed >= duel.log.length;

  const capA = record ? record.capacityAfter.a : START_CAPACITY;
  const capB = record ? record.capacityAfter.b : START_CAPACITY;
  const spentA = record && record.winner === 'a' ? record.size : 0;
  const spentB = record && record.winner === 'b' ? record.size : 0;
  const playingScoreA = record ? record.scoreAfter.a : 0;
  const playingScoreB = record ? record.scoreAfter.b : 0;

  const units = Array.from({ length: shown.size }, () => '<span class="unit-box">&#128230;</span>').join('');
  const explanation = record
    ? explainOrder(record, botA.name, botB.name)
    : 'Both bots submit a hidden bid. The lowest valid bid wins the order and banks bid minus cost.';
  const finalBanner = finished
    ? `<div class="final-banner">${duel.winner === 'draw'
        ? `Draw <span class="mono">${duel.totals.a} - ${duel.totals.b}</span>`
        : `${esc(duel.winner === 'a' ? botA.name : botB.name)} wins the duel <span class="mono">${duel.totals.a} - ${duel.totals.b}</span>`}</div>`
    : '';

  const cells = duel.log.map((r, i) => {
    // In a live duel the future stays sealed: unrevealed orders show no
    // winner colour. A replay of a finished duel may show the whole flow.
    const sealed = i >= revealed && !options.revealFuture;
    const cls = [
      'tl-cell',
      sealed ? 'none' : r.winner === 'a' ? 'a' : r.winner === 'b' ? 'b' : 'none',
      i >= revealed ? 'future' : '',
      i === revealed - 1 ? 'current' : '',
    ].join(' ');
    const gap = i === 30 ? '<span class="tl-gap">&#8646;</span>' : '';
    const title = sealed
      ? `Playing ${r.playing}, order ${r.index + 1}: sealed`
      : `Playing ${r.playing}, order ${r.index + 1}: ${r.winner ? `${r.winner === 'a' ? botA.name : botB.name} +${r.profit}` : 'unfilled'}`;
    return `${gap}<button class="${cls}" data-step="${i + 1}" title="${title}">${r.index + 1}</button>`;
  }).join('');

  container.innerHTML = `
    <div class="duel-head">
      <div class="duel-title"><strong>${esc(botA.name)}</strong> vs <strong>${esc(botB.name)}</strong>
        &middot; playing ${shown.playing} of 2 (seats ${shown.playing === 1 ? 'as drawn' : 'swapped'})
        &middot; order ${shown.index + 1} of 30 &middot; seat 0 wins ties</div>
      <div class="seed-hash${options.heroSeedHash ? ' hero' : ''}">
        <span class="k">SEED</span><span class="seed">${esc(duel.seed)}</span>
        <span class="k" style="margin-left:18px">LOG HASH</span><span class="hash">#${duel.hash}</span>
      </div>
    </div>
    <div class="stage">
      ${cornerHtml('a', botA, scores.a, playingScoreA, capA, spentA, record ? record.bidA : null, record)}
      <div class="card order-card">
        <div class="order-kicker">Delivery order</div>
        <div class="order-no">#${shown.index + 1} <span class="muted" style="font-size:16px">/ 30 &middot; playing ${shown.playing}</span></div>
        <div class="order-units">${units}</div>
        <div class="order-facts">
          <div class="fact"><div class="v">${shown.size}</div><div class="k">capacity</div></div>
          <div class="fact ceiling"><div class="v">${shown.ceiling}</div><div class="k">ceiling</div></div>
          <div class="fact"><div class="v">${shown.cost}</div><div class="k">cost</div></div>
        </div>
        <div class="muted" style="font-size:13px">Profit on the table: up to
          <strong style="color:var(--gold)">${Math.max(0, shown.ceiling - shown.cost)} pts</strong>
          &middot; valid bid: ${shown.cost + 1}-${shown.ceiling}</div>
        <div class="explain">${esc(explanation)}</div>
        ${finalBanner}
      </div>
      ${cornerHtml('b', botB, scores.b, playingScoreB, capB, spentB, record ? record.bidB : null, record)}
    </div>
    <div class="card timeline">
      <div class="tl-head"><span>Order flow - 30 orders, then seats swapped and replayed</span>
      <span>${revealed} / 60 revealed</span></div>
      <div class="tl-track">${cells}</div>
      <div class="tl-legend">
        <span><span class="dot a"></span>${esc(botA.name)} won</span>
        <span><span class="dot b"></span>${esc(botB.name)} won</span>
        <span><span class="dot none"></span>unfilled</span>
        <span>Click any order to jump there.</span>
      </div>
    </div>`;

  if (options.onJump) {
    for (const cell of container.querySelectorAll('.tl-cell')) {
      cell.addEventListener('click', () => options.onJump(Number(cell.dataset.step)));
    }
  }
}

// --- arena screen -----------------------------------------------------------
const arena = { duel: null, revealed: 0, timer: null };

function fillBotSelect(select, selectedId) {
  select.innerHTML = BUILT_IN_BOTS
    .map((bot) => `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${esc(bot.name)}</option>`)
    .join('');
}

function newArenaDuel(revealTo = 0) {
  stopArenaPlayback();
  arena.duel = runDuel($('arena-seed').value.trim() || '20261223',
    botById($('arena-bot-a').value), botById($('arena-bot-b').value));
  arena.revealed = revealTo;
  drawArena();
}
function drawArena() {
  renderDuelStage($('arena-stage'), arena.duel, arena.revealed, {
    onJump: (step) => { stopArenaPlayback(); arena.revealed = step; drawArena(); },
  });
  $('arena-play').innerHTML = arena.timer ? '&#10073;&#10073; Pause' : '&#9654; Play';
}
function stopArenaPlayback() {
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
  const btn = $('arena-play');
  if (btn) btn.innerHTML = '&#9654; Play';
}
$('arena-new').addEventListener('click', () => newArenaDuel(0));
$('arena-step').addEventListener('click', () => {
  stopArenaPlayback();
  arena.revealed = Math.min(60, arena.revealed + 1);
  drawArena();
});
$('arena-back').addEventListener('click', () => {
  stopArenaPlayback();
  arena.revealed = Math.max(0, arena.revealed - 1);
  drawArena();
});
$('arena-play').addEventListener('click', () => {
  if (arena.timer) { stopArenaPlayback(); drawArena(); return; }
  if (arena.revealed >= 60) arena.revealed = 0;
  arena.timer = setInterval(() => {
    arena.revealed = Math.min(60, arena.revealed + 1);
    if (arena.revealed >= 60) stopArenaPlayback();
    drawArena();
  }, Number($('arena-speed').value));
  drawArena();
});
$('arena-speed').addEventListener('change', () => {
  if (arena.timer) { stopArenaPlayback(); $('arena-play').click(); }
});

// --- replay screen ------------------------------------------------------------
const replay = { duel: null, revealed: 0 };
function loadReplay(revealTo = 0) {
  replay.duel = runDuel($('replay-seed').value.trim() || '20261223',
    botById($('replay-bot-a').value), botById($('replay-bot-b').value));
  replay.revealed = revealTo;
  drawReplay();
}
function drawReplay() {
  renderDuelStage($('replay-stage'), replay.duel, replay.revealed, {
    heroSeedHash: true,
    revealFuture: true,
    onJump: (step) => { replay.revealed = step; drawReplay(); },
  });
}
$('replay-load').addEventListener('click', () => loadReplay(0));
$('replay-step').addEventListener('click', () => {
  replay.revealed = Math.min(60, replay.revealed + 1);
  drawReplay();
});
$('replay-back').addEventListener('click', () => {
  replay.revealed = Math.max(0, replay.revealed - 1);
  drawReplay();
});
$('replay-end').addEventListener('click', () => {
  replay.revealed = 60;
  drawReplay();
});

// --- leaderboard ---------------------------------------------------------------
function drawLeague() {
  const table = roundRobinLeaderboard(BUILT_IN_BOTS);
  const maxPts = table[0].leaguePoints;
  $('league-note').textContent =
    `Every pair meets in both seat orders on ${LEAGUE_SEEDS.length} fixed seeds ` +
    `(${table[0].played} duels per bot). League points: 3 per win, 1 per draw. ` +
    'The table is deterministic - re-running it changes nothing.';
  $('league-table').innerHTML = `
    <table class="league">
      <thead><tr><th>Bot</th><th>Played</th><th>W - D - L</th><th>League pts</th>
      <th>Avg score</th><th>Avg conceded</th></tr></thead>
      <tbody>${table.map((row, i) => `
        <tr${i === 0 ? ' class="champion"' : ''}>
          <td><span class="rank">${i + 1}</span><span class="bot-cell-name">${esc(row.bot.name)}</span>
              <div class="bot-cell-char">${esc(row.bot.character)}</div></td>
          <td>${row.played}</td>
          <td class="wdl"><span class="w">${row.wins}W</span> <span class="d">${row.draws}D</span> <span class="l">${row.losses}L</span></td>
          <td><span class="pts">${row.leaguePoints}</span>
              <div class="pts-bar"><i style="width:${Math.round((row.leaguePoints / maxPts) * 100)}%"></i></div></td>
          <td>${row.averageScore.toFixed(1)}</td>
          <td>${row.averageConceded.toFixed(1)}</td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  $('league-cards').innerHTML = BUILT_IN_BOTS.map((bot) => `
    <div class="bot-card"><h3>${esc(bot.name)}</h3><p>${esc(bot.character)}</p></div>`).join('');
}
$('league-run').addEventListener('click', drawLeague);

// --- version comparison ---------------------------------------------------------
function fillVersionSelect(select, selectedId) {
  select.innerHTML = BOT_VERSIONS
    .map((v) => `<option value="${v.id}"${v.id === selectedId ? ' selected' : ''}>${esc(v.label)}</option>`)
    .join('');
}

function drawVersions() {
  const versionX = versionById($('version-x').value);
  const versionY = versionById($('version-y').value);
  const opponents = ['sprint', 'marge', 'zufall-fix'].map(botById);
  const result = compareBotVersions(versionX, versionY, opponents);
  const { summaryX, summaryY, changedOrders } = result;
  const scoreDelta = summaryY.totalScore - summaryX.totalScore;
  const verdict = scoreDelta === 0
    ? 'Dead level on total score - the change moved orders around without moving the bottom line.'
    : `${esc(scoreDelta > 0 ? versionY.label : versionX.label)} scores ${Math.abs(scoreDelta)} more points ` +
      `across the same ${summaryX.played} duels.`;

  const summaryBox = (version, summary, cls) => `
    <div class="card version-box ${cls}">
      <h2>${esc(version.label)}</h2>
      <div class="muted">${esc(version.bot.character)}</div>
      <div class="big">${summary.wins}W ${summary.draws}D ${summary.losses}L</div>
      <div class="muted">total score <strong style="color:var(--ink)">${summary.totalScore}</strong>
        &middot; conceded ${summary.totalConceded}
        &middot; avg ${(summary.totalScore / summary.played).toFixed(1)} per duel</div>
    </div>`;

  $('versions-result').innerHTML = `
    <div class="version-summary">
      ${summaryBox(versionX, summaryX, 'x')}
      ${summaryBox(versionY, summaryY, 'y')}
    </div>
    <p class="delta-line">${verdict}
      <strong>${changedOrders.length} orders</strong> changed result between the versions.</p>
    <div class="card panel">
      <h2>Head to head, same opponents, same seeds</h2>
      <table class="versions">
        <thead><tr><th>Opponent</th><th>${esc(versionX.label)}</th><th>${esc(versionY.label)}</th><th>Orders changed</th></tr></thead>
        <tbody>${result.perOpponent.map((row) => `
          <tr><td><span class="bot-cell-name">${esc(row.opponent.name)}</span></td>
            <td>${row.x.wins}W ${row.x.draws}D ${row.x.losses}L &middot; ${row.x.totalScore} pts</td>
            <td>${row.y.wins}W ${row.y.draws}D ${row.y.losses}L &middot; ${row.y.totalScore} pts</td>
            <td>${row.changed}</td></tr>`).join('')}
        </tbody>
      </table>
      <h3 style="margin-top:22px">Orders where the result changed</h3>
      <div class="changed-wrap">
        <table class="changed">
          <thead><tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Size / ceiling</th>
            <th>${esc(versionX.bot.name)} bid</th><th>${esc(versionY.bot.name)} bid</th>
            <th>X result</th><th>Y result</th></tr></thead>
          <tbody>${changedOrders.slice(0, 120).map((c) => `
            <tr><td class="txt">${esc(c.opponent)}</td><td>${esc(c.seed)}</td>
              <td>P${c.playing} #${c.index + 1}</td><td>${c.size} / ${c.ceiling}</td>
              <td>${c.xBid ?? 'pass'}</td><td>${c.yBid ?? 'pass'}</td>
              <td class="txt">${esc(c.xResult)}</td><td class="txt">${esc(c.yResult)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${changedOrders.length > 120 ? `<p class="muted">Showing the first 120 of ${changedOrders.length} changed orders.</p>` : ''}
    </div>`;
}
$('versions-run').addEventListener('click', drawVersions);

// --- developer page ---------------------------------------------------------------
$('dev-interface').textContent = `// A bot is an object with a bid(state) function.
// state = {
//   seed, playing (1|2), orderIndex (0..29), ordersLeft,
//   size (1..5), ceiling (8..28), cost (3 x size),
//   capacityLeft (starts at 24), score,
//   history: [{ index, size, ceiling, myBid,
//               opponentBid, iWon, profit }]
// }
// Return an integer bid: cost < bid <= ceiling,
// or null to pass. Lowest valid bid wins the order;
// seat 0 wins ties. Keep it deterministic.

export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  character: 'What it tries to do, in one line.',
  bid(state) {
    if (state.capacityLeft < state.size) return null;
    if (state.ceiling <= state.cost) return null;
    // Ask for 40% of the profit on the table:
    const profit = Math.max(1,
      Math.round((state.ceiling - state.cost) * 0.4));
    return state.cost + profit;
  },
};`;

let verifiedImport = null;
$('dev-export').addEventListener('click', () => {
  $('dev-log').value = exportDuelLogJson(arena.duel);
  setDevStatus(`Exported ${botById(arena.duel.botA).name} vs ${botById(arena.duel.botB).name}, ` +
    `seed "${arena.duel.seed}", log hash #${arena.duel.hash}.`, true);
});
$('dev-download').addEventListener('click', () => {
  const blob = new Blob([exportDuelLogJson(arena.duel)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `botarena-${arena.duel.botA}-vs-${arena.duel.botB}-${arena.duel.seed}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
});
$('dev-import').addEventListener('click', () => {
  const result = importDuelLogJson($('dev-log').value);
  if (!result.ok) {
    verifiedImport = null;
    $('dev-open-replay').disabled = true;
    setDevStatus(`Import failed: ${result.error}`, false);
    return;
  }
  verifiedImport = result.duel;
  $('dev-open-replay').disabled = false;
  setDevStatus(result.note, result.verified);
});
$('dev-open-replay').addEventListener('click', () => {
  if (!verifiedImport) return;
  $('replay-bot-a').value = verifiedImport.botA;
  $('replay-bot-b').value = verifiedImport.botB;
  $('replay-seed').value = verifiedImport.seed;
  loadReplay(60);
  showScreen('replay');
});
function setDevStatus(text, ok) {
  const el = $('dev-status');
  el.textContent = text;
  el.className = ok ? 'ok' : 'bad';
}

// --- boot, including screenshot poses ---------------------------------------------
// ?shot=arena|replay|league|versions poses a screen for the entry
// screenshots; the pose is the real app in a real state, nothing faked.
fillBotSelect($('arena-bot-a'), 'taktik');
fillBotSelect($('arena-bot-b'), 'marge');
fillBotSelect($('replay-bot-a'), 'taktik');
fillBotSelect($('replay-bot-b'), 'marge');
fillVersionSelect($('version-x'), 'taktik-v1');
fillVersionSelect($('version-y'), 'taktik-v2');

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (params.get('seed')) {
  $('arena-seed').value = params.get('seed');
  $('replay-seed').value = params.get('seed');
}
newArenaDuel(shot === 'arena' ? 42 : 0);
loadReplay(shot === 'replay' ? 42 : 0);
drawLeague();
drawVersions();
if (shot && ['arena', 'replay', 'league', 'versions', 'developer'].includes(shot)) {
  showScreen(shot);
}
window.__shotReady = true;
