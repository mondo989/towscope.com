// Run: node --test tests/   (from the site folder)
// Acceptance tests from TowScope-Tow-Job-Profit-Calculator.md.
const test = require("node:test");
const assert = require("node:assert");
const { calculate, formatMoney } = require("../assets/tow-calc.js");

// Baseline: 10 + 25 + 25 miles, 120 min, $3.80/gal, 8 MPG, $0.35/mi, $10 tolls, $60/h target.
const BASE = {
  mode: "offer", milesMethod: "total", miles: "60", minutes: "120",
  fuelPrice: "3.80", mpg: "8", maintenance: "0.35", extras: "10", target: "60",
  labor: "", overhead: "", feePct: ""
};
const run = (over) => calculate(Object.assign({}, BASE, over));
const $ = (c) => formatMoney(c);

test("offer $175", () => {
  const r = run({ payment: "175" });
  assert.ok(r.ok);
  assert.equal($(r.cents.fuel), "$28.50");
  assert.equal($(r.cents.maint), "$21.00");
  assert.equal($(r.cents.costs), "$59.50");
  assert.equal($(r.cents.left), "$115.50");
  assert.equal($(r.cents.perHour), "$57.75");
  assert.equal($(r.cents.minQuote), "$179.50");
  assert.equal($(r.cents.increase), "$4.50");
  assert.equal($(r.cents.breakEven), "$59.50");
  assert.equal(r.status, "below_target");
});

test("price a tow with no offer", () => {
  const r = run({ mode: "quote", payment: "" });
  assert.ok(r.ok);
  assert.equal($(r.cents.minQuote), "$179.50");
  assert.equal($(r.cents.breakEven), "$59.50");
  assert.equal(r.cents.left, undefined);
  assert.equal(r.cents.increase, undefined);
  assert.equal(r.waitMinutes, undefined);
  assert.equal(r.status, undefined);
});

test("offer $200: meets target, 20 extra minutes, below target at 141 min", () => {
  const r = run({ payment: "200" });
  assert.equal($(r.cents.left), "$140.50");
  assert.equal($(r.cents.perHour), "$70.25");
  assert.equal(r.status, "meets");
  assert.equal(r.waitMinutes, 20n);
  assert.equal(r.cents.increase, 0n);
  assert.equal(run({ payment: "200", minutes: "140" }).status, "meets");
  assert.equal(run({ payment: "200", minutes: "141" }).status, "below_target");
});

test("offer $50: below cost", () => {
  const r = run({ payment: "50" });
  assert.equal(r.status, "below_cost");
  assert.equal($(r.cents.left), "−$9.50");
  assert.equal($(r.cents.increase), "$129.50");
});

test("offer $175 with 10% fee", () => {
  const r = run({ payment: "175", feePct: "10" });
  assert.equal($(r.cents.left), "$98.00");
  assert.equal($(r.cents.perHour), "$49.00");
  assert.equal($(r.cents.breakEven), "$66.12");
  assert.equal($(r.cents.minQuote), "$199.45");
  assert.equal($(r.cents.increase), "$24.45");
  assert.equal($(r.cents.fee), "$17.50");
});

test("offer $175 with $20/h labor and $15 overhead", () => {
  // The brief lists $84.50 left / $42.25 an hour here, but its own formulas give
  // S = 175 − (49.50 + 10 + 15) − 20 × 2 = $60.50, consistent with its $234.50
  // minimum (175 − 234.50 = −59.50 = 60.50 − 120). The formulas win.
  const r = run({ payment: "175", labor: "20", overhead: "15" });
  assert.equal($(r.cents.left), "$60.50");
  assert.equal($(r.cents.perHour), "$30.25");
  assert.equal($(r.cents.minQuote), "$234.50");
});

test("total miles 60 equals legs 10/25/25, and methods never sum", () => {
  const a = run({ payment: "175" });
  const b = run({ payment: "175", milesMethod: "legs", miles: "60", legPickup: "10", legLoaded: "25", legReturn: "25" });
  const c = run({ payment: "175", milesMethod: "total", miles: "60", legPickup: "10", legLoaded: "25", legReturn: "25" });
  for (const k of ["left", "perHour", "minQuote", "costs", "increase"]) {
    assert.equal(b.cents[k], a.cents[k], k);
    assert.equal(c.cents[k], a.cents[k], k);
  }
});

test("offer $179.50 exactly meets target with zero extra minutes", () => {
  const r = run({ payment: "179.50" });
  assert.equal(r.status, "meets");
  assert.equal(r.waitMinutes, 0n);
  assert.equal(r.cents.increase, 0n);
});

test("invalid inputs name the field and suppress the result", () => {
  const cases = [
    [{ payment: "175", mpg: "0" }, "mpg"],
    [{ payment: "175", minutes: "0" }, "minutes"],
    [{ payment: "175", miles: "" }, "miles"],
    [{ payment: "175", feePct: "100" }, "feePct"],
    [{ payment: "" }, "payment"],
    [{ payment: "175", extras: "-5" }, "extras"],
    [{ payment: "abc" }, "payment"],
    [{ payment: "175", milesMethod: "legs", legPickup: "", legLoaded: "", legReturn: "" }, "legPickup"]
  ];
  for (const [over, field] of cases) {
    const r = run(over);
    assert.equal(r.ok, false, field);
    assert.equal(r.left, undefined);
    assert.ok(r.errors.some((e) => e.field === field), field + ": " + JSON.stringify(r.errors));
  }
});

test("explicit zeros are allowed: free job, zero-mile recovery", () => {
  const free = run({ payment: "0" });
  assert.ok(free.ok);
  assert.equal(free.status, "below_cost");
  const zeroMiles = run({ payment: "100", miles: "0", extras: "0" });
  assert.ok(zeroMiles.ok);
  assert.equal($(zeroMiles.cents.costs), "$0.00");
  assert.equal($(zeroMiles.cents.left), "$100.00");
});

test("no negative zero; zero target and labor hides wait allowance", () => {
  const r = run({ payment: "59.50", target: "0" });
  assert.equal($(r.cents.left), "$0.00");
  assert.equal(r.status, "meets");
  assert.equal(r.waitMinutes, null);
  assert.equal($(-0), "$0.00");
});

test("required charges round up, ordinary money to nearest cent", () => {
  // 1 mile at $1/gal and 3 MPG = $0.3333... of fuel.
  const r = run({ payment: "1", miles: "1", fuelPrice: "1", mpg: "3", maintenance: "0", extras: "0", target: "0", minutes: "60" });
  assert.equal($(r.cents.fuel), "$0.33"); // 0.333 -> nearest
  assert.equal($(r.cents.breakEven), "$0.34"); // required charge -> up
});
