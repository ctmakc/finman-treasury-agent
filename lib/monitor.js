// Watchlist monitor: re-runs the agent on a schedule, records each snapshot and
// turns any change in a policy check into an event (optionally sent to Telegram).

const fs = require('fs');
const path = require('path');
const { analyze } = require('./agent');

const FILE = process.env.STORE_FILE || path.join(__dirname, '..', 'data', 'store.json');
const MAX_WATCH = Number(process.env.MAX_WATCH || 25);
const KEEP_SNAPSHOTS = 96;

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { watches: [], events: [] }; }
}
let db = load();
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}

function list() {
  return {
    watches: db.watches.map((w) => ({ ...w, snapshots: w.snapshots.slice(-48) })),
    events: db.events.slice(-60).reverse(),
  };
}

function add(address, label, policy) {
  const existing = db.watches.find((w) => w.address === address);
  if (existing) { existing.policy = policy; existing.label = label || existing.label; save(); return existing; }
  if (db.watches.length >= MAX_WATCH) throw Object.assign(new Error('Watchlist is full on this demo server'), { status: 429 });
  const w = { address, label: (label || '').slice(0, 60) || address.slice(0, 4) + '…' + address.slice(-4), policy, addedAt: new Date().toISOString(), snapshots: [], lastChecks: {} };
  db.watches.push(w);
  save();
  return w;
}

async function notify(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN; const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
  } catch { /* best effort */ }
}

async function checkOne(w) {
  const r = await analyze(w.address, w.policy, { withMemo: false });
  w.snapshots.push({ at: r.generatedAt, total: r.totals.total, stableUsd: r.totals.stableUsd, runway: r.totals.runway, stressRunway: r.totals.stressRunway,
    verdict: r.proposal?.verdict || 'none' });
  if (w.snapshots.length > KEEP_SNAPSHOTS) w.snapshots.splice(0, w.snapshots.length - KEEP_SNAPSHOTS);
  const now = {};
  for (const c of r.checks) now[c.key] = c.status;
  const first = Object.keys(w.lastChecks).length === 0;
  for (const c of r.checks) {
    const before = w.lastChecks[c.key];
    if (first ? (c.status === 'breach' || c.status === 'warn') : before !== c.status) {
      const ev = { at: r.generatedAt, address: w.address, label: w.label, check: c.title, from: first ? 'new' : before || 'new', to: c.status, detail: c.detail };
      db.events.push(ev);
      if (!first) await notify(`Finman Treasury Agent · ${w.label}\n${c.title}: ${ev.from} → ${c.status}\n${c.detail}`);
    }
  }
  w.lastChecks = now;
  w.lastRun = r.generatedAt;
  w.lastError = null;
  if (db.events.length > 500) db.events.splice(0, db.events.length - 500);
  return r;
}

let running = false;
async function runAll() {
  if (running) return;
  running = true;
  try {
    for (const w of db.watches) {
      try { await checkOne(w); } catch (e) { w.lastError = e.message; }
      save();
    }
  } finally { running = false; }
}

function start() {
  const minutes = Number(process.env.MONITOR_MINUTES || 30);
  for (const s of (process.env.SEED_WATCH || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [address, label, burn] = s.split('|');
    if (!db.watches.find((w) => w.address === address)) add(address, label, { monthlyBurnUsd: Number(burn) || 10000 });
  }
  setTimeout(runAll, 5_000);
  setInterval(runAll, minutes * 60_000);
}

module.exports = { start, list, add, runAll, checkOne };
