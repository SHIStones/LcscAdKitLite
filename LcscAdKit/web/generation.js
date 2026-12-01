/* Explicit output selection and an accessible rename confirmation. */
(function () {
  'use strict';
  var $=function(id){return document.getElementById(id);}, kinds=['symbol','footprint','model'];
  var pending=null, origin=null, serial=0;
  function api(op,data){return fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(window.getKitToken?window.getKitToken():location.hash.slice(1).replace(/^manage&?/,''))},body:JSON.stringify(data||{})}).then(function(r){return r.json().then(function(v){if(!r.ok)throw new Error(v.error||'读取名称失败');return v;});});}
  function choices(){var value={};kinds.forEach(function(k){value[k]=$('download-'+k).checked;});return value;}
  function label(){$('place').textContent=$('download-symbol').checked?'放置到原理图':'下载所选文件';}
  function configure(profile){var input=$('download-model'),enabled=!!profile.model_dir;if(input.disabled&&!enabled)input.checked=false;if(input.disabled&&enabled)input.checked=true;input.disabled=!enabled;if(!enabled)input.checked=false;input.title=enabled?'':'请先设置 3D 保存路径';label();}
  kinds.forEach(function(k){$('download-'+k).addEventListener('change',label);});
  function close(value){if(!pending)return;serial++;$('rename-overlay').hidden=true;var resolve=pending;pending=null;resolve(value);if(origin)origin.focus();}
  function poll(id,current){return api('job',{id:id}).then(function(job){if(current!==serial){api('cancel',{id:id}).catch(function(){});return null;}if(job.state==='done')return job.result;if(job.state==='error'||job.state==='cancelled')throw new Error(job.error||'读取名称已取消');return new Promise(function(resolve){setTimeout(resolve,150);}).then(function(){return poll(id,current);});});}
  function choose(part,quantity){
    var outputs=choices();if(!kinds.some(function(k){return outputs[k];}))return Promise.reject(new Error('请至少选择符号、封装或 3D 中的一项'));
    if(!$('rename-enabled').checked)return Promise.resolve({outputs:outputs});
    if(pending)return Promise.reject(new Error('请先完成当前重命名'));
    origin=document.activeElement;var current=++serial;$('rename-overlay').hidden=false;$('rename-fields').textContent='';$('rename-message').textContent='正在读取默认名称…';$('rename-confirm').disabled=true;$('rename-close').focus();
    return new Promise(function(resolve,reject){pending=resolve;api('generation_names',{code:part.code,quantity:quantity,outputs:outputs}).then(function(job){return poll(job.id,current);}).then(function(defaults){
      if(!defaults||current!==serial)return;
      kinds.forEach(function(k){if(!outputs[k])return;var row=document.createElement('label'),input=document.createElement(k==='footprint'?'textarea':'input');row.textContent={symbol:'符号名称（SchLib 条目，最多 31 字符）',footprint:'封装名称',model:'3D 文件名称（STEP，最多 120 字符）'}[k];input.id='rename-'+k;input.value=defaults[k];input.maxLength={symbol:31,footprint:255,model:120}[k];input.autocomplete='off';row.appendChild(input);$('rename-fields').appendChild(row);if(k==='footprint'){input.rows=2;input.oninput=function(){this.style.height='auto';this.style.height=(this.scrollHeight+this.offsetHeight-this.clientHeight)+'px';};input.onkeydown=function(event){if(event.keyCode===13){event.preventDefault();$('rename-confirm').click();}};input.oninput();}});
      $('rename-message').textContent=defaults.merge_libraries?'合并库文件名保持所选目标，修改库内条目名称。':'名称同时用于库文件与库内条目；3D 使用独立名称。';$('rename-confirm').disabled=false;$('rename-fields').querySelector('input,textarea').focus();
    }).catch(function(e){if(current!==serial)return;pending=null;serial++;$('rename-overlay').hidden=true;if(origin)origin.focus();reject(e);});
    $('rename-form').onsubmit=function(e){e.preventDefault();try{var names={};kinds.forEach(function(k){if(!outputs[k])return;var value=$('rename-'+k).value.trim();if(!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(value))throw new Error('名称需由字母、数字、下划线或短横线组成，不能使用保留名称');var limit={symbol:31,footprint:255,model:120}[k];if(value.length>limit)throw new Error({symbol:'符号',footprint:'封装',model:'3D'}[k]+'名称最多 '+limit+' 个字符');names[k]=value;});close({outputs:outputs,names:names});}catch(error){$('rename-message').textContent=error.message;}};
    });
  }
  $('rename-close').onclick=function(){close(null);};$('rename-cancel').onclick=function(){close(null);};$('rename-overlay').onclick=function(e){if(e.target===this)close(null);};
  document.addEventListener('keydown',function(e){if($('rename-overlay').hidden)return;if(e.key==='Escape'||e.key==='Esc'||e.keyCode===27){close(null);e.preventDefault();e.stopImmediatePropagation();}else if(e.key==='Tab'){var items=Array.prototype.filter.call($('rename-overlay').querySelectorAll('button,input,textarea'),function(n){return !n.disabled;});var first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault();}else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault();}}},true);
  window.iDesignGeneration={choices:choices,choose:choose,configure:configure};
})();
