/*
 * assets/yard-calc.js
 * TowScope scrap yard comparison math. Pure functions, no DOM.
 *
 * One car, two or three yards. For each yard:
 *   payable lb      = car weight − weight of parts sold separately
 *   gross           = payable lb × rate ÷ unit pounds      (or a flat car price)
 *   yard payout     = gross − yard deductions
 *   haul            = trip miles × (fuel ÷ MPG + maintenance per mile)
 *                     + trip hours × your time or driver per hour
 *   left            = yard payout + parts sold separately − haul − other buying costs
 *   maximum offer   = left − target profit, rounded DOWN to the cent
 *   profit at ask   = left − seller's asking price
 * Yards are ranked by what's left, not by posted rate.
 *
 * Reverse answers:
 *   rate to tie     = rate + lead × unit pounds ÷ payable lb   (rounded UP)
 *   extra trip miles the winner can absorb = lead ÷ its cost per trip mile
 *
 * Exact fractions throughout (assets/exact.js). Nothing is rounded until
 * display; comparisons use unrounded values.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./exact.js"));
  else root.TowScopeYardCalc = factory(root.TowScopeExact);
})(typeof self !== "undefined" ? self : this, function (X) {
  "use strict";
  var Q = X.Q, ZERO = X.ZERO, add = X.add, sub = X.sub, mul = X.mul, div = X.div, cmp = X.cmp;
  var UNITS = X.UNITS;

  function letter(i) { return String.fromCharCode(65 + i); }

  /**
   * inp: {
   *   weightLbs, askingPrice, targetProfit, partsValue, partsWeight, otherCosts,
   *   fuelPrice, mpg, maintenance, timeRate,
   *   yards: [{ name, pricing: "rate"|"flat", rate, unit, flat, deductions, miles, minutes }]
   * }
   * Strings or numbers. Returns { ok:false, errors:[{field, yard?, msg}] } or
   * { ok:true, yards:[...], ranking:[indexes], ... } with exact values and cents.
   */
  function calculate(inp, opts) {
    opts = opts || {};
    var errors = [];
    function err(field, msg, yard) { errors.push(yard === undefined ? { field: field, msg: msg } : { field: field, yard: yard, msg: msg }); }
    function read(v, field, label, o, yard) {
      o = o || {};
      var p = X.parse(v);
      var where = yard === undefined ? "" : (opts.yardNames && opts.yardNames[yard] ? opts.yardNames[yard] : "Yard " + letter(yard)) + ": ";
      if (p === null) {
        if (o.required) { err(field, where + (o.blankMsg || "Enter " + label.toLowerCase() + "."), yard); return null; }
        return o.blank === undefined ? ZERO : o.blank;
      }
      if (p.neg) { err(field, where + label + " can't be negative.", yard); return null; }
      if (p.bad) { err(field, where + label + " must be a number.", yard); return null; }
      if (o.positive && X.isZero(p)) { err(field, where + (o.zeroMsg || label + " must be above zero."), yard); return null; }
      if (o.max && cmp(p, o.max) > 0) { err(field, where + o.maxMsg, yard); return null; }
      return p;
    }

    var yardsIn = (inp.yards || []).slice(0, 3);
    var anyRate = yardsIn.some(function (y) { return y.pricing !== "flat"; });

    var weight = read(inp.weightLbs, "weightLbs", "Car weight", {
      required: anyRate, positive: true, blank: null,
      blankMsg: "Enter the car weight in pounds, or price every yard as a flat car price.",
      max: Q(20000), maxMsg: "That's over 20,000 lb. Check the weight."
    });
    var ask = read(inp.askingPrice, "askingPrice", "Asking price", { blank: null });
    var target = read(inp.targetProfit, "targetProfit", "Target profit", {});
    var parts = read(inp.partsValue, "partsValue", "Parts sold separately", {});
    var partsLbs = read(inp.partsWeight, "partsWeight", "Weight of those parts", {});
    var other = read(inp.otherCosts, "otherCosts", "Other buying costs", {});

    var anyTrip = yardsIn.some(function (y) { var m = X.parse(y.miles); return m && X.isNum(m) && !X.isZero(m); });
    var anyTime = yardsIn.some(function (y) { var m = X.parse(y.minutes); return m && X.isNum(m) && !X.isZero(m); });
    var fuel = read(inp.fuelPrice, "fuelPrice", "Fuel price", { required: anyTrip, blankMsg: "Enter your fuel price to cost the trips." });
    var mpg = read(inp.mpg, "mpg", "Miles per gallon", { required: anyTrip, positive: anyTrip, blank: null, blankMsg: "Enter your truck's MPG to cost the trips.", zeroMsg: "Miles per gallon must be above zero." });
    var maint = read(inp.maintenance, "maintenance", "Maintenance per mile", {});
    var timeRate = read(inp.timeRate, "timeRate", "Your time per hour", {});

    if (yardsIn.length < 2) err("yards", "Add at least two yards to compare.");

    var payable = null;
    if (weight && partsLbs) {
      payable = sub(weight, partsLbs);
      if (cmp(payable, ZERO) <= 0) { err("partsWeight", "The parts can't weigh as much as the whole car."); payable = null; }
    }

    var yards = yardsIn.map(function (y, i) {
      var flat = y.pricing === "flat";
      var out = { index: i, name: (y.name || "").trim() || "Yard " + letter(i), pricing: flat ? "flat" : "rate" };
      if (flat) {
        out.flat = read(y.flat, "flat", "Flat price", { required: true, blankMsg: "Enter the yard's price for the whole car." }, i);
      } else {
        out.rate = read(y.rate, "rate", "Rate", { required: true, blankMsg: "Enter the yard's rate." }, i);
        out.unit = UNITS[y.unit] ? y.unit : null;
        if (!out.unit) err("unit", "Yard " + letter(i) + ": choose the unit the yard quotes in.", i);
      }
      out.deductions = read(y.deductions, "deductions", "Deductions", {}, i);
      out.milesQ = read(y.miles, "miles", "Trip miles", {}, i);
      out.minutesQ = read(y.minutes, "minutes", "Trip minutes", {}, i);
      return out;
    });

    if (errors.length) return { ok: false, errors: errors };

    var perMileVehicle = mpg ? add(div(fuel, mpg), maint) : maint;
    var hourRate = timeRate;
    var partsQ = parts;
    var targetQ = target;

    yards.forEach(function (y) {
      if (y.pricing === "flat") {
        y.gross = y.flat;
        y.payableLbs = null;
      } else {
        y.payableLbs = payable || weight;
        y.divisor = UNITS[y.unit].divisor;
        y.gross = div(mul(y.payableLbs, y.rate), Q(y.divisor));
      }
      y.payout = sub(y.gross, y.deductions);
      y.fuelCost = mpg ? div(mul(y.milesQ, fuel), mpg) : ZERO;
      y.maintCost = mul(y.milesQ, maint);
      y.timeCost = mul(div(y.minutesQ, Q(60)), hourRate);
      y.haul = add(add(y.fuelCost, y.maintCost), y.timeCost);
      y.left = sub(sub(add(y.payout, partsQ), y.haul), other);
      var ceiling = sub(y.left, targetQ);
      y.maxOffer = cmp(ceiling, ZERO) >= 0 ? ceiling : null;
      y.shortfall = cmp(ceiling, ZERO) < 0 ? X.neg(ceiling) : ZERO;
      y.atAsk = ask ? sub(y.left, ask) : null;
      // Cost of one more trip mile for this yard, time included at this yard's pace.
      y.perTripMile = perMileVehicle;
      if (!X.isZero(y.milesQ) && !X.isZero(hourRate)) {
        y.perTripMile = add(perMileVehicle, div(mul(div(y.minutesQ, Q(60)), hourRate), y.milesQ));
      }
      y.cents = {
        gross: X.centsNearest(y.gross),
        deductions: X.centsNearest(y.deductions),
        payout: X.centsNearest(y.payout),
        haul: X.centsNearest(y.haul),
        fuel: X.centsNearest(y.fuelCost),
        maint: X.centsNearest(y.maintCost),
        time: X.centsNearest(y.timeCost),
        left: X.centsNearest(y.left),
        maxOffer: y.maxOffer ? X.centsDown(y.maxOffer) : null,
        shortfall: X.centsUp(y.shortfall),
        atAsk: y.atAsk ? X.centsNearest(y.atAsk) : null
      };
      y.miles = X.toNumber(y.milesQ);
      y.minutes = X.toNumber(y.minutesQ);
    });

    var ranking = yards.map(function (y) { return y.index; }).sort(function (a, b) {
      var c = cmp(yards[b].left, yards[a].left);
      return c !== 0 ? c : a - b;
    });
    var best = yards[ranking[0]], second = yards[ranking[1]];
    var lead = sub(best.left, second.left);
    var tie = X.isZero(lead);

    // Reverse answers for every other yard: the rate (or flat price) that ties the winner.
    yards.forEach(function (y) {
      if (y === best) { y.gap = ZERO; y.tieAt = null; return; }
      y.gap = sub(best.left, y.left);
      if (y.pricing === "flat") {
        y.tieAt = { kind: "flat", value: add(y.flat, y.gap), cents: X.centsUp(add(y.flat, y.gap)) };
      } else {
        var needed = add(y.rate, div(mul(y.gap, Q(y.divisor)), y.payableLbs));
        y.tieAt = { kind: "rate", value: needed, unit: y.unit, rateCentsUp: X.centsUp(needed), increaseCentsUp: X.centsUp(sub(needed, y.rate)) };
      }
    });

    // How many more trip miles the winner can drive and still beat the runner-up.
    var extraMiles = null;
    if (!tie && cmp(best.perTripMile, ZERO) > 0) extraMiles = X.floor(div(lead, best.perTripMile));

    // Did the winner beat a yard with a higher posted rate (same unit) or higher gross?
    var higherGross = yards.filter(function (y) { return y !== best && cmp(y.gross, best.gross) > 0; }).map(function (y) { return y.index; });

    return {
      ok: true,
      errors: [],
      yards: yards,
      ranking: ranking,
      best: best.index,
      second: second.index,
      tie: tie,
      lead: lead,
      leadCents: X.centsNearest(lead),
      extraMiles: extraMiles,
      higherGross: higherGross,
      payableLbs: payable || weight,
      partsLbs: partsLbs,
      perMileVehicle: perMileVehicle,
      inputs: { weight: weight, ask: ask, target: targetQ, parts: partsQ, other: other }
    };
  }

  // Re-run the comparison with one change applied. Returns null if the
  // scenario isn't valid (for example, a weight that drops below zero).
  function scenario(inp, change) {
    var copy = JSON.parse(JSON.stringify(inp));
    change(copy);
    var r = calculate(copy);
    return r.ok ? r : null;
  }

  // Standard "what changes the answer" rows.
  function sensitivity(inp) {
    // Exact decimal string for a fraction (inputs are decimals, so this is finite
    // for everything built from them; fall back to 12 places otherwise).
    function str(q) {
      var neg = q.n < 0n, n = neg ? -q.n : q.n, d = q.d;
      var whole = n / d, rem = n % d, digits = "";
      for (var i = 0; rem !== 0n && i < 12; i++) { rem *= 10n; digits += (rem / d).toString(); rem %= d; }
      return (neg ? "-" : "") + whole.toString() + (digits ? "." + digits : "");
    }
    function scaleStr(v, f) {
      var p = X.parse(v);
      return p && X.isNum(p) ? str(mul(p, f)) : v;
    }
    function addStr(v, d) {
      var p = X.parse(v) || ZERO;
      return X.isNum(p) ? str(add(p, d)) : v;
    }
    var rows = [{ key: "base", label: "As entered", r: calculate(inp) }];
    var hasWeight = X.parse(inp.weightLbs) && X.isNum(X.parse(inp.weightLbs));
    if (hasWeight) {
      rows.push({ key: "lighter", label: "Car weighs 200 lb less", r: scenario(inp, function (c) { c.weightLbs = addStr(c.weightLbs, Q(-200)); }) });
    }
    rows.push({ key: "rates", label: "Every yard pays 10% less", r: scenario(inp, function (c) {
      c.yards.forEach(function (y) { if (y.pricing === "flat") y.flat = scaleStr(y.flat, Q(9, 10)); else y.rate = scaleStr(y.rate, Q(9, 10)); });
    }) });
    rows.push({ key: "fuel", label: "Fuel costs $0.50 a gallon more", r: scenario(inp, function (c) { c.fuelPrice = addStr(c.fuelPrice, Q(1, 2)); }) });
    return rows;
  }

  return { calculate: calculate, sensitivity: sensitivity, scenario: scenario, UNITS: UNITS, letter: letter };
});
