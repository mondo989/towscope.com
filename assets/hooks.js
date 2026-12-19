/*
 * TowScope integration hooks. STUBS — nothing leaves the browser yet.
 *
 * No signup backend or analytics tool has been chosen yet. Every form and
 * every tracked event on the site goes through the two functions below, so
 * wiring a real service later means editing this one file.
 *
 *   TowScope.submitLead(kind, data) -> Promise<{ ok, id }>
 *       kind: "early_access" | "vehicle_request"
 *       TODO(backend): POST to the chosen service (Formspree, Supabase,
 *       a Google Form, etc.; GitHub Pages has no server of its own).
 *       Until then entries are kept in this browser's localStorage under
 *       "towscope:leads" so the flow can be tested end to end.
 *
 *   TowScope.track(event, props)
 *       TODO(analytics): forward to the chosen tool (Plausible, PostHog,
 *       GA4...). Until then events are only logged to the console.
 *       Never pass emails, phone numbers, VINs, addresses or private yard
 *       rates here: the spec keeps those out of analytics.
 */
(function () {
  "use strict";
  var LEADS_KEY = "towscope:leads";
  var PII_KEYS = /email|phone|name|vin|address|zip/i;

  function submitLead(kind, data) {
    var entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      kind: kind,
      page: location.pathname,
      submittedAt: new Date().toISOString(),
      data: data
    };
    try {
      var list = JSON.parse(localStorage.getItem(LEADS_KEY) || "[]");
      list.push(entry);
      localStorage.setItem(LEADS_KEY, JSON.stringify(list));
    } catch (e) { /* private mode or storage full: still resolve */ }
    console.info("[TowScope stub] submitLead — not sent anywhere yet", entry);
    return Promise.resolve({ ok: true, id: entry.id, stub: true });
  }

  function track(event, props) {
    var clean = {};
    Object.keys(props || {}).forEach(function (k) {
      if (!PII_KEYS.test(k)) clean[k] = props[k];
    });
    console.debug("[TowScope stub] track", event, clean);
  }

  // Dev helper: run TowScope.dumpLeads() in the console to see stored entries.
  function dumpLeads() {
    try { return JSON.parse(localStorage.getItem(LEADS_KEY) || "[]"); } catch (e) { return []; }
  }

  window.TowScope = Object.assign(window.TowScope || {}, {
    submitLead: submitLead,
    track: track,
    dumpLeads: dumpLeads
  });
})();
