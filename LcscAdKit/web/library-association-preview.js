(function(){
'use strict';
var $=function(id){return document.getElementById(id);},data=null,scene=null,frame=null,serial=0,timer=null;
var fields=['link-x','link-y','link-z','link-rx','link-ry','link-rz'];
var renderer=iDesignModelRenderer.create($('link-preview-canvas'),function(){return scene;},false,null,{yaw:.5,pitch:-.65});
function api(name,body){return fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(window.getKitToken?window.getKitToken():location.hash.slice(1).replace(/^manage&?/,''))},body:JSON.stringify(body)}).then(function(response){return response.json().then(function(value){if(!response.ok)throw new Error(value.error||'预览读取失败');return value;});});}
function rotate(point,angles){var x=point[0],y=point[1],z=point[2];[2,0,1].forEach(function(axis){var a=angles[axis]*Math.PI/180,c=Math.cos(a),s=Math.sin(a),v;if(axis===2){v=c*x-s*y;y=s*x+c*y;x=v;}else if(axis===0){v=c*y-s*z;z=s*y+c*z;y=v;}else{v=c*x+s*z;z=-s*x+c*z;x=v;}});return [x,y,z];}
function update(){
  if(!data)return;
  var vertices=[],faces=[],values=fields.map(function(id){return Number($(id).value);});
  if(!values.every(function(value){return isFinite(value);}))return;
  function append(mesh,transform){var base=vertices.length;mesh.vertices.forEach(function(point){var p=transform?rotate(point,transform.slice(3)):point.slice();if(transform)p=p.map(function(value,index){return value+transform[index];});vertices.push(p);});mesh.faces.forEach(function(face){faces.push({indices:face.indices.map(function(index){return index+base;}),color:face.color});});}
  if($('link-show-footprint').checked)append(data.footprint,null);
  if($('link-show-model').checked)data.models.forEach(function(model){append(model.mesh,model.transform||values);});
  if(!frame&&vertices.length){var low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];vertices.forEach(function(p){for(var i=0;i<3;i++){low[i]=Math.min(low[i],p[i]);high[i]=Math.max(high[i],p[i]);}});frame={center:low.map(function(value,index){return (value+high[index])/2;}),span:Math.max(high[0]-low[0],high[1]-low[1],high[2]-low[2],.01)};}
  if(frame&&!frame.radius)frame.radius=Math.hypot.apply(Math,vertices.reduce(function(size,p){for(var i=0;i<3;i++)size[i]=Math.max(size[i],Math.abs(p[i]-frame.center[i]));return size;},[0,0,0]))/frame.span;scene={vertices:vertices,faces:faces,frame:frame};$('link-preview-canvas').setAttribute('data-assembly-transform',JSON.stringify(values));$('link-preview-canvas').setAttribute('data-preview-models',String(data.models.length));$('link-preview-canvas').setAttribute('data-preview-state','ready');renderer.draw();document.dispatchEvent(new Event('idesign-association-preview-change'));
}
function load(){
  var id=++serial;data=null;scene=null;frame=null;renderer.draw();$('link-preview-canvas').setAttribute('data-preview-state','loading');document.dispatchEvent(new Event('idesign-association-preview-change'));
  var footprint=$('link-footprint').value,model=$('link-model').value;
  if(!footprint){$('link-preview-canvas').setAttribute('data-preview-state','empty');document.dispatchEvent(new Event('idesign-association-preview-change'));$('link-preview-status').textContent='请选择封装';return;}
  $('link-preview-status').textContent='正在读取封装和 STEP…';
  api('downloaded_libraries_link_preview',{footprint_id:footprint,model_id:model}).then(function(job){
    function poll(){if(id!==serial)return;api('job',{id:job.id}).then(function(result){if(id!==serial)return;if(result.state==='done'){data=result.result;update();renderer.reset();$('link-preview-status').textContent=data.warnings.length?data.warnings.join('；'):data.models.length?'拖动旋转 · 滚轮缩放 · 橙色焊盘为 1 脚':'此封装未选择 3D 模型';}else if(result.state==='error'||result.state==='cancelled')failed(new Error(result.error||'预览已取消'));else setTimeout(poll,250);}).catch(failed);}poll();
  }).catch(failed);
  function failed(error){if(id!==serial)return;$('link-preview-canvas').setAttribute('data-preview-state','error');document.dispatchEvent(new Event('idesign-association-preview-change'));$('link-preview-status').textContent=error.message;}
}
fields.forEach(function(id){$(id).addEventListener('input',function(){if(timer!==null)clearTimeout(timer);timer=setTimeout(function(){timer=null;update();},35);});});
$('link-view-iso').onclick=function(){renderer.setView(.5,-.65);};$('link-view-top').onclick=function(){renderer.setView(0,0);};$('link-view-front').onclick=function(){renderer.setView(0,Math.PI/2);};$('link-view-reset').onclick=function(){frame=null;update();renderer.reset();};$('link-show-model').onchange=update;$('link-show-footprint').onchange=update;
window.iDesignAssociationPreview={load:load,update:update,close:function(){serial++;data=null;scene=null;frame=null;renderer.draw();}};
})();
