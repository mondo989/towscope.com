/*
 * assets/yard-app.js
 * Scrap yard comparison page. Needs exact.js, yard-calc.js, hooks.js, kit.js.
 *
 * Storage:
 *   "towscope:yard-profiles"  the visitor's yards, written only when they press
 *                             "Save these yards".
 *   "towscope:tow-profile"    truck costs, read on load; merged (fuel, MPG,
 *                             maintenance, time per hour only) when they press
 *                             "Save truck costs".
 *   "towscope:yard-prefs"     the offer calculator's yard rate: read once to
 *                             prefill Yard A when nothing else is saved. Never written.
 */
(function () {
  "use strict";
  var X = window.TowScopeExact, Calc = window.TowScopeYardCalc, Kit = window.TowScopeKit;
  var TS = window.TowScope || { track: function () {} };
  var form = document.querySelector("form[data-yard]");
  if (!form || !X || !Calc || !Kit) return;

  var YARDS_KEY = "towscope:yard-profiles";
  var PREFS_KEY = "towscope:yard-prefs";
  var CAR_FIELDS = ["weightLbs", "askingPrice", "targetProfit", "partsValue", "partsWeight", "otherCosts"];
  var TRUCK_FIELDS = ["fuelPrice", "mpg", "maintenance", "timeRate"];
  var TRUCK_PROFILE_KEYS = { fuelPrice: "fuelPrice", mpg: "mpg", maintenance: "maintenance", timeRate: "labor" };
  var YARD_FIELDS = ["name", "rate", "unit", "flat", "deductions", "miles", "minutes"];
  var EXAMPLE = {
    car: { weightLbs: "3600", askingPrice: "230", targetProfit: "75", partsValue: "", partsWeight: "", otherCosts: "" },
    truck: { fuelPrice: "3.60", mpg: "8", maintenance: "0.30", timeRate: "20" },
    yards: [
      { name: "Yard A", pricing: "rate", rate: "200", unit: "net_ton", flat: "", deductions: "10", miles: "20", minutes: "60" },
      { name: "Yard B", pricing: "rate", rate: "225", unit: "net_ton", flat: "", deductions: "15", miles: "60", minutes: "150" }
    ]
  };
  var F = X.formatMoney, FS = X.formatShort;

  function $(sel, root) { return (root || form).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || form).querySelectorAll(sel)); }
  function field(name) { return form.elements[name]; }
  function val(name) { var el = field(name); return el ? (el.value == null ? "" : el.value) : ""; }
  function setVal(name, v) {
    var el = field(name);
    if (!el) return;
    if (el instanceof RadioNodeList || (el.length && el[0] && el[0].type === "radio")) {
      Array.prototype.forEach.call(el, function (r) { r.checked = r.value === v; });
    } else el.value = v == null ? "" : v;
  }
  function readJSON(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } }
  function num(n, d) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: d == null ? 2 : d }); }

  var cards = $all("[data-yard-card]");
  var state = { count: 2, example: true, tracked: false, last: null, lastSay: "" };

  var ui = {
    caption: $("[data-caption]"), resultCaption: $("[data-result-caption]"),
    errors: $("[data-errors]"), errorList: $("[data-error-list]"), results: $("[data-results]"),
    total: $(".yard-total"), status: $("[data-status]"), headline: $("[data-headline]"), sub: $("[data-subline]"),
    table: $("[data-compare]"), reverse: $("[data-reverse]"), warn: $("[data-warn]"),
    sens: $("[data-sens]"), math: $("[data-math]"), next: $("[data-next]"),
    truckStatus: $("[data-truck-status]"), truckNote: $("[data-truck-note]"),
    yardNote: $("[data-yard-note]"), addBtn: $("[data-add-yard]"), announce: $("[data-announce]")
  };
  var TRUCK_NOTE = ui.truckNote.textContent, YARD_NOTE = ui.yardNote.textContent;

  // ---------- reading and writing the form ----------
  function yardName(i) { return "y" + i + "_"; }
  function pricing(i) {
    var r = form.querySelector('input[name="' + yardName(i) + 'pricing"]:checked');
    return r ? r.value : "rate";
  }
  function readYard(i) {
    var y = { pricing: pricing(i) };
    YARD_FIELDS.forEach(function (k) { y[k] = val(yardName(i) + k); });
    return y;
  }
  function writeYard(i, y) {
    setVal(yardName(i) + "pricing", y.pricing === "flat" ? "flat" : "rate");
    YARD_FIELDS.forEach(function (k) { setVal(yardName(i) + k, y[k] == null ? (k === "unit" ? "net_ton" : "") : y[k]); });
    if (!y.unit) setVal(yardName(i) + "unit", "net_ton");
  }
  function clearYard(i) { writeYard(i, { name: "", pricing: "rate", unit: "net_ton" }); }
  function readInputs() {
    var inp = { yards: [] };
    CAR_FIELDS.concat(TRUCK_FIELDS).forEach(function (k) { inp[k] = val(k); });
    for (var i = 0; i < state.count; i++) inp.yards.push(readYard(i));
    return inp;
  }
  function displayName(i) { return val(yardName(i) + "name").trim() || "Yard " + Calc.letter(i); }

  function applyLayout() {
    cards.forEach(function (card, i) {
      card.hidden = i >= state.count;
      var flat = pricing(i) === "flat";
      $all("[data-pricing]", card).forEach(function (el) { el.hidden = el.getAttribute("data-pricing") !== (flat ? "flat" : "rate"); });
      var title = $("[data-yard-title]", card);
      if (title) title.textContent = displayName(i);
    });
    ui.addBtn.hidden = state.count >= cards.length;
  }

  // ---------- truck costs ----------
  function truckFromProfile() {
    var p = Kit.truck.load();
    if (!p) return null;
    var t = {};
    TRUCK_FIELDS.forEach(function (k) { t[k] = p[TRUCK_PROFILE_KEYS[k]] || ""; });
    return t;
  }
  function truckStatus() {
    var saved = truckFromProfile();
    if (!saved) { ui.truckStatus.textContent = state.example ? "Example costs" : "Not saved"; return; }
    var same = TRUCK_FIELDS.every(function (k) { return (saved[k] || "").trim() === val(k).trim(); });
    ui.truckStatus.textContent = same ? "Your saved truck costs" : (state.example ? "Example costs · yours kept" : "Changed · not saved");
  }

  // ---------- render ----------
  function render() {
    applyLayout();
    var inp = readInputs();
    var names = []; for (var i = 0; i < state.count; i++) names.push(displayName(i));
    var r = Calc.calculate(inp, { yardNames: names });
    state.last = r;
    $all("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
    ui.caption.textContent = state.example ? "Example · not saved" : "Your car";
    ui.resultCaption.textContent = state.example ? "Example" : "Your comparison";
    truckStatus();
    if (!r.ok) return showErrors(r);
    ui.errors.hidden = true;
    ui.results.hidden = false;

    var best = r.yards[r.best], second = r.yards[r.second];
    ui.total.className = "ticket-total yard-total " + (r.tie ? "s-tie" : "s-best");
    if (r.tie) {
      ui.status.textContent = "Tie";
      ui.headline.textContent = best.name + " and " + second.name + " leave the same";
      ui.sub.textContent = "Both leave " + F(best.cents.left) + " before you pay the seller. Pick on grading, wait time or payment terms.";
    } else {
      ui.status.textContent = "Best yard for this car";
      ui.headline.textContent = best.name + " leaves " + FS(r.leadCents) + " more";
      var why = "";
      if (r.higherGross.length) {
        var hg = r.yards[r.higherGross[0]];
        why = hg.name + " pays more at the scale (" + F(hg.cents.gross) + " vs " + F(best.cents.gross) + "), but its " +
          (cmpCents(hg.cents.haul, best.cents.haul) > 0 && cmpCents(hg.cents.deductions, best.cents.deductions) > 0 ? "deductions and longer haul" :
           cmpCents(hg.cents.haul, best.cents.haul) > 0 ? "longer haul" : "deductions") + " cost more. ";
      }
      ui.sub.textContent = why + best.name + " leaves " + F(best.cents.left) + " before you pay the seller.";
    }

    renderTable(r);
    renderReverse(r);
    renderWarnings(r, inp);
    renderSensitivity(inp, r);
    renderMath(r);
    renderNext(r);

    var say = (r.tie ? "Tie. " : best.name + " is best, by " + F(r.leadCents) + ". ") +
      (best.cents.maxOffer !== null ? "Max offer " + F(best.cents.maxOffer) + "." : "Target profit not reachable.");
    r.say = say;
  }
  function cmpCents(a, b) { a = BigInt(a); b = BigInt(b); return a > b ? 1 : a < b ? -1 : 0; }

  function showErrors(r) {
    ui.errorList.textContent = "";
    var seen = {};
    r.errors.forEach(function (e) {
      var key = e.field + "|" + (e.yard === undefined ? "" : e.yard);
      if (seen[key]) return; seen[key] = true;
      var li = document.createElement("li"); li.textContent = e.msg; ui.errorList.appendChild(li);
      var el = field(e.yard === undefined ? e.field : yardName(e.yard) + e.field);
      if (el && el.setAttribute && (el.value.trim() !== "" || el.getAttribute("data-touched"))) el.setAttribute("aria-invalid", "true");
    });
    ui.errors.hidden = false;
    ui.results.hidden = true;
  }

  function cell(tag, text, cls) {
    var c = document.createElement(tag);
    c.textContent = text;
    if (cls) c.className = cls;
    return c;
  }
  function renderTable(r) {
    var t = ui.table; t.textContent = "";
    var thead = document.createElement("thead"), hr = document.createElement("tr");
    hr.appendChild(cell("th", "", ""));
    r.yards.forEach(function (y) {
      var th = cell("th", y.name, "num" + (y.index === r.best && !r.tie ? " win" : ""));
      th.scope = "col";
      hr.appendChild(th);
    });
    thead.appendChild(hr); t.appendChild(thead);
    var tb = document.createElement("tbody");
    function row(label, fn, cls, note) {
      var tr = document.createElement("tr"); if (cls) tr.className = cls;
      var th = cell("th", label); th.scope = "row";
      if (note) th.appendChild(cell("small", note));
      tr.appendChild(th);
      r.yards.forEach(function (y) { tr.appendChild(cell("td", fn(y), "num" + (y.index === r.best && !r.tie ? " win" : ""))); });
      tb.appendChild(tr);
    }
    row("Posted", function (y) {
      return y.pricing === "flat" ? FS(X.centsNearest(y.flat)) + " flat" : rateText(y.rate, y.unit);
    }, "muted-row");
    row("Pays", function (y) { return F(y.cents.gross); });
    if (r.yards.some(function (y) { return y.cents.deductions !== 0n; })) row("Deductions", function (y) { return y.cents.deductions ? F(-y.cents.deductions) : "—"; });
    if (r.inputs.parts && !X.isZero(r.inputs.parts)) row("Parts sold separately", function () { return "+" + F(X.centsNearest(r.inputs.parts)); });
    row("Haul", function (y) { return y.cents.haul ? F(-y.cents.haul) : "—"; }, "", null);
    row("Trip", function (y) { return y.miles || y.minutes ? num(y.miles, 1) + " mi · " + num(y.minutes, 0) + " min" : "—"; }, "muted-row");
    if (r.inputs.other && !X.isZero(r.inputs.other)) row("Other buying costs", function () { return F(-X.centsNearest(r.inputs.other)); });
    row("Left before buying", function (y) { return F(y.cents.left); }, "total-row");
    row("Max offer", function (y) { return y.cents.maxOffer === null ? "short " + F(y.cents.shortfall) : F(y.cents.maxOffer); }, "key-row",
      "for " + FS(X.centsNearest(r.inputs.target)) + " profit");
    if (r.inputs.ask) row("Profit at asking price", function (y) { return F(y.cents.atAsk); }, "", "seller asks " + FS(X.centsNearest(r.inputs.ask)));
    t.appendChild(tb);
  }
  function rateText(q, unit) {
    var n = X.toNumber(q);
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 4 }) + Calc.UNITS[unit].short;
  }

  function renderReverse(r) {
    var ul = ui.reverse; ul.textContent = "";
    function li(html) { var l = document.createElement("li"); l.textContent = html; ul.appendChild(l); }
    var best = r.yards[r.best];
    r.ranking.slice(1).forEach(function (i) {
      var y = r.yards[i];
      if (!y.tieAt || X.isZero(y.gap)) return;
      if (y.tieAt.kind === "rate") {
        li(y.name + " would need to pay " + rateText(X.Q(y.tieAt.rateCentsUp, 100), y.unit) + " (" + F(y.tieAt.increaseCentsUp).replace("$", "+$") + ") to match " + best.name + ".");
      } else {
        li(y.name + " would need to quote " + F(y.tieAt.cents) + " for the car to match " + best.name + ".");
      }
    });
    if (r.extraMiles !== null && !r.tie) {
      var m = Number(r.extraMiles);
      li(best.name + " still comes out ahead with up to " + num(m, 0) + " more trip mile" + (m === 1 ? "" : "s") + ", at " + F(X.centsNearest(best.perTripMile)) + " a mile" + (X.isZero(X.parse(val("timeRate")) || X.ZERO) ? "" : " including your time") + ".");
    }
    var tonYard = r.yards.filter(function (y) { return y.pricing === "rate" && (y.unit === "net_ton" || y.unit === "gross_ton"); })[0];
    if (tonYard && !X.isZero(r.perMileVehicle)) {
      var per10 = X.div(X.mul(tonYard.payableLbs, X.Q(10)), X.Q(tonYard.divisor));
      var perMile = best.perTripMile;
      var miles = X.floor(X.div(per10, perMile));
      li("On this car, $10 more per " + Calc.UNITS[tonYard.unit].label + " is worth " + F(X.centsNearest(per10)) + ", enough to cover about " + num(Number(miles), 0) + " extra trip miles.");
    }
    ui.reverse.parentNode.hidden = !ul.children.length;
  }

  function renderWarnings(r, inp) {
    var notes = [];
    var best = r.yards[r.best];
    var lighter = X.parse(inp.weightLbs) && X.isNum(X.parse(inp.weightLbs)) ? Calc.scenario(inp, function (c) {
      var w = X.parse(c.weightLbs); c.weightLbs = String(X.toNumber(w) - 200);
    }) : null;
    if (!r.tie && lighter) {
      if (lighter.best !== r.best) notes.push("Close call: if the car weighs 200 lb less, " + lighter.yards[lighter.best].name + " wins instead.");
      else if (lighter.leadCents < 1500n) notes.push("Close call: if the car weighs 200 lb less, " + best.name + "'s lead drops to " + F(lighter.leadCents) + ".");
    } else if (!r.tie && r.leadCents < 1500n) {
      notes.push("Close call: " + F(r.leadCents) + " is a small lead. A different grade or a longer wait at the scale could flip it.");
    }
    if (r.inputs.ask && lighter && best.cents.atAsk !== null) {
      var lb = lighter.yards[r.best];
      var tgt = X.centsNearest(r.inputs.target);
      if (best.cents.atAsk >= tgt && lb.cents.atAsk < tgt) {
        notes.push("At the seller's " + FS(X.centsNearest(r.inputs.ask)) + " you'd keep " + F(best.cents.atAsk) + ", " + F(best.cents.atAsk - tgt) + " above your target. 200 lb less and it's " + F(lb.cents.atAsk) + ", below target.");
      }
    }
    if (best.cents.maxOffer === null) notes.push("No yard reaches your " + FS(X.centsNearest(r.inputs.target)) + " target on this car, even if the seller gives it away.");
    if (r.yards.some(function (y) { return y.pricing === "flat"; }) && r.partsLbs && !X.isZero(r.partsLbs)) {
      notes.push("Flat quotes should be for the car without the parts you're selling separately.");
    }
    if (!X.parse(val("timeRate")) || X.isZero(X.parse(val("timeRate")) || X.ZERO)) {
      if (r.yards.some(function (y) { return y.minutes > 0; })) notes.push("Your time isn't counted, so a far yard can look cheaper than it is. Add a value for your time or driver per hour.");
    }
    ui.warn.textContent = "";
    notes.forEach(function (n) { ui.warn.appendChild(cell("li", n)); });
    ui.warn.parentNode.hidden = !notes.length;
  }

  function renderSensitivity(inp, r) {
    var rows = Calc.sensitivity(inp);
    var tb = ui.sens; tb.textContent = "";
    var head = $("[data-sens-head]");
    head.textContent = "";
    head.appendChild(cell("th", "If"));
    r.yards.forEach(function (y) { var th = cell("th", y.name, "num"); th.scope = "col"; head.appendChild(th); });
    var bw = cell("th", "Best", "num"); bw.scope = "col"; head.appendChild(bw);
    rows.forEach(function (row, idx) {
      var tr = document.createElement("tr"); if (idx === 0) tr.className = "base";
      var th = cell("th", row.label); th.scope = "row"; tr.appendChild(th);
      if (!row.r) {
        r.yards.forEach(function () { tr.appendChild(cell("td", "—", "num")); });
        tr.appendChild(cell("td", "—", "num"));
      } else {
        row.r.yards.forEach(function (y) { tr.appendChild(cell("td", F(y.cents.left), "num")); });
        var flipped = row.r.best !== r.best && !row.r.tie;
        tr.appendChild(cell("td", row.r.tie ? "tie" : row.r.yards[row.r.best].name + " +" + FS(row.r.leadCents), "num" + (flipped ? " flip" : "")));
      }
      tb.appendChild(tr);
    });
  }

  function renderMath(r) {
    var ul = ui.math; ul.textContent = "";
    function li(label, text) {
      var l = document.createElement("li");
      l.appendChild(cell("b", label + ": "));
      l.appendChild(document.createTextNode(text));
      ul.appendChild(l);
    }
    var fuel = val("fuelPrice"), mpg = val("mpg"), maint = val("maintenance") || "0", time = val("timeRate") || "0";
    r.yards.forEach(function (y) {
      var pay = y.pricing === "flat" ? "flat price " + F(y.cents.gross)
        : num(X.toNumber(y.payableLbs), 2) + " lb × " + rateText(y.rate, y.unit).replace(/\/.*/, "") + " ÷ " + num(y.divisor, 0) + " = " + F(y.cents.gross);
      var haul = num(y.miles, 2) + " mi × ($" + fuel + " ÷ " + mpg + " MPG + $" + maint + ") + " + num(y.minutes, 0) + " min × $" + time + "/hr = " + F(y.cents.haul);
      if (!y.miles && !y.minutes) haul = "no trip entered = $0.00";
      li(y.name + " pays", pay);
      li(y.name + " haul", haul);
      li(y.name + " left", F(y.cents.gross) + (y.cents.deductions ? " − " + F(y.cents.deductions) : "") +
        (r.inputs.parts && !X.isZero(r.inputs.parts) ? " + " + F(X.centsNearest(r.inputs.parts)) : "") + " − " + F(y.cents.haul) +
        (r.inputs.other && !X.isZero(r.inputs.other) ? " − " + F(X.centsNearest(r.inputs.other)) : "") + " = " + F(y.cents.left));
    });
    li("Max offer", "left − your " + FS(X.centsNearest(r.inputs.target)) + " target, rounded down to the cent");
  }

  function renderNext(r) {
    var best = r.yards[r.best];
    var box = ui.next; box.textContent = "";
    var p = cell("p", "");
    if (best.pricing === "rate") {
      var b1 = cell("button", "Use " + best.name + " in the offer calculator", "btn btn-dark btn-sm");
      b1.type = "button";
      b1.addEventListener("click", function () { sendToOffer(r, best); });
      box.appendChild(b1);
      var b2 = cell("button", "Bid at auction with " + best.name, "btn btn-outline btn-sm");
      b2.type = "button";
      b2.addEventListener("click", function () { sendToAuction(r, best); });
      box.appendChild(b2);
      p.textContent = "You'll confirm the numbers on the next page before anything changes there.";
    } else {
      p.textContent = best.name + " quoted a flat price, so its max offer above is final. The offer calculator works from weight × rate.";
    }
    box.appendChild(p);
  }

  function moneyStr(cents) { return (Number(cents) / 100).toFixed(2); }
  function rateStr(q) { var n = X.toNumber(q); return String(Math.round(n * 1e6) / 1e6); }
  function sendToOffer(r, y) {
    var other = r.inputs.other && !X.isZero(r.inputs.other) ? X.centsNearest(r.inputs.other) : 0n;
    var fields = {
      weightLbs: String(X.toNumber(y.payableLbs)), rate: rateStr(y.rate), unit: y.unit,
      deductions: moneyStr(y.cents.deductions), transport: moneyStr(y.cents.haul),
      otherCosts: other ? moneyStr(other) : "", targetProfit: moneyStr(X.centsNearest(r.inputs.target)),
      askingPrice: r.inputs.ask ? moneyStr(X.centsNearest(r.inputs.ask)) : ""
    };
    var summary = [["Yard", y.name], ["Weight", num(X.toNumber(y.payableLbs), 0) + " lb"], ["Rate", rateText(y.rate, y.unit)],
      ["Deductions", F(y.cents.deductions)], ["Transport", F(y.cents.haul)], ["Target profit", F(X.centsNearest(r.inputs.target))]];
    var note = "Transport is the haul to " + y.name + " from your truck costs. It doesn't include a towing fee or hourly target.";
    if (r.inputs.parts && !X.isZero(r.inputs.parts)) note += " Parts sold separately aren't carried over, because the offer calculator doesn't add parts.";
    Kit.handoff.send({ to: "/junk-car-offer-calculator/", from: "scrap yard comparison", fields: fields, summary: summary, note: note });
    location.href = "/junk-car-offer-calculator/#calc";
  }
  function sendToAuction(r, y) {
    var fields = { proceedsMode: "scrap", weightLbs: String(X.toNumber(y.payableLbs)), rate: rateStr(y.rate), unit: y.unit, deductions: moneyStr(y.cents.deductions) };
    var summary = [["Yard", y.name], ["Weight", num(X.toNumber(y.payableLbs), 0) + " lb"], ["Rate", rateText(y.rate, y.unit)], ["Deductions", F(y.cents.deductions)]];
    Kit.handoff.send({ to: "/salvage-auction-bid-calculator/", from: "scrap yard comparison", fields: fields, summary: summary,
      note: "Only the car and yard carry over. Enter the haul from the auction separately, since it's a different trip." });
    location.href = "/salvage-auction-bid-calculator/#auction";
  }

  // ---------- announce + analytics ----------
  var timer = null;
  function settle(fromUser) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var r = state.last;
      var text = r && r.ok ? r.say : (r ? "Result hidden. " + r.errors[0].msg : "");
      if (text && text !== state.lastSay) { ui.announce.textContent = text; state.lastSay = text; }
      if (fromUser && r && r.ok && !state.example && !state.tracked) {
        state.tracked = true;
        TS.track("yard_compare_completed", { yards: state.count });
      }
    }, 900);
  }

  // ---------- actions ----------
  function loadExample() {
    CAR_FIELDS.forEach(function (k) { setVal(k, EXAMPLE.car[k]); });
    TRUCK_FIELDS.forEach(function (k) { setVal(k, EXAMPLE.truck[k]); });
    state.count = 2;
    EXAMPLE.yards.forEach(function (y, i) { writeYard(i, y); });
    for (var i = 2; i < cards.length; i++) clearYard(i);
    state.example = true;
    render();
  }
  function saveYards() {
    var list = [];
    for (var i = 0; i < state.count; i++) {
      var y = readYard(i);
      y.name = displayName(i);
      list.push(y);
    }
    try {
      localStorage.setItem(YARDS_KEY, JSON.stringify({ yards: list, savedAt: new Date().toISOString() }));
      ui.yardNote.textContent = "Saved " + list.length + " yards in this browser. Next time, just enter the car.";
      state.example = false;
      TS.track("yard_profiles_saved", { yards: list.length });
    } catch (e) { ui.yardNote.textContent = "Couldn't save: this browser is blocking storage."; }
    render();
  }
  function saveTruck() {
    var t = {};
    var bad = TRUCK_FIELDS.filter(function (k) { var p = X.parse(val(k)); return p && !X.isNum(p); });
    if (bad.length) { ui.truckNote.textContent = "Not saved. Check the highlighted truck cost."; field(bad[0]).focus(); return; }
    TRUCK_FIELDS.forEach(function (k) { t[TRUCK_PROFILE_KEYS[k]] = val(k); });
    if (Kit.truck.save(t)) {
      ui.truckNote.textContent = "Saved. The tow job profit calculator and auction calculator will use these too.";
      state.example = false;
      TS.track("truck_costs_saved", { from: "yard" });
    } else ui.truckNote.textContent = "Couldn't save: this browser is blocking storage.";
    render();
  }

  // ---------- start ----------
  function start() {
    var savedYards = readJSON(YARDS_KEY);
    var truck = truckFromProfile();
    loadExample();
    if (savedYards && savedYards.yards && savedYards.yards.length >= 2) {
      state.count = Math.min(savedYards.yards.length, cards.length);
      for (var i = 0; i < cards.length; i++) { if (i < state.count) writeYard(i, savedYards.yards[i]); else clearYard(i); }
      state.example = false;
      ui.yardNote.textContent = "Your saved yards are loaded. Enter the car to compare.";
    } else {
      var prefs = readJSON(PREFS_KEY);
      if (prefs && prefs.rate) { setVal("y0_rate", prefs.rate); if (prefs.unit) setVal("y0_unit", prefs.unit); setVal("y0_name", "My yard"); state.example = false; }
    }
    if (truck && TRUCK_FIELDS.some(function (k) { return truck[k]; })) {
      TRUCK_FIELDS.forEach(function (k) { if (truck[k] !== "") setVal(k, truck[k]); });
      state.example = false;
    }
    render();
  }

  form.addEventListener("input", function (e) {
    var t = e.target;
    if (t.name) t.setAttribute("data-touched", "1");
    state.example = false;
    if (TRUCK_FIELDS.indexOf(t.name) !== -1) ui.truckNote.textContent = TRUCK_NOTE;
    if (/^y\d_/.test(t.name || "")) ui.yardNote.textContent = YARD_NOTE;
    render(); settle(true);
  });
  form.addEventListener("change", function (e) { if (/pricing$/.test(e.target.name || "")) { render(); settle(true); } });
  form.addEventListener("submit", function (e) { e.preventDefault(); render(); settle(true); });
  ui.addBtn.addEventListener("click", function () {
    if (state.count >= cards.length) return;
    clearYard(state.count);
    setVal(yardName(state.count) + "name", "Yard " + Calc.letter(state.count));
    state.count++;
    render();
    var f = field(yardName(state.count - 1) + "rate"); if (f) f.focus();
  });
  $all("[data-remove-yard]").forEach(function (b) {
    b.addEventListener("click", function () {
      var i = Number(b.getAttribute("data-remove-yard"));
      for (var j = i; j < state.count - 1; j++) writeYard(j, readYard(j + 1));
      clearYard(state.count - 1);
      state.count = Math.max(2, state.count - 1);
      render(); settle(true);
      ui.addBtn.focus();
    });
  });
  $("[data-example]").addEventListener("click", function () { loadExample(); settle(false); TS.track("yard_example_loaded", {}); });
  $("[data-save-yards]").addEventListener("click", saveYards);
  $("[data-save-truck]").addEventListener("click", saveTruck);
  Kit.bindPrint(form);

  start();
})();
