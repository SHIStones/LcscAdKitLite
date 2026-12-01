/* The native AD panel publishes its running host's theme over its own channel. */
(function () {
  'use strict';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var seeded = root.getAttribute('data-theme');
  var pending = false, hostTheme = root.getAttribute('data-theme-source') === 'altium' &&
    (seeded === 'light' || seeded === 'dark') ? seeded : null;
  var styled = false, readyPending = false, readySent = false;
  function pageReady() {
    if (!styled || readyPending || readySent) return;
    readyPending = true;
    var postedTheme = root.getAttribute('data-theme');
    fetch('/api/ui_ready', {method: 'POST', headers: {'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (window.getKitToken ? window.getKitToken() : location.hash.slice(1).replace(/^manage&?/, ''))},
      body: JSON.stringify({theme: postedTheme, view: root.getAttribute('data-view') || 'catalog'})}).then(function (response) {
      if (!response.ok) throw new Error('页面尚未就绪');
      return response.json();
    }).then(function (value) { readySent = value.ready === true && root.getAttribute('data-theme') === postedTheme; }).catch(function () {}).then(function () {
      readyPending = false;
      if (!readySent) window.setTimeout(sync, 250);
    });
  }
  function apply(theme, source) {
    if (theme !== 'light' && theme !== 'dark') return;
    var changed = root.getAttribute('data-theme') !== theme;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-source', source);
    root.style.colorScheme = theme;
    if (changed) { readySent = false; window.dispatchEvent(new Event('idesign-theme-change')); }
  }
  function fallback() { apply(hostTheme || (media && media.matches ? 'dark' : 'light'), hostTheme ? 'altium' : 'system'); }
  function sync() {
    if (pending) return;
    pending = true;
    fetch('/api/theme', {method: 'POST', headers: {'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (window.getKitToken ? window.getKitToken() : location.hash.slice(1).replace(/^manage&?/, ''))}, body: '{}'}).then(function (response) {
      if (!response.ok) throw new Error('宿主主题暂不可用');
      return response.json();
    }).then(function (value) {
      hostTheme = value.theme === 'light' || value.theme === 'dark' ? value.theme : null;
      if (hostTheme) apply(hostTheme, value.source || 'altium');
      else fallback();
    }).catch(fallback).then(function () { pending = false; pageReady(); });
  }
  document.addEventListener('DOMContentLoaded', function () {
    function confirmStyles() {
      if (styled) return;
      if (!window.getComputedStyle(root).getPropertyValue('--bg').trim()) {
        window.setTimeout(confirmStyles, 100); return;
      }
      // AD's embedded browser can suspend frame callbacks behind the loading
      // cover. Resolve layout after CSS loads so the cover cannot deadlock it.
      document.body.getBoundingClientRect();
      styled = true; pageReady();
    }
    window.requestAnimationFrame(function () { window.requestAnimationFrame(function () {
      confirmStyles();
    }); });
    window.setTimeout(confirmStyles, 150);
  });
  fallback(); sync();
  window.setInterval(function () { if (!document.hidden) sync(); }, 1000);
  window.addEventListener('focus', sync);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
  if (media) {
    if (media.addEventListener) media.addEventListener('change', fallback);
    else if (media.addListener) media.addListener(fallback);
  }
})();
