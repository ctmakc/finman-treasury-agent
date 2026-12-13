// Memo writer. An LLM may phrase the memo, but it only sees the fact sheet and
// every figure in its output must match a fact. Anything else is rejected and a
// deterministic template memo is used instead.

const { numbersIn } = require('./format');

const LLM_URL = process.env.LLM_URL || 'https://api.groq.com/openai/v1/chat/completions';
const LLM_KEY = process.env.LLM_API_KEY || process.env.GROQ_API_KEY || '';
const LLM_MODEL = process.env.LLM_MODEL || 'openai/gpt-oss-120b';
// Numbers that belong to the method, not to the data.
const METHOD_NUMBERS = new Set([1, 24, 30, 365]);

function groundingCheck(text, facts) {
  const allowed = [];
  for (const f of facts) for (const n of numbersIn(String(f.display))) allowed.push(n.value);
  const body = text.replace(/\[F\d+\]/g, ' ');
  const found = numbersIn(body);
  const bad = [];
  for (const n of found) {
    const v = Math.abs(n.value);
    if (METHOD_NUMBERS.has(v)) continue;
    const ok = allowed.some((a) => Math.abs(Math.abs(a) - v) <= Math.max(1e-9, Math.abs(a) * 0.0005));
    if (!ok) bad.push(n.raw);
  }
  const refs = [...text.matchAll(/\[F(\d+)\]/g)].map((m) => Number(m[1]));
  const badRefs = refs.filter((r) => r < 1 || r > facts.length);
  return { ok: bad.length === 0 && badRefs.length === 0 && refs.length > 0, checked: found.length, invented: bad, badRefs, refs: refs.length };
}

function templateMemo({ facts, checks, proposal }) {
  const f = (k) => facts.find((x) => x.key === k);
  const r = (k) => (f(k) ? `${f(k).display} [${f(k).id}]` : 'n/a');
  const lines = [];
  lines.push(`The treasury holds ${r('total')}, of which ${r('stable')} is in stablecoins (${r('stableShare')}).`);
  lines.push(`At ${r('burn')} a month that covers ${r('runway')}; the policy floor is ${r('minRunway')}.`);
  lines.push(`If each volatile asset repeats its worst 30-day fall of the past year, the treasury is worth ${r('stressed')} and runway is ${r('stressRunway')}.`);
  const breaches = checks.filter((c) => c.status === 'breach' || c.status === 'warn').map((c) => c.title.toLowerCase());
  lines.push(breaches.length ? `Flags: ${breaches.join(', ')}.` : 'No policy flags.');
  if (proposal) {
    lines.push(`Recommended: move ${r('sellNeed')} from ${proposal.from} into USDC, starting with ${r('tranche')}.` +
      (f('quoteUsd') ? ` Jupiter quotes ${r('quoteUsd')} for that tranche, ${r('quoteDev')} from Coingecko's price, so the proposal is ${proposal.verdict}.` : ' No live quote, so do not execute yet.'));
  } else lines.push('Recommended: no trade today.');
  return lines.join(' ');
}

async function callLLM(factSheet, hasProposal) {
  const res = await fetch(LLM_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM_KEY}` },
    body: JSON.stringify({
      model: LLM_MODEL,
      temperature: 0.2,
      max_tokens: 2000,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: 'You are a treasury analyst writing for the finance lead of a small company that keeps its treasury on Solana. Plain English, short sentences, no hype, no advice beyond the facts.' },
        { role: 'user', content: `Write a memo of 90 to 140 words from this fact sheet. Rules: use only these facts; copy every figure exactly as written in "display"; put the fact id in square brackets right after each figure, e.g. "$12,400 [F2]"; do not write any other number, date or year; ${hasProposal ? 'end with the next step for the multisig signers (the agent never signs or executes; signers review the draft proposal and re-check the quote).' : 'there is no proposal, so end by saying that no trade is needed and the treasury stays on watch.'} Plain text, no markdown, no heading.\n\n${factSheet}` },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}`);
  const j = await res.json();
  return (j.choices?.[0]?.message?.content || '').trim();
}

async function writeMemo({ facts, checks, proposal }) {
  const template = templateMemo({ facts, checks, proposal });
  if (!LLM_KEY) return { mode: 'template', text: template, reason: 'no LLM key configured', grounding: groundingCheck(template, facts) };
  const sheet = JSON.stringify({
    facts: facts.map(({ id, label, display }) => ({ id, label, display })),
    checks: checks.map(({ title, status, detail }) => ({ title, status, detail: detail.replace(/\d[\d,.]*%?/g, '#') })),
    proposal: proposal ? { from: proposal.from, to: proposal.to, verdict: proposal.verdict, reason: proposal.reason } : null,
  });
  const attempts = [];
  for (let i = 0; i < 2; i++) {
    try {
      const text = await callLLM(sheet, !!proposal);
      const g = groundingCheck(text, facts);
      attempts.push({ ok: g.ok, invented: g.invented, refs: g.refs, badRefs: g.badRefs, chars: text.length });
      if (g.ok) return { mode: 'llm', model: LLM_MODEL, text, grounding: g, attempts };
    } catch (e) { attempts.push({ ok: false, error: e.message }); }
  }
  const why = attempts.some((a) => a.invented?.length) ? `LLM draft rejected: figures not in the fact sheet (${attempts.flatMap((a) => a.invented || []).slice(0, 3).join(', ')})` : 'LLM unavailable';
  return { mode: 'template', text: template, reason: why, grounding: groundingCheck(template, facts), attempts };
}

module.exports = { writeMemo, groundingCheck, templateMemo };
