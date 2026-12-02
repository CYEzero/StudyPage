/* StudyMate 导出的离线页面 —— 最小宿主（reading-end 本体在 studymate-client.js 里，逐字）。 */
(function () {
  'use strict';

  var DATA = window.__STUDYMATE_EXPORT__ || {};
  var LIBRARY_ENDPOINT = "/api/studymate/library";
  var REFERENCE_ENDPOINT = "/api/studymate/reference";
  var ASSET_ENDPOINT = "/api/studymate/asset";
  var ATTEMPTS_ENDPOINT = "/api/studymate/attempts";

  /* 离线页面是**只读**的：这条话说一次，两处写入口（作答、资料）都照它回。 */
  var READ_ONLY = {
    error: 'read-only',
    message: '这是导出的离线页面，只能读：作答与资料都要回 DSH 的阅读端里写'
      + '（那里才会落进 attempts/ 与 reference/）。这次作答只留在当前这一屏。',
  };

  /* ① 冻结模块表（宿主的懒 CJS 模型）：vendor/ 下的第三方构建按名字登记，第一次取用才跑。
     执行时把 CommonJS 那四样（module / exports / require / process）递进去——**不是可选的**：
     那些构建顶上就向模块表要 react、并读 NODE_ENV，不传进去它们拿到的是 undefined
     （踩过：页面起来一半，报「Cannot set properties of undefined」）。
     这段注释刻意不写那两种调用的字面写法：泄漏守卫按原文扫（注释也算），
     注释里写出来会把自己扫红——要写就把规则改成先剥注释。 */
  var factories = Object.create(null);
  var modules = Object.create(null);
  window.__smDefine = function (name, factory) {
    if (typeof factory !== 'function') throw new Error('模块表里登记的必须是函数：' + name);
    factories[name] = factory;
  };
  window.__smRequire = function (name) {
    if (name in modules) return modules[name];
    if (!(name in factories)) {
      throw new Error('模块表里没有这个键：' + name + '（离线页面只备了阅读端真正要的那几个）');
    }
    // 局部变量刻意不叫 module / exports：泄漏守卫按原文扫，页面自己的代码里出现 CommonJS 那套
    // 名字就该被拦下（第三方构建里当然有，但那一段在 vendor 的包装壳里，按哈希核对）。
    var box = { exports: {} };
    factories[name](box, box.exports, window.__smRequire, { env: { NODE_ENV: 'production' } });
    modules[name] = box.exports;
    return modules[name];
  };

  /* ② 阅读端往这里登记工厂（宿主那边是 window.__ModuleLoader__.load）。 */
  window.__STUDYMATE_CLIENT__ = null;
  window.__ModuleLoader__ = {
    load: function (entry) { window.__STUDYMATE_CLIENT__ = entry; },
  };

  /* ②′ 公式资源的位置（#91）：阅读端默认去 Host 半的投送路由取（DSH 里那条
     /api/studymate/math/…），导出页没有 Host 半——与取图那条改写同一个口径，用一个全局把
     产物里的位置告诉它。css 给相对路径（相对 index.html，也就是产物根），字体随样式表自己
     的 URL 解析（url(fonts/…)），所以只需要这一个字段；js 给空串 = 引擎必须已经挂在
     window.katex 上（产物里那份走 vendor 包装壳登记进模块表，由 boot.js 取出来挂上）。
     #96：这次导出里没有数学式就是这一处的空串形态——为什么给空串、后果是什么，见
     hostScript 的文档注释（那是这条理由的落点）。 */
  window.__STUDYMATE_MATH__ = { css: "assets/katex/katex.min.css", js: '' };

  /* ③ fetch 应答：形状照 Host 半那几条路由（bin/dsh-plugin.ts 与各子系统自己的路由模块）。 */
  function json(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  function withoutQuery(url) {
    var text = String(url);
    var mark = text.indexOf('?');
    return mark < 0 ? text : text.slice(0, mark);
  }
  function queryOf(url) {
    var text = String(url);
    var mark = text.indexOf('?');
    return new URLSearchParams(mark < 0 ? '' : text.slice(mark + 1));
  }
  window.fetch = function (url, options) {
    var method = String((options && options.method) || 'GET').toUpperCase();
    var target = withoutQuery(url);
    if (target === LIBRARY_ENDPOINT) {
      if (!DATA.library) return Promise.resolve(json({ error: '导出数据没装进来（data.js 缺失或被改坏）' }, 500));
      return Promise.resolve(json(DATA.library));
    }
    if (target === REFERENCE_ENDPOINT) {
      if (method !== 'GET') return Promise.resolve(json(READ_ONLY, 403));
      var query = queryOf(url);
      var slug = query.get('subject') || '';
      var rel = query.get('path') || '';
      var forSubject = DATA.reference && DATA.reference[slug];
      var text = forSubject ? forSubject[rel] : undefined;
      if (typeof text !== 'string') {
        return Promise.resolve(json({ error: 'not-found', message: '导出时没有这一份资料（或者它不是文本）' }, 404));
      }
      return Promise.resolve(json({ text: text, entry: { path: rel } }));
    }
    if (target === ATTEMPTS_ENDPOINT) {
      // 作答是**写**：离线页面不落盘（也不假装落了）。这一屏照常判分，只是回不去。
      return Promise.resolve(json(READ_ONLY, 403));
    }
    return Promise.resolve(json({
      error: 'not-found',
      message: '离线页面只应答 library 与 reference 的读请求（写请求一律 403），收到的是：' + target,
    }, 404));
  };

  /* ④ 变更推送：离线页面是**导出那一刻的快照**，没有 Host 半可以推。
     真 EventSource 会去连 /plugins/studymate/events，在 file:// 下必然失败（控制台一条 CORS、
     一条失败请求，浏览器套件按问题计）。所以给一个「永远静默」的替身：不连、不重连、不报错。 */
  function SilentEventSource(url) {
    this.url = String(url);
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
  }
  SilentEventSource.prototype.close = function () { this.readyState = 2; };
  SilentEventSource.prototype.addEventListener = function () {};
  SilentEventSource.prototype.removeEventListener = function () {};
  SilentEventSource.CONNECTING = 0;
  SilentEventSource.OPEN = 1;
  SilentEventSource.CLOSED = 2;
  window.EventSource = SilentEventSource;

  /* ⑤ 取图地址改写：/api/studymate/asset?subject=X&path=Y → assets/X/Y。
     path 是阅读端 encodeURIComponent 过的整段相对路径，这里按段编回去（保留 '/' 分段）。 */
  function localAssetUrl(value) {
    if (typeof value !== 'string' || value.slice(0, ASSET_ENDPOINT.length + 1) !== ASSET_ENDPOINT + '?') return value;
    var query = new URLSearchParams(value.slice(ASSET_ENDPOINT.length + 1));
    var slug = query.get('subject') || '';
    var rel = query.get('path') || '';
    return 'assets/' + encodeURIComponent(slug) + '/'
      + rel.split('/').map(encodeURIComponent).join('/');
  }
  try {
    var descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (descriptor && typeof descriptor.set === 'function') {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: descriptor.enumerable,
        get: function () { return descriptor.get.call(this); },
        set: function (next) { descriptor.set.call(this, localAssetUrl(next)); },
      });
    }
  } catch (error) {
    /* 改不掉就按原地址走：图会缺，页面其余部分照常——比整个页面起不来好 */
  }
})();
