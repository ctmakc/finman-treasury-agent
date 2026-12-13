# Finman Treasury Agent — design decision (locked 2026-12-13)

**Inheritance, not a new direction.** This is a Finman product, so it keeps the Finman
"STATEMENT DESK" brand: stone ground `#F2F4F3`, panels `#FCFDFC`, ink `#10201B`, money green
`#0E7A5A` for action and passing checks, spend red `#C9502F` only for breaches, warn `#B7791F`.
Geologica 400–700 (self-hosted woff2), tabular figures on every number.

**New signature for this product: receipts.** Every figure the agent shows carries a small
`F12` chip; hover or tap shows the fact label and the exact source (Coingecko endpoint,
Solana RPC slot, Jupiter quote, or "derived"). The memo is the same: figures with chips, and a
grounding badge that says how many figures were traced.

**Second element: the runway ruler.** One horizontal ruler in months: a solid bar for
stablecoin runway, a ghost bar for runway after the stress test, a tick for the policy floor.

**Layout.** Ruled rows, no card grid. Hero is a 5/7 split: left the check form, right a live
canvas chart of SOL over 90 days from Coingecko (the hero picture is real data). Results read
top to bottom like a memo: agent log → ruler → checks → positions → proposal → memo → facts.

**Motion.** Bars grow `scaleX` 420ms `cubic-bezier(.22,1,.36,1)`; agent log rows settle one by
one in the order and timing the agent reported; reduced motion turns both off.
