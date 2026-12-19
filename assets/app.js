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
    var fields = ["weightLbs", "rate", "unit", "transport", "targetProfit", "askingPrice"];
    var el = {};
    fields.forEach(function (f) { el[f] = form.elements[f]; });
    var outs = {};
    $all("[data-out]", form).forEach(function (o) { outs[o.getAttribute("data-out")] = o; });
    var shows = {};
    $all("[data-show]", form).forEach(function (o) { shows[o.getAttribute("data-show")] = o; });
    var errorBox = $("[data-errors]", form);
    var used = false;

    // Restore the visitor's own yard settings, if they changed them before.
    var prefs = loadPrefs();
    if (prefs && form.hasAttribute("data-remember")) {
      ["rate", "unit", "transport", "targetProfit"].forEach(function (k) {
        if (prefs[k] !== undefined && el[k]) el[k].value = prefs[k];
      });
    }

    function show(name, on) { if (shows[name]) shows[name].hidden = !on; }

    function update(ev) {
      var r = Calc.calculate({
        weightLbs: el.weightLbs.value,
        rate: el.rate.value,
        unit: el.unit.value,
        transport: el.transport.value,
        targetProfit: el.targetProfit.value,
        askingPrice: el.askingPrice ? el.askingPrice.value : ""
      });
      fields.forEach(function (f) { if (el[f]) el[f].removeAttribute("aria-invalid"); });
      if (!r.ok) {
        r.errors.forEach(function (e) { if (el[e.field]) el[e.field].setAttribute("aria-invalid", "true"); });
        if (errorBox) { errorBox.textContent = r.errors[0].msg; errorBox.hidden = false; }
        show("ok", false); show("short", false); show("ask", false);
        if (outs.payout) outs.payout.textContent = "—";
        return;
      }
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ""; }
      var F = Calc.formatMoney;
      if (outs.payout) outs.payout.textContent = F(r.payoutCents);
      if (outs.transport) outs.transport.textContent = F(-r.costsCents);
      if (outs.profit) outs.profit.textContent = F(-r.targetProfitCents);
      if (outs.maxOffer) outs.maxOffer.textContent = F(r.maxOfferCents);
      if (outs.shortfall) outs.shortfall.textContent = F(r.shortfallCents);
      if (outs.atAsk) outs.atAsk.textContent = F(r.profitAtAskCents);
      show("ok", r.maxOfferCents !== null);
      show("short", r.maxOfferCents === null);
      show("ask", r.profitAtAskCents !== null);

      if (ev && form.hasAttribute("data-remember")) {
        savePrefs({ rate: el.rate.value, unit: el.unit.value, transport: el.transport.value, targetProfit: el.targetProfit.value });
      }
      if (ev && !used) {
        used = true;
        TS.track("calculator_used", { page: location.pathname, unit: el.unit.value });
      }
    }

    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", function (e) { e.preventDefault(); update(e); });
    update();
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
  var yr = $("[data-year]");
  if (yr) yr.textContent = String(new Date().getFullYear());
})();
