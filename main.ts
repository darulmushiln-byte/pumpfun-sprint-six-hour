// Six-Hour Pump.fun Paper Trading Sprint — HOT bot.
//
// Entrypoint: speaks agent-fun/replay/v2 on stdin/stdout via the vendored
// SDK shim (vendor/makefun-bot.ts, a byte-identical copy of the kit's
// sdk/ts/makefun-bot.ts). All trading logic lives in strategy.ts
// (createBot): a hot-only momentum probe with tight exits — see PLAN.md
// for the design and the walk-forward numbers behind it.
//
// Run by the grader as `node main.ts`. It reads nothing from disk, the
// network, or the environment, keeps no state between runs, and uses no
// randomness or clock, so two runs on the same data are byte-identical.

import { runBot } from './vendor/makefun-bot.ts';
import { createBot } from './strategy.ts';

await runBot(createBot());
