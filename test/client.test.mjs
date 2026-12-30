import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const clientPath = join(__dirname, '..', 'lib', 'client.js');
const code = await readFile(clientPath, 'utf8');

async function loadClient(fakeFetch) {
  let spec = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(loadedSpec) { spec = loadedSpec; },
      },
    },
    document: undefined,
    fetch: fakeFetch,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Date,
    Math,
    JSON,
    Set,
    Map,
    Promise,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Error,
    Intl,
    Symbol,
  };
  vm.runInNewContext(code, sandbox, { filename: 'client.js' });
  assert.ok(spec, 'client should call window.__ModuleLoader__.load');
  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children };
    },
    Component: class Component {},
    useState() { return [undefined, () => {}]; },
    useEffect() {},
    useMemo(fn) { return fn(); },
    useRef(value) { return { current: value }; },
    useCallback(fn) { return fn; },
  };
  const exports = spec.factory(name => {
    if (name === 'react') return fakeReact;
    throw new Error(`unexpected require: ${name}`);
  });
  return { spec, exports };
}

const { spec, exports: client } = await loadClient(async () => new Response('{}'));
const T = client.__test;

const KEY_A = 'k_' + 'a'.repeat(24);
const KEY_B = 'k_' + 'b'.repeat(24);

function makeSnapshot(overrides = {}) {
  const facts = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheHit', v: 100 },
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheMiss', v: 200 },
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 300 },
    { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, k: 'cacheHit', v: 0 },
    { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, k: 'cacheMiss', v: 10 },
    { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, k: 'output', v: 20 },
    { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, k: 'cacheHit', v: 50 },
    { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, k: 'cacheMiss', v: 0 },
    { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 50 },
  ];
  const requests = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, r: 1 },
    { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, r: 1 },
    { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, r: 2 },
  ];
  return {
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
    facts,
    requests,
    ...overrides,
  };
}

function makeView(overrides = {}, prefs = T.defaultClientPrefs()) {
  return {
    storage: { status: 'ok', mode: 'default', path: 'C:\\data\\dsh-token-statistics', defaultPath: 'C:\\data\\dsh-token-statistics' },
    snapshot: makeSnapshot(),
    preferences: prefs,
    sync: { phase: 'idle', completed: 0, total: 0, startedAt: null, range: null, current: null, message: null },
    ...overrides,
  };
}

test('Client 模块加载与槽位注册', async () => {
  assert.equal(spec.id, 'dsh-token-statistics');
  assert.equal(typeof client.apply, 'function');
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale']);
  assert.ok(T.CSS.includes('.dshTokenStats'));
  assert.ok(!T.CSS.includes('iframe'));

  const calls = { effects: [], locales: [], slots: [], registered: [] };
  const mockCtx = {
    effect(fn, label) {
      calls.effects.push(label);
      return fn();
    },
    locale: {
      register(ns, dict) {
        calls.locales.push({ ns, dict });
        return () => {};
      },
      bind(ns) {
        return key => `${ns}:${key}`;
      },
    },
    slots: {
      inject(name, fn) {
        calls.slots.push(name);
        return fn();
      },
      register(def, component) {
        calls.registered.push({ def, component });
        return () => {};
      },
    },
  };
  client.apply(mockCtx);
  assert.deepEqual(calls.locales.map(x => x.ns), ['token-statistics']);
  assert.deepEqual(calls.slots, ['sidebar.panellist', 'main']);
  const sidebar = calls.registered.find(x => x.def.name === 'sidebar.panellist');
  const main = calls.registered.find(x => x.def.name === 'main');
  assert.ok(sidebar);
  assert.ok(main);
  assert.equal(sidebar.def.id, 'token-statistics');
  assert.equal(main.def.key, 'token-statistics');
  assert.equal(typeof sidebar.def.label, 'function');
  assert.equal(typeof main.def.inject, 'function');
  assert.equal(typeof main.component, 'function');
  const injected = main.def.inject();
  assert.equal(typeof injected.t, 'function');
  assert.equal(injected.t('title'), 'token-statistics:title');
});

function bounds(value) {
  return value ? { start: value.start, end: value.end } : null;
}

test('格式化与日期范围', () => {
  assert.equal(T.formatTokenCount(0, 'million'), '0 M');
  assert.equal(T.formatTokenCount(1234567, 'million'), '1.23 M');
  assert.equal(T.formatTokenCount(1234567, 'raw'), '1,234,567');
  assert.equal(T.formatTokenCount(12345, 'million'), '0.0123 M');
  assert.equal(T.formatCompactAxis(1234567), '1.2M');
  assert.equal(T.formatCompactAxis(999), '999');

  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: 'all' }, '2026-03-15')), { start: '0000-01-01', end: '9999-12-31' });
  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: '7d' }, '2026-03-15')), { start: '2026-03-09', end: '2026-03-15' });
  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: '30d' }, '2026-03-15')), { start: '2026-02-14', end: '2026-03-15' });
  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: 'thisMonth' }, '2026-03-15')), { start: '2026-03-01', end: '2026-03-15' });
  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: 'lastMonth' }, '2026-03-15')), { start: '2026-02-01', end: '2026-02-28' });
  assert.equal(T.dateBoundsForTime({ mode: 'custom', start: '2026-03-03', end: '2026-03-01' }, '2026-03-15'), null);
  assert.deepEqual(bounds(T.dateBoundsForTime({ mode: 'custom', start: '2026-03-02', end: '2026-03-03' }, '2026-03-15')), { start: '2026-03-02', end: '2026-03-03' });
});

test('统计口径：总/输入/输出/缓存叶子互斥并集与平均口径', () => {
  const view = makeView();
  const options = { today: '2026-03-15' };

  const total = T.computeViewModel(view, T.defaultClientPrefs(), options);
  assert.equal(total.state, 'ready');
  assert.equal(total.totalTokens, 730);
  assert.equal(total.totalRequests, 4);
  assert.equal(total.activeDays, 3);
  assert.equal(total.naturalDays, 3);
  assert.equal(total.average, 730 / 3);
  assert.equal(total.modelRows.length, 2);
  assert.equal(total.modelRows[0].name, 'deepseek-chat');
  assert.equal(total.modelRows[0].tokens, 700);
  assert.equal(total.modelRows[0].requests, 3);
  assert.equal(total.modelRows[0].average, 700 / 2);
  assert.equal(total.apiRows.length, 2);
  assert.equal(total.apiRows.find(r => r.name.includes('生产环境')).tokens, 700);
  assert.equal(total.apiRows.find(r => r.name.includes('测试')).tokens, 30);
  assert.equal(total.showApiBreakdown, true);
  assert.equal(total.typeTotal, 730);
  assert.ok(Math.abs(total.typeRows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
  assert.deepEqual(Array.from(total.typeRows.map(r => r.key)), ['cacheHit', 'cacheMiss', 'output']);
  assert.equal(total.typeRows.find(r => r.key === 'cacheHit').value, 150);
  assert.equal(total.daily.length, 3);
  assert.deepEqual(Array.from(total.daily, d => d.t), [600, 30, 100]);
  assert.deepEqual(Array.from(total.daily, d => ({ cacheHit: d.parts.cacheHit, cacheMiss: d.parts.cacheMiss, output: d.parts.output })), [
    { cacheHit: 100, cacheMiss: 200, output: 300 },
    { cacheHit: 0, cacheMiss: 10, output: 20 },
    { cacheHit: 50, cacheMiss: 0, output: 50 },
  ]);
  assert.equal(total.detailRows.length, 3);
  assert.equal(total.detailRows[0].date, '2026-03-03');
  assert.equal(total.detailRows[0].children.length, 1);

  const input = T.computeViewModel(view, { ...T.defaultClientPrefs(), tokenMode: 'single', tokenKinds: ['input'] }, options);
  assert.equal(input.totalTokens, 360); // hit 150 + miss 210
  const output = T.computeViewModel(view, { ...T.defaultClientPrefs(), tokenMode: 'single', tokenKinds: ['output'] }, options);
  assert.equal(output.totalTokens, 370);
  assert.deepEqual(Array.from(output.daily, d => d.t), [300, 20, 50]);
  assert.deepEqual(Array.from(output.daily, d => ({ cacheHit: d.parts.cacheHit, cacheMiss: d.parts.cacheMiss, output: d.parts.output })), [
    { cacheHit: 0, cacheMiss: 0, output: 300 },
    { cacheHit: 0, cacheMiss: 0, output: 20 },
    { cacheHit: 0, cacheMiss: 0, output: 50 },
  ]);
  const hit = T.computeViewModel(view, { ...T.defaultClientPrefs(), tokenMode: 'single', tokenKinds: ['cacheHit'] }, options);
  assert.equal(hit.totalTokens, 150);
  assert.equal(hit.activeDays, 2);
  assert.equal(hit.average, 75);
  const miss = T.computeViewModel(view, { ...T.defaultClientPrefs(), tokenMode: 'single', tokenKinds: ['cacheMiss'] }, options);
  assert.equal(miss.totalTokens, 210);
  assert.equal(miss.activeDays, 2);
  assert.equal(input.totalTokens + output.totalTokens, 730);
  assert.equal(hit.totalTokens + miss.totalTokens + output.totalTokens, 730);
});

test('筛选：模型、API Key、时间范围、单/多选 API 拆分', () => {
  const view = makeView();
  const options = { today: '2026-03-15' };

  const chat = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    models: { mode: 'selected', selected: ['deepseek-chat'] },
  }, options);
  assert.equal(chat.totalTokens, 700);
  assert.equal(chat.activeDays, 2);
  assert.equal(chat.naturalDays, 3);
  assert.equal(chat.average, 350);
  const chatNatural = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    models: { mode: 'selected', selected: ['deepseek-chat'] },
    averageBasis: 'naturalDay',
  }, options);
  assert.equal(chatNatural.average, 700 / 3);
  const chatPerReq = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    models: { mode: 'selected', selected: ['deepseek-chat'] },
    averageBasis: 'perRequest',
  }, options);
  assert.equal(chatPerReq.average, 700 / 3);

  const oneApi = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    apiKeys: { mode: 'selected', selected: [KEY_B] },
  }, options);
  assert.equal(oneApi.totalTokens, 30);
  assert.equal(oneApi.totalRequests, 1);
  assert.equal(oneApi.activeDays, 1);
  assert.equal(oneApi.average, 30);
  assert.equal(oneApi.singleApi.label, '测试');
  assert.equal(oneApi.showApiBreakdown, false);

  const twoApis = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    apiKeys: { mode: 'selected', selected: [KEY_A, KEY_B] },
  }, options);
  assert.equal(twoApis.totalTokens, 730);
  assert.equal(twoApis.showApiBreakdown, true);
  assert.equal(twoApis.apiRows.length, 2);

  const lastDay = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    timeRange: { mode: 'custom', start: '2026-03-02', end: '2026-03-02' },
  }, options);
  assert.equal(lastDay.totalTokens, 30);
  assert.equal(lastDay.detailRows.length, 1);
  assert.equal(lastDay.daily.length, 1);

  const outOfRange = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    timeRange: { mode: '7d' },
  }, options);
  assert.equal(outOfRange.state, 'empty_range');
  assert.equal(outOfRange.totalTokens, 0);

  // 选中模型/Key 不存在时回退全部，而不是显示 0。
  const invalidSelection = T.computeViewModel(view, {
    ...T.defaultClientPrefs(),
    models: { mode: 'selected', selected: ['gone-model'] },
    apiKeys: { mode: 'selected', selected: ['k_gone'] },
  }, options);
  assert.equal(invalidSelection.state, 'ready');
  assert.equal(invalidSelection.totalTokens, 730);
  assert.equal(invalidSelection.prefs.models.mode, 'all');
  assert.equal(invalidSelection.prefs.apiKeys.mode, 'all');
});

test('页面状态：未同步、空账号、认证失效、空范围、保存位置不可用与本地历史', () => {
  const options = { today: '2026-03-15' };
  assert.equal(T.computeViewModel(null, T.defaultClientPrefs(), options).state, 'storage_unavailable');
  assert.equal(T.computeViewModel(makeView({ snapshot: null }), T.defaultClientPrefs(), options).state, 'never');
  assert.equal(T.computeViewModel(makeView({
    snapshot: null,
    sync: { phase: 'running', completed: 1, total: 3, startedAt: null, range: null, current: null, message: null },
  }), T.defaultClientPrefs(), options).state, 'syncing');

  const emptySnap = makeSnapshot({
    facts: [], requests: [], coverage: null, keys: [],
    lastAttempt: { at: 'x', outcome: 'ok', code: 'OK', message: '', failedWindows: 0, successfulWindows: 1, totalWindows: 1 },
  });
  assert.equal(T.computeViewModel(makeView({ snapshot: emptySnap }), T.defaultClientPrefs(), options).state, 'empty');

  const authEmpty = makeSnapshot({
    facts: [], requests: [], coverage: null,
    lastAttempt: { at: 'x', outcome: 'auth', code: 'SIGNED_OUT', message: '登录失效', failedWindows: 0, successfulWindows: 0, totalWindows: 0 },
  });
  assert.equal(T.computeViewModel(makeView({ snapshot: authEmpty }), T.defaultClientPrefs(), options).state, 'auth_no_data');

  const authWithData = makeSnapshot({
    lastAttempt: { at: 'x', outcome: 'auth', code: 'SIGNED_OUT', message: '登录失效', failedWindows: 1, successfulWindows: 0, totalWindows: 1 },
  });
  const authView = T.computeViewModel(makeView({ snapshot: authWithData }), T.defaultClientPrefs(), options);
  assert.equal(authView.state, 'ready');
  assert.equal(authView.totalTokens, 730, '认证失效应保留上次成功数据');

  const unavailable = T.computeViewModel(makeView({
    storage: { status: 'unavailable', kind: 'dir_missing', code: 'STORAGE_DIR_MISSING', message: '目录不存在', path: 'D:\\gone', defaultPath: 'C:\\data' },
    snapshot: null,
  }), T.defaultClientPrefs(), options);
  assert.equal(unavailable.state, 'storage_unavailable');
  assert.equal(unavailable.storage.status, 'unavailable');
});

test('每日趋势：固定查询范围补齐零用量日期，全部时间仍按有效数据首尾显示', () => {
  const options = { today: '2026-03-15' };
  const oneDay = makeSnapshot({
    facts: [
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'cacheMiss', v: 200 },
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, k: 'output', v: 300 },
    ],
    requests: [{ d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, r: 1 }],
    coverage: { earliest: '2026-03-01', latest: '2026-03-01' },
  });
  const view = makeView({ snapshot: oneDay });
  const base = T.defaultClientPrefs();

  // 本月视图：即使只有月初一天有用量，也应显示 3 月 1 日至今天（15 日）的完整横轴。
  const month = T.computeViewModel(view, {
    ...base,
    timeRange: { mode: 'thisMonth', start: null, end: null },
  }, options);
  assert.equal(month.state, 'ready');
  assert.equal(month.daily.length, 15);
  assert.equal(month.daily[0].d, '2026-03-01');
  assert.equal(month.daily[14].d, '2026-03-15');
  assert.equal(month.daily[0].t, 500);
  assert.equal(month.daily[0].r, 1);
  assert.equal(month.daily[0].parts.cacheMiss, 200);
  assert.equal(month.daily[0].parts.output, 300);
  for (const day of month.daily.slice(1)) {
    assert.equal(day.t, 0);
    assert.equal(day.r, 0);
    assert.deepEqual({ cacheHit: day.parts.cacheHit, cacheMiss: day.parts.cacheMiss, output: day.parts.output }, { cacheHit: 0, cacheMiss: 0, output: 0 });
  }

  // 自定义单日：只有一个横轴点，但渲染层仍使用常规窄柱，不拉伸铺满画布。
  const singleDay = T.computeViewModel(view, {
    ...base,
    timeRange: { mode: 'custom', start: '2026-03-01', end: '2026-03-01' },
  }, options);
  assert.equal(singleDay.daily.length, 1);
  assert.equal(singleDay.daily[0].t, 500);

  // 全部时间：无筛选时仍聚焦实际有用量/请求的日期，不补出大量空白。
  const all = T.computeViewModel(view, base, options);
  assert.equal(all.daily.length, 1);
  assert.equal(all.daily[0].d, '2026-03-01');
});

test('趋势图缩放：滚轮方向控制放大缩小，锚定鼠标位置并限制日期范围', () => {
  const total = 100;
  const zoomIn = T.zoomDailyRange({ start: 0, count: null }, total, -1, 0.5);
  assert.equal(zoomIn.count, 80);
  assert.equal(zoomIn.start, 10);
  const zoomOut = T.zoomDailyRange({ start: zoomIn.start, count: zoomIn.count }, total, 1, 0.5);
  assert.equal(zoomOut.count, 100);
  assert.equal(zoomOut.start, 0);

  const atRight = T.zoomDailyRange({ start: 0, count: 100 }, total, -1, 1);
  assert.equal(atRight.count, 80);
  assert.equal(atRight.start, 20);
  const atLeft = T.zoomDailyRange({ start: 0, count: 100 }, total, -1, 0);
  assert.equal(atLeft.count, 80);
  assert.equal(atLeft.start, 0);

  const minRange = T.zoomDailyRange({ start: 0, count: 1 }, total, -1, 0.5);
  assert.equal(minRange.count, 1);
  const fromMin = T.zoomDailyRange({ start: 0, count: 1 }, total, 1, 0.5);
  assert.equal(fromMin.count, 2);
  assert.equal(fromMin.start, 0);

  const maxRange = T.zoomDailyRange({ start: 10, count: 90 }, total, 1, 0.5);
  assert.equal(maxRange.count, 100);
  assert.equal(maxRange.start, 0);
});

test('趋势堆叠柱：非零分段保留最短高度，总高不超过图表高度', () => {
  const heights = T.stackSegmentHeights([1000000, 0, 2], 1000002, 148, 4);
  assert.equal(heights[1], 0);
  assert.ok(heights[2] >= 4, '极小但非零的输出分段应至少有 4px');
  assert.ok(heights[2] > (2 / 1000002) * 148, '最小高度应高于严格等比例高度');
  assert.ok(heights[0] + heights[2] <= 148 + 1e-6, '堆叠总高度不应超出图表');

  const tinyOnly = T.stackSegmentHeights([0, 1, 0], 1000000, 148, 4);
  assert.equal(tinyOnly[0], 0);
  assert.ok(tinyOnly[1] >= 4);
  assert.equal(tinyOnly[2], 0);
});

test('零用量不显示：模型、API Key 与明细仅保留 Token 大于 0 的项', () => {
  const view = makeView();
  view.snapshot.costs = [
    { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
    { d: '2026-03-01', m: 'server-tool-search', a: KEY_A, c: 'CNY', v: '0.17' },
    { d: '2026-03-01', m: 'tool-search', a: 'k_' + 'c'.repeat(24), c: 'CNY', v: '0.235' },
  ];
  const vm = T.computeViewModel(view, T.defaultClientPrefs(), { today: '2026-03-15' });
  assert.ok(vm.modelRows.length > 0);
  assert.ok(vm.modelRows.every(row => row.tokens > 0));
  assert.ok(!vm.modelRows.some(row => row.name === 'server-tool-search' || row.name === 'tool-search'));
  assert.ok(vm.apiRows.length > 0);
  assert.ok(vm.apiRows.every(row => row.tokens > 0));
  assert.ok(!vm.apiRows.some(row => row.key === 'k_' + 'c'.repeat(24)));
  assert.ok(vm.detailRows.every(day => day.tokens > 0 && day.children.every(child => child.tokens > 0)));
  assert.ok(!vm.detailRows.some(day => day.children.some(child => child.model === 'server-tool-search' || child.model === 'tool-search')));

  const costOnly = T.computeViewModel(makeView({
    snapshot: makeSnapshot({ facts: [], requests: [], costs: [{ d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '2.5' }] }),
  }), T.defaultClientPrefs(), { today: '2026-03-15' });
  assert.equal(costOnly.modelRows.length, 0);
  assert.equal(costOnly.apiRows.length, 0);
  assert.equal(costOnly.detailRows.length, 0);
  assert.equal(costOnly.costRows[0].amount, '2.5', '总花费仍保留，仅隐藏零用量行');
});

test('API Key 选项包含历史与未标注 Key，并正确标记历史', () => {
  const snap = makeSnapshot({
    keys: [
      { keyScope: KEY_A, label: '生产环境', maskedHint: '…a1b2', firstSeenAt: 'x', lastSeenAt: 'y', statusNote: 'active' },
    ],
  });
  const keys = T.snapshotKeyOptions(snap);
  assert.equal(keys.length, 2);
  assert.equal(keys[0].keyScope, KEY_A);
  const historical = keys.find(k => k.keyScope === KEY_B);
  assert.equal(historical.statusNote, 'historical');
  const options = { today: '2026-03-15' };
  const view = T.computeViewModel(makeView({ snapshot: snap }), T.defaultClientPrefs(), options);
  const fallback = view.apiRows.find(r => r.key === KEY_B);
  assert.equal(fallback.name, '未标注 API');
  assert.equal(fallback.statusNote, 'historical');
});

test('单位与费用格式：五档内置、自定义单位、金额与每单位成本', () => {
  assert.equal(T.formatTokenCount(1234567, 'million'), '1.23 M');
  assert.equal(T.formatTokenCount(1234567, 'tenMillion'), '0.1235 千万');
  assert.equal(T.formatTokenCount(1234567, 'hundredMillion'), '0.0123 亿');
  assert.equal(T.formatTokenCount(1234567890, 'billion'), '1.23 十亿');
  assert.equal(T.formatTokenCount(2500000, { kind: 'custom', name: '万', coefficient: '10000' }), '250 万');
  assert.equal(T.formatTokenCount(0, { kind: 'custom', name: '千', coefficient: '1000' }), '0 千');
  assert.equal(T.BUILTIN_UNITS.length, 5);

  assert.equal(T.unitDefinition('million').coefficient, 1000000);
  assert.equal(T.unitDefinition({ kind: 'custom', name: '万', coefficient: '10000' }).custom, true);
  assert.equal(T.normalizeClientUnit({ kind: 'custom', name: '', coefficient: '10' }, 'million'), 'million');
  assert.equal(T.normalizeClientUnit({ kind: 'custom', name: '十亿', coefficient: '1000000000' }, 'million').name, '十亿');

  assert.equal(T.formatMoneyAmount('0.3', 'CNY'), '¥0.30');
  assert.equal(T.formatMoneyAmount(1234.5, 'USD'), '$1,234.50');
  assert.equal(T.formatMoneyAmount('-0.05', 'CNY'), '-¥0.05');
  assert.equal(T.formatMoneyAmount('bad', 'CNY'), '—');
  assert.equal(T.formatMoneyAmount(12.5, 'EUR'), '€12.50');
  assert.equal(T.formatMoneyAmount(12.5, 'JPY'), 'JPY 12.50');

  // 平均每单位成本 = 总花费 ÷ (Token 数 / 单位系数)
  assert.equal(T.formatPerUnitCost({ amount: '0.3', currency: 'CNY' }, 600, 'million'), '¥500.00 / 百万 Token');
  assert.equal(T.formatPerUnitCost({ amount: '1.4', currency: 'CNY' }, 360, 'million'), '¥3,888.89 / 百万 Token');
  assert.equal(T.formatPerUnitCost({ amount: '1.4', currency: 'CNY' }, 730, { kind: 'custom', name: '千', coefficient: '1000' }), '¥1.9178 / 千 Token');
  assert.equal(T.formatPerUnitCost({ amount: '1', currency: 'CNY' }, 1000, 'raw'), '¥0.001 / Token');
  assert.equal(T.formatPerUnitCost({ amount: '1', currency: 'CNY' }, 0, 'million'), null);

  const rows = T.costRowsFromFacts([
    { c: 'CNY', v: '0.1' }, { c: 'CNY', v: '0.2' }, { c: 'USD', v: '0.25' }, { c: 'CNY', v: '-0.05' },
  ]);
  assert.deepEqual(Array.from(rows, r => [r.currency, r.amount]), [['CNY', '0.25'], ['USD', '0.25']]);
  assert.equal(T.costSummaryText(rows), '¥0.25 / $0.25');
  assert.equal(T.costSummaryText([]), '');
});

test('Token 类型多选：按互斥叶子并集去重，标签与单选兼容', () => {
  const view = makeView();
  const options = { today: '2026-03-15' };
  const base = T.defaultClientPrefs();

  const multiInputMiss = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['input', 'cacheMiss'] }, options);
  assert.equal(multiInputMiss.totalTokens, 360, '输入已含缓存未命中，不得重复相加');
  assert.equal(multiInputMiss.selectedTokenLabel, '输入 Token + 缓存未命中');
  assert.equal(T.tokenSelectionLabel({ tokenMode: 'multi', tokenKinds: ['input', 'cacheMiss'] }), '输入 Token + 缓存未命中');

  const multiHitOutput = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['cacheHit', 'output'] }, options);
  assert.equal(multiHitOutput.totalTokens, 520);
  assert.equal(multiHitOutput.selectedTokenLabel, '缓存命中 + 输出 Token');

  const multiTotalOutput = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['total', 'output'] }, options);
  assert.equal(multiTotalOutput.totalTokens, 730);
  assert.equal(multiTotalOutput.selectedTokenLabel, '所选合计 Token');

  const multiAll = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['total', 'input', 'output', 'cacheHit', 'cacheMiss'] }, options);
  assert.equal(multiAll.totalTokens, 730);
  assert.equal(multiAll.selectedTokenLabel, '全部 Token 类型');

  // 单选项与多选项取并集后等价。
  const singleOutput = T.computeViewModel(view, { ...base, tokenMode: 'single', tokenKinds: ['output'] }, options);
  const multiOutput = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['output'] }, options);
  assert.equal(singleOutput.totalTokens, 370);
  assert.equal(multiOutput.totalTokens, 370);

  // 类型构成始终展示互斥叶子，不受多选过滤影响。
  assert.equal(multiOutput.typeRows.find(r => r.key === 'cacheHit').value, 150);
  assert.equal(multiOutput.typeTotal, 730);
});

test('费用与平均成本：随模型/API/Token 类型/单位联动，部分类型按 Token 占比估算，多币种分开，无数据不显示 0', () => {
  const options = { today: '2026-03-15' };
  const base = T.defaultClientPrefs();
  const snapWithCosts = makeSnapshot({
    costs: [
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '0.9' },
      { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, c: 'CNY', v: '0.3' },
      { d: '2026-03-03', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '0.2' },
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'USD', v: '0.15' },
    ],
  });
  const view = makeView({ snapshot: snapWithCosts });

  const total = T.computeViewModel(view, base, options);
  assert.equal(total.costRows.length, 2);
  const cny = total.costRows.find(r => r.currency === 'CNY');
  const usd = total.costRows.find(r => r.currency === 'USD');
  assert.equal(cny.amount, '1.4');
  assert.equal(cny.perUnit, '¥1,917.81 / 百万 Token');
  assert.equal(usd.amount, '0.15');
  assert.equal(usd.perUnit, '$205.48 / 百万 Token');

  // 选择单个模型：总花费、Tokens、平均成本都只算该模型。
  const chat = T.computeViewModel(view, { ...base, models: { mode: 'selected', selected: ['deepseek-chat'] } }, options);
  assert.equal(chat.costRows.find(r => r.currency === 'CNY').amount, '1.1');
  assert.equal(chat.costRows.find(r => r.currency === 'CNY').perUnit, '¥1,571.43 / 百万 Token');
  assert.equal(chat.modelRows.find(r => r.name === 'deepseek-chat').costs[0].amount, '1.1');
  assert.equal(chat.modelRows.find(r => r.name === 'deepseek-chat').costs[0].perUnit, '¥1,571.43 / 百万 Token');

  // 选择单个 API Key：只算该 Key。
  const keyB = T.computeViewModel(view, { ...base, apiKeys: { mode: 'selected', selected: [KEY_B] } }, options);
  assert.equal(keyB.costRows.length, 1);
  assert.equal(keyB.costRows[0].amount, '0.3');
  assert.equal(keyB.costRows[0].perUnit, '¥10,000.00 / 百万 Token');
  assert.equal(keyB.apiRows.find(r => r.key === KEY_B).costs[0].amount, '0.3');

  // 切换输入 Token：官方费用不区分类型；这里按同一日期/模型/Key 的所选 Token 占比估算。
  const input = T.computeViewModel(view, { ...base, tokenMode: 'single', tokenKinds: ['input'] }, options);
  assert.equal(input.totalTokens, 360);
  // 3-01：300/600 × 0.9 = 0.45；3-02：10/30 × 0.3 = 0.10；3-03：50/100 × 0.2 = 0.10。
  assert.equal(input.costRows.find(r => r.currency === 'CNY').amount, '0.65');
  assert.equal(input.costRows.find(r => r.currency === 'CNY').estimated, true);
  assert.equal(input.costRows.find(r => r.currency === 'CNY').perUnit, '¥1,805.56 / 百万 Token');
  // USD：只有 3-01 有官方费用 0.15，按 300/600 分摊为 0.075，零金额 scope 不虚增行。
  assert.equal(input.costRows.find(r => r.currency === 'USD').amount, '0.075');
  assert.equal(input.costRows.find(r => r.currency === 'USD').estimated, true);
  assert.equal(input.costRows.find(r => r.currency === 'USD').perUnit, '$208.33 / 百万 Token');
  assert.equal(T.costsAreEstimated(input.costRows), true);
  // 模型、API Key、明细的子费用同步按估算值拆分，并且合计与主卡一致。
  assert.equal(input.modelRows.find(r => r.name === 'deepseek-chat').costs.find(c => c.currency === 'CNY').amount, '0.55');
  assert.equal(input.modelRows.find(r => r.name === 'deepseek-reasoner').costs.find(c => c.currency === 'CNY').amount, '0.1');
  assert.equal(input.modelRows.find(r => r.name === 'deepseek-chat').costs.find(c => c.currency === 'CNY').estimated, true);
  assert.equal(input.apiRows.find(r => r.key === KEY_A).costs.find(c => c.currency === 'CNY').amount, '0.55');
  assert.equal(input.apiRows.find(r => r.key === KEY_B).costs.find(c => c.currency === 'CNY').amount, '0.1');
  assert.equal(input.detailRows.find(d => d.date === '2026-03-01').costs.find(c => c.currency === 'CNY').amount, '0.45');
  assert.equal(input.detailRows.find(d => d.date === '2026-03-01').children[0].costs.find(c => c.currency === 'CNY').estimated, true);

  // 输出 Token：3-01 300/600×.9=.45；3-02 20/30×.3=.20；3-03 50/100×.2=.10。
  const output = T.computeViewModel(view, { ...base, tokenMode: 'single', tokenKinds: ['output'] }, options);
  assert.equal(output.totalTokens, 370);
  assert.equal(output.costRows.find(r => r.currency === 'CNY').amount, '0.75');
  assert.equal(output.costRows.find(r => r.currency === 'CNY').perUnit, '¥2,027.03 / 百万 Token');
  assert.equal(output.costRows.find(r => r.currency === 'USD').amount, '0.075');
  assert.equal(output.costRows.find(r => r.currency === 'USD').perUnit, '$202.70 / 百万 Token');
  assert.equal(output.costRows.find(r => r.currency === 'CNY').estimated, true);

  // 缓存命中：3-02 无命中 Token，不应为它分摊出费用。
  const cacheHit = T.computeViewModel(view, { ...base, tokenMode: 'single', tokenKinds: ['cacheHit'] }, options);
  assert.equal(cacheHit.totalTokens, 150);
  assert.equal(cacheHit.costRows.find(r => r.currency === 'CNY').amount, '0.25');
  assert.equal(cacheHit.costRows.find(r => r.currency === 'CNY').perUnit, '¥1,666.67 / 百万 Token');
  assert.equal(cacheHit.costRows.find(r => r.currency === 'USD').amount, '0.025');
  assert.equal(cacheHit.costRows.find(r => r.currency === 'USD').perUnit, '$166.67 / 百万 Token');

  // 缓存未命中：3-03 无未命中 Token，不为它分摊费用。
  const cacheMiss = T.computeViewModel(view, { ...base, tokenMode: 'single', tokenKinds: ['cacheMiss'] }, options);
  assert.equal(cacheMiss.totalTokens, 210);
  assert.equal(cacheMiss.costRows.find(r => r.currency === 'CNY').amount, '0.4');
  assert.equal(cacheMiss.costRows.find(r => r.currency === 'CNY').perUnit, '¥1,904.76 / 百万 Token');
  assert.equal(cacheMiss.costRows.find(r => r.currency === 'USD').amount, '0.05');
  assert.equal(cacheMiss.costRows.find(r => r.currency === 'USD').perUnit, '$238.10 / 百万 Token');

  // 缓存命中 + 缓存未命中与输入 Token 等价（按互斥叶子并集去重估算）。
  const inputLeaves = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['cacheHit', 'cacheMiss'] }, options);
  assert.equal(inputLeaves.totalTokens, 360);
  assert.equal(inputLeaves.costRows.find(r => r.currency === 'CNY').amount, '0.65');
  assert.equal(inputLeaves.costRows.find(r => r.currency === 'USD').amount, '0.075');
  assert.equal(inputLeaves.costRows.find(r => r.currency === 'CNY').estimated, true);

  // 输入 + 输出覆盖三个互斥叶子，费用应回到官方整笔合计，不再次按比例缩小。
  const allLeaves = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['input', 'output'] }, options);
  assert.equal(allLeaves.totalTokens, 730);
  assert.equal(allLeaves.costRows.find(r => r.currency === 'CNY').amount, '1.4');
  assert.equal(allLeaves.costRows.find(r => r.currency === 'USD').amount, '0.15');
  assert.equal(T.costsAreEstimated(allLeaves.costRows), false);
  assert.equal(allLeaves.costRows.find(r => r.currency === 'CNY').estimated, undefined);

  // 总 Token + 输出仍覆盖全部互斥叶子：官方合计保持不变。
  const totalPlusOutput = T.computeViewModel(view, { ...base, tokenMode: 'multi', tokenKinds: ['total', 'output'] }, options);
  assert.equal(totalPlusOutput.costRows.find(r => r.currency === 'CNY').amount, '1.4');
  assert.equal(T.costsAreEstimated(totalPlusOutput.costRows), false);

  // 切换自定义单位「千」：同一金额与 Token 数折算为每千 Token。
  const customUnit = T.computeViewModel(view, { ...base, unit: { kind: 'custom', name: '千', coefficient: '1000' } }, options);
  assert.equal(customUnit.costRows.find(r => r.currency === 'CNY').perUnit, '¥1.9178 / 千 Token');
  assert.equal(customUnit.totalTokens, 730);

  // 明细行包含费用，按日/模型/API 拆分。
  const day1 = total.detailRows.find(d => d.date === '2026-03-01');
  assert.equal(day1.costs.find(c => c.currency === 'CNY').amount, '0.9');
  assert.equal(day1.costs.find(c => c.currency === 'USD').amount, '0.15');
  assert.equal(day1.children[0].costs.find(c => c.currency === 'CNY').amount, '0.9');
  const day2 = total.detailRows.find(d => d.date === '2026-03-02');
  assert.equal(day2.costs[0].amount, '0.3');

  // 无费用数据：costRows 为空，不显示虚假 0。
  const noCost = T.computeViewModel(makeView(), base, options);
  assert.equal(noCost.state, 'ready');
  assert.equal(noCost.totalTokens, 730);
  assert.deepEqual(Array.from(noCost.costRows), []);

  // 只有费用、没有 Token/请求：仍可展示费用，但平均成本为空。
  const costOnly = T.computeViewModel(makeView({
    snapshot: makeSnapshot({ facts: [], requests: [], costs: [{ d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '2.5' }] }),
  }), base, options);
  assert.equal(costOnly.state, 'ready');
  assert.equal(costOnly.totalTokens, 0);
  assert.equal(costOnly.costRows[0].amount, '2.5');
  assert.equal(costOnly.costRows[0].perUnit, null);
});

test('费用估算辅助：精确十进制占比、四舍五入、负数与非法分母', () => {
  assert.equal(T.allocateCostAmount('0.9', 300, 600), '0.45');
  assert.equal(T.allocateCostAmount('0.15', 300, 600), '0.075');
  assert.equal(T.allocateCostAmount('1', 1, 3), '0.333333333333');
  assert.equal(T.allocateCostAmount('2', 1, 3), '0.666666666667');
  // 恰好半个最小单位时向上入；负数同绝对值规则并保留负号。
  assert.equal(T.allocateCostAmount('0.000000000001', 1, 2), '0.000000000001');
  assert.equal(T.allocateCostAmount('-0.000000000001', 1, 2), '-0.000000000001');
  assert.equal(T.allocateCostAmount('0.000000000001', 1, 4), '0');
  assert.equal(T.allocateCostAmount('-0.000000000001', 1, 4), '0');
  assert.equal(T.allocateCostAmount('-0.1', 1, 3), '-0.033333333333');
  assert.equal(T.allocateCostAmount('12.345', 1, 1), '12.345');
  assert.equal(T.allocateCostAmount('1', 0, 10), null);
  assert.equal(T.allocateCostAmount('1', 2, 1), null);
  assert.equal(T.allocateCostAmount('1', 1, 0), null);
  assert.equal(T.allocateCostAmount('bad', 1, 2), null);

  // 同一币种混有精确与估算行时，整体必须标记为估算，金额仍精确相加。
  const mixed = T.costRowsFromFacts([
    { c: 'CNY', v: '0.1' },
    { c: 'CNY', v: '0.2', estimated: true },
    { c: 'USD', v: '0.3' },
  ]);
  assert.equal(mixed.find(r => r.currency === 'CNY').amount, '0.3');
  assert.equal(mixed.find(r => r.currency === 'CNY').estimated, true);
  assert.equal(mixed.find(r => r.currency === 'USD').estimated, undefined);
  assert.equal(T.costsAreEstimated(mixed), true);
});

test('默认偏好与偏好归一：多选、单位、旧 tokenKind 兼容', () => {
  const defaults = T.defaultClientPrefs();
  assert.equal(defaults.tokenMode, 'single');
  assert.deepEqual(Array.from(defaults.tokenKinds), ['total']);
  assert.equal(defaults.unit, 'million');
  assert.equal(defaults.trendChart, 'stackedCost');
  assert.equal(defaults.trendChartMode, 'single');
  assert.deepEqual(Array.from(defaults.trendCharts), ['stackedCost']);

  const legacy = T.normalizeLookupPrefs({ ...defaults, tokenMode: undefined, tokenKinds: undefined, tokenKind: 'input', unit: 'billion' }, null);
  assert.equal(legacy.tokenMode, 'single');
  assert.deepEqual(Array.from(legacy.tokenKinds), ['input']);
  assert.equal(legacy.unit, 'billion');

  const multi = T.normalizeLookupPrefs({ ...defaults, tokenMode: 'multi', tokenKinds: ['input', 'input', 'bad', 'output'] }, null);
  assert.equal(multi.tokenMode, 'multi');
  assert.deepEqual(Array.from(multi.tokenKinds), ['input', 'output']);

  const badUnit = T.normalizeLookupPrefs({ ...defaults, unit: { kind: 'custom', name: '坏', coefficient: '-1' } }, null);
  assert.equal(badUnit.unit, 'million');
  const goodUnit = T.normalizeLookupPrefs({ ...defaults, unit: { kind: 'custom', name: '万', coefficient: '10000' } }, null);
  assert.equal(goodUnit.unit.kind, 'custom');
  assert.equal(goodUnit.unit.name, '万');

  const legacyChart = T.normalizeLookupPrefs({ ...defaults, trendCharts: undefined, trendChartMode: undefined, trendChart: 'calendarHeatmap' }, null);
  assert.equal(legacyChart.trendChart, 'calendarHeatmap');
  assert.deepEqual(Array.from(legacyChart.trendCharts), ['calendarHeatmap']);
  assert.equal(legacyChart.trendChartMode, 'single');

  const multiCharts = T.normalizeLookupPrefs({ ...defaults, trendChartMode: 'multi', trendCharts: ['bubbleScatter', 'bubbleScatter', 'bad', 'radialCalendar'] }, null);
  assert.equal(multiCharts.trendChartMode, 'multi');
  assert.deepEqual(Array.from(multiCharts.trendCharts), ['bubbleScatter', 'radialCalendar']);

  const singleFromMulti = T.normalizeLookupPrefs({ ...defaults, trendChartMode: 'single', trendCharts: ['bubbleScatter', 'radialCalendar'] }, null);
  assert.equal(singleFromMulti.trendChartMode, 'single');
  assert.deepEqual(Array.from(singleFromMulti.trendCharts), ['bubbleScatter']);
});

test('趋势图辅助：13 种图型、日历月份网格、跨年月份与花费坐标格式', () => {
  assert.deepEqual(Array.from(T.TREND_CHART_OPTIONS, item => item.id), [
    'multiLine', 'smallMultiples', 'stackedCost', 'calendarHeatmap',
    'bubbleScatter', 'modelDateHeatmap', 'weekdayDistribution', 'weekDumbbell',
    'mirroredBars', 'cumulativeIncrement', 'modelRankBump', 'volatilityBand', 'radialCalendar',
  ]);
  const cells = T.calendarMonthCells('2026-03');
  assert.equal(cells.length % 7, 0);
  assert.equal(cells[0], '2026-03-01', '2026 年 3 月 1 日是周日，应位于第一列');
  assert.equal(cells.filter(Boolean).length, 31);
  assert.equal(cells.filter(Boolean).at(-1), '2026-03-31');
  assert.equal(cells.at(-1), null, '末尾应补齐空白格');
  const feb = T.calendarMonthCells('2026-02');
  assert.equal(feb.filter(Boolean).length, 28);
  assert.equal(T.shiftMonthKey('2026-12', 1), '2027-01');
  assert.equal(T.shiftMonthKey('2026-01', -1), '2025-12');
  assert.equal(T.formatCostAxis(0, 'CNY'), '¥0.00');
  assert.equal(T.formatCostAxis(12.5, 'CNY'), '¥12.5');
  assert.equal(T.formatCostAxis(1500, 'USD'), '$1.5k');
});

test('每日趋势附带每日花费，供堆叠柱与花费折线联动', () => {
  const options = { today: '2026-03-15' };
  const base = T.defaultClientPrefs();
  const snap = makeSnapshot({
    costs: [
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'CNY', v: '1.4' },
      { d: '2026-03-01', m: 'deepseek-chat', a: KEY_A, c: 'USD', v: '0.15' },
      { d: '2026-03-02', m: 'deepseek-reasoner', a: KEY_B, c: 'CNY', v: '0.35' },
    ],
  });
  const vm = T.computeViewModel(makeView({ snapshot: snap }), base, options);
  const day1 = vm.daily.find(item => item.d === '2026-03-01');
  const day3 = vm.daily.find(item => item.d === '2026-03-03');
  assert.ok(day1.costs.some(row => row.currency === 'CNY' && row.amount === '1.4'));
  assert.ok(day1.costs.some(row => row.currency === 'USD' && row.amount === '0.15'));
  assert.ok(Array.isArray(day3.costs) && day3.costs.length === 0, '无花费日期仍提供空数组');
  assert.equal(day1.models['deepseek-chat'], 600, '每日按模型拆分应和当日所选 Token 合计一致');
  assert.equal(day1.hitRate, 100 / 600, '每日缓存命中率按全部 Token 叶子计算');
  assert.equal(day3.models['deepseek-chat'], 100);
});

test('气泡图例自适应：种类个数随可用宽度与不同花费数调整，金额阈值取整', () => {
  const wide = T.niceBubbleScale(1.4, 10, 900);
  assert.equal(wide.tiers, 4);
  assert.equal(wide.thresholds.length, 4);
  assert.ok(wide.thresholds.at(-1) >= 1.4);
  assert.ok(wide.thresholds[0] < wide.thresholds[1]);
  const medium = T.niceBubbleScale(1.4, 10, 520);
  assert.equal(medium.tiers, 3);
  const narrow = T.niceBubbleScale(1.4, 10, 360);
  assert.equal(narrow.tiers, 2);
  const oneValue = T.niceBubbleScale(0.35, 1, 900);
  assert.equal(oneValue.tiers, 1);
  assert.deepEqual(Array.from(oneValue.thresholds), [0.35]);
  const twoValues = T.niceBubbleScale(1.4, 2, 900);
  assert.equal(twoValues.tiers, 2);
});
