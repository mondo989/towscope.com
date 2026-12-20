/*
 * TowScope page behaviour: the offer calculator and the two lead forms.
 * Needs calc.js (TowScopeCalc) and hooks.js (TowScope.submitLead / track).
 */
(function () {
  "use strict";
  var Calc = window.TowScopeCalc;
  var TS = window.TowScope;
  var PREFS_KEY = "towscope:yard-prefs"; // rate settings only, kept on this device

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch (e) { return null; }
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) {}
  }

  function initCalc(form) {
    var fields = ["weightLbs", "rate", "unit", "deductions", "transport", "otherCosts", "targetProfit", "askingPrice"];
    var el = {};
    fields.forEach(function (f) { el[f] = form.elements[f] || null; });
    function val(f) { return el[f] ? el[f].value : ""; }
    var outs = {};
    $all("[data-out]", form).forEach(function (o) { outs[o.getAttribute("data-out")] = o; });
    var shows = {};
    $all("[data-show]", form).forEach(function (o) { shows[o.getAttribute("data-show")] = o; });
    var errorBox = $("[data-errors]", form);
    var caption = $("[data-caption]", form);
    var valueMode = form.getAttribute("data-mode") === "value";
    var used = false;
    var REMEMBER = ["rate", "unit", "transport", "targetProfit"];

    // Restore the visitor's own yard settings, if they changed them before.
    var prefs = loadPrefs();
    if (prefs && form.hasAttribute("data-remember")) {
      REMEMBER.forEach(function (k) {
        if (prefs[k] !== undefined && el[k]) el[k].value = prefs[k];
      });
    }

    function show(name, on) { if (shows[name]) shows[name].hidden = !on; }
    function out(name, text) { if (outs[name]) outs[name].textContent = text; }

    // "What changes the answer": the same calculation with one input changed.
    var sensBody = $("[data-sens]", form);
    var sensHead = $("[data-sens-col]", form);
    function renderSens(base) {
      if (!sensBody || !window.TowScopeKit) return;
      var inp = {
        weightLbs: val("weightLbs"), rate: val("rate"), unit: val("unit"),
        deductions: val("deductions"), transport: val("transport"), otherCosts: val("otherCosts"),
        targetProfit: val("targetProfit"), askingPrice: val("askingPrice")
      };
      var atAsk = base.profitAtAskCents !== null;
      if (sensHead) sensHead.textContent = atAsk ? "Profit at ask" : "Max offer";
      function pick(r) {
        if (!r || !r.ok) return null;
        if (atAsk) return BigInt(r.profitAtAskCents);
        return BigInt(r.maxOfferCents !== null ? r.maxOfferCents : -r.shortfallCents);
      }
      function n(v) { var x = Calc.parseNumber(v); return x === null || isNaN(x) ? 0 : x; }
      function variant(change) { var c = Object.assign({}, inp); change(c); return Calc.calculate(c); }
      var b = pick(base);
      var rows = [
        { label: "As entered", cents: b, base: b },
        { label: "Scrap prices drop 10%", cents: pick(variant(function (c) { c.rate = String(n(c.rate) * 0.9); })), base: b },
        { label: "Car weighs 200 lb less", note: "the scale comes in light", cents: n(inp.weightLbs) > 200 ? pick(variant(function (c) { c.weightLbs = String(n(c.weightLbs) - 200); })) : null, base: b },
        { label: "Towing costs $30 more", cents: pick(variant(function (c) { c.transport = String(n(c.transport) + 30); })), base: b },
        { label: "A $75 part is missing", note: "the yard deducts it", cents: pick(variant(function (c) { c.deductions = String(n(c.deductions) + 75); })), base: b }
      ];
      window.TowScopeKit.sensitivity(sensBody, rows, function (c) { return Calc.formatMoney(Number(c)); });
    }

    function update(ev) {
      var r = Calc.calculate({
        weightLbs: val("weightLbs"), rate: val("rate"), unit: val("unit"),
        deductions: val("deductions"), transport: val("transport"), otherCosts: val("otherCosts"),
        targetProfit: val("targetProfit"), askingPrice: val("askingPrice")
      });
      fields.forEach(function (f) { if (el[f]) el[f].removeAttribute("aria-invalid"); });
      if (!r.ok) {
        r.errors.forEach(function (e) { if (el[e.field]) el[e.field].setAttribute("aria-invalid", "true"); });
        if (errorBox) { errorBox.textContent = r.errors[0].msg; errorBox.hidden = false; }
        show("ok", false); show("short", false); show("ask", false);
        out("payout", "—"); out("maxOffer", "—");
        return;
      }
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ""; }
      var F = Calc.formatMoney;
      var ded = r.grossCents - r.payoutCents;
      var other = Calc.parseNumber(val("otherCosts")) ? Math.round(Calc.parseNumber(val("otherCosts")) * 100) : 0;
      out("gross", F(r.grossCents));
      out("payout", F(r.payoutCents));
      out("deductions", F(-ded));
      out("perLb", "$" + (Math.round(r.ratePerLb * 1e4) / 1e4).toFixed(4));
      out("transport", F(-(r.costsCents - other)));
      out("other", F(-other));
      out("profit", F(-r.targetProfitCents));
      out("maxOffer", F(r.maxOfferCents));
      out("shortfall", F(r.shortfallCents));
      out("atAsk", F(r.profitAtAskCents));
      show("ded", ded > 0);
      show("other", other > 0);
      if (!valueMode) {
        show("ok", r.maxOfferCents !== null);
        show("short", r.maxOfferCents === null);
        show("ask", r.profitAtAskCents !== null);
      }

      renderSens(r);
      if (ev && ev.type !== "submit" && caption) caption.textContent = "Your calculation";
      if (ev && form.hasAttribute("data-remember")) {
        var p = loadPrefs() || {};
        REMEMBER.forEach(function (k) { if (el[k]) p[k] = el[k].value; });
        savePrefs(p);
      }
      if (ev && !used) {
        used = true;
        TS.track("calculator_used", { page: location.pathname, unit: val("unit"), mode: valueMode ? "value" : "offer" });
      }
    }

    // A weight passed from the vehicle weight lookup (?weight=2628). Only the
    // weight field is filled; saved yard settings are left as they are.
    var fromLookup = false;
    var qw = null;
    try { qw = new URLSearchParams(location.search).get("weight"); } catch (e) {}
    var qn = Calc.parseNumber(qw);
    if (el.weightLbs && qn && qn > 0 && qn <= 20000) {
      el.weightLbs.value = String(qn);
      fromLookup = true;
    }

    // Numbers sent from another TowScope tool. Nothing is filled in until the
    // visitor confirms, and filling in doesn't save their yard settings.
    var Kit = window.TowScopeKit;
    if (Kit && form.hasAttribute("data-accept-handoff")) {
      var pending = Kit.handoff.peek(location.pathname);
      if (pending) {
        Kit.handoff.banner(form, pending, function (f) {
          fields.forEach(function (k) { if (f[k] !== undefined && el[k]) el[k].value = f[k]; });
          var extra = form.querySelector("details.extra");
          if (extra && (Number(f.deductions) > 0 || Number(f.otherCosts) > 0)) extra.open = true;
          update();
          if (caption) caption.textContent = "From the " + pending.from;
        });
      }
    }
    if (Kit) Kit.bindPrint(form);

    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", function (e) { e.preventDefault(); update(e); });
    update();
    if (caption && fromLookup) caption.textContent = "Weight from lookup" + (prefs ? " · your yard settings" : "");
    else if (prefs && caption) caption.textContent = "Example weight · your yard settings";
  }

  function initLeadForm(form) {
    var kind = form.getAttribute("data-lead");
    var done = form.parentNode.querySelector("[data-thanks]");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = String(v).trim(); });
      if (data.website) return; // honeypot filled: a bot
      delete data.website;
      var btn = form.querySelector("button[type=submit]");
      if (btn) btn.disabled = true;
      TS.submitLead(kind, data).then(function () {
        TS.track(kind === "early_access" ? "early_access_submitted" : "vehicle_requested", {
          business_type: data.business_type, volume: data.volume, page: location.pathname
        });
        form.hidden = true;
        if (done) { done.hidden = false; done.focus(); }
      }, function () {
        if (btn) btn.disabled = false;
        alert("Sorry, that didn't go through. Please try again.");
      });
    });
  }

  $all("form[data-calc]").forEach(initCalc);
  $all("form[data-lead]").forEach(initLeadForm);
  $all("[data-track]").forEach(function (a) {
    a.addEventListener("click", function () { TS.track("cta_click", { cta: a.getAttribute("data-track"), page: location.pathname }); });
  });
  // Header "All tools" menu: close on Escape or a click outside it.
  $all("details.nav-tools").forEach(function (d) {
    document.addEventListener("click", function (e) { if (d.open && !d.contains(e.target)) d.open = false; });
    d.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && d.open) { d.open = false; var s = d.querySelector("summary"); if (s) s.focus(); }
    });
  });
  var yr = $("[data-year]");
  if (yr) yr.textContent = String(new Date().getFullYear());
})();
