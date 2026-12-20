/*
 * assets/exact.js
 * Exact money math shared by the yard comparison and auction calculators.
 * Every input is parsed into a BigInt fraction, so $0.1125/lb or a 12.5% fee
 * never picks up floating point noise. Nothing is rounded until display.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TowScopeExact = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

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
  function neg(a) { return Q(-a.n, a.d); }
  function cmp(a, b) { var x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; }
  function min(a, b) { return cmp(a, b) <= 0 ? a : b; }
  function max(a, b) { return cmp(a, b) >= 0 ? a : b; }
  function isZero(a) { return a.n === 0n; }
  function sum(list) { return list.reduce(add, ZERO); }
  function floorDiv(n, d) { var q = n / d; if ((n % d !== 0n) && (n < 0n)) q -= 1n; return q; }
  function floor(a) { return floorDiv(a.n, a.d); }
  function ceil(a) { return -floorDiv(-a.n, a.d); }
  // Whole cents as BigInt.
  function centsDown(a) { return floor(mul(a, Q(100))); }
  function centsUp(a) { return ceil(mul(a, Q(100))); }
  function centsNearest(a) {
    var c = mul(a, Q(100));
    var negative = c.n < 0n;
    var abs = negative ? Q(-c.n, c.d) : c;
    var r = floorDiv(abs.n * 2n + abs.d, abs.d * 2n); // half away from zero
    return negative ? -r : r;
  }
  function fromCents(c) { return Q(BigInt(c), 100n); }
  function toNumber(a) { return Number(a.n) / Number(a.d); }

  // "1,234.50", "$45", "12.5%" -> fraction. null for blank,
  // {neg:true} for a negative number, {bad:true} for anything else.
  function parse(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[$,\s%]/g, "");
    if (s === "") return null;
    if (/^-/.test(s)) return /^-\d*\.?\d+$/.test(s) ? { neg: true } : { bad: true };
    if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.$/.test(s)) return { bad: true };
    if (s.charAt(s.length - 1) === ".") s = s.slice(0, -1);
    var parts = s.split(".");
    var frac = (parts[1] || "").slice(0, 12);
    return Q(BigInt((parts[0] || "0") + frac), 10n ** BigInt(frac.length));
  }
  function isNum(v) { return !!v && typeof v.n === "bigint"; }

  function formatMoney(cents) {
    if (cents === null || cents === undefined) return "—";
    cents = BigInt(cents);
    var negative = cents < 0n;
    var abs = negative ? -cents : cents;
    var s = "$" + Number(abs / 100n).toLocaleString("en-US") + "." + (abs % 100n < 10n ? "0" : "") + (abs % 100n).toString();
    return negative ? "−" + s : s;
  }
  // "$175" for whole dollars, "$175.50" otherwise.
  function formatShort(cents) {
    var s = formatMoney(cents);
    return /\.00$/.test(s) ? s.slice(0, -3) : s;
  }

  // Shared unit table. Same divisors as calc.js.
  var UNITS = {
    net_ton: { divisor: 2000, label: "net ton", short: "/ton" },
    gross_ton: { divisor: 2240, label: "gross ton", short: "/gross ton" },
    cwt: { divisor: 100, label: "hundredweight", short: "/cwt" },
    lb: { divisor: 1, label: "pound", short: "/lb" }
  };

  return {
    Q: Q, ZERO: ZERO, ONE: ONE, add: add, sub: sub, mul: mul, div: div, neg: neg,
    cmp: cmp, min: min, max: max, isZero: isZero, sum: sum, floor: floor, ceil: ceil,
    centsDown: centsDown, centsUp: centsUp, centsNearest: centsNearest, fromCents: fromCents,
    toNumber: toNumber, parse: parse, isNum: isNum,
    formatMoney: formatMoney, formatShort: formatShort, UNITS: UNITS
  };
});
