import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const code = await readFile(join(__dirname, '..', 'lib', 'client.js'), 'utf8');

const KEY_A = 'k_' + 'a'.repeat(24);
const KEY_B = 'k_' + 'b'.repeat(24);

function collectNodes(node, predicate, out = []) {
  if (!node || typeof node === 'string') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  collectNodes(node.children, predicate, out);
  return out;
}

function makeView(overrides = {}, prefsOverrides = {}) {
  const prefs = {
    schemaVersion: 1,
    timeRange: { mode: 'all', start: null, end: null },
    models: { mode: 'all', selected: [] },
    apiKeys: { mode: 'all', selected: [] },
    tokenMode: 'single',
    tokenKinds: ['total'],
    unit: 'raw',
    averageBasis: 'activeDay',
    ...prefsOverrides,
  };
  const snapshot = {
    schemaVersion: 1,
    updatedAt: '2026-03-15T04:00:00.000Z',
    lastSuccessfulSyncAt: '2026-03-15T04:00:00.000Z',
    lastAttempt: {
      at: '2026-03-15T04:00:00.000Z', outcome: 'ok', code: 'OK', message: '',
      failedWindows: 0, successfulWindows: 1, totalWindows: 1,
    },
    timezoneOffsetSeconds: 28800,
    coverage: { earliest: '2026-03-01', latest: '2026-03-03' },
    hasSynced: true,
    keys: [
      { keyScope: KEY_A, label: '生产环境', maskedHint: '…a1b2', firstSeenAt: 'x', lastSeenAt: 'y', statusNote: 'active' },
      { keyScope: KEY_B, label: '测试', maskedHint: '', firstSeenAt: 'x', lastSeenAt: 'y', statusNote: 'historical' },
    ],
    facts: [
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheHit', v: 100 },
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheMiss', v: 200 },
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 300 },
      { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, k: 'cacheMiss', v: 10 },
      { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, k: 'output', v: 20 },
      { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, k: 'cacheHit', v: 50 },
      { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 50 },
    ],
    requests: [
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, r: 1 },
      { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, r: 1 },
      { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, r: 2 },
    ],
  };
  return {
    storage: { status: 'ok', mode: 'default', path: 'C:\\Users\\test\\AppData\\Local\\dsh-token-statistics', defaultPath: 'C:\\Users\\test\\AppData\\Local\\dsh-token-statistics' },
    snapshot,
    preferences: prefs,
    sync: { phase: 'idle', completed: 0, total: 0, startedAt: null, range: null, current: null, message: null },
    ...overrides,
  };
}

function makeLongView() {
  const view = makeView({}, {
    ...makeView({}, {}).preferences,
    unit: 'million',
    trendChartMode: 'single',
    trendCharts: ['stackedCost'],
    trendChart: 'stackedCost',
  });
  const facts = [];
  const requests = [];
  const costs = [];
  const models = [
    ['deepseek-chat', 0.5, KEY_A],
    ['deepseek-reasoner', 0.3, KEY_B],
    ['deepseek-coder', 0.15, KEY_A],
    ['deepseek-vl', 0.05, KEY_A],
  ];
  for (let day = 1; day <= 30; day += 1) {
    const d = `2026-03-${String(day).padStart(2, '0')}`;
    const wave = 0.72 + ((day * 7) % 11) / 18;
    models.forEach(([m, share, a], mi) => {
      const boost = mi === day % models.length ? 1.35 : 1;
      const total = Math.round(2_400_000 * wave * share * boost);
      const hit = Math.round(total * (0.45 + ((day + mi * 2) % 5) * 0.06));
      const miss = Math.round(total * 0.32);
      const output = Math.max(1, total - hit - miss);
      facts.push({ d, m, a, k: 'cacheHit', v: hit });
      facts.push({ d, m, a, k: 'cacheMiss', v: miss });
      facts.push({ d, m, a, k: 'output', v: output });
      requests.push({ d, m, a, r: Math.max(1, Math.round(total / 260000)) });
      costs.push({ d, m, a, c: 'CNY', v: (0.12 + 0.03 * (day % 7) + 0.01 * mi).toFixed(2) });
    });
  }
  view.snapshot = {
    ...view.snapshot,
    coverage: { earliest: '2026-03-01', latest: '2026-03-30' },
    facts,
    requests,
    costs,
  };
  return view;
}

class HookRuntime {
  constructor(fetchImpl) {
    this.fetchImpl = fetchImpl;
    this.hooks = new Map();
    this.effects = new Map();
    this.pendingEffects = [];
    this.elements = new Map();
    this.resizeObservers = [];
    this.dirty = false;
    this.path = 'root';
    this.idx = 0;
    this.tree = null;
    this.cleaned = false;
    this.react = {
      createElement: (type, props, ...children) => {
        const next = { ...(props || {}) };
        if (children.length) next.children = children.length === 1 ? children[0] : children;
        else if (!('children' in next)) next.children = undefined;
        return { type, props: next };
      },
      Component: class Component {},
      useState: init => {
        const key = `${this.path}#${this.idx++}`;
        if (!this.hooks.has(key)) this.hooks.set(key, typeof init === 'function' ? init() : init);
        const set = value => {
          const current = this.hooks.get(key);
          const next = typeof value === 'function' ? value(current) : value;
          if (!Object.is(next, current)) {
            this.hooks.set(key, next);
            this.dirty = true;
          }
        };
        return [this.hooks.get(key), set];
      },
      useRef: init => {
        const key = `${this.path}@r${this.idx++}`;
        if (!this.hooks.has(key)) this.hooks.set(key, { current: init });
        return this.hooks.get(key);
      },
      useEffect: (fn, deps) => {
        const key = `${this.path}@e${this.idx++}`;
        this.pendingEffects.push({ key, fn, deps });
      },
      useMemo: fn => fn(),
      useCallback: fn => fn,
    };
  }

  async load() {
    let spec = null;
    const runtime = this;
    class FakeResizeObserver {
      constructor(callback) {
        this.callback = callback;
        this.element = null;
        runtime.resizeObservers.push(this);
      }
      observe(element) { this.element = element; }
      disconnect() { this.element = null; }
      trigger() { this.callback(); }
    }
    const sandbox = {
      window: { __ModuleLoader__: { load(s) { spec = s; } } },
      document: undefined,
      ResizeObserver: FakeResizeObserver,
      fetch: this.fetchImpl,
      console, setTimeout, clearTimeout, setInterval, clearInterval,
      URL, Date, Math, JSON, Set, Map, Promise, Object, Array, Number, String, Boolean, Error, Intl, Symbol,
    };
    vm.runInNewContext(code, sandbox, { filename: 'client.js' });
    this.spec = spec;
    const module = { exports: {} };
    this.exports = spec.factory(name => {
      if (name === 'react') return this.react;
      throw new Error(`unexpected require ${name}`);
    });
    return this;
  }

  renderNode(node, path) {
    if (node === null || node === undefined || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((child, i) => this.renderNode(child, `${path}[${i}]`));
    if (typeof node.type === 'string') {
      const rendered = {
        type: node.type,
        props: node.props,
        children: this.renderNode(node.props.children, `${path}/${node.type}`),
      };
      const ref = node.props && node.props.ref;
      if (ref && typeof ref === 'object') {
        let element = this.elements.get(path);
        if (!element) {
          element = {
            clientWidth: 900,
            listeners: new Map(),
            getBoundingClientRect() {
              return { left: 0, top: 0, width: this.clientWidth, height: 188 };
            },
            addEventListener(type, listener, options) {
              const list = this.listeners.get(type) || [];
              list.push({ listener, options });
              this.listeners.set(type, list);
            },
            removeEventListener(type, listener) {
              const list = this.listeners.get(type) || [];
              this.listeners.set(type, list.filter(entry => entry.listener !== listener));
            },
            dispatch(type, event) {
              for (const entry of [...(this.listeners.get(type) || [])]) entry.listener(event);
            },
          };
          this.elements.set(path, element);
        }
        ref.current = element;
      }
      return rendered;
    }
    if (typeof node.type === 'function') {
      const savedPath = this.path;
      const savedIdx = this.idx;
      this.path = `${path}/${node.type.name || 'anonymous'}`;
      this.idx = 0;
      const output = node.type({ ...node.props, children: node.props.children });
      const rendered = this.renderNode(output, this.path);
      this.path = savedPath;
      this.idx = savedIdx;
      return rendered;
    }
    throw new Error(`unsupported node type: ${String(node.type)}`);
  }

  commitEffects() {
    for (const pending of this.pendingEffects) {
      const prev = this.effects.get(pending.key);
      const depsChanged = !prev || !pending.deps || !prev.deps
        || pending.deps.length !== prev.deps.length
        || pending.deps.some((v, i) => !Object.is(v, prev.deps[i]));
      if (!depsChanged) continue;
      if (prev && typeof prev.cleanup === 'function') prev.cleanup();
      const cleanup = pending.fn();
      this.effects.set(pending.key, { deps: pending.deps, cleanup });
    }
  }

  render() {
    let loops = 0;
    do {
      this.dirty = false;
      this.pendingEffects = [];
      this.path = 'root';
      this.idx = 0;
      const page = this.exports.__test.TokenStatisticsPage;
      const output = page({ t: key => (key === 'title' ? 'Token 统计' : key) });
      this.tree = this.renderNode(output, 'root');
      this.commitEffects();
      loops += 1;
    } while (this.dirty && loops < 30);
    if (loops >= 30) throw new Error('render loop did not settle');
  }

  async flush(ms = 20) {
    await new Promise(resolve => setTimeout(resolve, ms));
    if (this.dirty) this.render();
    await Promise.resolve();
    if (this.dirty) this.render();
    return this.tree;
  }

  text() {
    const collect = node => {
      if (node === null || node === undefined) return '';
      if (typeof node === 'string') return node;
      if (Array.isArray(node)) return node.map(collect).join('');
      return collect(node.children);
    };
    return collect(this.tree);
  }

  find(predicate) {
    const visit = node => {
      if (!node) return null;
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      }
      if (typeof node === 'string') return null;
      if (predicate(node)) return node;
      return visit(node.children);
    };
    return visit(this.tree);
  }

  clickButton(text) {
    const button = this.find(node => node.type === 'button' && this.textOf(node).includes(text));
    assert.ok(button, `button not found: ${text}`);
    assert.equal(typeof button.props.onClick, 'function');
    const result = button.props.onClick({ preventDefault() {}, stopPropagation() {}, target: {} });
    this.render();
    return result;
  }

  textOf(node) {
    if (node === null || node === undefined) return '';
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(n => this.textOf(n)).join('');
    return this.textOf(node.children);
  }

  unmount() {
    if (this.cleaned) return;
    this.cleaned = true;
    for (const effect of this.effects.values()) {
      if (typeof effect.cleanup === 'function') effect.cleanup();
    }
  }
}

function makeFetch(view, responses = {}) {
  return async (url, init) => {
    const path = new URL(String(url), 'http://localhost').pathname;
    if (path.endsWith('/preferences') && init?.method === 'POST') {
      return new Response(JSON.stringify({ ok: true, data: JSON.parse(init.body) }), { status: 200 });
    }
    if (responses[path]) return responses[path](init);
    if (path.endsWith('/snapshot')) {
      return new Response(JSON.stringify({ ok: true, data: view }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'not found' } }), { status: 404 });
  };
}

test('页面渲染：有数据时展示主卡、拆分、趋势、明细和保存位置', async () => {
  const view = makeView();
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const text = runtime.text();
  assert.ok(text.includes('Token 统计'));
  assert.ok(text.includes('立即同步'));
  assert.ok(text.includes('730'), '总 Token 应显示为 730');
  assert.ok(text.includes('按模型'));
  assert.ok(text.includes('按 API Key'));
  assert.ok(text.includes('每日趋势'));
  assert.ok(text.includes('2026-03-01 至 2026-03-03 · 3 天'));
  assert.ok(text.includes('Ctrl + 滚轮缩放'));
  assert.ok(!text.includes('重置缩放'));
  assert.ok(text.includes('明细'));
  assert.ok(text.includes('更改保存位置'));
  assert.ok(text.includes('最近完整同步'));
  assert.ok(text.includes('DeepSeek 开放平台官方 API 用量'));
  assert.ok(!text.includes('不读取 DSH 会话'));
  assert.ok(text.includes('总花费'));
  assert.ok(text.includes('暂无费用数据'), '无费用数据时明确提示而不显示虚假 0');
  assert.ok(!text.includes('统计口径'));
  assert.ok(!text.includes('口径说明'));

  // 默认选中全部 Token 类型：每日趋势应按缓存命中 / 缓存未命中 / 输出分色堆叠。
  const trendFills = new Set(collectNodes(runtime.tree, n => n.type === 'rect').map(n => n.props.fill));
  assert.ok(trendFills.has('var(--ts-c-hit)'), '趋势图应包含缓存命中颜色');
  assert.ok(trendFills.has('var(--ts-c-miss)'), '趋势图应包含缓存未命中颜色');
  assert.ok(trendFills.has('var(--ts-c-out)'), '趋势图应包含输出颜色');
  const legendDots = collectNodes(runtime.tree, n => n.props && n.props.className === 'dshTokenStatsLegendDot');
  assert.deepEqual(legendDots.map(n => n.props.style.background), ['var(--ts-c-hit)', 'var(--ts-c-miss)', 'var(--ts-c-out)']);

  // 切换到按 API Key 拆分后能看到已脱敏的 Key 名称。
  runtime.clickButton('按 API Key');
  assert.ok(runtime.text().includes('生产环境'));
  runtime.clickButton('按模型');

  // 打开模型筛选并选择单个模型：主卡计算为 700。
  runtime.clickButton('全部模型');
  const menuText = runtime.text();
  assert.ok(menuText.includes('全部模型'));
  assert.ok(menuText.includes('deepseek-reasoner'));
  const optionButton = runtime.find(node => node.type === 'button' && runtime.textOf(node) === 'deepseek-chat');
  assert.ok(optionButton, 'model option should exist');
  optionButton.props.onClick({ preventDefault() {}, stopPropagation() {}, target: {} });
  runtime.render();
  const filteredText = runtime.text();
  assert.ok(filteredText.includes('700'), '单模型筛选后应显示 700');
  runtime.unmount();
});

test('趋势图交互：自适应容器宽度，Ctrl+滚轮缩放日期范围并可重置', async () => {
  const runtime = await new HookRuntime(makeFetch(makeView())).load();
  runtime.render();
  await runtime.flush();

  let text = runtime.text();
  assert.ok(text.includes('2026-03-01 至 2026-03-03 · 3 天'));
  assert.ok(text.includes('Ctrl + 滚轮缩放'));
  assert.ok(!text.includes('重置缩放'));
  let svg = runtime.find(node => node.type === 'svg' && node.props && node.props.className === 'dshTokenStatsChart');
  assert.equal(svg.props.viewBox, '0 0 900 208', '趋势图应使用实测容器宽度');
  assert.ok(runtime.exports.__test.CSS.includes('width: 100%; height: auto;'), '趋势图应以 CSS 宽度自适应');

  const wrap = runtime.find(node => node.props && typeof node.props.className === 'string' && node.props.className.includes('dshTokenStatsChartWrap') && node.props.ref);
  const element = wrap.props.ref.current;
  assert.ok(element, '图表容器应绑定 ref');
  const wheelListeners = element.listeners.get('wheel') || [];
  assert.equal(wheelListeners.length, 1);
  assert.equal(wheelListeners[0].options.passive, false, 'wheel 监听需为非 passive 才能阻止浏览器缩放');

  // 容器变窄后，ResizeObserver 触发重绘并更新 viewBox 宽度。
  element.clientWidth = 640;
  runtime.resizeObservers.at(-1).trigger();
  await runtime.flush();
  svg = runtime.find(node => node.type === 'svg' && node.props && node.props.className === 'dshTokenStatsChart');
  assert.equal(svg.props.viewBox, '0 0 640 208');

  let prevented = 0;
  let stopped = 0;
  const wheel = (deltaY, ctrlKey = true, clientX = 640) => {
    element.dispatch('wheel', {
      ctrlKey, deltaY, deltaMode: 0, clientX,
      preventDefault() { prevented += 1; },
      stopPropagation() { stopped += 1; },
    });
    runtime.render();
  };

  // 未按 Ctrl 的普通滚轮不改变图表日期范围。
  wheel(-100, false, 320);
  assert.equal(prevented, 0);
  assert.ok(runtime.text().includes('2026-03-01 至 2026-03-03 · 3 天'));

  // Ctrl + 滚轮上滑（deltaY < 0）放大：日期范围收窄到鼠标所在侧。
  wheel(-100, true, 640);
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);
  text = runtime.text();
  assert.ok(text.includes('2026-03-02 至 2026-03-03 · 2 天'), '放大后应只显示 2 天并更新日期区间');
  assert.ok(text.includes('重置缩放'));
  svg = runtime.find(node => node.type === 'svg' && node.props && node.props.className === 'dshTokenStatsChart');
  const axisLabels = collectNodes(svg, node => node.type === 'text' && /^\d{2}-\d{2}$/.test(runtime.textOf(node)))
    .map(node => runtime.textOf(node));
  assert.deepEqual(axisLabels, ['03-02', '03-03'], '横轴日期应随缩放同步改变');

  // Ctrl + 滚轮下滑（deltaY > 0）缩小：恢复完整日期范围。
  wheel(100, true, 640);
  text = runtime.text();
  assert.ok(text.includes('2026-03-01 至 2026-03-03 · 3 天'));
  assert.ok(!text.includes('重置缩放'));

  // 放大后点击重置缩放恢复正常范围。
  wheel(-100, true, 640);
  assert.ok(runtime.text().includes('重置缩放'));
  runtime.clickButton('重置缩放');
  text = runtime.text();
  assert.ok(text.includes('2026-03-01 至 2026-03-03 · 3 天'));
  assert.ok(!text.includes('重置缩放'));
  runtime.unmount();
});

test('布局与趋势图：选项固定在右侧一列，支持折线、小多图、日历和堆叠柱花费', async () => {
  const view = makeView();
  view.snapshot.costs = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
    { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, c: 'CNY', v: '0.35' },
    { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '0.7' },
  ];
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();

  const css = runtime.exports.__test.CSS;
  assert.ok(css.includes('.dshTokenStatsWorkspace'), '应有左右两列布局');
  assert.ok(css.includes('grid-template-columns: minmax(0, 1fr) 258px'), '主内容在左、选项在右');
  assert.ok(css.includes('.dshTokenStatsSideSticky {') && css.includes('position: sticky;'), '选项列应固定跟随视口');
  assert.ok(css.includes('.dshTokenStatsSideScroll {') && css.includes('.dshTokenStatsFilterDrawerLayer {'), '筛选区应置顶且筛选面板应为独立浮层');
  const workspace = runtime.find(n => n.props && n.props.className === 'dshTokenStatsWorkspace');
  assert.ok(workspace, '页面应包在左右布局中');
  const sideCol = runtime.find(n => n.props && n.props.className === 'dshTokenStatsSideCol');
  assert.ok(sideCol && runtime.textOf(sideCol).includes('选项'), '右侧应显示选项列');
  assert.ok(runtime.textOf(sideCol).includes('趋势图类型'), '趋势图类型切换放在右侧选项列');
  assert.ok(['多系列折线', '小多图分面', '堆叠柱 + 花费', '日历热力图'].every(label => runtime.textOf(sideCol).includes(label)));

  // 右侧栏顺序：五个筛选置顶，趋势图列表在其下方独立滚动；打开筛选器时浮层仍在筛选区内。
  const sideSticky = runtime.find(n => n.props && n.props.className === 'dshTokenStatsSideSticky');
  const sideParts = collectNodes(sideSticky, n => n.props && ['dshTokenStatsFilters', 'dshTokenStatsSideScroll'].includes(n.props.className));
  assert.deepEqual(sideParts.map(n => n.props.className), ['dshTokenStatsFilters', 'dshTokenStatsSideScroll'], '筛选应排在趋势图选项之前');
  ['时间', '模型', 'API Key', 'Token 类型', '展示'].forEach(label => {
    assert.ok(runtime.textOf(sideParts[0]).includes(label), `顶部筛选区应包含${label}`);
  });
  assert.ok(runtime.textOf(sideParts[1]).includes('趋势图类型'), '趋势图类型列表位于筛选下方的独立滚动区');
  runtime.clickButton('时间');
  const layer = runtime.find(n => n.props && n.props.className === 'dshTokenStatsFilterDrawerLayer');
  assert.ok(layer && runtime.textOf(layer).includes('时间范围'), '打开筛选后选项面板应位于浮层内');
  assert.ok(collectNodes(sideParts[0], n => n.props && n.props.className === 'dshTokenStatsFilterDrawerLayer').length === 1, '筛选浮层应跟随置顶筛选区而非滚动列表');
  runtime.clickButton('时间');

  // 默认堆叠柱 + 花费折线：应显示花费图例和折线。
  assert.ok(runtime.text().includes('每日花费（CNY）'));
  assert.ok(collectNodes(runtime.tree, n => n.type === 'path' && n.props.stroke === 'var(--ts-c-cost)').length > 0);

  runtime.clickButton('多系列折线');
  let svg = runtime.find(n => n.type === 'svg' && n.props && String(n.props['aria-label'] || '').includes('多系列折线图'));
  assert.ok(svg, '切换到多系列折线应重绘图表');
  assert.equal(svg.props.viewBox, '0 0 900 208');

  runtime.clickButton('小多图分面');
  svg = runtime.find(n => n.type === 'svg' && n.props && String(n.props['aria-label'] || '').includes('小多图分面'));
  assert.ok(svg, '切换到小多图分面应重绘图表');
  assert.ok(Number(svg.props.viewBox.split(' ')[3]) > 208, '小多图高度应容纳总量与分面');
  const svgText = runtime.textOf(svg);
  assert.ok(svgText.includes('总量') && svgText.includes('缓存命中') && svgText.includes('输出'));

  runtime.clickButton('日历热力图');
  assert.ok(runtime.find(n => n.props && n.props.className === 'dshTokenStatsCalendar'), '应显示日历热力图');
  const detail = runtime.find(n => n.props && n.props.className === 'dshTokenStatsCalendarDetail');
  assert.ok(detail && runtime.textOf(detail).includes('2026-03-03'), '默认选中最新有用量的日期');
  const dayCell = runtime.find(n => n.type === 'button'
    && n.props && String(n.props.className || '').includes('dshTokenStatsHeatCell')
    && runtime.textOf(n) === '2');
  assert.ok(dayCell, '应能点击日历日期');
  dayCell.props.onClick();
  runtime.render();
  const detailAfter = runtime.find(n => n.props && n.props.className === 'dshTokenStatsCalendarDetail');
  assert.ok(runtime.textOf(detailAfter).includes('2026-03-02'), '点击日期应更新当日详情');
  assert.ok(runtime.find(n => n.props && n.props.className === 'dshTokenStatsChartWrap'), '日历图仍保留缩放容器');

  runtime.clickButton('堆叠柱 + 花费');
  assert.ok(runtime.find(n => n.type === 'svg' && n.props && String(n.props['aria-label'] || '').includes('堆叠柱状图')));
  runtime.unmount();
});

test('趋势图单图/多图：可在右侧多选、并排展示、取消选择与切回单图', async () => {
  const runtime = await new HookRuntime(makeFetch(makeLongView())).load();
  runtime.render();
  await runtime.flush();
  const sideCol = runtime.find(n => n.props && n.props.className === 'dshTokenStatsSideCol');
  assert.ok(runtime.textOf(sideCol).includes('单图') && runtime.textOf(sideCol).includes('多图'));
  assert.ok(runtime.textOf(sideCol).includes('气泡散点'));
  assert.ok(runtime.textOf(sideCol).includes('径向月历'));
  assert.ok(!runtime.textOf(sideCol).includes('瀑布图'), '未纳入方案 16');

  runtime.clickButton('多图');
  assert.ok(runtime.text().includes('可多选，已选 1 种'));
  runtime.clickButton('气泡散点');
  runtime.clickButton('模型 × 日期热力');
  let blocks = collectNodes(runtime.tree, n => n.props && n.props['data-chart-kind']);
  assert.deepEqual(blocks.map(n => n.props['data-chart-kind']), ['stackedCost', 'bubbleScatter', 'modelDateHeatmap']);
  assert.ok(runtime.text().includes('3 张图'));
  assert.ok(runtime.text().includes('3 / 3'));

  // 再点一次取消该图；只剩一张时不允许取消唯一图表。
  runtime.clickButton('气泡散点');
  blocks = collectNodes(runtime.tree, n => n.props && n.props['data-chart-kind']);
  assert.deepEqual(blocks.map(n => n.props['data-chart-kind']), ['stackedCost', 'modelDateHeatmap']);
  runtime.clickButton('模型 × 日期热力');
  runtime.clickButton('堆叠柱 + 花费');
  blocks = collectNodes(runtime.tree, n => n.props && n.props['data-chart-kind']);
  assert.deepEqual(blocks.map(n => n.props['data-chart-kind']), ['stackedCost']);
  assert.ok(runtime.text().includes('已选 1 种'));

  runtime.clickButton('单图');
  runtime.clickButton('周环比哑铃');
  blocks = collectNodes(runtime.tree, n => n.props && n.props['data-chart-kind']);
  assert.deepEqual(blocks.map(n => n.props['data-chart-kind']), ['weekDumbbell']);
  runtime.unmount();
});

test('新增 9 种图型：均能在真实结构数据下渲染，气泡图例随宽度自适应', async () => {
  const kinds = [
    'bubbleScatter', 'modelDateHeatmap', 'weekdayDistribution', 'weekDumbbell',
    'mirroredBars', 'cumulativeIncrement', 'modelRankBump', 'volatilityBand', 'radialCalendar',
  ];
  for (const kind of kinds) {
    const view = makeLongView();
    view.preferences = { ...view.preferences, trendChartMode: 'single', trendCharts: [kind], trendChart: kind };
    const runtime = await new HookRuntime(makeFetch(view)).load();
    runtime.render();
    await runtime.flush();
    const block = runtime.find(n => n.props && n.props['data-chart-kind'] === kind);
    assert.ok(block, `${kind} 应渲染图表块`);
    const svgs = collectNodes(block, n => n.type === 'svg' && n.props && n.props.className === 'dshTokenStatsChart');
    assert.ok(svgs.length >= 1, `${kind} 应输出 SVG`);
    assert.ok(runtime.textOf(svgs[0]).length > 0, `${kind} 图表应有内容`);
    assert.ok(!collectNodes(block, n => n.props && n.props.className === 'dshTokenStatsChartEmpty').length, `${kind} 不应显示空状态`);

    if (kind === 'bubbleScatter') {
      assert.ok(runtime.text().includes('气泡大小 = 每日'));
      const countDots = tree => collectNodes(tree, n => n.type === 'circle' && typeof n.props.key === 'string' && n.props.key.startsWith('size-dot-')).length;
      assert.equal(countDots(block), 4, '宽容器应显示 4 档气泡花费图例');
      const wrap = runtime.find(n => n.props && typeof n.props.className === 'string' && n.props.className.includes('dshTokenStatsChartWrap') && n.props.ref);
      wrap.props.ref.current.clientWidth = 360;
      runtime.resizeObservers.at(-1).trigger();
      await runtime.flush();
      const narrowBlock = runtime.find(n => n.props && n.props['data-chart-kind'] === kind);
      assert.equal(countDots(narrowBlock), 2, '窄容器应自适应为 2 档气泡花费图例');
      assert.equal(runtime.find(n => n.type === 'svg' && n.props && n.props.className === 'dshTokenStatsChart').props.viewBox, '0 0 360 260');
    } else if (kind === 'modelDateHeatmap') {
      assert.ok(runtime.textOf(svgs[0]).includes('deepseek-chat'));
    } else if (kind === 'weekDumbbell') {
      assert.ok(runtime.text().includes('较上周'));
    } else if (kind === 'radialCalendar') {
      assert.ok(runtime.text().includes('本月摘要'));
      assert.ok(runtime.textOf(svgs[0]).includes('11日') || runtime.textOf(svgs[0]).includes('16日'));
    }
    runtime.unmount();
  }
});

test('趋势图图例：虚线用 SVG 虚线绘制，气泡大小使用独立气泡符号', async () => {
  const view = makeLongView();
  view.preferences = {
    ...view.preferences,
    trendChartMode: 'multi',
    trendCharts: ['bubbleScatter', 'cumulativeIncrement', 'volatilityBand'],
  };
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const legendSvgs = collectNodes(runtime.tree, n => n.props && n.props.className === 'dshTokenStatsLegendLineSvg');
  assert.equal(legendSvgs.length, 6, '气泡、累计和波动区间图共 6 个线条图例');
  const dashedSvgs = legendSvgs.filter(svg => collectNodes(svg, n => n.type === 'line' && n.props.strokeDasharray === '4 4').length === 1);
  assert.equal(dashedSvgs.length, 4, '4 个虚线图例都应通过 SVG strokeDasharray 绘制');
  for (const svg of legendSvgs) {
    assert.equal(svg.type, 'svg');
    assert.equal(svg.props.viewBox, '0 0 26 10');
  }
  const bubbleIcons = collectNodes(runtime.tree, n => n.props && n.props.className === 'dshTokenStatsLegendBubble');
  assert.equal(bubbleIcons.length, 1, '气泡大小图例应使用气泡符号而不是花费色块');
  const bubbleLegendItem = runtime.find(n => n.props && n.props.key === 'bubble-size-cost');
  assert.ok(bubbleLegendItem && runtime.textOf(bubbleLegendItem).includes('气泡大小：每日花费'));
  assert.ok(!collectNodes(bubbleLegendItem, n => n.props && n.props.className === 'dshTokenStatsLegendDot').length);
  runtime.unmount();
});

test('页面渲染：摘要卡同行展示总花费与平均成本；Token 类型可切多选', async () => {
  const view = makeView({}, { unit: 'million' });
  view.snapshot.costs = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'USD', v: '0.15' },
  ];
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  let text = runtime.text();
  assert.ok(text.includes('总花费'));
  assert.ok(text.includes('¥1.40'));
  assert.ok(text.includes('$0.15'));
  assert.ok(text.includes('CNY · 平均每 百万 Token 花费'));
  assert.ok(text.includes('USD · 平均每 百万 Token 花费'));
  assert.ok(text.includes('官方合计'));
  assert.ok(!text.includes('花费与平均 Token 成本'));
  assert.ok(!text.includes('口径说明'));
  assert.ok(!text.includes('多币种分别列示'));
  assert.ok(!text.includes('覆盖全部三类互斥叶子'));
  assert.ok(!text.includes('无需分摊'));
  const summaryRow = runtime.find(node => node.props && node.props.className === 'dshTokenStatsSummaryRow');
  assert.ok(summaryRow, '总 Token 与花费应位于同一摘要行');
  assert.equal(collectNodes(summaryRow, n => n.props && typeof n.props.className === 'string' && n.props.className.includes('dshTokenStatsSummaryCol')).length, 2);

  // 打开 Token 类型筛选，切换多选并追加输出 Token。
  runtime.clickButton('Token 类型');
  assert.ok(runtime.text().includes('多选'));
  runtime.clickButton('多选');
  assert.ok(runtime.text().includes('全部 Token 类型'));
  runtime.clickButton('输出 Token');
  text = runtime.text();
  assert.ok(text.includes('所选合计 Token'));
  runtime.unmount();
});

test('页面渲染：隐藏零用量模型与 API Key，极小输出分段保留最短高度', async () => {
  const view = makeView();
  view.snapshot.facts = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheHit', v: 1000000000 },
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 1 },
  ];
  view.snapshot.requests = [{ d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, r: 1 }];
  view.snapshot.coverage = { earliest: '2026-03-01', latest: '2026-03-01' };
  view.snapshot.costs = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
    { d: '2026-03-01', m: 'server-tool-search', a: KEY_A, c: 'CNY', v: '0.17' },
    { d: '2026-03-01', m: 'tool-search', a: 'k_' + 'c'.repeat(24), c: 'CNY', v: '0.235' },
  ];
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const text = runtime.text();
  assert.ok(text.includes('deepseek-chat'));
  assert.ok(!text.includes('server-tool-search'), '零用量的 server-tool-search 不应显示');
  assert.ok(!text.includes('tool-search'), '零用量的 tool-search 不应显示');
  runtime.clickButton('按 API Key');
  assert.ok(!runtime.text().includes('未标注 API'), '零用量的 API Key 行不应显示');
  runtime.clickButton('按模型');

  const outputBars = collectNodes(runtime.tree, node => node.type === 'rect' && node.props && node.props.fill === 'var(--ts-c-out)');
  assert.ok(outputBars.length > 0, '输出分段应被绘制');
  assert.ok(outputBars.every(bar => bar.props.height >= 4), '极小输出分段应至少保留 4px 高度');
  runtime.unmount();
});

test('页面渲染：部分 Token 类型的费用标为估算，趋势只绘制所选类型分色', async () => {
  const view = makeView({}, { unit: 'million', tokenMode: 'single', tokenKinds: ['output'] });
  view.snapshot.costs = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'USD', v: '0.15' },
  ];
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const text = runtime.text();
  assert.ok(text.includes('估算花费'));
  assert.ok(!text.includes('总花费（'), '部分 Token 类型不得把分摊估算标成官方总花费');
  assert.ok(text.includes('¥0.70'), '3-01 只有输出 Token 归属的费用：1.4 × 300/600 = 0.70');
  assert.ok(text.includes('$0.075'), '3-01 只有输出 Token 归属的费用：0.15 × 300/600 = 0.075');
  assert.ok(text.includes('¥1,891.89'), '平均成本应按估算花费 0.70 与所选输出 Token 370 计算');
  assert.ok(!text.includes('属于按用量占比分摊的估算，不是官方分类型账单或单价'));
  assert.ok(!text.includes('口径说明'));
  assert.ok(!text.includes('按本地日期聚合'));

  // 图表必须使用 DSH 的图表语义色。品牌主色在浅色主题是近黑色，会被误当成大面积黑色柱。
  assert.ok(runtime.exports.__test.CSS.includes('--ts-chart-primary: var(--dsw-alias-chart-messages,'));
  const bars = collectNodes(runtime.tree, node => node.type === 'rect' && node.props && node.props.fill && node.props.fill.startsWith('var(--ts-c-'));
  assert.ok(bars.length > 0, '趋势图应有按 Token 类型分色的柱形 rect');
  assert.ok(bars.every(bar => bar.props.fill === 'var(--ts-c-out)'), '只选输出 Token 时趋势图只应绘制输出颜色');
  const legendDots = collectNodes(runtime.tree, n => n.props && n.props.className === 'dshTokenStatsLegendDot');
  assert.deepEqual(legendDots.map(n => n.props.style.background), ['var(--ts-c-out)']);
  runtime.unmount();
});

test('页面渲染：未同步与保存位置不可用不会显示伪零', async () => {
  const neverView = makeView({ snapshot: null, preferences: undefined });
  neverView.preferences = {
    schemaVersion: 1,
    timeRange: { mode: 'all', start: null, end: null },
    models: { mode: 'all', selected: [] },
    apiKeys: { mode: 'all', selected: [] },
    tokenMode: 'single',
    tokenKinds: ['total'],
    unit: 'million',
    averageBasis: 'activeDay',
  };
  const runtimeNever = await new HookRuntime(makeFetch(neverView)).load();
  runtimeNever.render();
  await runtimeNever.flush();
  const neverText = runtimeNever.text();
  assert.ok(neverText.includes('还没有本地 Token 用量'));
  assert.ok(neverText.includes('立即同步'));
  runtimeNever.unmount();

  const unavailableView = makeView({
    storage: {
      status: 'unavailable',
      kind: 'dir_missing',
      code: 'STORAGE_DIR_MISSING',
      message: '保存位置不可用：自定义文件夹不存在或无法访问。',
      path: 'D:\\gone',
      defaultPath: 'C:\\default',
    },
    snapshot: null,
  });
  const runtimeBad = await new HookRuntime(makeFetch(unavailableView)).load();
  runtimeBad.render();
  await runtimeBad.flush();
  const badText = runtimeBad.text();
  assert.ok(badText.includes('保存位置不可用'));
  assert.ok(badText.includes('重试读取'));
  assert.ok(badText.includes('重新选择保存位置'));
  assert.ok(badText.includes('恢复默认位置'));
  assert.ok(!badText.includes('0 M'), '目录不可用时不应显示任何数字');
  runtimeBad.unmount();
});

test('页面渲染：认证失效保留历史并显示提示', async () => {
  const view = makeView();
  view.snapshot.lastAttempt = {
    at: '2026-03-15T05:00:00.000Z', outcome: 'auth', code: 'AUTH_EXPIRED', message: 'DeepSeek 登录已失效，请重新登录后重试。',
    failedWindows: 1, successfulWindows: 0, totalWindows: 1,
  };
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const text = runtime.text();
  assert.ok(text.includes('DeepSeek 登录已失效'));
  assert.ok(text.includes('730'));
  assert.ok(text.includes('以下显示上次成功同步的数据'));
  runtime.unmount();
});

test('页面渲染：认证失效且无数据显示登录提示而非空账号', async () => {
  const view = makeView();
  view.snapshot.facts = [];
  view.snapshot.requests = [];
  view.snapshot.keys = [];
  view.snapshot.lastAttempt = {
    at: 'x', outcome: 'auth', code: 'SIGNED_OUT', message: '尚未登录 DeepSeek 账号，请登录后重试。',
    failedWindows: 0, successfulWindows: 0, totalWindows: 1,
  };
  const runtime = await new HookRuntime(makeFetch(view)).load();
  runtime.render();
  await runtime.flush();
  const text = runtime.text();
  assert.ok(text.includes('需要登录 DeepSeek 账号'));
  assert.ok(!text.includes('730'));
  runtime.unmount();
});

test('页面渲染：打开保存位置弹窗并校验缺省路径', async () => {
  const view = makeView();
  const fetchImpl = async (url, init) => {
    const path = new URL(String(url), 'http://localhost').pathname;
    if (path.endsWith('/storage/validate')) {
      return new Response(JSON.stringify({
        ok: true,
        data: {
          status: 'available', valid: true, path: 'D:\\token-data',
          message: '目标文件夹可用，尚未包含插件数据。',
        },
      }), { status: 200 });
    }
    return makeFetch(view)(url, init);
  };
  const runtime = await new HookRuntime(fetchImpl).load();
  runtime.render();
  await runtime.flush();
  runtime.clickButton('更改保存位置');
  assert.ok(runtime.text().includes('目标文件夹'));
  // 找到路径输入框并写入目标路径，再点击校验。
  const input = runtime.find(node => node.type === 'input' && node.props['aria-label'] === '目标文件夹路径');
  assert.ok(input);
  input.props.onChange({ target: { value: 'D:\\token-data' } });
  runtime.render();
  const validate = runtime.find(node => node.type === 'button' && runtime.textOf(node) === '校验');
  assert.ok(validate);
  await validate.props.onClick({ preventDefault() {}, stopPropagation() {}, target: {} });
  await runtime.flush(20);
  assert.ok(runtime.text().includes('迁移到此位置'));
  runtime.unmount();
});
