(function () {
  'use strict';

  function switchTab(target) {
    var isManage = (target === 'manage' || target === '/library-manage.html' || target === 'library-manage.html');

    var cisMain = document.getElementById('cis-main');
    var searchForm = document.getElementById('search-form');
    var noticeStrip = document.querySelector('.notice-strip');
    var actionBar = document.querySelector('.action-bar');
    var footer = document.querySelector('footer');
    var headerActions = document.querySelector('.header-actions');
    var managePanel = document.getElementById('library-manage-panel');

    if (!managePanel) return;

    if (isManage) {
      if (cisMain) cisMain.style.display = 'none';
      if (searchForm) searchForm.style.display = 'none';
      if (noticeStrip) noticeStrip.style.display = 'none';
      if (actionBar) actionBar.style.display = 'none';
      if (footer) footer.style.display = 'none';
      if (headerActions) headerActions.style.display = 'none';
      managePanel.style.display = 'flex';
      document.body.classList.add('library-page');

      var caption = document.querySelector('.brand-caption');
      if (caption) caption.textContent = 'Library Manage';

      if (location.hash.indexOf('manage') < 0) {
        var newHash = '#manage&' + location.hash.slice(1);
        try { history.replaceState(null, '', newHash); } catch (e) { location.hash = newHash; }
      }
    } else {
      if (cisMain) cisMain.style.display = '';
      if (searchForm) searchForm.style.display = '';
      if (noticeStrip) noticeStrip.style.display = '';
      if (actionBar) actionBar.style.display = '';
      if (footer) footer.style.display = '';
      if (headerActions) headerActions.style.display = '';
      managePanel.style.display = 'none';
      document.body.classList.remove('library-page');

      var caption = document.querySelector('.brand-caption');
      if (caption) caption.textContent = '立创选料';

      if (location.hash.indexOf('manage') >= 0) {
        var cleanHash = '#' + location.hash.slice(1).replace(/^manage&?/, '');
        try { history.replaceState(null, '', cleanHash); } catch (e) { location.hash = cleanHash; }
      }

      if (typeof window.iDesignLayout === 'function') {
        window.iDesignLayout();
      }
      if (window.iDesignPreview && typeof window.iDesignPreview.resize === 'function') {
        window.iDesignPreview.resize();
      }
    }

    var tabs = document.querySelectorAll('.library-tabs a');
    for (var i = 0; i < tabs.length; i++) {
      var link = tabs[i];
      var page = link.getAttribute('data-page');
      var active = isManage
        ? (page === '/library-manage.html' || page === 'library-manage.html')
        : (page === '/' || page === '/index.html' || page === 'index.html');
      if (active) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  window.iDesignSwitchTab = switchTab;

  var tabs = document.querySelectorAll('.library-tabs a');
  for (var i = 0; i < tabs.length; i++) {
    (function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        var page = link.getAttribute('data-page');
        switchTab(page === '/library-manage.html' || page === 'library-manage.html' ? 'manage' : 'cis');
      });
    })(tabs[i]);
  }

  if (location.hash.indexOf('manage') >= 0) {
    switchTab('manage');
  }
})();
