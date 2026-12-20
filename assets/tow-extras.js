/*
 * assets/tow-extras.js
 * Extras for the tow job profit page, driven by tow-app.js's "tow:render"
 * event: the "what changes the answer" table, printing, and sending this
 * trip's cost to the offer or auction calculator (confirmed on arrival).
 *
 * Transfer rule: only the cost of the trip moves (fuel, maintenance, tolls,
 * driver pay and overhead for this call). The motor club or app fee, the
 * towing payment, your hourly target and the minimum quote never move, so
 * nothing is counted twice.
 */
(function () {
  "use strict";
  var Calc = window.TowScopeTowCalc, Kit = window.TowScopeKit;
  var form = document.querySelector("form[data-tow]");
  if (!form || !Calc || !Kit) return;
  var q = Calc._q;
  var sensBody = form.querySelector("[data-sens]");
  var sensCol = form.querySelector("[data-sens-col]");
  var sendBox = form.querySelector("[data-send]");
  var tripOut = form.querySelector("[data-trip-cost]");
  var last = null;

  function num(v) { var p = Calc.parse(v); return p && !p.bad && !p.neg ? Number(p.n) / Number(p.d) : 0; }
  function variant(inp, change) { var c = Object.assign({}, inp); change(c); return Calc.calculate(c); }
  function tripCents(r) { return q.centsNearest(q.add(r.exact.base, r.exact.labor)); }

  document.addEventListener("tow:render", function (e) {
    var r = e.detail.result, inp = e.detail.inputs;
    last = r;
    if (!r || !r.ok) return;
    // What-if table: dollars left at the offer, or the minimum quote.
    var offer = r.mode === "offer";
    if (sensCol) sensCol.textContent = offer ? "Left at offer" : "Minimum quote";
    function pick(x) { return x && x.ok ? (offer ? x.cents.left : x.cents.minQuote) : null; }
    var b = pick(r);
    function addMiles(c, n) {
      if (c.milesMethod === "legs") c.legReturn = String(num(c.legReturn) + n);
      else c.miles = String(num(c.miles) + n);
    }
    var rows = [
      { label: "As entered", cents: b, base: b },
      { label: "Pickup 10 miles farther", note: "+20 miles, +20 minutes round trip", cents: pick(variant(inp, function (c) { addMiles(c, 20); c.minutes = String(num(c.minutes) + 20); })), base: b },
      { label: "30 more minutes waiting", cents: pick(variant(inp, function (c) { c.minutes = String(num(c.minutes) + 30); })), base: b },
      { label: "Fuel $0.50 a gallon higher", cents: pick(variant(inp, function (c) { c.fuelPrice = String(num(c.fuelPrice) + 0.5); })), base: b }
    ];
    if (sensBody) Kit.sensitivity(sensBody, rows, Calc.formatMoney);
    if (tripOut) tripOut.textContent = Calc.formatMoney(tripCents(r));
  });

  function send(to, fields, name) {
    if (!last || !last.ok) return;
    var cost = tripCents(last);
    var money = (Number(cost) / 100).toFixed(2);
    var summary = [["Trip cost", Calc.formatMoney(cost)], ["Miles", last.miles.toLocaleString("en-US", { maximumFractionDigits: 1 })], ["Minutes", Math.round(last.hours * 60).toString()]];
    var f = {}; f[fields] = money;
    if (to.indexOf("auction") !== -1) f.haulMethod = "direct";
    Kit.handoff.send({
      to: to, from: "tow job profit calculator", fields: f, summary: summary,
      note: "This is what the trip costs you: fuel, wear, tolls" + (last.included.labor ? ", driver pay" : "") + (last.included.overhead ? ", overhead" : "") +
        ". It leaves out any club or app fee and your hourly target. It replaces the " + name + " you have there."
    });
    location.href = to;
  }
  if (sendBox) {
    sendBox.querySelector("[data-send-offer]").addEventListener("click", function () { send("/junk-car-offer-calculator/", "transport", "transport cost"); });
    sendBox.querySelector("[data-send-auction]").addEventListener("click", function () { send("/salvage-auction-bid-calculator/", "haul", "haul cost"); });
  }
  Kit.bindPrint(form);
})();
