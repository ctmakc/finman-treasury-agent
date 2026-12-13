// Jupiter quote (read-only) used to verify a proposed swap against Coingecko's price.
const JUP = process.env.JUPITER_QUOTE_URL || 'https://lite-api.jup.ag/swap/v1/quote';

async function quote({ inputMint, outputMint, amountRaw, slippageBps = 50 }) {
  const url = `${JUP}?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw}&slippageBps=${slippageBps}&restrictIntermediateTokens=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Jupiter quote ${res.status}`);
  const q = await res.json();
  if (q.error) throw new Error(`Jupiter: ${q.error}`);
  return {
    inAmount: q.inAmount,
    outAmount: q.outAmount,
    priceImpactPct: q.priceImpactPct != null ? Number(q.priceImpactPct) * 100 : null,
    route: (q.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean),
    source: JUP,
  };
}

module.exports = { quote };
