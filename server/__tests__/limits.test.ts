import { describe, it, expect } from "vitest";
import { DailyBudget, VisitorLimits, secondsUntilNextDay } from "../limits.ts";

const MINUTE = 60_000;

/** A clock the test moves by hand. Starts at noon UTC on 26 December 2026. */
function fakeClock(start = Date.UTC(2026, 11, 26, 12, 0, 0)) {
  let time = start;
  return {
    now: () => time,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe("VisitorLimits", () => {
  it("allows perMinute requests, then asks the visitor to wait for the next minute", () => {
    const clock = fakeClock();
    const limits = new VisitorLimits({ perMinute: 2, perDay: 10, now: clock.now });

    expect(limits.tryConsume("a")).toEqual({ allowed: true, remainingToday: 9 });
    expect(limits.tryConsume("a")).toEqual({ allowed: true, remainingToday: 8 });
    expect(limits.tryConsume("a")).toEqual({
      allowed: false,
      reason: "per-minute",
      retryAfterSeconds: 60,
    });

    clock.advance(MINUTE);
    expect(limits.tryConsume("a")).toEqual({ allowed: true, remainingToday: 7 });
  });

  it("counts each visitor separately", () => {
    const limits = new VisitorLimits({ perMinute: 1, perDay: 10, now: fakeClock().now });

    expect(limits.tryConsume("a").allowed).toBe(true);
    expect(limits.tryConsume("a").allowed).toBe(false);
    expect(limits.tryConsume("b").allowed).toBe(true);
  });

  it("stops a visitor at perDay until the next UTC day", () => {
    const clock = fakeClock(Date.UTC(2026, 11, 26, 23, 58, 30));
    const limits = new VisitorLimits({ perMinute: 10, perDay: 2, now: clock.now });

    limits.tryConsume("a");
    clock.advance(MINUTE);
    limits.tryConsume("a");
    expect(limits.tryConsume("a")).toEqual({
      allowed: false,
      reason: "per-day",
      retryAfterSeconds: 30,
    });

    clock.advance(30_000); // midnight UTC
    expect(limits.tryConsume("a")).toEqual({ allowed: true, remainingToday: 1 });
  });

  it("doesn't count a refused request", () => {
    const clock = fakeClock();
    const limits = new VisitorLimits({ perMinute: 1, perDay: 3, now: clock.now });

    limits.tryConsume("a");
    limits.tryConsume("a"); // refused: over the per-minute limit
    clock.advance(MINUTE);
    expect(limits.tryConsume("a")).toEqual({ allowed: true, remainingToday: 1 });
  });
});

describe("DailyBudget", () => {
  it("refuses a reservation that would go over the budget", () => {
    const budget = new DailyBudget({ limitUsd: 1, now: fakeClock().now });

    expect(budget.tryReserve(0.6)).not.toBeNull();
    expect(budget.tryReserve(0.6)).toBeNull();
    expect(budget.tryReserve(0.4)).not.toBeNull();
  });

  it("swaps a reservation for the real cost", () => {
    const budget = new DailyBudget({ limitUsd: 1, now: fakeClock().now });

    const reservation = budget.tryReserve(0.6);
    if (!reservation) throw new Error("expected a reservation");
    budget.settle(reservation, 0.1);

    expect(budget.today()).toEqual({ spentUsd: 0.1, limitUsd: 1 });
    expect(budget.tryReserve(0.8)).not.toBeNull();
  });

  it("frees the whole reservation when a call fails and costs nothing", () => {
    const budget = new DailyBudget({ limitUsd: 1, now: fakeClock().now });

    const reservation = budget.tryReserve(0.9);
    if (!reservation) throw new Error("expected a reservation");
    budget.settle(reservation, 0);

    expect(budget.tryReserve(0.9)).not.toBeNull();
  });

  it("starts again at zero on a new UTC day", () => {
    const clock = fakeClock();
    const budget = new DailyBudget({ limitUsd: 1, now: clock.now });

    const reservation = budget.tryReserve(1);
    if (!reservation) throw new Error("expected a reservation");
    budget.settle(reservation, 1);
    expect(budget.tryReserve(0.01)).toBeNull();

    clock.advance(12 * 60 * MINUTE); // midnight UTC
    expect(budget.today().spentUsd).toBe(0);
    expect(budget.tryReserve(0.01)).not.toBeNull();
  });

  it("counts a call that started yesterday toward today, without freeing today's reservations", () => {
    const clock = fakeClock(Date.UTC(2026, 11, 26, 23, 59, 59));
    const budget = new DailyBudget({ limitUsd: 1, now: clock.now });

    const lateCall = budget.tryReserve(0.5);
    if (!lateCall) throw new Error("expected a reservation");
    clock.advance(2_000); // the call finishes after midnight
    const newCall = budget.tryReserve(0.5);
    budget.settle(lateCall, 0.2);

    expect(newCall).not.toBeNull();
    expect(budget.today().spentUsd).toBeCloseTo(0.2);
    expect(budget.tryReserve(0.31)).toBeNull(); // 0.2 spent + 0.5 still reserved
  });
});

describe("secondsUntilNextDay", () => {
  it("counts the seconds to midnight UTC", () => {
    expect(secondsUntilNextDay(Date.UTC(2026, 11, 26, 23, 0, 0))).toBe(3600);
  });
});
