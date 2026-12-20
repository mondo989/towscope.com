/*
 * assets/kit.js
 * Small pieces shared by the TowScope calculators:
 *   TowScopeKit.truck     read the saved truck costs; merge-save on request
 *   TowScopeKit.handoff   carry numbers to another tool, applied only after
 *                         the visitor confirms on the receiving page
 *   TowScopeKit.sensitivity  fill a "what changes the answer" table
 *   TowScopeKit.bindPrint print buttons
 *
 * Storage rules:
 *   "towscope:tow-profile"  truck costs saved on the tow job profit page.
 *       Other tools read it. They write it only when the visitor presses a
 *       save button, and then only merge the keys they show, so a target,
 *       overhead or fee saved elsewhere is never lost.
 *   "towscope:yard-prefs"   the offer calculator's yard settings. Read-only here.
 *   "towscope:handoff"      sessionStorage, one pending transfer, 30 minutes.
 */
(function () {
  "use strict";
  var PROFILE_KEY = "towscope:tow-profile";
  var HANDOFF_KEY = "towscope:handoff";
  var HANDOFF_TTL = 30 * 60 * 1000;
  var TS = window.TowScope || { track: function () {} };

  function readJSON(store, key) {
    try {
      var v = JSON.parse(store.getItem(key) || "null");
      return v && typeof v === "object" ? v : null;
    } catch (e) { return null; }
  }

  // ---------- truck profile ----------
  var truck = {
    KEY: PROFILE_KEY,
    load: function () { return readJSON(localStorage, PROFILE_KEY); },
    // Merge only the given keys into the saved profile. Returns true on success.
    save: function (partial) {
      var p = truck.load() || {};
      Object.keys(partial).forEach(function (k) { p[k] = String(partial[k] == null ? "" : partial[k]).trim(); });
      p.savedAt = new Date().toISOString();
      try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); return true; } catch (e) { return false; }
    }
  };

  // ---------- handoff between tools ----------
  // payload: { to: "/path/", from: "Tool name", fields: {name: value},
  //            summary: [["Label", "shown value"], ...], note: "optional" }
  var handoff = {
    send: function (payload) {
      payload.at = Date.now();
      try { sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(payload)); } catch (e) { return false; }
      TS.track("handoff_sent", { from: location.pathname, to: payload.to });
      return true;
    },
    // Returns the pending payload for this page, or null. Leaves it in place
    // until accept()/decline() so a reload doesn't lose it.
    peek: function (path) {
      var p = readJSON(sessionStorage, HANDOFF_KEY);
      if (!p || p.to !== (path || location.pathname)) return null;
      if (!p.at || Date.now() - p.at > HANDOFF_TTL) { handoff.clear(); return null; }
      return p;
    },
    clear: function () { try { sessionStorage.removeItem(HANDOFF_KEY); } catch (e) {} },
    // Show a confirmation strip before `anchor`. Nothing is filled in until
    // the visitor presses "Use these numbers".
    banner: function (anchor, payload, onAccept) {
      var box = document.createElement("div");
      box.className = "handoff";
      box.setAttribute("role", "region");
      box.setAttribute("aria-label", "Numbers from " + payload.from);
      box.tabIndex = -1;
      var h = document.createElement("p");
      h.className = "handoff-title";
      h.textContent = "Bring in these numbers from the " + payload.from + "?";
      box.appendChild(h);
      var dl = document.createElement("dl");
      (payload.summary || []).forEach(function (row) {
        var d = document.createElement("div");
        var dt = document.createElement("dt"); dt.textContent = row[0];
        var dd = document.createElement("dd"); dd.textContent = row[1];
        d.appendChild(dt); d.appendChild(dd); dl.appendChild(d);
      });
      box.appendChild(dl);
      if (payload.note) {
        var n = document.createElement("p");
        n.className = "handoff-note";
        n.textContent = payload.note;
        box.appendChild(n);
      }
      var row = document.createElement("div");
      row.className = "handoff-actions";
      var yes = document.createElement("button");
      yes.type = "button"; yes.className = "btn btn-primary btn-sm"; yes.textContent = "Use these numbers";
      var no = document.createElement("button");
      no.type = "button"; no.className = "btn btn-outline btn-sm"; no.textContent = "Keep mine";
      row.appendChild(yes); row.appendChild(no);
      box.appendChild(row);
      anchor.parentNode.insertBefore(box, anchor);
      function done(msg) {
        handoff.clear();
        box.textContent = "";
        var p = document.createElement("p");
        p.className = "handoff-title";
        p.textContent = msg;
        box.appendChild(p);
        box.classList.add("done");
        setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 6000);
      }
      yes.addEventListener("click", function () {
        onAccept(payload.fields || {});
        TS.track("handoff_accepted", { from: payload.from, to: location.pathname });
        done("Done. Numbers from the " + payload.from + " are filled in below. Your saved settings weren't changed.");
      });
      no.addEventListener("click", function () {
        TS.track("handoff_declined", { from: payload.from, to: location.pathname });
        done("Kept your numbers.");
      });
      return box;
    }
  };

  // ---------- sensitivity table ----------
  // rows: [{ label, cents (BigInt|null), base (BigInt), note }]
  // format: cents -> string
  function sensitivity(tbody, rows, format) {
    tbody.textContent = "";
    rows.forEach(function (r, i) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.label;
      if (r.note) {
        var s = document.createElement("small");
        s.textContent = r.note;
        th.appendChild(s);
      }
      var v = document.createElement("td");
      v.className = "num";
      v.textContent = r.cents === null ? (r.empty || "—") : format(r.cents);
      var d = document.createElement("td");
      d.className = "num delta";
      if (i === 0 || r.cents === null) d.textContent = "";
      else {
        var diff = BigInt(r.cents) - BigInt(r.base);
        d.textContent = diff === 0n ? "no change" : (diff > 0n ? "+" : "") + format(diff);
        d.classList.add(diff < 0n ? "down" : diff > 0n ? "up" : "same");
      }
      tr.appendChild(th); tr.appendChild(v); tr.appendChild(d);
      if (i === 0) tr.className = "base";
      tbody.appendChild(tr);
    });
  }

  // ---------- print ----------
  function bindPrint(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll("[data-print]"), function (b) {
      b.addEventListener("click", function () {
        var stamp = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
        Array.prototype.forEach.call(document.querySelectorAll("[data-print-date]"), function (el) { el.textContent = "Printed " + stamp + " · towscope.com"; });
        TS.track("print_results", { page: location.pathname });
        window.print();
      });
    });
  }

  // Open collapsed sections inside calculators while printing, then restore.
  var reopened = [];
  window.addEventListener("beforeprint", function () {
    reopened = Array.prototype.filter.call(document.querySelectorAll(".ticket details:not([open])"), function (d) {
      if (d.closest(".no-print")) return false;
      d.open = true; return true;
    });
  });
  window.addEventListener("afterprint", function () {
    reopened.forEach(function (d) { d.open = false; });
    reopened = [];
  });

  window.TowScopeKit = { truck: truck, handoff: handoff, sensitivity: sensitivity, bindPrint: bindPrint };
})();
