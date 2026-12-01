(function () {
  'use strict';
  var PRODUCT = 'LcscAdKit', LOGO = '/logo.svg';
  var EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  function passwordField(id, title) { return '<div class="account-field" id="'+id+'-field"><label for="'+id+'">'+title+'</label><div class="account-input has-eye"><input id="'+id+'" type="password" maxlength="128" autocomplete="new-password"><button class="account-eye" type="button" data-password="'+id+'" aria-label="显示'+title+'" aria-pressed="false">'+EYE+'</button></div></div>'; }
  window.iDesignAccounts = function (api, refresh, updateLicense, readLicense) {
    var existing = document.getElementById('account-open');
    if (existing) {
      existing.textContent = '本地模式';
      existing.onclick = function() {
        alert('当前处于本地离线模式，无需登录，所有物料、符号、封装与 3D 功能均已解锁直接可用。');
      };
      return;
    }
    var opener=document.createElement('button');opener.id='account-open';opener.type='button';opener.title='登录账号或注册账号';
    opener.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg><span>账号登录</span>';
    var activation=document.getElementById('activate'),header=document.querySelector('header .header-actions'),settings=document.getElementById('settings-open');
    if(header)header.insertBefore(opener,settings);else document.body.insertBefore(opener,document.body.firstChild);
    var overlay=document.createElement('div');overlay.id='account-overlay';overlay.hidden=true;
    overlay.innerHTML='<section class="account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-title">'+
      '<div class="account-scroll" id="account-scroll"><div class="account-brand"><img src="'+LOGO+'" alt="'+PRODUCT+' Logo"><div class="account-brand-copy"><p id="account-title" class="account-brand-title">'+PRODUCT+'</p><p class="account-brand-subtitle">账号与授权</p></div><button id="account-close" type="button" aria-label="关闭账号窗口">×</button></div>'+
      '<button type="button" id="account-mail-back" class="account-text-action" hidden>返回登录</button><h2 id="account-mail-heading" hidden></h2><p id="account-mail-intro" class="account-note" hidden></p>'+
      '<div id="account-session" hidden><p class="account-state">已登录</p><h2 id="account-session-name"></h2><p class="account-note">当前软件授权有效，可直接使用。</p></div>'+
      '<div id="account-main"><div class="account-tabs" role="tablist" aria-label="账号操作"><button id="account-login-tab" type="button" role="tab">登录</button><button id="account-register-tab" type="button" role="tab">注册</button></div><form id="account-form">'+
      '<div class="account-field" id="account-name-field"><label for="account-name">账号</label><input id="account-name" maxlength="64" autocomplete="username" placeholder="注册账号：3–16 位字母、数字或 _.@-"></div><div class="account-field" id="account-email-field" hidden><label for="account-email">邮箱</label><input id="account-email" type="email" maxlength="254" autocomplete="email" placeholder="用于找回账号和密码"></div>'+passwordField('account-password','密码')+passwordField('account-confirm','确认密码')+
      '<div class="account-field" id="account-email-code-field" hidden><label for="account-email-code">邮箱验证码</label><div class="account-email-row"><input id="account-email-code" maxlength="6" inputmode="numeric" autocomplete="one-time-code" placeholder="6 位验证码"><button type="button" class="account-button" id="account-resend">重新发送</button></div></div>'+
      '<div id="account-code-field" class="account-field" hidden><label for="account-code">激活码</label><input id="account-code" type="password" maxlength="16" autocomplete="off" placeholder="输入 16 位激活码"><p class="account-note">本机尚未激活，请填写当前软件的激活码。</p></div>'+passwordField('account-new-password','新密码（至少 10 位）')+'<div class="account-login-options"><label id="account-remember-field" class="account-remember"><input id="account-remember" type="checkbox" role="switch" checked><span class="account-switch" aria-hidden="true"></span><span>记住账号和密码</span></label><button type="button" id="account-forgot" class="account-text-action">忘记密码？</button></div></form></div>'+
      '<div id="account-takeover" hidden><h2>在这台电脑继续使用？</h2><p>当前软件的同时在线名额已满。</p><p id="account-takeover-name"></p><label id="account-device-label" hidden>选择替换设备<select id="account-device-select" class="account-device-select"></select></label><p class="account-note">确认后，仅所选设备会在下次连接时退出当前软件。</p></div><p id="account-message" role="alert" aria-live="polite" hidden></p></div>'+
      '<div class="account-footer"><div id="account-normal-actions"><div class="account-submit-row"><p class="account-policy">同时只可登录一台设备</p><button class="account-button account-primary" id="account-submit" type="button">登录</button></div><div id="account-management" hidden><button id="account-bind" type="button" class="account-text-action">绑定邮箱</button><button id="account-manage" type="button">修改密码</button><button id="account-logout" class="account-button" type="button">退出当前账号</button></div></div><div id="account-takeover-actions" hidden><button class="account-button" id="account-cancel-takeover" type="button">取消</button><button class="account-button account-primary" id="account-confirm-takeover" type="button">确认接管</button></div></div></section>';
    document.body.appendChild(overlay);
    var $=function(id){return document.getElementById(id);},busy=false,pending=null,mode='login',signedIn=false,activated=false,section=overlay.querySelector('section');
    $('account-form').insertBefore($('account-email-code-field'),$('account-confirm-field'));
    $('account-form').insertBefore($('account-new-password-field'),$('account-confirm-field'));
    var memoryRevision=0,rememberedName='',emailRequired=false,emailPrompted=false,emailUntil=0,emailTimer=null,resetIdentifier='';
    function restoreLogin(){
      if(mode!=='login'||signedIn)return Promise.resolve();
      var revision=++memoryRevision,name=$('account-name').value,pass=$('account-password').value;
      return Promise.resolve().then(function(){return api('account_login_memory',{});}).then(function(saved){
        if(revision!==memoryRevision||mode!=='login'||signedIn||$('account-name').value!==name||$('account-password').value!==pass)return;
        $('account-remember').checked=saved.remember!==false;rememberedName=saved.username||'';
        $('account-name').value=rememberedName;$('account-password').value=saved.password||'';
      }).catch(function(){/* Memory failure must not block manual login. */});
    }
    $('account-name').oninput=function(){memoryRevision++;if(this.value.trim()!==rememberedName)$('account-password').value='';};
    $('account-password').oninput=function(){memoryRevision++;};
    $('account-remember').onchange=function(){
      memoryRevision++;
      if(!this.checked)Promise.resolve().then(function(){return api('account_forget_login',{});}).catch(function(){message('无法清除记忆，请重试。');});
    };
    function invalid(id,text){message('账号注册失败：'+text);var input=$(id);input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby','account-message');input.focus();input.scrollIntoView(false);}
    function clearValidation(){['account-name','account-email','account-password','account-confirm','account-code'].forEach(function(id){$(id).removeAttribute('aria-invalid');$(id).removeAttribute('aria-describedby');});}
    function message(text){$('account-message').textContent=text;$('account-message').hidden=!text;fit();}
    function fit(){
      if(overlay.hidden)return;
      // Measure the visible form, including wrapped messages and the fixed footer.
      // Auto height clears the previous mode's size before reading natural content.
      section.style.height='auto';
      var scroll=$('account-scroll'),footer=section.querySelector('.account-footer');
      var needed=scroll.scrollHeight+footer.offsetHeight+2;
      section.style.height=Math.min(needed,Math.max(0,window.innerHeight-24))+'px';
    }
    function render(){
      var mailMode=mode==='forgot'||mode==='reset'||mode==='bind',formVisible=!signedIn||mode==='password'||mailMode;
      $('account-name').placeholder=mode==='forgot'?'输入用户名或邮箱':mode==='register'?'注册账号：3–16 位字母、数字或 _.@-':'输入账号';
      $('account-name').maxLength=mode==='forgot'?254:64;
      overlay.querySelector('label[for="account-name"]').textContent=mode==='forgot'?'用户名或邮箱':'账号';
      $('account-session').hidden=!signedIn||mode==='password'||mailMode;$('account-main').hidden=!!pending||!formVisible;
      overlay.querySelector('.account-tabs').hidden=mode==='password'||mailMode;
      $('account-mail-heading').hidden=!mailMode;$('account-mail-heading').textContent=mode==='forgot'?'忘记密码':mode==='reset'?'重置密码':'绑定找回邮箱';
      $('account-mail-intro').hidden=!mailMode;$('account-mail-intro').textContent=mode==='forgot'?'输入用户名或已绑定的邮箱，我们会将用户名和验证码发到该账号的邮箱。':mode==='reset'?'用户名和验证码已发送至该账号的邮箱，请查收后设置新密码。':'当前账号：'+$('account-session-name').textContent+'。补充邮箱后，忘记账号或密码时就可以自行找回。';
      $('account-mail-back').hidden=!mailMode;$('account-mail-back').textContent=mode==='bind'?'稍后绑定':'返回登录';
      $('account-name-field').hidden=mode==='password'||mode==='reset'||mode==='bind';
      $('account-email-field').hidden=mode!=='register'&&mode!=='bind';$('account-email').required=mode==='register'||mode==='bind';
      $('account-password-field').hidden=mailMode;
      $('account-confirm-field').hidden=mode!=='register'&&mode!=='reset';
      $('account-email-code-field').hidden=mode!=='reset';
      $('account-code-field').hidden=mode!=='register'||activated;$('account-new-password-field').hidden=mode!=='password'&&mode!=='reset';
      $('account-remember-field').hidden=mode!=='login'&&mode!=='register';$('account-forgot').hidden=mode!=='login';
      $('account-password').autocomplete=mode==='register'?'new-password':'current-password';
      $('account-password').placeholder=mode==='register'?'至少 10 位':mode==='password'?'输入当前密码':'输入密码';
      $('account-confirm').placeholder=mode==='reset'?'再次输入新密码':'再次输入密码';
      $('account-new-password').placeholder='至少 10 位';
      overlay.querySelector('label[for="account-password"]').textContent=mode==='password'?'旧密码':'密码';
      $('account-login-tab').setAttribute('aria-selected',String(mode==='login'));$('account-register-tab').setAttribute('aria-selected',String(mode==='register'));
      $('account-submit').hidden=!formVisible;$('account-submit').disabled=busy||!formVisible;
      $('account-submit').textContent=mode==='register'?(activated?'注册':'注册并激活'):mode==='password'?'修改密码并退出登录':mode==='forgot'?'发送验证码':mode==='reset'?'重置密码':mode==='bind'?'保存并继续':'登录';
      overlay.querySelector('.account-policy').hidden=mailMode;
      $('account-management').hidden=!signedIn||mailMode;$('account-bind').hidden=!emailRequired;$('account-manage').textContent=mode==='password'?'返回账号':'修改密码';
      $('account-takeover').hidden=!pending;$('account-normal-actions').hidden=!!pending;$('account-takeover-actions').hidden=!pending;
      emailTick();fit();
    }
    function clearPasswords(){$('account-email-code').value='';['account-password','account-confirm','account-new-password','account-code'].forEach(function(id){$(id).value='';$(id).type='password';});var eyes=overlay.querySelectorAll('.account-eye');for(var i=0;i<eyes.length;i++)eyes[i].setAttribute('aria-pressed','false');}
    var startupPromptPending=true,startupRecoveryStarted=Date.now();
    function startupPrompt(status){
      if(!startupPromptPending)return;
      if(status.pending&&Date.now()-startupRecoveryStarted<15000)return;
      startupPromptPending=false;
      if(!signedIn&&overlay.hidden)window.setTimeout(function(){if(overlay.hidden&&!busy)opener.click();},0);
    }
    function applyStatus(status){
      var previous=signedIn,previousActivation=activated;signedIn=!!(status.active&&status.account_mode);activated=!!(status.active&&!status.account_mode&&!status.development);
      $('account-session-name').textContent=status.username||String(status.message||'').replace(/^账号已登录 · /,'');
      opener.querySelector('span').textContent=signedIn?'已登录 · 账号':'账号登录';opener.setAttribute('aria-label',signedIn?'已登录，管理账号':'账号登录');opener.title=signedIn?status.message:'登录账号或注册账号';
      if(previous!==signedIn){mode='login';clearPasswords();if(previous&&!signedIn){restoreLogin();message(status.message||'请重新登录');}}
      emailRequired=status.email_required===true;
      if(signedIn&&emailRequired&&emailPrompted!==$('account-session-name').textContent){emailPrompted=$('account-session-name').textContent;mode='bind';overlay.hidden=false;}
      render();startupPrompt(status);
      if(previousActivation!==activated)$('account-scroll').scrollTop=0;
    }
    window.iDesignAccountStatus=applyStatus;
    function changeMode(value){if(busy)return;mode=value;pending=null;clearValidation();clearPasswords();render();if(mode==='login')restoreLogin();message(mode==='password'?'修改密码后，所有软件和设备需要重新登录。':'');$('account-scroll').scrollTop=0;}
    function publishStatus(status){if(updateLicense)updateLicense(status);else applyStatus(status);}
    function readStatus(){if(readLicense)return readLicense();return Promise.resolve().then(function(){return api('status');}).then(function(result){publishStatus(result.license||result);});}
    function close(){if(busy)return;memoryRevision++;overlay.hidden=true;pending=null;clearPasswords();opener.focus();}
    opener.onclick=function(){overlay.hidden=false;changeMode('login');setBusy(true);readStatus().catch(function(error){message(error.message||'无法读取账号状态');}).then(function(){setBusy(false);(signedIn?$('account-manage'):$('account-name')).focus();});};
    $('account-close').onclick=close;
    document.addEventListener('keydown',function(event){if(event.key==='Tab'||event.keyCode===9)opener.setAttribute('data-keyboard','true');});
    document.addEventListener('mousedown',function(){opener.setAttribute('data-keyboard','false');});
    overlay.addEventListener('mousedown',function(){overlay.setAttribute('data-keyboard','false');});
    $('account-login-tab').onclick=function(){changeMode('login');};$('account-register-tab').onclick=function(){changeMode('register');};
    function emailTick(){
      var remaining=Math.max(0,Math.ceil((emailUntil-Date.now())/1000));
      $('account-resend').textContent=remaining?'重新发送（'+remaining+'秒）':'重新发送';$('account-resend').disabled=busy||remaining>0;
      if(!remaining&&emailTimer){clearInterval(emailTimer);emailTimer=null;}
    }
    function sendCode(){
      if(busy||mode==='reset'&&Date.now()<emailUntil)return;
      var identifier=mode==='reset'?resetIdentifier:$('account-name').value.trim();
      if(!identifier){message('请输入用户名或邮箱');$('account-name').focus();return;}
      resetIdentifier=identifier;invoke('account_request_password_reset',{identifier:identifier});
    }
    $('account-forgot').onclick=function(){changeMode('forgot');$('account-name').focus();};
    $('account-mail-back').onclick=function(){changeMode('login');};
    $('account-bind').onclick=function(){changeMode('bind');$('account-email').focus();};
    $('account-resend').onclick=sendCode;
    $('account-manage').onclick=function(){changeMode(mode==='password'?'login':'password');if(mode==='password')$('account-password').focus();};
    overlay.onclick=function(event){if(event.target===overlay)close();var node=event.target;while(node&&node!==overlay&&!node.getAttribute('data-password'))node=node.parentNode;if(node&&node!==overlay){var input=$(node.getAttribute('data-password')),show=input.type==='password';try{input.type=show?'text':'password';node.setAttribute('aria-pressed',String(show));}catch(ignore){}}};
    overlay.addEventListener('keydown',function(event){
      var key=event.key||event.keyCode;
      if(key==='Tab'||key===9)overlay.setAttribute('data-keyboard','true');
      if(key==='Escape'||key===27){event.preventDefault();event.stopPropagation();if(pending&&!busy){pending=null;clearPasswords();render();message('已取消接管，保留原会话。');$('account-password').focus();}else close();return;}
      if((key==='Enter'||key===13)&&event.target.tagName==='INPUT'){event.preventDefault();if(!pending)perform();return;}
      if(key==='Tab'||key===9){var fields=overlay.querySelectorAll('button,input,select'),visible=[];for(var i=0;i<fields.length;i++)if(fields[i].offsetWidth&&!fields[i].disabled)visible.push(fields[i]);if(visible.length&&event.shiftKey&&document.activeElement===visible[0]){event.preventDefault();visible[visible.length-1].focus();}else if(visible.length&&!event.shiftKey&&document.activeElement===visible[visible.length-1]){event.preventDefault();visible[0].focus();}}
    });
    function setBusy(value){busy=value;var controls=overlay.querySelectorAll('button,input,select');for(var i=0;i<controls.length;i++)controls[i].disabled=value;render();}
    function invoke(operation,body){
      if(busy)return;setBusy(true);message('正在安全连接账号服务…');
      Promise.resolve().then(function(){return api(operation,body);}).then(function(result){if(result.account_error){var error=new Error(result.account_error.message);error.code=result.account_error.code;error.details=result.account_error;throw error;}pending=null;
        if(operation==='account_request_password_reset'){
          mode='reset';emailUntil=Date.now()+60000;if(emailTimer)clearInterval(emailTimer);emailTimer=setInterval(emailTick,1000);clearPasswords();render();message('');return;
        }
        if(operation==='account_reset_password'){
          mode='login';clearPasswords();$('account-name').value=result.username||'';render();message('密码已重置，请使用新密码登录');return;
        }
        if(operation==='account_bind_email'){mode='login';publishStatus(result);clearPasswords();message('邮箱已绑定');return refresh();}
        publishStatus(result);clearPasswords();message(result.login_memory_error||(signedIn?'':result.message||'操作完成'));if(!signedIn)restoreLogin();return refresh();}).catch(function(error){
        message(error.message||'连接失败，请稍后重试。');
        if(error.code==='SESSION_CONFLICT'&&operation==='account_login'){pending=body;var details=error.details||{},devices=details.sessions||[],select=$('account-device-select');select.innerHTML='';for(var d=0;d<devices.length;d++){var option=document.createElement('option');option.value=devices[d].session_id;option.textContent=devices[d].device_label+' · '+(devices[d].last_seen||'');select.appendChild(option);}$('account-device-label').hidden=!devices.length;pending.server_url=details.server_url;$('account-takeover-name').textContent=body.username;message('');$('account-scroll').scrollTop=0;}
        else {pending=null;if(operation!=='account_reset_password')clearPasswords();}
      }).then(function(){setBusy(false);if(!overlay.hidden)(pending?$('account-cancel-takeover'):signedIn?$('account-manage'):$('account-submit')).focus();});
    }
    function perform(){
      if(busy||pending||signedIn&&mode!=='password'&&mode!=='bind')return;
      if(mode==='forgot'){sendCode();return;}
      if(mode==='bind'){var email=$('account-email').value.trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){message('请输入有效邮箱');$('account-email').focus();return;}invoke('account_bind_email',{email:email});return;}
      if(mode==='reset'){
        var code=$('account-email-code').value.trim(),password=$('account-new-password').value;
        if(!/^\d{6}$/.test(code)){message('请输入 6 位邮箱验证码');$('account-email-code').focus();return;}
        if(password.length<10||password.length>128){message('新密码需为 10–128 个字符');return;}
        if(password!==$('account-confirm').value){message('两次输入的密码不一致');return;}
        invoke('account_reset_password',{identifier:resetIdentifier,code:code,password:password});return;
      }
      memoryRevision++;
      var body={username:$('account-name').value.trim(),password:$('account-password').value,remember:$('account-remember').checked};
      clearValidation();
      if(mode==='register'){
        if(body.username.length<3||body.username.length>16){invalid('account-name','账号需为 3–16 个字符，当前为 '+body.username.length+' 个字符。');return;}
        if(!/^[A-Za-z0-9][A-Za-z0-9_.@-]*$/.test(body.username)){invalid('account-name','只能使用英文字母、数字和 _.@-，且须以字母或数字开头。');return;}
        if(body.password.length<10||body.password.length>128||/[\x00-\x1f\x7f]/.test(body.password)){invalid('account-password','密码需为 10–128 个字符，不能包含换行或控制字符。');return;}
        if(body.password!==$('account-confirm').value){invalid('account-confirm','两次输入的密码不一致，请重新输入。');return;}
        if(body.password.length<10){message('密码至少需要 10 个字符');$('account-password').focus();return;}
        if(!activated&&!/^[A-Za-z0-9]{16}$/.test($('account-code').value.trim())){invalid('account-code','请输入 16 位英文字母或数字组成的激活码。');return;}
        body.email=$('account-email').value.trim();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)){invalid('account-email','请输入有效邮箱');return;}
        body.activation_code=activated?null:$('account-code').value.trim();
      }
      if(mode==='password'){body.old_password=body.password;body.new_password=$('account-new-password').value;delete body.password;}
      invoke('account_'+mode,body);
    }
    $('account-form').onsubmit=function(event){event.preventDefault();perform();};$('account-submit').onclick=perform;
    $('account-confirm-takeover').onclick=function(){if(!pending||busy)return;var body=pending;body.takeover=true;if($('account-device-select').value)body.replace_session_id=$('account-device-select').value;pending=null;invoke('account_login',body);};
    $('account-cancel-takeover').onclick=function(){pending=null;clearPasswords();render();message('已取消接管，保留原会话。');$('account-password').focus();};
    $('account-logout').onclick=function(){invoke('account_logout',{});};
    window.addEventListener('resize',fit);
    // Capture's legacy HTML engine needs literal host palette values.
    function legacyTheme(){
      if(window.CSS&&window.CSS.supports&&window.CSS.supports('color','var(--text)'))return;
      var dark=document.documentElement.getAttribute('data-theme')==='dark',palettes=window.iDesignLegacyPalette||{},p=palettes[dark?'dark':'light']||{};
      var surface=p.surface||(dark?'#252525':'#e5e5e5'),text=p.text||(dark?'#ffffff':'#000000'),input=p.input||(dark?'#1f1f1f':'#ffffff'),border=p['input-line']||(dark?'#4a494a':'#cccccc'),muted=p.muted||(dark?'#a9a9a9':'#666666'),accent=p.accent||(dark?'#38a0ef':'#1679b5'),button=p.button||(dark?'#575757':'#cccccc');
      var style=$('account-legacy-style');if(!style){style=document.createElement('style');style.id='account-legacy-style';document.head.appendChild(style);}
      var css='#account-overlay .account-tabs button[aria-selected=true]{background:'+input+';color:'+accent+'}#account-overlay .account-dialog,#account-overlay .account-footer{background:'+surface+';color:'+text+'}#account-overlay input{background:'+input+';color:'+text+';border-color:'+border+'}#account-overlay .account-button,header .header-actions #account-open,#account-open{background:'+button+';color:'+text+';border-color:'+border+'}#account-overlay .account-primary{background:'+surface+';color:'+accent+';border-color:'+accent+'}#account-overlay .account-note,#account-overlay .account-brand-subtitle,#account-overlay .account-policy,#account-overlay #account-manage{color:'+muted+'}';
      if(style.styleSheet)style.styleSheet.cssText=css;else style.textContent=css;
    }
    if(window.MutationObserver)new MutationObserver(legacyTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    changeMode('login');legacyTheme();
  };
}());
