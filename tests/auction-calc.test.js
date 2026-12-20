// tests/auction-calc.test.js — run with: node --test tests/*.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../assets/auction-calc.js");
const X = require("../assets/exact.js");

const money = (c) => (c === null || c === undefined ? c : X.formatMoney(c));

// Playbook example: proceeds 1200, profit 250, fixed 180, premium 10%, budget 1000.
const playbook = {
  proceedsMode: "resale", expectedSale: "1200", sellingCosts: "", profit: "250",
  premiumPct: "10", premiumMin: "", flatFees: "180", haulMethod: "direct", haul: "",
  budget: "1000", increment: "0.01"
};

test("playbook example: profit ceiling binds at $700", () => {
  const r = A.calculate(playbook);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.equal(money(r.cents.profitCeiling), "$700.00");
  assert.equal(money(r.cents.cashCeiling), "$745.45"); // 820 / 1.1 = 745.4545..., rounded down
  assert.equal(money(r.cents.maxBid), "$700.00");
  assert.equal(r.binding, "profit");
  assert.equal(money(r.atMax.cents.total), "$950.00");
  assert.equal(money(r.atMax.cents.profit), "$250.00");
  assert.equal(money(r.atMax.cents.fee), "$70.00");
});

test("bids are floored to the increment", () => {
  const r = A.calculate(Object.assign({}, playbook, { increment: "25", budget: "" }));
  assert.equal(money(r.cents.maxBid), "$700.00");
  const r2 = A.calculate(Object.assign({}, playbook, { increment: "25", budget: "", profit: "240" }));
  // (1200-240-180)/1.1 = 709.09 -> 700 on a $25 grid
  assert.equal(money(r2.cents.maxBid), "$700.00");
  assert.equal(money(r2.atNext.cents.hammer), "$725.00");
  assert.ok(r2.atNext.cents.profit < 24000n);
  // blank increment means whole dollars
  const r3 = A.calculate(Object.assign({}, playbook, { increment: "", budget: "", profit: "240" }));
  assert.equal(money(r3.cents.maxBid), "$709.00");
});

test("next-increment invoice shows profit at one more bid", () => {
  const r = A.calculate(Object.assign({}, playbook, { increment: "50", budget: "" }));
  assert.equal(money(r.cents.maxBid), "$700.00");
  assert.equal(money(r.atNext.cents.hammer), "$750.00");
  assert.equal(money(r.atNext.cents.fee), "$75.00");
  assert.equal(money(r.atNext.cents.total), "$1,005.00");
  assert.equal(money(r.atNext.cents.profit), "$195.00");
});

test("absolute limit is the break-even bid", () => {
  const r = A.calculate(Object.assign({}, playbook, { budget: "" }));
  // (1200-180)/1.1 = 927.27
  assert.equal(money(r.cents.absoluteLimit), "$927.27");
});

test("cash ceiling binds when budget is tight", () => {
  const r = A.calculate(Object.assign({}, playbook, { budget: "900" }));
  // (900-180)/1.1 = 654.54
  assert.equal(money(r.cents.maxBid), "$654.54");
  assert.equal(r.binding, "cash");
});

test("a $0 bid can still lose money", () => {
  const r = A.calculate(Object.assign({}, playbook, { expectedSale: "150", budget: "" }));
  assert.ok(r.ok);
  assert.equal(r.cents.maxBid, null);
  assert.equal(r.cents.absoluteLimit, null);
  assert.equal(money(r.atZero.cents.profit), "−$30.00");
  assert.equal(r.binding, "profit");
});

test("minimum buyer fee applies below the percentage", () => {
  const r = A.calculate({
    proceedsMode: "scrap", weightLbs: "4200", rate: "220", unit: "net_ton", deductions: "12",
    profit: "100", premiumPct: "12.5", premiumMin: "60", flatFees: "85", haulMethod: "direct",
    haul: "45", budget: "400", increment: "25"
  });
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.equal(money(r.cents.gross), "$462.00");
  assert.equal(money(r.cents.proceeds), "$450.00");
  assert.equal(money(r.cents.maxBid), "$150.00");
  assert.equal(money(r.atMax.cents.fee), "$60.00");
  assert.equal(money(r.atMax.cents.total), "$340.00");
  assert.equal(money(r.atMax.cents.profit), "$110.00");
  assert.equal(money(r.atNext.cents.profit), "$85.00");
  assert.equal(money(r.cents.absoluteLimit), "$250.00");
  assert.equal(money(r.cents.cashCeiling), "$200.00");
  assert.equal(r.binding, "profit");
});

test("sales tax applies to hammer plus buyer fee", () => {
  const r = A.calculate(Object.assign({}, playbook, { taxPct: "6", budget: "", increment: "0.01" }));
  // H*1.1*1.06 <= 770 -> H <= 660.37...
  assert.equal(money(r.cents.maxBid), "$660.37");
  assert.equal(money(r.atMax.cents.tax), "$43.58"); // 0.06 * 726.407
});

test("tier table: fee from the first matching row, provisional above the top", () => {
  const base = Object.assign({}, playbook, { premiumPct: "", budget: "", increment: "1",
    tierUp0: "500", tierFee0: "100", tierUp1: "1000", tierFee1: "150" });
  const r = A.calculate(base);
  assert.ok(r.ok, JSON.stringify(r.errors));
  // 1200-250-180 = 770 for H + fee. H<=500: fee 100 -> H 500 fits (600). H in 501..1000: fee 150 -> H<=620.
  assert.equal(money(r.cents.maxBid), "$620.00");
  assert.equal(money(r.atMax.cents.fee), "$150.00");
  assert.equal(r.provisional, false);
  const r2 = A.calculate(Object.assign({}, base, { tierUp1: "600" }));
  // H 601+ is beyond the table: top fee assumed, flagged provisional
  assert.equal(money(r2.cents.maxBid), "$620.00");
  assert.equal(r2.provisional, true);
  assert.equal(money(r2.tableTop), "$600.00");
});

test("tier table validation", () => {
  const bad = A.calculate(Object.assign({}, playbook, { tierUp0: "500", tierFee0: "100", tierUp1: "400", tierFee1: "150" }));
  assert.equal(bad.ok, false);
  assert.equal(bad.errors[0].field, "tierUp1");
  const drop = A.calculate(Object.assign({}, playbook, { tierUp0: "500", tierFee0: "100", tierUp1: "900", tierFee1: "90" }));
  assert.equal(drop.errors[0].field, "tierFee1");
  const half = A.calculate(Object.assign({}, playbook, { tierUp0: "500" }));
  assert.equal(half.errors[0].field, "tierFee0");
});

test("haul from trip miles and truck costs", () => {
  const r = A.calculate(Object.assign({}, playbook, {
    flatFees: "100", haulMethod: "trip", tripMiles: "40", tripMinutes: "90",
    fuelPrice: "3.80", mpg: "8", maintenance: "0.35", labor: "20", budget: ""
  }));
  assert.ok(r.ok, JSON.stringify(r.errors));
  // 40/8*3.80 = 19.00; 40*0.35 = 14.00; 1.5h*20 = 30.00 -> 63.00
  assert.equal(money(r.cents.haul), "$63.00");
  assert.equal(money(r.cents.fixed), "$163.00");
});

test("validation messages", () => {
  const r = A.calculate({ proceedsMode: "scrap", unit: "net_ton", profit: "", increment: "0" });
  assert.equal(r.ok, false);
  const fields = r.errors.map((e) => e.field);
  ["weightLbs", "rate", "profit", "increment"].forEach((f) => assert.ok(fields.includes(f), f));
  const neg = A.calculate(Object.assign({}, playbook, { flatFees: "-5" }));
  assert.equal(neg.errors[0].msg, "Flat auction fees can't be negative.");
  const pct = A.calculate(Object.assign({}, playbook, { premiumPct: "100" }));
  assert.equal(pct.errors[0].field, "premiumPct");
});

test("sensitivity adjustments", () => {
  const scrap = {
    proceedsMode: "scrap", weightLbs: "4200", rate: "220", unit: "net_ton", deductions: "12",
    profit: "100", premiumPct: "12.5", premiumMin: "60", flatFees: "85", haulMethod: "direct",
    haul: "45", budget: "400", increment: "25"
  };
  const low = A.calculate(scrap, { proceedsFactor: X.Q(9, 10) }); // proceeds 405 -> H+fee <= 175 -> H 115 -> 100
  assert.equal(money(low.cents.maxBid), "$100.00");
  const haul = A.calculate(scrap, { haulAdd: 30 }); // H+fee <= 190 -> 130 -> 125
  assert.equal(money(haul.cents.maxBid), "$125.00");
  const light = A.calculate(scrap, { weightAdd: -200 }); // 4000 lb -> 440-12 = 428 -> H+fee <= 198 -> 138 -> 125
  assert.equal(money(light.cents.maxBid), "$125.00");
});
