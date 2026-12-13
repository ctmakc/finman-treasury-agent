/* Finman Treasury Agent — front end (no framework). */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function usd(v) {
  if (v == null || !isFinite(v)) return 'n/a';
  if (v === 0) return '$0';
  const a = Math.abs(v); const d = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
  return (v < 0 ? '-$' : '$') + a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const pct = (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : `${v.toFixed(d)}%`);
const amt = (v) => (v == null ? 'n/a' : v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 4 }));
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

let FACTS = [];
let LAST = null;

/* ---------- hero chart: SOL 90 days from Coingecko ---------- */
async function drawSol() {
  const c = $('#solChart'); const ctx = c.getContext('2d');
  try {
    const r = await fetch('/api/sol-history'); const { prices } = await r.json();
    if (!prices?.length) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth || 720; const H = Math.round(W * 460 / 720);
    c.width = W * dpr; c.height = H * dpr; ctx.scale(dpr, dpr);
    const ys = prices.map((p) => p[1]); const min = Math.min(...ys) * 0.97; const max = Math.max(...ys) * 1.02;
    const X = (i) => 8 + (i / (prices.length - 1)) * (W - 64); const Y = (v) => 14 + (1 - (v - min) / (max - min)) * (H - 40);
    ctx.font = '12px Geologica, system-ui'; ctx.fillStyle = '#8FA39B'; ctx.strokeStyle = 'rgba(201,214,208,.12)'; ctx.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const v = min + (k / 4) * (max - min); const y = Y(v);
      ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(W - 56, y); ctx.stroke();
      ctx.fillText('$' + v.toFixed(0), W - 50, y + 4);
    }
    const months = new Set();
    prices.forEach((p, i) => { const d = new Date(p[0]); const k = d.getUTCMonth(); if (d.getUTCDate() === 1 && !months.has(k)) { months.add(k); ctx.fillText(d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), X(i), H - 6); } });
    const grad = ctx.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, 'rgba(63,191,143,.35)'); grad.addColorStop(1, 'rgba(63,191,143,0)');
    let n = reduce ? prices.length : 2;
    const frame = () => {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W - 58, H - 22); ctx.clip();
      ctx.clearRect(0, 0, W - 58, H - 22);
      for (let k = 0; k <= 4; k++) { const y = Y(min + (k / 4) * (max - min)); ctx.strokeStyle = 'rgba(201,214,208,.12)'; ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(W - 56, y); ctx.stroke(); }
      ctx.beginPath(); prices.slice(0, n).forEach((p, i) => (i ? ctx.lineTo(X(i), Y(p[1])) : ctx.moveTo(X(i), Y(p[1]))));
      ctx.strokeStyle = '#3FBF8F'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.lineTo(X(n - 1), H - 22); ctx.lineTo(X(0), H - 22); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
      const last = prices[n - 1]; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(n - 1), Y(last[1]), 3.5, 0, 7); ctx.fill();
      ctx.restore();
      if (n < prices.length) { n = Math.min(prices.length, n + 3); requestAnimationFrame(frame); }
    };
    frame();
    const first = ys[0]; const lastV = ys[ys.length - 1]; const ch = ((lastV - first) / first) * 100;
    $('#solNow').innerHTML = `SOL ${usd(lastV)} <span class="${ch < 0 ? 'neg' : 'pos'}" style="color:${ch < 0 ? '#F2A58E' : '#3FBF8F'}">${ch >= 0 ? '+' : ''}${ch.toFixed(1)}% in 90 days</span>`;
  } catch { /* chart is decorative if the API fails */ }
}

/* ---------- examples ---------- */
async function loadExamples() {
  try {
    const ex = await (await fetch('/examples.json')).json();
    if (!ex.length) return;
    $('#examples').innerHTML = 'Try a public wallet: ' + ex.map((e) => `<button type="button" data-a="${esc(e.address)}" data-b="${esc(e.burn || 10000)}" title="${esc(e.note || '')}">${esc(e.label)}</button>`).join('');
    $('#examples').addEventListener('click', (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      $('#address').value = b.dataset.a; $('[name=monthlyBurnUsd]').value = b.dataset.b;
      $('#check').requestSubmit();
    });
  } catch { /* optional */ }
}

/* ---------- run ---------- */
const STEPS = ['Reading balances from Solana mainnet', 'Pricing every token with Coingecko', 'Checking token security, pools and price history', 'Testing the policy', 'Asking Jupiter for a live quote', 'Writing the memo'];
let progTimer;
function showProgress() {
  const el = $('#progress'); el.hidden = false; let i = 0;
  const paint = () => { el.innerHTML = `<span class="pulse"></span>${esc(STEPS[Math.min(i, STEPS.length - 1)])}…`; i++; };
  paint(); clearInterval(progTimer); progTimer = setInterval(paint, 2200);
}
function hideProgress() { clearInterval(progTimer); $('#progress').hidden = true; }

$('#check').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target); const q = new URLSearchParams();
  for (const [k, v] of fd) if (String(v).trim()) q.set(k, String(v).trim());
  $('#error').hidden = true; $('#result').hidden = true; $('#go').disabled = true; showProgress();
  history.replaceState(null, '', '?' + q.toString());
  try {
    const r = await fetch('/api/analyze?' + q.toString());
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'The check failed.');
    render(j);
  } catch (err) {
    $('#error').hidden = false; $('#error').textContent = err.message;
  } finally { hideProgress(); $('#go').disabled = false; }
});

function fact(key) { return FACTS.find((f) => f.key === key); }
function chip(f) { return f ? `<button class="chip" type="button" data-f="${f.id}" aria-label="Source for ${esc(f.label)}">${f.id}</button>` : ''; }
function fv(key, fallback = 'n/a') { const f = fact(key); return f ? `<span class="fig">${esc(f.display)}${chip(f)}</span>` : fallback; }

function render(r) {
  LAST = r; FACTS = r.facts;
  $('#result').hidden = false;
  $('#meta').textContent = `${short(r.address)} · slot ${r.slot} · ${new Date(r.generatedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} · ${r.calls.coingecko} Coingecko calls so far on this server`;

  // agent log
  $('#log').innerHTML = r.trace.map((t, i) => `<li style="animation-delay:${reduce ? 0 : i * 140}ms"><span class="k">${esc(t.step)}</span><span>${esc(t.detail)}${t.source ? `<span class="src">${esc(t.source)}</span>` : ''}</span><span class="ms">${(t.ms / 1000).toFixed(1)} s</span></li>`).join('');

  // ruler
  const T = r.totals; const P = r.policy;
  const scale = Math.max(P.minRunwayMonths * 1.5, Math.min(Math.max(T.runway, T.stressRunway) * 1.1, P.minRunwayMonths * 4), 1);
  const w = (m) => `${Math.max(0.4, Math.min(100, (m / scale) * 100))}%`;
  let ticks = ''; const step = scale > 36 ? 12 : scale > 12 ? 3 : 1;
  for (let m = step; m < scale; m += step) ticks += `<span class="tick" style="left:${(m / scale) * 100}%"></span>`;
  $('#ruler').innerHTML = `${ticks}<span class="bar-s" style="width:${w(T.runway)}"></span><span class="bar-g" style="width:${w(T.stressRunway)}"></span><span class="floor" style="left:${(P.minRunwayMonths / scale) * 100}%"><span>floor ${P.minRunwayMonths} mo</span></span>`;
  $('#ruler').insertAdjacentHTML('afterend', '');
  const legend = $('.ruler-legend') || Object.assign(document.createElement('div'), { className: 'ruler-legend' });
  legend.innerHTML = `<span><i style="background:var(--money)"></i>Stablecoin runway ${fv('runway')}</span><span><i style="background:repeating-linear-gradient(135deg,#DDEFE7 0 4px,#C5E3D6 4px 8px)"></i>After stress ${fv('stressRunway')}</span><span>Scale: 0 to ${Math.round(scale)} months</span>`;
  $('#ruler').after(legend);

  $('#totals').innerHTML = [['Treasury value', fv('total')], ['Stablecoins', fv('stable')], ['Monthly burn', fv('burn')], ['Value after stress', fv('stressed')]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  // checks
  $('#checks').innerHTML = r.checks.map((c) => `<li><span class="pill ${c.status}">${c.status}</span><span class="t">${esc(c.title)}</span><span class="d">${esc(c.detail)}</span></li>`).join('');

  // proposal
  const p = r.proposal;
  if (!p) $('#proposal').innerHTML = '<p class="verdict"><span class="stamp ready">NO TRADE</span> The treasury is inside policy. Nothing to propose.</p>';
  else {
    $('#proposal').innerHTML = `<p class="verdict"><span class="stamp ${p.verdict}">${p.verdict.toUpperCase()}</span>
      Move ${fv('sellNeed')} from ${esc(p.from)} into USDC because of ${esc(p.reason)}. First tranche ${fv('tranche')}${p.tranches > 1 ? ` of ${p.tranches}` : ''}.</p>
      ${p.quoteUsd != null ? `<p>Jupiter quotes ${fv('quoteUsd')} for it, ${fv('quoteDev')} from Coingecko’s price${p.quote?.route?.length ? ` (route: ${esc(p.quote.route.join(' → '))})` : ''}.</p>` : `<p class="flag">${esc(p.quoteError || 'No quote')}</p>`}
      <div><b>Draft for Squads</b><button class="copy" type="button" id="copyDraft">Copy</button></div><pre>${esc(p.squadsDraft)}</pre>`;
    $('#copyDraft').onclick = () => navigator.clipboard?.writeText(p.squadsDraft).then(() => { $('#copyDraft').textContent = 'Copied'; });
  }

  // memo
  const m = r.memo;
  if (m) {
    $('#memo').innerHTML = esc(m.text).replace(/\n{2,}/g, '<br><br>').replace(/\[(F\d+)\]/g, (_, id) => chip(FACTS.find((f) => f.id === id)) || `[${id}]`);
    const g = m.grounding;
    $('#grounding').innerHTML = m.mode === 'llm'
      ? `<span class="ok-badge">Grounded: ${g.checked} of ${g.checked} figures match the fact sheet</span> · written by ${esc(m.model)}`
      : `<span class="bad-badge">Template memo</span> · ${esc(m.reason)}`;
  }

  // positions
  const maxShare = Math.max(...r.positions.map((x) => x.sharePct || 0), 1);
  $('#positions').innerHTML = `<thead><tr><th>Asset</th><th class="num">Amount</th><th class="num">Price</th><th class="num">Value</th><th class="num">Share</th><th class="num">24h</th><th class="num">Worst 30-day drop</th><th class="num">Size vs deepest pool</th><th>Security</th></tr></thead><tbody>` +
    r.positions.slice(0, 15).map((x) => {
      const sec = x.stable ? '<span class="muted">stablecoin</span>' : [x.mintAuthority && x.mintAuthority !== 'no' ? 'mint authority' : '', x.freezeAuthority && x.freezeAuthority !== 'no' ? 'freeze authority' : '', x.gtScore != null && x.gtScore < 30 ? `GT ${x.gtScore.toFixed(0)}` : ''].filter(Boolean).map((s) => `<span class="flag">${s}</span>`).join(' ') || (x.gtScore != null ? `<span class="muted">GT ${x.gtScore.toFixed(0)}</span>` : '<span class="muted">n/a</span>');
      const holders = !x.stable && x.top10Pct != null ? ` <span class="muted">· top 10 hold ${x.top10Pct.toFixed(0)}%</span>` : '';
      return `<tr><td><span class="asset">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy">` : '<img alt="">'}<span><b>${esc(x.symbol)}</b> <small>${short(x.mint)}</small></span></span></td>
        <td class="num">${amt(x.amount)}</td><td class="num">${usd(x.price)}</td><td class="num">${usd(x.value)}</td>
        <td class="num"><span class="share"><i class="${x.stable ? 'st' : ''}" style="width:${Math.max(2, (x.sharePct / maxShare) * 70)}px"></i>${pct(x.sharePct)}</span></td>
        <td class="num ${x.change24h < 0 ? 'neg' : 'pos'}">${x.change24h == null ? 'n/a' : pct(x.change24h)}</td>
        <td class="num">${x.drawdownPct == null ? (x.stable ? '—' : '<span class="muted">no history</span>') : pct(x.drawdownPct)}</td>
        <td class="num">${x.poolSharePct == null ? '—' : pct(x.poolSharePct, 2)}</td><td>${sec}${holders}</td></tr>`;
    }).join('') + '</tbody>';

  // fact sheet
  $('#facts').innerHTML = '<thead><tr><th>Id</th><th>Fact</th><th>Value</th><th>Source</th></tr></thead><tbody>' +
    FACTS.map((f) => `<tr><td>${f.id}</td><td>${esc(f.label)}</td><td>${esc(f.display)}</td><td>${esc(f.source)}</td></tr>`).join('') + '</tbody>';

  $('#watchMsg').textContent = '';
  $('#result').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

/* ---------- fact tooltips ---------- */
const tip = $('#tip');
function showTip(el) {
  const f = FACTS.find((x) => x.id === el.dataset.f); if (!f) return;
  tip.innerHTML = `<b>${esc(f.id)} · ${esc(f.label)}: ${esc(f.display)}</b>Source: <code>${esc(f.source)}</code>`;
  tip.hidden = false;
  const r = el.getBoundingClientRect(); const tw = Math.min(340, innerWidth - 20);
  tip.style.left = `${Math.max(10, Math.min(innerWidth - tw - 10, r.left - 20))}px`;
  tip.style.top = `${r.bottom + 8 + tip.offsetHeight > innerHeight ? r.top - tip.offsetHeight - 8 : r.bottom + 8}px`;
}
document.addEventListener('mouseover', (e) => { const c = e.target.closest('.chip'); if (c) showTip(c); });
document.addEventListener('mouseout', (e) => { if (e.target.closest('.chip')) tip.hidden = true; });
document.addEventListener('focusin', (e) => { const c = e.target.closest('.chip'); if (c) showTip(c); });
document.addEventListener('focusout', (e) => { if (e.target.closest('.chip')) tip.hidden = true; });
document.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { showTip(c); e.preventDefault(); } else if (!tip.hidden) tip.hidden = true; });

/* ---------- watchlist ---------- */
function spark(snaps) {
  const v = snaps.map((s) => s.runway).filter((x) => isFinite(x));
  if (v.length < 2) return '<svg viewBox="0 0 160 32"></svg>';
  const mn = Math.min(...v), mx = Math.max(...v), rg = mx - mn || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * 156 + 2},${30 - ((x - mn) / rg) * 26}`).join(' ');
  return `<svg viewBox="0 0 160 32" aria-label="Runway trend"><polyline points="${pts}" fill="none" stroke="#0E7A5A" stroke-width="2"/></svg>`;
}
async function loadWatch() {
  try {
    const { watches, events } = await (await fetch('/api/watch')).json();
    $('#watchlist').innerHTML = watches.length ? watches.map((w) => {
      const s = w.snapshots[w.snapshots.length - 1];
      const flags = Object.entries(w.lastChecks || {}).filter(([, v]) => v === 'breach' || v === 'warn').length;
      return `<div class="wrow"><div><b>${esc(w.label)}</b><div class="addr">${short(w.address)}</div></div>
        <div>${s ? usd(s.total) : '—'}<div class="muted" style="font-size:12px">${s ? `runway ${s.runway.toFixed(1)} mo` : 'first check pending'}</div></div>
        <div>${flags ? `<span class="pill warn">${flags} flag${flags > 1 ? 's' : ''}</span>` : s ? '<span class="pill pass">in policy</span>' : ''}</div>
        <div>${spark(w.snapshots)}</div>
        <div class="muted" style="font-size:12px">${w.lastRun ? 'checked ' + new Date(w.lastRun).toLocaleString('en-US', { timeStyle: 'short', dateStyle: 'short' }) : ''} <button type="button" data-a="${esc(w.address)}" data-b="${esc(w.policy?.monthlyBurnUsd || 10000)}">Open</button></div></div>`;
    }).join('') : '<p class="muted" style="padding:12px 16px">Nothing on watch yet.</p>';
    $('#events').innerHTML = events.length ? events.slice(0, 20).map((e) => `<li><time>${new Date(e.at).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' })}</time><span><b>${esc(e.label)}</b> · ${esc(e.check)}: ${esc(e.from)} → <span class="pill ${esc(e.to)}">${esc(e.to)}</span> <span class="muted">${esc(e.detail)}</span></span></li>`).join('') : '<li class="muted">No events yet.</li>';
  } catch { $('#watchlist').innerHTML = '<p class="muted" style="padding:12px 16px">Watchlist unavailable.</p>'; }
}
$('#watchlist').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  $('#address').value = b.dataset.a; $('[name=monthlyBurnUsd]').value = b.dataset.b; $('#check').requestSubmit();
  scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
});
$('#watchBtn').addEventListener('click', async () => {
  if (!LAST) return;
  const r = await fetch('/api/watch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: LAST.address, label: short(LAST.address), policy: LAST.policy }) });
  const j = await r.json();
  $('#watchMsg').textContent = r.ok ? 'Added. The agent will re-check it every 30 minutes.' : j.error;
  setTimeout(loadWatch, 4000);
});

/* ---------- sticky button on phones ---------- */
const cta = $('#stickyCta');
new IntersectionObserver(([en]) => cta.classList.toggle('on', !en.isIntersecting), { threshold: 0 }).observe($('#check'));
cta.addEventListener('click', (e) => { e.preventDefault(); scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); setTimeout(() => $('#address').focus(), 400); });

/* ---------- boot ---------- */
drawSol(); loadExamples(); loadWatch();
const qs = new URLSearchParams(location.search);
if (qs.get('address')) {
  for (const [k, v] of qs) { const el = document.querySelector(`[name="${k}"]`); if (el) el.value = v; }
  $('#check').requestSubmit();
}
