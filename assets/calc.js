/*
 * TowScope pricing math. Pure functions, no DOM.
 * Rules follow Scrap-Vehicle-Pricing-Spec.md, section 2:
 *   rate per pound  = quoted dollars / unit divisor
 *   yard payout     = payable lbs x rate per lb - yard deductions
 *   maximum offer   = payout - trip cost - other costs - target profit
 *   profit at ask   = payout - trip cost - other costs - asking price
 * Money is kept in integer cents. Only the maximum offer is rounded,
 * and it is rounded DOWN so the ceiling never overstates what to pay.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TowScopeCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var UNITS = {
    net_ton: { divisor: 2000, label: "per net ton (2,000 lb)", short: "/ton" },
    gross_ton: { divisor: 2240, label: "per gross ton (2,240 lb)", short: "/gross ton" },
    cwt: { divisor: 100, label: "per hundredweight (100 lb)", short: "/cwt" },
    lb: { divisor: 1, label: "per pound", short: "/lb" }
  };

  // Parse "1,234.50", "$45" etc. Returns null for blank, NaN for junk.
  function parseNumber(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[$,\s]/g, "");
    if (s === "") return null;
    if (!/^-?\d*\.?\d+$/.test(s)) return NaN;
    return Number(s);
  }

  function toCents(dollars) {
    return Math.round(dollars * 100);
  }

  /**
   * inputs: { weightLbs, rate, unit, deductions, transport, otherCosts,
   *           targetProfit, askingPrice }  (numbers or strings; blanks allowed
   *           for everything except weightLbs and rate)
   * returns { ok, errors[], payoutCents, maxOfferCents, shortfallCents,
   *           profitAtAskCents, ratePerLb, costsCents }
   */
  function calculate(inputs) {
    var errors = [];
    var weight = parseNumber(inputs.weightLbs);
    var rate = parseNumber(inputs.rate);
    var unit = UNITS[inputs.unit];

    if (weight === null) errors.push({ field: "weightLbs", msg: "Enter the vehicle weight in pounds." });
    else if (isNaN(weight) || weight <= 0) errors.push({ field: "weightLbs", msg: "Weight must be a positive number of pounds." });
    else if (weight > 20000) errors.push({ field: "weightLbs", msg: "That is over 20,000 lb. Check the weight." });

    if (rate === null) errors.push({ field: "rate", msg: "Enter your yard's rate." });
    else if (isNaN(rate) || rate < 0) errors.push({ field: "rate", msg: "Rate must be zero or more." });

    if (!unit) errors.push({ field: "unit", msg: "Choose the unit your yard quotes in." });

    function money(name, label) {
      var n = parseNumber(inputs[name]);
      if (n === null) return 0;
      if (isNaN(n) || n < 0) {
        errors.push({ field: name, msg: label + " must be zero or more." });
        return 0;
      }
      return toCents(n);
    }
    var deductions = money("deductions", "Yard deductions");
    var transport = money("transport", "Transportation");
    var other = money("otherCosts", "Other costs");
    var profit = money("targetProfit", "Target profit");

    var askingRaw = parseNumber(inputs.askingPrice);
    var asking = null;
    if (askingRaw !== null) {
      if (isNaN(askingRaw) || askingRaw < 0) errors.push({ field: "askingPrice", msg: "Asking price must be zero or more." });
      else asking = toCents(askingRaw);
    }

    if (errors.length) return { ok: false, errors: errors };

    // Rates can have sub-cent precision ($0.1125/lb), so the rate is not
    // rounded; the product is cleaned of float noise, then rounded to cents.
    var grossCents = (weight * rate * 100) / unit.divisor;
    grossCents = Math.round(Math.round(grossCents * 1e6) / 1e6);
    var payoutCents = grossCents - deductions;

    var costsCents = transport + other;
    var ceiling = payoutCents - costsCents - profit; // already whole cents
    var result = {
      ok: true,
      errors: [],
      ratePerLb: rate / unit.divisor,
      grossCents: grossCents,
      payoutCents: payoutCents,
      costsCents: costsCents,
      targetProfitCents: profit,
      maxOfferCents: ceiling >= 0 ? ceiling : null,
      shortfallCents: ceiling < 0 ? -ceiling : 0,
      profitAtAskCents: asking === null ? null : payoutCents - costsCents - asking
    };
    return result;
  }

  function formatMoney(cents) {
    if (cents === null || cents === undefined) return "—";
    var neg = cents < 0;
    var abs = Math.abs(cents);
    var dollars = Math.floor(abs / 100);
    var rem = abs % 100;
    var s = "$" + dollars.toLocaleString("en-US") + "." + (rem < 10 ? "0" : "") + rem;
    return neg ? "−" + s : s;
  }

  return { UNITS: UNITS, calculate: calculate, formatMoney: formatMoney, parseNumber: parseNumber };
});
