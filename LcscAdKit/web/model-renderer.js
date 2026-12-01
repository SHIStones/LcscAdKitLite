/* Local WebGL renderer; complete supplier mesh, no external runtime. */
(function () {
  'use strict';
  function clear(packed, depth, count) {
    count = count | 0;
    for (var i = 0; i < count; i++) { depth[i] = -Infinity; packed[i] = 0; }
  }
  function span(packed, depth, index, count, z, step, color) {
    // Keep the hot typed-array loop small for IE11's JIT. Clipped coordinates
    // are integers, but old engines otherwise retain their floating-point type.
    index = index | 0; count = count | 0;
    for (var i = 0; i < count; i++, index++, z += step) {
      if (z < depth[index] - 1e-10) continue;
      depth[index] = z;
      packed[index] = color;
    }
  }
  function triangle(packed, depth, width, height, ax, ay, az, bx, by, bz, cx, cy, cz, color) {
    // Scan the two triangle edges instead of testing its empty bounding box.
    // The depth plane remains in the original vertex order when sorting XY.
    var area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) return;
    var zx = ((cy - ay) * (bz - az) - (by - ay) * (cz - az)) / area;
    var zy = (-(cx - ax) * (bz - az) + (bx - ax) * (cz - az)) / area;
    var originX = ax, originY = ay, originZ = az, t;
    if (ay > by) { t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; }
    if (by > cy) { t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; }
    if (ay > by) { t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; }
    var first = Math.max(0, Math.ceil(ay - .5)), last = Math.min(height - 1, Math.floor(cy - .5));
    var longStep = (cx - ax) / (cy - ay), upperStep = by > ay ? (bx - ax) / (by - ay) : 0;
    var lowerStep = cy > by ? (cx - bx) / (cy - by) : 0;
    for (var y = first; y <= last; y++) {
      var sy = y + .5, longX = ax + (sy - ay) * longStep;
      var shortX = sy < by ? ax + (sy - ay) * upperStep : bx + (sy - by) * lowerStep;
      var begin = Math.max(0, Math.ceil(Math.min(longX, shortX) - .5 - 1e-7));
      var end = Math.min(width - 1, Math.floor(Math.max(longX, shortX) - .5 + 1e-7));
      if (end >= begin) span(packed, depth, y * width + begin, end - begin + 1,
        originZ + (begin + .5 - originX) * zx + (sy - originY) * zy, zx, color);
    }
  }
  function replacement(canvas) { var next = canvas.cloneNode(false); canvas.parentNode.replaceChild(next, canvas); return next; }
  function create(canvas, getModel, forceCanvas, view, home) {
    home = home || {yaw:0,pitch:0};
    var gl = null;
    try { if (!forceCanvas) gl = canvas.getContext('webgl', {alpha: true, antialias: true, preserveDrawingBuffer: true}); } catch (ignored) { /* CEF may disable WebGL. */ }
    // The supplier XY package plane faces the camera along +Z by default.
    var ctx = gl ? null : canvas.getContext('2d'), yaw = view ? view.yaw : 0, pitch = view ? view.pitch : 0, zoom = view ? view.zoom : 1, drag = null, pending = false;
    var cached = null, vertices = [], faces = [], bounds = [], program, buffer, vertexCount = 0, fallback = null;
    var projected = null, pixels = null, packed = null, depth = null, frameCount = 0;
    var interacting = false, settleTimer = null;
    if (gl) {
      function shader(type, source) { var s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return s; }
      program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec3 position;attribute vec3 normal;attribute vec3 color;uniform mat3 rotation;uniform vec3 projection;varying vec3 shade;void main(){vec3 p=rotation*position;vec3 n=normalize(rotation*normal);float light=.45+.55*abs(dot(n,normalize(vec3(-.3,.7,1.))));shade=color*light;gl_Position=vec4(p.x*projection.x,p.y*projection.y,-p.z*projection.z,1.);}'));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 shade;void main(){gl_FragColor=vec4(shade,1.);}'));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return create(replacement(canvas), getModel, true, view, home);
      gl.useProgram(program); buffer = gl.createBuffer();
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.clearColor(0, 0, 0, 0);
    }
    function redraw() { if (pending) return; pending = true; window.requestAnimationFrame(function () { pending = false; draw(); }); }
    function interaction() {
      interacting = true;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(function () { settleTimer = null; if (!drag) { interacting = false; redraw(); } }, 160);
    }
    function finishInteraction() {
      drag = null; interacting = false;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = null; redraw();
    }
    function release() {
      if (fallback) { fallback.release(); return; }
      if (cached && gl && !gl.isContextLost()) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, 0, gl.STATIC_DRAW);
      }
      cached = null; vertices = []; faces = []; bounds = []; vertexCount = 0;
      projected = pixels = packed = depth = null;
      drag = null; interacting = false;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = null;
      canvas.width = canvas.height = 0;
      canvas.removeAttribute('data-model-faces'); canvas.removeAttribute('data-rendered-faces'); canvas.removeAttribute('data-interacting');
    }
    function load(model) {
      if (cached === model) return;
      cached = model; vertices = []; faces = []; bounds = []; vertexCount = 0;
      if (!model || !model.vertices.length || !model.faces.length) return;
      var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      model.vertices.forEach(function (p) { for (var j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], p[j]); hi[j] = Math.max(hi[j], p[j]); } });
      var center = lo.map(function (x, j) { return (x + hi[j]) / 2; });
      var span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], .001);
      if (model.frame) { center = model.frame.center; span = model.frame.span; }
      vertices = model.vertices.map(function (p) { return p.map(function (x, j) { return (x - center[j]) / span; }); });
      for (var x = 0; x < 2; x++) for (var y = 0; y < 2; y++) for (var z = 0; z < 2; z++) bounds.push([(x ? hi[0] : lo[0]) - center[0], (y ? hi[1] : lo[1]) - center[1], (z ? hi[2] : lo[2]) - center[2]].map(function (v) { return v / span; }));
      if (model.frame) bounds = [[model.frame.radius,0,0]];
      model.faces.forEach(function (face) {
        for (var i = 1; i < face.indices.length - 1; i++) {
          var ids = [face.indices[0], face.indices[i], face.indices[i + 1]], a = vertices[ids[0]], b = vertices[ids[1]], c = vertices[ids[2]];
          if (!a || !b || !c) continue;
          var u = b.map(function (v, j) { return v - a[j]; }), v = c.map(function (n, j) { return n - a[j]; });
          var n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          var length = Math.hypot(n[0], n[1], n[2]) || 1;
          faces.push({indices: ids, normal: n.map(function (q) { return q / length; }), color: face.color});
        }
      });
      projected = new Float64Array(vertices.length * 3);
      if (gl) {
        var values = new Float32Array(faces.length * 27), offset = 0;
        faces.forEach(function (face) { face.indices.forEach(function (i) { vertices[i].concat(face.normal, face.color).forEach(function (v) { values[offset++] = v; }); }); });
        vertexCount = faces.length * 3; gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
        ['position', 'normal', 'color'].forEach(function (name, j) { var location = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 36, j * 12); });
      }
    }
    function draw() {
      if (fallback) { fallback.draw(); return; }
      var model = getModel();
      if (!model) { if (cached) release(); return; }
      if (gl && gl.isContextLost()) { useFallback(); return; }
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      var started = window.performance && performance.now ? performance.now() : Date.now();
      // Supersample the software image too: IE reports DPR=1 in its embedded control.
      var ratio = interacting ? 1 : gl ? (window.devicePixelRatio || 1) : Math.max(2, window.devicePixelRatio || 1);
      var width = Math.round(w * ratio), height = Math.round(h * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width; canvas.height = height; pixels = packed = depth = null;
      }
      load(model);
      if (gl) { gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
      if (!vertices.length || !faces.length) { if (ctx) ctx.clearRect(0, 0, width, height); canvas.removeAttribute('data-model-faces'); canvas.removeAttribute('data-rendered-faces'); canvas.removeAttribute('data-interacting'); return; }
      var c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      // A rotation-invariant bounding sphere keeps world-to-screen scale fixed.
      var radius = 0;
      bounds.forEach(function (p) { radius = Math.max(radius, Math.hypot(p[0], p[1], p[2])); });
      var scale = Math.max(1, Math.min(w, h) - 30) / Math.max(.01, 2 * radius) * zoom;
      canvas.setAttribute('data-view-scale', String(scale));
      if (gl) {
        gl.useProgram(program);
        gl.uniformMatrix3fv(gl.getUniformLocation(program, 'rotation'), false, new Float32Array([c, s * sp, -s * cp, 0, cp, sp, s, -c * sp, c * cp]));
        gl.uniform3f(gl.getUniformLocation(program, 'projection'), 2 * scale / w, 2 * scale / h, 1);
        gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
      } else {
        if (!pixels) { pixels = ctx.createImageData(width, height); packed = new Uint32Array(pixels.data.buffer); depth = new Float64Array(width * height); }
        var count = width * height, i, j;
        clear(packed, depth, count);
        var screenScale = scale * ratio;
        for (i = 0; i < vertices.length; i++) {
          var p = vertices[i], px = p[0] * c + p[2] * s, pz = -p[0] * s + p[2] * c;
          j = i * 3; projected[j] = width / 2 + px * screenScale;
          projected[j + 1] = height / 2 - (p[1] * cp - pz * sp) * screenScale;
          projected[j + 2] = p[1] * sp + pz * cp;
        }
        // Bound software work during input; every supplier triangle returns
        // when input settles. Export and the cached source mesh stay complete.
        var faceLimit = interacting ? Math.min(6000, faces.length) : faces.length;
        var faceStride = faces.length / faceLimit;
        for (i = 0; i < faceLimit; i++) {
          var face = faces[Math.floor(i * faceStride)], a = face.indices[0] * 3, b = face.indices[1] * 3, d = face.indices[2] * 3;
          var ax = projected[a], ay = projected[a + 1], az = projected[a + 2];
          var bx = projected[b], by = projected[b + 1], bz = projected[b + 2];
          var dx = projected[d], dy = projected[d + 1], dz = projected[d + 2];
          var nx = face.normal[0] * c + face.normal[2] * s, nz = -face.normal[0] * s + face.normal[2] * c;
          var light = .45 + .55 * Math.abs((-.3 * nx + .7 * (face.normal[1] * cp - nz * sp) + face.normal[1] * sp + nz * cp) / Math.sqrt(1.58));
          var red = Math.round(face.color[0] * light * 255), green = Math.round(face.color[1] * light * 255), blue = Math.round(face.color[2] * light * 255);
          // Windows x86/x64 ImageData stores RGBA bytes in little-endian order.
          var color = (255 << 24 | blue << 16 | green << 8 | red) >>> 0;
          triangle(packed, depth, width, height, ax, ay, az, bx, by, bz, dx, dy, dz, color);
        }
        ctx.putImageData(pixels, 0, 0);
      }
      canvas.setAttribute('data-model-faces', String(faces.length)); canvas.setAttribute('data-renderer', gl ? 'webgl' : 'canvas2d');
      canvas.setAttribute('data-rendered-faces', String(!gl && interacting ? Math.min(6000, faces.length) : faces.length));
      canvas.setAttribute('data-interacting', String(interacting));
      canvas.setAttribute('data-frame-ms', String((window.performance && performance.now ? performance.now() : Date.now()) - started));
      canvas.setAttribute('data-frame-count', String(++frameCount));
    }
    function useFallback() {
      if (fallback) return;
      release();
      fallback = create(replacement(canvas), getModel, true, {yaw: yaw, pitch: pitch, zoom: zoom}, home); fallback.draw();
    }
    if (gl) canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); useFallback(); });
    iDesignDrag(canvas, function (e) { drag = [e.clientX, e.clientY]; interaction(); redraw(); },
      function (e) { if (!drag) return; yaw += (e.clientX - drag[0]) * .01; pitch += (e.clientY - drag[1]) * .01; drag = [e.clientX, e.clientY]; interaction(); redraw(); },
      finishInteraction);
    canvas.addEventListener('wheel', function (e) { e.preventDefault(); zoom = Math.max(.2, Math.min(10, zoom * (e.deltaY > 0 ? .9 : 1.1))); interaction(); redraw(); }, {passive: false});
    window.addEventListener('resize', redraw);
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(canvas);
    return {draw: redraw, release: release, setView: function (y,p) { if (fallback) { fallback.setView(y,p); return; } yaw=y; pitch=p; finishInteraction(); }, reset: function () { if (fallback) { fallback.reset(); return; } yaw = home.yaw; pitch = home.pitch; zoom = 1; finishInteraction(); }};
  }
  window.iDesignModelRenderer = {create: create};
})();
