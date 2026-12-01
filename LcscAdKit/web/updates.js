/* Signed downloads and recoverable installer handoff. */
(function () {
  'use strict';
  var $=function(id){return document.getElementById(id);},active=false,job=null,installing=false,requesting=false,handoffStarting=false,lastNotice=false,lastState=null;
  function api(name,body){return fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(window.getKitToken?window.getKitToken():location.hash.slice(1).replace(/^manage&?/,''))},body:JSON.stringify(body||{})}).then(function(r){return r.json().then(function(v){if(!r.ok)throw new Error(v.error||'请求失败');return v;});});}
  function message(text){$('update-message').textContent=text;if(window.iDesignDiagnostics)window.iDesignDiagnostics('更新界面',text);}
  function failure(error){var detail=error&&error.message?String(error.message):'未知错误';if(window.iDesignDiagnostics)window.iDesignDiagnostics('更新异常',detail);message(error&&error.name==='TypeError'&&/fetch|network|load failed/i.test(detail)?'无法连接插件更新后台，请确认插件仍在运行，重新打开更新窗口后重试。':'更新操作未完成：'+detail);}
  function history(items){$('update-history').textContent='';(items||[]).forEach(function(item){var row=document.createElement('article'),title=document.createElement('strong'),notes=document.createElement('p');title.textContent='v'+item.version;notes.textContent=item.release_notes;row.appendChild(title);row.appendChild(notes);$('update-history').appendChild(row);});}
  function controls(){
    if(!lastState)return;var s=lastState,busy=!!job||requesting||installing;
    $('update-check').disabled=!active||busy;$('update-history-refresh').disabled=!active||busy;
    $('update-download').hidden=!s.available||s.ready;$('update-download').disabled=!active||busy;$('update-download').textContent='下载并安装更新';
    $('update-install').hidden=!s.ready;$('update-install').disabled=!active||busy;$('update-install').textContent=handoffStarting?'正在准备更新…':installing?'更新进行中…':'安装更新';
    $('update-cancel').hidden=!job&&!installing;$('update-cancel').disabled=handoffStarting||(installing&&s.installation&&s.installation.phase==='installing');$('update-cancel').textContent=installing?'取消更新':'取消下载';
  }
  function load(){return api('update_info').then(function(s){
    lastState=s;
    installing=handoffStarting||!!(s.installation&&s.installation.pending);
    $('plugin-version').textContent='v'+s.version;$('update-current').textContent='当前版本 '+s.version;$('update-notes').textContent=s.notes||'';
    if(!$('update-history').children.length)history(s.history);
    controls();
    $('update-progress').hidden=!job;var p=s.progress||{};$('update-progress').value=p.total?Math.floor(100*p.bytes/p.total):0;
    $('updates-open').classList.toggle('has-update',!!s.available);$('updates-open').title=s.available?'发现新版本 v'+s.latest:'检查更新与查看历史';
    if(installing)message(s.installation.message||'正在准备自动更新…');
    else if(s.last_update&&s.last_update.message&&!lastNotice&&!job){lastNotice=true;message(s.last_update.message);}
    return s;
  });}
  function poll(id,done){job=id;controls();function next(){api('job',{id:id}).then(function(s){if(s.state==='done'){job=null;controls();return load().then(function(){done(s.result);});}if(s.state==='error'||s.state==='cancelled'){job=null;controls();message(s.error||'操作已取消');return load();}return load().then(function(){setTimeout(next,500);});}).catch(function(e){job=null;controls();failure(e);load().catch(function(){});});}next();}
  function run(operation,done){if(job||installing||requesting)return;requesting=true;controls();api(operation).then(function(s){requesting=false;poll(s.id,done);}).catch(function(e){requesting=false;controls();failure(e);load().catch(function(){});});}
  function check(){message('正在检查更新…');run('update_check',function(r){message(r.available?'发现新版本 '+r.version+'，可自动更新。':r.message);});}
  function monitor(){if(!installing)return;load().then(function(s){if(installing)setTimeout(monitor,1000);else if(s.last_update&&s.last_update.message){lastNotice=true;message(s.last_update.message);}}).catch(function(){if(installing)setTimeout(monitor,1000);});}
  function beginInstall(){if(installing)return;if(job||requesting){message('更新请求正在处理，请稍候再安装。');return;}installing=true;handoffStarting=true;lastNotice=false;controls();message('正在准备自动更新，请完成 Windows 管理员授权…');api('update_install').then(function(r){handoffStarting=false;controls();message(r.message);setTimeout(monitor,500);}).catch(function(e){handoffStarting=false;installing=false;lastNotice=true;controls();failure(e);load().catch(function(){});});}
  $('updates-open').onclick=function(){$('updates-overlay').hidden=false;load().then(function(){if(!active)message('请先在设置中激活 iDesign AD，再检查在线更新。');if(installing)monitor();}).catch(failure);};
  $('updates-close').onclick=function(){$('updates-overlay').hidden=true;};
  document.addEventListener('keydown',function(e){if(e.key==='Escape'||e.key==='Esc'||e.keyCode===27)$('updates-overlay').hidden=true;});
  $('update-check').onclick=check;
  $('update-netdisk').onclick=function(){var button=this;button.disabled=true;api('download_link').then(function(){message('已在默认浏览器打开网盘下载链接');}).catch(failure).then(function(){button.disabled=false;});};
  $('update-history-refresh').onclick=function(){run('update_history',function(r){history(r.history);message('在线历史已刷新');});};
  $('update-download').onclick=function(){message('正在下载并校验安装包…');run('update_download',beginInstall);};
  $('update-cancel').onclick=function(){if(job)api('cancel',{id:job}).catch(failure);else if(installing)api('update_abort').then(function(){message('正在取消更新…');}).catch(failure);};
  $('update-install').onclick=beginInstall;
  window.iDesignUpdates={active:function(value){var first=!active&&value;active=!!value;load().then(function(){if(first&&!installing)check();}).catch(function(){});}};
  setInterval(function(){if(active&&!job&&!installing&&!document.hidden)check();},6*60*60*1000);
})();
