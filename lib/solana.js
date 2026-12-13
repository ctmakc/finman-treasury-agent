// Read-only Solana JSON-RPC: SOL balance + SPL token balances (Token and Token-2022).
// No keys, no signing. Works against the public mainnet endpoint by default.

const RPCS = (process.env.SOLANA_RPC_URLS || 'https://api.mainnet-beta.solana.com')
  .split(',').map((s) => s.trim()).filter(Boolean);

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

let rpcCalls = 0;

async function rpc(method, params) {
  let lastErr;
  for (const url of RPCS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(25_000),
        });
        rpcCalls++;
        if (res.status === 429) { lastErr = new Error('Solana RPC is rate-limiting this server; try again in a minute'); await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); continue; }
        const j = await res.json();
        if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
        return { result: j.result, endpoint: url };
      } catch (e) { lastErr = e; }
    }
  }
  throw lastErr || new Error('RPC unavailable');
}

function isAddress(s) { return typeof s === 'string' && B58.test(s.trim()); }

const walletCache = new Map();
async function readWallet(address) {
  if (!isAddress(address)) throw Object.assign(new Error('Not a Solana address'), { status: 400 });
  const hit = walletCache.get(address);
  if (hit && Date.now() - hit.at < 60_000) return hit.data;
  const data = await readWalletFresh(address);
  walletCache.set(address, { at: Date.now(), data });
  if (walletCache.size > 500) walletCache.delete(walletCache.keys().next().value);
  return data;
}

async function readWalletFresh(address) {
  const [bal, acct] = await Promise.all([
    rpc('getBalance', [address, { commitment: 'confirmed' }]),
    rpc('getAccountInfo', [address, { encoding: 'base64', dataSlice: { offset: 0, length: 0 }, commitment: 'confirmed' }]),
  ]);
  const t1 = await rpc('getTokenAccountsByOwner', [address, { programId: TOKEN_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const t2 = await rpc('getTokenAccountsByOwner', [address, { programId: TOKEN_2022 }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const holdings = new Map();
  for (const r of [t1, t2]) {
    for (const a of r.result.value || []) {
      const info = a.account?.data?.parsed?.info;
      if (!info) continue;
      const amt = info.tokenAmount;
      const ui = Number(amt.uiAmountString ?? amt.uiAmount ?? 0);
      if (!(ui > 0)) continue;
      const prev = holdings.get(info.mint) || { mint: info.mint, amount: 0, decimals: amt.decimals, accounts: 0 };
      prev.amount += ui;
      prev.accounts += 1;
      holdings.set(info.mint, prev);
    }
  }
  return {
    address,
    slot: bal.result.context?.slot ?? null,
    lamports: bal.result.value,
    sol: bal.result.value / 1e9,
    owner: acct.result?.value?.owner || null,
    executable: acct.result?.value?.executable || false,
    tokens: [...holdings.values()],
    endpoint: bal.endpoint,
  };
}

module.exports = { readWallet, isAddress, rpc, stats: () => ({ calls: rpcCalls }) };
