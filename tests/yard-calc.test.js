// tests/yard-calc.test.js — run with: node --test tests/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const Y = require("../assets/yard-calc.js");
const X = require("../assets/exact.js");

// The playbook's two-yard example: 3,600 lb, $75 target, $230 asking price.
// Truck: $3.60/gal, 8 MPG, $0.30/mi maintenance, $20/hr time.
// Yard A: 20 trip miles, 60 min -> $15 + $20 = $35 haul.
// Yard B: 60 trip miles, 150 min -> $45 + $50 = $95 haul.
function example(over) {
  return Object.assign({
    weightLbs: "3600", askingPrice: "230", targetProfit: "75",
    fuelPrice: "3.60", mpg: "8", maintenance: "0.30", timeRate: "20",
    yards: [
      { name: "Yard A", pricing: "rate", rate: "200", unit: "net_ton", deductions: "10", miles: "20", minutes: "60" },
      { name: "Yard B", pricing: "rate", rate: "225", unit: "net_ton", deductions: "15", miles: "60", minutes: "150" }
    ]
  }, over || {});
}
const c = (r, i, k) => r.yards[i].cents[k];

test("playbook example: A wins by $20 despite the lower rate", () => {
  const r = Y.calculate(example());
  assert.equal(r.ok, true);
  assert.equal(c(r, 0, "gross"), 36000n);
  assert.equal(c(r, 1, "gross"), 40500n);
  assert.equal(c(r, 0, "haul"), 3500n);
  assert.equal(c(r, 1, "haul"), 9500n);
  assert.equal(c(r, 0, "left"), 31500n);
  assert.equal(c(r, 1, "left"), 29500n);
  assert.equal(c(r, 0, "maxOffer"), 24000n);
  assert.equal(c(r, 1, "maxOffer"), 22000n);
  assert.equal(c(r, 0, "atAsk"), 8500n);
  assert.equal(c(r, 1, "atAsk"), 6500n);
  assert.equal(r.best, 0);
  assert.equal(r.leadCents, 2000n);
  assert.deepEqual(r.higherGross, [1]);
});

test("reverse answers: rate to tie and extra trip miles", () => {
  const r = Y.calculate(example());
  // B needs 225 + 20 x 2000 / 3600 = 236.111... -> $236.12 rounded up
  assert.equal(r.yards[1].tieAt.rateCentsUp, 23612n);
  assert.equal(r.yards[1].tieAt.increaseCentsUp, 1112n);
  // A costs $0.75/mi + (1 h / 20 mi) x $20 = $1.75 per trip mile; $20 / 1.75 = 11.4 -> 11
  assert.equal(r.extraMiles, 11n);
});

test("max offer rounds down and shows a shortfall when the target can't be met", () => {
  const r = Y.calculate(example({ targetProfit: "314.999" }));
  assert.equal(c(r, 0, "maxOffer"), 0n); // 0.001 -> 0 cents, never up
  const s = Y.calculate(example({ targetProfit: "400" }));
  assert.equal(s.yards[0].maxOffer, null);
  assert.equal(c(s, 0, "shortfall"), 8500n);
});

test("flat price yard ignores weight; other units divide correctly", () => {
  const r = Y.calculate(example({ yards: [
    { pricing: "flat", flat: "350", deductions: "0", miles: "10", minutes: "30" },
    { pricing: "rate", rate: "10", unit: "cwt", deductions: "0", miles: "0", minutes: "0" },
    { pricing: "rate", rate: "250", unit: "gross_ton", deductions: "0" }
  ] }));
  assert.equal(r.ok, true);
  assert.equal(c(r, 0, "gross"), 35000n);
  assert.equal(c(r, 1, "gross"), 36000n); // 3600 / 100 x 10
  assert.equal(c(r, 2, "gross"), 40179n); // 3600 x 250 / 2240 = 401.785...
  assert.equal(r.yards[0].name, "Yard A");
  assert.equal(r.best, 2);
  assert.equal(r.yards[0].tieAt.kind, "flat");
});

test("parts sold separately: weight comes off, value is added once", () => {
  const r = Y.calculate(example({ partsValue: "60", partsWeight: "100" }));
  // A: 3500 lb x $0.10 = 350 - 10 + 60 - 35 = 365
  assert.equal(c(r, 0, "gross"), 35000n);
  assert.equal(c(r, 0, "left"), 36500n);
  const bad = Y.calculate(example({ partsWeight: "3600" }));
  assert.equal(bad.ok, false);
  assert.equal(bad.errors[0].field, "partsWeight");
});

test("validation: weight needed for rate yards, MPG needed for trips, two yards", () => {
  let r = Y.calculate(example({ weightLbs: "" }));
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].field, "weightLbs");
  r = Y.calculate(example({ mpg: "0" }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.field === "mpg"));
  r = Y.calculate(example({ yards: [example().yards[0]] }));
  assert.equal(r.ok, false);
  r = Y.calculate(example({ yards: [{ pricing: "rate", rate: "-5", unit: "net_ton" }, example().yards[1]] }));
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].yard, 0);
  // Weight not needed when every yard is flat; no trips means no MPG needed.
  r = Y.calculate({ weightLbs: "", targetProfit: "50", yards: [{ pricing: "flat", flat: "300" }, { pricing: "flat", flat: "320", deductions: "25" }] });
  assert.equal(r.ok, true);
  assert.equal(r.best, 0);
  assert.equal(r.leadCents, 500n);
});

test("ties are reported and keep entry order", () => {
  const r = Y.calculate(example({ yards: [
    { pricing: "rate", rate: "200", unit: "net_ton" }, { pricing: "rate", rate: "200", unit: "net_ton" }
  ] }));
  assert.equal(r.tie, true);
  assert.equal(r.best, 0);
  assert.equal(r.extraMiles, null);
});

test("sensitivity: 200 lb lighter, 10% lower rates, fuel +$0.50", () => {
  const rows = Y.sensitivity(example());
  const by = Object.fromEntries(rows.map(x => [x.key, x.r]));
  assert.equal(c(by.lighter, 0, "left"), 29500n); // 340 - 10 - 35
  assert.equal(c(by.lighter, 0, "atAsk"), 6500n); // below the $75 target
  assert.equal(c(by.rates, 1, "left"), 25450n);   // 364.50 - 15 - 95
  // +$0.50/gal: A 20 mi / 8 = 2.5 gal -> +$1.25
  assert.equal(c(by.fuel, 0, "left"), 31375n);
});
