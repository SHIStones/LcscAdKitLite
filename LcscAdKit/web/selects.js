/* Themeable popup lists avoid white OS scrollbars in embedded browser hosts. */
(function () {
  var controls = [], opened = null;
  function close() {
    if (!opened) return;
    opened.list.hidden = true;
    opened.button.setAttribute('aria-expanded', 'false');
    opened.button.removeAttribute('aria-activedescendant');
    opened = null;
  }
  function install(select) {
    var wrapper = document.createElement('span'), button = document.createElement('button');
    var list = document.createElement('div'), control = {select:select, wrapper:wrapper, button:button, list:list, active:0};
    wrapper.id = select.id + '-control';
    wrapper.className = 'themed-select'; button.className = 'themed-select-button'; button.type = 'button';
    button.id = select.id + '-button'; list.id = select.id + '-list'; list.className = 'themed-select-list';
    var settingsControl = !!document.getElementById('settings-form') && document.getElementById('settings-form').contains(select);
    if (settingsControl) list.className += ' settings-select-menu';
    if (/^symbol-(body|text|fill)-color$/.test(select.id)) { wrapper.className += ' color-select'; list.className += ' settings-color-menu'; }
    function paintColor(node, value) {
      var chip = document.createElement('span');chip.className = 'settings-color-chip';chip.setAttribute('aria-hidden','true');
      if (/^#[0-9a-f]{6}$/i.test(value)) chip.style.backgroundColor=value;
      else chip.className += ' settings-color-default';
      node.insertBefore(chip,node.firstChild);
    }
    button.setAttribute('role', 'combobox'); button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-label', select.getAttribute('aria-label') || select.id);
    button.setAttribute('aria-controls', list.id); button.setAttribute('aria-expanded', 'false');
    list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', button.getAttribute('aria-label')); list.hidden = true;
    select.parentNode.insertBefore(wrapper, select); wrapper.appendChild(select); wrapper.appendChild(button);
    select.className += ' themed-select-native'; document.body.appendChild(list);
    function sync() {
      wrapper.hidden = select.hidden; button.disabled = select.disabled;
      var option = select.options[select.selectedIndex]; button.textContent = option ? option.text : '';
      if (/^symbol-(body|text|fill)-color$/.test(select.id) && option) paintColor(button,option.value);
      if (opened === control) close();
    }
    function mark(index) {
      var items = list.children, i;
      if (!items.length) return;
      index = Math.max(0, Math.min(items.length - 1, index));
      var direction = index < control.active ? -1 : 1, original = index;
      while (select.options[index].disabled && index + direction >= 0 && index + direction < items.length) index += direction;
      if (select.options[index].disabled) {
        index = original;
        while (select.options[index].disabled && index - direction >= 0 && index - direction < items.length) index -= direction;
      }
      if (select.options[index].disabled) { button.removeAttribute('aria-activedescendant'); return; }
      control.active = index;
      for (i = 0; i < items.length; i++) items[i].className = 'themed-select-option' + (i === index ? ' active' : '');
      button.setAttribute('aria-activedescendant', items[index].id);
      var item = items[index];
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
      if (settingsControl && item.offsetHeight) list.scrollTop = Math.ceil(list.scrollTop / item.offsetHeight) * item.offsetHeight;
    }
    function choose(index) {
      if (!select.options[index] || select.options[index].disabled) return;
      var changed = select.selectedIndex !== index; select.selectedIndex = index; close(); sync(); button.focus();
      if (changed) { var event = document.createEvent('HTMLEvents'); event.initEvent('change', true, false); select.dispatchEvent(event); }
    }
    function show() {
      if (select.disabled || select.hidden) return;
      close(); sync(); list.textContent = '';
      for (var i = 0; i < select.options.length; i++) (function (index) {
        var option = select.options[index], item = document.createElement('button');
        item.type = 'button'; item.tabIndex = -1; item.id = list.id + '-' + index;
        item.className = 'themed-select-option'; item.textContent = option.text; item.disabled = option.disabled;
        if (/^symbol-(body|text|fill)-color$/.test(select.id)) paintColor(item,option.value);
        item.setAttribute('role', 'option'); item.setAttribute('aria-selected', index === select.selectedIndex ? 'true' : 'false');
        item.onclick = function (event) { event.preventDefault(); event.stopPropagation(); choose(index); };
        item.onmousemove = function () { mark(index); }; list.appendChild(item);
      })(i);
      var rect = button.getBoundingClientRect(), height = Math.min(280, Math.max(70, window.innerHeight - 16));
      var below = window.innerHeight - rect.bottom - 8, above = rect.top - 8;
      var useBelow = below >= Math.min(height, 140) || below >= above;
      height = Math.min(height, Math.max(45, useBelow ? below : above));
      if (settingsControl) height = Math.max(42, Math.floor((height - 10) / 32) * 32 + 10);
      list.style.maxHeight = height + 'px'; list.style.width = Math.min(rect.width, window.innerWidth - 16) + 'px';
      list.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)) + 'px';
      list.style.top = useBelow ? rect.bottom + 'px' : ''; list.style.bottom = useBelow ? '' : (window.innerHeight - rect.top) + 'px';
      list.hidden = false; opened = control; button.setAttribute('aria-expanded', 'true'); mark(Math.max(0, select.selectedIndex));
    }
    button.onclick = function (event) { event.preventDefault(); if (opened === control) close(); else show(); };
    var typed = '', lastType = 0;
    button.onkeydown = function (event) {
      var key = event.key || '', code = event.keyCode;
      if (code === 27) { if (opened === control) { close(); event.preventDefault(); event.stopPropagation(); } return; }
      if (code === 9) { close(); return; }
      if (code === 13 || code === 32) { event.preventDefault(); if (opened === control) choose(control.active); else show(); return; }
      if (code === 38 || code === 40 || code === 36 || code === 35) {
        event.preventDefault(); if (opened !== control) show();
        mark(code === 36 ? 0 : code === 35 ? select.options.length - 1 : control.active + (code === 38 ? -1 : 1)); return;
      }
      if (key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        var now = Date.now(); typed = (now - lastType > 700 ? '' : typed) + key.toLowerCase(); lastType = now;
        if (opened !== control) show();
        for (var i = 0; i < select.options.length; i++) if (select.options[i].text.toLowerCase().indexOf(typed) === 0) { mark(i); break; }
        event.preventDefault();
      }
    };
    select.addEventListener('change', sync);
    if (window.MutationObserver) new MutationObserver(sync).observe(select, {childList:true, subtree:true, attributes:true, characterData:true});
    control.sync = sync; controls.push(control); sync();
  }
  function installSegments(select) {
    var wrapper=document.createElement('span'),buttons=[];
    wrapper.id=select.id+'-control';wrapper.className='settings-segmented';
    wrapper.setAttribute('role','radiogroup');wrapper.setAttribute('aria-label',select.getAttribute('aria-label')||select.id);
    select.parentNode.insertBefore(wrapper,select);wrapper.appendChild(select);select.className+=' themed-select-native';
    function sync() {
      wrapper.hidden=select.hidden;
      for(var i=0;i<buttons.length;i++) {
        var checked=i===select.selectedIndex;
        buttons[i].setAttribute('aria-checked',String(checked));buttons[i].tabIndex=checked?0:-1;
        buttons[i].disabled=select.disabled||select.options[i].disabled;
      }
    }
    function choose(index) {
      if(!select.options[index]||select.disabled||select.options[index].disabled)return;
      var changed=select.selectedIndex!==index;select.selectedIndex=index;sync();buttons[index].focus();
      if(changed){var event=document.createEvent('HTMLEvents');event.initEvent('change',true,false);select.dispatchEvent(event);}
    }
    for(var i=0;i<select.options.length;i++) (function(index){
      var option=select.options[index],button=document.createElement('button');
      button.type='button';button.id=select.id+'-'+option.value.replace(/[^a-z0-9]/gi,'');button.className='settings-segment';
      button.setAttribute('role','radio');button.textContent=option.text;
      if(select.id==='symbol-text-color'||select.id==='symbol-locator-style') {
        var mark=document.createElement('span');mark.className='segment-mark';mark.setAttribute('aria-hidden','true');
        if(select.id==='symbol-text-color')mark.style.backgroundColor=option.value;
        else mark.className+=' locator-'+option.value;
        button.insertBefore(mark,button.firstChild);
      }
      button.onclick=function(event){event.preventDefault();choose(index);};
      button.onkeydown=function(event){
        var code=event.keyCode,next=index;
        if(code===37||code===38)next=(index+buttons.length-1)%buttons.length;
        else if(code===39||code===40)next=(index+1)%buttons.length;
        else if(code===36)next=0;else if(code===35)next=buttons.length-1;else return;
        event.preventDefault();choose(next);
      };
      buttons.push(button);wrapper.appendChild(button);
    })(i);
    select.addEventListener('change',sync);
    if(window.MutationObserver)new MutationObserver(sync).observe(select,{attributes:true,subtree:true});
    controls.push({sync:sync});sync();
  }
  var selects = document.querySelectorAll('select:not([data-native-select])');
  for (var i = 0; i < selects.length; i++) if (!selects[i].multiple) {
    if(selects[i].hasAttribute('data-segmented'))installSegments(selects[i]);else install(selects[i]);
  }
  // Parameter suggestions also use a native popup unless the list attribute
  // is replaced. Keep arbitrary text entry and the existing change event.
  function installSuggestions(input, source, label, toggle) {
    if (!input || !source) return null;
    var suggestions = document.createElement('div'), suggestionValues = [], suggestionIndex = -1;
    suggestions.id = input.id === 'parameter-name' ? 'parameter-suggestions' : input.id + '-suggestions'; suggestions.className = 'themed-select-list'; suggestions.hidden = true;
    suggestions.setAttribute('role', 'listbox'); suggestions.setAttribute('aria-label', label); document.body.appendChild(suggestions);
    input.removeAttribute('list'); input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', suggestions.id); input.setAttribute('aria-expanded', 'false'); input.setAttribute('autocomplete', 'off');
    var suggestionControl = {wrapper:toggle ? input.parentNode : input, button:input, list:suggestions};
    function highlightSuggestion(index) {
      if (!suggestionValues.length) return;
      suggestionIndex = Math.max(0, Math.min(suggestionValues.length - 1, index));
      for (var i = 0; i < suggestions.children.length; i++) {
        var item = suggestions.children[i], active = i === suggestionIndex;
        item.className = 'themed-select-option' + (active ? ' active' : ''); item.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) { input.setAttribute('aria-activedescendant', item.id); if (item.offsetTop < suggestions.scrollTop) suggestions.scrollTop = item.offsetTop; if (item.offsetTop + item.offsetHeight > suggestions.scrollTop + suggestions.clientHeight) suggestions.scrollTop = item.offsetTop + item.offsetHeight - suggestions.clientHeight; }
      }
    }
    function chooseSuggestion(index) {
      if (!suggestionValues[index]) return;
      input.value = suggestionValues[index]; close(); input.focus();
      var event = document.createEvent('HTMLEvents'); event.initEvent('change', true, false); input.dispatchEvent(event);
    }
    function showSuggestions(all) {
      close(); suggestions.textContent = ''; suggestionValues = []; suggestionIndex = -1;
      var query = all === true ? '' : input.value.toLowerCase(), options = source.querySelectorAll('option');
      for (var i = 0; i < options.length; i++) if (options[i].value.toLowerCase().indexOf(query) >= 0) suggestionValues.push(options[i].value);
      if (!suggestionValues.length || input.disabled) return;
      for (var j = 0; j < suggestionValues.length; j++) (function (index) {
        var item = document.createElement('button'); item.type = 'button'; item.tabIndex = -1; item.className = 'themed-select-option';
        item.id = suggestions.id + '-' + index; item.textContent = suggestionValues[index]; item.title = suggestionValues[index]; item.setAttribute('role', 'option'); item.setAttribute('aria-selected', 'false');
        item.onmousedown = function (event) { event.preventDefault(); };
        item.onclick = function (event) { event.preventDefault(); event.stopPropagation(); chooseSuggestion(index); }; suggestions.appendChild(item);
      })(j);
      var rect = input.getBoundingClientRect(), below = window.innerHeight - rect.bottom - 8, above = rect.top - 8, useBelow = below >= 140 || below >= above;
      suggestions.style.maxHeight = Math.min(280, Math.max(45, useBelow ? below : above)) + 'px'; suggestions.style.width = rect.width + 'px'; suggestions.style.left = rect.left + 'px';
      suggestions.style.top = useBelow ? rect.bottom + 'px' : ''; suggestions.style.bottom = useBelow ? '' : (window.innerHeight - rect.top) + 'px';
      suggestions.hidden = false; opened = suggestionControl; input.setAttribute('aria-expanded', 'true');
      if (all === true && suggestionValues.indexOf(input.value) >= 0) highlightSuggestion(suggestionValues.indexOf(input.value));
    }
    input.addEventListener('input', showSuggestions); input.addEventListener('focus', showSuggestions);
    input.addEventListener('blur', function () { if (opened === suggestionControl) close(); });
    var observer = window.MutationObserver ? new MutationObserver(function () {
      if (opened === suggestionControl) showSuggestions();
    }) : null;
    if (observer) observer.observe(source, {childList:true, subtree:true, attributes:true, characterData:true});
    if (toggle) {
      toggle.onmousedown = function (event) { event.preventDefault(); };
      toggle.onclick = function () { if (opened === suggestionControl) close(); else { input.focus({preventScroll:true}); showSuggestions(true); } };
    }
    input.addEventListener('keydown', function (event) {
      var code = event.keyCode;
      if (code === 40 || code === 38) { event.preventDefault(); if (opened !== suggestionControl) showSuggestions(); highlightSuggestion(suggestionIndex < 0 ? (code === 40 ? 0 : suggestionValues.length - 1) : suggestionIndex + (code === 40 ? 1 : -1)); }
      else if (code === 13 && opened === suggestionControl && suggestionIndex >= 0) { event.preventDefault(); chooseSuggestion(suggestionIndex); }
      else if ((code === 36 || code === 35) && opened === suggestionControl && !event.ctrlKey) { event.preventDefault(); highlightSuggestion(code === 36 ? 0 : suggestionValues.length - 1); }
      else if (code === 27 && opened === suggestionControl) { close(); event.preventDefault(); event.stopPropagation(); }
      else if (code === 9 && opened === suggestionControl) close();
    });
    return {dispose:function () { if (opened === suggestionControl) close(); if (observer) observer.disconnect(); suggestions.remove(); }};
  }
  window.iDesignSuggestions = installSuggestions;
  installSuggestions(document.getElementById('parameter-name'), document.getElementById('parameter-options'), '参数名称建议');
  window.iDesignSelectSync = function () { close(); for (var i = 0; i < controls.length; i++) controls[i].sync(); };
  document.addEventListener('click', function (event) { if (opened && !opened.wrapper.contains(event.target) && !opened.list.contains(event.target)) close(); });
  document.addEventListener('scroll', function (event) { if (opened && event.target !== opened.list && !opened.list.contains(event.target)) close(); }, true);
  window.addEventListener('idesign-theme-change', close);
  window.addEventListener('resize', close); window.addEventListener('blur', close);
})();
