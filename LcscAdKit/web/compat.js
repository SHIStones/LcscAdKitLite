/* ES5 adapters for the APIs actually used by Capture 16.6 / 17.2. */
(function (w) {
  'use strict';
  w.getKitToken = function () {
    var h = (location.hash || '').replace(/^#/, '');
    if (h.indexOf('manage&') === 0) h = h.slice(7);
    else if (h.indexOf('manage') === 0) h = h.slice(6).replace(/^&/, '');
    var m = /[#&]token=([^&]+)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : h;
  };
  // Capture's IE control can expose physical viewport pixels with DPR=1 at
  // 150% Windows scaling. CEF and correctly scaled IE already include DPI.
  w.iDesignLegacyScale = function () {
    if (!document.documentMode) return 1;
    var dpi = Number(w.screen && w.screen.deviceXDPI) || 96;
    var ratio = Number(w.devicePixelRatio) || 1;
    return Math.max(1, Math.min(3, Math.round(dpi / (96 * ratio) * 100) / 100));
  };
  if (!Object.assign) Object.assign = function (target) {
    if (target == null) throw new TypeError('Object.assign target');
    target = Object(target);
    for (var i = 1; i < arguments.length; i++) if (arguments[i] != null) {
      var item = Object(arguments[i]);
      Object.keys(item).forEach(function (key) { target[key] = item[key]; });
    }
    return target;
  };
  if (!Number.isFinite) Number.isFinite = function (n) { return typeof n === 'number' && isFinite(n); };
  if (!Math.sign) Math.sign = function (n) { n = Number(n); return n === 0 || isNaN(n) ? n : n > 0 ? 1 : -1; };
  if (!Math.hypot) Math.hypot = function () {
    var largest = 0, sum = 0;
    for (var i = 0; i < arguments.length; i++) largest = Math.max(largest, Math.abs(Number(arguments[i])));
    if (!largest || !isFinite(largest)) return largest;
    for (var j = 0; j < arguments.length; j++) sum += Math.pow(Number(arguments[j]) / largest, 2);
    return largest * Math.sqrt(sum);
  };
  if (!w.Promise) {
    var enqueue = function (callback) { w.setTimeout(callback, 0); };
    function Promise(executor) {
      var self = this;
      self.state = 0; self.value = undefined; self.queue = [];
      function settle(state, value) {
        if (self.state) return;
        if (value === self) return settle(2, new TypeError('Promise cycle'));
        if (state === 1 && value && (typeof value === 'object' || typeof value === 'function')) {
          var then;
          try { then = value.then; } catch (e) { return settle(2, e); }
          if (typeof then === 'function') {
            var called = false;
            try { then.call(value, function (v) { if (!called) { called = true; settle(1, v); } }, function (e) { if (!called) { called = true; settle(2, e); } }); }
            catch (e) { if (!called) settle(2, e); }
            return;
          }
        }
        self.state = state; self.value = value;
        self.queue.splice(0).forEach(dispatch);
      }
      function dispatch(handler) {
        enqueue(function () {
          var callback = self.state === 1 ? handler.ok : handler.fail;
          if (typeof callback !== 'function') return (self.state === 1 ? handler.resolve : handler.reject)(self.value);
          try { handler.resolve(callback(self.value)); } catch (e) { handler.reject(e); }
        });
      }
      self.then = function (ok, fail) { return new Promise(function (resolve, reject) {
        var handler = {ok:ok, fail:fail, resolve:resolve, reject:reject};
        if (self.state) dispatch(handler); else self.queue.push(handler);
      }); };
      self['catch'] = function (fail) { return self.then(null, fail); };
      var done = false;
      try { executor(function (v) { if (!done) { done = true; settle(1, v); } }, function (e) { if (!done) { done = true; settle(2, e); } }); }
      catch (e) { if (!done) { done = true; settle(2, e); } }
    }
    Promise.resolve = function (value) { return new Promise(function (resolve) { resolve(value); }); };
    w.Promise = Promise;
  }
  // Capture CEF 70 sends Origin:null through native fetch for local resources.
  // XHR preserves the session header and works with the strict origin gate.
  var captureHost = false;
  try { captureHost = !!(w.external && w.external.orPrmWidgetId); } catch (ignoredHost) {}
  if (!w.fetch || captureHost) w.fetch = function (url, options) {
    return new w.Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest(), o = options || {};
      xhr.open(o.method || 'GET', url, true);
      Object.keys(o.headers || {}).forEach(function (key) { xhr.setRequestHeader(key, o.headers[key]); });
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (!xhr.status) return reject(new Error('无法连接本地服务'));
        resolve({ok:xhr.status >= 200 && xhr.status < 300, status:xhr.status,
          json:function () { return w.Promise.resolve().then(function () { return JSON.parse(xhr.responseText); }); }});
      };
      xhr.onerror = function () { reject(new Error('无法连接本地服务')); };
      xhr.send(o.body || null);
    });
  };
  try { new w.Event('idesign-probe'); } catch (ignored) {
    w.Event = function (type, options) {
      var event = document.createEvent('Event');
      event.initEvent(type, !!(options && options.bubbles), !!(options && options.cancelable));
      return event;
    };
  }
  if (w.DOMTokenList) {
    var toggle = w.DOMTokenList.prototype.toggle;
    w.DOMTokenList.prototype.toggle = function (name, force) {
      if (arguments.length === 1) return toggle.call(this, name);
      if (force) this.add(name); else this.remove(name);
      return !!force;
    };
  }
  if (w.CanvasRenderingContext2D && !w.CanvasRenderingContext2D.prototype.ellipse) {
    w.CanvasRenderingContext2D.prototype.ellipse = function (x, y, rx, ry, rotation, start, end, anticlockwise) {
      if (rx < 0 || ry < 0) throw new RangeError('Ellipse radius');
      if (!rx || !ry) return;
      this.save(); this.translate(x, y); this.rotate(rotation); this.scale(rx, ry);
      this.arc(0, 0, 1, start, end, !!anticlockwise); this.restore();
    };
  }
  // Capture's IE control exposes PointerEvent but delivers mouse events only.
  // Chromium 45 also uses the mouse path; newer CEF can use pointer capture.
  w.iDesignDrag = function (canvas, start, move, end) {
    var active = false, pointerEvents = !!w.PointerEvent && !w.document.documentMode;
    function begin(event) {
      if (event.button !== undefined && event.button !== 0) return;
      active = true; start(event);
      if (pointerEvents && canvas.setPointerCapture) {
        try { canvas.setPointerCapture(event.pointerId); } catch (ignored) {}
      }
    }
    function update(event) { if (active) move(event); }
    function finish(event) {
      if (!active) return;
      // Embedded engines can coalesce movement while rendering a large model.
      // Apply the release position before ending a successful drag.
      if (event && (event.type === 'mouseup' || event.type === 'pointerup')) move(event);
      active = false; end();
    }
    if (pointerEvents) {
      canvas.addEventListener('pointerdown', begin);
      canvas.addEventListener('pointermove', update);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) { canvas.addEventListener(name, finish); });
    } else {
      canvas.addEventListener('mousedown', begin);
      w.addEventListener('mousemove', update);
      w.addEventListener('mouseup', finish);
    }
    w.addEventListener('blur', finish);
  };
})(window);

/* LcscAdKit:预览画布色板(原版 theme-palette.css 解析值)。IE/MSHTML 无
   getComputedStyle 变量支持时,preview.js 的 color() 回退到此表。 */
(function (w) {
  var footprint = {
    'footprint-bg': '#000000', 'footprint-pad': '#ff0000', 'footprint-bottom': '#0000ff',
    'footprint-multi': '#c0c0c0', 'footprint-silk': '#ffff00', 'footprint-bottom-silk': '#808000',
    'footprint-outline': '#ff00ff', 'footprint-mask': '#800080', 'footprint-paste': '#800080',
    'footprint-text': '#ffffff', 'footprint-hole': '#303030', 'footprint-grid': '#191919'
  };
  function merge(base, extra) { var out = {}, k; for (k in base) out[k] = base[k]; if (extra) for (k in extra) out[k] = extra[k]; return out; }
  w.iDesignLegacyPalette = {
    light: merge(footprint, {
      'bg': '#f3f4f6', 'surface': '#ffffff', 'panel': '#f7f8fa', 'raised': '#eceff3',
      'text': '#24282d', 'muted': '#5c6570', 'line': '#dfe3e8', 'input': '#ffffff',
      'action': '#0077cc', 'accent': '#0077cc', 'accent-hover': '#0068b3', 'accent-soft': '#e8f3fc', 'on-accent': '#ffffff',
      'hover': '#edf2f7', 'selected': '#e4f1fd', 'grid': '#e5e8ec', 'canvas': '#f7f8fa',
      'button': '#ffffff', 'input-line': '#bdc5cf',
      'symbol': '#234d77', 'copper': '#95631e', 'pad': '#198c45',
      'warning-bg': '#f0e9d9', 'warning': '#775215', 'success-bg': '#dce8e1', 'success': '#22674e',
      'error': '#b33435', 'overlay': '#152535', 'shadow': '#172b4d',
      'scroll-track': '#f3f4f6', 'scroll-thumb': '#b4bdc7', 'scroll-hover': '#929eab'
    }),
    dark: merge(footprint, {
      'bg': '#252525', 'surface': '#252525', 'panel': '#353535', 'raised': '#4a4a4a',
      'text': '#ffffff', 'muted': '#a9a9a9', 'line': '#4a494a', 'input': '#1f1f1f',
      'action': '#0077cc', 'accent': '#38a0ef', 'accent-hover': '#168ad6', 'accent-soft': '#303b44', 'on-accent': '#ffffff',
      'hover': '#525252', 'selected': '#3a435e', 'grid': '#303030', 'canvas': '#1f1f1f',
      'button': '#575757', 'input-line': '#353535',
      'symbol': '#e0e0e0', 'copper': '#c7a879', 'pad': '#43ce78',
      'warning-bg': '#3b352a', 'warning': '#ddc699', 'success-bg': '#2a3830', 'success': '#a2d1b4',
      'error': '#ef9696', 'overlay': '#000000', 'shadow': '#000000',
      'scroll-track': '#292929', 'scroll-thumb': '#555555', 'scroll-hover': '#707070'
    })
  };
})(window);

/* LcscAdKit: MSHTML 150% 缩放宿主下字体/间距未随布局放大 →根字号按 iDesignLegacyScale 联动,
   style.css 全部字号/间距以 rem 计量,layout.js 的 px 几何不变,canvas 不受影响。 */
(function (w, d) {
  var s = w.iDesignLegacyScale ? w.iDesignLegacyScale() : 1;
  if (s && s !== 1) d.documentElement.style.fontSize = (16 * s) + 'px';
})(window, document);
