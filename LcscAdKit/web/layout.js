/* 面板几何:数值与原版 layout.js 完全一致(仅去掉 filters/inspector 侧栏逻辑)。 */
(function () {
  var main=document.getElementById('cis-main')||document.querySelector('main:not(.library-content)'), workspace=document.querySelector('.workspace');
  var actions=document.querySelector('.action-bar'), footer=document.querySelector('footer');
  var preview=document.querySelector('.preview'), toolbar=document.querySelector('.results-toolbar');
  var pagination=document.querySelector('.pagination'), table=document.querySelector('.table-wrap');
  function px(node,values){Object.keys(values).forEach(function(key){node.style[key]=Math.round(values[key])+'px';});}
  function layout(){
    if (document.body.classList.contains('library-page')) return;
    if (!main || !workspace) return;
    var scale=window.iDesignLegacyScale?window.iDesignLegacyScale():1;
    var width=document.documentElement.clientWidth, height=document.documentElement.clientHeight;
    var shortPanel=height/scale<600, footerHeight=(shortPanel?30:34)*scale, actionHeight=(shortPanel?40:48)*scale;
    var logicalWidth=width/scale;
    document.body.classList.toggle('panel-compact',logicalWidth<720);
    document.body.classList.toggle('panel-small',logicalWidth<540);
    document.body.classList.toggle('panel-tiny',logicalWidth<420);
    document.body.classList.toggle('panel-short',shortPanel);
    px(footer,{height:footerHeight,bottom:0});px(actions,{height:actionHeight,bottom:footerHeight});
    var top=document.querySelector('.notice-strip').getBoundingClientRect().bottom;
    var available=Math.max(0,height-top-footerHeight-actionHeight);
    px(main,{top:top,height:available});
    px(workspace,{left:0,right:0,top:0,height:available});
    var head=(toolbar.querySelector('.generation-options')&&logicalWidth<420?70:40)*scale, pages=38*scale;
    var previewHeight=Math.min(260*scale,Math.max(142*scale,available*.43));
    previewHeight=Math.min(previewHeight,Math.max(124*scale,available-head-pages-(shortPanel?110:130)*scale));
    previewHeight=Math.min(previewHeight,Math.max(0,available-head-pages));
    px(toolbar,{height:head});px(preview,{height:previewHeight,bottom:0});
    px(pagination,{height:pages,bottom:previewHeight});
    px(table,{top:head,height:Math.max(0,available-head-pages-previewHeight)});
    var heading=(preview.getAttribute('data-units')==='multiple'?60:34)*scale;
    Array.prototype.forEach.call(preview.querySelectorAll('.preview-heading'),function(n){px(n,{height:heading,minHeight:heading});});
    Array.prototype.forEach.call(preview.querySelectorAll('.canvas-wrap'),function(n){px(n,{top:heading});});
    px(document.getElementById('log-panel'),{bottom:footerHeight+actionHeight,height:Math.min(230*scale,available)});
    var logActions=document.querySelector('.log-actions');
    px(logActions,{top:10*scale,left:12*scale,right:12*scale,height:32*scale});
    ['log-copy','log-close'].forEach(function(id){px(document.getElementById(id),{width:88*scale,height:32*scale});});
    px(document.getElementById('logs'),{top:50*scale,left:12*scale,right:12*scale,bottom:10*scale});
    // 确定尺寸后重绘,兼容无 ResizeObserver 的旧宿主。
    if(window.iDesignPreview&&iDesignPreview.resize)iDesignPreview.resize();
  }
  window.iDesignLayout=layout;
  window.addEventListener('resize',layout);
  layout();window.setTimeout(layout,250);window.setTimeout(layout,1000);
})();
