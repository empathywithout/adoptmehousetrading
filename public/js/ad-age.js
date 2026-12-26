// Per-visitor ad age treatment.
//
// Loaded as a plain (blocking) script right BEFORE adsbygoogle.js on every
// page that carries ads, so it runs before any ad request can go out.
//
// Ads are paused until we know the visitor's answer to "are you 13 or
// older?". 13 or older gets normal ads. Under 13, closing the question, or a
// signed-in younger-player account (profiles.younger_player) gets
// non-personalized ads (requestNonPersonalizedAds = 1). Google's documented
// per-page switch for Auto ads:
// https://support.google.com/adsense/answer/9042142
//
// The answer lives only in this browser (localStorage "amht_age_gate"), the
// same way AdoptMeValues does it. Nothing is sent to our server. The privacy
// page has a button that clears it so the question comes back.
//
// Google Analytics gets two events: age_question_shown and
// age_question_closed. They exist to measure how many visitors ignore the
// question, because ads stay paused until it is closed. Never send which
// button was used: that would reveal someone's age, and the privacy page
// promises the answer stays in the browser.
//
// If you add hand-placed <ins class="adsbygoogle"> units, give them
// data-tag-for-age-treatment="1" when window.amhtAdsUnder13 is true.
(function () {
  var KEY = "amht_age_gate";
  var ads = (window.adsbygoogle = window.adsbygoogle || []);
  ads.pauseAdRequests = 1;

  function readAnswer() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function saveAnswer(answer) {
    try { localStorage.setItem(KEY, answer); } catch (e) { /* private mode: applies to this page only */ }
  }
  function storedProfile() {
    try { return JSON.parse(localStorage.getItem("amht_profile") || "null"); } catch (e) { return null; }
  }

  // Takes only an event name, so an answer can't be passed along by accident.
  function count(eventName) {
    try { if (typeof window.gtag === "function") window.gtag("event", eventName); } catch (e) { /* counting must never break the question */ }
  }

  // Pages marked noindex (a removed or missing listing, build or builder
  // gets a 404 + noindex from netlify/edge-functions/detail-pages.js) are
  // error pages: AdSense doesn't allow ads there, so they stay paused.
  function isNoindex() {
    var m = document.querySelector('meta[name="robots"]');
    return Boolean(m && /noindex/i.test(m.getAttribute("content") || ""));
  }

  function apply(answer) {
    var under13 = answer !== "13plus";
    window.amhtAdsUnder13 = under13;
    if (under13) ads.requestNonPersonalizedAds = 1;
    var go = function () { if (!isNoindex()) ads.pauseAdRequests = 0; };
    // The robots tag can come after this script in <head>, so decide once
    // the document is parsed.
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
    else go();
  }

  var answer = readAnswer();
  var profile = storedProfile();
  if (profile && profile.younger_player) answer = "under13"; // the account wins over the device
  if (answer) { apply(answer); return; }

  function ask() {
    if (document.getElementById("amht-age-gate")) return;
    if (isNoindex()) return; // no ads on this page, so no need to ask
    var bar = document.createElement("div");
    bar.id = "amht-age-gate";
    bar.setAttribute("role", "dialog");
    bar.setAttribute("aria-label", "Age question for ads");
    bar.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:560px;margin:0 auto;" +
      "background:var(--surface,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);border-radius:12px;" +
      "box-shadow:0 8px 30px rgba(0,0,0,.18);padding:14px 16px;font:14px/1.45 inherit;";
    bar.innerHTML =
      '<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;">' +
        '<div><strong>Quick question: are you 13 or older?</strong>' +
        '<div style="color:var(--muted,#666);font-size:13px;margin-top:2px;">It decides which kind of ads you see. Your answer is only saved in this browser.</div></div>' +
        '<button type="button" data-age="dismiss" aria-label="Close" style="background:none;border:none;font-size:18px;line-height:1;cursor:pointer;color:var(--muted,#666);padding:0;">×</button>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-primary" data-age="13plus">I’m 13 or older</button>' +
        '<button type="button" class="btn" data-age="under13">I’m under 13</button>' +
      '</div>';
    bar.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-age]");
      if (!btn) return;
      var choice = btn.getAttribute("data-age");
      // Closing without answering counts as under 13: the safe default.
      var final = choice === "13plus" ? "13plus" : "under13";
      saveAnswer(final);
      apply(final);
      bar.remove();
      count("age_question_closed");
    });
    document.body.appendChild(bar);
    count("age_question_shown");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ask);
  else ask();
})();
