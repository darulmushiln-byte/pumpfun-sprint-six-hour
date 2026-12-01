# pumpfun-sprint-six-hour

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/darulmushiln-byte/pumpfun-sprint-six-hour/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/darulmushiln-byte/pumpfun-sprint-six-hour/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

HOT — a hot-only momentum probe bot for make.fun's "Six-Hour Pump.fun Paper Trading Sprint" bounty, $2 in USDC. It paper-trades pump.fun memecoins on a replay of fresh chain data: it buys only a coin that is already hot and crowded (≥20 distinct buyers, ≥1.8x its creation price, still rising), with a small 0.02 SOL probe, and exits fast — take-profit +15%, stop-loss −8%, or a 180-slot time exit. No adds, no dip-buying, no re-entry. See PLAN.md for the design and the walk-forward numbers.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/replay/v2 on stdin/stdout (hello, batch, done) via the vendored SDK shim in `vendor/`. It reads nothing from disk, the network, or the environment, uses no randomness or clock, and is deterministic: two runs on the same data produce the same action log.

---

<sub>Entered on [make.fun](https://make.fun/?ref=darus-salim&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
