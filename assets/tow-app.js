/*
 * TowScope tow job profit calculator page.
 * Needs tow-calc.js (TowScopeTowCalc) and hooks.js (TowScope.track).
 *
 * Saved costs live under their own key, "towscope:tow-profile", and are only
 * written when the visitor presses "Save as my costs". The scrap calculators'
 * key ("towscope:yard-prefs") is never read or written here.
 */
(function () {
  "use strict";
  var Calc = window.TowScopeTowCalc;
  var TS = window.TowScope || { track: function () {} };
  var PROFILE_KEY = "towscope:tow-profile";
  var form = document.querySelector("form[data-tow]");
  if (!form || !Calc) return;

  var COST_FIELDS = ["fuelPrice", "mpg", "maintenance", "target", "labor", "overhead", "feePct"];
  var JOB_FIELDS = ["payment", "miles", "legPickup", "legLoaded", "legReturn", "minutes", "extras"];
  var MORE_FIELDS = ["labor", "overhead", "feePct"];
  var EXAMPLE = {
    payment: "175", miles: "60", legPickup: "10", legLoaded: "25", legReturn: "25", minutes: "120", extras: "10",
    fuelPrice: "3.80", mpg: "8", maintenance: "0.35", target: "60", labor: "", overhead: "", feePct: ""
  };
  var F = Calc.formatMoney;

  function $(sel, root) { return (root || form).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || form).querySelectorAll(sel)); }
  function field(name) { return form.elements[name]; }
  function val(name) { var el = field(name); return el ? el.value : ""; }
  function setVal(name, v) { var el = field(name); if (el) el.value = v == null ? "" : v; }

  function loadProfile() {
    try {
      var p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
      return p && typeof p === "object" ? p : null;
    } catch (e) { return null; }
  }
  function saveProfile(p) {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); return true; } catch (e) { return false; }
  }
  function clearProfile() { try { localStorage.removeItem(PROFILE_KEY); } catch (e) {} }

  var outs = {};
  $all("[data-out]").forEach(function (o) { outs[o.getAttribute("data-out")] = o; });
  var lines = {};
  $all("[data-line]").forEach(function (o) { lines[o.getAttribute("data-line")] = o; });
  function out(name, text) { if (outs[name]) outs[name].textContent = text; }
  function line(name, on) { if (lines[name]) lines[name].hidden = !on; }

  var ui = {
    caption: $("[data-caption]"),
    resultCaption: $("[data-result-caption]"),
    errors: $("[data-errors]"),
    errorList: $("[data-error-list]"),
    results: $("[data-results]"),
    total: $(".tow-total"),
    statusText: $("[data-status-text]"),
    headline: $("[data-headline]"),
    subline: $("[data-subline]"),
    included: $("[data-included]"),
    waitNote: $("[data-wait-note]"),
    announce: $("[data-announce]"),
    bar: $("[data-bar]"),
    barStatus: $("[data-bar-status]"),
    barValue: $("[data-bar-value]"),
    more: $("[data-more]"),
    breakdown: $("[data-breakdown]"),
    profileStatus: $("[data-profile-status]"),
    saveNote: $("[data-save-note]"),
    clearBtn: $("[data-clear-profile]"),
    milesToggle: $("[data-miles-toggle]"),
    legsSum: $("[data-legs-sum]")
  };
  var SAVE_NOTE = ui.saveNote.textContent;

  var state = {
    mode: "offer",
    milesMethod: "total",
    example: false,
    tracked: false,
    lastAnnounced: "",
    lastResult: null
  };

  // ---------- helpers ----------
  function num(n, digits) {
    return Number(n).toLocaleString("en-US", { maximumFractionDigits: digits == null ? 2 : digits });
  }
  function rawMoney(name) {
    var q = Calc.parse(val(name));
    if (!q || q.bad || q.neg) return val(name);
    var cents = Calc._q.centsNearest(q);
    return Calc.formatShort(cents);
  }
  function minutesText() {
    var m = Calc.parse(val("minutes"));
    return m && !m.bad && !m.neg ? num(Number(m.n) / Number(m.d), 1) + " min" : "";
  }
  function costsSnapshot() {
    var p = {};
    COST_FIELDS.forEach(function (k) { p[k] = val(k).trim(); });
    return p;
  }
  function sameAsProfile(profile) {
    if (!profile) return false;
    var now = costsSnapshot();
    return COST_FIELDS.every(function (k) { return (profile[k] || "") === now[k]; });
  }

  function setCaption() {
    var profile = loadProfile();
    var text = state.example ? "Example job · not saved" : "Your job";
    ui.caption.textContent = text;
    ui.resultCaption.textContent = state.example ? "Example" : (state.mode === "offer" ? "Check an offer" : "Price a tow");
    if (!profile) {
      ui.profileStatus.textContent = "Not saved";
      ui.clearBtn.hidden = true;
    } else {
      ui.profileStatus.textContent = sameAsProfile(profile) ? "Saved on this device" : (state.example ? "Example costs · saved costs kept" : "Changed · not saved");
      ui.clearBtn.hidden = false;
    }
  }

  // ---------- mode and miles ----------
  function applyMode() {
    $all("[data-offer-only]").forEach(function (el) { el.hidden = state.mode !== "offer"; });
    $all('input[name="mode"]').forEach(function (r) { r.checked = r.value === state.mode; });
  }
  function applyMiles() {
    $all("[data-miles]").forEach(function (el) { el.hidden = el.getAttribute("data-miles") !== state.milesMethod; });
    ui.milesToggle.textContent = state.milesMethod === "total" ? "Split into legs" : "Enter one total instead";
    ui.milesToggle.setAttribute("aria-pressed", state.milesMethod === "legs" ? "true" : "false");
  }

  // ---------- render ----------
  function readInputs() {
    var inp = { mode: state.mode, milesMethod: state.milesMethod };
    COST_FIELDS.concat(JOB_FIELDS).forEach(function (k) { inp[k] = val(k); });
    return inp;
  }

  function showErrors(r) {
    var seen = {};
    ui.errorList.textContent = "";
    r.errors.forEach(function (e) {
      if (seen[e.field]) return;
      seen[e.field] = true;
      var li = document.createElement("li");
      li.textContent = e.msg;
      ui.errorList.appendChild(li);
      var el = field(e.field);
      // Blank fields aren't "invalid" until the visitor has touched the job.
      if (el && (el.value.trim() !== "" || el.getAttribute("data-touched"))) el.setAttribute("aria-invalid", "true");
    });
    ui.errors.hidden = false;
    ui.results.hidden = true;
    ui.barStatus.textContent = "Result";
    ui.barValue.textContent = "Fill in the job";
  }

  // Other scripts (tow-extras.js) listen for "tow:render" to add the what-if
  // table and the transfer buttons without touching this file's logic.
  function render() {
    var r = renderCore();
    try { document.dispatchEvent(new CustomEvent("tow:render", { detail: { result: r, inputs: readInputs() } })); } catch (e) {}
    return r;
  }

  function renderCore() {
    var r = Calc.calculate(readInputs());
    state.lastResult = r;
    COST_FIELDS.concat(JOB_FIELDS).forEach(function (k) { var el = field(k); if (el) el.removeAttribute("aria-invalid"); });
    updateLegsSum();
    setCaption();
    if (!r.ok) { showErrors(r); return r; }
    ui.errors.hidden = true;
    ui.results.hidden = false;

    var c = r.cents;
    var target = rawMoney("target");
    var minText = minutesText();

    // breakdown
    out("fuelLabel", "Fuel · " + num(r.miles) + " mi ÷ " + num(Number(val("mpg").replace(/[$,\s]/g, "")), 2) + " MPG × " + rawMoneyExact("fuelPrice"));
    out("fuel", F(c.fuel));
    out("maintLabel", "Maintenance · " + num(r.miles) + " mi × " + rawMoneyExact("maintenance"));
    out("maint", F(c.maint));
    out("extras", F(c.extras)); line("extras", r.included.extras);
    out("laborLabel", "Driver · " + minText + " at " + rawMoney("labor") + "/hr");
    out("labor", F(c.labor)); line("labor", r.included.labor);
    out("overhead", F(c.overhead)); line("overhead", r.included.overhead);
    var feePct = num(Number(val("feePct").replace(/[%,\s]/g, "")), 2) + "%";

    var total = ui.total;
    total.className = "ticket-total tow-total";
    var status, headline, sub, barStatus, barValue, say;

    if (r.mode === "offer") {
      var pay = Calc.formatShort(c.payment);
      out("feeLabel", "Fee · " + feePct + " of " + pay);
      out("fee", F(c.fee)); line("fee", r.included.fee);
      line("target", false);
      out("increase", F(c.increase)); line("increase", c.increase > 0n);
      out("leftLabel", c.left < 0n ? "Loss at " + pay : "Left at " + pay);
      out("left", F(c.left)); line("left", true);
      out("perHour", F(c.perHour)); line("perHour", true);
      out("minQuote", F(c.minQuote)); line("minQuote", r.status === "meets");
      out("costs", F(c.costs)); line("costs", true);
      out("breakEven", F(c.breakEven)); line("breakEven", true);
      var showWait = r.status === "meets" && r.waitMinutes !== null;
      out("wait", showWait ? num(Number(r.waitMinutes), 0) + " min" : "");
      line("wait", showWait);
      ui.waitNote.hidden = !showWait;

      if (r.status === "below_cost") {
        status = "Below cost";
        headline = "Loses " + F(-c.left);
        sub = "Ask for " + F(c.minQuote) + " to cover costs and your " + target + "/hour target.";
        barValue = "Loses " + F(-c.left);
      } else if (r.status === "below_target") {
        status = "Below your target";
        headline = "Ask for " + F(c.minQuote);
        sub = "Add " + F(c.increase) + " to this offer. At " + pay + " you keep " + F(c.left) + " after entered costs, or " + F(c.perHour) + " per hour. Your target is " + target + " per hour" + (r.included.labor ? " after labor." : ".");
        barValue = "Ask " + F(c.minQuote);
      } else {
        status = "Meets your target";
        headline = "Left " + F(c.left);
        sub = F(c.perHour) + " an hour. Your minimum for this job is " + F(c.minQuote) + ".";
        barValue = "Left " + F(c.left);
      }
      total.classList.add("s-" + r.status);
      say = status + ". " + (r.status === "meets" ? "" : "Ask for " + F(c.minQuote) + ". ") +
        (c.left < 0n ? "Loss of " + F(-c.left) : F(c.left) + " left, " + F(c.perHour) + " per hour") + ".";
    } else {
      out("feeLabel", "Fee · " + feePct + " of " + F(c.minQuote));
      out("fee", F(c.feeAtQuote)); line("fee", r.included.fee);
      out("targetLabel", "Your target · " + minText + " at " + target + "/hr");
      out("target", F(c.targetDollars)); line("target", true);
      ["increase", "left", "perHour", "minQuote", "wait"].forEach(function (k) { line(k, false); });
      ui.waitNote.hidden = true;
      out("costs", F(c.costsAtQuote)); line("costs", true);
      out("breakEven", F(c.breakEven)); line("breakEven", true);
      status = "Minimum quote";
      headline = "Quote " + F(c.minQuote);
      sub = "The least to charge for " + target + " an hour over " + minText + ", after estimated costs.";
      barValue = "Quote " + F(c.minQuote);
      total.classList.add("s-quote");
      say = "Minimum quote " + F(c.minQuote) + ". Break-even " + F(c.breakEven) + ".";
    }
    ui.statusText.textContent = status;
    ui.headline.textContent = headline;
    ui.subline.textContent = sub;
    ui.included.textContent = includedText(r);
    ui.barStatus.textContent = status;
    ui.barValue.textContent = barValue;
    r.say = say;
    return r;
  }

  function rawMoneyExact(name) {
    // Show per-unit rates as typed (e.g. $0.35, $3.799), not rounded to cents.
    var s = val(name).replace(/[$,\s]/g, "");
    if (s === "") s = "0";
    var n = Number(s);
    if (!isFinite(n)) return val(name);
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }

  function includedText(r) {
    var inc = ["fuel"];
    if (r.included.maintenance) inc.push("maintenance");
    if (r.included.extras) inc.push("tolls");
    if (r.included.labor) inc.push("driver pay");
    if (r.included.overhead) inc.push("overhead");
    if (r.included.fee) inc.push("the fee");
    var before = [];
    if (!r.included.maintenance) before.push("maintenance");
    if (!r.included.labor) before.push("driver pay");
    if (!r.included.overhead) before.push("fixed overhead");
    before.push("taxes");
    function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
    var s = "Includes " + list(inc) + ". Before " + list(before) + ".";
    if (r.included.labor) s += " Your target is what's left after paying the driver.";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function updateLegsSum() {
    if (state.milesMethod !== "legs") { ui.legsSum.textContent = ""; return; }
    var total = 0, any = false, bad = false;
    ["legPickup", "legLoaded", "legReturn"].forEach(function (k) {
      var q = Calc.parse(val(k));
      if (q === null) return;
      if (q.bad || q.neg) { bad = true; return; }
      any = true; total += Number(q.n) / Number(q.d);
    });
    ui.legsSum.textContent = any && !bad ? "= " + num(total) + " miles total" : "";
  }

  // ---------- announce + analytics after edits settle ----------
  var settleTimer = null;
  function settle(fromUser) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () {
      var r = state.lastResult;
      var text = r && r.ok ? r.say : (r ? "Result hidden. " + r.errors[0].msg : "");
      if (text && text !== state.lastAnnounced) {
        ui.announce.textContent = text;
        state.lastAnnounced = text;
      }
      if (fromUser && r && r.ok && !state.example && !state.tracked) {
        state.tracked = true;
        TS.track("tow_calc_completed", { mode: r.mode, miles_method: state.milesMethod });
      }
    }, 900);
  }

  // ---------- actions ----------
  function fillCosts(src) {
    COST_FIELDS.forEach(function (k) { setVal(k, src[k] || ""); });
    var anyMore = MORE_FIELDS.some(function (k) { return (src[k] || "") !== "" && Number(src[k]) !== 0; });
    if (anyMore) ui.more.open = true;
  }
  function clearJob() {
    JOB_FIELDS.forEach(function (k) { setVal(k, ""); var el = field(k); if (el) el.removeAttribute("data-touched"); });
  }
  function loadExample() {
    JOB_FIELDS.forEach(function (k) { setVal(k, EXAMPLE[k]); });
    COST_FIELDS.forEach(function (k) { setVal(k, EXAMPLE[k]); });
    state.example = true;
    render();
  }

  function onSave() {
    var r = Calc.calculate(readInputs());
    var costErr = (r.errors || []).filter(function (e) { return COST_FIELDS.indexOf(e.field) !== -1; });
    if (costErr.length) {
      ui.saveNote.textContent = "Not saved. " + costErr[0].msg;
      var el = field(costErr[0].field);
      if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); }
      return;
    }
    var p = costsSnapshot();
    p.savedAt = new Date().toISOString();
    if (saveProfile(p)) {
      state.example = false;
      ui.saveNote.textContent = "Saved in this browser. Start another call keeps these costs.";
      TS.track("tow_profile_saved", { has_labor: !!Number(p.labor), has_overhead: !!Number(p.overhead), has_fee: !!Number(p.feePct) });
    } else {
      ui.saveNote.textContent = "Couldn't save: this browser is blocking storage.";
    }
    render();
  }
  function onClearProfile() {
    clearProfile();
    ui.saveNote.textContent = "Saved costs cleared from this browser. The numbers above stay until you change them.";
    TS.track("tow_profile_cleared", {});
    render();
  }
  function onNewCall() {
    clearJob();
    var profile = loadProfile();
    if (profile) fillCosts(profile);
    state.example = false;
    state.tracked = false;
    ui.saveNote.textContent = SAVE_NOTE;
    render();
    TS.track("tow_new_call", { mode: state.mode });
    var first = state.mode === "offer" ? field("payment") : (state.milesMethod === "total" ? field("miles") : field("legPickup"));
    if (first) first.focus();
  }

  // ---------- events ----------
  form.addEventListener("input", function (e) {
    var t = e.target;
    if (t.name === "mode") return;
    if (t.name) t.setAttribute("data-touched", "1");
    if (state.example && t.name) state.example = false;
    if (COST_FIELDS.indexOf(t.name) !== -1) ui.saveNote.textContent = SAVE_NOTE;
    render();
    settle(true);
  });
  form.addEventListener("change", function (e) {
    if (e.target.name === "mode") {
      state.mode = e.target.value;
      applyMode();
      render();
      settle(true);
      TS.track("tow_mode_switch", { to: state.mode });
    }
  });
  form.addEventListener("submit", function (e) { e.preventDefault(); render(); settle(true); });
  ui.milesToggle.addEventListener("click", function () {
    state.milesMethod = state.milesMethod === "total" ? "legs" : "total";
    applyMiles();
    render();
    settle(true);
    var f = state.milesMethod === "legs" ? field("legPickup") : field("miles");
    if (f) f.focus();
  });
  $("[data-save]").addEventListener("click", onSave);
  ui.clearBtn.addEventListener("click", onClearProfile);
  $("[data-new-call]").addEventListener("click", onNewCall);
  $("[data-example]").addEventListener("click", function () {
    loadExample();
    settle(false);
    TS.track("tow_example_loaded", {});
  });

  // ---------- mobile: compact result bar that stays above the keyboard ----------
  var mobile = window.matchMedia ? window.matchMedia("(max-width: 899px)") : { matches: false };
  var resultEl = document.getElementById("tow-result");
  var inputsEl = $(".tow-inputs");
  var resultVisible = false, inputsVisible = false;
  function updateBar() {
    var on = mobile.matches && inputsVisible && !resultVisible;
    ui.bar.classList.toggle("on", on);
    document.body.classList.toggle("tow-bar-on", on);
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.target === resultEl) resultVisible = en.isIntersecting;
        if (en.target === inputsEl) inputsVisible = en.isIntersecting;
      });
      updateBar();
    }, { threshold: [0, 0.15] }).observe(resultEl);
    // Separate observer so the result threshold doesn't hide the bar too early.
    new IntersectionObserver(function (entries) {
      inputsVisible = entries[0].isIntersecting; updateBar();
    }).observe(inputsEl);
  }
  if (window.visualViewport) {
    var vv = window.visualViewport;
    var place = function () {
      var hidden = window.innerHeight - vv.height - vv.offsetTop;
      ui.bar.style.transform = hidden > 1 ? "translateY(" + (-hidden) + "px)" : "";
    };
    vv.addEventListener("resize", place);
    vv.addEventListener("scroll", place);
  }
  ui.bar.addEventListener("click", function (e) {
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    ui.breakdown.open = true;
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
    resultEl.focus({ preventScroll: true });
  });
  if (mobile.matches) ui.breakdown.open = false;

  // ---------- start ----------
  applyMode();
  applyMiles();
  var saved = loadProfile();
  if (saved) {
    fillCosts(saved);
    clearJob();
    state.example = false;
    TS.track("tow_return_visit", {});
  } else {
    JOB_FIELDS.forEach(function (k) { setVal(k, EXAMPLE[k]); });
    COST_FIELDS.forEach(function (k) { setVal(k, EXAMPLE[k]); });
    state.example = true;
  }
  render();
})();
