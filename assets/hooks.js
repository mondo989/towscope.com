/*
 * assets/hooks.js
 * TowScope analytics hook. STUB: nothing leaves the browser.
 *
 *   TowScope.track(event, props)
 *       TODO(analytics): forward to the chosen tool (Plausible, PostHog,
 *       GA4...). Until then events are only logged to the console.
 *       Never pass emails, phone numbers, VINs, addresses or private yard
 *       rates here: the spec keeps those out of analytics.
 *
 * The early access and vehicle request forms were removed on 2026-12-20,
 * along with TowScope.submitLead. The site collects no personal details.
 */
(function () {
  "use strict";
  var PII_KEYS = /email|phone|name|vin|address|zip/i;

  function track(event, props) {
    var clean = {};
    Object.keys(props || {}).forEach(function (k) {
      if (!PII_KEYS.test(k)) clean[k] = props[k];
    });
    console.debug("[TowScope stub] track", event, clean);
  }

  window.TowScope = Object.assign(window.TowScope || {}, { track: track });
})();
