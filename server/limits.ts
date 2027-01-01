// Limits that protect your Anthropic bill.
//
// The counts live in memory. That works because this server is one long-running
// Node.js process, so they carry over from one request to the next. They reset
// when the server restarts, and two copies of the server wouldn't share them: if
// you ever run several copies, move the counts to a shared store such as Redis.
//
// Days are UTC days, the same calendar Anthropic uses for its monthly limits.

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export type LimitCheck =
  | { allowed: true; remainingToday: number }
  | { allowed: false; reason: "per-minute" | "per-day"; retryAfterSeconds: number };

/** Counts each visitor's requests, per minute and per day. */
export class VisitorLimits {
  private readonly perMinute: number;
  private readonly perDay: number;
  private readonly now: () => number;

  private minute = -1;
  private readonly countsThisMinute = new Map<string, number>();
  private day = -1;
  private readonly countsToday = new Map<string, number>();

  constructor(options: { perMinute: number; perDay: number; now?: () => number }) {
    this.perMinute = options.perMinute;
    this.perDay = options.perDay;
    this.now = options.now ?? Date.now;
  }

  /** Counts one request for this visitor, unless it would take them over a limit. */
  tryConsume(visitorId: string): LimitCheck {
    const now = this.now();
    this.startNewWindows(now);

    const today = this.countsToday.get(visitorId) ?? 0;
    if (today >= this.perDay) {
      return { allowed: false, reason: "per-day", retryAfterSeconds: secondsUntilNextDay(now) };
    }
    const thisMinute = this.countsThisMinute.get(visitorId) ?? 0;
    if (thisMinute >= this.perMinute) {
      return { allowed: false, reason: "per-minute", retryAfterSeconds: secondsUntil(now, MINUTE_MS) };
    }

    this.countsToday.set(visitorId, today + 1);
    this.countsThisMinute.set(visitorId, thisMinute + 1);
    return { allowed: true, remainingToday: this.perDay - (today + 1) };
  }

  // When a new minute or day starts, the old counts are thrown away. That's also
  // what stops the maps from growing forever.
  private startNewWindows(now: number): void {
    const minute = Math.floor(now / MINUTE_MS);
    if (minute !== this.minute) {
      this.minute = minute;
      this.countsThisMinute.clear();
    }
    const day = Math.floor(now / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.countsToday.clear();
    }
  }
}

export interface Reservation {
  readonly amountUsd: number;
  readonly day: number;
}

/**
 * The most the server may spend on Claude per day, for all visitors together.
 *
 * Before each call, the server reserves the most that call could cost. Afterwards
 * it swaps the reservation for what the call really cost. Reserving first matters
 * when several requests arrive at once: each one sees the others' reservations,
 * so between them they can't go over the budget.
 */
export class DailyBudget {
  private readonly limitUsd: number;
  private readonly now: () => number;

  private day = -1;
  private spentUsd = 0;
  private reservedUsd = 0;

  constructor(options: { limitUsd: number; now?: () => number }) {
    this.limitUsd = options.limitUsd;
    this.now = options.now ?? Date.now;
  }

  /** Reserves `amountUsd`, or returns null if that would go over today's budget. */
  tryReserve(amountUsd: number): Reservation | null {
    this.startNewDay();
    if (this.spentUsd + this.reservedUsd + amountUsd > this.limitUsd) return null;
    this.reservedUsd += amountUsd;
    return { amountUsd, day: this.day };
  }

  /** Swaps a reservation for what the call really cost: 0 if nothing was billed. */
  settle(reservation: Reservation, actualUsd: number): void {
    this.startNewDay();
    // A reservation made before midnight was already cleared when the new day began.
    if (reservation.day === this.day) {
      this.reservedUsd = Math.max(0, this.reservedUsd - reservation.amountUsd);
    }
    this.spentUsd += actualUsd;
  }

  /** Today's spending so far, and the budget. */
  today(): { spentUsd: number; limitUsd: number } {
    this.startNewDay();
    return { spentUsd: this.spentUsd, limitUsd: this.limitUsd };
  }

  private startNewDay(): void {
    const day = Math.floor(this.now() / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.spentUsd = 0;
      this.reservedUsd = 0;
    }
  }
}

/** Whole seconds until the next UTC day starts. */
export function secondsUntilNextDay(now: number): number {
  return secondsUntil(now, DAY_MS);
}

function secondsUntil(now: number, period: number): number {
  return Math.ceil((period - (now % period)) / 1000);
}
