/*
 * Binds the scrap price per ton converter page.
 * Needs convert.js (TowScopeConvert) and hooks.js (TowScope.track).
 * Reads the visitor's saved yard rate (towscope:yard-prefs) to prefill the
 * quote, but never writes it: saved settings belong to the scrap calculators.
 */
(function () {
  "use strict";
  var C = window.TowScopeConvert;
  var TS = window.TowScope || { track: function () {} };
  var form = document.querySelector("form[data-convert]");
  if (!C || !form) return;
  var el = form.elements;
  var $ = function (s) { return form.querySelector(s); };
  var errorBox = $("[data-errors]");
  var caption = $("[data-caption]");
  var approx = $("[data-approx]");
  var offerLink = $("[data-offer-link]");
  var targetOut = $("[data-target-out]");
  var used = false;

  var prefs = null;
  try { prefs = JSON.parse(localStorage.getItem("towscope:yard-prefs") || "null"); } catch (e) {}
  var startCaption = "Example quote";
  if (prefs && prefs.rate && C.UNITS[prefs.unit]) {
    el.price.value = prefs.rate;
    el.unit.value = prefs.unit;
    startCaption = "Your saved yard rate";
  }
  var params = new URLSearchParams(location.search);
  var qw = C.parseDecimal(params.get("weight"));
  if (qw && typeof qw === "object") {
    el.weightLbs.value = params.get("weight");
    startCaption = startCaption === "Example quote" ? "Weight from lookup" : startCaption + " · weight from lookup";
  }
  caption.textContent = startCaption;

  function update(ev) {
    var r = C.convert({ price: el.price.value, unit: el.unit.value, weightLbs: el.weightLbs.value });
    ["price", "unit", "weightLbs"].forEach(function (f) { el[f].removeAttribute("aria-invalid"); });
    if (!r.ok) {
      r.errors.forEach(function (e) { if (el[e.field]) el[e.field].setAttribute("aria-invalid", "true"); });
      errorBox.textContent = r.errors[0].msg;
      errorBox.hidden = false;
      return;
    }
    errorBox.hidden = true;
    var anyApprox = false;
    C.ORDER.forEach(function (k) {
      var x = r.rates[k];
      $('[data-rate="' + k + '"]').textContent = (x.exact ? "" : "≈ ") + x.text;
      if (!x.exact) anyApprox = true;
      $('[data-row="' + k + '"]').classList.toggle("quoted", k === el.unit.value);
    });
    approx.hidden = !anyApprox;
    $("[data-car]").textContent = r.carText;
    Array.prototype.forEach.call(form.querySelectorAll("[data-at]"), function (b) {
      var v = C.valueAt(Number(b.getAttribute("data-at")), el.price.value, el.unit.value);
      b.textContent = v ? v.text : "—";
    });
    var w = C.parseDecimal(el.weightLbs.value);
    offerLink.href = "/junk-car-offer-calculator/" + (w && typeof w === "object" ? "?weight=" + encodeURIComponent(el.weightLbs.value.replace(/[,\s]/g, "")) : "");

    var need = el.target.value ? C.priceNeeded(el.target.value, el.weightLbs.value) : null;
    if (need) {
      var u = C.UNITS[el.unit.value];
      targetOut.textContent = "The yard must pay at least " + need[el.unit.value] + " per " + u.label.toLowerCase() +
        " (" + C.ORDER.filter(function (k) { return k !== el.unit.value; }).map(function (k) {
          return need[k] + " per " + C.UNITS[k].label.toLowerCase();
        }).join(", ") + ").";
    } else {
      targetOut.textContent = el.target.value ? "Enter a dollar amount and a car weight." : "Enter an amount to see the lowest price per unit that gets this car there.";
    }

    if (ev && caption.textContent !== "Your numbers") caption.textContent = "Your numbers";
    if (ev && !used) {
      used = true;
      TS.track("converter_used", { page: location.pathname, unit: el.unit.value });
    }
  }

  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); update(e); });
  update();
})();
