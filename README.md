# Finman Treasury Agent

A treasury agent for small companies and DAOs that keep their money on Solana. Paste a wallet or a Squads vault address and the agent reads every balance on mainnet, prices each token with Coingecko, checks runway and risk against the policy you set, and drafts a rebalance that it has checked against a live Jupiter quote. Every figure it shows links to the data behind it, and the written memo is rejected if it contains a single number that is not in the agent’s fact sheet.

**Live app:** https://finman-treasury.mmix.biz
**Track:** Long Tail, AI Agents with Coingecko Data
**Demo video:** see the submission on Superteam Earn

![Result for a public wallet](docs/screenshots/result-1440.png)

## Who it is for

The finance lead of a small team whose treasury sits in a multisig: a founder who pays contractors in USDC, a DAO operator who holds the native token plus some SOL, a startup that raised in stablecoins and then picked up other tokens along the way. These people ask the same questions every week, such as how many months of payroll the stablecoins cover, what happens if the volatile part of the treasury has a bad month, and whether one token has grown into too large a share. Today the answers come from a spreadsheet that someone updates by hand from an explorer and a price site, so the agent does that work on demand and keeps watching afterwards.

## What the agent does

1. **Observe.** It reads SOL and every SPL and Token-2022 balance of the address from Solana mainnet over JSON-RPC, read only, at a known slot.
2. **Price.** It prices every mint with Coingecko onchain token prices and recognises stablecoins through Coingecko’s stablecoin category, so a new dollar token is picked up without a hardcoded list.
3. **Assess.** For the largest positions it pulls token security from Coingecko (mint and freeze authority, GT score, holder concentration), the deepest pool with its liquidity, and a year of daily prices.
4. **Decide.** It tests four rules from your policy: stablecoin runway against monthly burn, runway after a stress test in which each volatile asset repeats its worst 30-day fall of the past year, the largest single-asset share, and position size against the deepest pool.
5. **Verify.** When a rule is broken it sizes a move into USDC, caps the first tranche at 1% of the deepest pool’s liquidity, and asks Jupiter for a live quote. If the quote is more than 1% away from Coingecko’s price, the proposal is marked blocked, and it is marked ready only when the quote agrees.
6. **Write.** A language model phrases a short memo from the fact sheet alone. A grounding check extracts every number from the draft and compares it with the facts, so a draft with an invented figure is thrown away and a template memo takes its place. The interface shows which of the two the reader is looking at.
7. **Watch.** Any address can be put on watch, after which the server re-runs the agent every 30 minutes, keeps the runway history and logs every change in a check as an event, with optional alerts to Telegram.

The agent never asks for a signature and never moves funds. Its output for a multisig is a proposal text that signers can paste into Squads and review.

## How Coingecko API is used

Coingecko data drives every number in the product:

| What the agent needs | Endpoint |
|---|---|
| USD price, 24h change and liquidity for every mint in the wallet | `/onchain/simple/networks/solana/token_price/{addresses}` |
| Token security and holder concentration | `/onchain/networks/solana/tokens/{address}/info` |
| Deepest pool, used to size trades and measure exit liquidity | `/onchain/networks/solana/tokens/{address}/pools` |
| Stablecoin detection | `/coins/markets?category=stablecoins` |
| One year of prices for the stress test | `/coins/{id}/market_chart?days=365` |
| SOL chart on the first screen | `/coins/solana/market_chart?days=90` |

Responses are cached in memory for one minute to six hours depending on how fast the data changes, so a full check of a typical wallet costs about 15 to 30 calls and a repeat check within a minute costs almost nothing. The fact sheet under each result lists every figure with the endpoint it came from.

## How Solana is used

The agent reads the wallet straight from Solana mainnet (`getBalance`, `getTokenAccountsByOwner` for both token programs, `getAccountInfo`) and records the slot it read at. It works with an ordinary wallet or with a Squads vault address, since a vault holds its tokens the same way. Trade checks use Jupiter’s quote API on Solana mainnet, and the result is a Squads-ready proposal for signers who keep the final say.

## Run it yourself

Requirements: Node.js 20 or newer and a Coingecko API key (a free Demo key works for a few checks; the Analyst plan from the hackathon was used for the live app). There are no npm dependencies.

```bash
git clone https://github.com/ctmakc/finman-treasury-agent
cd finman-treasury-agent
cp .env.example .env        # put your Coingecko key in it
set -a; . ./.env; set +a
npm start                   # http://localhost:3000
```

The same check from the terminal:

```bash
node scripts/check.js <solana address> 20000   # 20000 = monthly burn in USD
```

Tests for the grounding check and policy parsing run with `npm test`. Docker users can build the included `Dockerfile`, which needs no build step.

Without `LLM_API_KEY` the memo comes from the template; with any OpenAI-compatible endpoint (the live app uses Groq’s `openai/gpt-oss-120b`) the model writes it and the grounding check decides whether it is shown. The public Solana RPC limits heavy use, so `SOLANA_RPC_URLS` takes a comma-separated list of your own endpoints.

## Screenshots

| First screen | Policy checks and proposal | Phone |
|---|---|---|
| ![First screen](docs/screenshots/hero-1440.png) | ![Checks](docs/screenshots/checks-1440.png) | ![Phone](docs/screenshots/result-390.png) |

## Built during the hackathon

This repository was started on 13 December 2026 for Long Tail, and everything in it was written for the hackathon. Finman is an existing personal and business finance app at finman.money; this agent is a separate project that shares only the brand colours and font with it.

## Limits

Tokens without a Coingecko price are left out of totals and counted in a separate line. The stress test uses each coin’s own history, so a token without a Coingecko coin page counts as zero in the stressed value, which is deliberately pessimistic. The watchlist on the demo server is stored in memory and a file inside the container, so it restarts when the app is redeployed.

Data provided by [CoinGecko](https://www.coingecko.com/en/api). MIT licence.
