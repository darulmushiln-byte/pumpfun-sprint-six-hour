// HOT — Hot Only, Tight exits.
//
// A pump.fun replay bot for agent-fun/replay/v2. It only buys a coin that
// is ALREADY hot and crowded, with a small probe, and it exits fast on one
// rule. No adds, no dip-buying, no re-entry to a coin, no randomness, no
// clock, no network: every decision comes from the hello/batch stream, so
// two runs on the same data produce the same action log.
//
// Entry (all must hold, checked when a trade on the coin arrives, while
// the coin is at most ENTRY_AGE_SLOTS old):
//   - at least MIN_TRADES trades, MIN_BUYERS distinct buyers, buy share
//     >= MIN_BUY_SHARE, buy volume >= MIN_BUY_VOL_LAMPORTS;
//   - price >= (1 + MIN_RISE) times its creation price;
//   - sustained rise: price now >= (1 + SUST_RISE) times the price 5
//     trades ago;
//   - one entry attempt per coin, ever; at most the harness cap of open
//     positions; size = min(PROBE, 1% of real reserve), at least MIN_BUY.
// Exit (sell the WHOLE position on the first trigger):
//   - take-profit TP vs the fill price, stop-loss STOP vs the fill price,
//     or time exit MAX_HOLD_SLOTS after entry.
// Guardrail: when realized PnL falls below -PAUSE_LOSS_LAMPORTS since the
// last pause, stop entering for COOLDOWN_SLOTS, then reset the baseline.

import {
  type Batch,
  type Bot,
  type BotState,
  type BuyInput,
  type Fill,
  type OrderInput,
  type SellInput,
} from './vendor/makefun-bot.ts';

export const LAMPORTS_PER_SOL = 1_000_000_000n;

// ---- entry ---------------------------------------------------------------
const ENTRY_AGE_SLOTS = 1200;
const MIN_TRADES = 10;
const MIN_BUYERS = 20;
const MIN_BUY_SHARE = 0.45;
const MIN_BUY_VOL_LAMPORTS = 5n * LAMPORTS_PER_SOL;
const MIN_RISE = 0.8;
const SUST_RISE = 0.03;
const PROBE_LAMPORTS = 20_000_000n; // 0.02 SOL
const MIN_BUY_LAMPORTS = 10_000_000n; // 0.01 SOL: the round-trip bar
const CASH_RESERVE_LAMPORTS = 1n * LAMPORTS_PER_SOL;

// ---- exit ----------------------------------------------------------------
const TAKE_PROFIT = 0.15;
const STOP_LOSS = 0.08;
const MAX_HOLD_SLOTS = 180;

// ---- guardrail -----------------------------------------------------------
const PAUSE_LOSS_LAMPORTS = 500_000_000n; // 0.5 SOL of realized loss
const COOLDOWN_SLOTS = 2000;

// ---- protocol ------------------------------------------------------------
const MAX_SLIPPAGE_BPS = 500;

interface CoinStat {
  createdSlot: number | null;
  firstPrice: number;
  trades: number;
  buys: number;
  buyVol: bigint;
  buyers: Set<string>;
  hist: number[];
  tried: boolean;
  complete: boolean;
}

interface OpenPosition {
  entrySlot: number;
  entryPrice: number;
}

function curvePrice(state: BotState, mint: string): number | null {
  const c = state.curves.get(mint);
  if (c === undefined || c.complete) return null;
  if (c.virtual_token_reserves === 0n) return null;
  return Number(c.virtual_quote_reserves) / Number(c.virtual_token_reserves);
}

export function createBot(): Bot {
  const coins = new Map<string, CoinStat>();
  const open = new Map<string, OpenPosition>();
  const buyCost = new Map<string, bigint>();
  const sellProceeds = new Map<string, bigint>();
  let realized = 0n;
  let pausedUntil = -1;

  function statFor(mint: string): CoinStat {
    let s = coins.get(mint);
    if (s === undefined) {
      s = {
        createdSlot: null,
        firstPrice: 0,
        trades: 0,
        buys: 0,
        buyVol: 0n,
        buyers: new Set<string>(),
        hist: [],
        tried: false,
        complete: false,
      };
      coins.set(mint, s);
    }
    return s;
  }

  // Fold this batch's fills into the realized-PnL ledger and the open book.
  function foldFills(state: BotState, fills: Fill[]): void {
    for (const f of fills) {
      if (f.status === 'failed') {
        realized -= BigInt(f.tx_fee_lamports);
        continue;
      }
      if (f.status !== 'filled') continue;
      const txFee = BigInt(f.tx_fee_lamports);
      if (f.side === 'buy') {
        const paid = BigInt(f.quote_lamports) + txFee;
        buyCost.set(f.mint, (buyCost.get(f.mint) ?? 0n) + paid);
        // Implied average execution price: curve quote over tokens.
        const tokens = BigInt(f.token_amount);
        if (tokens > 0n) {
          const curveQuote = BigInt(f.quote_lamports) - BigInt(f.fee_lamports);
          const fillPrice = Number(curveQuote) / Number(tokens);
          const prev = open.get(f.mint);
          if (prev === undefined) {
            open.set(f.mint, { entrySlot: state.slot, entryPrice: fillPrice });
          } else {
            // Defensive blend (one attempt per coin, so this is rare).
            const held = state.positions.get(f.mint);
            const heldTokens = held === undefined ? 0n : BigInt(held.token_amount);
            const before = heldTokens - tokens;
            if (before > 0n && heldTokens > 0n) {
              prev.entryPrice =
                (prev.entryPrice * Number(before) + fillPrice * Number(tokens)) /
                Number(heldTokens);
            } else {
              prev.entryPrice = fillPrice;
            }
          }
        }
      } else {
        const received = BigInt(f.quote_lamports) - txFee;
        sellProceeds.set(f.mint, (sellProceeds.get(f.mint) ?? 0n) + received);
      }
    }
    // Close the ledger for positions that are gone with no sell pending.
    for (const mint of [...open.keys()]) {
      if (state.positions.has(mint)) continue;
      let sellPending = false;
      for (const p of state.pending.values()) {
        if (p.order.mint === mint && p.order.side === 'sell') {
          sellPending = true;
          break;
        }
      }
      if (sellPending) continue;
      realized += (sellProceeds.get(mint) ?? 0n) - (buyCost.get(mint) ?? 0n);
      sellProceeds.delete(mint);
      buyCost.delete(mint);
      open.delete(mint);
    }
  }

  function foldEvents(batch: Batch): void {
    for (const e of batch.events) {
      const s = statFor(e.mint);
      if (e.event === 'CreateEvent') {
        s.createdSlot = e.slot;
        s.firstPrice =
          Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
      } else if (e.event === 'TradeEvent') {
        const price =
          Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        if (s.firstPrice === 0) s.firstPrice = price;
        s.trades += 1;
        if (e.is_buy) {
          s.buys += 1;
          s.buyVol += BigInt(e.quote_amount);
          s.buyers.add(e.user);
        }
        s.hist.push(price);
        if (s.hist.length > 12) s.hist.splice(0, s.hist.length - 12);
      } else {
        s.complete = true;
      }
    }
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      foldFills(state, batch.fills);
      foldEvents(batch);

      const slot = batch.slot;
      const caps = state.hello.caps;
      const txFee = state.txFeeLamports();
      const orders: OrderInput[] = [];

      // Guardrail: pause entries after a bad stretch, then reset.
      if (realized < -PAUSE_LOSS_LAMPORTS && slot >= pausedUntil) {
        pausedUntil = slot + COOLDOWN_SLOTS;
        realized = 0n;
      }

      // ---- exits: sell the whole position on the first trigger ----------
      for (const [mint, holding] of state.positions) {
        const pos = open.get(mint);
        if (pos === undefined) continue;
        let sellPending = false;
        for (const p of state.pending.values()) {
          if (p.order.mint === mint && p.order.side === 'sell') {
            sellPending = true;
            break;
          }
        }
        if (sellPending) continue;
        const mark = curvePrice(state, mint);
        if (mark === null || pos.entryPrice <= 0) continue;
        const ret = mark / pos.entryPrice - 1;
        const age = slot - pos.entrySlot;
        if (ret <= -STOP_LOSS || ret >= TAKE_PROFIT || age >= MAX_HOLD_SLOTS) {
          const tokens = BigInt(holding.token_amount);
          if (tokens <= 0n) continue;
          const sell: SellInput = {
            side: 'sell',
            mint,
            token_amount: tokens,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          };
          orders.push(sell);
        }
      }

      // ---- entries -------------------------------------------------------
      if (slot < pausedUntil) return orders;
      let freeSlots = caps.max_open_positions - state.committedPositionCount();
      if (freeSlots <= 0) return orders;
      let plannedCash = state.freeCashLamports();

      for (const e of batch.events) {
        if (orders.length >= caps.max_orders_per_batch) break;
        if (freeSlots <= 0) break;
        const mint = e.mint;
        const s = coins.get(mint);
        if (s === undefined || s.tried || s.complete) continue;
        if (s.createdSlot === null) continue;
        const age = slot - s.createdSlot;
        if (age < 0 || age > ENTRY_AGE_SLOTS) continue;
        if (s.trades < MIN_TRADES) continue;
        if (s.firstPrice <= 0) continue;
        const lastPrice = s.hist.length > 0 ? s.hist[s.hist.length - 1]! : 0;
        if (lastPrice <= 0) continue;
        if (lastPrice / s.firstPrice - 1 < MIN_RISE) continue;
        if (s.hist.length < 6) continue;
        const fiveAgo = s.hist[s.hist.length - 6]!;
        if (!(lastPrice > fiveAgo * (1 + SUST_RISE))) continue;
        if (s.buys / Math.max(1, s.trades) < MIN_BUY_SHARE) continue;
        if (s.buyVol < MIN_BUY_VOL_LAMPORTS) continue;
        if (s.buyers.size < MIN_BUYERS) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const cap = state.maxBuyLamports(mint);
        if (cap <= 0n) continue;
        const size = PROBE_LAMPORTS < cap ? PROBE_LAMPORTS : cap;
        if (size < MIN_BUY_LAMPORTS) continue;
        if (state.cash - size - txFee < CASH_RESERVE_LAMPORTS && freeSlots <= 3) continue;
        if (plannedCash < size + txFee) continue;
        s.tried = true;
        const buy: BuyInput = {
          side: 'buy',
          mint,
          quote_lamports: size,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        };
        orders.push(buy);
        plannedCash -= size + txFee;
        freeSlots -= 1;
      }
      return orders;
    },
  };
}
