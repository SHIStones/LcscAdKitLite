(function(){
'use strict';
var $=function(id){return document.getElementById(id);},items=[],selected={},active=null,busy=false,matching=false,placing=false,sortKey='code',descending=false;
var columns=[{key:'code',label:'立创料号'},{key:'manufacturer',label:'厂商'},{key:'mpn',label:'厂商料号'},{key:'description',label:'描述'},{key:'footprint_name',label:'封装名'},{key:'symbol_name',label:'符号名'},{key:'model_name',label:'3D名'},{key:'package',label:'封装'}];
var displayColumns=columns.slice(),columnWidths={},resetWidths=false,columnsReady=false,savingColumns=false;
var headerDrag=null,resizeDrag=null,suppressSort=false,minColumnWidth=64,maxColumnWidth=1600;
var linkResources=[],linkRow=null,transformFields=['link-x','link-y','link-z','link-rx','link-ry','link-rz'];
function getToken(){
  if(window.getKitToken)return window.getKitToken();
  var h=(location.hash||'').replace(/^#/,'');
  if(h.indexOf('manage&')===0)h=h.slice(7);
  else if(h.indexOf('manage')===0)h=h.slice(6).replace(/^&/,'');
  var m=/[#&]token=([^&]+)/.exec(location.hash);
  return m?decodeURIComponent(m[1]):h;
}
function api(name,body){return fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+getToken()},body:JSON.stringify(body||{})}).then(function(r){return r.json().then(function(v){if(!r.ok)throw new Error(v.error||'请求失败');return v;});});}
function visible(){var query=$('downloaded-query').value.trim().toLowerCase();return items.filter(function(row){return !query||columns.map(function(column){return row[column.key]||'';}).join(' ').toLowerCase().indexOf(query)>=0;}).sort(function(a,b){var left=a[sortKey]||'',right=b[sortKey]||'',order=left!==''&&right!==''&&isFinite(Number(left))&&isFinite(Number(right))?Number(left)-Number(right):left.localeCompare(right,undefined,{numeric:true,sensitivity:'base'});if(!order)order=a.id.localeCompare(b.id);return descending?-order:order;});}
function controls(){var rows=visible(),count=Object.keys(selected).length,checked=rows.filter(function(row){return selected[row.id];}).length,editing=!$('library-link-editor').hidden;$('downloaded-count').textContent=items.length+' 项物料 · 已选 '+count+' 项';['downloaded-refresh','library-add-symbol','library-add-footprint','library-match'].forEach(function(id){$(id).disabled=busy||placing||editing;});$('downloaded-query').disabled=(busy&&!matching)||placing||editing;$('downloaded-delete').disabled=busy||placing||editing||!count;$('downloaded-all').disabled=busy||placing||editing||!rows.length;$('downloaded-all').checked=!!rows.length&&checked===rows.length;$('downloaded-all').indeterminate=checked>0&&checked<rows.length;$('library-place').disabled=busy||placing||editing||!active||!active.resources.some(function(item){return item.kind==='schlib'||item.kind==='pcblib';});Array.prototype.forEach.call($('downloaded-rows').querySelectorAll('input'),function(input){input.disabled=busy||placing||editing;});$('library-columns').disabled=!columnsReady||savingColumns||(busy&&!matching)||placing||editing;linkControls();}
function cancelConfirmation(){$('downloaded-confirmation').hidden=true;$('downloaded-delete').hidden=false;}
function activateRow(row,tr){
  var previous=$('downloaded-rows').querySelector('tr.selected');
  if(previous)previous.classList.remove('selected');
  active=row;
  tr.classList.add('selected');
}
function render(){
  cancelConfirmation();
  var body=$('downloaded-rows'),rows=visible();
  body.textContent='';
  rows.forEach(function(row){
    var tr=document.createElement('tr'),cell=document.createElement('td'),check=document.createElement('input');
    tr.tabIndex=0;
    tr.className=active&&row.id===active.id?'selected':'';
    check.type='checkbox';
    check.checked=!!selected[row.id];
    check.setAttribute('aria-label','选择物料 '+(row.code||row.mpn||row.symbol_name||row.footprint_name||row.model_name));
    check.onclick=function(event){event.stopPropagation();};
    check.onchange=function(){
      if(check.checked){
        selected[row.id]=true;
        activateRow(row,tr);
      }else delete selected[row.id];
      cancelConfirmation();
      controls();
    };
    cell.appendChild(check);
    tr.appendChild(cell);
    displayColumns.forEach(function(column){
      var td=document.createElement('td'),text=row[column.key]||'';
      td.textContent=text;
      td.title=text&&column.key==='footprint_name'?text+'\n双击放置封装':text;
      td.dataset.field=column.key;
      tr.appendChild(td);
    });
    tr.onclick=function(){activateRow(row,tr);controls();};
    tr.ondblclick=function(event){
      var field=event.target.dataset.field;
      if(!field)return;
      activateRow(row,tr);
      place(field==='footprint_name'?'pcblib':'schlib');
    };
    tr.onkeydown=function(event){
      if(event.target!==tr||(event.key!=='Enter'&&event.keyCode!==13))return;
      event.preventDefault();
      activateRow(row,tr);
      place('schlib');
    };
    body.appendChild(tr);
  });
  $('downloaded-empty').hidden=!!rows.length;
  $('downloaded-empty').textContent=items.length?'没有匹配物料':'暂无物料';
  if(!resizeDrag)syncColumnWidths();
  controls();
}
function headings(){
  var header=$('downloaded-columns'),selectCell=document.createElement('th'),all=document.createElement('input');
  header.textContent='';
  $('downloaded-widths').textContent='';
  for(var i=0;i<=displayColumns.length;i++)$('downloaded-widths').appendChild(document.createElement('col'));
  all.id='downloaded-all';
  all.type='checkbox';
  all.setAttribute('aria-label','全选筛选结果');
  selectCell.appendChild(all);
  header.appendChild(selectCell);
  all.onchange=function(){
    var checked=this.checked;
    visible().forEach(function(row){if(checked)selected[row.id]=true;else delete selected[row.id];});
    render();
  };
  displayColumns.forEach(function(column,index){
    var th=document.createElement('th'),button=document.createElement('button'),label=document.createElement('span');
    var handle=document.createElement('span'),sorted=sortKey===column.key;
    th.dataset.column=column.key;
    th.scope='col';
    th.title=column.label+' · 拖动或按 Alt + 左右方向键调整列顺序';
    if(sorted)th.setAttribute('aria-sort',descending?'descending':'ascending');
    button.type='button';
    button.innerHTML='<svg class="column-grip" viewBox="0 0 12 16" aria-hidden="true" focusable="false"><circle cx="4" cy="4" r="1"/><circle cx="8" cy="4" r="1"/><circle cx="4" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="8" cy="12" r="1"/></svg>';
    label.textContent=column.label+(sorted?(descending?' ↓':' ↑'):'');
    button.appendChild(label);
    button.onclick=function(event){
      if(savingColumns||(event.detail&&suppressSort))return;
      if(sorted)descending=!descending;
      else{sortKey=column.key;descending=false;}
      headings();
      render();
      header.children[index+1].firstChild.focus();
    };
    button.onkeydown=function(event){
      var step=event.keyCode===37?-1:event.keyCode===39?1:0;
      var target=displayColumns[index+step];
      if(!event.altKey||!step||!target||$('library-columns').disabled)return;
      event.preventDefault();
      moveColumn(column.key,target.key,step>0,true);
    };
    handle.className='column-resize';
    handle.tabIndex=0;
    handle.title='拖动调整列宽，或按左右方向键';
    handle.setAttribute('role','separator');
    handle.setAttribute('aria-orientation','vertical');
    handle.setAttribute('aria-label','调整'+column.label+'列宽');
    handle.setAttribute('aria-valuemin',minColumnWidth);
    handle.setAttribute('aria-valuemax',maxColumnWidth);
    handle.onfocus=function(){handle.setAttribute('aria-valuenow',boundedWidth(th.getBoundingClientRect().width));};
    handle.onkeydown=function(event){
      if((event.keyCode!==37&&event.keyCode!==39)||$('library-columns').disabled)return;
      event.preventDefault();
      var width=boundedWidth(th.getBoundingClientRect().width+(event.keyCode===37?-8:8));
      saveColumnWidth(column.key,width,true);
    };
    th.appendChild(button);
    th.appendChild(handle);
    header.appendChild(th);
  });
}
function measuredWidths(){
  return Array.prototype.map.call($('downloaded-columns').children,function(th){return Math.round(th.getBoundingClientRect().width);});
}
function setTableWidths(widths){
  var table=$('downloaded-materials'),cols=$('downloaded-widths').children,total=0;
  widths.forEach(function(width,index){cols[index].style.width=width+'px';total+=width;});
  table.style.width=total+'px';
  table.classList.add('custom-widths');
}
function syncColumnWidths(){
  var table=$('downloaded-materials');
  table.classList.remove('custom-widths');
  table.style.width='';
  Array.prototype.forEach.call($('downloaded-widths').children,function(col){col.style.width='';});
  if(!displayColumns.some(function(column){return columnWidths[column.key];}))return;
  var widths=measuredWidths();
  displayColumns.forEach(function(column,index){widths[index+1]=columnWidths[column.key]||widths[index+1];});
  setTableWidths(widths);
}
function boundedWidth(width){return Math.max(minColumnWidth,Math.min(maxColumnWidth,Math.round(width)));}
function applyColumnLayout(layout){
  var keys=layout.columns;
  columnWidths=layout.widths;
  displayColumns=keys.map(function(key){return columns.filter(function(column){return column.key===key;})[0];});
  if(keys.indexOf(sortKey)<0){sortKey=keys[0];descending=false;}
  headings();
  render();
}
function saveColumnLayout(keys,widths){
  savingColumns=true;
  controls();
  return api('library_columns',{columns:keys,widths:widths}).then(applyColumnLayout).finally(function(){
    savingColumns=false;
    controls();
  });
}
function saveColumnWidth(key,width,focus){
  var widths=Object.assign({},columnWidths);
  widths[key]=width;
  saveColumnLayout(displayColumns.map(function(column){return column.key;}),widths).then(function(){
    if(focus)$('downloaded-columns').querySelector('[data-column="'+key+'"] .column-resize').focus();
  }).catch(function(error){
    syncColumnWidths();
    $('downloaded-message').textContent=error.message;
  });
}
function moveColumn(source,target,after,focus){
  var keys=displayColumns.map(function(column){return column.key;}),from=keys.indexOf(source);
  keys.splice(from,1);
  var to=keys.indexOf(target)+(after?1:0);
  if(to===from)return;
  keys.splice(to,0,source);
  saveColumnLayout(keys,columnWidths).then(function(){
    if(focus)$('downloaded-columns').children[to+1].firstChild.focus();
  }).catch(function(error){$('downloaded-message').textContent=error.message;});
}
function stopHeaderDrag(commit){
  if(resizeDrag){
    var resize=resizeDrag;
    resizeDrag=null;
    document.body.classList.remove('library-resizing');
    if(commit&&resize.widths[resize.index]!==resize.width)saveColumnWidth(resize.key,resize.widths[resize.index],false);
    else if(resize.changed)syncColumnWidths();
    return;
  }
  if(!headerDrag)return;
  var drag=headerDrag;
  headerDrag=null;
  if(!drag.moved)return;
  drag.source.classList.remove('column-dragging');
  if(drag.target)drag.target.classList.remove('column-drop-before','column-drop-after');
  document.body.classList.remove('library-reordering');
  if(commit&&drag.target&&!$('library-columns').disabled){
    moveColumn(drag.source.dataset.column,drag.target.dataset.column,drag.after,false);
  }
}
$('downloaded-columns').onmousedown=function(event){
  suppressSort=false;
  var source=event.target.closest('th[data-column]');
  if(event.button!==0||!source||$('library-columns').disabled)return;
  if(event.target.classList.contains('column-resize')){
    event.preventDefault();
    var widths=measuredWidths(),index=source.cellIndex;
    resizeDrag={key:source.dataset.column,x:event.clientX,index:index,width:widths[index],widths:widths};
    document.body.classList.add('library-resizing');
    return;
  }
  headerDrag={source:source,x:event.clientX,y:event.clientY,target:null,moved:false};
};
document.addEventListener('mousemove',function(event){
  if(resizeDrag){
    event.preventDefault();
    var resize=resizeDrag,width=boundedWidth(resize.width+event.clientX-resize.x);
    if(width!==resize.widths[resize.index]){
      resize.widths[resize.index]=width;
      resize.changed=true;
      setTableWidths(resize.widths);
      suppressSort=true;
    }
    return;
  }
  if(!headerDrag)return;
  var drag=headerDrag;
  if(!drag.moved&&Math.abs(event.clientX-drag.x)+Math.abs(event.clientY-drag.y)<6)return;
  event.preventDefault();
  if(!drag.moved){
    drag.moved=suppressSort=true;
    drag.source.classList.add('column-dragging');
    document.body.classList.add('library-reordering');
  }
  var table=$('downloaded-columns').closest('.downloaded-table'),bounds=table.getBoundingClientRect();
  if(event.clientX<bounds.left+30)table.scrollLeft-=18;
  else if(event.clientX>bounds.right-30)table.scrollLeft+=18;
  if(drag.target)drag.target.classList.remove('column-drop-before','column-drop-after');
  var hit=document.elementFromPoint(event.clientX,event.clientY),target=hit&&hit.closest('th[data-column]');
  drag.target=target!==drag.source?target:null;
  if(drag.target){
    var rect=target.getBoundingClientRect();
    drag.after=event.clientX>rect.left+rect.width/2;
    target.classList.add(drag.after?'column-drop-after':'column-drop-before');
  }
});
document.addEventListener('mouseup',function(){stopHeaderDrag(true);});
window.addEventListener('blur',function(){stopHeaderDrag(false);});

function columnOptions(shown){
  var list=$('library-column-options');
  list.textContent='';
  shown.concat(columns.filter(function(column){return shown.indexOf(column)<0;})).forEach(function(column){
    var label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';
    check.value=column.key;
    check.checked=shown.indexOf(column)>=0;
    label.appendChild(check);
    label.appendChild(document.createTextNode(column.label));
    list.appendChild(label);
  });
  $('library-column-error').hidden=true;
}
function closeColumnDialog(){
  $('library-columns-overlay').hidden=true;
  $('library-columns').focus();
}
$('library-columns').onclick=function(){
  resetWidths=false;
  columnOptions(displayColumns);
  $('library-columns-overlay').hidden=false;
  $('library-column-options').querySelector('input').focus();
};
$('library-columns-reset').onclick=function(){resetWidths=true;columnOptions(columns);};
$('library-columns-cancel').onclick=closeColumnDialog;
$('library-column-options').onchange=function(){$('library-column-error').hidden=true;};
$('library-columns-dialog').onsubmit=function(event){
  event.preventDefault();
  if(savingColumns)return;
  var keys=Array.prototype.map.call($('library-column-options').querySelectorAll('input:checked'),function(input){return input.value;});
  var errorBox=$('library-column-error');
  if(!keys.length){
    errorBox.textContent='请至少选择一列。';
    errorBox.hidden=false;
    return;
  }
  errorBox.hidden=true;
  var fields=this.querySelectorAll('input,button');
  Array.prototype.forEach.call(fields,function(field){field.disabled=true;});
  saveColumnLayout(keys,resetWidths?{}:columnWidths).then(closeColumnDialog).catch(function(error){
    errorBox.textContent=error.message;
    errorBox.hidden=false;
  }).then(function(){
    Array.prototype.forEach.call(fields,function(field){field.disabled=false;});
    if(!$('library-columns-overlay').hidden)$('library-columns-save').focus();
  });
};
document.addEventListener('keydown',function(event){
  if(event.keyCode===27&&(headerDrag||resizeDrag)){
    event.preventDefault();
    stopHeaderDrag(false);
  }
  if($('library-columns-overlay').hidden)return;
  if(event.keyCode===27&&!savingColumns){
    event.preventDefault();
    closeColumnDialog();
  }
  if(event.keyCode===9){
    var first=$('library-column-options').querySelector('input'),last=$('library-columns-save');
    if(savingColumns||(event.shiftKey&&document.activeElement===first)||(!event.shiftKey&&document.activeElement===last)){
      event.preventDefault();
      if(!savingColumns)(event.shiftKey?last:first).focus();
    }
  }
});
function load(message){return api('downloaded_libraries').then(function(result){items=result.items;selected={};active=null;$('downloaded-message').textContent=message||(result.warnings.length?'部分库未能读取：'+result.warnings.join('；'):'');render();});}
function refresh(showResult){
  busy=true;
  controls();
  $('downloaded-message').textContent='正在读取库…';
  return load('').then(function(){
    if(showResult&&!$('downloaded-message').textContent)$('downloaded-message').textContent='已刷新物料列表';
  }).catch(function(error){
    $('downloaded-message').textContent=error.message;
  }).then(function(){busy=false;controls();});
}
function match(ids,showResult){
  busy=matching=true;
  controls();
  $('downloaded-message').textContent='正在匹配立创料号…';
  function poll(id){
    return api('job',{id:id}).then(function(result){
      if(result.state==='done')return result.result;
      if(result.state==='error'||result.state==='cancelled')throw new Error(result.error||'匹配未完成');
      $('downloaded-message').textContent='正在匹配立创料号… '+(result.progress||0)+'%';
      return new Promise(function(resolve){setTimeout(resolve,350);}).then(function(){return poll(id);});
    });
  }
  return api('downloaded_libraries_match',ids&&ids.length?{ids:ids}:{}).then(function(job){
    return poll(job.id);
  }).then(function(result){
    return load(showResult?'已匹配 '+result.matched+' / '+result.count+' 项物料；未匹配字段留空。':'');
  }).catch(function(error){
    $('downloaded-message').textContent=error.message;
  }).then(function(){busy=matching=false;controls();});
}
function add(kind){if(busy||placing)return;busy=true;controls();$('downloaded-message').textContent='请选择已有库…';api('library',{field:kind==='schlib'?'symbol_library':'footprint_library',new:false}).then(function(result){if(result.state==='cancelled'){$('downloaded-message').textContent='';return;}return api('downloaded_libraries_add',{path:result.path}).then(function(){return load('');}).then(match);}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){busy=false;controls();});}
function place(target){if(busy||placing||!active)return;placing=true;controls();$('downloaded-message').textContent='正在准备 AD 放置…';api('downloaded_libraries_place',{id:active.id,target:target}).then(function(action){return new Promise(function(resolve,reject){var deadline=Date.now()+1805000;function poll(){api('placement_status',{id:action.id}).then(function(result){if(result.state==='done')resolve(result.message);else if(result.state==='error')reject(new Error(result.message||'AD 放置失败'));else if(Date.now()>deadline)reject(new Error('AD 放置请求超时'));else{$('downloaded-message').textContent=result.state==='dispatched'?'请在 AD 文档单击落点，按 Esc 结束放置。':'等待 AD 执行放置…';setTimeout(poll,500);}}).catch(reject);}poll();});}).then(function(message){$('downloaded-message').textContent=message;}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){placing=false;controls();});}
$('downloaded-refresh').onclick=function(){refresh(true);};$('library-match').onclick=function(){if(!busy&&!placing)match(Object.keys(selected),true);};$('downloaded-query').oninput=render;$('library-add-symbol').onclick=function(){add('schlib');};$('library-add-footprint').onclick=function(){add('pcblib');};$('library-place').onclick=function(){place('schlib');};
$('downloaded-delete').onclick=function(){$('downloaded-delete').hidden=true;$('downloaded-confirmation').hidden=false;$('downloaded-confirm-text').textContent='删除所选 '+Object.keys(selected).length+' 项物料及关联文件？共用资源保留。';$('downloaded-confirm').focus();};
$('downloaded-cancel').onclick=function(){cancelConfirmation();$('downloaded-delete').focus();};
$('downloaded-confirm').onclick=function(){if(busy)return;var ids=Object.keys(selected);busy=true;$('downloaded-confirm').disabled=true;$('downloaded-cancel').disabled=true;controls();api('downloaded_libraries_delete',{ids:ids}).then(function(result){var message='已删除 '+result.deleted.length+' 项物料';if(result.failed.length)message+='；'+result.failed.map(function(item){return item.names.join('、')+'：'+item.error;}).join('；');return load(message);}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){busy=false;cancelConfirmation();$('downloaded-confirm').disabled=false;$('downloaded-cancel').disabled=false;controls();$('downloaded-query').focus();});};
function linkControls(){var hasSymbol=active&&active.resources.some(function(item){return item.kind==='schlib';});$('library-link').disabled=busy||placing||!hasSymbol||!$('library-link-editor').hidden;Array.prototype.forEach.call($('library-link-editor').querySelectorAll('input,select,button'),function(control){control.disabled=busy||placing;});transformFields.forEach(function(id){$(id).disabled=busy||placing||!$('link-model').value||$('link-model').value==='none';});$('link-save').disabled=busy||placing||!$('link-footprint').value;if(window.iDesignSelectSync)window.iDesignSelectSync();}
function linkOptions(select,rows,empty){select.textContent='';if(empty!==null){var blank=document.createElement('option');blank.value='';blank.textContent=empty;select.appendChild(blank);}rows.forEach(function(row){var option=document.createElement('option');option.value=row.id;option.textContent=row.name+' — '+row.path.split(/[\\/]/).pop();select.appendChild(option);});}
function modelOptions(){linkOptions($('link-model'),linkResources.filter(function(item){return item.kind==='step';}),'使用封装原有 3D');var none=document.createElement('option');none.value='none';none.textContent='不使用 3D';$('link-model').appendChild(none);}
function selectSymbolLink(){var id=$('link-symbol').value,link=linkRow.links[id],symbol=linkResources.filter(function(item){return item.id===id;})[0];var footprint=linkResources.filter(function(item){return item.kind==='pcblib'&&symbol&&item.name===symbol.properties.Footprint;})[0];$('link-footprint').value=link?link.footprint_id:footprint?footprint.id:'';$('link-model').value=link?link.model_id:'';transformFields.forEach(function(field,index){$(field).value=link?link.transform[index]:0;});linkControls();iDesignAssociationPreview.load();}
$('library-link').onclick=function(){if(busy||placing||!active)return;linkRow=active;busy=true;controls();api('downloaded_libraries_resources').then(function(result){linkResources=result.items;linkOptions($('link-symbol'),linkRow.resources.filter(function(item){return item.kind==='schlib';}),null);linkOptions($('link-footprint'),linkResources.filter(function(item){return item.kind==='pcblib';}),'请选择封装');modelOptions();var linked=Object.keys(linkRow.links);if(linked.length)$('link-symbol').value=linked[linked.length-1];$('library-link-editor').hidden=false;document.body.classList.add('library-link-open');selectSymbolLink();}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){busy=false;controls();});};
$('link-symbol').onchange=selectSymbolLink;$('link-footprint').onchange=function(){linkControls();iDesignAssociationPreview.load();};$('link-model').onchange=function(){linkControls();iDesignAssociationPreview.load();};
$('link-cancel').onclick=function(){$('library-link-editor').hidden=true;document.body.classList.remove('library-link-open');linkRow=null;iDesignAssociationPreview.close();controls();};
$('link-browse-model').onclick=function(){if(busy||placing)return;busy=true;controls();api('library_model').then(function(result){if(result.state==='cancelled')return;var path=result.path;return api('downloaded_libraries_add',{path:path}).then(function(){return api('downloaded_libraries_resources');}).then(function(result){linkResources=result.items;modelOptions();var model=linkResources.filter(function(item){return item.kind==='step'&&item.path===path;})[0];$('link-model').value=model.id;iDesignAssociationPreview.load();});}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){busy=false;controls();});};
$('library-link-editor').onsubmit=function(event){event.preventDefault();if(busy||placing||!this.reportValidity())return;var request={symbol_id:$('link-symbol').value,footprint_id:$('link-footprint').value,model_id:$('link-model').value,transform:transformFields.map(function(id){return Number($(id).value);})};busy=true;controls();$('downloaded-message').textContent='正在保存关联…';api('downloaded_libraries_link',request).then(function(result){$('library-link-editor').hidden=true;document.body.classList.remove('library-link-open');linkRow=null;iDesignAssociationPreview.close();return load('关联已保存，后续放置使用此封装和 3D。'+result.warnings.join('；'));}).catch(function(error){$('downloaded-message').textContent=error.message;}).then(function(){busy=false;controls();});};
document.addEventListener('idesign-association-preview-change',linkControls);
headings();
busy=true;
controls();
var columnLoadError='';
api('library_columns').then(function(result){
  applyColumnLayout(result);
  columnsReady=true;
}).catch(function(error){
  columnLoadError='列设置读取失败：'+error.message;
}).then(refresh).then(function(){
  if(columnLoadError)$('downloaded-message').textContent=columnLoadError;
});
})();
