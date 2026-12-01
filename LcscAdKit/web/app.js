/* LcscAdKit 前端逻辑(ES5 + XMLHttpRequest,兼容 IE/MSHTML 与 CEF)。
   交互与消息文案对齐原版 app.js;接口为 LcscAdKit 后端 /api/*。 */
(function () {
  'use strict';

  // ---------- 基础 ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, value) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value != null) n.appendChild(document.createTextNode(String(value)));
    return n;
  }
  function text(id, value) { var n = $(id); if (n) n.textContent = value; }
  function on(id, ev, fn) { var n = $(id); if (n) n.addEventListener(ev, fn); }

  var token = (function () {
    var h = location.hash || '';
    if (!h) return '';
    var m = /[#&]token=([^&]+)/.exec(h);
    return m ? decodeURIComponent(m[1]) : h.replace(/^#/, '');
  })();

  function api(op, data) {
    return new Promise(function (resolve, reject) {
      try {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/' + op, true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        xhr.onreadystatechange = function () {
          if (xhr.readyState !== 4) return;
          var j = null;
          try { j = JSON.parse(xhr.responseText); } catch (e) { }
          if (xhr.status >= 200 && xhr.status < 300) resolve(j || {});
          else reject(new Error((j && j.error) || ('HTTP ' + xhr.status)));
        };
        xhr.send(JSON.stringify(data || {}));
      } catch (e) { reject(e); }
    });
  }

  function log(line) {
    var box = $('logs'); if (!box) return;
    var t = new Date();
    function p2(n) { return ('0' + n).slice(-2); }
    box.textContent += '[' + p2(t.getHours()) + ':' + p2(t.getMinutes()) + ':' + p2(t.getSeconds()) + '] ' + line + '\n';
    box.scrollTop = box.scrollHeight;
  }

  function status(message, level) {
    var node = $('status'); if (!node) return;
    node.textContent = message;
    if (level) node.setAttribute('data-level', level); else node.removeAttribute('data-level');
    var strip = document.querySelector('.notice-strip');
    if (strip) strip.className = level === 'error' ? 'notice-strip status-error' : 'notice-strip';
    log(message);
  }

  function progress(value) {
    var bar = $('task-progress'); if (!bar) return;
    var span = bar.getElementsByTagName('span')[0];
    var v = Math.max(0, Math.min(100, value || 0));
    if (span) span.style.width = v + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(v)));
    if (v >= 100) window.setTimeout(function () { progress(0); }, 500);
  }

  function previewMessage(message) {
    var nodes = document.querySelectorAll('.preview-state');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = message || '';
  }

  // ---------- 状态 ----------
  var lastItems = [];      // 搜索结果
  var filtered = [];       // 过滤后结果
  var page = 1, perPage = 12;
  var current = null;      // 当前选中 part
  var currentPreview = null;
  var widthSteps = 0;
  var jobTimers = [];
  var placeBusy = false;

  // ---------- 搜索 ----------
  function renderRows() {
    var body = $('results'); if (!body) return;
    body.innerHTML = '';
    var pages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (page > pages) page = pages;
    var start = (page - 1) * perPage;
    var rows = filtered.slice(start, start + perPage);
    rows.forEach(function (p) {
      var tr = el('tr');
      [p.code, p.mpn, p.manufacturer, p.package, p.stock, p.price].forEach(function (v) {
        tr.appendChild(el('td', null, v == null ? '' : v));
      });
      tr.addEventListener('click', function () {
        var all = body.getElementsByTagName('tr');
        for (var i = 0; i < all.length; i++) all[i].classList.remove('selected');
        tr.classList.add('selected');
        select(p.code, false);
      });
      tr.addEventListener('dblclick', function () { select(p.code, true); });
      if (current && p.code === current.code) tr.className = 'selected';
      body.appendChild(tr);
    });
    text('count', filtered.length + ' 个结果');
    text('page', page);
    var prev = $('previous'), next = $('next');
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
    if (!rows.length) {
      var tr = el('tr');
      var td = el('td', 'muted', lastItems.length ? '没有匹配当前过滤的物料。' : '输入立创料号、厂商型号、封装或关键词开始查询。');
      td.setAttribute('colspan', '6');
      tr.appendChild(td);
      body.appendChild(tr);
    }
  }

  function applyFilter() {
    var input = $('filter');
    var q = input ? (input.value || '').trim().toLowerCase() : '';
    filtered = !q ? lastItems.slice(0) : lastItems.filter(function (p) {
      return [p.code, p.mpn, p.manufacturer, p.package].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    page = 1;
    renderRows();
    saveSearchState();
  }

  function waitJob(id, interval, timeout) {
    return new Promise(function (resolve, reject) {
      var elapsed = 0;
      function tick() {
        api('job', { id: id }).then(function (j) {
          if (j.state === 'done') return resolve(j.result);
          if (j.state === 'error') return reject(new Error(j.error || '任务失败'));
          elapsed += interval;
          if (elapsed > (timeout || 30000)) return reject(new Error('任务超时'));
          jobTimers.push(window.setTimeout(tick, interval));
        }).catch(reject);
      }
      jobTimers.push(window.setTimeout(tick, interval));
    });
  }

  function saveSearchState() {
    try {
      var q = $('query') ? $('query').value : '';
      var qty = $('quantity') ? $('quantity').value : '100';
      var stMsg = $('status') ? $('status').textContent : '';
      var stLevel = $('status') ? $('status').getAttribute('data-level') : '';
      sessionStorage.setItem('lcsc_cis_search_state', JSON.stringify({
        query: q,
        quantity: qty,
        items: lastItems || [],
        selectedCode: current ? current.code : null,
        status: stMsg,
        statusLevel: stLevel,
        page: page
      }));
    } catch (e) {}
  }

  function restoreSearchState() {
    try {
      var raw = sessionStorage.getItem('lcsc_cis_search_state');
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data) return false;
      if (data.query && $('query')) $('query').value = data.query;
      if (data.quantity && $('quantity')) $('quantity').value = data.quantity;
      if (data.items && data.items.length) {
        lastItems = data.items;
        filtered = lastItems.slice(0);
        page = data.page || 1;
        renderRows();
        if (data.status) status(data.status, data.statusLevel || '');
        if (data.selectedCode) {
          select(data.selectedCode, false);
        }
        return true;
      }
    } catch (e) {}
    return false;
  }
  window.iDesignSaveSearchState = saveSearchState;
  window.iDesignRestoreSearchState = restoreSearchState;

  function search() {
    var input = $('query');
    var q = input ? (input.value || '').trim() : '';
    var qty = parseInt(($('quantity') && $('quantity').value) || '100', 10) || 100;
    status('正在搜索“' + (q || '全部') + '”…');
    progress(20);
    api('search_start', { q: q, quantity: qty }).then(function (r) {
      return waitJob(r.job, 300, 40000);
    }).then(function (result) {
      progress(100);
      if (result && result.error) {
        status('搜索失败:' + result.error, 'error');
        lastItems = []; applyFilter();
        return;
      }
      lastItems = (result && result.items) || [];
      applyFilter();
      status(lastItems.length
        ? ('搜索完成,共 ' + (result.total || lastItems.length) + ' 条。')
        : '没有找到匹配物料,请调整关键词。', lastItems.length ? '' : 'warning');
      saveSearchState();
    }).catch(function (e) {
      progress(0);
      status('搜索失败:' + e.message, 'error');
    });
  }

  // ---------- 符号宽度(100 mil/步,与生成端 symbol_layout 一致) ----------
  function unitData() {
    if (!currentPreview || !currentPreview.symbol || !currentPreview.symbol.units) return null;
    return currentPreview.symbol.units[0] || null;
  }

  function widenSymbol(symbol, steps) {
    if (!steps || !symbol || !symbol.units) return symbol;
    var out = JSON.parse(JSON.stringify(symbol));
    out.units.forEach(function (u) {
      var rect = (u.rectangles || [])[0];
      if (!rect) return;
      var delta = steps * 2.54;
      rect.w_mm = Math.max(2.54, rect.w_mm + delta);
      (u.pins || []).forEach(function (p) {
        if (p.x_mm > rect.x_mm + 0.01) { p.x_mm += delta; p.start_x_mm += delta; }
      });
    });
    return out;
  }

  function widthAvailable(steps) {
    var u = unitData();
    if (!u) return false;
    var rect = (u.rectangles || [])[0];
    if (!rect) return false;
    return rect.w_mm + steps * 2.54 >= 2.541 && Math.abs(steps) <= 6;
  }

  function updateWidthButtons() {
    var inc = $('symbol-width-increase'), dec = $('symbol-width-decrease');
    if (inc) inc.disabled = !widthAvailable(widthSteps + 1);
    if (dec) dec.disabled = !widthAvailable(widthSteps - 1);
  }

  function applySymbolWidth() {
    if (!currentPreview) return;
    window.iDesignPreview.setSymbol(widenSymbol(currentPreview.symbol, widthSteps), widthSteps);
    updateWidthButtons();
  }

  // ---------- 预览 ----------
  function renderPreview(part) {
    var pv = part && part.preview;
    if (!pv || pv.error || !pv.symbol || !window.iDesignPreview) {
      currentPreview = null;
      if (window.iDesignPreview) window.iDesignPreview.set(null, false);
      previewMessage(pv && pv.error ? ('预览生成失败:' + pv.error) : '该物料暂无预览资源');
      updateWidthButtons();
      return;
    }
    currentPreview = pv;
    widthSteps = 0;
    window.iDesignPreview.set({
      code: part.code,
      resource_sha256: part.code,
      symbol: pv.symbol,
      footprint: pv.footprint,
      model: pv.model
    }, true);
    previewMessage(pv.model ? '' : '该物料暂无可用 3D 模型');
    updateWidthButtons();
  }

  // ---------- 选择 / 详情 ----------
  function fillDetails(part) {
    var box = $('details'); if (!box) return;
    box.innerHTML = '';
    var dl = el('dl');
    function pair(k, v) {
      if (v == null || v === '') return;
      dl.appendChild(el('dt', null, k));
      dl.appendChild(el('dd', null, v));
    }
    pair('立创编号', part.code);
    pair('厂商型号', part.mpn);
    pair('厂商', part.manufacturer);
    pair('封装', part.package);
    pair('库存', part.stock);
    pair('单价(元)', part.price);
    pair('描述', part.description);
    pair('位号前缀', part.symbol && part.symbol.designator_prefix);
    box.appendChild(dl);
  }

  function select(code, alsoPlace) {
    status('正在获取 ' + code + ' 的物料详情…');
    previewMessage('正在获取预览…');
    api('detail', { code: code }).then(function (part) {
      if (!part || part.error) throw new Error((part && part.error) || '详情获取失败');
      current = part;
      fillDetails(part);
      renderPreview(part);
      var ds = $('datasheet'), pl = $('place');
      if (ds) { ds.disabled = !part.datasheet; ds.title = part.datasheet ? '查看规格书' : '该物料暂无规格书'; }
      if (pl) pl.disabled = false;
      status('搜索完成');
      saveSearchState();
      if (alsoPlace) placePart();
    }).catch(function (e) {
      previewMessage('');
      status('详情获取失败:' + e.message, 'error');
    });
  }

  function loadLibraryPage() {
    var ref = $('downloaded-refresh');
    if (ref) ref.click();
  }

  // ---------- 生成 / 放置 ----------
  function finishPlace(ok, message) {
    placeBusy = false;
    var cancel = $('cancel'); if (cancel) cancel.hidden = true;
    progress(ok ? 100 : 0);
    status(message, ok ? '' : 'error');
    if (ok) loadLibraryPage();
  }

  function placePart() {
    if (!current || placeBusy) return;
    placeBusy = true;
    var cancel = $('cancel'); if (cancel) cancel.hidden = false;
    var qty = parseInt(($('quantity') && $('quantity').value) || '1', 10) || 1;
    var outputs = [];
    if ($('download-symbol') && $('download-symbol').checked) outputs.push('schlib');
    if ($('download-footprint') && $('download-footprint').checked) outputs.push('pcblib');
    if ($('download-model') && $('download-model').checked) outputs.push('step');
    if (!outputs.length) outputs = ['schlib', 'pcblib', 'step'];
    var mergeToLib = !!($('merge-to-lib') && $('merge-to-lib').checked);
    var lastPlan = null;
    status(mergeToLib
      ? ('正在生成 ' + current.code + ' 的库文件并合并到器件库…')
      : ('正在生成 ' + current.code + ' 的库文件…'));
    progress(15);
    var jobId = null;
    api('prepare', {
      code: current.code, quantity: qty,
      symbol_width_steps: widthSteps, outputs: outputs,
      merge_to_lib: mergeToLib
    }).then(function (r) {
      jobId = r.job;
      progress(40);
      return waitJob(jobId, 300, 60000);
    }).then(function (plan) {
      lastPlan = plan;
      progress(65);
      var files = plan && (plan.files || plan.generated || plan.outputs);
      log('库文件计划就绪' + (files ? (':' + JSON.stringify(files).slice(0, 200)) : ''));
      if (plan && plan.merge_result) {
        log('器件库合并完成:' + JSON.stringify(plan.merge_result).slice(0, 300));
      }
      return api('ticket', { id: jobId });
    }).then(function (t) {
      progress(80);
      return api('host_place', { ticket: t.ticket });
    }).then(function (r) {
      return waitPlacement(r.id, 300, 30000);
    }).then(function () {
      if (lastPlan && lastPlan.merge_result) {
        var mr = lastPlan.merge_result;
        var target = lastPlan.merge_libpkg || lastPlan.merge_schlib || lastPlan.merge_pcblib || '';
        var note3d = (mr.auto_bind_3d === false || mr.include_3d === false)
          ? '（按设置仅合并 2D 封装）'
          : '（已包含 3D 模型）';
        finishPlace(true, '已放置 ' + current.code + ' 到原理图，并合并到器件库' + (target ? ('：' + target) : '') + note3d + '。');
      } else {
        finishPlace(true, '已放置 ' + current.code + ' 到原理图。');
      }
    }).catch(function (e) {
      finishPlace(false, '放置失败:' + e.message);
    });
  }

  function waitPlacement(id, interval, timeout) {
    return new Promise(function (resolve, reject) {
      var elapsed = 0;
      function tick() {
        api('placement_status', { id: id }).then(function (s) {
          if (s.state === 'done' || s.state === 'success') return resolve(s);
          if (s.state === 'error' || s.state === 'failed') return reject(new Error(s.error || s.message || '放置失败'));
          elapsed += interval;
          if (elapsed > (timeout || 30000)) return reject(new Error('放置超时'));
          jobTimers.push(window.setTimeout(tick, interval));
        }).catch(reject);
      }
      jobTimers.push(window.setTimeout(tick, interval));
    });
  }

  // ---------- 页面 / 日志 ----------
  
  // ---------- 剪贴板粘贴支持 (Ctrl + V) ----------
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.keyCode === 86 || e.key === "v" || e.key === "V")) {
      var target = e.target;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA") && !target.readOnly && !target.disabled) {
        var text = null;
        if (window.clipboardData && window.clipboardData.getData) {
          try { text = window.clipboardData.getData("Text"); } catch (err) {}
        }
        if (text != null && text !== "") {
          var start = target.selectionStart;
          var end = target.selectionEnd;
          if (typeof start === "number" && typeof end === "number") {
            var val = target.value || "";
            target.value = val.slice(0, start) + text + val.slice(end);
            target.selectionStart = target.selectionEnd = start + text.length;
            var evt;
            try { evt = new Event("input", { bubbles: true }); }
            catch (ex) { evt = document.createEvent("Event"); evt.initEvent("input", true, false); }
            target.dispatchEvent(evt);
            e.preventDefault();
          }
        } else if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (clipText) {
            if (clipText && document.activeElement === target) {
              var start = target.selectionStart;
              var end = target.selectionEnd;
              if (typeof start === "number" && typeof end === "number") {
                var val = target.value || "";
                target.value = val.slice(0, start) + clipText + val.slice(end);
                target.selectionStart = target.selectionEnd = start + clipText.length;
                var evt;
                try { evt = new Event("input", { bubbles: true }); }
                catch (ex) { evt = document.createEvent("Event"); evt.initEvent("input", true, false); }
                target.dispatchEvent(evt);
              }
            }
          }).catch(function () {});
        }
      }
    }
  });

  // ---------- 设置系统与预览 ----------
  var currentSettings = null;
  var adVersion = "24.8.2.39";
  var pendingMergeConfirm = false;

  function trimStr(v) {
    return String(v == null ? "" : v).replace(/^\s+|\s+$/g, "");
  }

  function getActiveProfile(settings) {
    if (!settings) return {};
    if (settings.profiles && settings.profiles[adVersion]) {
      return settings.profiles[adVersion];
    }
    return settings;
  }

  function hasMergeTarget(cfg) {
    if (!cfg) return false;
    var mode = cfg.merge_mode === "files" ? "files" : "libpkg";
    if (mode === "files") {
      return !!(trimStr(cfg.symbol_library) || trimStr(cfg.footprint_library));
    }
    return !!(trimStr(cfg.merge_libpkg_existing) || trimStr(cfg.merge_libpkg_dir));
  }

  function describeMergeTarget(cfg) {
    if (!cfg) return "未配置目标器件库";
    var mode = cfg.merge_mode === "files" ? "files" : "libpkg";
    if (mode === "files") {
      var parts = [];
      if (trimStr(cfg.symbol_library)) parts.push(trimStr(cfg.symbol_library));
      if (trimStr(cfg.footprint_library)) parts.push(trimStr(cfg.footprint_library));
      return parts.length ? parts.join(" + ") : "未指定 .SchLib / .PcbLib";
    }
    if (trimStr(cfg.merge_libpkg_existing)) {
      return trimStr(cfg.merge_libpkg_existing);
    }
    if (trimStr(cfg.merge_libpkg_dir)) {
      var name = trimStr(cfg.merge_libpkg_name) || "立创器件库";
      var sep = cfg.merge_libpkg_dir.indexOf("/") >= 0 ? "/" : "\\";
      var dir = trimStr(cfg.merge_libpkg_dir).replace(/[\\\/]+$/, "");
      return dir + sep + name + ".LibPkg";
    }
    return "未指定 .LibPkg 存放目录或已有库";
  }

  function syncMergeModeFields() {
    var modeSel = $("merge-mode");
    var mode = (modeSel && modeSel.value === "files") ? "files" : "libpkg";
    var libpkgBox = $("merge-libpkg-fields");
    var filesBox = $("merge-files-fields");
    if (libpkgBox) libpkgBox.hidden = (mode !== "libpkg");
    if (filesBox) filesBox.hidden = (mode !== "files");
  }

  function updateMerge3DHint(explicitFlag) {
    var hint = $("merge-3d-hint");
    if (!hint) return;
    var bind3d = typeof explicitFlag === "boolean"
      ? explicitFlag
      : !!($("auto-bind-3d") && $("auto-bind-3d").checked);
    hint.textContent = bind3d
      ? "当前已开启「自动绑定封装 3D 模型」：合并时将把 3D STEP 模型一并写入目标 .PcbLib。"
      : "当前未开启「自动绑定封装 3D 模型」：合并时仅合并符号与 2D 封装（如需包含 3D，请在「预览与导出」中开启自动绑定）。";
  }

  function syncActionMergeSwitch(settings) {
    var cfg = getActiveProfile(settings || currentSettings);
    var sw = $("merge-to-lib");
    var wrap = $("merge-to-lib-wrap");
    var enabled = !!cfg.merge_libraries;
    if (sw) sw.checked = enabled;
    var tip = enabled
      ? ("开启：放置到原理图时同时合并符号/封装到器件库（" + describeMergeTarget(cfg) + "）")
      : "关闭：仅放置到原理图（开启后将同时合并符号与封装到指定器件库，3D 模型由「自动绑定封装」控制）";
    if (wrap) wrap.setAttribute("title", tip);
    if (sw) sw.setAttribute("title", tip);
  }

  function openSettings(fromMergeToggle) {
    var overlay = $("settings-overlay");
    if (!overlay) return;
    overlay.hidden = false;
    var err = $("setting-error");
    if (err) {
      err.textContent = fromMergeToggle
        ? "请先配置合并目标器件库（集成库 .LibPkg 或指定 .SchLib / .PcbLib），保存后即会自动开启合并。"
        : "";
    }
    if (fromMergeToggle && window.iDesignSettings && window.iDesignSettings.show) {
      window.iDesignSettings.show("paths");
    }
    loadSettingsIntoForm(!!fromMergeToggle);
    if (window.iDesignSettings && window.iDesignSettings.refresh) {
      window.iDesignSettings.refresh();
    }
  }

  function closeSettings() {
    var overlay = $("settings-overlay");
    if (overlay) overlay.hidden = true;
    if (pendingMergeConfirm) {
      pendingMergeConfirm = false;
      var cfg = getActiveProfile(currentSettings);
      if (!(cfg.merge_libraries && hasMergeTarget(cfg))) {
        syncActionMergeSwitch(currentSettings);
      }
    }
  }

  function loadSettingsIntoForm(fromMergeToggle) {
    api("status").then(function (st) {
      adVersion = st.version || "24.8.2.39";
      text("setting-version", adVersion);
      text("settings-footer-name", "LcscAdKit");
      text("settings-footer-state", "本地模式");
      text("activation-message", "当前处于本地离线模式，无需登录，所有功能直接可用。");
      var accBtn = $("settings-account-open");
      if (accBtn) {
        accBtn.textContent = "本地模式";
        accBtn.onclick = function() {
          alert("当前处于本地离线模式，无需登录，所有功能直接可用。");
        };
      }
      var cfg = (st.settings && st.settings.profiles && st.settings.profiles[adVersion]) || st.settings || {};
      currentSettings = st.settings || {};

      function setVal(id, v) { var n = $(id); if (n && v != null) n.value = v; }
      function setChk(id, v) { var n = $(id); if (n) n.checked = !!v; }

      setChk("merge-libraries", fromMergeToggle ? true : cfg.merge_libraries);
      var merged = $("merged-targets"), ind = $("individual-targets");
      if (merged) merged.hidden = false;
      if (ind) ind.hidden = false;

      setVal("merge-mode", cfg.merge_mode === "files" ? "files" : "libpkg");
      setVal("merge-libpkg-dir", cfg.merge_libpkg_dir || "");
      setVal("merge-libpkg-name", cfg.merge_libpkg_name || "立创器件库");
      setVal("merge-libpkg-existing", cfg.merge_libpkg_existing || "");
      setChk("merge-overwrite", cfg.merge_overwrite !== false);
      syncMergeModeFields();
      updateMerge3DHint(!!cfg.auto_bind_3d);

      setVal("symbol-library", cfg.symbol_library || "");
      setVal("footprint-library", cfg.footprint_library || "");
      setVal("footprint-dir", cfg.footprint_dir || "");
      setVal("symbol-dir", cfg.symbol_dir || "");
      setVal("model-dir", cfg.model_dir || "");
      if (window.iDesignSettings && window.iDesignSettings.refresh) {
        window.iDesignSettings.refresh();
      }
      if (fromMergeToggle) {
        var focusTarget = ($("merge-mode") && $("merge-mode").value === "files")
          ? $("symbol-library")
          : $("merge-libpkg-dir");
        if (focusTarget && focusTarget.focus) focusTarget.focus();
      }

      setVal("resistor-symbol-style", cfg.resistor_symbol_style || "zigzag");
      setVal("symbol-style", cfg.symbol_style || "reference");
      setVal("symbol-text-color", cfg.symbol_text_color || "#000080");
      setVal("symbol-body-color", cfg.symbol_body_color || "default");
      setChk("symbol-fill-enabled", cfg.symbol_fill_enabled !== false);
      setVal("symbol-fill-color", cfg.symbol_fill_color || "#ffffb0");
      setVal("symbol-locator-style", cfg.symbol_locator_style || "solid");

      var fpMode = (st.settings && st.settings.footprint_preview_mode) || cfg.footprint_preview_mode || "ad";
      setVal("footprint-preview-mode", fpMode);
      setChk("footprint-annotations", cfg.footprint_annotations);
      setChk("model-layer-m15", cfg.model_layer_m15);
      setChk("origin-pad-m7", cfg.origin_pad_m7);
      setChk("auto-bind-3d", cfg.auto_bind_3d);
      setChk("remove-lcsc-logo", cfg.remove_lcsc_logo);
      updateModelControls();

      setVal("altium-root", cfg.altium_root || "");
      setVal("ui-theme", (st.settings && st.settings.ui_theme) || cfg.ui_theme || "auto");
      setChk("auto-open-plugin", (st.settings && st.settings.auto_open_plugin) || cfg.auto_open_plugin);

      if (window.iDesignSelectSync) window.iDesignSelectSync();
      updateSymbolSettingsPreview();
      if (window.iDesignSettings && window.iDesignSettings.refresh) {
        window.iDesignSettings.refresh();
      }
    }).catch(function (e) {
      var err = $("setting-error");
      if (err) err.textContent = "读取设置失败: " + e.message;
    });
  }

  function updateModelControls() {
    var modelDir = $("model-dir") ? $("model-dir").value.trim() : "";
    var note = $("model-path-note");
    var bind3d = $("auto-bind-3d");
    var removeLogo = $("remove-lcsc-logo");
    if (note) {
      note.hidden = !!modelDir;
    }
    if (bind3d) {
      bind3d.disabled = !modelDir;
    }
    if (removeLogo) {
      removeLogo.disabled = !modelDir;
    }
  }

  function updateSymbolSettingsPreview() {
    var style = $("symbol-style") ? $("symbol-style").value : "reference";
    var loc = $("symbol-locator-style") ? $("symbol-locator-style").value : "solid";
    var bodyCol = $("symbol-body-color") ? $("symbol-body-color").value : "default";
    var fillColor = $("symbol-fill-color") ? $("symbol-fill-color").value : "#ffffb0";
    var fillEnabled = $("symbol-fill-enabled") ? $("symbol-fill-enabled").checked : true;
    var textColor = $("symbol-text-color") ? $("symbol-text-color").value : "#000080";
    var resStyle = $("resistor-symbol-style") ? $("resistor-symbol-style").value : "zigzag";

    var fillImg = $("symbol-preview-fill");
    if (fillImg) {
      fillImg.style.display = fillEnabled ? "" : "none";
      fillImg.src = "/previews/symbol-fill-" + fillColor.replace("#", "") + ".svg";
    }
    var bodyImg = $("symbol-settings-preview");
    if (bodyImg) {
      var colSuffix = bodyCol === "default" ? "default" : bodyCol.replace("#", "");
      bodyImg.src = "/previews/symbol-body-" + style + "-" + loc + "-" + colSuffix + ".svg";
    }
    var textImg = $("symbol-preview-text");
    if (textImg) {
      textImg.src = "/previews/symbol-text-" + textColor.replace("#", "") + ".svg";
    }
    var resContent = $("resistor-preview-content");
    if (resContent) {
      var resBody = $("resistor-preview-body");
      if (resBody) {
        if (resStyle === "rectangle") {
          resBody.setAttribute("d", "M40 30H56V90H40Z");
          resBody.setAttribute("stroke", "#0000ff");
          resBody.setAttribute("fill", fillEnabled ? fillColor : "none");
        } else {
          resBody.setAttribute("d", "M48 30L54 36L42 48L54 60L42 72L54 84L48 90");
          resBody.setAttribute("fill", "none");
        }
      }
    }
  }

  function browse(fieldId, isNew) {
    var input = $(fieldId);
    var initial = input ? input.value : "";
    api("directory", { field: fieldId, initial: initial, new: !!isNew }).then(function (r) {
      var chosen = (r && r.path) ? r.path : (typeof r === "string" ? r : "");
      if (chosen && input) {
        input.value = chosen;
        var ev;
        try { ev = new Event("change", { bubbles: true }); }
        catch (e) { ev = document.createEvent("Event"); ev.initEvent("change", true, false); }
        input.dispatchEvent(ev);
      }
    }).catch(function (err) {
      var msg = $("setting-error");
      if (msg && err) msg.textContent = "选择目录异常: " + err.message;
    });
  }

  function saveSettings(e) {
    if (e) e.preventDefault();
    var p = {
      merge_libraries: $("merge-libraries") ? $("merge-libraries").checked : false,
      merge_mode: ($("merge-mode") && $("merge-mode").value === "files") ? "files" : "libpkg",
      merge_libpkg_dir: $("merge-libpkg-dir") ? $("merge-libpkg-dir").value : "",
      merge_libpkg_name: $("merge-libpkg-name") ? (trimStr($("merge-libpkg-name").value) || "立创器件库") : "立创器件库",
      merge_libpkg_existing: $("merge-libpkg-existing") ? $("merge-libpkg-existing").value : "",
      merge_overwrite: $("merge-overwrite") ? $("merge-overwrite").checked : true,
      symbol_library: $("symbol-library") ? $("symbol-library").value : "",
      footprint_library: $("footprint-library") ? $("footprint-library").value : "",
      footprint_dir: $("footprint-dir") ? $("footprint-dir").value : "",
      symbol_dir: $("symbol-dir") ? $("symbol-dir").value : "",
      model_dir: $("model-dir") ? $("model-dir").value : "",
      altium_root: $("altium-root") ? $("altium-root").value : "",
      resistor_symbol_style: $("resistor-symbol-style") ? $("resistor-symbol-style").value : "zigzag",
      symbol_style: $("symbol-style") ? $("symbol-style").value : "reference",
      symbol_text_color: $("symbol-text-color") ? $("symbol-text-color").value : "#000080",
      symbol_body_color: $("symbol-body-color") ? $("symbol-body-color").value : "default",
      symbol_fill_enabled: $("symbol-fill-enabled") ? $("symbol-fill-enabled").checked : true,
      symbol_fill_color: $("symbol-fill-color") ? $("symbol-fill-color").value : "#ffffb0",
      symbol_locator_style: $("symbol-locator-style") ? $("symbol-locator-style").value : "solid",
      footprint_preview_mode: $("footprint-preview-mode") ? $("footprint-preview-mode").value : "ad",
      footprint_annotations: $("footprint-annotations") ? $("footprint-annotations").checked : false,
      model_layer_m15: $("model-layer-m15") ? $("model-layer-m15").checked : false,
      origin_pad_m7: $("origin-pad-m7") ? $("origin-pad-m7").checked : false,
      auto_bind_3d: $("auto-bind-3d") ? $("auto-bind-3d").checked : false,
      remove_lcsc_logo: $("remove-lcsc-logo") ? $("remove-lcsc-logo").checked : false,
      ui_theme: $("ui-theme") ? $("ui-theme").value : "auto",
      auto_open_plugin: $("auto-open-plugin") ? $("auto-open-plugin").checked : false
    };

    if (p.merge_libraries && !hasMergeTarget(p)) {
      var errEl = $("setting-error");
      if (errEl) {
        errEl.textContent = p.merge_mode === "files"
          ? "已开启合并到器件库：请填写「符号库 (.SchLib)」或「封装库 (.PcbLib)」。"
          : "已开启合并到器件库：请填写「存放目录」（将自动新建/合并 .LibPkg）或选择「已有器件库 (.LibPkg)」。";
      }
      if (window.iDesignSettings && window.iDesignSettings.show) {
        window.iDesignSettings.show("paths");
      }
      return;
    }

    var payload = {
      profiles: {},
      merge_libraries: p.merge_libraries,
      footprint_preview_mode: p.footprint_preview_mode,
      ui_theme: p.ui_theme,
      auto_open_plugin: p.auto_open_plugin
    };
    payload.profiles[adVersion] = p;

    api("settings", payload).then(function (saved) {
      pendingMergeConfirm = false;
      currentSettings = saved;
      closeSettings();
      syncActionMergeSwitch(saved);
      status(p.merge_libraries
        ? ("设置已保存，已开启同步合并到器件库：" + describeMergeTarget(p))
        : "设置已保存。");
      if (window.iDesignPreview) {
        window.iDesignPreview.configure(p.footprint_preview_mode);
      }
    }).catch(function (err) {
      var el = $("setting-error");
      if (el) el.textContent = "保存失败: " + err.message;
    });
  }

  // ---------- 启动 ----------
  function boot() {
    if (window.iDesignPreview) {
      window.iDesignPreview.configure("ad");
      previewMessage("选择物料以查看预览");
      window.iDesignPreview.onModelExpand = function () {
        if (!current || !current.code) return;
        window.iDesignPreview.fullModel(null, "正在加载完整 3D…");
        api("preview_full_model", { code: current.code }).then(function (res) {
          return waitJob(res.job || res.id, 200, 30000);
        }).then(function (result) {
          if (result && result.model) {
            window.iDesignPreview.fullModel(result.model, "拖动旋转，滚轮缩放");
          } else {
            window.iDesignPreview.fullModel(null, "完整 3D 暂不可用，已显示轻量模型");
          }
        }).catch(function () {
          window.iDesignPreview.fullModel(null, "完整 3D 暂不可用，已显示轻量模型");
        });
      };
    }
    api("status").then(function (st) {
      if (st.version) adVersion = st.version;
      if (st.settings) {
        currentSettings = st.settings;
        syncActionMergeSwitch(st.settings);
      }
      if (st.theme) {
        document.documentElement.setAttribute("data-theme", st.theme);
        var ev;
        try { ev = new Event("idesign-theme-change"); }
        catch (e) { ev = document.createEvent("Event"); ev.initEvent("idesign-theme-change", false, false); }
        window.dispatchEvent(ev);
      }
      text("version", "AD " + (st.version || ""));
      text("plugin-version", "v0.1.0");
      status("输入立创料号、厂商型号、封装或关键词开始查询。");
    }).catch(function (e) {
      status("后端服务未就绪:" + e.message, "error");
    });

    on("search-form", "submit", function (e) { e.preventDefault(); search(); });

    // 快捷键支持:Ctrl+V 剪贴板粘贴到搜索框等输入框
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V" || e.keyCode === 86)) {
        var active = document.activeElement;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
          if (window.clipboardData && window.clipboardData.getData) {
            var clipText = window.clipboardData.getData("Text");
            if (clipText && typeof active.selectionStart === "number") {
              e.preventDefault();
              var start = active.selectionStart, end = active.selectionEnd, val = active.value || "";
              active.value = val.substring(0, start) + clipText + val.substring(end);
              active.selectionStart = active.selectionEnd = start + clipText.length;
              var inpEv;
              try { inpEv = new Event("input", { bubbles: true }); }
              catch (err) { inpEv = document.createEvent("Event"); inpEv.initEvent("input", true, true); }
              active.dispatchEvent(inpEv);
            }
          }
        }
      }
    });
    on("previous", "click", function () { if (page > 1) { page--; renderRows(); saveSearchState(); } });
    on("next", "click", function () {
      if (page < Math.max(1, Math.ceil(filtered.length / perPage))) { page++; renderRows(); saveSearchState(); }
    });
    on("filter", "input", applyFilter);
    on("filters-toggle", "click", function () {
      var input = $("filter");
      if (!input) return;
      input.hidden = !input.hidden;
      this.setAttribute("aria-expanded", String(!input.hidden));
      if (!input.hidden) input.focus();
      else { input.value = ""; applyFilter(); }
    });

    on("datasheet", "click", function () {
      if (current && current.datasheet) window.open(current.datasheet, "_blank");
    });
    on("place", "click", placePart);
    on("cancel", "click", function () {
      jobTimers.forEach(window.clearTimeout);
      jobTimers = [];
      finishPlace(false, "已取消当前任务。");
    });
    on("detail-open", "click", function () { var o = $("detail-overlay"); if (o) o.hidden = false; });
    on("detail-close", "click", function () { var o = $("detail-overlay"); if (o) o.hidden = true; });

    on("log-open", "click", function () { var p = $("log-panel"); if (p) p.hidden = false; });
    on("log-close", "click", function () { var p = $("log-panel"); if (p) p.hidden = true; });
    on("log-copy", "click", function () {
      var box = $("logs"); if (!box) return;
      try {
        var ta = document.createElement("textarea");
        ta.value = box.textContent;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        status("日志已复制到剪贴板。");
      } catch (e) {
        status("复制失败:" + e.message, "error");
      }
    });

    on("symbol-width-increase", "click", function () {
      if (widthAvailable(widthSteps + 1)) { widthSteps++; applySymbolWidth(); }
    });
    on("symbol-width-decrease", "click", function () {
      if (widthAvailable(widthSteps - 1)) { widthSteps--; applySymbolWidth(); }
    });

    // 底部「同步合并到器件库」开关响应
    on("merge-to-lib", "change", function () {
      var sw = this;
      var checked = !!sw.checked;
      function applyToggle(settings) {
        currentSettings = settings || currentSettings || {};
        var cfg = getActiveProfile(currentSettings);
        if (checked && !hasMergeTarget(cfg)) {
          pendingMergeConfirm = true;
          openSettings(true);
          return;
        }
        var patch = { merge_libraries: checked, profiles: {} };
        patch.profiles[adVersion] = { merge_libraries: checked };
        api("settings", patch).then(function (saved) {
          currentSettings = saved;
          syncActionMergeSwitch(saved);
          cfg = getActiveProfile(saved);
          if (checked) {
            status("已开启同步合并到器件库：" + describeMergeTarget(cfg));
          } else {
            status("已关闭同步合并到器件库，放置时仅生成常规库文件。");
          }
        }).catch(function (err) {
          sw.checked = !checked;
          syncActionMergeSwitch(currentSettings);
          status("切换合并开关失败:" + err.message, "error");
        });
      }
      if (currentSettings) {
        applyToggle(currentSettings);
      } else {
        api("status").then(function (st) {
          if (st.version) adVersion = st.version;
          applyToggle(st.settings || {});
        }).catch(function () {
          pendingMergeConfirm = true;
          openSettings(true);
        });
      }
    });

    // 设置弹窗响应
    on("settings-open", "click", function () { openSettings(false); });
    on("settings-close", "click", closeSettings);
    on("settings-cancel", "click", closeSettings);
    on("settings-form", "submit", saveSettings);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) closeSettings();
    });

    on("merge-libraries", "change", function () {
      var merged = $("merged-targets"), ind = $("individual-targets");
      if (merged) merged.hidden = false;
      if (ind) ind.hidden = false;
      updateMerge3DHint();
    });
    on("merge-mode", "change", syncMergeModeFields);
    on("auto-bind-3d", "change", function () { updateMerge3DHint(); });
    on("merge-libpkg-clear", "click", function () {
      var inp = $("merge-libpkg-existing");
      if (inp) inp.value = "";
    });

    ["resistor-symbol-style", "symbol-style", "symbol-text-color", "symbol-body-color",
     "symbol-fill-enabled", "symbol-fill-color", "symbol-locator-style"].forEach(function (id) {
      on(id, "change", updateSymbolSettingsPreview);
    });

    on("model-dir", "input", updateModelControls);
    on("model-dir", "change", updateModelControls);

    var targetBtns = document.querySelectorAll(".target-actions button");
    for (var b = 0; b < targetBtns.length; b++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          var field = btn.getAttribute("data-field");
          if (!field) return;
          var isNew = btn.getAttribute("data-new") === "true";
          browse(field.replace(/_/g, "-"), isNew);
        });
      })(targetBtns[b]);
    }

    var dirIds = ["footprint-dir", "symbol-dir", "model-dir", "altium-root"];
    dirIds.forEach(function (id) {
      var elNode = $(id);
      if (elNode) {
        elNode.style.cursor = "pointer";
        elNode.addEventListener("click", function () { browse(id, false); });
        elNode.addEventListener("dblclick", function () { browse(id, false); });
      }
    });

    var pickers = document.querySelectorAll("input.directory-picker");
    for (var p = 0; p < pickers.length; p++) {
      (function (inp) {
        inp.style.cursor = "pointer";
        inp.addEventListener("click", function () { browse(inp.id, false); });
        inp.addEventListener("dblclick", function () { browse(inp.id, false); });
      })(pickers[p]);
    }

    var headerAccBtn = $("account-open");
    if (headerAccBtn) {
      headerAccBtn.textContent = "本地模式";
      headerAccBtn.onclick = function () {
        alert("当前处于本地离线模式，无需登录，所有功能均已解锁直接可用。");
      };
    }

    if (!restoreSearchState()) {
      renderRows();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
