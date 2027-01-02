import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  AdapterError,
  AuthError,
  ServiceError,
  BUILTIN_UNITS,
  TOKEN_TYPE_OPTIONS,
  TokenStatisticsService,
  addDays,
  addDecimalStrings,
  countSnapshotRecords,
  HISTORY_START_DATE,
  WINDOWS_PREVIOUS_DATA_ROOT,
  defaultDataRoot,
  defaultLegacyDataRoot,
  defaultPreferences,
  localMidnightEpoch,
  normalizeDecimalString,
  parseAmountPayload,
  parseCostPayload,
  planSyncWindows,
  sanitizeLabel,
  sanitizePreferences,
  todayLocalDate,
  validatePreferencesInput,
  validateSnapshot,
  maskedHintFromSensitive,
} from '../lib/core.js';

const NOW = Date.UTC(2026, 2, 15, 4, 0, 0); // 2026-03-15 12:00 UTC+8（测试按运行机时区推导）
const TZ_SEC = -new Date(NOW).getTimezoneOffset() * 60;
const TODAY = todayLocalDate(NOW, TZ_SEC);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function makeTemp(prefix = 'dsh-token-stats-test-') {
  return mkdtemp(join(tmpdir(), prefix));
}

function payloadFor({ buckets, tracking = 'trk_1', name = '生产环境', sensitive = 'sk-****abcd', model = 'deepseek-chat', bucket = 86400 }) {
  return {
    code: 0,
    data: {
      biz_code: 0,
      biz_data: {
        start: 0,
        end: 0,
        bucket,
        models: [model],
        functions: [],
        series: [{
          api_key: {
            tracking_id: tracking,
            name,
            sensitive_id: sensitive,
            valid: true,
            project_id: 'proj-1',
            project_name: '默认项目',
          },
          model,
          buckets,
        }],
        function_series: [],
      },
    },
  };
}

function bucket(date, { hit = 0, miss = 0, out = 0, req = 0 } = {}) {
  return {
    time: localMidnightEpoch(date, TZ_SEC),
    usage: {
      PROMPT_CACHE_HIT_TOKEN: hit,
      PROMPT_CACHE_MISS_TOKEN: miss,
      RESPONSE_TOKEN: out,
      REQUEST: req,
    },
  };
}

function costBucket(date, cost) {
  return { time: localMidnightEpoch(date, TZ_SEC), cost };
}

function costPayloadFor({ currency = 'CNY', tracking = 'trk_1', name = '生产环境', sensitive = 'sk-****abcd', model = 'deepseek-chat', bucket: bucketSize = 86400, buckets = [] } = {}) {
  return {
    code: 0,
    data: {
      biz_code: 0,
      biz_data: {
        start: 0,
        end: 0,
        bucket: bucketSize,
        models: [model],
        functions: [],
        data: [{
          currency,
          series: [{
            api_key: {
              tracking_id: tracking,
              name,
              sensitive_id: sensitive,
              valid: true,
              project_id: 'proj-1',
              project_name: '默认项目',
            },
            model,
            buckets,
          }],
          function_series: [],
        }],
      },
    },
  };
}

function emptyCostPayload() {
  return {
    code: 0,
    data: { biz_code: 0, biz_data: { start: 0, end: 0, bucket: 86400, models: [], functions: [], data: [], function_series: [] } },
  };
}

function emptyAmountPayload() {
  return {
    code: 0,
    data: { biz_code: 0, biz_data: { start: 0, end: 0, bucket: 86400, models: [], functions: [], series: [], function_series: [] } },
  };
}

function looksLikeCostPayload(result) {
  return Boolean(result && result.data && result.data.biz_data && Array.isArray(result.data.biz_data.data));
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(String(url));
    const isCost = u.pathname.endsWith('/cost');
    const call = {
      url: u,
      n: calls.length,
      isCost,
      endpoint: isCost ? 'cost' : 'amount',
      init,
      start: u.searchParams.get('start'),
      end: u.searchParams.get('end'),
      tz: u.searchParams.get('tz'),
    };
    calls.push(call);
    const result = await handler(call);
    if (result instanceof Response) return result;
    // 未显式区分端点的旧式处理器：为另一端点补上空响应，避免误吃用法/费用形状。
    let payload = result;
    if (isCost && !looksLikeCostPayload(payload)) payload = emptyCostPayload();
    if (!isCost && looksLikeCostPayload(payload)) payload = emptyAmountPayload();
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  fn.calls = calls;
  return fn;
}

function serviceFor(dataRoot, fetchImpl, options = {}) {
  const session = options.session === undefined
    ? { origin: 'https://platform.deepseek.com', token: 'secret-token-abc', userId: 'user-raw-123', requestHeaders: { 'x-deploy': 'local' } }
    : options.session;
  const accountProvider = options.accountProvider ?? {
    getPlatformSession: async () => session,
  };
  return new TokenStatisticsService({
    dataRoot,
    accountProvider,
    fetchImpl,
    now: options.now ?? (() => NOW),
    startDate: options.startDate ?? '2026-03-01',
    syncChunkDays: options.syncChunkDays ?? 30,
    requestTimeoutMs: options.requestTimeoutMs ?? 2000,
    retryBaseMs: options.retryBaseMs ?? 2,
    logger: options.logger,
  });
}

async function walkText(dir) {
  const out = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const p = join(current, entry.name);
      if (entry.isDirectory()) await walk(p);
      else out.push({ path: p, text: await readFile(p, 'utf8') });
    }
  }
  await walk(dir);
  return out;
}

test('校验器：脱敏与偏好归一化', () => {
  assert.equal(sanitizeLabel('  sk-1234567890abcdef  测试  '), 'sk-*** 测试');
  assert.equal(sanitizeLabel('a'.repeat(80)).length, 48);
  assert.equal(maskedHintFromSensitive('sk-****a1b2'), '…a1b2');
  assert.equal(maskedHintFromSensitive('sk-proj-FULLSECRET-a1b2'), '…a1b2');
  assert.equal(maskedHintFromSensitive('short'), '');

  const p = sanitizePreferences({
    timeRange: { mode: 'custom', start: '2026-03-02', end: '2026-03-01' },
    models: { mode: 'selected', selected: ['m1', 'm1', 3, 'm2'] },
    apiKeys: { mode: 'selected', selected: ['k1'] },
    tokenKind: 'nope',
    unit: 'million',
    averageBasis: 'perRequest',
  });
  assert.deepEqual(p.timeRange, defaultPreferences().timeRange);
  assert.deepEqual(p.models, { mode: 'selected', selected: ['m1', 'm2'] });
  assert.equal(p.tokenMode, 'single');
  assert.deepEqual(p.tokenKinds, ['total']);
  assert.equal(p.unit, 'million');
  assert.equal(p.averageBasis, 'perRequest');

  // 旧版单值 tokenKind 仍可读取并归一为单选。
  const legacy = sanitizePreferences({ tokenKind: 'input', unit: 'raw' });
  assert.equal(legacy.tokenMode, 'single');
  assert.deepEqual(legacy.tokenKinds, ['input']);
  assert.equal(legacy.unit, 'raw');

  // 多选去重、非法项忽略；空多选保存时严格拒绝。
  const multi = sanitizePreferences({ tokenMode: 'multi', tokenKinds: ['input', 'output', 'input', 'bad'] });
  assert.equal(multi.tokenMode, 'multi');
  assert.deepEqual(multi.tokenKinds, ['input', 'output']);
  assert.throws(() => validatePreferencesInput({ tokenMode: 'multi', tokenKinds: [] }), ServiceError);
  assert.throws(() => validatePreferencesInput({ unit: 'gigabyte' }), ServiceError);
  assert.throws(() => validatePreferencesInput({ unit: { kind: 'custom', name: '', coefficient: '100' } }), ServiceError);
  assert.throws(() => validatePreferencesInput({ unit: { kind: 'custom', name: '万', coefficient: '-5' } }), ServiceError);
  validatePreferencesInput({ unit: { kind: 'custom', name: '万', coefficient: '10000' } });
  validatePreferencesInput({ tokenMode: 'multi', tokenKinds: ['input', 'output'] });
  validatePreferencesInput({ tokenMode: 'single', tokenKinds: ['total'] });
  assert.equal(sanitizePreferences({ unit: { kind: 'custom', name: '十亿', coefficient: '1e9' } }).unit.kind, 'custom');
  assert.equal(sanitizePreferences({ unit: { kind: 'custom', name: '十亿', coefficient: '1e9' } }).unit.coefficient, '1000000000');
  assert.equal(defaultPreferences().trendChart, 'stackedCost');
  assert.equal(defaultPreferences().trendChartMode, 'single');
  assert.deepEqual(defaultPreferences().trendCharts, ['stackedCost']);
  assert.equal(sanitizePreferences({ trendChart: 'calendarHeatmap' }).trendChart, 'calendarHeatmap');
  assert.equal(sanitizePreferences({ trendChart: 'bad' }).trendChart, 'stackedCost');
  assert.deepEqual(sanitizePreferences({ trendChartMode: 'multi', trendCharts: ['bubbleScatter', 'radialCalendar', 'bad', 'bubbleScatter'] }).trendCharts, ['bubbleScatter', 'radialCalendar']);
  assert.equal(sanitizePreferences({ trendChartMode: 'multi', trendCharts: ['bubbleScatter', 'radialCalendar'] }).trendChartMode, 'multi');
  assert.deepEqual(sanitizePreferences({ trendChartMode: 'single', trendCharts: ['bubbleScatter', 'radialCalendar'] }).trendCharts, ['bubbleScatter']);
  validatePreferencesInput({ trendChart: 'smallMultiples' });
  validatePreferencesInput({ trendChartMode: 'multi', trendCharts: ['bubbleScatter', 'radialCalendar'] });
  assert.throws(() => validatePreferencesInput({ trendChart: 'bad' }), ServiceError);
  assert.throws(() => validatePreferencesInput({ trendChartMode: 'multi', trendCharts: [] }), ServiceError);
  assert.throws(() => validatePreferencesInput({ trendChartMode: 'single', trendCharts: ['bubbleScatter', 'radialCalendar'] }), ServiceError);
  assert.throws(() => validatePreferencesInput({ trendCharts: ['bubbleScatter', 'bad'] }), ServiceError);
  assert.throws(() => validatePreferencesInput({ trendChartMode: 'bad', trendCharts: ['bubbleScatter'] }), ServiceError);
  assert.equal(Object.keys(BUILTIN_UNITS).length, 5);
  assert.deepEqual(TOKEN_TYPE_OPTIONS, ['total', 'input', 'output', 'cacheHit', 'cacheMiss']);
});

test('时间窗口：按本地日期分段且无重叠', () => {
  const windows = planSyncWindows(NOW, TZ_SEC, { minDate: '2026-03-01', chunkDays: 10 });
  assert.equal(windows.length, 2);
  assert.deepEqual(windows.map(w => [w.startDate, w.endDate]), [['2026-03-01', '2026-03-10'], ['2026-03-11', TODAY]]);
  for (let i = 1; i < windows.length; i += 1) {
    assert.equal(addDays(windows[i - 1].endDate, 1), windows[i].startDate);
  }
  // 官方日桶按完整本地自然日查询；即使现在是中午，末窗也必须到次日零点（不是 NOW 的半截窗口）。
  for (const w of windows) {
    assert.equal(w.startSec, localMidnightEpoch(w.startDate, TZ_SEC));
    assert.equal(w.endSec, localMidnightEpoch(addDays(w.endDate, 1), TZ_SEC));
  }
  assert.equal(windows[1].endSec, localMidnightEpoch(addDays(TODAY, 1), TZ_SEC));
  assert.ok(windows[1].endSec > Math.floor(NOW / 1000), '含今日的末窗必须覆盖今天剩余时段，避免被截断成部分日后误报失败');
});

test('费用解析：总花费并入 function_series 函数调用费用，与 series 精确相加', () => {
  const apiKey = { tracking_id: 'trk_1', name: '生产', sensitive_id: 'sk-****abcd' };
  const meta = [{ keyScope: 'k_' + 'a'.repeat(24), label: '生产', maskedHint: '…abcd', firstSeenAt: 'x', lastSeenAt: 'x', statusNote: 'active' }];
  const mapApiKey = () => meta[0];
  const payload = costPayloadFor({
    currency: 'CNY',
    buckets: [costBucket('2026-03-05', '1.25')],
  });
  payload.data.biz_data.data[0].function_series = [{
    api_key: apiKey,
    model: 'deepseek-chat',
    buckets: [costBucket('2026-03-05', '2.50')],
  }];
  const parsed = parseCostPayload(payload, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  });
  const row = [...parsed.costs.values()].find(c => c.d === '2026-03-05');
  assert.equal(row.v, '3.75', '1.25 + 2.50 必须合并为 3.75，不得漏算函数调用费用');

  // 函数调用费用为负调整时也按十进制精确相加。
  const refund = costPayloadFor({ currency: 'CNY', buckets: [costBucket('2026-03-05', '3.75')] });
  refund.data.biz_data.data[0].function_series = [{ api_key: apiKey, model: 'deepseek-chat', buckets: [costBucket('2026-03-05', '-0.5')] }];
  const parsedRefund = parseCostPayload(refund, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  });
  assert.equal([...parsedRefund.costs.values()][0].v, '3.25');

  // function_series 形状异常必须严格失败，不静默忽略。
  const bad = costPayloadFor({ currency: 'CNY', buckets: [costBucket('2026-03-05', '1')] });
  bad.data.biz_data.data[0].function_series = {};
  assert.throws(() => parseCostPayload(bad, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
});

test('固定历史下界：默认从开放平台最早日期 2024-04-26 回补，不随年份或时区滚动', () => {
  assert.equal(HISTORY_START_DATE, '2024-04-26');
  const cases = [
    [Date.UTC(2026, 6, 1, 4, 0, 0), 8 * 3600],
    [Date.UTC(2026, 11, 29, 4, 0, 0), 8 * 3600],
    [Date.UTC(2026, 11, 31, 23, 30, 0), -5 * 3600],
    [Date.UTC(2027, 0, 1, 0, 30, 0), 8 * 3600],
    [Date.UTC(2027, 6, 15, 12, 0, 0), -7 * 3600],
  ];
  for (const [nowMs, tzOffsetSeconds] of cases) {
    const windows = planSyncWindows(nowMs, tzOffsetSeconds, { chunkDays: 30 });
    assert.equal(windows[0].startDate, '2024-04-26');
    assert.equal(windows[windows.length - 1].endDate, todayLocalDate(nowMs, tzOffsetSeconds));
    // 所有窗口连续无重叠，且不会回补下界之前的数据。
    for (let i = 1; i < windows.length; i += 1) {
      assert.equal(addDays(windows[i - 1].endDate, 1), windows[i].startDate);
    }
    assert.equal(windows.every(w => w.startDate >= '2024-04-26'), true);
  }
  // 下界之前不产生任何同步窗口。
  assert.deepEqual(planSyncWindows(Date.UTC(2024, 3, 25, 15, 59, 59), 8 * 3600, { chunkDays: 30 }), []);
});

test('费用解析：十进制精确相加、多币种、负数调整项、严格失败', () => {
  const apiKey = { tracking_id: 'abc', name: 'N', sensitive_id: 'sk-****abcd' };
  const meta = [{ keyScope: 'k_' + 'a'.repeat(24), label: 'N', maskedHint: '…abcd', firstSeenAt: 'x', lastSeenAt: 'x', statusNote: 'active' }];
  const mapApiKey = () => meta[0];

  assert.equal(normalizeDecimalString(0.1), '0.1');
  assert.equal(normalizeDecimalString(1e-7), '0.0000001');
  assert.equal(normalizeDecimalString('001.2300'), '1.23');
  assert.equal(normalizeDecimalString('-0.00'), '0');
  assert.equal(normalizeDecimalString('1e3'), '1000');
  assert.equal(normalizeDecimalString('abc'), null);
  assert.equal(addDecimalStrings('0.1', '0.2'), '0.3');
  assert.equal(addDecimalStrings('123456789.123456789', '0.000000001'), '123456789.12345679');

  const payload = costPayloadFor({
    currency: 'cny',
    buckets: [costBucket('2026-03-05', 0.1), costBucket('2026-03-05', 0.2), costBucket('2026-03-06', '-0.05')],
  });
  // 再塞一个同币种不同模型/窗口外桶。
  payload.data.biz_data.data[0].series.push({
    api_key: apiKey, model: 'deepseek-chat',
    buckets: [costBucket('2026-03-05', 0.3), costBucket('2026-03-20', 99)],
  });
  const parsed = parseCostPayload(payload, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  });
  const day5 = [...parsed.costs.values()].find(c => c.d === '2026-03-05');
  assert.equal(day5.c, 'CNY');
  assert.equal(day5.v, '0.6');
  assert.equal([...parsed.costs.values()].find(c => c.d === '2026-03-06').v, '-0.05');
  assert.equal([...parsed.costs.values()].some(c => c.d === '2026-03-20'), false);

  // 同一响应可包含多币种，互不合计。
  const multi = costPayloadFor({ currency: 'USD', buckets: [costBucket('2026-03-05', 1.5)] });
  multi.data.biz_data.data.push({
    currency: 'CNY',
    series: [{
      api_key: apiKey, model: 'deepseek-chat',
      buckets: [costBucket('2026-03-05', 10)],
    }],
  });
  const multiParsed = parseCostPayload(multi, { windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey });
  assert.deepEqual([...multiParsed.costs.values()].map(c => [c.c, c.v]).sort(), [['CNY', '10'], ['USD', '1.5']]);

  // 异常：缺失 data / 非法币种 / 非法 cost 必须失败，不默认为 0。
  assert.throws(() => parseCostPayload({ code: 0, data: { biz_code: 0, biz_data: { bucket: 86400 } } }, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
  const badCurrency = costPayloadFor({ currency: '人民币¥', buckets: [] });
  assert.throws(() => parseCostPayload(badCurrency, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
  const badCost = costPayloadFor({ buckets: [costBucket('2026-03-05', 'NaN?')] });
  assert.throws(() => parseCostPayload(badCost, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
  const badBucket = costPayloadFor({ bucket: 604800, buckets: [] });
  assert.throws(() => parseCostPayload(badBucket, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
});

test('解析器：日桶、小时桶合并、空 tracking_id、严格失败', () => {
  const apiKey = { tracking_id: 'abc', name: 'N', sensitive_id: 'sk-****abcd' };
  const meta = [{ keyScope: 'k_' + 'a'.repeat(24), label: 'N', maskedHint: '…abcd', firstSeenAt: 'x', lastSeenAt: 'x', statusNote: 'active' }];
  const mapApiKey = () => meta[0];
  const payload = payloadFor({ buckets: [bucket('2026-03-05', { hit: 10, miss: 20, out: 30, req: 2 })] });
  const parsed = parseAmountPayload(payload, {
    windowStart: '2026-03-01',
    windowEnd: '2026-03-10',
    tzOffsetSeconds: TZ_SEC,
    mapApiKey,
  });
  assert.equal(parsed.facts.size, 3);
  assert.equal([...parsed.facts.values()].reduce((s, f) => s + f.v, 0), 60);
  assert.equal([...parsed.requests.values()][0].r, 2);

  // 小时桶同一天应累加，且窗口外日期忽略。
  const hourPayload = payloadFor({
    bucket: 3600,
    buckets: [
      bucket('2026-03-05', { hit: 1, miss: 2, out: 3, req: 1 }),
      bucket('2026-03-05', { hit: 4, miss: 5, out: 6, req: 2 }),
      bucket('2026-03-20', { hit: 100, miss: 0, out: 0, req: 0 }),
    ],
  });
  const hourParsed = parseAmountPayload(hourPayload, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  });
  const rows = [...hourParsed.facts.values()];
  assert.equal(rows.find(r => r.k === 'cacheHit').v, 5);
  assert.equal(rows.find(r => r.k === 'cacheMiss').v, 7);
  assert.equal(rows.find(r => r.k === 'output').v, 9);
  assert.equal([...hourParsed.requests.values()][0].r, 3);

  // 缺失 token 字段必须报错，不能默认为 0 或猜测。
  const bad = payloadFor({ buckets: [bucket('2026-03-05', {})] });
  delete bad.data.biz_data.series[0].buckets[0].usage.RESPONSE_TOKEN;
  assert.throws(() => parseAmountPayload(bad, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);

  // 桶粒度过大无法换算为日。
  const coarse = payloadFor({ bucket: 604800, buckets: [] });
  assert.throws(() => parseAmountPayload(coarse, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);

  // 业务错误。
  assert.throws(() => parseAmountPayload({ code: 0, data: { biz_code: 1, biz_data: {} } }, {
    windowStart: '2026-03-01', windowEnd: '2026-03-10', tzOffsetSeconds: TZ_SEC, mapApiKey,
  }), AdapterError);
});

test('同步：首次写入、UPSERT 覆盖而非累加、缺失旧 Key 保留、令牌/原始 tracking_id 不落盘', async () => {
  const root = await makeTemp();
  const d1 = TODAY;
  const d2 = addDays(TODAY, -1);
  let phase = 1;
  const fetchImpl = makeFetch(() => {
    if (phase === 1) {
      return {
        code: 0,
        data: {
          biz_code: 0,
          biz_data: {
            bucket: 86400,
            series: [
              {
                api_key: { tracking_id: 'trk_raw_1', name: '生产 环境', sensitive_id: 'sk-****abcd', valid: true },
                model: 'deepseek-chat',
                buckets: [
                  bucket(d1, { hit: 100, miss: 200, out: 300, req: 2 }),
                  bucket(d2, { hit: 10, miss: 20, out: 30, req: 1 }),
                ],
              },
              {
                api_key: { tracking_id: null, name: '', sensitive_id: '', valid: true },
                model: 'deepseek-reasoner',
                buckets: [bucket(d1, { hit: 0, miss: 5, out: 7, req: 1 })],
              },
            ],
            function_series: [],
          },
        },
      };
    }
    // 第二次：tracked Key 的 d1 数值改为 150；untracked Key 不再出现。
    return {
      code: 0,
      data: {
        biz_code: 0,
        biz_data: {
          bucket: 86400,
          series: [{
            api_key: { tracking_id: 'trk_raw_1', name: '生产 环境', sensitive_id: 'sk-****abcd', valid: true },
            model: 'deepseek-chat',
            buckets: [bucket(d1, { hit: 150, miss: 200, out: 300, req: 5 })],
          }],
          function_series: [],
        },
      },
    };
  });
  const service = serviceFor(root, fetchImpl);
  const first = await service.sync();
  assert.equal(first.outcome, 'ok');
  assert.equal(first.view.storage.status, 'ok');
  assert.equal(first.view.storage.mode, 'default');
  assert.equal(first.view.snapshot.keys.length, 2);
  assert.equal(first.view.snapshot.facts.length, 9);
  const keyA = first.view.snapshot.keys.find(k => k.label === '生产 环境');
  assert.ok(keyA);
  assert.equal(keyA.maskedHint, '…abcd');
  const untracked = first.view.snapshot.keys.find(k => k.label === '未标注 API');
  assert.ok(untracked);
  assert.ok(first.view.snapshot.facts.some(f => f.m === 'deepseek-reasoner' && f.v === 7));

  // 落盘安全：没有原始 tracking_id、完整/脱敏敏感串、会话 token、账号原始 ID。
  const files = await walkText(root);
  for (const file of files) {
    assert.ok(!file.text.includes('trk_raw_1'), `raw tracking_id leaked in ${file.path}`);
    assert.ok(!file.text.includes('sk-****abcd'), `sensitive_id leaked in ${file.path}`);
    assert.ok(!file.text.includes('secret-token-abc'), `token leaked in ${file.path}`);
    assert.ok(!file.text.includes('user-raw-123'), `account id leaked in ${file.path}`);
  }
  // 请求头只在本进程内使用，也不应写入文件。
  assert.ok(!JSON.stringify(first.view).includes('secret-token-abc'));

  phase = 2;
  const second = await service.sync();
  assert.equal(second.outcome, 'ok');
  assert.equal(second.view.snapshot.keys.length, 2, '缺失旧 Key 元数据不应被删除');
  const d1chat = second.view.snapshot.facts.filter(f => f.d === d1 && f.m === 'deepseek-chat' && f.a === keyA.keyScope);
  assert.equal(d1chat.find(f => f.k === 'cacheHit').v, 150, '整窗替换应写入新值而不是累加');
  assert.equal(d1chat.length, 3);
  const req = second.view.snapshot.requests.find(r => r.d === d1 && r.m === 'deepseek-chat' && r.a === keyA.keyScope);
  assert.equal(req.r, 5);
  // 整窗替换：本次成功窗口（03-01 至 03-15）内官方不再返回的旧事实不得残留。
  assert.equal(second.view.snapshot.facts.length, 3);
  assert.equal(second.view.snapshot.facts.some(f => f.m === 'deepseek-reasoner'), false);
  assert.equal(second.view.snapshot.facts.some(f => f.d === d2), false);
  const keyAfter = second.view.snapshot.keys.find(k => k.keyScope === keyA.keyScope);
  assert.equal(keyAfter.statusNote, 'active');
  const untrackedAfter = second.view.snapshot.keys.find(k => k.label === '未标注 API');
  assert.equal(untrackedAfter.statusNote, 'historical');
  assert.equal(second.view.snapshot.lastAttempt.outcome, 'ok');
  assert.ok(second.view.snapshot.lastSuccessfulSyncAt);

  // 旧代数文件保留且在清理策略内；manifest 校验一致。
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.generation, 2);
  assert.equal(manifest.recordCount, countSnapshotRecords(second.view.snapshot));
  const storedSnapshot = JSON.parse(await readFile(join(root, manifest.snapshot), 'utf8'));
  assert.equal(validateSnapshot(storedSnapshot), null);
  assert.equal(storedSnapshot.accountKey.startsWith('a_'), true);
  const gens = (await readdir(join(root, 'snapshots'))).filter(n => n.endsWith('.json'));
  assert.equal(gens.length, 2);
  await rm(root, { recursive: true, force: true });
});

test('同步：缺少 tracking_id 的多个 Key 通过脱敏敏感串/名称区分，不合并也不落盘原值', async () => {
  const root = await makeTemp();
  const d1 = TODAY;
  const fetchImpl = makeFetch(call => {
    if (call.isCost) return emptyCostPayload();
    const payload = payloadFor({ buckets: [bucket(d1, { hit: 1, miss: 2, out: 3, req: 1 })] });
    const template = payload.data.biz_data.series[0];
    payload.data.biz_data.series = [
      { ...template, api_key: { tracking_id: null, name: '', sensitive_id: 'sk-****a1b2', valid: true }, buckets: [bucket(d1, { hit: 1, miss: 0, out: 0, req: 1 })] },
      { ...template, api_key: { tracking_id: null, name: '', sensitive_id: 'sk-****c3d4', valid: true }, buckets: [bucket(d1, { hit: 0, miss: 2, out: 0, req: 1 })] },
      { ...template, api_key: { tracking_id: null, name: '备用 Key', sensitive_id: '', valid: true }, buckets: [bucket(d1, { hit: 0, miss: 0, out: 3, req: 1 })] },
    ];
    return payload;
  });
  const service = serviceFor(root, fetchImpl, { startDate: TODAY });
  const result = await service.sync();
  assert.equal(result.outcome, 'ok');
  const keys = result.view.snapshot.keys;
  assert.equal(keys.length, 3, '多个空 tracking_id Key 不应合并');
  assert.equal(new Set(keys.map(k => k.keyScope)).size, 3);
  assert.equal(keys.some(k => k.maskedHint === '…a1b2'), true);
  assert.equal(keys.some(k => k.maskedHint === '…c3d4'), true);
  assert.equal(keys.some(k => k.label === '备用 Key'), true);
  const files = await walkText(root);
  for (const file of files) {
    assert.ok(!file.text.includes('sk-****a1b2'));
    assert.ok(!file.text.includes('sk-****c3d4'));
  }
  await rm(root, { recursive: true, force: true });
});

test('同步：费用随窗口写入、多币种分别保存、整窗替换与失败保留', async () => {
  const root = await makeTemp();
  const d1 = '2026-03-05';
  const d2 = '2026-03-06';
  let phase = 1;
  const fetchImpl = makeFetch(call => {
    if (!call.isCost) {
      return payloadFor({ buckets: [bucket(d1, { hit: 1, miss: 2, out: 3, req: 1 }), bucket(d2, { hit: 4, miss: 5, out: 6, req: 2 })] });
    }
    if (phase === 1) {
      const payload = costPayloadFor({ currency: 'CNY', buckets: [costBucket(d1, '0.1'), costBucket(d1, '0.2'), costBucket(d2, 1.5)] });
      payload.data.biz_data.data.push({
        currency: 'USD',
        series: [{ api_key: payload.data.biz_data.data[0].series[0].api_key, model: 'deepseek-chat', buckets: [costBucket(d1, 0.25)] }],
      });
      return payload;
    }
    if (phase === 2) {
      // 新一次整窗：d2 与 USD 不再返回，应被整窗替换清除。
      return costPayloadFor({ currency: 'CNY', buckets: [costBucket(d1, '2.75')] });
    }
    if (phase === 3) return new Response('cost down', { status: 503 });
    return costPayloadFor({ currency: 'CNY', buckets: [] });
  });
  const service = serviceFor(root, fetchImpl, { startDate: '2026-03-01', syncChunkDays: 30 });
  const first = await service.sync();
  assert.equal(first.outcome, 'ok');
  const costsFirst = first.view.snapshot.costs;
  assert.equal(costsFirst.length, 3);
  assert.equal(costsFirst.find(c => c.c === 'CNY' && c.d === d1).v, '0.3', '0.1 + 0.2 十进制精确相加');
  assert.equal(costsFirst.find(c => c.c === 'CNY' && c.d === d2).v, '1.5');
  assert.equal(costsFirst.find(c => c.c === 'USD' && c.d === d1).v, '0.25');
  assert.equal(first.view.snapshot.costs.some(c => 'tracking_id' in c || 'sensitive_id' in c), false);

  phase = 2;
  const second = await service.sync();
  assert.equal(second.outcome, 'ok');
  const costsSecond = second.view.snapshot.costs;
  assert.equal(costsSecond.length, 1);
  assert.equal(costsSecond[0].v, '2.75');
  assert.equal(costsSecond[0].c, 'CNY');

  phase = 3;
  const failed = await service.sync();
  assert.equal(failed.outcome, 'error');
  assert.equal(failed.view.snapshot.costs.length, 1, '费用端点失败时不清空旧费用');
  assert.equal(failed.view.snapshot.costs[0].v, '2.75');
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  const stored = JSON.parse(await readFile(join(root, manifest.snapshot), 'utf8'));
  assert.equal(validateSnapshot(stored), null);
  await rm(root, { recursive: true, force: true });
});

test('同步：部分失败保留成功分段与旧值；全部失败/认证失效不清空历史', async () => {
  const root = await makeTemp();
  const d1 = '2026-03-05';
  const d2 = '2026-03-12';
  let mode = 'initial';
  const chunk1Threshold = localMidnightEpoch('2026-03-11', TZ_SEC);
  const fetchImpl = makeFetch(async call => {
    if (mode === 'initial') {
      return payloadFor({ buckets: [bucket(d1, { hit: 1, miss: 2, out: 3, req: 1 }), bucket(d2, { hit: 4, miss: 5, out: 6, req: 2 })] });
    }
    if (mode === 'partial') {
      // 第一段（3/01–3/10）双端点成功；第二段（3/11–3/15）双端点失败。
      if (Number(call.start) < chunk1Threshold) {
        return payloadFor({ buckets: [bucket(d1, { hit: 10, miss: 2, out: 3, req: 1 })] });
      }
      return new Response('error', { status: 500 });
    }
    if (mode === 'allfail') return new Response('error', { status: 500 });
    if (mode === 'auth') {
      return new Response(JSON.stringify({ code: 40003, data: { biz_code: 40003, biz_data: {} } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    return payloadFor({ buckets: [] });
  });
  const service = serviceFor(root, fetchImpl, { syncChunkDays: 10 });
  const first = await service.sync();
  assert.equal(first.outcome, 'ok');
  assert.equal(first.view.snapshot.facts.length, 6);
  const before = clone(first.view.snapshot.facts);

  mode = 'partial';
  const partial = await service.sync();
  assert.equal(partial.outcome, 'partial');
  assert.equal(partial.failedWindows.length, 1);
  assert.equal(partial.successfulWindows, 1);
  assert.ok(partial.view.snapshot.facts.some(f => f.d === d1 && f.k === 'cacheHit' && f.v === 10));
  assert.ok(partial.view.snapshot.facts.some(f => f.d === d2 && f.k === 'cacheHit' && f.v === 4), '失败段保留旧值');
  assert.equal(partial.view.snapshot.lastAttempt.outcome, 'partial');
  assert.equal(partial.view.snapshot.lastSuccessfulSyncAt, first.view.snapshot.lastSuccessfulSyncAt, '部分成功不得推进 lastSuccessfulSyncAt');
  assert.ok(partial.view.snapshot.lastPartialSuccessAt, '部分成功记录 lastPartialSuccessAt');
  assert.ok(partial.view.snapshot.coverageGaps.length >= 1, '部分成功记录覆盖缺口');
  const afterPartial = clone(partial.view.snapshot.facts);

  mode = 'allfail';
  const allFail = await service.sync();
  assert.equal(allFail.outcome, 'error');
  assert.deepEqual(allFail.view.snapshot.facts, afterPartial);
  assert.equal(allFail.view.snapshot.lastAttempt.outcome, 'error');
  assert.ok(allFail.view.snapshot.lastSuccessfulSyncAt);

  mode = 'auth';
  const authFail = await service.sync();
  assert.equal(authFail.outcome, 'auth');
  assert.deepEqual(authFail.view.snapshot.facts, afterPartial);
  assert.equal(authFail.view.snapshot.lastAttempt.outcome, 'auth');

  // session 为空：SIGNED_OUT 且历史保留。
  const signedOut = serviceFor(root, fetchImpl, { session: null });
  const out = await signedOut.sync();
  assert.equal(out.outcome, 'auth');
  assert.equal(out.code, 'SIGNED_OUT');
  assert.deepEqual(out.view.snapshot.facts, afterPartial);

  // 401 响应分类为认证失效。
  const auth401 = serviceFor(root, makeFetch(() => new Response('denied', { status: 401 })));
  const r401 = await auth401.sync();
  assert.equal(r401.outcome, 'auth');
  assert.deepEqual(r401.view.snapshot.facts, afterPartial);
  await rm(root, { recursive: true, force: true });
});

test('同步：429/5xx 重试；可取消；适配失败不改值', async () => {
  const root = await makeTemp();
  let calls = 0;
  const fetchImpl = makeFetch(async call => {
    calls += 1;
    if (calls === 1) return new Response('slow down', { status: 429, headers: { 'retry-after': '0.01' } });
    if (calls === 2) return new Response('oops', { status: 503 });
    return payloadFor({ buckets: [bucket(TODAY, { hit: 7, miss: 8, out: 9, req: 1 })] });
  });
  const shortService = new TokenStatisticsService({
    dataRoot: root,
    accountProvider: { getPlatformSession: async () => ({ origin: 'https://platform.deepseek.com', token: 't', userId: 'user-raw-123', requestHeaders: {} }) },
    fetchImpl,
    now: () => NOW,
    startDate: TODAY,
    syncChunkDays: 30,
    requestTimeoutMs: 500,
    retryBaseMs: 2,
  });
  const ok = await shortService.sync();
  assert.equal(ok.outcome, 'ok');
  // 第一窗 amount 请求共 3 次（429 → 503 → 成功），随后 cost 请求 1 次。
  assert.equal(calls, 4);
  assert.equal(fetchImpl.calls.filter(c => c.isCost).length, 1);
  assert.equal(ok.view.snapshot.facts.reduce((s, f) => s + f.v, 0), 24);

  // 适配失败：平台返回缺失叶子字段，旧数据保持不变。
  const badService = serviceFor(root, makeFetch(() => {
    const bad = payloadFor({ buckets: [bucket(TODAY, { hit: 1, miss: 1, out: 1, req: 1 })] });
    delete bad.data.biz_data.series[0].buckets[0].usage.RESPONSE_TOKEN;
    return bad;
  }), { startDate: TODAY });
  const bad = await badService.sync();
  assert.equal(bad.outcome, 'error');
  assert.equal(bad.code, 'FORMAT_CHANGED');
  assert.equal(bad.view.snapshot.facts.reduce((s, f) => s + f.v, 0), 24);

  // 取消：在请求挂起时取消，返回 cancelled，不把未知当成 0。
  let release;
  let slowCalls = 0;
  const slowFetch = async (url) => {
    slowCalls += 1;
    if (slowCalls === 1) return new Promise(resolve => { release = resolve; });
    return jsonResponse(String(url).includes('/cost') ? emptyCostPayload() : emptyAmountPayload());
  };
  const cancelService = serviceFor(root, slowFetch, { startDate: TODAY });
  const pending = cancelService.sync();
  await new Promise(r => setTimeout(r, 20));
  const cancelled = cancelService.cancelSync();
  assert.equal(cancelled.cancelled, true);
  await new Promise(r => setTimeout(r, 20));
  if (release) release(jsonResponse(payloadFor({ buckets: [] })));
  const result = await pending;
  assert.equal(result.outcome, 'cancelled');
  assert.equal(result.view.snapshot.lastAttempt.outcome, 'cancelled');
  assert.equal(result.view.snapshot.facts.reduce((s, f) => s + f.v, 0), 24, '取消不清空历史');
  await rm(root, { recursive: true, force: true });
});

test('偏好持久化与清理：只写插件自己的文件', async () => {
  const root = await makeTemp();
  const service = serviceFor(root, makeFetch(() => payloadFor({ buckets: [] })), { startDate: TODAY });
  await service.sync();
  const saved = await service.savePreferences({
    timeRange: { mode: '30d' },
    models: { mode: 'selected', selected: ['deepseek-chat', 'deepseek-chat'] },
    apiKeys: { mode: 'selected', selected: [] },
    tokenMode: 'multi',
    tokenKinds: ['input', 'output'],
    unit: { kind: 'custom', name: '万', coefficient: '10000' },
    averageBasis: 'naturalDay',
  });
  assert.deepEqual(saved.timeRange, { mode: '30d', start: null, end: null });
  assert.equal(saved.tokenMode, 'multi');
  assert.deepEqual(saved.tokenKinds, ['input', 'output']);
  assert.deepEqual(saved.unit, { kind: 'custom', name: '万', coefficient: '10000' });
  assert.equal(saved.averageBasis, 'naturalDay');
  const view = await service.getView();
  assert.deepEqual(view.preferences.tokenKinds, ['input', 'output']);
  assert.equal(view.preferences.unit.coefficient, '10000');
  // 新建服务从磁盘读取旧偏好字段（v1.0.0 的 tokenKind）也兼容。
  const prefsFile = join(root, 'preferences.json');
  await writeFile(prefsFile, JSON.stringify({ schemaVersion: 1, tokenKind: 'cacheHit', unit: 'billion' }));
  const loadedLegacy = await service.getView();
  assert.equal(loadedLegacy.preferences.tokenMode, 'single');
  assert.deepEqual(loadedLegacy.preferences.tokenKinds, ['cacheHit']);
  assert.equal(loadedLegacy.preferences.unit, 'billion');

  // 账号切换时 Host 重置选择类偏好，保留展示偏好。
  const switched = serviceFor(root, makeFetch(() => payloadFor({ buckets: [] })), {
    session: { origin: 'https://platform.deepseek.com', token: 't2', userId: 'other-user', requestHeaders: {} },
    startDate: TODAY,
  });
  await switched.sync();
  const after = await switched.getView();
  assert.equal(after.preferences.timeRange.mode, 'all');
  assert.equal(after.preferences.models.mode, 'all');
  assert.equal(after.preferences.apiKeys.mode, 'all');
  assert.equal(after.preferences.unit, 'billion');
  assert.equal(after.preferences.tokenMode, 'single');
  assert.deepEqual(after.preferences.tokenKinds, ['cacheHit']);
  await rm(root, { recursive: true, force: true });
});

test('保存位置：校验、复制迁移校验、已有数据需确认、不可用不回退空库', async () => {
  const root = await makeTemp('dsh-token-root-');
  const dataRoot = join(root, 'default');
  const target = join(root, 'custom-target');
  const nonEmpty = join(root, 'non-empty');
  await mkdir(target, { recursive: true });
  await mkdir(nonEmpty, { recursive: true });
  await writeFile(join(nonEmpty, 'keep.txt'), 'do not touch');
  await writeFile(join(root, 'not-a-dir'), 'keep');
  await writeFile(join(root, 'keep.txt'), 'do not delete');

  const service = serviceFor(dataRoot, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 10, miss: 20, out: 30, req: 1 })] })), { startDate: TODAY });
  const first = await service.sync();
  assert.equal(first.outcome, 'ok');
  const originalFacts = clone(first.view.snapshot.facts);
  const originalSecret = await readFile(join(dataRoot, 'secrets.json'), 'utf8');

  assert.equal((await service.validateStorage(join(root, 'missing-dir'))).status, 'missing');
  assert.equal((await service.validateStorage(join(root, 'not-a-dir'))).status, 'invalid');
  assert.equal((await service.validateStorage('relative/path')).status, 'invalid');
  const available = await service.validateStorage(target);
  assert.equal(available.status, 'available');
  assert.equal(available.valid, true);

  // 非空且无插件 manifest 的目录：拒绝，不能判断可用后覆盖其中文件。
  const rejected = await service.validateStorage(nonEmpty);
  assert.equal(rejected.status, 'not_empty');
  assert.equal(rejected.valid, false);
  await assert.rejects(() => service.migrateStorage({ path: nonEmpty, mode: 'copy' }), /空文件夹|DIR_NOT_EMPTY/);
  assert.equal(await readFile(join(nonEmpty, 'keep.txt'), 'utf8'), 'do not touch');

  const migrated = await service.migrateStorage({ path: target, mode: 'copy' });
  assert.equal(migrated.status, 'migrated');
  assert.equal(migrated.view.storage.mode, 'custom');
  assert.equal(migrated.view.storage.status, 'ok');
  assert.deepEqual(migrated.view.snapshot.facts, originalFacts);
  // 迁移会复制密钥文件，目标位置可直接解析同一份快照。
  assert.equal(await readFile(join(target, 'secrets.json'), 'utf8'), originalSecret);
  assert.equal((await readFile(join(target, 'manifest.json'), 'utf8')).length > 0, true);
  assert.equal((await service.validateStorage(target)).status, 'has_data');
  const targetInspection = await service.validateStorage(target);
  assert.equal(typeof targetInspection.summary.costCount, 'number');
  // 旧默认位置文件仍保留。
  assert.equal((await stat(join(dataRoot, 'manifest.json'))).isFile(), true);

  // 切换到一个已含有效数据的位置：必须确认后使用，不能覆盖。
  const other = await makeTemp('dsh-token-other-');
  const otherService = serviceFor(other, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 99, miss: 1, out: 1, req: 1 })] })), { startDate: TODAY });
  await otherService.sync();
  const confirm = await service.migrateStorage({ path: other, mode: 'auto' });
  assert.equal(confirm.status, 'needs_confirm');
  const used = await service.migrateStorage({ path: other, mode: 'use' });
  assert.equal(used.status, 'switched');
  assert.equal(used.view.snapshot.facts.find(f => f.k === 'cacheHit').v, 99);
  // 源位置数据未被覆盖。
  assert.equal(JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8')).recordCount > 0, true);

  // 目标损坏或格式不符要拒绝，指针不变。
  const badTarget = join(root, 'bad-target');
  await mkdir(badTarget);
  await writeFile(join(badTarget, 'manifest.json'), '{"schemaVersion":99}');
  const bad = await service.validateStorage(badTarget);
  assert.equal(bad.status, 'incompatible');
  await assert.rejects(() => service.migrateStorage({ path: badTarget, mode: 'copy' }), /不兼容|版本/);

  // 当前自定义位置不可用：不能回退到默认位置显示 0。
  await rename(other, `${other}-moved`);
  const unavailable = await service.getView();
  assert.equal(unavailable.storage.status, 'unavailable');
  assert.equal(unavailable.storage.kind, 'dir_missing');
  assert.equal(unavailable.snapshot, null);
  // 错误的迁移不能改指针：仍处于不可用，直到恢复默认。
  const restored = await service.restoreDefault();
  assert.equal(restored.status, 'restored');
  assert.equal(restored.view.storage.mode, 'default');
  assert.equal(restored.view.storage.status, 'ok');
  // 默认位置仍是第一次迁移前的数据（保留备份）。
  assert.deepEqual(restored.view.snapshot.facts, originalFacts);

  // 损坏 manifest 的读取：返回 data corrupt 而非空库。
  const corruptRoot = join(root, 'corrupt');
  await cp(dataRoot, corruptRoot, { recursive: true });
  const manifestPath = join(corruptRoot, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.sha256 = '0'.repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const corruptService = serviceFor(corruptRoot, makeFetch(() => payloadFor({ buckets: [] })));
  const corruptView = await corruptService.getView();
  assert.equal(corruptView.storage.status, 'unavailable');
  assert.equal(corruptView.storage.code, 'DATA_CORRUPT');
  assert.equal(corruptView.snapshot, null);

  await rm(root, { recursive: true, force: true });
  await rm(other + '-moved', { recursive: true, force: true });
  await rm(other, { recursive: true, force: true });
});

test('迁移进行中拒绝同步/切换；本地数据可重启读取', async () => {
  const root = await makeTemp();
  const target = join(root, 'moved');
  await mkdir(target);
  let release;
  let slowCalls = 0;
  const slowFetch = async (url) => {
    slowCalls += 1;
    if (slowCalls === 1) return new Promise(resolve => { release = resolve; });
    return jsonResponse(String(url).includes('/cost') ? emptyCostPayload() : emptyAmountPayload());
  };
  const service = serviceFor(join(root, 'root'), slowFetch, { startDate: TODAY, syncChunkDays: 30 });
  const pending = service.sync();
  await new Promise(r => setTimeout(r, 20));
  await assert.rejects(() => service.migrateStorage({ path: target, mode: 'copy' }), /正在同步/);
  assert.equal(typeof release, 'function');
  release(jsonResponse(payloadFor({ buckets: [] })));
  const result = await pending;
  assert.equal(result.outcome, 'ok');
  // 重新创建服务读取同一数据根（模拟重启）。
  const restarted = serviceFor(join(root, 'root'), makeFetch(() => payloadFor({ buckets: [] })));
  const view = await restarted.getView();
  assert.equal(view.storage.status, 'ok');
  assert.equal(view.snapshot.hasSynced, true);
  await rm(root, { recursive: true, force: true });
});

test('默认保存位置：环境变量绝对路径优先，否则 Windows 使用用户本地应用数据目录', () => {
  assert.equal(WINDOWS_PREVIOUS_DATA_ROOT, 'D:\\DSH-Token-Statistics');
  assert.equal(defaultDataRoot({ LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' }, 'win32'), join('C:\\Users\\demo\\AppData\\Local', 'dsh-token-statistics'));
  assert.equal(defaultDataRoot({ USERPROFILE: 'C:\\Users\\demo' }, 'win32'), join('C:\\Users\\demo\\AppData\\Local', 'dsh-token-statistics'));
  assert.equal(defaultDataRoot({ DSH_TOKEN_STATISTICS_DATA_DIR: 'D:\\workspace\\token-data', LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' }, 'win32'), resolve('D:\\workspace\\token-data'));
  assert.equal(defaultDataRoot({ DSH_TOKEN_STATISTICS_DATA_DIR: 'relative\\data', LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' }, 'win32'), join('C:\\Users\\demo\\AppData\\Local', 'dsh-token-statistics'));
  assert.equal(defaultLegacyDataRoot({ LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' }, 'win32'), 'D:\\DSH-Token-Statistics');
  assert.equal(defaultLegacyDataRoot({ LOCALAPPDATA: 'C:\\old' }, 'linux'), null);
});

test('旧默认目录安全导入：只在新根为空时复制有效数据，旧目录保持不动', async () => {
  const root = await makeTemp('dsh-token-legacy-import-');
  const legacy = join(root, 'legacy-localappdata');
  const next = join(root, 'DSH-Token-Statistics');
  const fetchImpl = makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 10, miss: 20, out: 30, req: 2 })] }));
  const oldService = serviceFor(legacy, fetchImpl, { startDate: TODAY });
  const synced = await oldService.sync();
  assert.equal(synced.outcome, 'ok');
  const originalFacts = clone(synced.view.snapshot.facts);
  const oldManifest = await readFile(join(legacy, 'manifest.json'), 'utf8');
  const oldSecret = await readFile(join(legacy, 'secrets.json'), 'utf8');
  const oldEntries = (await readdir(legacy)).sort();

  const upgraded = new TokenStatisticsService({
    dataRoot: next,
    legacyDataRoot: legacy,
    accountProvider: { getPlatformSession: async () => ({ origin: 'https://platform.deepseek.com', token: 'secret-token-abc', userId: 'u' }) },
    fetchImpl: makeFetch(() => { throw new Error('读取迁移数据不应再次请求平台'); }),
    now: () => NOW,
    startDate: TODAY,
  });
  const view = await upgraded.getView();
  assert.equal(view.storage.status, 'ok');
  assert.equal(view.storage.mode, 'default');
  assert.equal(view.storage.path, next);
  assert.equal(view.storage.defaultPath, next);
  assert.deepEqual(view.snapshot.facts, originalFacts);
  assert.equal(await readFile(join(next, 'manifest.json'), 'utf8'), oldManifest);
  assert.equal(await readFile(join(next, 'secrets.json'), 'utf8'), oldSecret);
  // 旧默认目录只读保留，未被删除或改写；新根不是指向旧目录的链接/副本引用。
  assert.equal(await readFile(join(legacy, 'manifest.json'), 'utf8'), oldManifest);
  assert.equal(await readFile(join(legacy, 'secrets.json'), 'utf8'), oldSecret);
  assert.deepEqual((await readdir(legacy)).sort(), oldEntries);

  // 第二次打开：新根已有数据，不再导入；临时导入目录也不残留。
  const reopened = await upgraded.getView();
  assert.deepEqual(reopened.snapshot.facts, originalFacts);
  assert.deepEqual((await readdir(root)).sort(), ['DSH-Token-Statistics', 'legacy-localappdata']);
  await rm(root, { recursive: true, force: true });
});

test('旧默认目录导入边界：新根已有数据不覆盖；旧自定义保存位置继续生效；损坏旧索引不静默丢数据', async () => {
  const root = await makeTemp('dsh-token-legacy-edge-');
  const accountProvider = { getPlatformSession: async () => ({ origin: 'https://platform.deepseek.com', token: 'secret-token-abc', userId: 'u' }) };

  // 新 D 盘根已有自己的数据：优先保留，不拿旧根覆盖。
  const legacyA = join(root, 'legacy-a');
  const nextA = join(root, 'next-a');
  await serviceFor(legacyA, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 1, miss: 1, out: 1, req: 1 })] })), { startDate: TODAY }).sync();
  const ownA = await serviceFor(nextA, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 99, miss: 1, out: 1, req: 1 })] })), { startDate: TODAY }).sync();
  const kept = new TokenStatisticsService({ dataRoot: nextA, legacyDataRoot: legacyA, accountProvider, now: () => NOW, startDate: TODAY });
  const keptView = await kept.getView();
  assert.equal(keptView.snapshot.facts.find(f => f.k === 'cacheHit').v, 99);
  assert.deepEqual(keptView.snapshot.facts, ownA.view.snapshot.facts);

  // 旧版保存过自定义保存位置：尊重旧指针，不把旧目录当作待导入的默认数据。
  const legacyB = join(root, 'legacy-b');
  const nextB = join(root, 'next-b');
  const custom = join(root, 'custom');
  await mkdir(custom);
  const oldB = serviceFor(legacyB, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 7, miss: 2, out: 1, req: 1 })] })), { startDate: TODAY });
  await oldB.sync();
  await oldB.migrateStorage({ path: custom, mode: 'copy' });
  const withPointer = new TokenStatisticsService({ dataRoot: nextB, legacyDataRoot: legacyB, accountProvider, now: () => NOW, startDate: TODAY });
  const info = await withPointer.getStorageInfo();
  assert.equal(info.isCustom, true);
  assert.equal(info.dir, custom);
  assert.equal((await withPointer.getView()).snapshot.facts.find(f => f.k === 'cacheHit').v, 7);

  // 旧索引损坏：明确报告不可用且不创建新的 D 盘默认库来伪装成空数据/新数据。
  const legacyC = join(root, 'legacy-c');
  const nextC = join(root, 'next-c');
  await serviceFor(legacyC, makeFetch(() => payloadFor({ buckets: [bucket(TODAY, { hit: 1, miss: 1, out: 1, req: 1 })] })), { startDate: TODAY }).sync();
  const manifestPath = join(legacyC, 'manifest.json');
  const badManifest = await readFile(manifestPath, 'utf8');
  await writeFile(manifestPath, badManifest.replace(/"sha256"\s*:\s*"[0-9a-f]+"/, `"sha256": "${'0'.repeat(64)}"`));
  const corruptOld = await readFile(manifestPath, 'utf8');
  const blocked = new TokenStatisticsService({ dataRoot: nextC, legacyDataRoot: legacyC, accountProvider, now: () => NOW, startDate: TODAY });
  await assert.rejects(() => blocked.getStorageInfo(), error => error instanceof ServiceError && error.code === 'LEGACY_DATA_CORRUPT');
  assert.equal(await readFile(manifestPath, 'utf8'), corruptOld);
  await assert.rejects(() => stat(nextC), { code: 'ENOENT' });
  await rm(root, { recursive: true, force: true });
});

test('安全：拒绝非官方 origin 且不携带凭据请求；拒绝未知桶粒度', async () => {
  const root = await makeTemp();
  let called = false;
  const service = new TokenStatisticsService({
    dataRoot: root,
    startDate: TODAY,
    now: () => NOW,
    accountProvider: {
      getPlatformSession: async () => ({
        origin: 'https://evil.example',
        token: 'secret-token-xyz',
        userId: 'user-raw-123',
        requestHeaders: { authorization: 'Bearer secret' },
      }),
    },
    fetchImpl: async () => {
      called = true;
      throw new Error('should not request a non-official origin');
    },
  });
  const result = await service.sync();
  assert.equal(called, false, '非官方 origin 不应发出网络请求');
  assert.equal(result.outcome, 'auth');
  assert.equal(result.code, 'AUTH_PROTOCOL');
  const files = await readdir(root);
  for (const name of files) {
    if (!name.endsWith('.json')) continue;
    const content = await readFile(join(root, name), 'utf8');
    assert.ok(!content.includes('secret-token-xyz'));
    assert.ok(!content.includes('user-raw-123'));
  }
  await rm(root, { recursive: true, force: true });

  const meta = { keyScope: 'k_' + 'a'.repeat(24), label: 'N', maskedHint: '…abcd', firstSeenAt: 'x', lastSeenAt: 'x', statusNote: 'active' };
  const oddBucket = payloadFor({ bucket: 1800, buckets: [] });
  assert.throws(() => parseAmountPayload(oddBucket, {
    windowStart: '2026-03-01',
    windowEnd: '2026-03-10',
    tzOffsetSeconds: TZ_SEC,
    mapApiKey: () => meta,
  }), AdapterError);
});
