/* StudyMate 导出的离线页面 —— 挂载。座位表照宿主：阅读端只往 main 与 sidebar.panellist 登记。 */
(function () {
  'use strict';
  var host = document.getElementById('studymate-export');
  function fail(error) {
    if (!host) return;
    var box = document.createElement('div');
    box.className = 'smb-export-error';
    box.setAttribute('role', 'alert');
    box.textContent = '导出的页面没能起来：' + String((error && error.message) || error)
      + '。这份产物是自包含的，重新导一次通常就好；还不行就把这句话连同导出的目录一起报给维护者。';
    host.textContent = '';
    host.appendChild(box);
  }
  try {
    var React = window.__smRequire('react');
    var client = window.__smRequire('react-dom/client');
    /* 公式引擎（#91）：产物里那份 KaTeX 在 vendor 的包装壳里（守卫按哈希核对它是不是上游构建的
       逐字节拷贝）。DSH 那边是一个 classic script，UMD 自己会写上 window.katex；这里是懒登记的
       模块，得取一次才执行——判据因此是同一条：**阅读端只看 window.katex**。
       取不到就不挂（这次导出没带公式资源 / 壳坏了）：阅读端那边降级成可读的 TeX 原文。 */
    try { window.katex = window.__smRequire('katex'); } catch (error) { /* 没有就算了，别挡住页面 */ }
    var entry = window.__STUDYMATE_CLIENT__;
    if (!entry || typeof entry.factory !== 'function') {
      throw new Error('阅读端本体没有登记（studymate-client.js 没跑起来）');
    }
    var plugin = entry.factory(window.__smRequire);
    var seats = {};
    plugin.apply({
      slots: {
        inject: function (name, fn) { if (name === 'main') fn(); },
        register: function (seat, component) { seats[seat.name] = component; return function () {}; },
      },
    });
    if (!seats.main) throw new Error('阅读端没有往 main 座位登记');
    client.createRoot(host).render(React.createElement(seats.main));
    /* 渲染是异步排队的：等一拍看有没有东西挂上去。一整片空白比一句人话难查得多。 */
    window.setTimeout(function () {
      if (host && host.childNodes.length === 0) fail(new Error('两秒过去了页面还是空的'));
    }, 2000);
  } catch (error) {
    fail(error);
  }
})();
