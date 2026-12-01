/* Native operations are queued over a capability-protected host channel. */
(function () {
  'use strict';
  function api(op, value) {
    return fetch('/api/' + op, {method: 'POST', headers: {'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (window.getKitToken ? window.getKitToken() : location.hash.slice(1).replace(/^manage&?/, ''))}, body: JSON.stringify(value)}).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'AD 请求失败'); return d; });
    });
  }
  window.iDesignHost = {
    available: function () { return window.iDesignADHostConnected === true; },
    place: function (ticket, onProgress) {
      if (!/^[0-9a-f]{32}$/.test(ticket)) return Promise.reject(new Error('放置凭证无效'));
      return api('host_place', {ticket: ticket}).then(function (action) {
        return new Promise(function (resolve, reject) {
          var deadline = Date.now() + 125000;
          var interactive = false;
          function poll() {
            api('placement_status', {id: action.id}).then(function (result) {
              if (result.state === 'done') resolve(result);
              else if (result.state === 'error') reject(new Error(result.message || 'AD 放置失败'));
              else if (result.state === 'dispatched' && !interactive) {
                interactive = true;
                deadline = Date.now() + 1805000;
                if (onProgress) onProgress('请在 AD 原理图单击落点，按 Esc 结束放置。');
                setTimeout(poll, 500);
              }
              else if (Date.now() > deadline) reject(new Error('AD 放置请求超时'));
              else setTimeout(poll, 500);
            }).catch(reject);
          }
          poll();
        });
      });
    }
  };
})();
