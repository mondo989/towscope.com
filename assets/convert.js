/*
 * TowScope scrap price unit converter. Pure functions, no DOM.
 * Exact decimal math with BigInt fractions, so conversions never pick up
 * float noise. Prices are rounded only for display (half up), and a value
 * that had to be rounded is flagged so the page can mark it "about".
 *   price in unit B = price in unit A x pounds in B / pounds in A
 *   car value       = car pounds x price / pounds in the price's unit
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TowScopeConvert = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var UNITS = {
    net_ton: { lbs: 2000, label: "Net ton", sub: "2,000 lb", decimals: 2 },
    gross_ton: { lbs: 2240, label: "Gross ton", sub: "2,240 lb", decimals: 2 },
    cwt: { lbs: 100, label: "Hundredweight", sub: "100 lb", decimals: 2 },
    lb: { lbs: 1, label: "Pound", sub: "1 lb", decimals: 4 }
  };
  var ORDER = ["net_ton", "gross_ton", "cwt", "lb"];
  var TEN = BigInt(10);

  // "1,234.50" or "$45" -> { n, d } (exact fraction); null if blank; NaN if junk.
  function parseDecimal(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[$,\s]/g, "");
    if (s === "") return null;
    var m = /^(\d*)(?:\.(\d+))?$/.exec(s);
    if (!m || (m[1] === "" && !m[2])) return NaN;
    var frac = m[2] || "";
    if (frac.length > 8) return NaN;
    return { n: BigInt((m[1] || "0") + frac), d: TEN ** BigInt(frac.length) };
  }

  function isZero(f) { return f.n === BigInt(0); }

  // Round a non-negative fraction to `decimals` places, half up.
  // Returns { units: BigInt (value x 10^decimals), exact: bool }.
  function roundFrac(n, d, decimals) {
    var scaled = n * TEN ** BigInt(decimals);
    var q = scaled / d, r = scaled % d;
    var exact = r === BigInt(0);
    if (r * BigInt(2) >= d) q += BigInt(1);
    return { units: q, exact: exact };
  }

  function formatUnits(units, decimals) {
    var s = units.toString();
    while (s.length <= decimals) s = "0" + s;
    var whole = s.slice(0, s.length - decimals) || "0";
    var frac = decimals ? "." + s.slice(s.length - decimals) : "";
    return "$" + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + frac;
  }

  /**
   * inputs: { price, unit, weightLbs } (strings or numbers; weight optional)
   * returns { ok, errors[], rates: { net_ton: { text, exact }, ... },
   *           carCents (BigInt|null), carText, carExact }
   */
  function convert(inputs) {
    var errors = [];
    var price = parseDecimal(inputs.price);
    var unit = UNITS[inputs.unit];
    var weight = parseDecimal(inputs.weightLbs);
    if (price === null) errors.push({ field: "price", msg: "Enter the price your yard quotes." });
    else if (price !== price || typeof price !== "object") errors.push({ field: "price", msg: "Price must be a number like 225 or 0.1125." });
    if (!unit) errors.push({ field: "unit", msg: "Choose the unit the price is quoted in." });
    if (weight !== null && (typeof weight !== "object" || isZero(weight))) {
      errors.push({ field: "weightLbs", msg: "Weight must be a positive number of pounds." });
    } else if (weight && weight.n > BigInt(20000) * weight.d) {
      errors.push({ field: "weightLbs", msg: "That is over 20,000 lb. Check the weight." });
    }
    if (errors.length) return { ok: false, errors: errors };

    var rates = {};
    ORDER.forEach(function (k) {
      var u = UNITS[k];
      var r = roundFrac(price.n * BigInt(u.lbs), price.d * BigInt(unit.lbs), u.decimals);
      rates[k] = { text: formatUnits(r.units, u.decimals), exact: r.exact };
    });
    var out = { ok: true, errors: [], rates: rates, carCents: null, carText: "—", carExact: true };
    if (weight) {
      var c = carCents(weight, price, unit.lbs);
      out.carCents = c.units;
      out.carText = formatUnits(c.units, 2);
      out.carExact = c.exact;
    }
    return out;
  }

  function carCents(weight, price, unitLbs) {
    return roundFrac(weight.n * price.n, weight.d * price.d * BigInt(unitLbs), 2);
  }

  // Car value at `lbs` (integer pounds) for a parsed price; for tables.
  function valueAt(lbs, priceStr, unitKey) {
    var p = parseDecimal(priceStr), u = UNITS[unitKey];
    if (!p || typeof p !== "object" || !u) return null;
    var c = carCents({ n: BigInt(lbs), d: BigInt(1) }, p, u.lbs);
    return { text: formatUnits(c.units, 2), exact: c.exact, cents: c.units };
  }

  /**
   * Reverse answer: the lowest price, in each unit, that pays at least
   * `target` dollars for a car of `weightLbs`. Rounded UP so the price
   * shown always reaches the target. Returns null on bad input.
   */
  function priceNeeded(target, weightLbs) {
    var t = parseDecimal(target), w = parseDecimal(weightLbs);
    if (!t || typeof t !== "object" || !w || typeof w !== "object" || isZero(w)) return null;
    var out = {};
    ORDER.forEach(function (k) {
      var u = UNITS[k];
      var n = t.n * w.d * BigInt(u.lbs), d = t.d * w.n;
      var scaled = n * TEN ** BigInt(u.decimals);
      var q = scaled / d;
      if (scaled % d !== BigInt(0)) q += BigInt(1);
      out[k] = formatUnits(q, u.decimals);
    });
    return out;
  }

  return { UNITS: UNITS, ORDER: ORDER, parseDecimal: parseDecimal, convert: convert, valueAt: valueAt, priceNeeded: priceNeeded };
});
