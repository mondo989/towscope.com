/*
 * Vehicle weight lookup: filters the verified list that is already in the
 * page (rendered from the manufacturer reference file), so the list also
 * works without JavaScript. Needs hooks.js (TowScope.track).
 */
(function () {
  "use strict";
  var TS = window.TowScope || { track: function () {} };
  var form = document.querySelector("[data-wl-form]");
  var list = document.querySelector("[data-wl-list]");
  if (!form || !list) return;
  var q = form.querySelector("[data-wl-q]");
  var make = form.querySelector("[data-make-filter]");
  var status = document.querySelector("[data-wl-status]");
  var empty = document.querySelector("[data-wl-empty]");
  var items = Array.prototype.slice.call(list.querySelectorAll("details.wv"));
  var total = items.length;
  var searched = false;

  function squash(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ""); }
  items.forEach(function (d) { d._hay = squash(d.getAttribute("data-search")); });

  function apply(ev) {
    var tokens = q.value.split(/\s+/).map(squash).filter(Boolean);
    var mk = make.value;
    var shown = [];
    items.forEach(function (d) {
      var ok = (!mk || d.getAttribute("data-make") === mk) &&
        tokens.every(function (t) { return d._hay.indexOf(t) !== -1; });
      d.hidden = !ok;
      if (ok) shown.push(d);
    });
    var filtered = tokens.length || mk;
    status.textContent = filtered ? "Showing " + shown.length + " of " + total + " vehicles" : "Showing all " + total + " vehicles";
    empty.hidden = shown.length > 0;
    if (shown.length === 1 && filtered) shown[0].open = true;
    if (ev && !searched && filtered) {
      searched = true;
      TS.track("weight_lookup_search", { page: location.pathname });
    }
  }

  form.addEventListener("submit", function (e) { e.preventDefault(); apply(e); });
  q.addEventListener("input", apply);
  make.addEventListener("change", apply);
  items.forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (d.open) TS.track("weight_viewed", { vehicle: d.id });
    });
  });

  var params = new URLSearchParams(location.search);
  if (params.get("q")) q.value = params.get("q").slice(0, 60);
  apply();

  function openHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    var d = id && document.getElementById(id);
    if (d && d.classList.contains("wv")) {
      d.hidden = false;
      d.open = true;
      d.scrollIntoView({ block: "start" });
    }
  }
  window.addEventListener("hashchange", openHash);
  openHash();
})();
