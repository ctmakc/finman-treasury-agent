// The treasury agent: observe -> price -> assess -> decide -> verify -> write.
// Every number it reports is registered as a fact with the source it came from.

const cg = require('./coingecko');
const sol = require('./solana');
const jup = require('./jupiter');
const { usd, pct, num, months } = require('./format');
const { writeMemo } = require('./memo');

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ENRICH_LIMIT = 12; // positions we fetch info/pools/history for

const DEFAULT_POLICY = {
  monthlyBurnUsd: 10000,
  minRunwayMonths: 6,
  maxSingleAssetPct: 40,
  maxPoolSharePct: 2,
  maxQuoteDeviationPct: 1,
  minGtScore: 30,
};

function readPolicy(input = {}) {
  const p = { ...DEFAULT_POLICY };
  for (const k of Object.keys(DEFAULT_POLICY)) {
    const v = Number(input[k]);
    if (input[k] !== undefined && input[k] !== '' && isFinite(v) && v >= 0) p[k] = v;
  }
  p.monthlyBurnUsd = Math.max(1, Math.min(p.monthlyBurnUsd, 1e9));
  p.maxSingleAssetPct = Math.max(1, Math.min(p.maxSingleAssetPct, 100));
  return p;
}

class Facts {
  constructor() { this.list = []; }
  add(key, label, value, display, source) {
    const id = `F${this.list.length + 1}`;
    this.list.push({ id, key, label, value, display, source });
    return id;
  }
  ref(key) { return this.list.find((f) => f.key === key); }
}

async function analyze(address, policyInput = {}, { withMemo = true } = {}) {
  const t0 = Date.now();
  const policy = readPolicy(policyInput);
  const trace = [];
  const step = (name, detail, extra = {}) => trace.push({ step: name, detail, ms: Date.now() - t0, ...extra });
  const facts = new Facts();

  // 1. OBSERVE — onchain balances
  const w = await sol.readWallet(address.trim());
  const rpcSrc = `solana:${w.endpoint} getBalance + getTokenAccountsByOwner @ slot ${w.slot}`;
  step('observe', `Read ${w.tokens.length} SPL token balances and ${num(w.sol, 4)} SOL from Solana mainnet (slot ${w.slot}).`, { source: rpcSrc });

  // 2. PRICE — Coingecko onchain prices
  const mints = [cg.SOL_MINT, ...w.tokens.map((t) => t.mint).filter((m) => m !== cg.SOL_MINT)];
  const { prices, source: priceSrc } = await cg.tokenPrices(mints);
  const positions = [];
  if (w.sol > 0) positions.push({ mint: cg.SOL_MINT, native: true, amount: w.sol, decimals: 9 });
  for (const t of w.tokens) {
    if (t.mint === cg.SOL_MINT) { // wrapped SOL: merge with native
      const p = positions.find((x) => x.mint === cg.SOL_MINT);
      if (p) p.amount += t.amount; else positions.push({ mint: t.mint, amount: t.amount, decimals: t.decimals });
      continue;
    }
    positions.push({ mint: t.mint, amount: t.amount, decimals: t.decimals });
  }
  let unpriced = 0;
  for (const p of positions) {
    const pr = prices[p.mint];
    if (pr && pr.price > 0) {
      Object.assign(p, { price: pr.price, change24h: pr.change24h, value: pr.price * p.amount });
    } else { p.value = 0; unpriced++; }
  }
  const priced = positions.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const dust = priced.filter((p) => p.value < 1);
  const material = priced.filter((p) => p.value >= 1);
  const total = material.reduce((s, p) => s + p.value, 0);
  step('price', `Coingecko priced ${priced.length} of ${positions.length} assets; ${unpriced} have no market price, ${dust.length} are dust under $1.`, { source: priceSrc });

  // 3. ASSESS — metadata, stablecoin status, liquidity, drawdown
  const { ids: stableIds, source: stableSrc } = await cg.stablecoinIds();
  const top = material.slice(0, ENRICH_LIMIT);
  await Promise.all(top.map(async (p) => {
    try {
      const info = await cg.tokenInfo(p.mint);
      Object.assign(p, { symbol: info.symbol, name: info.name, image: info.image, coinId: info.coinId, gtScore: info.gtScore,
        mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, holders: info.holders, top10Pct: info.top10Pct, infoSource: info.source });
    } catch (e) { p.infoError = e.message; }
    if (p.mint === cg.SOL_MINT) Object.assign(p, { symbol: 'SOL', name: 'Solana', coinId: 'solana' });
    p.stable = !!(p.coinId && stableIds.has(p.coinId));
    if (!p.stable) {
      try {
        const { pool, source } = await cg.topPool(p.mint);
        if (pool) Object.assign(p, { pool, poolSource: source, poolSharePct: (p.value / pool.reserveUsd) * 100 });
      } catch (e) { p.poolError = e.message; }
      if (p.coinId) {
        try {
          const dd = await cg.worstDrawdown30d(p.coinId);
          Object.assign(p, { drawdown: dd.drawdown, drawdownSource: dd.source });
        } catch (e) { p.drawdownError = e.message; }
      }
    }
  }));
  for (const p of material) { p.sharePct = total > 0 ? (p.value / total) * 100 : 0; p.symbol = p.symbol || p.mint.slice(0, 4) + '…'; }
  step('assess', `Checked token security, deepest pool and 1-year price history for the ${top.length} largest positions.`, { source: 'coingecko: /onchain/…/tokens/{mint}/info, /pools, /coins/{id}/market_chart' });

  // FACTS
  facts.add('total', 'Treasury value', total, usd(total), priceSrc);
  const stableUsd = material.filter((p) => p.stable).reduce((s, p) => s + p.value, 0);
  const volatile = material.filter((p) => !p.stable);
  facts.add('stable', 'Stablecoins', stableUsd, usd(stableUsd), stableSrc);
  facts.add('stableShare', 'Stablecoin share', total ? (stableUsd / total) * 100 : 0, pct(total ? (stableUsd / total) * 100 : 0), priceSrc);
  facts.add('burn', 'Monthly burn (your input)', policy.monthlyBurnUsd, usd(policy.monthlyBurnUsd), 'policy');
  const runway = stableUsd / policy.monthlyBurnUsd;
  facts.add('runway', 'Stablecoin runway', runway, months(runway), 'derived: stablecoins / burn');
  facts.add('minRunway', 'Policy: minimum runway', policy.minRunwayMonths, months(policy.minRunwayMonths), 'policy');
  // stress: each volatile asset drops by its worst 30-day fall of the past year; no history = counted as zero
  let stressed = stableUsd;
  for (const p of material) if (!p.stable) stressed += p.drawdown != null ? p.value * (1 - p.drawdown) : 0;
  const stressRunway = stressed / policy.monthlyBurnUsd;
  facts.add('stressed', 'Value after stress', stressed, usd(stressed), 'derived: worst 30-day drop per asset, 365d Coingecko history');
  facts.add('stressRunway', 'Runway after stress', stressRunway, months(stressRunway), 'derived');
  for (const p of material.slice(0, 6)) {
    facts.add(`value:${p.mint}`, `${p.symbol} value`, p.value, usd(p.value), priceSrc);
    facts.add(`share:${p.mint}`, `${p.symbol} share`, p.sharePct, pct(p.sharePct), 'derived');
    if (p.drawdown != null) facts.add(`dd:${p.mint}`, `${p.symbol} worst 30-day drop (1y)`, p.drawdown * 100, pct(p.drawdown * 100), p.drawdownSource);
    if (p.pool) facts.add(`pool:${p.mint}`, `${p.symbol} deepest pool liquidity`, p.pool.reserveUsd, usd(p.pool.reserveUsd), p.poolSource);
  }

  // 4. CHECKS against policy
  const checks = [];
  checks.push({ key: 'runway', title: 'Stablecoin runway', status: runway >= policy.minRunwayMonths ? 'pass' : 'breach',
    detail: `${months(runway)} of burn in stablecoins; policy asks for ${months(policy.minRunwayMonths)}.`, facts: ['runway', 'minRunway'] });
  checks.push({ key: 'stress', title: 'Runway after a bad month', status: stressRunway >= policy.minRunwayMonths ? 'pass' : 'warn',
    detail: `If every volatile asset repeats its worst 30-day fall of the past year, runway is ${months(stressRunway)}.`, facts: ['stressRunway'] });
  const biggest = volatile[0];
  if (biggest) {
    facts.add('maxShare', 'Policy: max single asset', policy.maxSingleAssetPct, pct(policy.maxSingleAssetPct, 0), 'policy');
    checks.push({ key: 'concentration', title: 'Single-asset exposure', status: biggest.sharePct <= policy.maxSingleAssetPct ? 'pass' : 'breach',
      detail: `${biggest.symbol} is ${pct(biggest.sharePct)} of the treasury; policy cap is ${pct(policy.maxSingleAssetPct, 0)}.`, facts: [`share:${biggest.mint}`, 'maxShare'] });
  }
  const illiquid = volatile.filter((p) => p.poolSharePct != null && p.poolSharePct > policy.maxPoolSharePct);
  checks.push({ key: 'liquidity', title: 'Exit liquidity', status: illiquid.length ? 'warn' : 'pass',
    detail: illiquid.length ? illiquid.map((p) => `${p.symbol} equals ${pct(p.poolSharePct)} of its deepest pool`).join('; ') + `; policy cap is ${pct(policy.maxPoolSharePct, 0)}.`
      : `Every volatile position is below ${pct(policy.maxPoolSharePct, 0)} of its deepest pool.` });
  const risky = top.filter((p) => !p.stable && p.mint !== cg.SOL_MINT && (isOn(p.mintAuthority) || isOn(p.freezeAuthority) || (p.gtScore != null && p.gtScore < policy.minGtScore)));
  checks.push({ key: 'security', title: 'Token security', status: risky.length ? 'warn' : 'pass',
    detail: risky.length ? risky.map((p) => `${p.symbol}: ${[isOn(p.mintAuthority) && 'mint authority live', isOn(p.freezeAuthority) && 'freeze authority live', p.gtScore != null && p.gtScore < policy.minGtScore && `GT score ${p.gtScore.toFixed(0)}`].filter(Boolean).join(', ')}`).join('; ')
      : 'No live mint or freeze authority and no low trust score among the volatile positions checked.' });
  if (unpriced) checks.push({ key: 'unpriced', title: 'Unpriced tokens', status: 'info', detail: `${unpriced} token${unpriced > 1 ? 's' : ''} have no Coingecko price and are left out of the totals.` });
  step('decide', `Policy checks: ${checks.filter((c) => c.status === 'breach').length} breach, ${checks.filter((c) => c.status === 'warn').length} warning.`);

  // 5. DECIDE + VERIFY — rebalance proposal checked against a live Jupiter quote
  let proposal = null;
  const concBreach = biggest && biggest.sharePct > policy.maxSingleAssetPct;
  const runwayGap = Math.max(0, policy.minRunwayMonths * policy.monthlyBurnUsd - stableUsd);
  if (biggest && (concBreach || runwayGap > 0)) {
    const concNeed = concBreach ? biggest.value - (policy.maxSingleAssetPct / 100) * total : 0;
    const need = Math.min(biggest.value, Math.max(concNeed, runwayGap));
    const trancheCap = biggest.pool ? biggest.pool.reserveUsd * 0.01 : need;
    const tranche = Math.min(need, trancheCap);
    const tranches = Math.max(1, Math.ceil(need / Math.max(tranche, 1e-9)));
    const amountIn = tranche / biggest.price;
    facts.add('sellNeed', 'Amount to move into USDC', need, usd(need), 'derived');
    facts.add('tranche', 'First tranche', tranche, usd(tranche), 'derived: ≤1% of deepest pool');
    proposal = { from: biggest.symbol, fromMint: biggest.mint, to: 'USDC', toMint: USDC, needUsd: need, trancheUsd: tranche, tranches,
      amountIn, reason: [concBreach && 'concentration above cap', runwayGap > 0 && 'runway below target'].filter(Boolean).join(' and ') };
    try {
      const raw = BigInt(Math.floor(amountIn * 10 ** (biggest.decimals ?? 9)));
      const q = await jup.quote({ inputMint: biggest.mint, outputMint: USDC, amountRaw: raw.toString() });
      const usdcPrice = (await cg.tokenPrices([USDC])).prices[USDC]?.price || 1;
      const quoteUsd = (Number(q.outAmount) / 1e6) * usdcPrice;
      const dev = ((quoteUsd - tranche) / tranche) * 100;
      facts.add('quoteUsd', 'Jupiter quote for first tranche', quoteUsd, usd(quoteUsd), q.source);
      facts.add('quoteDev', 'Quote vs Coingecko price', dev, pct(dev, 2), 'derived');
      Object.assign(proposal, { quote: q, quoteUsd, deviationPct: dev, verdict: Math.abs(dev) <= policy.maxQuoteDeviationPct ? 'ready' : 'blocked' });
      step('verify', `Jupiter quotes ${usd(quoteUsd)} for ${num(amountIn, 4)} ${biggest.symbol}; that is ${pct(dev, 2)} from Coingecko's price, so the proposal is ${proposal.verdict}.`, { source: q.source });
    } catch (e) {
      Object.assign(proposal, { verdict: 'unverified', quoteError: e.message });
      step('verify', `Could not get a Jupiter quote (${e.message}); the proposal stays unverified and is not marked ready.`);
    }
    proposal.squadsDraft = squadsText(proposal, policy, address);
  } else {
    step('verify', 'No rebalance needed under the current policy.');
  }

  // 6. WRITE — grounded memo
  let memo = null;
  if (withMemo) {
    memo = await writeMemo({ facts: facts.list, checks, proposal });
    step('write', memo.mode === 'llm' ? `Memo written by ${memo.model}; grounding check passed (${memo.grounding.checked} figures traced to facts).`
      : `Memo from template (${memo.reason}).`);
  }

  return {
    address, slot: w.slot, generatedAt: new Date().toISOString(), policy,
    totals: { total, stableUsd, runway, stressRunway, stressed, unpriced, dust: dust.length },
    positions: material.map(pub), checks, proposal, memo, facts: facts.list, trace,
    calls: { coingecko: cg.stats().calls, solanaRpc: sol.stats().calls },
    attribution: 'Data provided by CoinGecko',
  };
}

function isOn(v) { return v != null && v !== 'no' && v !== false && v !== ''; }

function pub(p) {
  return { mint: p.mint, symbol: p.symbol, name: p.name || null, image: p.image || null, amount: p.amount, price: p.price, value: p.value,
    sharePct: p.sharePct, change24h: p.change24h ?? null, stable: !!p.stable, gtScore: p.gtScore ?? null,
    mintAuthority: p.mintAuthority ?? null, freezeAuthority: p.freezeAuthority ?? null, top10Pct: p.top10Pct ?? null,
    pool: p.pool || null, poolSharePct: p.poolSharePct ?? null, drawdownPct: p.drawdown != null ? p.drawdown * 100 : null };
}

function squadsText(p, policy, vault) {
  return [
    `Title: Rebalance ${usd(p.trancheUsd)} of ${p.from} into USDC (${p.tranches > 1 ? `tranche 1 of ${p.tranches}` : 'single tranche'})`,
    `Vault: ${vault}`,
    `Why: ${p.reason}. Policy: max ${policy.maxSingleAssetPct}% in one asset, ${policy.minRunwayMonths} months of runway at ${usd(policy.monthlyBurnUsd)}/month.`,
    `Action: swap ${num(p.amountIn, 4)} ${p.from} (${p.fromMint}) for USDC via Jupiter, slippage 0.5%.`,
    p.quoteUsd != null ? `Check: Jupiter quote ${usd(p.quoteUsd)} vs Coingecko ${usd(p.trancheUsd)} (${pct(p.deviationPct, 2)}). Verdict: ${p.verdict}.` : 'Check: no live quote, do not execute.',
    'Signers: review the quote again at execution time; the agent never signs.',
  ].join('\n');
}

module.exports = { analyze, readPolicy, DEFAULT_POLICY };
