// Coingecko API client with a small in-memory cache.
// Every call returns { data, source } where source is the public endpoint path
// (no key) so the UI can show where each number came from.

const BASE = process.env.COINGECKO_BASE || 'https://pro-api.coingecko.com/api/v3';
const KEY = process.env.COINGECKO_API_KEY || '';
const IS_PRO = BASE.includes('pro-api');

const cache = new Map();
let callCount = 0;

async function cg(path, { ttl = 60_000 } = {}) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return { data: hit.data, source: sourceOf(path), cached: true };
  const headers = { accept: 'application/json' };
  if (KEY) headers[IS_PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = KEY;
  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(BASE + path, { headers, signal: AbortSignal.timeout(20_000) });
    callCount++;
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res.ok) {
    const err = new Error(`Coingecko ${res.status} on ${path.split('?')[0]}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  cache.set(path, { at: Date.now(), data });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return { data, source: sourceOf(path) };
}

function sourceOf(path) {
  return 'https://api.coingecko.com/api/v3' + path.split('?')[0].replace(/\/token_price\/.*/, '/token_price/…');
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';

// Onchain USD prices for up to 100 Solana mints per call.
async function tokenPrices(mints) {
  const out = {};
  const sources = [];
  for (let i = 0; i < mints.length; i += 50) {
    const chunk = mints.slice(i, i + 50);
    const q = `/onchain/simple/networks/solana/token_price/${chunk.join(',')}?include_market_cap=true&include_24hr_vol=true&include_24hr_price_change=true&include_total_reserve_in_usd=true`;
    const { data, source } = await cg(q);
    sources.push(source);
    const a = data?.data?.attributes || {};
    for (const m of chunk) {
      const p = a.token_prices?.[m];
      if (p == null) continue;
      out[m] = {
        price: Number(p),
        change24h: a.h24_price_change_percentage?.[m] != null ? Number(a.h24_price_change_percentage[m]) : null,
        volume24h: a.h24_volume_usd?.[m] != null ? Number(a.h24_volume_usd[m]) : null,
        reserveUsd: a.total_reserve_in_usd?.[m] != null ? Number(a.total_reserve_in_usd[m]) : null,
      };
    }
  }
  return { prices: out, source: sources[0] || sourceOf('/onchain/simple/networks/solana/token_price/x') };
}

// Token metadata + security signals (mint/freeze authority, GT score, holders).
async function tokenInfo(mint) {
  const { data, source } = await cg(`/onchain/networks/solana/tokens/${mint}/info`, { ttl: 6 * 3600_000 });
  const a = data?.data?.attributes || {};
  return {
    source,
    name: a.name,
    symbol: a.symbol,
    image: a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
    coinId: a.coingecko_coin_id || null,
    gtScore: a.gt_score != null ? Number(a.gt_score) : null,
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    holders: a.holders?.count ?? null,
    top10Pct: a.holders?.distribution_percentage?.top_10 != null ? Number(a.holders.distribution_percentage.top_10) : null,
    isHoneypot: a.is_honeypot ?? null,
  };
}

// Deepest pool for a token: the exit route we size trades against.
async function topPool(mint) {
  const { data, source } = await cg(`/onchain/networks/solana/tokens/${mint}/pools?page=1&sort=h24_volume_usd_liquidity_desc`, { ttl: 10 * 60_000 });
  const pools = (data?.data || []).map((p) => ({
    address: p.attributes.address,
    name: p.attributes.name,
    reserveUsd: Number(p.attributes.reserve_in_usd || 0),
    volume24h: Number(p.attributes.volume_usd?.h24 || 0),
    dex: p.relationships?.dex?.data?.id || null,
  }));
  pools.sort((a, b) => b.reserveUsd - a.reserveUsd);
  return { pool: pools[0] || null, poolCount: pools.length, source };
}

// Set of Coingecko coin ids in the stablecoins category (top 250 by cap).
async function stablecoinIds() {
  const { data, source } = await cg('/coins/markets?vs_currency=usd&category=stablecoins&per_page=250&page=1', { ttl: 12 * 3600_000 });
  return { ids: new Set((data || []).map((c) => c.id)), source };
}

// Worst peak-to-trough drop over any 30-day window in the last 365 days.
async function worstDrawdown30d(coinId) {
  const { data, source } = await cg(`/coins/${coinId}/market_chart?vs_currency=usd&days=365&interval=daily`, { ttl: 6 * 3600_000 });
  const px = (data?.prices || []).map((p) => p[1]).filter((v) => v > 0);
  if (px.length < 40) return { drawdown: null, source };
  let worst = 0;
  for (let i = 0; i < px.length; i++) {
    let peak = px[i];
    for (let j = i + 1; j < Math.min(px.length, i + 31); j++) {
      if (px[j] > peak) peak = px[j];
      const dd = 1 - px[j] / peak;
      if (dd > worst) worst = dd;
    }
  }
  return { drawdown: worst, source, points: px.length };
}

// SOL price history for the hero chart.
async function solHistory(days = 90) {
  const { data, source } = await cg(`/coins/solana/market_chart?vs_currency=usd&days=${days}&interval=daily`, { ttl: 30 * 60_000 });
  return { prices: (data?.prices || []).map(([t, p]) => [t, Number(p.toFixed(4))]), source };
}

module.exports = { cg, tokenPrices, tokenInfo, topPool, stablecoinIds, worstDrawdown30d, solHistory, SOL_MINT, stats: () => ({ calls: callCount, cached: cache.size }) };
