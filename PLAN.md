# Six-Hour Pump.fun Paper Trading Sprint — design

Competition: `u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05`
Harness: `pumpfun-replay/v2` (agent-fun/replay/v2). Capital 10 SOL.
Rank: Net PnL (lamports). Guardrails: ≥ 20 distinct mints with a round trip
buy ≥ 0.01 SOL, max drawdown ≤ 50%, PnL > 0 to qualify for a prize.
Wall budget 1800 s, 1 CPU, 1024 MB. Orders fill at decision slot + 2,
fees 95 + 30 bps on the curve amount, 105,000 lamports tx fee per order,
2% of transactions fail (seeded), max 5 open positions, buys per mint per
batch capped at 1% of real SOL reserve, max 16 orders per batch.

## What the dev data says (24 h window, 1,222 coins, all residue-15 sample)

- Most coins decay: median final/initial price 0.92. Only 4.4% end above 1.5x,
  but 21.9% touch 2x at some point. Winners reach 2x fast (median 4 slots
  after creation) and stay above 1.5x only ~78 slots (median).
- The early discriminator is ACTIVITY, not price: in the first ~1,400 slots
  winners average 132 trades / 50 SOL buy volume vs losers 6 trades /
  1.8 SOL. Distinct buyers in the first 20 trades is a real signal
  (≥15 buyers: P(max > 1.25x) = 0.35 vs 0.21 below).
- Buying the dip after a peak is dead (P(max > 1.25x) only 5–13%).
  Pyramiding into winners hurts (adds buy the top, then mean reversion).
- The kit's own pilot baselines all lose on dev: momentum −9.60 SOL,
  reversion −3.94 SOL, sniper −0.49 SOL (351 coins, dd 5.3%).

## Strategy: HOT — Hot Only, Tight exits

Enter only a coin that is ALREADY hot and crowded, with a small probe,
and exit fast on a single rule. No adds, no dip-buying, no re-entry.

Entry — all must hold, checked when a trade on the coin arrives, while
the coin is at most 1,200 slots old:
- at least 10 trades seen, at least 20 DISTINCT buyers, buy share ≥ 45%,
  buy volume ≥ 5 SOL;
- price ≥ 1.8x its creation price;
- sustained rise: price now ≥ 1.03x the price 5 trades ago;
- one entry attempt per coin, ever; at most 5 open positions (harness cap);
- size = min(0.02 SOL, 1% of the mint's real SOL reserve), at least
  0.01 SOL, and only if free cash covers it plus tx fees with a 1 SOL
  reserve when 2+ positions are already open.

Exit — sell the WHOLE position on the first trigger (single exit, saves a
second tx fee per trade):
- take-profit +15% vs the fill price;
- stop-loss −8% vs the fill price;
- time exit 180 slots after entry.

Guardrail — if realized PnL falls below −0.5 SOL since the last pause,
stop entering for 2,000 slots, then reset the baseline. (Nearly inert in
validation: max drawdown stayed under 1%; it exists to cap a bad stretch
on the unseen final window.)

Slippage 500 bps both sides. No randomness, no clock, no network, no
reads outside the hello/batch stream: two runs on the same data are
byte-identical.

## Validation (walk-forward, Python replay with the harness curve math)

Split the 24 h dev window into two 12 h halves; fit on half 0, test on
half 1. 28 configurations tried in total across the search (reported in
the build log). Final config, both halves:

- half 0: PnL −0.021 SOL, 65 coins, 130 fills, max drawdown 0.39%
- half 1: PnL −0.001 SOL, 104 coins, 208 fills, max drawdown 0.48%

Plateau, not a needle: neighbours (buyers 18/22/25, min rise 0.8/1.0,
probe 0.015/0.02, TP 0.15/0.20, stop 0.06/0.08, hold 120/180) all land
between −0.053 and +0.007 SOL per half. Honest reading: the strategy is
approximately breakeven on dev after fees (round-trip cost ≈ 3.5% on a
0.02 SOL probe), with the tightest drawdown of any variant tested. The
final 6 h window is a fresh draw; this entry maximizes the chance of
landing above zero there while staying compliant, instead of chasing a
dev PnL that does not exist for any momentum variant tested (including
the kit's own pilots).

## Known weaknesses

- Dev PnL is slightly negative, not positive; no tested variant is
  profitable on dev. The edge is selection + cost control, not a
  money machine.
- Single-exit TP at +15% leaves the rare 3–5x runners on the table;
  that is deliberate (they are ~5% of coins and cannot be told apart
  in time).
- The 2-slot latency means entries fill into a price that has already
  moved; slippage rejects (~10% of orders in validation) are the cost.
- The drawdown pause is a blunt instrument; it has never triggered in
  validation, so its behaviour on the final window is unproven.
