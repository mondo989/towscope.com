// Run: node --test tests/convert.test.js   (from the site folder)
const test = require("node:test");
const assert = require("node:assert");
const { convert, valueAt, parseDecimal, priceNeeded } = require("../assets/convert.js");
const { calculate } = require("../assets/calc.js");

const texts = (r) => Object.fromEntries(Object.entries(r.rates).map(([k, v]) => [k, v.text]));

test("$225 per net ton in every unit", () => {
  const r = convert({ price: "225", unit: "net_ton", weightLbs: "3,500" });
  assert.deepEqual(texts(r), { net_ton: "$225.00", gross_ton: "$252.00", cwt: "$11.25", lb: "$0.1125" });
  assert.ok(Object.values(r.rates).every((x) => x.exact));
  assert.equal(r.carText, "$393.75");
});

test("same car value from equal quotes in any unit", () => {
  for (const [price, unit] of [["252", "gross_ton"], ["11.25", "cwt"], ["0.1125", "lb"], ["$225.00", "net_ton"]]) {
    assert.equal(convert({ price, unit, weightLbs: 3600 }).carText, "$405.00", unit);
  }
});

test("gross ton to net ton rounds and is flagged", () => {
  const r = convert({ price: "250", unit: "gross_ton" });
  assert.equal(r.rates.net_ton.text, "$223.21");
  assert.equal(r.rates.net_ton.exact, false);
  assert.equal(r.rates.cwt.text, "$11.16");
  assert.equal(r.rates.lb.text, "$0.1116");
  assert.equal(r.carCents, null);
});

test("page example: $240/net ton vs $260/gross ton on a 3,500 lb car", () => {
  assert.equal(convert({ price: 260, unit: "gross_ton" }).rates.net_ton.text, "$232.14");
  assert.equal(valueAt(3500, "240", "net_ton").text, "$420.00");
  assert.equal(valueAt(3500, "260", "gross_ton").text, "$406.25");
});

test("cwt to ton: x20 net, x22.4 gross", () => {
  const r = convert({ price: "10", unit: "cwt" });
  assert.equal(r.rates.net_ton.text, "$200.00");
  assert.equal(r.rates.gross_ton.text, "$224.00");
});

test("half-cent rounds up", () => {
  // 1 lb at $0.005/lb = half a cent
  assert.equal(convert({ price: "0.005", unit: "lb", weightLbs: "1" }).carText, "$0.01");
  assert.equal(convert({ price: "1", unit: "gross_ton", weightLbs: "1" }).carText, "$0.00");
});

test("agrees with the offer calculator payout", () => {
  for (const unit of ["net_ton", "gross_ton", "cwt", "lb"]) {
    for (const w of [1, 2449, 3500, 4207, 5992]) {
      for (const p of ["225", "197.5", "0.1125", "12.37", "260"]) {
        const a = convert({ price: p, unit, weightLbs: String(w) }).carCents;
        const b = calculate({ weightLbs: w, rate: p, unit }).payoutCents;
        assert.equal(Number(a), b, `${w} lb at ${p}/${unit}`);
      }
    }
  }
});

test("bad input", () => {
  assert.equal(convert({ price: "", unit: "net_ton" }).errors[0].field, "price");
  assert.equal(convert({ price: "abc", unit: "net_ton" }).errors[0].field, "price");
  assert.equal(convert({ price: "-5", unit: "net_ton" }).errors[0].field, "price");
  assert.equal(convert({ price: "225", unit: "ton" }).errors[0].field, "unit");
  assert.equal(convert({ price: "225", unit: "net_ton", weightLbs: "0" }).errors[0].field, "weightLbs");
  assert.equal(convert({ price: "225", unit: "net_ton", weightLbs: "25000" }).errors[0].field, "weightLbs");
  assert.equal(parseDecimal(" 1,234.5 ").n, 12345n);
  assert.ok(Number.isNaN(parseDecimal(".")));
});

test("price needed for a target, rounded up", () => {
  const r = priceNeeded("400", "3500");
  assert.equal(r.net_ton, "$228.58"); // 228.571... up
  assert.equal(r.gross_ton, "$256.00");
  assert.equal(r.cwt, "$11.43");
  assert.equal(r.lb, "$0.1143");
  // the rounded-up price really reaches the target
  assert.ok(convert({ price: "228.58", unit: "net_ton", weightLbs: 3500 }).carCents >= 40000n);
  assert.equal(priceNeeded("400", "0"), null);
  assert.equal(priceNeeded("", "3500"), null);
});
