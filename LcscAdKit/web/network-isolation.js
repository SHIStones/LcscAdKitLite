(function () {
  'use strict';
  var settings=document.getElementById('settings-overlay'),popup=document.getElementById('network-isolation-overlay');
  var toggle=document.getElementById('network-isolation-toggle'),subtitle=document.getElementById('network-isolation-subtitle');
  var enable=document.getElementById('network-isolation-enable'),restore=document.getElementById('network-isolation-restore');
  var cancel=document.getElementById('network-isolation-cancel'),refresh=document.getElementById('network-isolation-refresh');
  var rescan=document.getElementById('network-isolation-rescan'),progress=document.getElementById('network-isolation-progress');
  var message=document.getElementById('network-isolation-message'),summary=document.getElementById('network-isolation-summary');
  var history=document.getElementById('network-isolation-last-result');
  var close=document.getElementById('network-isolation-close'),dismiss=document.getElementById('network-isolation-dismiss');
  var value=null,busy=false,checking=false,timer=null,intent=null,returnFocus=toggle,loadGeneration=0,actionError=null;
  function api(operation,data) {
    return fetch('/api/'+operation,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(window.getKitToken?window.getKitToken():location.hash.slice(1).replace(/^manage&?/,''))},body:JSON.stringify(data||{})})
      .then(function(response){return response.json().then(function(result){if(!response.ok)throw new Error(result.error||'网络设置操作失败');return result;});});
  }
  function controls() {
    var pending=busy||!!(value&&value.pending);
    var current=value&&value.verification;
    toggle.checked=!!(current&&current.status==='offline');
    toggle.indeterminate=!!(value&&(value.pending||(current&&current.status==='partial')||((!current||current.status==='unknown')&&value.can_restore)));
    toggle.disabled=pending||checking||!value;
    enable.hidden=intent!=='offline'&&!(intent===null&&!pending);
    restore.hidden=intent!=='restore'&&!(intent===null&&!pending&&value&&value.can_restore);
    enable.textContent=value&&value.can_restore?'重新应用隔离':'确认启用隔离';
    enable.disabled=pending||checking||!value;
    restore.disabled=pending||checking||!(value&&value.can_restore);
    cancel.hidden=!(value&&value.pending&&(value.phase==='authorizing'||value.phase==='waiting_for_ad'));
    cancel.disabled=busy;
    refresh.disabled=busy||checking;
    rescan.hidden=pending||!value;
    rescan.disabled=pending||checking;
    progress.hidden=!(value&&value.pending);
    refresh.parentNode.hidden=!value;
    dismiss.textContent=intent&&!pending?'取消':'关闭';
    message.setAttribute('aria-busy',pending||checking?'true':'false');
    summary.setAttribute('aria-busy',pending||checking?'true':'false');
  }
  function render(result) {
    var wasPending=!!(value&&value.pending);
    value=result;checking=false;
    var current=result.verification||{status:'unknown',message:'尚未核验当前隔离配置'};
    message.textContent=result.pending?result.message:current.message;
    if(!result.pending&&current.checked_at)message.textContent+='\n核验时间：'+new Date(current.checked_at).toLocaleTimeString();
    summary.textContent=message.textContent;
    summary.hidden=message.hidden=false;
    history.hidden=result.pending||(result.phase==='idle'&&!actionError);
    history.textContent=(result.phase==='idle'?'':'上次执行结果：'+result.message)+(actionError?'\n本次操作未完成：'+actionError:'');
    history.classList.toggle('isolation-error',result.phase==='failed'||!!actionError);
    [message,summary].forEach(function(node){node.classList.toggle('isolation-error',!result.pending&&(current.status==='partial'||current.status==='unknown'));});
    controls();
    clearTimeout(timer);
    if(result.pending&&(!settings.hidden||!popup.hidden))timer=setTimeout(function(){load(false);},800);
    else if(wasPending&&!settings.hidden)timer=setTimeout(function(){load(true);},0);
  }
  function fail(error) {
    checking=false;
    value=Object.assign({},value||{phase:'idle',pending:false,can_restore:false},{verification:{status:'unknown',message:'无法核验当前隔离配置：'+error.message,checked_at:null}});
    render(value);
  }
  function load(verify) {
    clearTimeout(timer);
    verify=verify!==false&&!(value&&value.pending);
    var generation=++loadGeneration;
    checking=verify;
    if(verify){message.textContent=summary.textContent='正在核验隔离配置…';message.hidden=summary.hidden=false;controls();}
    return api('network_isolation_info',{verify:verify}).then(function(result){if(generation===loadGeneration)render(result);})
      .catch(function(error){if(generation===loadGeneration)fail(error);});
  }
  function start(mode) {
    if(busy||(value&&value.pending))return;
    ++loadGeneration;
    actionError=null;
    busy=true;message.hidden=false;message.textContent='正在请求 Windows 管理员授权…';controls();
    api('network_isolation_start',{mode:mode,confirmed:mode==='offline'}).then(function(result){busy=false;render(result);})
      .catch(function(error){busy=false;actionError=error.message;return load(true);});
  }
  function show(mode,origin) {
    intent=mode;returnFocus=origin||toggle;popup.hidden=false;
    subtitle.textContent=mode==='offline'?'全部已发现版本 · 启用前确认':mode==='restore'?'全部已发现版本 · 恢复前确认':value&&value.pending?'全部已发现版本 · 执行进度':'全部已发现版本 · 当前配置状态';
    controls();dismiss.focus();load();
  }
  function hide() {
    popup.hidden=true;intent=null;controls();
    if(!settings.hidden){
      if(!returnFocus.disabled&&returnFocus.getClientRects().length)returnFocus.focus();
      else if(!progress.hidden)progress.focus();
      else if(!toggle.disabled)toggle.focus();
    }
  }
  rescan.onclick=function(){show(null,rescan);};
  progress.onclick=function(){show(null,progress);};
  toggle.onchange=function(){var mode=toggle.checked?'offline':'restore';controls();show(mode,toggle);};
  close.onclick=dismiss.onclick=hide;
  popup.onclick=function(event){if(event.target===popup)hide();};
  enable.onclick=function(){start('offline');};
  restore.onclick=function(){start('restore');};
  refresh.onclick=function(){load(true);};
  cancel.onclick=function(){busy=true;controls();api('network_isolation_cancel').then(function(){busy=false;return load(true);}).catch(function(error){busy=false;actionError=error.message;return load(true);});};
  // Handle Escape before the existing settings listener; trap focus in this dialog.
  document.addEventListener('keydown',function(event){
    if(popup.hidden)return;
    if(event.key==='Escape'||event.key==='Esc'||event.keyCode===27){hide();event.preventDefault();event.stopImmediatePropagation();}
    else if(event.key==='Tab'||event.keyCode===9){
      var items=Array.prototype.filter.call(popup.querySelectorAll('button,input'),function(node){return !node.disabled&&node.getClientRects().length;});
      var first=items[0],last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){last.focus();event.preventDefault();}
      else if(!event.shiftKey&&document.activeElement===last){first.focus();event.preventDefault();}
    }
  },true);
  new MutationObserver(function(){if(settings.hidden){popup.hidden=true;intent=null;clearTimeout(timer);}else load();}).observe(settings,{attributes:true,attributeFilter:['hidden']});
  controls();if(!settings.hidden)load();
}());
