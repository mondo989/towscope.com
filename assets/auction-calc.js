/*
 * assets/auction-calc.js
 * TowScope salvage auction max bid math. Pure functions, no DOM.
 *
 *   proceeds  scrap:  weight x rate / unit lbs - yard deductions
 *             resale: expected sale price - selling costs
 *   fee F(H)  tier table: fee of the first row with H <= "up to"
 *             otherwise:  max(minimum fee, premium % x H)
 *   T(H) = H + F(H) + tax% x (H + F(H)) + flat fees + storage + haul
 *   P(H) = proceeds - T(H)
 *
 *   Bids live on a grid of whole increments (H = k x increment).
 *   profit ceiling  = highest H with P(H) >= required profit
 *   absolute limit  = highest H with P(H) >= 0  (walk-away bid)
 *   cash ceiling    = highest H with T(H) <= cash budget (optional)
 *   max bid         = lower of the profit and cash ceilings
 *
 * T is non-decreasing in H (tier fees are validated to never drop), so each
 * ceiling is found by binary search over k. Everything is exact (BigInt
 * fractions); money is rounded only for display.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./exact.js"));
  else root.TowScopeAuctionCalc = factory(root.TowScopeExact);
})(typeof self !== "undefined" ? self : this, function (X) {
  "use strict";
  var Q = X.Q, ZERO = X.ZERO, add = X.add, sub = X.sub, mul = X.mul, div = X.div, cmp = X.cmp;
  var TIER_ROWS = 6;

  var LABELS = {
    weightLbs: "Weight",
    rate: "Yard rate",
    deductions: "Yard deductions",
    expectedSale: "Expected sale price",
    sellingCosts: "Selling costs",
    profit: "Required profit",
    premiumPct: "Buyer premium",
    premiumMin: "Minimum buyer fee",
    flatFees: "Flat auction fees",
    storagePerDay: "Storage per day",
    storageDays: "Storage days",
    taxPct: "Sales tax",
    haul: "Haul cost",
    tripMiles: "Trip miles",
    tripMinutes: "Trip minutes",
    fuelPrice: "Fuel price",
    mpg: "Miles per gallon",
    maintenance: "Maintenance per mile",
    labor: "Time cost per hour",
    budget: "Cash budget",
    increment: "Bid increment"
  };

  function centsOf(q) { return X.centsNearest(q); }

  /**
   * inp: strings or numbers.
   *   proceedsMode "scrap" | "resale"; weightLbs, rate, unit, deductions;
   *   expectedSale, sellingCosts; profit; premiumPct, premiumMin;
   *   tierUp0..5, tierFee0..5; flatFees; storagePerDay, storageDays; taxPct;
   *   haulMethod "direct" | "trip"; haul; tripMiles, tripMinutes, fuelPrice,
   *   mpg, maintenance, labor; budget; increment.
   * adjust (optional, for "what changes the answer"):
   *   { proceedsFactor: fraction, haulAdd: dollars, storageDaysAdd, weightAdd }
   */
  function calculate(inp, adjust) {
    adjust = adjust || {};
    var errors = [];
    var mode = inp.proceedsMode === "resale" ? "resale" : "scrap";
    var haulMethod = inp.haulMethod === "trip" ? "trip" : "direct";

    function read(name, opts) {
      opts = opts || {};
      var v = X.parse(inp[name]);
      var label = LABELS[name];
      if (v === null) {
        if (opts.required) errors.push({ field: name, msg: opts.blankMsg || ("Enter the " + label.toLowerCase() + ".") });
        return opts.required ? null : (opts.blank === undefined ? ZERO : opts.blank);
      }
      if (v.neg) { errors.push({ field: name, msg: label + " can't be negative." }); return null; }
      if (v.bad) { errors.push({ field: name, msg: label + " must be a number." }); return null; }
      if (opts.positive && X.isZero(v)) { errors.push({ field: name, msg: opts.zeroMsg || (label + " must be above zero.") }); return null; }
      if (opts.below && cmp(v, opts.below) >= 0) { errors.push({ field: name, msg: opts.belowMsg }); return null; }
      return v;
    }

    // ---- proceeds ----
    var proceeds = null, gross = null, weight = null, unit = null;
    if (mode === "scrap") {
      weight = read("weightLbs", { required: true, positive: true, blankMsg: "Enter the vehicle weight in pounds." });
      var rate = read("rate", { required: true, blankMsg: "Enter what your yard pays, or switch to Resell." });
      unit = X.UNITS[inp.unit];
      if (!unit) errors.push({ field: "unit", msg: "Choose the unit your yard quotes in." });
      var ded = read("deductions");
      if (weight && rate && unit && ded) {
        var w = weight;
        if (adjust.weightAdd) w = add(w, Q(adjust.weightAdd));
        if (cmp(w, ZERO) < 0) w = ZERO;
        gross = div(mul(w, rate), Q(unit.divisor));
        proceeds = sub(gross, ded);
      }
    } else {
      var sale = read("expectedSale", { required: true, blankMsg: "Enter what you expect to sell it for, or switch to Scrap it." });
      var sell = read("sellingCosts");
      if (sale && sell) { gross = sale; proceeds = sub(sale, sell); }
    }
    if (proceeds && adjust.proceedsFactor) proceeds = mul(proceeds, adjust.proceedsFactor);

    var profit = read("profit", { required: true, blankMsg: "Enter the profit you need (0 for break-even)." });

    // ---- fees ----
    var pct = read("premiumPct", { below: Q(100), belowMsg: "The buyer premium must be below 100%." });
    var feeMin = read("premiumMin");
    var tiers = [];
    var tierBad = false;
    for (var i = 0; i < TIER_ROWS; i++) {
      var upRaw = inp["tierUp" + i], feeRaw = inp["tierFee" + i];
      var up = X.parse(upRaw), fee = X.parse(feeRaw);
      if (up === null && fee === null) continue;
      if (up === null || fee === null) {
        errors.push({ field: up === null ? "tierUp" + i : "tierFee" + i, msg: "Fee table row " + (i + 1) + " needs both a bid limit and a fee." });
        tierBad = true; continue;
      }
      if (!X.isNum(up) || !X.isNum(fee)) {
        errors.push({ field: !X.isNum(up) ? "tierUp" + i : "tierFee" + i, msg: "Fee table row " + (i + 1) + " must use zero or positive numbers." });
        tierBad = true; continue;
      }
      var prev = tiers[tiers.length - 1];
      if (prev && cmp(up, prev.upTo) <= 0) {
        errors.push({ field: "tierUp" + i, msg: "Fee table bid limits must go up from row to row." }); tierBad = true; continue;
      }
      if (prev && cmp(fee, prev.fee) < 0) {
        errors.push({ field: "tierFee" + i, msg: "Fee table fees can't drop as the bid goes up. Check row " + (i + 1) + "." }); tierBad = true; continue;
      }
      tiers.push({ upTo: up, fee: fee, row: i });
    }
    var flat = read("flatFees");
    var perDay = read("storagePerDay");
    var days = read("storageDays");
    var taxPct = read("taxPct", { below: Q(100), belowMsg: "Sales tax must be below 100%." });

    // ---- haul ----
    var haul = null, haulParts = null;
    if (haulMethod === "direct") {
      haul = read("haul");
    } else {
      var miles = read("tripMiles", { required: true, blankMsg: "Enter the trip miles, or type the haul cost instead." });
      var minutes = read("tripMinutes");
      var fuel = read("fuelPrice");
      var maint = read("maintenance");
      var labor = read("labor");
      var needMpg = miles && fuel && !X.isZero(miles) && !X.isZero(fuel);
      var mpg = read("mpg", needMpg ? { required: true, positive: true, blankMsg: "Enter your truck's miles per gallon.", zeroMsg: "Miles per gallon must be above zero." } : {});
      if (miles && minutes && fuel && maint && labor && mpg) {
        var fuelCost = needMpg ? div(mul(miles, fuel), mpg) : ZERO;
        var maintCost = mul(miles, maint);
        var timeCost = mul(div(minutes, Q(60)), labor);
        haul = add(add(fuelCost, maintCost), timeCost);
        haulParts = { fuel: centsOf(fuelCost), maint: centsOf(maintCost), time: centsOf(timeCost) };
      }
    }
    if (haul && adjust.haulAdd) haul = add(haul, Q(adjust.haulAdd));

    var budget = read("budget", { blank: null });
    var inc = X.parse(inp.increment);
    if (inc === null) inc = Q(1);
    else if (inc.neg || inc.bad || X.isZero(inc)) { errors.push({ field: "increment", msg: "The bid increment must be above zero." }); inc = null; }
    else if (mul(inc, Q(100)).d !== 1n) { errors.push({ field: "increment", msg: "The bid increment must be in whole cents." }); inc = null; }

    if (errors.length) return { ok: false, mode: mode, errors: errors };

    if (days && adjust.storageDaysAdd) days = add(days, Q(adjust.storageDaysAdd));
    var storage = mul(perDay, days);
    var fixed = add(add(flat, storage), haul);
    var tax = div(taxPct, Q(100));
    var premium = div(pct, Q(100));
    var topTier = tiers.length ? tiers[tiers.length - 1] : null;

    function feeAt(H) {
      if (tiers.length) {
        for (var j = 0; j < tiers.length; j++) if (cmp(H, tiers[j].upTo) <= 0) return tiers[j].fee;
        return topTier.fee; // beyond the table: assumed, result is provisional
      }
      return X.max(feeMin, mul(premium, H));
    }
    function invoice(H) {
      var f = feeAt(H);
      var t = mul(tax, add(H, f));
      var total = add(add(add(H, f), t), fixed);
      var p = sub(proceeds, total);
      return {
        exact: { hammer: H, fee: f, tax: t, total: total, profit: p },
        cents: {
          hammer: centsOf(H), fee: centsOf(f), tax: centsOf(t), flat: centsOf(flat),
          storage: centsOf(storage), haul: centsOf(haul), total: centsOf(total), profit: centsOf(p)
        },
        beyondTable: !!(topTier && cmp(H, topTier.upTo) > 0)
      };
    }
    // Highest k in [0, kmax] with ok(k*inc); null when k = 0 already fails.
    function highest(okFn, bound) {
      if (!okFn(ZERO)) return null;
      if (cmp(bound, ZERO) <= 0) return ZERO;
      var lo = 0n, hi = X.floor(div(bound, inc));
      while (lo < hi) {
        var mid = (lo + hi + 1n) / 2n;
        if (okFn(mul(Q(mid), inc))) lo = mid; else hi = mid - 1n;
      }
      return mul(Q(lo), inc);
    }
    function total(H) { return invoice(H).exact.total; }
    var upper = X.max(proceeds, ZERO); // T(H) >= H, so no useful bid is above proceeds
    var profitCeiling = highest(function (H) { return cmp(sub(proceeds, total(H)), profit) >= 0; }, upper);
    var absoluteLimit = highest(function (H) { return cmp(sub(proceeds, total(H)), ZERO) >= 0; }, upper);
    var cashCeiling = budget === null ? undefined : highest(function (H) { return cmp(total(H), budget) <= 0; }, budget);

    var maxBid, binding;
    if (profitCeiling === null) { maxBid = null; binding = "profit"; }
    else if (cashCeiling === null) { maxBid = null; binding = "cash"; }
    else if (cashCeiling === undefined) { maxBid = profitCeiling; binding = "profit"; }
    else {
      var c = cmp(profitCeiling, cashCeiling);
      maxBid = c <= 0 ? profitCeiling : cashCeiling;
      binding = c < 0 ? "profit" : c > 0 ? "cash" : "both";
    }

    var atMax = maxBid === null ? null : invoice(maxBid);
    var atNext = maxBid === null ? null : invoice(add(maxBid, inc));
    var atZero = invoice(ZERO);
    var provisional = !!(topTier && ((atMax && atMax.beyondTable) || (atNext && atNext.beyondTable)));

    return {
      ok: true,
      mode: mode,
      errors: [],
      binding: binding,
      provisional: provisional,
      tableTop: topTier ? centsOf(topTier.upTo) : null,
      usesTable: tiers.length > 0,
      haulMethod: haulMethod,
      haulParts: haulParts,
      exact: { proceeds: proceeds, gross: gross, profit: profit, fixed: fixed, haul: haul, storage: storage, increment: inc },
      cents: {
        proceeds: centsOf(proceeds),
        gross: centsOf(gross),
        haul: centsOf(haul),
        storage: centsOf(storage),
        flat: centsOf(flat),
        fixed: centsOf(fixed),
        profit: centsOf(profit),
        maxBid: maxBid === null ? null : X.centsDown(maxBid),
        profitCeiling: profitCeiling === null ? null : X.centsDown(profitCeiling),
        absoluteLimit: absoluteLimit === null ? null : X.centsDown(absoluteLimit),
        cashCeiling: cashCeiling === undefined ? undefined : cashCeiling === null ? null : X.centsDown(cashCeiling),
        budget: budget === null ? null : centsOf(budget),
        increment: centsOf(inc)
      },
      atMax: atMax,
      atNext: atNext,
      atZero: atZero
    };
  }

  return { calculate: calculate, LABELS: LABELS, TIER_ROWS: TIER_ROWS };
});
