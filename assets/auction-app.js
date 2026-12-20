/*
 * assets/auction-app.js
 * TowScope salvage auction max bid page.
 * Needs exact.js, auction-calc.js, hooks.js and kit.js.
 *
 * Storage:
 *   "towscope:auction-prefs"  fee settings, written only by "Save fee settings".
 *   "towscope:tow-profile"    truck costs, read on load; merged by "Save truck
 *                             costs" (fuel, MPG, maintenance, time cost only).
 *   "towscope:yard-prefs" is never read or written here.
 */
(function () {
  "use strict";
  var Calc = window.TowScopeAuctionCalc;
  var X = window.TowScopeExact;
  var Kit = window.TowScopeKit;
  var TS = window.TowScope || { track: function () {} };
  var form = document.querySelector("form[data-auction]");
  if (!form || !Calc || !X || !Kit) return;

  var PREFS_KEY = "towscope:auction-prefs";
  var TIERS = [];
  for (var i = 0; i < Calc.TIER_ROWS; i++) TIERS.push("tierUp" + i, "tierFee" + i);
  var PROCEEDS_FIELDS = ["weightLbs", "rate", "unit", "deductions", "expectedSale", "sellingCosts", "profit"];
  var FEE_FIELDS = ["premiumPct", "premiumMin", "flatFees", "taxPct", "storagePerDay", "increment"].concat(TIERS);
  var OTHER_FIELDS = ["storageDays", "budget", "haul", "tripMiles", "tripMinutes"];
  var TRUCK_FIELDS = ["fuelPrice", "mpg", "maintenance", "labor"];
  var ALL = PROCEEDS_FIELDS.concat(FEE_FIELDS, OTHER_FIELDS, TRUCK_FIELDS);
  var EXAMPLE = {
    proceedsMode: "scrap", haulMethod: "direct",
    weightLbs: "4200", rate: "220", unit: "net_ton", deductions: "12", expectedSale: "", sellingCosts: "",
    profit: "100", premiumPct: "12.5", premiumMin: "60", flatFees: "85", taxPct: "", storagePerDay: "",
    storageDays: "", increment: "25", budget: "400", haul: "45", tripMiles: "", tripMinutes: "",
    fuelPrice: "3.80", mpg: "8", maintenance: "0.35", labor: ""
  };
  var F = X.formatMoney, S = X.formatShort;

  function $(sel, root) { return (root || form).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || form).querySelectorAll(sel)); }
  function field(name) { return form.elements[name]; }
  function val(name) { var el = field(name); return el && el.value !== undefined ? el.value : ""; }
  function setVal(name, v) { var el = field(name); if (el && el.value !== undefined) el.value = v == null ? "" : v; }

  function loadPrefs() {
    try { var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); return p && typeof p === "object" ? p : null; }
    catch (e) { return null; }
  }

  var outs = {};
  $all("[data-out]").forEach(function (o) { outs[o.getAttribute("data-out")] = o; });
  function out(name, text) { if (outs[name]) outs[name].textContent = text; }
  var ui = {
    caption: $("[data-caption]"), resultCaption: $("[data-result-caption]"),
    errors: $("[data-errors]"), errorList: $("[data-error-list]"), results: $("[data-results]"),
    total: $(".auction-total"), status: $("[data-status]"), headline: $("[data-headline]"), subline: $("[data-subline]"),
    cashLine: $('[data-line="cash"]'), invoice: $("[data-invoice]"), provisional: $("[data-provisional]"),
    sens: $("[data-sens]"), math: $("[data-math]"), announce: $("[data-announce]"),
    feeStatus: $("[data-fee-status]"), feeNote: $("[data-fee-note]"), clearFees: $("[data-clear-fees]"),
    truckStatus: $("[data-truck-status]"), truckNote: $("[data-truck-note]"), tiers: $("[data-tiers]")
  };
  var FEE_NOTE = ui.feeNote.textContent, TRUCK_NOTE = ui.truckNote.textContent;
  var state = { proceedsMode: "scrap", haulMethod: "direct", example: true, tracked: false, last: null, lastSaid: "" };

  // ---------- modes ----------
  function applyModes() {
    $all("[data-proceeds]").forEach(function (el) { el.hidden = el.getAttribute("data-proceeds") !== state.proceedsMode; });
    $all("[data-haul]").forEach(function (el) { el.hidden = el.getAttribute("data-haul") !== state.haulMethod; });
    $all('input[name="proceedsMode"]').forEach(function (r) { r.checked = r.value === state.proceedsMode; });
    $all('input[name="haulMethod"]').forEach(function (r) { r.checked = r.value === state.haulMethod; });
  }

  function readInputs() {
    var inp = { proceedsMode: state.proceedsMode, haulMethod: state.haulMethod };
    ALL.forEach(function (k) { inp[k] = val(k); });
    return inp;
  }
  function snapshot(keys) { var p = {}; keys.forEach(function (k) { p[k] = val(k).trim(); }); return p; }
  function same(saved, keys) { return !!saved && keys.every(function (k) { return (saved[k] || "") === val(k).trim(); }); }

  function setStatus() {
    var prefs = loadPrefs();
    ui.feeStatus.textContent = !prefs ? "Not saved" : same(prefs, FEE_FIELDS) ? "Saved on this device" : "Changed · not saved";
    ui.clearFees.hidden = !prefs;
    var truck = Kit.truck.load();
    ui.truckStatus.textContent = state.haulMethod !== "trip" ? "" :
      !truck ? "Truck costs not saved" : same(truck, TRUCK_FIELDS) ? "Saved truck costs" : "Changed · not saved";
    ui.caption.textContent = state.example ? (prefs ? "Example car · your fee settings" : "Example") : "Your bid";
    ui.resultCaption.textContent = state.example ? "Example" : "Your bid";
  }

  // ---------- render ----------
  function money(c) { return c === null || c === undefined ? "None" : F(c); }

  function render() {
    var inp = readInputs();
    var r = Calc.calculate(inp);
    state.last = r;
    ALL.forEach(function (k) { var el = field(k); if (el && el.removeAttribute) el.removeAttribute("aria-invalid"); });
    setStatus();
    if (!r.ok) {
      ui.errorList.textContent = "";
      var seen = {};
      r.errors.forEach(function (e) {
        if (seen[e.msg]) return;
        seen[e.msg] = true;
        var li = document.createElement("li"); li.textContent = e.msg; ui.errorList.appendChild(li);
        var el = field(e.field);
        if (el && (el.value.trim() !== "" || el.getAttribute("data-touched"))) el.setAttribute("aria-invalid", "true");
        if (/^tier/.test(e.field)) ui.tiers.open = true;
      });
      ui.errors.hidden = false; ui.results.hidden = true;
      return r;
    }
    ui.errors.hidden = true; ui.results.hidden = false;
    var c = r.cents;
    var target = S(c.profit);

    // headline
    var status, headline, sub, say;
    ui.total.className = "ticket-total auction-total";
    if (c.maxBid !== null) {
      var atMax = r.atMax.cents, atNext = r.atNext.cents;
      status = r.binding === "cash" ? "Your cash budget sets the limit" : r.binding === "both" ? "Profit and cash limits meet here" : "Your profit target sets the limit";
      headline = "Bid up to " + S(c.maxBid);
      sub = "At " + S(c.maxBid) + " you pay " + F(atMax.total) + " all-in and keep " + F(atMax.profit) + ". ";
      if (r.binding === "cash") sub += "One more bid, " + S(atNext.hammer) + ", would cost " + F(atNext.total) + ", over your " + S(c.budget) + " budget.";
      else sub += "One more bid, " + S(atNext.hammer) + ", leaves " + F(atNext.profit) + (atNext.profit < 0n ? ", a loss." : ", under your " + target + " target.");
      ui.total.classList.add("s-ok");
      say = headline + ". " + sub;
    } else if (r.binding === "cash") {
      status = "Over budget before you bid";
      headline = "No bid fits";
      sub = "At a $0 bid the fees and haul already cost " + F(r.atZero.cents.total) + ", over your " + S(c.budget) + " budget.";
      ui.total.classList.add("s-no");
      say = status + ". " + sub;
    } else if (c.absoluteLimit === null) {
      status = "Don't bid";
      headline = "No bid pays";
      sub = "Even a bid of zero still costs fees and haul: you'd be " + F(-r.atZero.cents.profit) + " down before you pay anything for the car.";
      ui.total.classList.add("s-no");
      say = headline + ". " + sub;
    } else {
      status = "Below your profit target";
      headline = "No bid makes " + target;
      sub = "Even at $0 you'd keep " + F(r.atZero.cents.profit) + ". You break even up to a bid of " + S(c.absoluteLimit) + ".";
      ui.total.classList.add("s-warn");
      say = headline + ". " + sub;
    }
    ui.status.textContent = status;
    ui.headline.textContent = headline;
    ui.subline.textContent = sub;

    out("profitCeiling", c.profitCeiling === null ? "No bid" : F(c.profitCeiling));
    out("absoluteLimit", c.absoluteLimit === null ? "No bid" : F(c.absoluteLimit));
    ui.cashLine.hidden = c.cashCeiling === undefined;
    out("cashCeiling", c.cashCeiling === null || c.cashCeiling === undefined ? "No bid" : F(c.cashCeiling));
    out("proceedsLabel", r.mode === "scrap" ? "Expected scrap proceeds" : "Expected resale proceeds");
    out("proceeds", F(c.proceeds));

    // invoice
    var a = c.maxBid !== null ? r.atMax : r.atZero;
    var b = c.maxBid !== null ? r.atNext : null;
    out("invoiceTitle", c.maxBid !== null ? "Invoice at " + S(c.maxBid) + " and one bid higher" : "Invoice at a $0 bid");
    out("colMax", "At " + S(a.cents.hammer));
    out("colNext", b ? "At " + S(b.cents.hammer) : "");
    var rows = [
      ["Winning bid", "hammer", true],
      [r.usesTable ? "Buyer fee (from your table)" : "Buyer fee", "fee", true],
      ["Sales tax", "tax", a.cents.tax !== 0n || (b && b.cents.tax !== 0n)],
      ["Flat fees", "flat", c.flat !== 0n],
      ["Storage", "storage", c.storage !== 0n],
      ["Haul", "haul", true],
      ["Total cost", "total", true],
      ["Profit", "profit", true]
    ];
    ui.invoice.textContent = "";
    rows.forEach(function (row) {
      if (!row[2]) return;
      var tr = document.createElement("tr");
      if (row[1] === "total" || row[1] === "profit") tr.className = "base";
      var th = document.createElement("th"); th.scope = "row"; th.textContent = row[0]; tr.appendChild(th);
      [a, b].forEach(function (inv) {
        var td = document.createElement("td"); td.className = "num";
        td.textContent = inv ? F(inv.cents[row[1]]) : "";
        if (inv && row[1] === "profit" && inv.cents.profit < c.profit) td.classList.add("auction-short");
        tr.appendChild(td);
      });
      ui.invoice.appendChild(tr);
    });
    ui.provisional.hidden = !r.provisional;
    if (r.provisional) ui.provisional.textContent = "Provisional: your fee table stops at " + F(r.tableTop) + ". Bids above that use your top fee. Add the next bracket from the auction's schedule to firm this up.";

    renderSensitivity(inp, r);
    renderMath(r);
    return r;
  }

  function renderSensitivity(inp, r) {
    var base = r.cents.maxBid;
    function bid(adj) { var x = Calc.calculate(inp, adj); return x.ok ? x.cents.maxBid : null; }
    var rows = [{ label: "As entered", cents: base }];
    rows.push({ label: "Proceeds 10% lower", note: "conservative", cents: bid({ proceedsFactor: X.Q(9, 10) }) });
    rows.push({ label: "Proceeds 10% higher", note: "optimistic", cents: bid({ proceedsFactor: X.Q(11, 10) }) });
    if (r.mode === "scrap") rows.push({ label: "Car weighs 200 lb less", cents: bid({ weightAdd: -200 }) });
    rows.push({ label: "Haul costs $30 more", cents: bid({ haulAdd: 30 }) });
    if (r.exact.storage && X.parse(val("storagePerDay")) && !X.isZero(X.parse(val("storagePerDay")))) {
      rows.push({ label: "Pickup takes 3 more days", note: "extra storage", cents: bid({ storageDaysAdd: 3 }) });
    }
    rows.forEach(function (row) { row.base = base === null ? 0n : base; row.empty = "No bid"; });
    Kit.sensitivity(ui.sens, rows, F);
  }

  function renderMath(r) {
    var c = r.cents;
    var items = [];
    if (r.mode === "scrap") {
      var unit = X.UNITS[val("unit")];
      items.push(["Proceeds", val("weightLbs").trim() + " lb × " + S(X.centsNearest(X.parse(val("rate")))) + " ÷ " + unit.divisor.toLocaleString("en-US") + " lb − " + F(X.centsNearest(X.parse(val("deductions")) || X.ZERO)) + " deductions = " + F(c.proceeds)]);
    } else {
      items.push(["Proceeds", F(c.gross) + " sale − selling costs = " + F(c.proceeds)]);
    }
    if (r.haulMethod === "trip" && r.haulParts) {
      items.push(["Haul", "fuel " + F(r.haulParts.fuel) + " + maintenance " + F(r.haulParts.maint) + " + time " + F(r.haulParts.time) + " = " + F(c.haul)]);
    }
    items.push(["Costs that don't depend on the bid", "flat fees " + F(c.flat) + " + storage " + F(c.storage) + " + haul " + F(c.haul) + " = " + F(c.fixed)]);
    var feeRule = r.usesTable ? "the fee from your table for that bid" : "the larger of " + (val("premiumPct").trim() || "0") + "% of the bid and " + F(X.centsNearest(X.parse(val("premiumMin")) || X.ZERO));
    items.push(["Buyer fee", feeRule]);
    var tax = val("taxPct").trim();
    items.push(["Total cost at a bid", "bid + buyer fee" + (tax && Number(tax) ? " + " + tax + "% tax on both" : "") + " + " + F(c.fixed)]);
    items.push(["Max bid", "highest " + S(c.increment) + " step where " + F(c.proceeds) + " − total cost ≥ " + F(c.profit) + (c.budget !== null ? ", and total cost ≤ " + F(c.budget) : "")]);
    items.push(["Walk-away bid", "the same search with a profit of $0"]);
    ui.math.textContent = "";
    items.forEach(function (it) {
      var li = document.createElement("li");
      var b = document.createElement("b"); b.textContent = it[0] + ": ";
      li.appendChild(b); li.appendChild(document.createTextNode(it[1]));
      ui.math.appendChild(li);
    });
  }

  // ---------- announce + analytics ----------
  var timer = null;
  function settle(fromUser) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var r = state.last;
      var text = r && r.ok ? ui.headline.textContent + ". " + ui.subline.textContent : (r ? "Result hidden. " + r.errors[0].msg : "");
      if (text && text !== state.lastSaid) { ui.announce.textContent = text; state.lastSaid = text; }
      if (fromUser && r && r.ok && !state.example && !state.tracked) {
        state.tracked = true;
        TS.track("auction_calc_completed", { mode: r.mode, haul: r.haulMethod, binding: r.binding, tiers: r.usesTable });
      }
    }, 900);
  }

  // ---------- actions ----------
  function fill(src) {
    Object.keys(src).forEach(function (k) {
      if (k === "proceedsMode") state.proceedsMode = src[k] === "resale" ? "resale" : "scrap";
      else if (k === "haulMethod") state.haulMethod = src[k] === "trip" ? "trip" : "direct";
      else setVal(k, src[k]);
    });
  }
  function loadExample() {
    fill(EXAMPLE);
    var truck = Kit.truck.load();
    if (truck) TRUCK_FIELDS.forEach(function (k) { if (truck[k] !== undefined) setVal(k, truck[k]); });
    state.example = true;
    applyModes();
    render();
  }
  function hasTiers() { return TIERS.some(function (k) { return val(k).trim() !== ""; }); }

  $("[data-save-fees]").addEventListener("click", function () {
    var r = Calc.calculate(readInputs());
    var bad = (r.errors || []).filter(function (e) { return FEE_FIELDS.indexOf(e.field) !== -1; });
    if (bad.length) {
      ui.feeNote.textContent = "Not saved. " + bad[0].msg;
      var el = field(bad[0].field); if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); }
      return;
    }
    var p = snapshot(FEE_FIELDS); p.savedAt = new Date().toISOString();
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
      ui.feeNote.textContent = "Saved in this browser. These fees load automatically next time.";
      TS.track("auction_fees_saved", { tiers: hasTiers() });
    } catch (e) { ui.feeNote.textContent = "Couldn't save: this browser is blocking storage."; }
    render();
  });
  ui.clearFees.addEventListener("click", function () {
    try { localStorage.removeItem(PREFS_KEY); } catch (e) {}
    ui.feeNote.textContent = "Saved fees cleared from this browser. The numbers above stay until you change them.";
    render();
  });
  $("[data-save-truck]").addEventListener("click", function () {
    var r = Calc.calculate(readInputs());
    var bad = (r.errors || []).filter(function (e) { return TRUCK_FIELDS.indexOf(e.field) !== -1; });
    if (bad.length) {
      ui.truckNote.textContent = "Not saved. " + bad[0].msg;
      var el = field(bad[0].field); if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); }
      return;
    }
    var ok = Kit.truck.save(snapshot(TRUCK_FIELDS));
    ui.truckNote.textContent = ok ? "Saved. The tow job profit calculator will use these truck costs too." : "Couldn't save: this browser is blocking storage.";
    if (ok) TS.track("truck_profile_saved", { page: location.pathname });
    render();
  });
  $("[data-example]").addEventListener("click", function () {
    loadExample(); settle(false); TS.track("auction_example_loaded", {});
  });

  form.addEventListener("input", function (e) {
    var t = e.target;
    if (t.name === "proceedsMode" || t.name === "haulMethod") return;
    if (t.name) t.setAttribute("data-touched", "1");
    if (t.name) state.example = false;
    if (FEE_FIELDS.indexOf(t.name) !== -1) ui.feeNote.textContent = FEE_NOTE;
    if (TRUCK_FIELDS.indexOf(t.name) !== -1) ui.truckNote.textContent = TRUCK_NOTE;
    render(); settle(true);
  });
  form.addEventListener("change", function (e) {
    var t = e.target;
    if (t.name === "proceedsMode" || t.name === "haulMethod") {
      state[t.name] = t.value;
      applyModes(); render(); settle(true);
      TS.track("auction_mode_switch", { field: t.name, to: t.value });
    } else if (t.tagName === "SELECT") { state.example = false; render(); settle(true); }
  });
  form.addEventListener("submit", function (e) { e.preventDefault(); render(); settle(true); });

  // ---------- start ----------
  fill(EXAMPLE);
  var prefs = loadPrefs();
  if (prefs) FEE_FIELDS.forEach(function (k) { if (prefs[k] !== undefined) setVal(k, prefs[k]); });
  if (prefs && hasTiers()) ui.tiers.open = true;
  var truck = Kit.truck.load();
  if (truck) TRUCK_FIELDS.forEach(function (k) { if (truck[k] !== undefined) setVal(k, truck[k]); });
  applyModes();
  render();

  var pending = Kit.handoff.peek(location.pathname);
  if (pending) {
    Kit.handoff.banner(form, pending, function (fields) {
      var src = {};
      ["proceedsMode", "weightLbs", "rate", "unit", "deductions", "expectedSale"].forEach(function (k) {
        if (fields[k] !== undefined && fields[k] !== null) src[k] = String(fields[k]);
      });
      if (fields.haul !== undefined && fields.haul !== null && fields.haul !== "") { src.haulMethod = "direct"; src.haul = String(fields.haul); }
      fill(src);
      state.example = false;
      applyModes(); render(); settle(true);
    });
  }
  Kit.bindPrint(document);
})();
