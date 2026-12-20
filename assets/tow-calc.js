/*
 * TowScope tow job profit math. Pure functions, no DOM.
 * Follows TowScope-Tow-Job-Profit-Calculator.md, "Calculation contract".
 *
 *   B = M x (F / E + R) + X + O            base cost
 *   job costs at offer = B + L x H + f x P
 *   S = P x (1 - f) - B - L x H            dollars left
 *   S / H                                  dollars left per hour
 *   break-even = (B + L x H) / (1 - f)
 *   Q = (B + (L + T) x H) / (1 - f)        minimum quote for the target
 *   increase = max(0, ceil_cents(Q) - P)
 *   extra wait = floor(60 x (S - T x H) / (L + T))   (only when target is met)
 *
 * All arithmetic is exact: every input is parsed into a BigInt fraction and
 * nothing is rounded until display. Ordinary money rounds to the nearest cent
 * (half away from zero); required charges round UP to the next cent.
 * Comparisons use the unrounded values.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TowScopeTowCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- exact fractions ---------------------------------------------------
  function gcd(a, b) {
    if (a < 0n) a = -a;
    if (b < 0n) b = -b;
    while (b) { var t = a % b; a = b; b = t; }
    return a;
  }
  function Q(n, d) {
    n = BigInt(n); d = d === undefined ? 1n : BigInt(d);
    if (d === 0n) throw new RangeError("division by zero");
    if (d < 0n) { n = -n; d = -d; }
    var g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
  }
  var ZERO = Q(0), ONE = Q(1);
  function add(a, b) { return Q(a.n * b.d + b.n * a.d, a.d * b.d); }
  function sub(a, b) { return Q(a.n * b.d - b.n * a.d, a.d * b.d); }
  function mul(a, b) { return Q(a.n * b.n, a.d * b.d); }
  function div(a, b) { return Q(a.n * b.d, a.d * b.n); }
  function cmp(a, b) { var x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; }
  function isZero(a) { return a.n === 0n; }
  function floorDiv(n, d) { var q = n / d; if ((n % d !== 0n) && (n < 0n)) q -= 1n; return q; }
  function floor(a) { return floorDiv(a.n, a.d); }
  function ceil(a) { return -floorDiv(-a.n, a.d); }
  // Whole cents, as BigInt.
  function centsUp(a) { return ceil(mul(a, Q(100))); }
  function centsNearest(a) {
    var c = mul(a, Q(100));
    var neg = c.n < 0n;
    var abs = neg ? Q(-c.n, c.d) : c;
    var r = floorDiv(abs.n * 2n + abs.d, abs.d * 2n); // half away from zero
    return neg ? -r : r;
  }
  function toNumber(a) { return Number(a.n) / Number(a.d); }

  // ---- parsing -----------------------------------------------------------
  // "1,234.50", "$45", " 8 " -> fraction. null for blank, NaN marker for junk.
  var BAD = { bad: true };
  function parse(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[$,\s%]/g, "");
    if (s === "") return null;
    if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.$/.test(s)) return /^-/.test(s) ? { neg: true } : BAD;
    if (s.charAt(s.length - 1) === ".") s = s.slice(0, -1);
    var parts = s.split(".");
    var frac = parts[1] || "";
    if (frac.length > 12) frac = frac.slice(0, 12);
    return Q(BigInt((parts[0] || "0") + frac), 10n ** BigInt(frac.length));
  }

  var LABELS = {
    payment: "Offered payment",
    miles: "Total miles",
    legPickup: "Miles to pickup",
    legLoaded: "Loaded miles",
    legReturn: "Return miles",
    minutes: "Total job minutes",
    extras: "Tolls and one-off costs",
    fuelPrice: "Fuel price",
    mpg: "Miles per gallon",
    maintenance: "Maintenance per mile",
    target: "Target per job hour",
    labor: "Driver cost per hour",
    overhead: "Overhead per job",
    feePct: "Fee"
  };

  /**
   * inputs (strings or numbers):
   *   mode: "offer" | "quote"
   *   payment, minutes, extras, fuelPrice, mpg, maintenance, target,
   *   labor, overhead, feePct
   *   milesMethod: "total" | "legs"; miles; legPickup, legLoaded, legReturn
   *
   * Returns { ok:false, errors:[{field,msg}] } or { ok:true, ... } with exact
   * fractions under .exact and display-ready cents (BigInt) under .cents.
   */
  function calculate(inp) {
    var errors = [];
    var mode = inp.mode === "quote" ? "quote" : "offer";

    function read(name, opts) {
      var v = parse(inp[name]);
      var label = LABELS[name];
      if (v === null) {
        if (opts.required) errors.push({ field: name, msg: opts.blankMsg || ("Enter " + label.toLowerCase() + ".") });
        return opts.required ? null : ZERO;
      }
      if (v.neg) { errors.push({ field: name, msg: label + " can't be negative." }); return null; }
      if (v.bad) { errors.push({ field: name, msg: label + " must be a number." }); return null; }
      if (opts.positive && isZero(v)) { errors.push({ field: name, msg: opts.zeroMsg || (label + " must be above zero.") }); return null; }
      if (opts.max && cmp(v, opts.max) >= 0) { errors.push({ field: name, msg: opts.maxMsg }); return null; }
      return v;
    }

    var P = mode === "offer"
      ? read("payment", { required: true, blankMsg: "Enter the offered payment to check it, or switch to Price a tow." })
      : null;

    var M;
    if (inp.milesMethod === "legs") {
      var legs = ["legPickup", "legLoaded", "legReturn"];
      var anyLeg = legs.some(function (k) { return parse(inp[k]) !== null; });
      if (!anyLeg) {
        errors.push({ field: "legPickup", msg: "Enter the miles for at least one leg (0 is fine for a leg you don't drive)." });
        M = null;
      } else {
        M = ZERO;
        legs.forEach(function (k) {
          var v = read(k, {});
          if (v && M) M = add(M, v); else if (!v) M = null;
        });
      }
    } else {
      M = read("miles", { required: true, blankMsg: "Enter total miles for the job, including the drive to pickup and back (0 is fine)." });
    }

    var minutes = read("minutes", { required: true, positive: true,
      blankMsg: "Enter the total job minutes, from leaving for pickup to being free again.",
      zeroMsg: "Total job minutes must be above zero." });
    var X = read("extras", {});
    var F = read("fuelPrice", { required: true });
    var E = read("mpg", { required: true, positive: true, zeroMsg: "Miles per gallon must be above zero." });
    var R = read("maintenance", {});
    var T = read("target", { required: true, blankMsg: "Enter the dollars you want left per job hour (0 for break-even only)." });
    var L = read("labor", {});
    var O = read("overhead", {});
    var feePct = read("feePct", { max: Q(100), maxMsg: "The fee must be below 100%." });

    if (errors.length) return { ok: false, mode: mode, errors: errors };

    var H = div(minutes, Q(60));
    var f = div(feePct, Q(100));
    var oneMinusF = sub(ONE, f);

    var fuel = div(mul(M, F), E);
    var maint = mul(M, R);
    var B = add(add(add(fuel, maint), X), O);
    var laborCost = mul(L, H);
    var costsBeforeFee = add(B, laborCost);
    var breakEven = div(costsBeforeFee, oneMinusF);
    var minQuote = div(add(B, mul(add(L, T), H)), oneMinusF);
    var targetDollars = mul(T, H);

    var r = {
      ok: true,
      mode: mode,
      errors: [],
      exact: {
        H: H, f: f, M: M, fuel: fuel, maint: maint, extras: X, overhead: O,
        labor: laborCost, base: B, breakEven: breakEven, minQuote: minQuote, targetDollars: targetDollars
      },
      included: {
        labor: !isZero(L),
        overhead: !isZero(O),
        fee: !isZero(f),
        maintenance: !isZero(R),
        extras: !isZero(X)
      },
      cents: {
        fuel: centsNearest(fuel),
        maint: centsNearest(maint),
        extras: centsNearest(X),
        overhead: centsNearest(O),
        labor: centsNearest(laborCost),
        breakEven: centsUp(breakEven),
        minQuote: centsUp(minQuote),
        targetDollars: centsNearest(targetDollars),
        feeAtQuote: centsNearest(mul(f, minQuote)),
        costsAtQuote: centsNearest(add(costsBeforeFee, mul(f, minQuote)))
      },
      miles: toNumber(M),
      hours: toNumber(H)
    };

    if (mode === "offer") {
      var fee = mul(f, P);
      var costs = add(costsBeforeFee, fee);
      var S = sub(sub(mul(P, oneMinusF), B), laborCost);
      var perHour = div(S, H);
      var overTarget = sub(S, targetDollars);
      var status = cmp(S, ZERO) < 0 ? "below_cost" : cmp(overTarget, ZERO) < 0 ? "below_target" : "meets";
      var minQuoteCents = r.cents.minQuote;
      var increase = sub(Q(minQuoteCents, 100), P);
      if (cmp(increase, ZERO) < 0) increase = ZERO;
      var waitMinutes = null;
      var LT = add(L, T);
      if (status === "meets" && cmp(LT, ZERO) > 0) {
        waitMinutes = floor(div(mul(Q(60), overTarget), LT));
      }
      r.exact.payment = P; r.exact.fee = fee; r.exact.costs = costs; r.exact.left = S;
      r.status = status;
      r.cents.payment = centsNearest(P);
      r.cents.fee = centsNearest(fee);
      r.cents.costs = centsNearest(costs);
      r.cents.left = centsNearest(S);
      r.cents.perHour = centsNearest(perHour);
      r.cents.increase = centsUp(increase);
      r.waitMinutes = waitMinutes; // BigInt or null
    }
    return r;
  }

  function formatMoney(cents) {
    if (cents === null || cents === undefined) return "—";
    cents = BigInt(cents);
    var neg = cents < 0n;
    var abs = neg ? -cents : cents;
    var dollars = abs / 100n;
    var rem = abs % 100n;
    var s = "$" + Number(dollars).toLocaleString("en-US") + "." + (rem < 10n ? "0" : "") + rem.toString();
    return neg ? "−" + s : s;
  }
  // "$175" for whole dollars, "$175.50" otherwise.
  function formatShort(cents) {
    cents = BigInt(cents);
    return cents % 100n === 0n ? formatMoney(cents).replace(/\.00$/, "") : formatMoney(cents);
  }

  return {
    calculate: calculate,
    formatMoney: formatMoney,
    formatShort: formatShort,
    parse: parse,
    LABELS: LABELS,
    _q: { Q: Q, add: add, sub: sub, mul: mul, div: div, cmp: cmp, centsUp: centsUp, centsNearest: centsNearest }
  };
});
