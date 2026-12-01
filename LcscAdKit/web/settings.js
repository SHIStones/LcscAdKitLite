/* Settings previews are prebuilt assets bundled with the product. */
(function () {
  'use strict';
  var form=document.getElementById('settings-form'),overlay=document.getElementById('settings-overlay');
  if (!form || !overlay) return;
  var tabs=form.querySelectorAll('[data-settings-tab]'),fields=form.querySelector('.settings-fields'),dialog=overlay.querySelector('.settings-dialog');
  var footprintView='designator',get=function(id){return document.getElementById(id);};
  function footprintPreview() {
    var annotations=get('footprint-annotations').checked,origin=get('origin-pad-m7').checked,mode=get('footprint-preview-mode').value;
    var image=get('settings-footprint-image');
    image.src='/previews/footprint-'+mode+'-'+footprintView+'-'+(annotations?'1':'0')+'-'+(origin?'1':'0')+'.svg';
    image.alt='0603WAF1002T5E · '+(annotations?(footprintView==='comment'?'.Comment · M9 / M10':'.Designator · M5 / M6'):'封装注释未开启')+(origin?' · M7 / M8 原点焊盘':'');
    get('footprint-preview-summary').textContent=annotations?(footprintView==='comment'?'.Comment · M9 / M10':'.Designator · M5 / M6'):'封装注释未开启';
    get('footprint-preview-origin-note').textContent='原点 (0, 0)'+(origin?' · M7 / M8 · 0.05 mm':'');
    document.querySelector('.footprint-settings-preview').setAttribute('data-footprint-preview-mode',mode);
  }
  var views=form.querySelectorAll('[data-footprint-view]');
  for(var v=0;v<views.length;v++) views[v].onclick=function(){
    footprintView=this.getAttribute('data-footprint-view');
    for(var j=0;j<views.length;j++)views[j].setAttribute('aria-pressed',String(views[j]===this));
    footprintPreview();fit();
  };
  function fit() {
    if (overlay.hidden) return;
    // Keep a definite height for legacy AD flex scrolling, capped by CSS.
    dialog.style.height = '';
    var panel = form.querySelector('.settings-panel:not([hidden])');
    if (!panel) return;
    var style = window.getComputedStyle(fields);
    var content = panel.offsetHeight + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    var height = dialog.offsetHeight;
    dialog.style.height = Math.ceil(Math.min(height, height - fields.clientHeight + content)) + 'px';
  }
  function show(name, focus) {
    for (var i = 0; i < tabs.length; i++) {
      var selected = tabs[i].getAttribute('data-settings-tab') === name;
      tabs[i].setAttribute('aria-selected', String(selected));
      tabs[i].tabIndex = selected ? 0 : -1;
      document.getElementById(tabs[i].getAttribute('aria-controls')).hidden = !selected;
      if (selected && focus) tabs[i].focus();
    }
    fields.scrollTop = 0;
    fit();
    footprintPreview();
  }
  function reveal(node) {
    for (var parent = node; parent && parent !== form; parent = parent.parentNode) {
      for (var i = 0; i < tabs.length; i++) {
        if (parent.id === tabs[i].getAttribute('aria-controls')) {
          show(tabs[i].getAttribute('data-settings-tab'), false);
          return;
        }
      }
    }
  }
  function pathTitles() {
    var inputs = form.querySelectorAll('input.directory-picker');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].title = inputs[i].value || inputs[i].placeholder;
    }
  }
  for (var i = 0; i < tabs.length; i++) {
    (function (index) {
      tabs[index].onclick = function () { show(this.getAttribute('data-settings-tab'), false); };
      tabs[index].onkeydown = function (event) {
        var code = event.keyCode;
        var next = code === 37 ? (index + tabs.length - 1) % tabs.length :
          code === 39 ? (index + 1) % tabs.length : code === 36 ? 0 : code === 35 ? tabs.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault();show(tabs[next].getAttribute('data-settings-tab'), true);
      };
    })(i);
  }
  // Native validation must reveal a hidden page before trying to focus it.
  form.addEventListener('invalid', function (event) {
    reveal(event.target);
    document.getElementById('setting-error').textContent = '请填写必填路径，或选择已有库 / 新建库。';
  }, true);
  form.addEventListener('submit', function () {
    // Read-only picker fields are checked by the backend rather than HTML.
    var inputs = form.querySelectorAll('input[required]');
    for (var i = 0; i < inputs.length; i++) {
      if (!inputs[i].disabled && !String(inputs[i].value).trim()) {
        reveal(inputs[i]);inputs[i].focus();break;
      }
    }
  }, true);
  form.addEventListener('change', pathTitles);
  document.getElementById('settings-open').addEventListener('click', function () {
    fields.scrollTop = 0;pathTitles();fit();
  });
  document.getElementById('settings-close').addEventListener('click', function () {
    document.getElementById('settings-open').focus();
  });
  var pickers = form.querySelectorAll('input.directory-picker');
  for (var p = 0; p < pickers.length; p++) {
    pickers[p].addEventListener('mouseenter', function () { this.title = this.value || this.placeholder; });
    pickers[p].addEventListener('focus', function () { this.title = this.value || this.placeholder; });
  }
  window.addEventListener('resize', fit);
  form.addEventListener('change', function () { footprintPreview();fit(); });
  if (window.MutationObserver) {
    new MutationObserver(fit).observe(fields, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['hidden']});
  }
  function refresh() { footprintPreview();fit(); }
  document.getElementById('settings-open').addEventListener('click', refresh);
  new MutationObserver(function () { if (!overlay.hidden) refresh(); }).observe(overlay, {attributes:true,attributeFilter:['hidden']});
  footprintPreview();
  window.iDesignSettings = {show:show, reveal:reveal, refresh:refresh};
})();
