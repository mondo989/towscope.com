// Run: node --test tests/calc.test.js   (from the site folder)
const test = require("node:test");
const assert = require("node:assert");
const { calculate, formatMoney } = require("../assets/calc.js");

test("spec acceptance: 3,600 lb car, $225/net ton", () => {
  const r = calculate({ weightLbs: 3600, rate: 225, unit: "net_ton", transport: 45, otherCosts: 20, targetProfit: 100, askingPrice: 200 });
  assert.equal(r.payoutCents, 40500);
  assert.equal(r.maxOfferCents, 24000);
  assert.equal(r.profitAtAskCents, 14000);
});

test("same result at $252/gross ton and $11.25/cwt", () => {
  for (const [rate, unit] of [[252, "gross_ton"], [11.25, "cwt"], [0.1125, "lb"]]) {
    const r = calculate({ weightLbs: 3600, rate, unit, transport: 45, otherCosts: 20, targetProfit: 100, askingPrice: 200 });
    assert.equal(r.payoutCents, 40500, unit);
    assert.equal(r.maxOfferCents, 24000, unit);
  }
});

test("landing page example: Malibu 3,500 lb -> $248.75", () => {
  const r = calculate({ weightLbs: "3,500", rate: "$225", unit: "net_ton", transport: "45", targetProfit: "100" });
  assert.equal(formatMoney(r.payoutCents), "$393.75");
  assert.equal(formatMoney(r.maxOfferCents), "$248.75");
  assert.equal(r.profitAtAskCents, null);
});

test("negative ceiling reports a shortfall", () => {
  const r = calculate({ weightLbs: 1000, rate: 100, unit: "net_ton", transport: 45, targetProfit: 100 });
  assert.equal(r.maxOfferCents, null);
  assert.equal(r.shortfallCents, 9500);
});

test("missing and invalid inputs", () => {
  assert.equal(calculate({ rate: 225, unit: "net_ton" }).ok, false);
  assert.equal(calculate({ weightLbs: "abc", rate: 225, unit: "net_ton" }).ok, false);
  assert.equal(calculate({ weightLbs: 3000, rate: 225, unit: "furlong" }).ok, false);
  assert.equal(calculate({ weightLbs: 3000, rate: 225, unit: "net_ton", transport: -5 }).ok, false);
});
