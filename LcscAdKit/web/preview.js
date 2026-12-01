/* Supplier data is geometry only; no supplier scripts or HTML are executed. */
(function () {
  'use strict';
  var data = null, detailModel = null, unit = 0, renderers = {}, expanded = null, previousFocus = null;
  var footprintMode = 'ad';
  var names = {symbol: '符号', footprint: '封装', model: '3D'};
  var modelHelp = '拖动旋转 · 滚轮缩放 · Esc 关闭';
  // Original single-stroke glyphs for CAD-style footprint labels. No vendor font
  // is embedded; unsupported characters retain the browser's readable font.
  var cadGlyphs = {
    '0': '1,0 4,0 5,1 5,6 4,7 1,7 0,6 0,1 1,0|0,6 5,1',
    '1': '1,1 2.5,0 2.5,7|1,7 4,7',
    '2': '0,1 1,0 4,0 5,1 5,2 0,7 5,7',
    '3': '0,0 5,0 2.5,3.5 4,3.5 5,4.5 5,6 4,7 0,7',
    '4': '4,7 4,0 0,5 5,5',
    '5': '5,0 0,0 0,3 4,3 5,4 5,6 4,7 0,7',
    '6': '5,0 1,0 0,1 0,6 1,7 4,7 5,6 5,4 4,3 0,3',
    '7': '0,0 5,0 1,7',
    '8': '1,0 4,0 5,1 5,2.5 4,3.5 1,3.5 0,2.5 0,1 1,0|1,3.5 0,4.5 0,6 1,7 4,7 5,6 5,4.5 4,3.5',
    '9': '5,4 1,4 0,3 0,1 1,0 4,0 5,1 5,6 4,7 0,7',
    'A': '0,7 0,2 2.5,0 5,2 5,7|0,4 5,4',
    'B': '0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5|4,3.5 5,4.5 5,6 4,7 0,7',
    'C': '5,1 4,0 1,0 0,1 0,6 1,7 4,7 5,6',
    'D': '0,7 0,0 3,0 5,2 5,5 3,7 0,7',
    'E': '5,0 0,0 0,7 5,7|0,3.5 4,3.5',
    'F': '5,0 0,0 0,7|0,3.5 4,3.5',
    'G': '5,1 4,0 1,0 0,1 0,6 1,7 4,7 5,6 5,4 3,4',
    'H': '0,0 0,7|5,0 5,7|0,3.5 5,3.5',
    'I': '0,0 5,0|2.5,0 2.5,7|0,7 5,7',
    'J': '5,0 5,6 4,7 1,7 0,6',
    'K': '0,0 0,7|5,0 0,3.5 5,7',
    'L': '0,0 0,7 5,7',
    'M': '0,7 0,0 2.5,3 5,0 5,7',
    'N': '0,7 0,0 5,7 5,0',
    'O': '1,0 4,0 5,1 5,6 4,7 1,7 0,6 0,1 1,0',
    'P': '0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5',
    'Q': '1,0 4,0 5,1 5,5 3,7 1,7 0,6 0,1 1,0|3,5 5,7',
    'R': '0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5|2.5,3.5 5,7',
    'S': '5,1 4,0 1,0 0,1 0,2.5 1,3.5 4,3.5 5,4.5 5,6 4,7 1,7 0,6',
    'T': '0,0 5,0|2.5,0 2.5,7',
    'U': '0,0 0,6 1,7 4,7 5,6 5,0',
    'V': '0,0 2.5,7 5,0',
    'W': '0,0 1,7 2.5,4 4,7 5,0',
    'X': '0,0 5,7|5,0 0,7',
    'Y': '0,0 2.5,3.5 5,0|2.5,3.5 2.5,7',
    'Z': '0,0 5,0 0,7 5,7',
    '-': '0,3.5 5,3.5', '+': '0,3.5 5,3.5|2.5,1 2.5,6',
    '.': '2.4,7 2.6,7', '/': '0,7 5,0', '_': '0,7 5,7',
    ' ': ''
  };
  Object.keys(cadGlyphs).forEach(function (key) {
    cadGlyphs[key] = cadGlyphs[key] ? cadGlyphs[key].split('|').map(function (path) {
      return path.split(' ').map(function (point) { return point.split(',').map(Number); });
    }) : [];
  });
  function cadTextWidth(value, size) { return value.length ? ((value.length - 1) * 6.5 + 5) * size / 7 : 0; }
  function renderer(canvas, kind, context) {
    if (kind === 'model') {
      var view = context ? {yaw:0,pitch:0,zoom:1} : null;
      return iDesignModelRenderer.create(canvas, function () {
        var large = !context && canvas.id === 'canvas-large-model';
        if (large && expanded !== 'model') return null;
        var value = context ? context.data() : data;
        return value && (large && detailModel || value.model);
      }, false, view, view);
    }
    var ctx = canvas.getContext('2d'), zoom = 1, pan = [0, 0], drag = null, pending = false;
    // CEF 75 has no Canvas roundRect; trace the same rounded path directly.
    function roundedRect(x, y, width, height, radius) {
      radius = Math.min(radius, width / 2, height / 2);
      ctx.moveTo(x + radius, y); ctx.lineTo(x + width - radius, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
      ctx.lineTo(x + width, y + height - radius);
      ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
      ctx.lineTo(x + radius, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
      ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.closePath();
    }
    function redraw() {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(function () { pending = false; draw(); });
    }
    function draw() {
      var data = context ? context.data() : currentData();
      var footprintMode = context ? context.mode() : currentMode();
      var ratio = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, w, h);
      // Native schematic colors stay readable in either application theme.
      if (kind === 'symbol') { ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, w, h); }
      if (!data || w < 50 || h < 50) return;
      var g = kind === 'symbol' ? (data.symbol?data.symbol.units[unit]:null) : data.footprint;
      if (!g) return;
      var colors = getComputedStyle(canvas);
      function color(name) { var value = (colors.getPropertyValue(name) || '').trim(); var palette = window.iDesignLegacyPalette; return value || (palette && palette[document.documentElement.getAttribute('data-theme') || 'light'][name.slice(2)]) || '#234d77'; }
      function shapeColor(shape) {
        if (kind === 'symbol') return /^#[0-9a-f]{6}$/i.test(shape.stroke_color || '') ? shape.stroke_color : '#800000';
        var layer = String(shape.layer || '').toLowerCase();
        if (layer === 'mechanical_5') return '#f4bc77';
        if (layer === 'mechanical_9') return '#8bd6ee';
        if (layer === 'top_silk' || layer === 'silkscreen' || layer === 'top_overlay') return color('--footprint-silk');
        if (layer === 'bottom_silk' || layer === 'bottom_overlay') return color('--footprint-bottom-silk');
        if (layer === 'top_copper' || layer === 'top') return color('--footprint-pad');
        if (layer === 'bottom_copper' || layer === 'bottom') return color('--footprint-bottom');
        if (layer.indexOf('mask') >= 0 || layer.indexOf('solder') >= 0) return color('--footprint-mask');
        if (layer.indexOf('paste') >= 0) return color('--footprint-paste');
        return color('--footprint-outline');
      }
      function padColor(p) {
        if (p.layer === 'mechanical_7') return '#d795f3';
        var layers = p.copper_layers || [];
        if (p.hole_dia_mm || layers.indexOf('all') >= 0 || layers.length > 1) return color('--footprint-multi');
        return layers.indexOf('bottom') >= 0 ? color('--footprint-bottom') : color('--footprint-pad');
      }
      // Filled symbol bodies must contrast with the pin names drawn inside.
      function shapeInk(shape) { ctx.strokeStyle = shapeColor(shape); ctx.fillStyle = kind === 'symbol' && shape.background_fill ? (shape.fill_color || '#ffffb0') : ctx.strokeStyle; if (kind === 'symbol') ctx.lineWidth = shape.border_width === 1 ? Math.max(1 / scale, .254) : 1 / scale; if (kind === 'footprint') { ctx.lineWidth = footprintMode === 'allegro' ? (shape.width_mm > 0 ? Math.max(.65 / scale, shape.width_mm) : 1 / scale) : Math.max(1 / scale, shape.width_mm || .1); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; } }
      var points = [], labels = [], minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
      function point(x, y) { if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y]); }
      function collect(o) {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(collect); return; }
        if (typeof o.x_mm === 'number') {
          point(o.x_mm, o.y_mm); point(o.x_mm + (o.w_mm || 0), o.y_mm + (o.h_mm || 0));
          if (o.dia_mm) { point(o.x_mm - o.dia_mm / 2, o.y_mm - o.dia_mm / 2); point(o.x_mm + o.dia_mm / 2, o.y_mm + o.dia_mm / 2); }
          // Pad coordinates denote their center, unlike rectangles.
          if (o.width_mm) {
            var a = (o.rotation || 0) * Math.PI / 180;
            var px = Math.abs(o.width_mm * Math.cos(a)) / 2 + Math.abs(o.height_mm * Math.sin(a)) / 2;
            var py = Math.abs(o.width_mm * Math.sin(a)) / 2 + Math.abs(o.height_mm * Math.cos(a)) / 2;
            point(o.x_mm - px, o.y_mm - py); point(o.x_mm + px, o.y_mm + py);
          }
        }
        point(o.start_x_mm, o.start_y_mm); point(o.end_x_mm, o.end_y_mm);
        if (typeof o.cx_mm === 'number') {
          var rx = o.rx_mm || o.radius_mm || 0, ry = o.ry_mm || o.radius_mm || 0;
          point(o.cx_mm - rx, o.cy_mm - ry); point(o.cx_mm + rx, o.cy_mm + ry);
        }
        ['points_mm', 'polygon_pts_mm', 'start_mm', 'end_mm', 'center_mm'].forEach(function (k) {
          if (!o[k]) return;
          if (typeof o[k][0] === 'number') point(o[k][0], o[k][1]);
          else o[k].forEach(function (p) { point(p[0], p[1]); });
        });
        Object.keys(o).forEach(function (k) {
          if (Array.isArray(o[k]) && ['points_mm', 'polygon_pts_mm'].indexOf(k) < 0) collect(o[k]);
        });
      }
      var showParameters = canvas.id === 'canvas-large-symbol' || g.parameter_layout === 'right' || context && context.showParameters === true;
      if (kind === 'symbol' && !showParameters) {
        var visible = Object.assign({}, g, {texts: (g.texts || []).filter(function (t) { return t.role !== 'parameter'; })});
        collect(visible);
      } else collect(g);
      function label(value, x, y, size, align, angle, family, ink, baseline) {
        if (!value) return;
        var item = {value: String(value), x: x, y: y, size: size, align: align || 'left', angle: angle || 0, family: family || 'Segoe UI', ink: ink, baseline: baseline || 'middle'};
        item.cad = kind === 'footprint' && footprintMode === 'allegro' && item.value.split('').every(function (character) { return Object.prototype.hasOwnProperty.call(cadGlyphs, character); });
        // Measure at a useful font size; measuring 2px glyphs introduces
        // integer hinting errors which become large after geometry scaling.
        ctx.font = (size * 100) + 'px ' + item.family;
        var width = item.cad ? cadTextWidth(item.value, size) : ctx.measureText(item.value).width / 100;
        var left = item.align === 'right' ? -width : item.align === 'center' ? -width / 2 : 0;
        var top = item.baseline === 'bottom' ? -size : item.baseline === 'top' ? 0 : -size / 2, bottom = item.baseline === 'bottom' ? 0 : item.baseline === 'top' ? size : size / 2;
        [[left, top], [left + width, top], [left, bottom], [left + width, bottom]].forEach(function (p) {
          point(x + p[0] * Math.cos(item.angle) - p[1] * Math.sin(item.angle), y + p[0] * Math.sin(item.angle) + p[1] * Math.cos(item.angle));
        });
        labels.push(item);
        return item;
      }
      var pins = g.pins || [];
      pins.forEach(function (pin) {
        if (!pin.body_visible) return;
        var dx = pin.start_x_mm - pin.x_mm, dy = pin.start_y_mm - pin.y_mm;
        var vertical = Math.abs(dy) > Math.abs(dx), spacing = 2.54;
        pins.forEach(function (other) {
          if (other === pin || !other.body_visible) return;
          var odx = other.start_x_mm - other.x_mm, ody = other.start_y_mm - other.y_mm;
          if ((Math.abs(ody) > Math.abs(odx)) !== vertical) return;
          if (Math.sign(vertical ? ody : odx) !== Math.sign(vertical ? dy : dx)) return;
          var gap = Math.abs(vertical ? other.x_mm - pin.x_mm : other.y_mm - pin.y_mm);
          if (gap > .001) spacing = Math.min(spacing, gap);
        });
        // Use the calibrated native Altium glyph scale supplied with the
        // normalized layout; retain a safe fallback for older preview data.
        var size = pin.name_size_mm || Math.min(1.5, spacing * .58), gap = size * .35;
        var numberSize = pin.number_size_mm || size * .8;
        var mx = (pin.x_mm + pin.start_x_mm) / 2, my = (pin.y_mm + pin.start_y_mm) / 2;
        var numberAlign = 'center';
        if (pin.number_margin_mm != null) {
          mx = pin.start_x_mm - (vertical ? 0 : Math.sign(dx) * pin.number_margin_mm);
          my = pin.start_y_mm - (vertical ? Math.sign(dy) * pin.number_margin_mm : 0);
          numberAlign = (vertical ? dy < 0 : dx > 0) ? 'right' : 'left';
        }
        var pinFont = g.font_family || (pin.name_size_mm ? 'Arial' : 'Segoe UI');
        // Bottom alignment keeps every digit above a horizontal pin, or to
        // the left of a vertical pin, with a 20-mil perpendicular clearance.
        if (pin.number_visible) label(pin.number, vertical ? mx - .508 : mx, vertical ? my : my - .508, numberSize, numberAlign, vertical ? -Math.PI / 2 : 0, pinFont, '#000000', 'bottom');
        if (pin.name_visible) {
          if (vertical && g.pin_names_rotated) label(pin.export_name || pin.source_name, pin.start_x_mm, pin.start_y_mm + Math.sign(dy) * gap, size, 'left', dy > 0 ? Math.PI / 2 : -Math.PI / 2, pinFont);
          else label(pin.export_name || pin.source_name, pin.start_x_mm + (vertical ? gap : Math.sign(dx) * gap), pin.start_y_mm + (vertical ? Math.sign(dy) * size : 0), size, !vertical && dx < 0 ? 'right' : 'left', 0, pinFont);
        }
      });
      (g.texts || []).forEach(function (t) { if (kind === 'symbol' && t.role === 'parameter' && !showParameters) return; label(t.text, t.x_mm, t.y_mm, t.size_mm || 1.5, t.align || 'left', (t.rotation || 0) * Math.PI / 180, t.font_family || g.font_family, kind === 'footprint' ? shapeColor(t) : t.ink, t.baseline); });
      (g.pads || []).forEach(function (p) {
        if (p.kind === 'npth') return;
        var size = Math.min(p.width_mm, p.height_mm) * .6;
        size = Math.min(size, Math.max(p.width_mm, p.height_mm) * .75 / Math.max(1, String(p.number || '').length * .65));
        var allegro = footprintMode === 'allegro';
        if (allegro) size = Math.min(Math.min(p.width_mm, p.height_mm) * .65, p.width_mm * .85 / Math.max(.001, cadTextWidth(String(p.number || ''), 1)));
        var item = label(p.number, p.x_mm, p.y_mm, size, 'center', 0, 'Arial', allegro ? color('--footprint-text') : p.hole_dia_mm ? '#ffffff' : (padColor(p) === color('--footprint-multi') ? '#000000' : '#ffffff'));
        if (item) item.padNumber = true;
      });
      if (!points.length) return;
      points.forEach(function (p) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); });
      var scale = Math.min((w - 32) / Math.max(2, maxx - minx), (h - 32) / Math.max(2, maxy - miny));
      if (kind === 'symbol') scale = Math.min(scale, 26);
      scale *= zoom;
      if (kind === 'footprint' && footprintMode === 'ad') {
        // The grid follows the geometry during both zoom and pan.
        var spacing = .5 * scale;
        while (spacing < 12) spacing *= 2;
        while (spacing > 48) spacing /= 2;
        var gx = (w / 2 + pan[0] - (minx + maxx) / 2 * scale) % spacing;
        var gy = (h / 2 + pan[1] - (miny + maxy) / 2 * scale) % spacing;
        ctx.fillStyle = color('--footprint-grid');
        for (var x = gx; x < w; x += spacing) for (var y = gy; y < h; y += spacing) ctx.fillRect(x, y, 1, 1);
      }
      ctx.translate(w / 2 + pan[0], h / 2 + pan[1]); ctx.scale(scale, scale); ctx.translate(-(minx + maxx) / 2, -(miny + maxy) / 2);
      ctx.lineWidth = 1 / scale; shapeInk({});
      function line(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      function poly(o, closed, stroke) {
        if (!o.points_mm || !o.points_mm.length) return;
        ctx.beginPath(); o.points_mm.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
        if (closed || o.closed) ctx.closePath(); if (o.filled) ctx.fill(); if (stroke !== false) ctx.stroke();
      }
      // Draw body fills before foreground dots and internal linework.
      if (kind === 'symbol') {
        (g.rectangles || g.rects || []).forEach(function (r) { if (r.background_fill) { shapeInk(r); if (r.filled) ctx.fillRect(r.x_mm, r.y_mm, r.w_mm, r.h_mm); ctx.strokeRect(r.x_mm, r.y_mm, r.w_mm, r.h_mm); } });
        (g.polylines || []).forEach(function (p) { if (p.background_fill) { shapeInk(p); poly(p, true); } });
      }
      (g.rectangles || g.rects || []).forEach(function (r) { if (kind === 'symbol' && r.background_fill) return; shapeInk(r); if (r.filled) ctx.fillRect(r.x_mm, r.y_mm, r.w_mm, r.h_mm); ctx.strokeRect(r.x_mm, r.y_mm, r.w_mm, r.h_mm); });
      (g.circles || []).concat(g.ellipses || []).forEach(function (c) { shapeInk(c); ctx.beginPath(); ctx.ellipse(c.cx_mm, c.cy_mm, c.rx_mm || c.radius_mm, c.ry_mm || c.radius_mm, 0, 0, Math.PI * 2); if (c.filled) ctx.fill(); ctx.stroke(); });
      (g.polylines || g.tracks || []).forEach(function (p) { if (kind === 'symbol' && p.background_fill) return; shapeInk(p); poly(p, false); });
      (g.polygons || g.regions || []).forEach(function (p) { shapeInk(p); poly(p, true); }); (g.paths || []).forEach(function (p) { shapeInk(p); poly(p, false); });
      (g.arcs || []).forEach(function (a) {
        shapeInk(a);
        ctx.beginPath();
        if (a.start_mm) {
          var start = Math.atan2(a.start_mm[1] - a.center_mm[1], a.start_mm[0] - a.center_mm[0]), end = Math.atan2(a.end_mm[1] - a.center_mm[1], a.end_mm[0] - a.center_mm[0]);
          if (typeof a.sweep_radians === 'number') end = start + a.sweep_radians;
          // The footprint IR and Canvas both use Y down. Signed sweeps preserve
          // full circles; legacy endpoint records retain their clockwise flag.
          ctx.arc(a.center_mm[0], a.center_mm[1], Math.hypot(a.start_mm[0] - a.center_mm[0], a.start_mm[1] - a.center_mm[1]), start, end, typeof a.sweep_radians === 'number' ? a.sweep_radians < 0 : !!a.clockwise);
        } else ctx.ellipse(a.cx_mm, a.cy_mm, a.rx_mm, a.ry_mm, 0, Math.atan2((a.start_y_mm - a.cy_mm) / a.ry_mm, (a.start_x_mm - a.cx_mm) / a.rx_mm), Math.atan2((a.end_y_mm - a.cy_mm) / a.ry_mm, (a.end_x_mm - a.cx_mm) / a.rx_mm), !a.sweep);
        ctx.stroke();
      });
      pins.forEach(function (p) {
        if (!p.body_visible) return;
        if (kind === 'symbol') { ctx.strokeStyle = '#000000'; ctx.lineWidth = 1 / scale; }
        line([p.x_mm, p.y_mm], [p.start_x_mm, p.start_y_mm]);
        ctx.beginPath(); ctx.arc(p.x_mm, p.y_mm, .12, 0, Math.PI * 2); ctx.stroke();
        if (p.dot) { ctx.beginPath(); ctx.arc(p.start_x_mm, p.start_y_mm, .3, 0, Math.PI * 2); ctx.stroke(); }
      });
      (g.pads || []).forEach(function (p) {
        ctx.save(); ctx.fillStyle = padColor(p); ctx.strokeStyle = padColor(p);
        if (p.kind === 'npth') { /* Only the drill is visible for a non-plated hole. */ }
        // Custom pad vertices are the copper boundary. A centered stroke would
        // enlarge it by the preceding silk/arc line width and can bridge pads.
        else if ((p.polygon_pts_mm || []).length >= 3) poly({points_mm: p.polygon_pts_mm, filled: true}, true, false);
        else {
          ctx.translate(p.x_mm, p.y_mm); ctx.rotate((p.rotation || 0) * Math.PI / 180); ctx.beginPath();
          if (p.shape === 'OVAL') {
            var radius = Math.min(p.width_mm, p.height_mm) / 2;
            if (p.height_mm >= p.width_mm) {
              var cy = p.height_mm / 2 - radius;
              ctx.moveTo(-radius, -cy); ctx.lineTo(-radius, cy); ctx.arc(0, cy, radius, Math.PI, 0, true); ctx.lineTo(radius, -cy); ctx.arc(0, -cy, radius, 0, Math.PI, true);
            } else {
              var cx = p.width_mm / 2 - radius;
              ctx.moveTo(-cx, -radius); ctx.lineTo(cx, -radius); ctx.arc(cx, 0, radius, -Math.PI / 2, Math.PI / 2); ctx.lineTo(-cx, radius); ctx.arc(-cx, 0, radius, Math.PI / 2, Math.PI * 1.5);
            }
            ctx.closePath(); ctx.fill();
          }
          else if (['ELLIPSE', 'CIRCLE'].indexOf(p.shape) >= 0) { ctx.ellipse(0, 0, p.width_mm / 2, p.height_mm / 2, 0, 0, Math.PI * 2); ctx.fill(); }
          else if (p.shape === 'ROUNDRECT') { roundedRect(-p.width_mm / 2, -p.height_mm / 2, p.width_mm, p.height_mm, Math.min(p.width_mm, p.height_mm) * .25); ctx.fill(); }
          else if (p.shape === 'OCTAGON') {
            var hw = p.width_mm / 2, hh = p.height_mm / 2, cut = Math.min(hw, hh) * .586;
            [[-hw + cut, -hh], [hw - cut, -hh], [hw, -hh + cut], [hw, hh - cut], [hw - cut, hh], [-hw + cut, hh], [-hw, hh - cut], [-hw, -hh + cut]].forEach(function (v, i) { if (i) ctx.lineTo(v[0], v[1]); else ctx.moveTo(v[0], v[1]); }); ctx.closePath(); ctx.fill();
          }
          else ctx.fillRect(-p.width_mm / 2, -p.height_mm / 2, p.width_mm, p.height_mm);
        }
        ctx.restore();
        if (p.hole_dia_mm) {
          ctx.save(); ctx.translate(p.x_mm, p.y_mm); ctx.rotate(((p.rotation || 0) + (p.hole_rotation || 0)) * Math.PI / 180); ctx.fillStyle = color('--footprint-hole'); ctx.beginPath();
          var holeW = p.hole_width_mm || Math.max(p.hole_dia_mm, p.hole_len_mm || 0), holeH = p.hole_height_mm || p.hole_dia_mm;
          if (Math.abs(holeW - holeH) < .001) ctx.arc(0, 0, holeW / 2, 0, Math.PI * 2);
          else roundedRect(-holeW / 2, -holeH / 2, holeW, holeH, Math.min(holeW, holeH) / 2);
          ctx.fill(); ctx.restore();
        }
      });
      (g.holes || []).forEach(function (p) { shapeInk(p); ctx.beginPath(); ctx.arc(p.x_mm, p.y_mm, p.dia_mm / 2, 0, Math.PI * 2); if (footprintMode === 'allegro') { ctx.fillStyle = color('--footprint-bg'); ctx.fill(); } ctx.stroke(); });
      labels.forEach(function (t) {
        if (t.padNumber && footprintMode === 'ad' && t.size * scale < 6) return;
        ctx.save(); ctx.fillStyle = t.ink || (kind === 'symbol' ? '#000000' : color('--footprint-text'));
        if (t.cad) {
          ctx.translate(t.x, t.y); ctx.rotate(t.angle);
          var width = cadTextWidth(t.value, t.size), left = t.align === 'right' ? -width : t.align === 'center' ? -width / 2 : 0;
          ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = Math.max(.65 / scale, t.size / 12);
          ctx.beginPath();
          t.value.split('').forEach(function (character, index) {
            cadGlyphs[character].forEach(function (path) {
              path.forEach(function (point, step) {
                var x = left + (index * 6.5 + point[0]) * t.size / 7, y = (point[1] / 7 - .5) * t.size;
                if (step) ctx.lineTo(x, y); else ctx.moveTo(x, y);
              });
            });
          });
          ctx.stroke(); ctx.restore(); return;
        }
        ctx.translate(t.x, t.y); ctx.rotate(t.angle); ctx.scale(1 / scale, 1 / scale);
        ctx.font = (t.size * scale) + 'px ' + t.family; ctx.textAlign = t.align;
        // Align visible digits, not the font's extra descender space. That
        // avoids shifting a number onto the preceding pin in a dense bank.
        ctx.textBaseline = t.baseline === 'bottom' || t.baseline === 'top' ? 'alphabetic' : t.baseline;
        var metric = ctx.measureText(t.value);
        var textY = t.baseline === 'bottom' ? -(metric.actualBoundingBoxDescent || 0) : t.baseline === 'top' ? (metric.actualBoundingBoxAscent || t.size * scale * .7) : 0;
        ctx.fillText(t.value, 0, textY); ctx.restore();
      });
    }
    iDesignDrag(canvas, function (e) { drag = [e.clientX, e.clientY]; },
      function (e) { if (!drag) return; pan[0] += e.clientX - drag[0]; pan[1] += e.clientY - drag[1]; drag = [e.clientX, e.clientY]; redraw(); },
      function () { drag = null; });
    canvas.addEventListener('wheel', function (e) { e.preventDefault(); zoom = Math.max(.2, Math.min(20, zoom * (e.deltaY > 0 ? .9 : 1.1))); redraw(); }, {passive: false});
    window.addEventListener('resize', redraw); window.addEventListener('idesign-theme-change', redraw);
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(canvas);
    return {draw: redraw, reset: function () { zoom = 1; pan = [0, 0]; drag = null; redraw(); }};
  }
  var overlay = document.getElementById('preview-overlay');
  function currentData() { return data; }
  function currentMode() { return footprintMode; }
  function enlarge(kind) {
    previousFocus = document.activeElement; expanded = kind;
    document.getElementById('preview-title').textContent = names[kind] + '预览' + (data ? ' · ' + data.code : '');
    document.getElementById('preview-help').textContent = kind === 'model' ? modelHelp : '拖动平移 · 滚轮缩放 · Esc 关闭';
    ['symbol', 'footprint', 'model'].forEach(function (k) { document.getElementById('large-' + k).hidden = k !== kind; });
    overlay.hidden = false; renderers['large-' + kind].reset(); document.getElementById('preview-close').focus();
    if (kind === 'model' && iDesignPreview.onModelExpand) iDesignPreview.onModelExpand();
  }
  function close() {
    var wasModel = expanded === 'model';
    overlay.hidden = true; expanded = null;
    if (wasModel) {
      detailModel = null; renderers['large-model'].release();
      if (iDesignPreview.onModelClose) iDesignPreview.onModelClose();
    }
    if (previousFocus) previousFocus.focus();
  }
  ['symbol', 'footprint', 'model'].forEach(function (kind) {
    renderers[kind] = renderer(document.getElementById('canvas-' + kind), kind);
    renderers['large-' + kind] = renderer(document.getElementById('canvas-large-' + kind), kind);
    document.getElementById('reset-' + kind).onclick = renderers[kind].reset;
    document.getElementById('enlarge-' + kind).onclick = function () { enlarge(kind); };
    document.getElementById('canvas-' + kind).parentNode.addEventListener('dblclick', function () { enlarge(kind); });
  });
  document.getElementById('preview-close').onclick = close;
  document.getElementById('preview-reset').onclick = function () { if (expanded) renderers['large-' + expanded].reset(); };
  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
  document.addEventListener('keydown', function (e) { if (!overlay.hidden && (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27)) close(); });
  window.iDesignPreview = {
    create: function (canvas, kind, context) { return renderer(canvas, kind, context); },
    configure: function (mode) {
      mode = mode === 'allegro' ? 'allegro' : 'ad';
      document.documentElement.setAttribute('data-footprint-preview-mode', mode);
      if (footprintMode === mode) return;
      footprintMode = mode;
      renderers.footprint.draw(); renderers['large-footprint'].draw();
    },
    resize: function () { Object.keys(renderers).forEach(function(k){renderers[k].draw();}); },
    set: function (value, preserve) {
      var keep = preserve && data && value && data.code === value.code && data.resource_sha256 === value.resource_sha256;
      data = value;
      if (keep) {
        renderers.model.draw();
        if (expanded === 'model') renderers['large-model'].draw();
      } else {
        unit = 0; detailModel = null;
        renderers.model.release(); renderers['large-model'].release();
        Object.keys(renderers).forEach(function (k) { renderers[k].reset(); });
        if (expanded === 'model') document.getElementById('preview-help').textContent = modelHelp;
      }
      if (expanded) document.getElementById('preview-title').textContent = names[expanded] + '预览' + (data ? ' · ' + data.code : '');
      if (expanded === 'model' && iDesignPreview.onModelExpand) iDesignPreview.onModelExpand();
    },
    fullModel: function (model, message) {
      if (expanded !== 'model') return;
      detailModel = model;
      document.getElementById('preview-help').textContent = message || modelHelp;
      if (model) renderers['large-model'].draw();
    },
    setSymbol: function (symbol, steps) {
      if (!data) return;
      data.symbol = symbol;
      data.symbol_width_steps = steps;
      renderers.symbol.draw(); renderers['large-symbol'].draw();
    },
    unit: function (value) { unit = Number(value); renderers.symbol.reset(); renderers['large-symbol'].reset(); },
    reset: function () { Object.keys(renderers).forEach(function (k) { renderers[k].reset(); }); }
  };
})();
