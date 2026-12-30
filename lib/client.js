window.__ModuleLoader__.load({
  id: "dsh-token-statistics",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;

    const NS = "token-statistics";
    const PANEL_ID = "token-statistics";
    const API_BASE = "/api/token-statistics";

    const KIND_LABEL = {
      total: "总 Token",
      input: "输入 Token",
      output: "输出 Token",
      cacheHit: "缓存命中",
      cacheMiss: "缓存未命中",
    };
    const KIND_LEAVES = {
      total: ["cacheHit", "cacheMiss", "output"],
      input: ["cacheHit", "cacheMiss"],
      output: ["output"],
      cacheHit: ["cacheHit"],
      cacheMiss: ["cacheMiss"],
    };
    const TOKEN_TYPE_OPTIONS = [
      ["total", "总 Token", "缓存命中 + 缓存未命中 + 输出"],
      ["input", "输入 Token", "缓存命中 + 缓存未命中"],
      ["output", "输出 Token", "模型输出"],
      ["cacheHit", "缓存命中", "命中缓存的输入"],
      ["cacheMiss", "缓存未命中", "未命中缓存的输入"],
    ];
    const BUILTIN_UNITS = [
      { id: "raw", label: "原始值", short: "", coefficient: 1 },
      { id: "million", label: "百万", short: "M", coefficient: 1e6 },
      { id: "tenMillion", label: "千万", short: "千万", coefficient: 1e7 },
      { id: "hundredMillion", label: "亿", short: "亿", coefficient: 1e8 },
      { id: "billion", label: "十亿", short: "十亿", coefficient: 1e9 },
    ];
    const BUILTIN_UNIT_MAP = Object.fromEntries(BUILTIN_UNITS.map(u => [u.id, u]));
    const DECIMAL_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;
    const TYPE_ROWS = [
      { key: "cacheHit", label: "缓存命中", color: "var(--ts-c-hit)" },
      { key: "cacheMiss", label: "缓存未命中", color: "var(--ts-c-miss)" },
      { key: "output", label: "输出", color: "var(--ts-c-out)" },
    ];
    const MIN_STACK_SEGMENT_HEIGHT = 4;
    const AVG_LABEL = {
      activeDay: "平均每个活跃日",
      naturalDay: "平均每个自然日",
      perRequest: "平均每次请求",
    };
    const TIME_LABEL = {
      all: "全部时间",
      "7d": "近 7 天",
      "30d": "近 30 天",
      "90d": "近 90 天",
      thisMonth: "本月",
      lastMonth: "上月",
    };
    const TIME_OPTIONS = [
      ["all", "全部时间"],
      ["7d", "近 7 天"],
      ["30d", "近 30 天"],
      ["90d", "近 90 天"],
      ["thisMonth", "本月"],
      ["lastMonth", "上月"],
    ];
    const TREND_CHART_OPTIONS = [
      { id: "multiLine", label: "多系列折线", hint: "各类走势 · 独立纵轴" },
      { id: "smallMultiples", label: "小多图分面", hint: "总量 + 各类分面" },
      { id: "stackedCost", label: "堆叠柱 + 花费", hint: "每日构成与官方花费" },
      { id: "calendarHeatmap", label: "日历热力图", hint: "月度分布 + 当日详情" },
      { id: "bubbleScatter", label: "气泡散点", hint: "请求数 × 总量 · 花费气泡" },
      { id: "modelDateHeatmap", label: "模型 × 日期热力", hint: "模型强弱迁移" },
      { id: "weekdayDistribution", label: "周内分布", hint: "箱线图 + 每日散点" },
      { id: "weekDumbbell", label: "周环比哑铃", hint: "本周 vs 上周" },
      { id: "mirroredBars", label: "双轴镜像柱", hint: "上 Token · 下花费" },
      { id: "cumulativeIncrement", label: "累计 + 每日增量", hint: "累计进度 · 日均线" },
      { id: "modelRankBump", label: "模型排名坡道", hint: "排名变化与反超" },
      { id: "volatilityBand", label: "波动区间", hint: "每日 + 7 日均值与范围" },
      { id: "radialCalendar", label: "径向月历", hint: "月历环形堆叠柱" },
    ];
    const TREND_CHART_IDS = new Set(TREND_CHART_OPTIONS.map(item => item.id));
    const DEFAULT_TREND_CHART = "stackedCost";
    const MODEL_CHART_COLORS = ["#4d6bfe", "#27a37a", "#9a78ef", "#f59e0b", "#e3617a", "#3b9bd6"];

    function normalizeTrendChart(value) {
      return TREND_CHART_IDS.has(value) ? value : DEFAULT_TREND_CHART;
    }

    function normalizeTrendCharts(raw) {
      const list = [];
      if (Array.isArray(raw)) {
        for (const value of raw) {
          if (TREND_CHART_IDS.has(value) && !list.includes(value)) list.push(value);
        }
      } else if (TREND_CHART_IDS.has(raw)) {
        list.push(raw);
      }
      return list.length ? list : [DEFAULT_TREND_CHART];
    }

    function selectedTrendCharts(prefs) {
      const raw = prefs && Array.isArray(prefs.trendCharts) ? prefs.trendCharts : (prefs && prefs.trendChart);
      const list = normalizeTrendCharts(raw);
      const mode = prefs && prefs.trendChartMode === "multi" ? "multi" : "single";
      return mode === "multi" ? list : [list[0]];
    }

    /* ------------------------------------------------------------------ */
    /* 纯函数：偏好、时间与统计口径                                          */
    /* ------------------------------------------------------------------ */

    function defaultClientPrefs() {
      return {
        schemaVersion: 1,
        timeRange: { mode: "all", start: null, end: null },
        models: { mode: "all", selected: [] },
        apiKeys: { mode: "all", selected: [] },
        tokenMode: "single",
        tokenKinds: ["total"],
        unit: "million",
        averageBasis: "activeDay",
        trendChartMode: "single",
        trendCharts: [DEFAULT_TREND_CHART],
        trendChart: DEFAULT_TREND_CHART,
      };
    }

    function clonePrefs(prefs) {
      return JSON.parse(JSON.stringify(prefs || defaultClientPrefs()));
    }

    function pad2(n) {
      return String(n).padStart(2, "0");
    }

    function dateToStr(dt) {
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    }

    function parseDateStr(value) {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
      const [y, m, d] = value.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
      return dt;
    }

    function addDaysClient(dateStr, days) {
      const dt = parseDateStr(dateStr);
      if (!dt) return dateStr;
      dt.setUTCDate(dt.getUTCDate() + days);
      return dateToStr(dt);
    }

    function dayDiff(a, b) {
      const da = parseDateStr(a);
      const db = parseDateStr(b);
      if (!da || !db) return 0;
      return Math.round((db.getTime() - da.getTime()) / 86400000);
    }

    function todayLocalStr(nowDate) {
      const dt = nowDate || new Date();
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    }

    function dateBoundsForTime(timeRange, today) {
      const tr = timeRange || { mode: "all" };
      if (tr.mode === "all") return { start: "0000-01-01", end: "9999-12-31" };
      if (tr.mode === "7d" || tr.mode === "30d" || tr.mode === "90d") {
        const days = Number(tr.mode.slice(0, -1));
        return { start: addDaysClient(today, -(days - 1)), end: today };
      }
      if (tr.mode === "thisMonth") {
        return { start: `${today.slice(0, 7)}-01`, end: today };
      }
      if (tr.mode === "lastMonth") {
        const [y, m] = today.split("-").map(Number);
        const firstThis = new Date(Date.UTC(y, m - 1, 1));
        const lastPrev = new Date(firstThis.getTime() - 86400000);
        const firstPrev = new Date(Date.UTC(lastPrev.getUTCFullYear(), lastPrev.getUTCMonth(), 1));
        return { start: dateToStr(firstPrev), end: dateToStr(lastPrev) };
      }
      if (tr.mode === "custom") {
        if (!parseDateStr(tr.start) || !parseDateStr(tr.end) || tr.start > tr.end) return null;
        return { start: tr.start, end: tr.end };
      }
      return { start: "0000-01-01", end: "9999-12-31" };
    }

    function snapshotModels(snapshot) {
      const set = new Set();
      if (snapshot) {
        for (const f of snapshot.facts || []) set.add(f.m);
        for (const r of snapshot.requests || []) set.add(r.m);
        for (const c of snapshot.costs || []) set.add(c.m);
      }
      return [...set].sort((a, b) => a.localeCompare(b));
    }

    function snapshotKeyOptions(snapshot) {
      const map = new Map();
      if (snapshot) {
        for (const key of snapshot.keys || []) {
          map.set(key.keyScope, {
            keyScope: key.keyScope,
            label: key.label || "未命名 API",
            maskedHint: key.maskedHint || "",
            statusNote: key.statusNote || "active",
          });
        }
        for (const f of snapshot.facts || []) {
          if (!map.has(f.a)) {
            map.set(f.a, { keyScope: f.a, label: "未标注 API", maskedHint: "", statusNote: "historical" });
          }
        }
        for (const r of snapshot.requests || []) {
          if (!map.has(r.a)) {
            map.set(r.a, { keyScope: r.a, label: "未标注 API", maskedHint: "", statusNote: "historical" });
          }
        }
        for (const c of snapshot.costs || []) {
          if (!map.has(c.a)) {
            map.set(c.a, { keyScope: c.a, label: "未标注 API", maskedHint: "", statusNote: "historical" });
          }
        }
      }
      return [...map.values()].sort((a, b) => {
        if (a.statusNote !== b.statusNote) return a.statusNote === "active" ? -1 : 1;
        return (a.label || "").localeCompare(b.label || "") || a.keyScope.localeCompare(b.keyScope);
      });
    }

    function normalizeDecimalText(raw) {
      if (typeof raw === "number") {
        if (!Number.isFinite(raw)) return null;
        raw = String(raw);
      }
      if (typeof raw !== "string") return null;
      let text = raw.trim();
      if (!text || text.length > 80) return null;
      if (/[eE]/.test(text)) {
        const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
        if (!match) return null;
        const exp = Number(match[4]);
        if (!Number.isSafeInteger(exp) || Math.abs(exp) > 60) return null;
        const digits = match[2] + (match[3] || "");
        const point = match[2].length + exp;
        if (point <= 0) text = `0.${"0".repeat(-point)}${digits}`;
        else if (point >= digits.length) text = `${digits}${"0".repeat(point - digits.length)}`;
        else text = `${digits.slice(0, point)}.${digits.slice(point)}`;
        if (match[1] === "-") text = `-${text}`;
      }
      if (!DECIMAL_PATTERN.test(text)) return null;
      let sign = "";
      if (text[0] === "-" || text[0] === "+") {
        sign = text[0] === "-" ? "-" : "";
        text = text.slice(1);
      }
      let [intPart, fracPart = ""] = text.split(".");
      intPart = intPart.replace(/^0+(?=\d)/, "");
      fracPart = fracPart.replace(/0+$/, "");
      if (intPart === "0" && !fracPart) return "0";
      return `${sign}${intPart}${fracPart ? `.${fracPart}` : ""}`;
    }

    function addDecimalText(left, right) {
      const a = normalizeDecimalText(left);
      const b = normalizeDecimalText(right);
      if (a === null || b === null) return null;
      const scale = Math.max((a.split(".")[1] || "").length, (b.split(".")[1] || "").length);
      const scaleValue = (text) => {
        const negative = text.startsWith("-");
        const body = negative ? text.slice(1) : text;
        const [intPart, fracPart = ""] = body.split(".");
        const value = BigInt(`${intPart}${fracPart.padEnd(scale, "0")}`);
        return negative ? -value : value;
      };
      const sum = scaleValue(a) + scaleValue(b);
      const negative = sum < 0n;
      const digits = (negative ? -sum : sum).toString().padStart(scale + 1, "0");
      const intPart = digits.slice(0, digits.length - scale) || "0";
      const fracPart = scale > 0 ? digits.slice(digits.length - scale).replace(/0+$/, "") : "";
      if (intPart === "0" && !fracPart) return "0";
      return `${negative ? "-" : ""}${intPart}${fracPart ? `.${fracPart}` : ""}`;
    }

    function normalizeUnitName(raw) {
      if (typeof raw !== "string") return "";
      const value = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      return value && value.length <= 16 ? value : "";
    }

    function normalizeClientUnit(raw, fallback = "million") {
      if (typeof raw === "string" && BUILTIN_UNIT_MAP[raw]) return raw;
      if (raw && typeof raw === "object" && raw.kind === "custom") {
        const name = normalizeUnitName(raw.name);
        const coefficient = normalizeDecimalText(raw.coefficient);
        if (name && coefficient && !coefficient.startsWith("-") && coefficient !== "0") {
          const numeric = Number(coefficient);
          if (Number.isFinite(numeric) && numeric > 0 && numeric <= 1e18) {
            return { kind: "custom", name, coefficient };
          }
        }
      }
      return fallback;
    }

    function unitDefinition(unit) {
      const normalized = normalizeClientUnit(unit, "million");
      if (typeof normalized === "string") {
        const def = BUILTIN_UNIT_MAP[normalized];
        return { id: normalized, label: def.label, short: def.short, coefficient: def.coefficient, custom: false };
      }
      return { id: "custom", label: normalized.name, short: normalized.name, coefficient: Number(normalized.coefficient), custom: true };
    }

    function unitLabel(unit) {
      return unitDefinition(unit).label;
    }

    function perUnitTokenLabel(unit) {
      const def = unitDefinition(unit);
      return def.id === "raw" ? "每 1 Token" : `每${def.label} Token`;
    }

    function normalizeTokenPrefsInPlace(prefs) {
      const next = prefs;
      const list = [];
      if (Array.isArray(next.tokenKinds)) {
        for (const kind of next.tokenKinds) {
          if (KIND_LABEL[kind] && !list.includes(kind)) list.push(kind);
        }
      }
      if (!list.length && typeof next.tokenKind === "string" && KIND_LABEL[next.tokenKind]) list.push(next.tokenKind);
      if (!list.length) list.push("total");
      const mode = next.tokenMode === "multi" ? "multi" : "single";
      next.tokenMode = mode;
      next.tokenKinds = mode === "single" ? [list[0]] : list;
      delete next.tokenKind;
      return next;
    }

    function normalizeLookupPrefs(prefs, snapshot) {
      const next = normalizeTokenPrefsInPlace(clonePrefs(prefs));
      next.unit = normalizeClientUnit(next.unit, "million");
      const rawCharts = Array.isArray(next.trendCharts) ? next.trendCharts : next.trendChart;
      let chartList = normalizeTrendCharts(rawCharts);
      const chartMode = next.trendChartMode === "multi" ? "multi" : "single";
      if (chartMode === "single") chartList = [chartList[0]];
      next.trendChartMode = chartMode;
      next.trendCharts = chartList;
      next.trendChart = chartList[0];
      if (!snapshot) return next;
      const models = snapshotModels(snapshot);
      const keys = snapshotKeyOptions(snapshot).map(k => k.keyScope);
      if (next.models.mode === "selected") {
        const selected = (next.models.selected || []).filter(m => models.includes(m));
        next.models = selected.length ? { mode: "selected", selected } : { mode: "all", selected: [] };
      }
      if (next.apiKeys.mode === "selected") {
        const selected = (next.apiKeys.selected || []).filter(k => keys.includes(k));
        next.apiKeys = selected.length ? { mode: "selected", selected } : { mode: "all", selected: [] };
      }
      if (next.timeRange.mode === "custom") {
        const b = dateBoundsForTime(next.timeRange, todayLocalStr());
        if (!b) next.timeRange = { mode: "all", start: null, end: null };
      }
      return next;
    }

    function selectedTokenKinds(prefs) {
      if (Array.isArray(prefs.tokenKinds) && prefs.tokenKinds.length) {
        return prefs.tokenMode === "single" ? [prefs.tokenKinds[0]] : prefs.tokenKinds;
      }
      return prefs.tokenKind && KIND_LABEL[prefs.tokenKind] ? [prefs.tokenKind] : ["total"];
    }

    function tokenSelectionLeaves(prefs) {
      const set = new Set();
      for (const kind of selectedTokenKinds(prefs)) {
        for (const leaf of KIND_LEAVES[kind] || KIND_LEAVES.total) set.add(leaf);
      }
      return set;
    }

    function tokenSelectionLabel(prefs) {
      const kinds = selectedTokenKinds(prefs);
      if (kinds.length === 5) return "全部 Token 类型";
      if (kinds.length === 1) return KIND_LABEL[kinds[0]] || "总 Token";
      if (kinds.includes("total")) return "所选合计 Token";
      if (kinds.length <= 2) return kinds.map(k => KIND_LABEL[k] || k).join(" + ");
      return `已选 ${kinds.length} 类 Token`;
    }

    function formatTokenCount(value, unit) {
      const def = unitDefinition(unit);
      const num = Number.isFinite(value) ? value : 0;
      if (def.id === "raw") {
        return Math.round(num).toLocaleString("en-US");
      }
      const scaled = num / def.coefficient;
      if (scaled === 0) return `0 ${def.short}`;
      const abs = Math.abs(scaled);
      let digits = 2;
      if (abs >= 100) digits = 0;
      else if (abs >= 1) digits = 2;
      else if (abs >= 0.01) digits = 4;
      else digits = 6;
      return `${scaled.toLocaleString("en-US", { maximumFractionDigits: digits })} ${def.short}`;
    }

    function formatMoneyAmount(amount, currency) {
      const num = typeof amount === "number" ? amount : Number(amount);
      if (!Number.isFinite(num)) return "—";
      const abs = Math.abs(num);
      const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
      const code = String(currency || "").toUpperCase();
      const symbol = code === "CNY" ? "¥" : code === "USD" ? "$" : code === "EUR" ? "€" : `${code} `;
      const body = Math.abs(num).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
      return `${num < 0 ? "-" : ""}${symbol}${body}`;
    }

    function costRowsFromFacts(costFacts) {
      const map = new Map();
      for (const row of costFacts || []) {
        const amount = normalizeDecimalText(row.v);
        if (amount === null) continue;
        const previous = map.get(row.c);
        const sum = previous ? addDecimalText(previous.amount, amount) : amount;
        map.set(row.c, {
          amount: sum === null ? amount : sum,
          estimated: (previous && previous.estimated) || row.estimated === true,
        });
      }
      return [...map.entries()]
        .map(([currency, row]) => row.estimated
          ? { currency, amount: row.amount, estimated: true }
          : { currency, amount: row.amount })
        .sort((a, b) => a.currency.localeCompare(b.currency));
    }

    /**
     * 按 Token 占比分摊综合费用，使用 BigInt 计算，保留 12 位小数、四舍五入。
     * 官方费用不区分 Token 类型，因此该结果仅用于部分类型筛选的估算展示。
     */
    function allocateCostAmount(rawAmount, selectedTokens, totalTokens) {
      const amount = normalizeDecimalText(rawAmount);
      if (amount === null || !(selectedTokens > 0) || !(totalTokens > 0)) return null;
      const selected = Math.round(selectedTokens);
      const total = Math.round(totalTokens);
      if (!Number.isSafeInteger(selected) || !Number.isSafeInteger(total) || selected <= 0 || selected > total) return null;
      const negative = amount.startsWith("-");
      const body = negative ? amount.slice(1) : amount;
      if (body === "0") return "0";
      const [intPart, fracPart = ""] = body.split(".");
      const SCALE = 12n;
      const numerator = BigInt(`${intPart}${fracPart}`) * BigInt(selected) * (10n ** SCALE);
      const denominator = (10n ** BigInt(fracPart.length)) * BigInt(total);
      let quotient = numerator / denominator;
      if ((numerator % denominator) * 2n >= denominator) quotient += 1n;
      const digits = quotient.toString().padStart(Number(SCALE) + 1, "0");
      const allocated = normalizeDecimalText(`${digits.slice(0, digits.length - Number(SCALE))}.${digits.slice(-Number(SCALE))}`);
      if (allocated === null || allocated === "0") return "0";
      return `${negative ? "-" : ""}${allocated}`;
    }

    /**
     * 三项互斥叶子全部覆盖时直接返回官方整笔费用（精确合计）；
     * 仅选部分类型时，在同一「日期 × 模型 × API Key × 币种」内按所选 Token / 全部 Token 分摊官方费用。
     */
    function allocatedCostFactsForSelection(costFacts, allFactsInScope, facts, prefs) {
      const leafSet = tokenSelectionLeaves(prefs);
      const complete = ["cacheHit", "cacheMiss", "output"].every(kind => leafSet.has(kind));
      if (complete) return (costFacts || []).map(row => ({ ...row }));
      const totalByScope = new Map();
      const selectedByScope = new Map();
      const scopeKey = row => `${row.d}\u0000${row.m}\u0000${row.a}`;
      for (const row of allFactsInScope) {
        if (!(row.v > 0)) continue;
        const key = scopeKey(row);
        totalByScope.set(key, (totalByScope.get(key) || 0) + row.v);
      }
      for (const row of facts) {
        if (!(row.v > 0)) continue;
        const key = scopeKey(row);
        selectedByScope.set(key, (selectedByScope.get(key) || 0) + row.v);
      }
      const allocated = [];
      for (const row of costFacts || []) {
        const key = scopeKey(row);
        const selected = selectedByScope.get(key) || 0;
        const total = totalByScope.get(key) || 0;
        const value = allocateCostAmount(row.v, selected, total);
        if (value === null) continue;
        allocated.push({ ...row, v: value, estimated: true });
      }
      return allocated;
    }

    function costsAreEstimated(costRows) {
      return (costRows || []).some(row => row.estimated === true);
    }

    function costSummaryText(costRows) {
      if (!costRows || costRows.length === 0) return "";
      return costRows.map(row => formatMoneyAmount(row.amount, row.currency)).join(" / ");
    }

    function formatPerUnitCost(costRow, tokens, unit) {
      if (!costRow || !(tokens > 0)) return null;
      const def = unitDefinition(unit);
      const numeric = Number(costRow.amount);
      if (!Number.isFinite(numeric)) return null;
      const perUnit = numeric / (tokens / def.coefficient);
      if (!Number.isFinite(perUnit)) return null;
      return `${formatMoneyAmount(perUnit, costRow.currency)} / ${def.id === "raw" ? "Token" : `${def.label} Token`}`;
    }

    function costPerUnitSummary(costRows) {
      const items = (costRows || []).map(row => row.perUnit).filter(Boolean);
      return items.length ? items.join(" / ") : null;
    }

    function formatCompactAxis(value) {
      if (value >= 1e9) return `${(value / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
      if (value >= 1e6) return `${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
      if (value >= 1e3) return `${(value / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
      return String(Math.round(value));
    }

    function clampNumber(value, min, max) {
      return Math.max(min, Math.min(max, value));
    }

    // 趋势图缩放：direction < 0 放大（显示更少日期），> 0 缩小（显示更多日期）。
    function zoomDailyRange(range, totalDays, direction, anchorRatio) {
      const total = Math.max(1, Math.round(Number(totalDays) || 0));
      const current = range || {};
      const currentCount = current.count == null
        ? total
        : clampNumber(Math.round(Number(current.count) || total), 1, total);
      const currentStart = clampNumber(Math.round(Number(current.start) || 0), 0, total - currentCount);
      const anchor = clampNumber(Number.isFinite(anchorRatio) ? anchorRatio : 0.5, 0, 1);
      const zoomIn = direction < 0;
      let nextCount = clampNumber(Math.round(currentCount * (zoomIn ? 0.8 : 1.25)), 1, total);
      if (nextCount === currentCount) {
        nextCount = clampNumber(currentCount + (zoomIn ? -1 : 1), 1, total);
      }
      const anchorPosition = currentStart + anchor * currentCount;
      const nextStart = clampNumber(Math.round(anchorPosition - anchor * nextCount), 0, total - nextCount);
      return { start: nextStart, count: nextCount };
    }

    // 堆叠柱每个非零分段至少保留 minHeight 像素；超出柱高时优先从最高分段扣回。
    function stackSegmentHeights(values, maxValue, chartHeight, minHeight = 4) {
      const max = Math.max(Number(maxValue) || 0, 1e-9);
      const height = Math.max(Number(chartHeight) || 0, 0);
      const min = Math.max(Number(minHeight) || 0, 0);
      const heights = values.map(value => {
        const numeric = Number(value) || 0;
        return numeric > 0 ? Math.max(min, (numeric / max) * height) : 0;
      });
      let excess = heights.reduce((sum, value) => sum + value, 0) - height;
      if (excess > 1e-9) {
        const indexes = heights
          .map((value, index) => ({ value, index }))
          .filter(item => item.value > min + 1e-9)
          .sort((a, b) => b.value - a.value);
        for (const item of indexes) {
          if (excess <= 1e-9) break;
          const reducible = heights[item.index] - min;
          const cut = Math.min(reducible, excess);
          heights[item.index] -= cut;
          excess -= cut;
        }
        const total = heights.reduce((sum, value) => sum + value, 0);
        if (total > height && total > 0) {
          const scale = height / total;
          for (let i = 0; i < heights.length; i += 1) heights[i] *= scale;
        }
      }
      return heights;
    }

    function formatPercent(share) {
      if (!Number.isFinite(share)) return "0%";
      const pct = share * 100;
      if (pct > 0 && pct < 0.1) return "<0.1%";
      return `${pct.toFixed(pct >= 10 ? 0 : 1)}%`;
    }

    function formatDateTime(iso) {
      if (!iso) return "";
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return "";
      return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
    }

    function keyDisplay(key) {
      const base = key.label || "未命名 API";
      return key.maskedHint ? `${base} · ${key.maskedHint}` : base;
    }

    function sliceStats(factRows, requestRows, basis) {
      let tokens = 0;
      const activeDates = new Set();
      const validDates = new Set();
      for (const f of factRows) {
        tokens += f.v;
        if (f.v > 0) {
          activeDates.add(f.d);
          validDates.add(f.d);
        }
      }
      let requests = 0;
      for (const r of requestRows) {
        requests += r.r;
        if (r.r > 0) validDates.add(r.d);
      }
      const sortedDates = [...validDates].sort();
      const naturalDays = sortedDates.length ? dayDiff(sortedDates[0], sortedDates[sortedDates.length - 1]) + 1 : 0;
      const activeDays = activeDates.size;
      let denominator = 0;
      if (basis === "activeDay") denominator = activeDays;
      else if (basis === "naturalDay") denominator = naturalDays;
      else denominator = requests;
      return {
        tokens,
        requests,
        activeDays,
        naturalDays,
        average: denominator > 0 ? tokens / denominator : null,
      };
    }

    function computeViewModel(view, rawPrefs, options = {}) {
      if (!view || !view.storage || view.storage.status !== "ok") {
        return { state: "storage_unavailable", storage: view && view.storage ? view.storage : null };
      }
      const snapshot = view.snapshot;
      const syncPhase = view.sync && view.sync.phase;
      if (!snapshot) {
        if (syncPhase === "running") return { state: "syncing", prefs: normalizeLookupPrefs(rawPrefs, null) };
        return { state: "never", prefs: normalizeLookupPrefs(rawPrefs, null) };
      }

      const prefs = normalizeLookupPrefs(rawPrefs || view.preferences || defaultClientPrefs(), snapshot);
      const lastAttempt = snapshot.lastAttempt || null;
      const anySnapshotData = (snapshot.facts || []).some(f => f.v > 0)
        || (snapshot.requests || []).some(r => r.r > 0)
        || (snapshot.costs || []).length > 0;
      if (lastAttempt && lastAttempt.outcome === "auth" && !anySnapshotData) {
        return { state: "auth_no_data", prefs, snapshot, lastAttempt };
      }

      const today = options.today || todayLocalStr(options.now || new Date());
      const bounds = dateBoundsForTime(prefs.timeRange, today);
      if (!bounds) return { state: "empty_range", prefs, snapshot, lastAttempt, bounds: null };

      const modelSet = prefs.models.mode === "selected" ? new Set(prefs.models.selected) : null;
      const apiSet = prefs.apiKeys.mode === "selected" ? new Set(prefs.apiKeys.selected) : null;
      const leafSet = tokenSelectionLeaves(prefs);
      const inDates = d => d >= bounds.start && d <= bounds.end;
      const modelOk = m => !modelSet || modelSet.has(m);
      const apiOk = a => !apiSet || apiSet.has(a);

      const allFactsInScope = (snapshot.facts || []).filter(f => inDates(f.d) && modelOk(f.m) && apiOk(f.a));
      const facts = allFactsInScope.filter(f => leafSet.has(f.k));
      const requestRows = (snapshot.requests || []).filter(r => inDates(r.d) && modelOk(r.m) && apiOk(r.a));
      const costFactsInScope = (snapshot.costs || []).filter(c => inDates(c.d) && modelOk(c.m) && apiOk(c.a));
      const costFacts = allocatedCostFactsForSelection(costFactsInScope, allFactsInScope, facts, prefs);
      const tokenSum = facts.reduce((sum, f) => sum + f.v, 0);
      const requestSum = requestRows.reduce((sum, r) => sum + r.r, 0);
      const hasPositive = facts.some(f => f.v > 0) || requestRows.some(r => r.r > 0) || costFacts.length > 0;

      const keyOptions = snapshotKeyOptions(snapshot);
      const keyMap = new Map(keyOptions.map(k => [k.keyScope, k]));
      const models = snapshotModels(snapshot);
      const baseMeta = {
        prefs: clonePrefs(prefs),
        snapshot,
        lastAttempt,
        bounds,
        keyOptions,
        models,
        lastSuccessfulSyncAt: snapshot.lastSuccessfulSyncAt || null,
        lastPartialSuccessAt: snapshot.lastPartialSuccessAt || null,
        coverageGaps: snapshot.coverageGaps || [],
        updatedAt: snapshot.updatedAt || null,
        coverage: snapshot.coverage || null,
      };

      if (!anySnapshotData) {
        return {
          ...baseMeta,
          state: lastAttempt && lastAttempt.outcome === "error" ? "empty_error" : "empty",
          totalTokens: 0,
          totalRequests: 0,
          activeDays: 0,
          naturalDays: 0,
          average: null,
          costRows: [],
        };
      }

      if (!hasPositive) {
        return {
          ...baseMeta,
          state: "empty_range",
          totalTokens: 0,
          totalRequests: 0,
          activeDays: 0,
          naturalDays: 0,
          average: null,
          costRows: [],
        };
      }

      const mainStats = sliceStats(facts, requestRows, prefs.averageBasis);
      const attachCosts = (costFacts, tokens) => costRowsFromFacts(costFacts)
        .map(row => ({ ...row, perUnit: formatPerUnitCost(row, tokens, prefs.unit) }));
      const mainCostRows = attachCosts(costFacts, mainStats.tokens);
      const costModelMap = new Map();
      const costApiMap = new Map();
      for (const c of costFacts) {
        if (!costModelMap.has(c.m)) costModelMap.set(c.m, []);
        costModelMap.get(c.m).push(c);
        if (!costApiMap.has(c.a)) costApiMap.set(c.a, []);
        costApiMap.get(c.a).push(c);
      }

      // 按模型拆分：每个模型使用自己的分母，费用与平均成本也按所选范围联动。
      const modelFactMap = new Map();
      for (const f of facts) {
        if (!modelFactMap.has(f.m)) modelFactMap.set(f.m, []);
        modelFactMap.get(f.m).push(f);
      }
      const modelReqMap = new Map();
      for (const r of requestRows) {
        if (!modelReqMap.has(r.m)) modelReqMap.set(r.m, []);
        modelReqMap.get(r.m).push(r);
      }
      const modelRows = [...new Set([...modelFactMap.keys(), ...modelReqMap.keys(), ...costModelMap.keys()])]
        .map(name => {
          const stats = sliceStats(modelFactMap.get(name) || [], modelReqMap.get(name) || [], prefs.averageBasis);
          return {
            key: name,
            name,
            tokens: stats.tokens,
            requests: stats.requests,
            average: stats.average,
            share: mainStats.tokens > 0 ? stats.tokens / mainStats.tokens : 0,
            costs: attachCosts(costModelMap.get(name) || [], stats.tokens),
          };
        })
        .filter(row => row.tokens > 0)
        .sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));

      // 按 API Key 拆分。
      const apiFactMap = new Map();
      for (const f of facts) {
        if (!apiFactMap.has(f.a)) apiFactMap.set(f.a, []);
        apiFactMap.get(f.a).push(f);
      }
      const apiReqMap = new Map();
      for (const r of requestRows) {
        if (!apiReqMap.has(r.a)) apiReqMap.set(r.a, []);
        apiReqMap.get(r.a).push(r);
      }
      const apiRows = [...new Set([...apiFactMap.keys(), ...apiReqMap.keys(), ...costApiMap.keys()])]
        .map(scope => {
          const meta = keyMap.get(scope) || { keyScope: scope, label: "未标注 API", maskedHint: "", statusNote: "historical" };
          const stats = sliceStats(apiFactMap.get(scope) || [], apiReqMap.get(scope) || [], prefs.averageBasis);
          return {
            key: scope,
            name: keyDisplay(meta),
            tokens: stats.tokens,
            requests: stats.requests,
            average: stats.average,
            share: mainStats.tokens > 0 ? stats.tokens / mainStats.tokens : 0,
            statusNote: meta.statusNote,
            costs: attachCosts(costApiMap.get(scope) || [], stats.tokens),
          };
        })
        .filter(row => row.tokens > 0)
        .sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));

      // 互斥叶子构成（不受 Token 类型多选影响，始终展示三种叶子）。
      const typeValues = { cacheHit: 0, cacheMiss: 0, output: 0 };
      for (const f of allFactsInScope) {
        if (Object.prototype.hasOwnProperty.call(typeValues, f.k)) typeValues[f.k] += f.v;
      }
      const typeTotal = typeValues.cacheHit + typeValues.cacheMiss + typeValues.output;
      const typeRows = TYPE_ROWS.map(row => ({
        ...row,
        value: typeValues[row.key],
        share: typeTotal > 0 ? typeValues[row.key] / typeTotal : 0,
      }));

      // 每日趋势：固定时间模式使用完整自然日范围（包括零用量日期），
      // 避免「本月」仅一天有数据时被压缩成单根满宽柱子。全部时间仍按有效数据首尾显示。
      const dailyToken = new Map();
      const dailyLeaf = new Map();
      const dailyReq = new Map();
      const dailyValid = new Set();
      const dailyModels = new Map();
      for (const f of facts) {
        if (f.v > 0) {
          dailyToken.set(f.d, (dailyToken.get(f.d) || 0) + f.v);
          const leaf = dailyLeaf.get(f.d) || { cacheHit: 0, cacheMiss: 0, output: 0 };
          if (Object.prototype.hasOwnProperty.call(leaf, f.k)) leaf[f.k] += f.v;
          dailyLeaf.set(f.d, leaf);
          if (!dailyModels.has(f.d)) dailyModels.set(f.d, {});
          const modelMap = dailyModels.get(f.d);
          modelMap[f.m] = (modelMap[f.m] || 0) + f.v;
          dailyValid.add(f.d);
        }
      }
      const dailyAllToken = new Map();
      const dailyHitToken = new Map();
      for (const f of allFactsInScope) {
        if (!(f.v > 0)) continue;
        dailyAllToken.set(f.d, (dailyAllToken.get(f.d) || 0) + f.v);
        if (f.k === "cacheHit") dailyHitToken.set(f.d, (dailyHitToken.get(f.d) || 0) + f.v);
      }
      for (const r of requestRows) {
        if (r.r > 0) {
          dailyReq.set(r.d, (dailyReq.get(r.d) || 0) + r.r);
          dailyValid.add(r.d);
        }
      }
      const sortedValid = [...dailyValid].sort();
      const dailyCostFacts = new Map();
      for (const c of costFacts) {
        if (!dailyCostFacts.has(c.d)) dailyCostFacts.set(c.d, []);
        dailyCostFacts.get(c.d).push(c);
      }
      const dailyCostRows = new Map();
      for (const [date, rows] of dailyCostFacts) dailyCostRows.set(date, costRowsFromFacts(rows));
      const daily = [];
      let trendStart = null;
      let trendEnd = null;
      if (prefs.timeRange.mode !== "all" && bounds.start <= bounds.end) {
        trendStart = bounds.start;
        trendEnd = bounds.end;
      } else if (sortedValid.length) {
        trendStart = sortedValid[0];
        trendEnd = sortedValid[sortedValid.length - 1];
      }
      if (trendStart && trendEnd) {
        let cursor = trendStart;
        let guard = 0;
        while (cursor <= trendEnd && guard < 5000) {
          const allTokens = dailyAllToken.get(cursor) || 0;
          daily.push({
            d: cursor,
            t: dailyToken.get(cursor) || 0,
            r: dailyReq.get(cursor) || 0,
            parts: dailyLeaf.get(cursor) || { cacheHit: 0, cacheMiss: 0, output: 0 },
            models: dailyModels.get(cursor) || {},
            hitRate: allTokens > 0 ? (dailyHitToken.get(cursor) || 0) / allTokens : null,
            costs: dailyCostRows.get(cursor) || [],
          });
          cursor = addDaysClient(cursor, 1);
          guard += 1;
        }
      }

      // 明细：日期 -> 模型 × API Key（Token、请求数与费用）。
      const detailMap = new Map();
      const ensureDetailDay = (date) => {
        if (!detailMap.has(date)) detailMap.set(date, { date, tokens: 0, requests: 0, children: new Map(), _costFacts: [] });
        return detailMap.get(date);
      };
      const ensureDetailChild = (day, model, scope) => {
        const childKey = `${model}\u0000${scope}`;
        let child = day.children.get(childKey);
        if (!child) {
          const meta = keyMap.get(scope) || { keyScope: scope, label: "未标注 API", maskedHint: "" };
          child = { model, api: keyDisplay(meta), tokens: 0, requests: 0, _costFacts: [] };
          day.children.set(childKey, child);
        }
        return child;
      };
      for (const f of facts) {
        const day = ensureDetailDay(f.d);
        const child = ensureDetailChild(day, f.m, f.a);
        day.tokens += f.v;
        child.tokens += f.v;
      }
      for (const r of requestRows) {
        if (!r.r) continue;
        const day = ensureDetailDay(r.d);
        const child = ensureDetailChild(day, r.m, r.a);
        day.requests += r.r;
        child.requests += r.r;
      }
      for (const c of costFacts) {
        const day = ensureDetailDay(c.d);
        const child = ensureDetailChild(day, c.m, c.a);
        day._costFacts.push(c);
        child._costFacts.push(c);
      }
      const detailRows = [...detailMap.values()]
        .filter(day => day.tokens > 0)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(day => ({
          date: day.date,
          tokens: day.tokens,
          requests: day.requests,
          costs: costRowsFromFacts(day._costFacts),
          children: [...day.children.values()]
            .filter(child => child.tokens > 0)
            .map(child => ({
              model: child.model,
              api: child.api,
              tokens: child.tokens,
              requests: child.requests,
              costs: costRowsFromFacts(child._costFacts),
            }))
            .sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model) || a.api.localeCompare(b.api)),
        }));

      const singleModel = prefs.models.mode === "selected" && prefs.models.selected.length === 1
        ? prefs.models.selected[0] : null;
      const singleApi = prefs.apiKeys.mode === "selected" && prefs.apiKeys.selected.length === 1
        ? (keyMap.get(prefs.apiKeys.selected[0]) || null) : null;
      const showApiBreakdown = prefs.apiKeys.mode === "all" || prefs.apiKeys.selected.length > 1;

      return {
        ...baseMeta,
        state: "ready",
        prefs,
        totalTokens: mainStats.tokens,
        totalRequests: mainStats.requests,
        activeDays: mainStats.activeDays,
        naturalDays: mainStats.naturalDays,
        average: mainStats.average,
        selectedTokenLabel: tokenSelectionLabel(prefs),
        costRows: mainCostRows,
        modelRows,
        apiRows,
        typeRows,
        typeTotal,
        daily,
        detailRows,
        singleModel,
        singleApi,
        showApiBreakdown,
      };
    }

    /* ------------------------------------------------------------------ */
    /* 图标                                                                 */
    /* ------------------------------------------------------------------ */

    function Glyph({ name, size = 16 }) {
      const common = {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        "aria-hidden": "true",
        className: "dshTokenStatsIcon",
      };
      if (name === "chevron") {
        return h("svg", common, h("path", {
          d: "M4 6l4 4 4-4",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }));
      }
      if (name === "check") {
        return h("svg", common, h("path", {
          d: "M3.2 8.4l3 3 6.6-6.8",
          stroke: "currentColor",
          strokeWidth: 1.7,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }));
      }
      if (name === "refresh") {
        return h("svg", common, h("path", {
          d: "M13 8a5 5 0 1 1-1.46-3.54M13 3.2v3.6H9.4",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }));
      }
      if (name === "folder") {
        return h("svg", common, h("path", {
          d: "M2.2 4.6c0-.66.54-1.2 1.2-1.2h3l1.3 1.4h4.9c.66 0 1.2.54 1.2 1.2v5.4c0 .66-.54 1.2-1.2 1.2H3.4c-.66 0-1.2-.54-1.2-1.2V4.6Z",
          stroke: "currentColor",
          strokeWidth: 1.25,
          strokeLinejoin: "round",
        }));
      }
      if (name === "alert") {
        return h("svg", common, h("path", {
          d: "M8 2.4l5.9 10.2H2.1L8 2.4Z",
          stroke: "currentColor",
          strokeWidth: 1.25,
          strokeLinejoin: "round",
        }), h("path", {
          d: "M8 6.2v3.1M8 11.2v.2",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
        }));
      }
      if (name === "close") {
        return h("svg", common, h("path", {
          d: "M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
        }));
      }
      if (name === "expand") {
        return h("svg", common, h("path", {
          d: "M5.8 3.8L10 8l-4.2 4.2",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }));
      }
      return null;
    }

    /** 左侧栏入口图标：三根用量柱。 */
    function TokenStatisticsGlyph({ size = 16 }) {
      return h("svg", {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        "aria-hidden": "true",
      },
        h("path", {
          d: "M3.2 12.8V8.2M8 12.8V3.4M12.8 12.8V6.1",
          stroke: "currentColor",
          strokeWidth: 1.35,
          strokeLinecap: "round",
        }));
    }

    /* ------------------------------------------------------------------ */
    /* 样式                                                                 */
    /* ------------------------------------------------------------------ */

    const STYLE_ID = "dsh-token-statistics-styles";
    const CSS = `
.dshTokenStats {
  --ts-bg: var(--dsw-alias-bg-base, #f7f7f9);
  --ts-card: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1, #ffffff));
  --ts-inner: var(--dsw-alias-bg-layer-2, rgba(127, 127, 138, 0.055));
  --ts-hover: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 138, 0.09));
  --ts-active: var(--dsw-alias-interactive-bg-active, rgba(127, 127, 138, 0.13));
  --ts-text: var(--dsw-alias-label-primary, #1c1c20);
  --ts-sub: var(--dsw-alias-label-secondary, #62626d);
  --ts-muted: var(--dsw-alias-label-tertiary, #8d8d98);
  --ts-border: var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, rgba(127, 127, 138, 0.18)));
  --ts-border-soft: var(--dsw-alias-border-l1, rgba(127, 127, 138, 0.12));
  --ts-accent: var(--dsw-alias-brand-primary, #4d6bfe);
  --ts-chart-primary: var(--dsw-alias-chart-messages, #4d93f8);
  --ts-accent-fg: var(--dsw-alias-label-primary-foreground, #ffffff);
  --ts-btn: var(--dsw-alias-button-primary-fill, #4d6bfe);
  --ts-btn-hover: var(--dsw-alias-button-primary-hover, #3d59ea);
  --ts-green: var(--dsw-alias-state-success-primary, #1f9d74);
  --ts-amber: var(--dsw-alias-state-warn-primary, #c58a22);
  --ts-amber-bg: var(--dsw-alias-state-warn-secondary, rgba(197, 138, 34, 0.1));
  --ts-red: var(--dsw-alias-state-error-primary, #d14343);
  --ts-red-bg: rgba(209, 67, 67, 0.08);
  --ts-blue-bg: var(--dsw-alias-state-business-tertiary, rgba(77, 107, 254, 0.09));
  --ts-c-hit: #4d6bfe;
  --ts-c-miss: #27a37a;
  --ts-c-out: #9a78ef;
  --ts-c-cost: #f59e0b;
  --ts-shadow: 0 1px 2px rgba(20, 20, 32, 0.03);
  height: 100%;
  min-height: 0;
  overflow: auto;
  background: var(--ts-bg);
  color: var(--ts-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .dshTokenStats {
  --ts-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  --ts-red-bg: rgba(209, 67, 67, 0.14);
}
.dshTokenStats *, .dshTokenStats *::before, .dshTokenStats *::after { box-sizing: border-box; }
.dshTokenStatsInner {
  width: min(100%, 1180px);
  margin: 0 auto;
  padding: 28px clamp(18px, 3vw, 36px) 64px;
}
.dshTokenStatsWorkspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 258px;
  gap: 16px;
  align-items: stretch;
}
.dshTokenStatsMainCol { min-width: 0; }
.dshTokenStatsSideCol { min-width: 0; }
.dshTokenStatsSideSticky {
  position: sticky;
  top: 16px;
  max-height: calc(100vh - 32px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 12px;
  border-radius: 16px;
  background: var(--ts-card);
  box-shadow: inset 0 0 0 0.5px var(--ts-border), var(--ts-shadow);
  scrollbar-width: thin;
}
.dshTokenStatsSideHeading {
  margin: 0 2px 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ts-text);
}
.dshTokenStatsSideSticky .dshTokenStatsFilters {
  position: relative;
  z-index: 3;
  flex: 0 0 auto;
  margin-bottom: 10px;
  padding-bottom: 10px;
  border-bottom: 0.5px solid var(--ts-border-soft);
}
.dshTokenStatsSideScroll {
  position: relative;
  z-index: 1;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  margin: 0 -6px -2px 0;
  padding: 0 6px 2px 0;
  scrollbar-width: thin;
}
.dshTokenStatsSideScroll .dshTokenStatsSideSection {
  margin-bottom: 0;
  padding-bottom: 0;
  border-bottom: none;
}
.dshTokenStatsFilterDrawerLayer {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 20;
}
.dshTokenStatsSideSticky .dshTokenStatsFilterRow {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}
.dshTokenStatsSideSticky .dshTokenStatsFilterBtn {
  width: 100%;
  justify-content: space-between;
  padding: 8px 10px;
}
.dshTokenStatsSideSticky .dshTokenStatsFilterBtn .value {
  flex: 1;
  min-width: 0;
  max-width: 132px;
  text-align: right;
}
.dshTokenStatsSideSticky .dshTokenStatsOptions { grid-template-columns: minmax(0, 1fr); }
.dshTokenStatsSideSticky .dshTokenStatsFilterDrawer {
  margin-top: 0;
  padding: 10px;
  max-height: min(56vh, 440px);
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
}
.dshTokenStatsSideSticky .dshTokenStatsUnitGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dshTokenStatsSideSticky .dshTokenStatsInput.date { flex: 1 1 96px; width: auto; min-width: 96px; }
.dshTokenStatsSideSection {
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 0.5px solid var(--ts-border-soft);
}
.dshTokenStatsSideTitle {
  margin: 0 2px 7px;
  color: var(--ts-muted);
  font-size: 11.5px;
  font-weight: 500;
}
.dshTokenStatsChartOptions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dshTokenStatsChartPickerHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 3px;
}
.dshTokenStatsChartPickerHead .dshTokenStatsSideTitle { margin: 0 2px; }
.dshTokenStatsChartMode {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--ts-inner);
}
.dshTokenStatsChartModeBtn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--ts-sub);
  font: inherit;
  font-size: 11px;
  line-height: 1.5;
  padding: 2px 7px;
  border-radius: 5px;
  cursor: pointer;
}
.dshTokenStatsChartModeBtn.active {
  background: var(--ts-card);
  color: var(--ts-text);
  font-weight: 500;
  box-shadow: var(--ts-shadow);
}
.dshTokenStatsChartSelectionNote {
  margin: 0 2px 7px;
  color: var(--ts-muted);
  font-size: 10.5px;
}
.dshTokenStatsChartOption {
  appearance: none;
  border: none;
  font: inherit;
  text-align: left;
  color: var(--ts-text);
  background: var(--ts-inner);
  border-radius: 10px;
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  cursor: pointer;
  box-shadow: inset 0 0 0 0.5px transparent;
}
.dshTokenStatsChartOption:hover { background: var(--ts-hover); }
.dshTokenStatsChartOption.selected {
  background: color-mix(in srgb, var(--ts-accent) 10%, var(--ts-card));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ts-accent) 55%, transparent);
}
.dshTokenStatsChartOptionTop {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dshTokenStatsChartOption .dshTokenStatsCheck { width: 15px; height: 15px; }
.dshTokenStatsChartOption.selected .dshTokenStatsCheck { background: var(--ts-accent); box-shadow: none; }
.dshTokenStatsChartOptionName { font-size: 12.5px; font-weight: 500; }
.dshTokenStatsChartOptionHint { color: var(--ts-muted); font-size: 11px; }
.dshTokenStatsCharts { display: flex; flex-direction: column; gap: 4px; }
.dshTokenStatsTrendBlock { min-width: 0; padding-top: 10px; }
.dshTokenStatsTrendBlock + .dshTokenStatsTrendBlock {
  margin-top: 12px;
  padding-top: 16px;
  border-top: 0.5px solid var(--ts-border-soft);
}
.dshTokenStatsTrendBlockHead {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}
.dshTokenStatsTrendBlockTitle {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ts-text);
}
.dshTokenStatsTrendBlockDesc {
  margin: 2px 0 0;
  color: var(--ts-muted);
  font-size: 11px;
}
.dshTokenStatsTrendBlockIndex {
  flex-shrink: 0;
  color: var(--ts-muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.dshTokenStatsHeader {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 22px;
}
.dshTokenStatsHeader h1 {
  margin: 0 0 5px;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.3;
}
.dshTokenStatsHeader p {
  margin: 0;
  color: var(--ts-sub);
  font-size: 12.5px;
}
.dshTokenStatsHeaderActions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding-top: 2px;
}
.dshTokenStatsSyncLabel {
  color: var(--ts-sub);
  font-size: 12px;
  white-space: nowrap;
}
.dshTokenStatsBtn {
  appearance: none;
  border: none;
  font: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 10px;
  padding: 7px 12px;
  min-height: 32px;
  font-size: 12.5px;
  font-weight: 500;
  transition: background .14s ease, color .14s ease, opacity .14s ease;
  color: var(--ts-text);
  background: transparent;
}
.dshTokenStatsBtn:disabled { cursor: default; opacity: .55; }
.dshTokenStatsBtn.primary {
  background: var(--ts-btn);
  color: var(--ts-accent-fg);
  box-shadow: var(--ts-shadow);
}
.dshTokenStatsBtn.primary:hover:not(:disabled) { background: var(--ts-btn-hover); }
.dshTokenStatsBtn.ghost {
  background: var(--ts-inner);
  color: var(--ts-text);
}
.dshTokenStatsBtn.ghost:hover:not(:disabled) { background: var(--ts-hover); }
.dshTokenStatsBtn.outline {
  box-shadow: inset 0 0 0 0.5px var(--ts-border);
  background: transparent;
}
.dshTokenStatsBtn.outline:hover:not(:disabled) { background: var(--ts-hover); }
.dshTokenStatsBtn.danger { color: var(--ts-red); }
.dshTokenStatsBtn.small { min-height: 28px; padding: 5px 9px; font-size: 12px; border-radius: 9px; }
.dshTokenStatsBtn.link {
  min-height: auto;
  padding: 0;
  color: var(--ts-accent);
  background: transparent;
  font-weight: 500;
}
.dshTokenStatsBtn.link:hover { text-decoration: underline; }
.dshTokenStatsCard {
  background: var(--ts-card);
  border-radius: 16px;
  box-shadow: inset 0 0 0 0.5px var(--ts-border), var(--ts-shadow);
  padding: 18px 20px;
  margin-bottom: 14px;
}
.dshTokenStatsCard.tight { padding: 14px 16px; }
.dshTokenStatsCard h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.005em;
}
.dshTokenStatsCardHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}
.dshTokenStatsMuted { color: var(--ts-sub); }
.dshTokenStatsSmall { font-size: 12px; }
.dshTokenStatsTiny { font-size: 11.5px; }
.dshTokenStatsMono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  overflow-wrap: anywhere;
}
.dshTokenStatsIcon { display: block; flex-shrink: 0; }

.dshTokenStatsBanner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border-radius: 12px;
  padding: 11px 13px;
  margin-bottom: 12px;
  font-size: 12.5px;
  line-height: 1.55;
  background: var(--ts-inner);
  color: var(--ts-text);
}
.dshTokenStatsBanner.warn { background: var(--ts-amber-bg); color: var(--ts-text); }
.dshTokenStatsBanner.error { background: var(--ts-red-bg); color: var(--ts-text); }
.dshTokenStatsBanner.info { background: var(--ts-blue-bg); color: var(--ts-text); }
.dshTokenStatsBanner svg { margin-top: 2px; color: var(--ts-amber); }
.dshTokenStatsBanner.error svg { color: var(--ts-red); }
.dshTokenStatsBanner.info svg { color: var(--ts-accent); }
.dshTokenStatsBannerBody { flex: 1; min-width: 0; }
.dshTokenStatsBannerTitle { font-weight: 600; margin-bottom: 1px; }
.dshTokenStatsBannerActions { display: flex; gap: 8px; flex-shrink: 0; align-items: center; }

.dshTokenStatsFilters { position: relative; z-index: 2; }
.dshTokenStatsFilterRow {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.dshTokenStatsFilterBtn {
  appearance: none;
  border: none;
  font: inherit;
  color: var(--ts-text);
  background: var(--ts-card);
  box-shadow: inset 0 0 0 0.5px var(--ts-border);
  border-radius: 10px;
  min-height: 32px;
  padding: 6px 10px 6px 11px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  cursor: pointer;
  max-width: 100%;
}
.dshTokenStatsFilterBtn:hover { background: var(--ts-hover); }
.dshTokenStatsFilterBtn.open {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ts-accent) 55%, transparent);
  background: var(--ts-card);
}
.dshTokenStatsFilterBtn .label { color: var(--ts-muted); font-size: 11.5px; }
.dshTokenStatsFilterBtn .value {
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
.dshTokenStatsFilterBtn .chev { color: var(--ts-muted); transition: transform .14s ease; }
.dshTokenStatsFilterBtn.open .chev { transform: rotate(180deg); }
.dshTokenStatsFilterDrawer {
  margin-top: 8px;
  background: var(--ts-card);
  border-radius: 14px;
  box-shadow: inset 0 0 0 0.5px var(--ts-border), 0 8px 24px rgba(20, 20, 32, 0.08);
  padding: 12px;
}
body[data-ds-dark-theme] .dshTokenStatsFilterDrawer { box-shadow: inset 0 0 0 0.5px var(--ts-border), 0 8px 24px rgba(0, 0, 0, 0.35); }
.dshTokenStatsDrawerTitle {
  font-size: 11.5px;
  color: var(--ts-muted);
  margin: 0 4px 7px;
  font-weight: 500;
}
.dshTokenStatsOptions {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 4px;
}
.dshTokenStatsOption {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--ts-text);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  border-radius: 9px;
  padding: 8px 9px;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  min-width: 0;
}
.dshTokenStatsOption:hover { background: var(--ts-hover); }
.dshTokenStatsOption.selected { background: var(--ts-inner); font-weight: 500; }
.dshTokenStatsCheck {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  box-shadow: inset 0 0 0 1px var(--ts-border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--ts-accent-fg);
}
.dshTokenStatsOption.selected .dshTokenStatsCheck { background: var(--ts-accent); box-shadow: none; }
.dshTokenStatsOption.radio .dshTokenStatsCheck { border-radius: 50%; }
.dshTokenStatsOption.radio.selected .dshTokenStatsCheck { background: transparent; color: var(--ts-accent); box-shadow: inset 0 0 0 1.5px var(--ts-accent); }
.dshTokenStatsOptionText { min-width: 0; flex: 1; }
.dshTokenStatsOptionName {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshTokenStatsOptionSub {
  display: block;
  color: var(--ts-muted);
  font-size: 11px;
  font-weight: 400;
  margin-top: 1px;
}
.dshTokenStatsTag {
  display: inline-flex;
  align-items: center;
  border-radius: 5px;
  padding: 1px 5px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ts-amber);
  background: var(--ts-amber-bg);
  flex-shrink: 0;
}
.dshTokenStatsDrawerFoot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 0.5px solid var(--ts-border-soft);
}
.dshTokenStatsCustomRow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.dshTokenStatsInput {
  font: inherit;
  font-size: 12.5px;
  color: var(--ts-text);
  background: var(--ts-inner);
  border: none;
  box-shadow: inset 0 0 0 0.5px var(--ts-border);
  border-radius: 9px;
  padding: 7px 9px;
  min-height: 32px;
  outline: none;
  width: 100%;
}
.dshTokenStatsInput:focus { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ts-accent) 60%, transparent); }
.dshTokenStatsInput.date { width: 140px; }
.dshTokenStatsSegmented {
  display: inline-flex;
  align-items: center;
  background: var(--ts-inner);
  border-radius: 10px;
  padding: 2px;
  gap: 2px;
}
.dshTokenStatsSegment {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12px;
  color: var(--ts-sub);
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
}
.dshTokenStatsSegment.active {
  background: var(--ts-card);
  color: var(--ts-text);
  font-weight: 500;
  box-shadow: var(--ts-shadow);
}

.dshTokenStatsMainCard {
  padding: 20px 22px 18px;
  margin-top: 14px;
}
.dshTokenStatsSummaryRow {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
  gap: 24px;
  align-items: start;
}
.dshTokenStatsSummaryCol { min-width: 0; }
.dshTokenStatsSummaryCost {
  border-left: 0.5px solid var(--ts-border-soft);
  padding-left: 24px;
}
.dshTokenStatsMainEyebrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--ts-sub);
  font-size: 12px;
  margin-bottom: 10px;
}
.dshTokenStatsMainValue {
  font-size: 38px;
  line-height: 1.15;
  letter-spacing: -0.025em;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  margin-bottom: 8px;
}
.dshTokenStatsMainSub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  color: var(--ts-sub);
  font-size: 12.5px;
}
.dshTokenStatsMainSub b { color: var(--ts-text); font-weight: 500; }
.dshTokenStatsDot { color: var(--ts-muted); }
.dshTokenStatsMainFoot {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 0.5px solid var(--ts-border-soft);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--ts-muted);
  font-size: 11.5px;
}
.dshTokenStatsPill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11.5px;
  color: var(--ts-sub);
  background: var(--ts-inner);
  font-weight: 500;
}

.dshTokenStatsGrid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 14px;
  margin-bottom: 14px;
}
@media (max-width: 980px) {
  .dshTokenStatsWorkspace { grid-template-columns: minmax(0, 1fr); }
  .dshTokenStatsSideCol { order: -1; }
  .dshTokenStatsSideSticky {
    position: static;
    max-height: none;
    display: block;
    overflow: visible;
  }
  .dshTokenStatsSideSticky .dshTokenStatsFilters {
    margin-bottom: 10px;
    padding-bottom: 0;
    border-bottom: none;
  }
  .dshTokenStatsSideScroll {
    overflow: visible;
    margin: 0;
    padding: 0;
  }
  .dshTokenStatsSideSticky .dshTokenStatsFilterRow {
    flex-direction: row;
    flex-wrap: wrap;
  }
  .dshTokenStatsSideSticky .dshTokenStatsFilterBtn { width: auto; }
  .dshTokenStatsSideSticky .dshTokenStatsFilterBtn .value { flex: 0 1 auto; max-width: 160px; }
  .dshTokenStatsSideSticky .dshTokenStatsOptions { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); }
  .dshTokenStatsFilterDrawerLayer {
    position: static;
    margin-top: 8px;
  }
  .dshTokenStatsSideSticky .dshTokenStatsFilterDrawer {
    max-height: none;
    overflow: visible;
  }
}
@media (max-width: 720px) {
  .dshTokenStatsGrid { grid-template-columns: minmax(0, 1fr); }
  .dshTokenStatsCalendar { grid-template-columns: minmax(0, 1fr); }
  .dshTokenStatsMainValue { font-size: 32px; }
  .dshTokenStatsHeader { flex-direction: column; }
  .dshTokenStatsHeaderActions { padding-top: 0; }
  .dshTokenStatsSummaryRow { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .dshTokenStatsSummaryCost {
    border-left: none;
    border-top: 0.5px solid var(--ts-border-soft);
    padding-left: 0;
    padding-top: 14px;
  }
  .dshTokenStatsCostValue { font-size: 32px; }
}
.dshTokenStatsGrid .dshTokenStatsCard { margin-bottom: 0; }
.dshTokenStatsTabs {
  display: inline-flex;
  background: var(--ts-inner);
  border-radius: 9px;
  padding: 2px;
  gap: 2px;
}
.dshTokenStatsTab {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12px;
  color: var(--ts-sub);
  padding: 4px 9px;
  border-radius: 7px;
  cursor: pointer;
}
.dshTokenStatsTab.active {
  background: var(--ts-card);
  color: var(--ts-text);
  font-weight: 500;
  box-shadow: var(--ts-shadow);
}
.dshTokenStatsBreakdownRow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 14px;
  padding: 9px 0;
  align-items: center;
}
.dshTokenStatsBreakdownRow + .dshTokenStatsBreakdownRow { border-top: 0.5px solid var(--ts-border-soft); }
.dshTokenStatsBreakdownName {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 12.5px;
}
.dshTokenStatsBreakdownName .text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshTokenStatsBreakdownValue {
  text-align: right;
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshTokenStatsBarTrack {
  grid-column: 1 / -1;
  height: 4px;
  border-radius: 99px;
  background: var(--ts-inner);
  overflow: hidden;
  margin-top: 1px;
}
.dshTokenStatsBarFill {
  height: 100%;
  border-radius: 99px;
  background: var(--ts-accent);
  min-width: 2px;
}
.dshTokenStatsBreakdownFoot {
  margin-top: 3px;
  color: var(--ts-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshTokenStatsTypeRow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px 12px;
  padding: 9px 0;
}
.dshTokenStatsTypeRow + .dshTokenStatsTypeRow { border-top: 0.5px solid var(--ts-border-soft); }
.dshTokenStatsTypeName {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
}
.dshTokenStatsTypeDot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.dshTokenStatsTypeValue {
  text-align: right;
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshTokenStatsTypeTrack {
  grid-column: 1 / -1;
  height: 4px;
  border-radius: 99px;
  background: var(--ts-inner);
  overflow: hidden;
}
.dshTokenStatsTypeFill { height: 100%; border-radius: 99px; min-width: 2px; }

.dshTokenStatsChartWrap { width: 100%; overflow: hidden; }
.dshTokenStatsTrendLegend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  margin: 0 0 6px;
  color: var(--ts-sub);
  font-size: 11.5px;
}
.dshTokenStatsLegendItem { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.dshTokenStatsLegendDot { width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
.dshTokenStatsLegendLineSvg { width: 26px; height: 10px; flex-shrink: 0; display: block; overflow: visible; }
.dshTokenStatsLegendBubble {
  width: 11px; height: 11px; border-radius: 50%; flex-shrink: 0; display: inline-block;
  background: color-mix(in srgb, var(--ts-accent) 16%, var(--ts-card));
  border: 1.4px solid var(--ts-accent);
}
.dshTokenStatsLegendGradient { width: 32px; height: 8px; border-radius: 99px; flex-shrink: 0; display: inline-block; }
.dshTokenStatsLegendOutline { width: 10px; height: 10px; border-radius: 3px; border: 1.6px solid var(--ts-c-cost); flex-shrink: 0; display: inline-block; }
.dshTokenStatsLegendBox {
  width: 12px; height: 10px; border-radius: 3px; flex-shrink: 0; display: inline-block;
  background: color-mix(in srgb, var(--ts-accent) 16%, var(--ts-card));
  border: 1.2px solid var(--ts-accent);
}
.dshTokenStatsLegendValue { color: var(--ts-muted); font-variant-numeric: tabular-nums; }
.dshTokenStatsTrendTools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  margin: 0 0 4px;
}
.dshTokenStatsTrendActions { display: inline-flex; align-items: center; gap: 8px; }
.dshTokenStatsZoomBtn {
  border: 0.5px solid var(--ts-border);
  background: var(--ts-inner);
  color: var(--ts-sub);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.5;
  font-family: inherit;
  cursor: pointer;
}
.dshTokenStatsZoomBtn:hover { color: var(--ts-text); }
.dshTokenStatsChart { width: 100%; height: auto; display: block; }
.dshTokenStatsChartEmpty {
  height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ts-muted);
  font-size: 12px;
}
.dshTokenStatsCalendar {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(190px, 0.75fr);
  gap: 16px;
  align-items: stretch;
  margin-top: 8px;
}
.dshTokenStatsCalendarMain {
  min-width: 0;
  background: var(--ts-inner);
  border-radius: 14px;
  padding: 12px 14px 14px;
}
.dshTokenStatsCalendarHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.dshTokenStatsCalendarHead strong { font-size: 13px; font-weight: 600; }
.dshTokenStatsCalendarNav {
  appearance: none;
  border: none;
  background: var(--ts-card);
  color: var(--ts-sub);
  width: 28px;
  height: 28px;
  border-radius: 9px;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  box-shadow: inset 0 0 0 0.5px var(--ts-border);
}
.dshTokenStatsCalendarNav:hover:not(:disabled) { color: var(--ts-text); background: var(--ts-hover); }
.dshTokenStatsCalendarNav:disabled { opacity: .35; cursor: default; }
.dshTokenStatsCalendarWeekdays,
.dshTokenStatsCalendarGrid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}
.dshTokenStatsCalendarWeekdays {
  margin-bottom: 4px;
  color: var(--ts-muted);
  font-size: 11px;
  text-align: center;
}
.dshTokenStatsHeatCell,
.dshTokenStatsHeatBlank {
  aspect-ratio: 1.25 / 1;
  min-height: 30px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
.dshTokenStatsHeatCell {
  appearance: none;
  border: none;
  font: inherit;
  font-size: 11.5px;
  color: var(--ts-sub);
  background: var(--ts-card);
  cursor: pointer;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ts-border) 65%, transparent);
  transition: transform .1s ease, box-shadow .1s ease;
}
.dshTokenStatsHeatCell:hover:not(:disabled) { transform: translateY(-1px); box-shadow: inset 0 0 0 1px var(--ts-accent); }
.dshTokenStatsHeatCell:disabled { cursor: default; opacity: .35; background: transparent; box-shadow: none; }
.dshTokenStatsHeatCell.level-0 { background: color-mix(in srgb, var(--ts-inner) 70%, var(--ts-card)); color: var(--ts-muted); }
.dshTokenStatsHeatCell.level-1 { background: color-mix(in srgb, var(--ts-accent) 14%, var(--ts-card)); color: var(--ts-text); }
.dshTokenStatsHeatCell.level-2 { background: color-mix(in srgb, var(--ts-accent) 30%, var(--ts-card)); color: var(--ts-text); }
.dshTokenStatsHeatCell.level-3 { background: color-mix(in srgb, var(--ts-accent) 55%, var(--ts-card)); color: var(--ts-text); }
.dshTokenStatsHeatCell.level-4 { background: var(--ts-accent); color: #ffffff; }
.dshTokenStatsHeatCell.selected {
  box-shadow: inset 0 0 0 2px var(--ts-c-cost);
  font-weight: 600;
}
.dshTokenStatsHeatScale {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  margin-top: 8px;
  color: var(--ts-muted);
  font-size: 10.5px;
}
.dshTokenStatsHeatScaleDot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  display: inline-block;
}
.dshTokenStatsCalendarDetail {
  min-width: 0;
  border-radius: 14px;
  background: color-mix(in srgb, var(--ts-accent) 6%, var(--ts-card));
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dshTokenStatsCalendarDetailDate { font-size: 13px; font-weight: 600; }
.dshTokenStatsCalendarDetailTotal { color: var(--ts-sub); font-size: 12px; }
.dshTokenStatsDayBar {
  display: flex;
  width: 100%;
  height: 12px;
  border-radius: 99px;
  overflow: hidden;
  background: var(--ts-inner);
  gap: 1px;
}
.dshTokenStatsDayBarSeg { height: 100%; min-width: 3px; }
.dshTokenStatsDayRows { display: flex; flex-direction: column; gap: 8px; margin-top: 2px; }
.dshTokenStatsDayRow {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
}
.dshTokenStatsDayRow .name { flex: 1; min-width: 0; color: var(--ts-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshTokenStatsDayRow .value { font-weight: 500; font-variant-numeric: tabular-nums; }
.dshTokenStatsCalendarEmpty { color: var(--ts-muted); font-size: 12px; }

.dshTokenStatsTable { width: 100%; border-collapse: collapse; }
.dshTokenStatsTable th {
  text-align: left;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ts-muted);
  padding: 0 8px 8px;
  border-bottom: 0.5px solid var(--ts-border-soft);
  white-space: nowrap;
}
.dshTokenStatsTable td {
  padding: 10px 8px;
  border-bottom: 0.5px solid var(--ts-border-soft);
  font-size: 12.5px;
  vertical-align: middle;
}
.dshTokenStatsTable tr:last-child td { border-bottom: none; }
.dshTokenStatsTable th:first-child, .dshTokenStatsTable td:first-child { padding-left: 2px; }
.dshTokenStatsTable th:last-child, .dshTokenStatsTable td:last-child { padding-right: 2px; text-align: right; }
.dshTokenStatsTable td.num, .dshTokenStatsTable th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dshTokenStatsDetailRow { cursor: pointer; }
.dshTokenStatsDetailRow:hover td { background: var(--ts-hover); }
.dshTokenStatsDetailToggle {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ts-muted);
  transition: transform .12s ease;
}
.dshTokenStatsDetailToggle.open { transform: rotate(90deg); }
.dshTokenStatsSubTableWrap {
  background: var(--ts-inner);
  border-radius: 10px;
  margin: 0 0 8px;
  padding: 8px 10px;
  overflow-x: auto;
}
.dshTokenStatsSubTable { width: 100%; border-collapse: collapse; min-width: 480px; }
.dshTokenStatsSubTable th {
  text-align: left;
  font-size: 11px;
  color: var(--ts-muted);
  font-weight: 500;
  padding: 4px 6px;
}
.dshTokenStatsSubTable td {
  padding: 5px 6px;
  font-size: 11.5px;
  border-top: 0.5px solid var(--ts-border-soft);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dshTokenStatsSubTable th:last-child, .dshTokenStatsSubTable td:last-child { text-align: right; }

.dshTokenStatsLocationRow {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.dshTokenStatsLocationPath {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--ts-text);
  margin-bottom: 5px;
  min-width: 0;
}
.dshTokenStatsLocationPath .pathText { overflow-wrap: anywhere; }
.dshTokenStatsLocationMeta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: var(--ts-muted);
  font-size: 11.5px;
}
.dshTokenStatsLocationActions { display: flex; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }

.dshTokenStatsEmpty {
  text-align: center;
  padding: 40px 24px 44px;
}
.dshTokenStatsEmptyIcon {
  width: 42px;
  height: 42px;
  border-radius: 13px;
  background: var(--ts-inner);
  color: var(--ts-sub);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 12px;
}
.dshTokenStatsEmpty h2 { margin: 0 0 6px; font-size: 15px; font-weight: 600; }
.dshTokenStatsEmpty p { margin: 0 auto 16px; color: var(--ts-sub); font-size: 12.5px; max-width: 380px; line-height: 1.65; }
.dshTokenStatsSkeleton {
  background: var(--ts-inner);
  border-radius: 8px;
  height: 14px;
  animation: dshTokenStatsPulse 1.4s ease-in-out infinite;
}
@keyframes dshTokenStatsPulse { 0%, 100% { opacity: .7; } 50% { opacity: .35; } }
.dshTokenStatsProgress {
  height: 4px;
  border-radius: 99px;
  background: var(--ts-inner);
  overflow: hidden;
  margin-top: 12px;
}
.dshTokenStatsProgressFill {
  height: 100%;
  background: var(--ts-accent);
  border-radius: 99px;
  transition: width .25s ease;
}

.dshTokenStatsModalBackdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(15, 15, 24, 0.34);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  backdrop-filter: blur(2px);
}
.dshTokenStatsModal {
  width: min(100%, 520px);
  max-height: calc(100vh - 40px);
  overflow: auto;
  background: var(--ts-card);
  color: var(--ts-text);
  border-radius: 16px;
  box-shadow: 0 18px 60px rgba(10, 10, 20, 0.22), inset 0 0 0 0.5px var(--ts-border);
  padding: 18px 20px 16px;
}
.dshTokenStatsModalHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.dshTokenStatsModalHead h2 { margin: 0; font-size: 15px; font-weight: 600; }
.dshTokenStatsModalBody { color: var(--ts-sub); font-size: 12.5px; line-height: 1.65; }
.dshTokenStatsModalBody p { margin: 0 0 10px; }
.dshTokenStatsModalFoot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 0.5px solid var(--ts-border-soft);
}
.dshTokenStatsNotice {
  border-radius: 10px;
  background: var(--ts-inner);
  padding: 9px 11px;
  font-size: 12px;
  line-height: 1.6;
  margin-top: 10px;
}
.dshTokenStatsNotice.warn { background: var(--ts-amber-bg); color: var(--ts-text); }
.dshTokenStatsNotice.error { background: var(--ts-red-bg); color: var(--ts-text); }
.dshTokenStatsToast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  z-index: 120;
  border-radius: 11px;
  padding: 9px 14px;
  font-size: 12.5px;
  background: var(--dsw-alias-toast-bg, #24242b);
  color: var(--dsw-alias-toast-label, #ffffff);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.2);
  max-width: min(520px, calc(100vw - 32px));
}
.dshTokenStatsToast.warn { background: #6e521f; color: #fff8e8; }
.dshTokenStatsToast.error { background: #7a2c2c; color: #fff3f3; }
.dshTokenStatsUnitGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 10px;
}
.dshTokenStatsCustomUnit {
  border: 1px dashed var(--ts-border);
  border-radius: 9px;
  padding: 9px;
  background: var(--ts-inner);
}
.dshTokenStatsCustomRow {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.dshTokenStatsCostEmpty {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ts-sub);
  padding: 6px 0 2px;
}
.dshTokenStatsCostGrid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dshTokenStatsCostItem { min-width: 0; }
.dshTokenStatsCostValue {
  font-size: 38px;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
  color: var(--ts-text);
  overflow-wrap: anywhere;
}
.dshTokenStatsCostSub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--ts-sub);
  font-variant-numeric: tabular-nums;
}
`;

    function installStyles() {
      if (typeof document === "undefined" || document.getElementById(STYLE_ID) !== null) return () => {};
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.dataset.plugin = "dsh-token-statistics";
      style.textContent = CSS;
      document.head.append(style);
      return () => style.remove();
    }

    /* ------------------------------------------------------------------ */
    /* UI 小组件                                                            */
    /* ------------------------------------------------------------------ */

    function Card(props) {
      const { className = "", children, ...rest } = props;
      return h("section", { className: `dshTokenStatsCard ${className}`.trim(), ...rest }, children);
    }

    function Spinner() {
      return h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, "处理中…");
    }

    function Banner({ kind = "info", title, children, actions }) {
      return h("div", { className: `dshTokenStatsBanner ${kind}` },
        h(Glyph, { name: kind === "info" ? "refresh" : "alert", size: 16 }),
        h("div", { className: "dshTokenStatsBannerBody" },
          title ? h("div", { className: "dshTokenStatsBannerTitle" }, title) : null,
          h("div", null, children),
        ),
        actions ? h("div", { className: "dshTokenStatsBannerActions" }, actions) : null,
      );
    }

    function FilterButton({ label, value, open, onClick }) {
      return h("button", {
        type: "button",
        className: `dshTokenStatsFilterBtn${open ? " open" : ""}`,
        onClick,
        "aria-expanded": open ? "true" : "false",
      },
        h("span", { className: "label" }, label),
        h("span", { className: "value" }, value),
        h("span", { className: "chev" }, h(Glyph, { name: "chevron", size: 13 })),
      );
    }

    function TrendChartPicker({ prefs, onChange }) {
      const mode = prefs.trendChartMode === "multi" ? "multi" : "single";
      const selected = selectedTrendCharts(prefs);
      const update = (nextMode, nextList) => {
        const normalized = normalizeTrendCharts(nextList);
        const list = nextMode === "single" ? [normalized[0]] : normalized;
        onChange({ ...prefs, trendChartMode: nextMode, trendCharts: list, trendChart: list[0] });
      };
      const changeMode = (nextMode) => {
        update(nextMode, selected);
      };
      const toggle = (id) => {
        if (mode === "single") {
          update("single", [id]);
          return;
        }
        if (selected.includes(id)) {
          if (selected.length === 1) return;
          update("multi", selected.filter(item => item !== id));
        } else {
          update("multi", [...selected, id]);
        }
      };
      return h("div", { className: "dshTokenStatsSideSection" },
        h("div", { className: "dshTokenStatsChartPickerHead" },
          h("div", { className: "dshTokenStatsSideTitle" }, "趋势图类型"),
          h("div", { className: "dshTokenStatsChartMode", role: "group", "aria-label": "趋势图选择模式" },
            h("button", {
              type: "button",
              className: `dshTokenStatsChartModeBtn${mode === "single" ? " active" : ""}`,
              "aria-pressed": mode === "single" ? "true" : "false",
              onClick: () => changeMode("single"),
            }, "单图"),
            h("button", {
              type: "button",
              className: `dshTokenStatsChartModeBtn${mode === "multi" ? " active" : ""}`,
              "aria-pressed": mode === "multi" ? "true" : "false",
              onClick: () => changeMode("multi"),
            }, "多图"),
          ),
        ),
        h("div", { className: "dshTokenStatsChartSelectionNote" },
          mode === "multi" ? `可多选，已选 ${selected.length} 种` : "可单选，点击切换图表",
        ),
        h("div", {
          className: "dshTokenStatsChartOptions",
          role: mode === "multi" ? "group" : "radiogroup",
          "aria-label": "趋势图类型",
        },
          ...TREND_CHART_OPTIONS.map(item => {
            const active = selected.includes(item.id);
            const locked = active && mode === "multi" && selected.length === 1;
            return h("button", {
              key: item.id,
              type: "button",
              role: mode === "multi" ? "checkbox" : "radio",
              "aria-checked": active ? "true" : "false",
              "aria-disabled": locked ? "true" : undefined,
              "data-chart-id": item.id,
              className: `dshTokenStatsChartOption${active ? " selected" : ""}`,
              onClick: () => toggle(item.id),
            },
              h("span", { className: "dshTokenStatsChartOptionTop" },
                h("span", { className: "dshTokenStatsChartOptionName" }, item.label),
                h("span", { className: "dshTokenStatsCheck" }, active ? h(Glyph, { name: "check", size: 11 }) : null),
              ),
              h("span", { className: "dshTokenStatsChartOptionHint" }, item.hint),
            );
          }),
        ),
      );
    }

    function FilterBar({ prefs, vm, openMenu, setOpenMenu, onChange }) {
      const [customStart, setCustomStart] = useState(prefs.timeRange.start || "");
      const [customEnd, setCustomEnd] = useState(prefs.timeRange.end || "");
      const [customError, setCustomError] = useState("");
      const [apiHint, setApiHint] = useState("");
      const [tokenHint, setTokenHint] = useState("");
      const [modelSearch, setModelSearch] = useState("");
      const [unitName, setUnitName] = useState(prefs.unit && typeof prefs.unit === "object" ? prefs.unit.name : "");
      const [unitCoef, setUnitCoef] = useState(prefs.unit && typeof prefs.unit === "object" ? prefs.unit.coefficient : "");
      const [unitError, setUnitError] = useState("");

      useEffect(() => {
        if (prefs.unit && typeof prefs.unit === "object") {
          setUnitName(prefs.unit.name || "");
          setUnitCoef(prefs.unit.coefficient || "");
        }
      }, [prefs.unit]);

      useEffect(() => {
        if (prefs.timeRange.mode === "custom") {
          setCustomStart(prefs.timeRange.start || "");
          setCustomEnd(prefs.timeRange.end || "");
        }
      }, [prefs.timeRange.mode, prefs.timeRange.start, prefs.timeRange.end]);

      const timeValue = prefs.timeRange.mode === "custom"
        ? `${prefs.timeRange.start || "开始"} 至 ${prefs.timeRange.end || "结束"}`
        : (TIME_LABEL[prefs.timeRange.mode] || "全部时间");
      const modelValue = prefs.models.mode === "all"
        ? "全部模型"
        : prefs.models.selected.length === 1
          ? prefs.models.selected[0]
          : `已选 ${prefs.models.selected.length} 个模型`;
      let apiValue = "全部 API";
      if (prefs.apiKeys.mode === "selected") {
        if (prefs.apiKeys.selected.length === 1) {
          const key = (vm.keyOptions || []).find(k => k.keyScope === prefs.apiKeys.selected[0]);
          apiValue = key ? keyDisplay(key) : "已选 1 个 API Key";
        } else {
          apiValue = `已选 ${prefs.apiKeys.selected.length} 个 API Key`;
        }
      }
      const displayValue = `${unitLabel(prefs.unit)} · ${AVG_LABEL[prefs.averageBasis].replace("平均每", "")}`;

      const toggleMenu = (name) => {
        setOpenMenu(openMenu === name ? null : name);
        setApiHint("");
        setTokenHint("");
        setUnitError("");
        setCustomError("");
      };

      const chooseTime = (mode) => {
        if (mode === "custom") {
          const b = dateBoundsForTime(prefs.timeRange, todayLocalStr());
          if (!customStart && b && b.start !== "0000-01-01") {
            setCustomStart(b.start);
            setCustomEnd(b.end);
          }
          return;
        }
        onChange({ ...prefs, timeRange: { mode, start: null, end: null } });
        setOpenMenu(null);
      };

      const applyCustomTime = () => {
        if (!parseDateStr(customStart) || !parseDateStr(customEnd)) {
          setCustomError("请输入完整的开始和结束日期。");
          return;
        }
        if (customStart > customEnd) {
          setCustomError("开始日期不能晚于结束日期。");
          return;
        }
        onChange({ ...prefs, timeRange: { mode: "custom", start: customStart, end: customEnd } });
        setOpenMenu(null);
      };

      const chooseAllModels = () => {
        onChange({ ...prefs, models: { mode: "all", selected: [] } });
      };
      const toggleModel = (model) => {
        if (prefs.models.mode === "all") {
          onChange({ ...prefs, models: { mode: "selected", selected: [model] } });
          return;
        }
        const exists = prefs.models.selected.includes(model);
        const next = exists ? prefs.models.selected.filter(m => m !== model) : [...prefs.models.selected, model];
        onChange({ ...prefs, models: next.length ? { mode: "selected", selected: next } : { mode: "all", selected: [] } });
      };

      const chooseAllApi = () => {
        onChange({ ...prefs, apiKeys: { mode: "all", selected: [] } });
        setApiHint("");
      };
      const toggleApi = (scope) => {
        if (prefs.apiKeys.mode === "all") {
          onChange({ ...prefs, apiKeys: { mode: "selected", selected: [scope] } });
          setApiHint("");
          return;
        }
        const exists = prefs.apiKeys.selected.includes(scope);
        if (exists && prefs.apiKeys.selected.length === 1) {
          setApiHint("至少保留一个 API Key；如需查看全部，请选择“全部 API”。");
          return;
        }
        const next = exists ? prefs.apiKeys.selected.filter(k => k !== scope) : [...prefs.apiKeys.selected, scope];
        onChange({ ...prefs, apiKeys: { mode: "selected", selected: next } });
        setApiHint("");
      };

      const filteredModels = (vm.models || []).filter(m => m.toLowerCase().includes(modelSearch.trim().toLowerCase()));
      const activeTokenKinds = selectedTokenKinds(prefs);

      const changeTokenMode = (mode) => {
        const kinds = activeTokenKinds;
        onChange({ ...prefs, tokenMode: mode, tokenKinds: mode === "single" ? [kinds[0] || "total"] : kinds });
        setTokenHint("");
      };
      const toggleTokenKind = (key) => {
        if (prefs.tokenMode !== "multi") {
          onChange({ ...prefs, tokenMode: "single", tokenKinds: [key] });
          setOpenMenu(null);
          return;
        }
        const exists = activeTokenKinds.includes(key);
        if (exists && activeTokenKinds.length === 1) {
          setTokenHint("至少保留一种 Token 类型；如需查看全部，请选择“全部 Token 类型”。");
          return;
        }
        const next = exists ? activeTokenKinds.filter(k => k !== key) : [...activeTokenKinds, key];
        onChange({ ...prefs, tokenMode: "multi", tokenKinds: next });
        setTokenHint("");
      };
      const selectAllTokenKinds = () => {
        onChange({ ...prefs, tokenMode: "multi", tokenKinds: ["total", "input", "output", "cacheHit", "cacheMiss"] });
        setTokenHint("");
      };
      const applyCustomUnit = () => {
        const name = normalizeUnitName(unitName);
        if (!name) { setUnitError("请输入 1–16 字的单位名称。"); return; }
        const coefficient = normalizeDecimalText(unitCoef);
        const numeric = coefficient === null ? NaN : Number(coefficient);
        if (coefficient === null || coefficient.startsWith("-") || coefficient === "0" || !Number.isFinite(numeric) || numeric <= 0 || numeric > 1e18) {
          setUnitError("换算系数必须为正数，例如 1000000 或 2.5。");
          return;
        }
        onChange({ ...prefs, unit: { kind: "custom", name, coefficient } });
        setUnitError("");
        setOpenMenu(null);
      };

      return h("div", { className: "dshTokenStatsFilters" },
        h("div", { className: "dshTokenStatsFilterRow", role: "group", "aria-label": "用量筛选" },
          h(FilterButton, { label: "时间", value: timeValue, open: openMenu === "time", onClick: () => toggleMenu("time") }),
          h(FilterButton, { label: "模型", value: modelValue, open: openMenu === "model", onClick: () => { setModelSearch(""); toggleMenu("model"); } }),
          h(FilterButton, { label: "API Key", value: apiValue, open: openMenu === "api", onClick: () => toggleMenu("api") }),
          h(FilterButton, { label: "Token 类型", value: tokenSelectionLabel(prefs), open: openMenu === "type", onClick: () => toggleMenu("type") }),
          h(FilterButton, { label: "展示", value: displayValue, open: openMenu === "display", onClick: () => toggleMenu("display") }),
        ),
        h("div", { className: "dshTokenStatsFilterDrawerLayer" },
        openMenu === "time" ? h("div", { className: "dshTokenStatsFilterDrawer" },
          h("div", { className: "dshTokenStatsDrawerTitle" }, "时间范围"),
          h("div", { className: "dshTokenStatsOptions" },
            ...TIME_OPTIONS.map(([mode, label]) => h("button", {
              key: mode,
              type: "button",
              className: `dshTokenStatsOption${prefs.timeRange.mode === mode ? " selected" : ""}`,
              onClick: () => chooseTime(mode),
            },
              h("span", { className: "dshTokenStatsCheck" }, prefs.timeRange.mode === mode ? h(Glyph, { name: "check", size: 12 }) : null),
              h("span", { className: "dshTokenStatsOptionText" }, h("span", { className: "dshTokenStatsOptionName" }, label)),
            )),
            h("button", {
              type: "button",
              className: `dshTokenStatsOption${prefs.timeRange.mode === "custom" ? " selected" : ""}`,
              onClick: () => chooseTime("custom"),
            },
              h("span", { className: "dshTokenStatsCheck" }, prefs.timeRange.mode === "custom" ? h(Glyph, { name: "check", size: 12 }) : null),
              h("span", { className: "dshTokenStatsOptionText" }, h("span", { className: "dshTokenStatsOptionName" }, "自定义日期")),
            ),
          ),
          (prefs.timeRange.mode === "custom" || customStart || customEnd) ? h("div", null,
            h("div", { className: "dshTokenStatsCustomRow" },
              h("input", {
                className: "dshTokenStatsInput date",
                type: "date",
                "aria-label": "开始日期",
                value: customStart,
                onChange: e => { setCustomStart(e.target.value); setCustomError(""); },
              }),
              h("span", { className: "dshTokenStatsMuted" }, "至"),
              h("input", {
                className: "dshTokenStatsInput date",
                type: "date",
                "aria-label": "结束日期",
                value: customEnd,
                onChange: e => { setCustomEnd(e.target.value); setCustomError(""); },
              }),
              h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: applyCustomTime }, "应用自定义"),
            ),
            customError ? h("div", { className: "dshTokenStatsTiny", style: { color: "var(--ts-red)", marginTop: "6px" } }, customError) : null,
          ) : null,
        ) : null,
        openMenu === "model" ? h("div", { className: "dshTokenStatsFilterDrawer" },
          h("div", { className: "dshTokenStatsDrawerTitle" }, "模型（可多选）"),
          (vm.models || []).length > 8 ? h("input", {
            className: "dshTokenStatsInput",
            style: { marginBottom: "8px" },
            placeholder: "搜索模型",
            value: modelSearch,
            onChange: e => setModelSearch(e.target.value),
          }) : null,
          h("div", { className: "dshTokenStatsOptions" },
            h("button", {
              type: "button",
              className: `dshTokenStatsOption${prefs.models.mode === "all" ? " selected" : ""}`,
              onClick: chooseAllModels,
            },
              h("span", { className: "dshTokenStatsCheck" }, prefs.models.mode === "all" ? h(Glyph, { name: "check", size: 12 }) : null),
              h("span", { className: "dshTokenStatsOptionText" }, h("span", { className: "dshTokenStatsOptionName" }, "全部模型")),
            ),
            ...filteredModels.map(model => {
              const selected = prefs.models.mode === "selected" && prefs.models.selected.includes(model);
              return h("button", {
                key: model,
                type: "button",
                className: `dshTokenStatsOption${selected ? " selected" : ""}`,
                onClick: () => toggleModel(model),
                title: model,
              },
                h("span", { className: "dshTokenStatsCheck" }, selected ? h(Glyph, { name: "check", size: 12 }) : null),
                h("span", { className: "dshTokenStatsOptionText" }, h("span", { className: "dshTokenStatsOptionName" }, model)),
              );
            }),
          ),
          filteredModels.length === 0 && (vm.models || []).length > 0 ? h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted", style: { padding: "8px" } }, "没有匹配的模型") : null,
          h("div", { className: "dshTokenStatsDrawerFoot" },
            h("button", { type: "button", className: "dshTokenStatsBtn link", onClick: () => setOpenMenu(null) }, "完成"),
          ),
        ) : null,
        openMenu === "api" ? h("div", { className: "dshTokenStatsFilterDrawer" },
          h("div", { className: "dshTokenStatsDrawerTitle" }, "API Key（可单选或多选，全部 API 不与具体 Key 叠加）"),
          h("div", { className: "dshTokenStatsOptions" },
            h("button", {
              type: "button",
              className: `dshTokenStatsOption${prefs.apiKeys.mode === "all" ? " selected" : ""}`,
              onClick: chooseAllApi,
            },
              h("span", { className: "dshTokenStatsCheck" }, prefs.apiKeys.mode === "all" ? h(Glyph, { name: "check", size: 12 }) : null),
              h("span", { className: "dshTokenStatsOptionText" },
                h("span", { className: "dshTokenStatsOptionName" }, "全部 API"),
                h("span", { className: "dshTokenStatsOptionSub" }, "覆盖当前账号全部 API Key，包括历史 Key"),
              ),
            ),
            ...(vm.keyOptions || []).map(key => {
              const selected = prefs.apiKeys.mode === "selected" && prefs.apiKeys.selected.includes(key.keyScope);
              return h("button", {
                key: key.keyScope,
                type: "button",
                className: `dshTokenStatsOption${selected ? " selected" : ""}`,
                onClick: () => toggleApi(key.keyScope),
                title: keyDisplay(key),
              },
                h("span", { className: "dshTokenStatsCheck" }, selected ? h(Glyph, { name: "check", size: 12 }) : null),
                h("span", { className: "dshTokenStatsOptionText" },
                  h("span", { className: "dshTokenStatsOptionName" }, key.label || "未命名 API"),
                  key.maskedHint || key.statusNote === "historical"
                    ? h("span", { className: "dshTokenStatsOptionSub" }, [key.maskedHint, key.statusNote === "historical" ? "历史 Key" : ""].filter(Boolean).join(" · "))
                    : null,
                ),
                key.statusNote === "historical" ? h("span", { className: "dshTokenStatsTag" }, "历史") : null,
              );
            }),
          ),
          apiHint ? h("div", { className: "dshTokenStatsTiny", style: { color: "var(--ts-amber)", padding: "6px 4px 0" } }, apiHint) : null,
          h("div", { className: "dshTokenStatsDrawerFoot" },
            h("button", { type: "button", className: "dshTokenStatsBtn link", onClick: () => setOpenMenu(null) }, "完成"),
          ),
        ) : null,
        openMenu === "type" ? h("div", { className: "dshTokenStatsFilterDrawer" },
          h("div", { className: "dshTokenStatsDrawerTitle" }, "Token 类型（单选或多选；多选按互斥叶子并集去重）"),
          h("div", { className: "dshTokenStatsSegmented", style: { marginBottom: "10px" } },
            h("button", {
              type: "button",
              className: `dshTokenStatsSegment${prefs.tokenMode !== "multi" ? " active" : ""}`,
              onClick: () => changeTokenMode("single"),
            }, "单选"),
            h("button", {
              type: "button",
              className: `dshTokenStatsSegment${prefs.tokenMode === "multi" ? " active" : ""}`,
              onClick: () => changeTokenMode("multi"),
            }, "多选"),
          ),
          h("div", { className: "dshTokenStatsOptions" },
            prefs.tokenMode === "multi" ? h("button", {
              type: "button",
              className: `dshTokenStatsOption${TOKEN_TYPE_OPTIONS.every(([key]) => activeTokenKinds.includes(key)) ? " selected" : ""}`,
              onClick: selectAllTokenKinds,
            },
              h("span", { className: "dshTokenStatsCheck" }, TOKEN_TYPE_OPTIONS.every(([key]) => activeTokenKinds.includes(key)) ? h(Glyph, { name: "check", size: 12 }) : null),
              h("span", { className: "dshTokenStatsOptionText" },
                h("span", { className: "dshTokenStatsOptionName" }, "全部 Token 类型"),
                h("span", { className: "dshTokenStatsOptionSub" }, "选择全部官方类型，不重复相加"),
              ),
            ) : null,
            ...TOKEN_TYPE_OPTIONS.map(([key, label, sub]) => {
              const selected = activeTokenKinds.includes(key);
              const multi = prefs.tokenMode === "multi";
              return h("button", {
                key,
                type: "button",
                "aria-pressed": selected ? "true" : "false",
                className: `dshTokenStatsOption${multi ? "" : " radio"}${selected ? " selected" : ""}`,
                onClick: () => toggleTokenKind(key),
              },
                h("span", { className: "dshTokenStatsCheck" }, selected
                  ? (multi ? h(Glyph, { name: "check", size: 12 }) : h("span", { style: { fontSize: "11px", lineHeight: 1 } }, "●"))
                  : null),
                h("span", { className: "dshTokenStatsOptionText" },
                  h("span", { className: "dshTokenStatsOptionName" }, label),
                  h("span", { className: "dshTokenStatsOptionSub" }, sub),
                ),
              );
            }),
          ),
          tokenHint ? h("div", { className: "dshTokenStatsTiny", style: { color: "var(--ts-amber)", padding: "6px 4px 0" } }, tokenHint) : null,
          h("div", { className: "dshTokenStatsDrawerFoot" },
            h("button", { type: "button", className: "dshTokenStatsBtn link", onClick: () => setOpenMenu(null) }, "完成"),
          ),
        ) : null,
        openMenu === "display" ? h("div", { className: "dshTokenStatsFilterDrawer" },
          h("div", { className: "dshTokenStatsDrawerTitle" }, "单位"),
          h("div", { className: "dshTokenStatsUnitGrid" },
            ...BUILTIN_UNITS.map(item => h("button", {
              key: item.id,
              type: "button",
              className: `dshTokenStatsSegment${prefs.unit === item.id ? " active" : ""}`,
              onClick: () => { onChange({ ...prefs, unit: item.id }); setUnitError(""); },
            }, item.short ? `${item.label}（${item.short}）` : item.label)),
          ),
          h("div", { className: "dshTokenStatsCustomUnit" },
            h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted", style: { marginBottom: "6px" } },
              prefs.unit && typeof prefs.unit === "object"
                ? `当前自定义单位：${prefs.unit.name}（1 = ${prefs.unit.coefficient} Token）`
                : "自定义单位：名称 + 正数换算系数（例如 1 单位 = 2500000 Token）",
            ),
            h("div", { className: "dshTokenStatsCustomRow" },
              h("input", {
                className: "dshTokenStatsInput",
                style: { flex: "1 1 120px", minWidth: "100px" },
                placeholder: "单位名称（1–16 字）",
                "aria-label": "自定义单位名称",
                maxLength: 16,
                value: unitName,
                onChange: e => { setUnitName(e.target.value); setUnitError(""); },
              }),
              h("input", {
                className: "dshTokenStatsInput",
                style: { flex: "1 1 130px", minWidth: "110px" },
                placeholder: "1 = 多少 Token",
                "aria-label": "自定义单位系数",
                inputMode: "decimal",
                value: unitCoef,
                onChange: e => { setUnitCoef(e.target.value); setUnitError(""); },
              }),
              h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: applyCustomUnit }, "应用自定义单位"),
            ),
            unitError ? h("div", { className: "dshTokenStatsTiny", style: { color: "var(--ts-red)", marginTop: "6px" } }, unitError) : null,
          ),
          h("div", { className: "dshTokenStatsDrawerTitle", style: { marginTop: "12px" } }, "平均方式"),
          h("div", { className: "dshTokenStatsOptions" },
            ...[
              ["activeDay", "平均每个活跃日", "只统计 Token 合计大于 0 的日期"],
              ["naturalDay", "平均每个自然日", "按最早到最晚有效记录之间的自然日天数"],
              ["perRequest", "平均每次请求", "平台上报的 REQUEST 合计作为分母"],
            ].map(([key, label, sub]) => h("button", {
              key,
              type: "button",
              className: `dshTokenStatsOption radio${prefs.averageBasis === key ? " selected" : ""}`,
              onClick: () => onChange({ ...prefs, averageBasis: key }),
            },
              h("span", { className: "dshTokenStatsCheck" }, prefs.averageBasis === key ? h("span", { style: { fontSize: "11px", lineHeight: 1 } }, "●") : null),
              h("span", { className: "dshTokenStatsOptionText" },
                h("span", { className: "dshTokenStatsOptionName" }, label),
                h("span", { className: "dshTokenStatsOptionSub" }, sub),
              ),
            )),
          ),
          h("div", { className: "dshTokenStatsDrawerFoot" },
            h("button", { type: "button", className: "dshTokenStatsBtn link", onClick: () => setOpenMenu(null) }, "完成"),
          ),
        ) : null,
        ),
      );
    }

    function BreakdownTab({ vm, prefs }) {
      const tabs = [];
      tabs.push(["model", "按模型"]);
      if (vm.showApiBreakdown) tabs.push(["api", "按 API Key"]);
      const [tab, setTab] = useState("model");
      const effectiveTab = !vm.showApiBreakdown && tab === "api" ? "model" : tab;
      const rows = effectiveTab === "model" ? vm.modelRows : vm.apiRows;
      return h(Card, null,
        h("div", { className: "dshTokenStatsCardHead" },
          h("h2", null, "用量拆分"),
          tabs.length > 1 ? h("div", { className: "dshTokenStatsTabs", role: "tablist" },
            ...tabs.map(([key, label]) => h("button", {
              key,
              type: "button",
              role: "tab",
              "aria-selected": effectiveTab === key ? "true" : "false",
              className: `dshTokenStatsTab${effectiveTab === key ? " active" : ""}`,
              onClick: () => setTab(key),
            }, label)),
          ) : h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, effectiveTab === "model" ? "按模型" : "按 API Key"),
        ),
        rows.length === 0 ? h("div", { className: "dshTokenStatsChartEmpty" }, "暂无数据") : rows.map(row => h("div", { className: "dshTokenStatsBreakdownRow", key: row.key },
          h("div", { className: "dshTokenStatsBreakdownName" },
            h("span", { className: "text", title: row.name }, row.name),
            row.statusNote === "historical" ? h("span", { className: "dshTokenStatsTag" }, "历史") : null,
          ),
          h("div", { className: "dshTokenStatsBreakdownValue" },
            formatTokenCount(row.tokens, prefs.unit),
          ),
          h("div", { className: "dshTokenStatsBreakdownFoot", style: { gridColumn: "1 / 2" } },
            `${formatPercent(row.share)} · ${AVG_LABEL[prefs.averageBasis]} ${row.average == null ? "—" : formatTokenCount(row.average, prefs.unit)}`,
          ),
          (row.costs && row.costs.length > 0) ? h("div", { className: "dshTokenStatsBreakdownFoot", style: { gridColumn: "1 / -1" } },
            `${costsAreEstimated(row.costs) ? "估算花费" : "花费"} ${costSummaryText(row.costs)}${costPerUnitSummary(row.costs) ? ` · 平均成本 ${costPerUnitSummary(row.costs)}` : ""}${costsAreEstimated(row.costs) ? "（按所选 Token 占比分摊）" : ""}`,
          ) : null,
          h("div", { className: "dshTokenStatsBarTrack" },
            h("div", { className: "dshTokenStatsBarFill", style: { width: `${Math.max(0, Math.min(100, row.share * 100))}%` } }),
          ),
        )),
      );
    }

    function TypeBreakdown({ vm, prefs }) {
      const rows = vm.typeRows.filter(row => row.value > 0);
      return h(Card, null,
        h("div", { className: "dshTokenStatsCardHead" },
          h("h2", null, "Token 类型构成"),
          h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, "三种互斥叶子"),
        ),
        rows.length === 0 ? h("div", { className: "dshTokenStatsChartEmpty" }, "暂无数据") : rows.map(row => h("div", { className: "dshTokenStatsTypeRow", key: row.key },
          h("div", { className: "dshTokenStatsTypeName" },
            h("span", { className: "dshTokenStatsTypeDot", style: { background: row.color } }),
            row.label,
          ),
          h("div", { className: "dshTokenStatsTypeValue" }, formatTokenCount(row.value, prefs.unit)),
          h("div", { className: "dshTokenStatsTypeTrack" },
            h("div", { className: "dshTokenStatsTypeFill", style: { width: `${Math.max(0, Math.min(100, row.share * 100))}%`, background: row.color } }),
          ),
          h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted", style: { gridColumn: "1 / -1" } },
            `${formatPercent(row.share)}${row.key === "cacheHit" ? " · 缓存命中" : row.key === "cacheMiss" ? " · 缓存未命中" : " · 输出"}`,
          ),
        )),
      );
    }

    function formatCostAxis(value, currency) {
      const numeric = Number(value) || 0;
      const code = String(currency || "").toUpperCase();
      const symbol = code === "CNY" ? "¥" : code === "USD" ? "$" : code === "EUR" ? "€" : `${code} `;
      const abs = Math.abs(numeric);
      if (abs >= 1000) return `${symbol}${(numeric / 1000).toFixed(1).replace(/\.0$/, "")}k`;
      const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
      return `${symbol}${numeric.toFixed(digits)}`;
    }

    function monthKeyOf(dateStr) {
      return String(dateStr || "").slice(0, 7);
    }

    function monthLabelOf(monthKey) {
      const parts = String(monthKey || "").split("-");
      return `${parts[0]} 年 ${Number(parts[1])} 月`;
    }

    function shiftMonthKey(monthKey, delta) {
      const [year, month] = String(monthKey).split("-").map(Number);
      const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
    }

    function calendarMonthCells(monthKey) {
      const [year, month] = String(monthKey).split("-").map(Number);
      const first = new Date(Date.UTC(year, month - 1, 1));
      const startWeekday = first.getUTCDay();
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const cells = [];
      for (let i = 0; i < startWeekday; i += 1) cells.push(null);
      for (let day = 1; day <= daysInMonth; day += 1) cells.push(`${monthKey}-${pad2(day)}`);
      while (cells.length % 7 !== 0) cells.push(null);
      return cells;
    }

    function buildTrendXAxis(visible, left, chartW, W, right, y, keyPrefix) {
      if (!visible.length) return [];
      const maxLabels = Math.max(2, Math.min(6, Math.floor(chartW / 95)));
      const labelCount = Math.min(maxLabels, visible.length);
      const indexes = [];
      if (visible.length <= labelCount) {
        for (let i = 0; i < visible.length; i += 1) indexes.push(i);
      } else {
        const seen = new Set();
        for (let i = 0; i < labelCount; i += 1) {
          const idx = Math.round((visible.length - 1) * (i / (labelCount - 1)));
          if (seen.has(idx)) continue;
          seen.add(idx);
          indexes.push(idx);
        }
      }
      const step = chartW / visible.length;
      return indexes.map((idx, order) => {
        const isSingle = visible.length === 1;
        const center = left + (isSingle ? chartW / 2 : idx * step + step / 2);
        const anchor = isSingle ? "middle" : order === 0 ? "start" : order === indexes.length - 1 ? "end" : "middle";
        const x = isSingle ? center : order === 0 ? left : order === indexes.length - 1 ? W - right : center;
        return h("text", {
          key: `${keyPrefix}-${visible[idx].d}-${idx}`,
          x, y, textAnchor: anchor,
          fontSize: 10, fill: "var(--ts-muted)",
        }, visible[idx].d.slice(5));
      });
    }

    function renderStackedCostChart({ visible, leafRows, maxValue, unit, W, costs }) {
      const H = 208;
      const left = 46;
      const top = 12;
      const bottom = 28;
      const costRows = Array.isArray(costs) ? costs : [];
      const costCurrency = costRows.length ? costRows[0].currency : null;
      const costEstimated = costRows.some(row => row.estimated === true);
      const extraCurrencies = [...new Set(costRows.slice(1).map(row => row.currency))];
      const costValueFor = item => {
        if (!costCurrency) return 0;
        const row = (item.costs || []).find(c => c.currency === costCurrency);
        const numeric = row ? Number(row.amount) : 0;
        return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
      };
      const costMax = Math.max(...visible.map(costValueFor), 0);
      const hasCost = !!costCurrency && costMax > 0;
      const right = hasCost ? 48 : 12;
      const chartW = Math.max(40, W - left - right);
      const chartH = H - top - bottom;
      const step = visible.length > 1 ? chartW / visible.length : chartW;
      const barGap = visible.length > 1 ? Math.min(2, chartW / visible.length * 0.18) : 0;
      const barW = visible.length > 1 ? Math.max(1, chartW / visible.length - barGap) : Math.min(42, chartW);
      const ticks = [0, 0.5, 1].map(r => ({ y: top + chartH - r * chartH, value: maxValue * r }));
      const costTicks = [0, 0.5, 1].map(r => ({ y: top + chartH - r * chartH, value: costMax * r }));
      const nodes = [];
      ticks.forEach((tick, idx) => {
        nodes.push(h("g", { key: `grid-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: tick.y, y2: tick.y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", {
            x: left - 7, y: tick.y + 3.5, textAnchor: "end",
            fontSize: 10, fill: "var(--ts-muted)",
          }, formatCompactAxis(tick.value)),
        ));
        if (hasCost) {
          nodes.push(h("text", {
            key: `cost-tick-${idx}`,
            x: W - right + 6, y: tick.y + 3.5, textAnchor: "start",
            fontSize: 10, fill: "var(--ts-c-cost)",
          }, formatCostAxis(costTicks[idx].value, costCurrency)));
        }
      });
      nodes.push(...visible.map((item, idx) => {
        const x = left + idx * step + (step - barW) / 2;
        const parts = item.parts || { cacheHit: 0, cacheMiss: 0, output: 0 };
        const values = leafRows.map(row => parts[row.key] || 0);
        const heights = stackSegmentHeights(values, maxValue, chartH, MIN_STACK_SEGMENT_HEIGHT);
        let stacked = 0;
        const segments = [];
        for (let i = 0; i < leafRows.length; i += 1) {
          const row = leafRows[i];
          const value = values[i];
          const hSeg = heights[i];
          if (!(value > 0) || !(hSeg > 0)) continue;
          const yBottom = top + chartH - stacked;
          const yTop = Math.max(top, yBottom - hSeg);
          stacked += yBottom - yTop;
          segments.push(h("rect", {
            key: `${item.d}-${row.key}`,
            x, y: yTop, width: barW, height: yBottom - yTop, rx: Math.min(1.5, barW / 2),
            fill: row.color,
            opacity: 0.92,
          }, h("title", null, `${item.d} · ${row.label} ${formatTokenCount(value, unit)}`)));
        }
        if (segments.length === 0) return null;
        const dayCost = costValueFor(item);
        const costBit = hasCost ? ` · ${formatMoneyAmount(dayCost, costCurrency)}` : "";
        return h("g", { key: item.d },
          h("title", null, `${item.d} · ${formatTokenCount(item.t, unit)} · ${item.r} 次请求${costBit}`),
          ...segments,
        );
      }));
      if (hasCost) {
        const points = visible.map((item, idx) => {
          const centerX = left + idx * step + step / 2;
          const y = top + chartH - (costValueFor(item) / costMax) * chartH;
          return { x: centerX, y, date: item.d, value: costValueFor(item) };
        });
        const d = points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
        const lineNodes = [
          h("path", {
            key: "cost-line", d, fill: "none",
            stroke: "var(--ts-c-cost)", strokeWidth: 2.2,
            strokeLinejoin: "round", strokeLinecap: "round",
          }),
        ];
        if (points.length <= 60) {
          points.forEach(point => lineNodes.push(h("circle", {
            key: `cost-dot-${point.date}`, cx: point.x, cy: point.y, r: 2.6,
            fill: "var(--ts-c-cost)",
          }, h("title", null, `${point.date} · ${costEstimated ? "估算花费" : "花费"} ${formatMoneyAmount(point.value, costCurrency)}`))));
        } else {
          lineNodes.push(h("title", { key: "cost-title" }, `每日${costEstimated ? "估算" : ""}花费（${costCurrency}）`));
        }
        nodes.push(h("g", { key: "cost-series" }, ...lineNodes));
        nodes.push(h("text", {
          key: "cost-axis-title",
          x: W - 4, y: top + chartH / 2,
          transform: `rotate(90 ${W - 4} ${top + chartH / 2})`,
          textAnchor: "middle", fontSize: 9.5, fill: "var(--ts-c-cost)",
        }, `花费（${costCurrency}）`));
        if (extraCurrencies.length) {
          nodes.push(h("text", {
            key: "cost-extra",
            x: W - 4, y: H - 8, textAnchor: "end",
            fontSize: 9, fill: "var(--ts-muted)",
          }, `另有 ${extraCurrencies.join(" / ")} 未叠加`));
        }
      }
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "sc-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": `每日 Token 用量堆叠柱状图${hasCost ? "与每日花费折线" : ""}（支持 Ctrl 加滚轮缩放）`,
      }, ...nodes);
    }

    function renderMultiLineChart({ visible, leafRows, unit, W }) {
      const H = 208;
      const left = 46;
      const top = 12;
      const bottom = 28;
      const outputRow = leafRows.find(row => row.key === "output") || null;
      const primaryRows = leafRows.filter(row => row.key !== "output");
      const isDual = primaryRows.length > 0 && !!outputRow;
      const leftRows = primaryRows.length ? primaryRows : (outputRow ? [outputRow] : []);
      const rightRows = isDual ? [outputRow] : [];
      const right = isDual ? 48 : 12;
      const chartW = Math.max(40, W - left - right);
      const chartH = H - top - bottom;
      const step = chartW / visible.length;
      const valueFor = (item, row) => Math.max(0, Number(item.parts && item.parts[row.key]) || 0);
      const leftMax = Math.max(1e-9, ...leftRows.flatMap(row => visible.map(item => valueFor(item, row))));
      const rightMax = Math.max(1e-9, ...rightRows.flatMap(row => visible.map(item => valueFor(item, row))));
      const ticks = [0, 0.5, 1].map(r => ({ y: top + chartH - r * chartH, value: leftMax * r }));
      const nodes = [];
      ticks.forEach((tick, idx) => {
        nodes.push(h("g", { key: `grid-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: tick.y, y2: tick.y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", {
            x: left - 7, y: tick.y + 3.5, textAnchor: "end",
            fontSize: 10, fill: "var(--ts-muted)",
          }, formatCompactAxis(tick.value)),
        ));
        if (isDual) {
          nodes.push(h("text", {
            key: `right-tick-${idx}`,
            x: W - right + 6, y: tick.y + 3.5, textAnchor: "start",
            fontSize: 10, fill: "var(--ts-c-out)",
          }, formatCompactAxis(rightMax * idx * 0.5)));
        }
      });
      const drawSeries = (row, maxValue, strokeWidth, keyPrefix) => {
        const points = visible.map((item, idx) => {
          const x = visible.length === 1 ? left + chartW / 2 : left + idx * step + step / 2;
          const y = top + chartH - (valueFor(item, row) / maxValue) * chartH;
          return { x, y, date: item.d, value: valueFor(item, row) };
        });
        const d = points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
        const out = [h("path", {
          key: `${keyPrefix}-line-${row.key}`, d, fill: "none",
          stroke: row.color, strokeWidth, strokeLinejoin: "round", strokeLinecap: "round",
        })];
        if (points.length <= 60) {
          points.forEach(point => out.push(h("circle", {
            key: `${keyPrefix}-pt-${row.key}-${point.date}`,
            cx: point.x, cy: point.y, r: 2.6, fill: row.color,
          }, h("title", null, `${point.date} · ${row.label} ${formatTokenCount(point.value, unit)}`))));
        } else {
          out.push(h("title", { key: `${keyPrefix}-title-${row.key}` }, `${row.label} 合计 ${formatTokenCount(row.total, unit)}`));
        }
        return out;
      };
      leftRows.forEach(row => nodes.push(h("g", { key: `series-left-${row.key}` }, ...drawSeries(row, leftMax, 2.2, "left"))));
      rightRows.forEach(row => nodes.push(h("g", { key: `series-right-${row.key}` }, ...drawSeries(row, rightMax, 2.2, "right"))));
      if (isDual) {
        nodes.push(h("text", {
          key: "right-axis-title",
          x: W - 4, y: top + chartH / 2,
          transform: `rotate(90 ${W - 4} ${top + chartH / 2})`,
          textAnchor: "middle", fontSize: 9.5, fill: "var(--ts-c-out)",
        }, "输出"));
      }
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "ml-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "每日 Token 多系列折线图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderSmallMultiplesChart({ visible, leafRows, unit, W }) {
      const left = 46;
      const right = 12;
      const top = 12;
      const bottom = 26;
      const totalH = 132;
      const sectionGap = 14;
      const miniH = 62;
      const miniGap = 10;
      const chartW = Math.max(40, W - left - right);
      const H = top + totalH + sectionGap + leafRows.length * miniH + Math.max(0, leafRows.length - 1) * miniGap + bottom;
      const step = chartW / visible.length;
      const xAt = idx => visible.length === 1 ? left + chartW / 2 : left + idx * step + step / 2;
      const totalMax = Math.max(1e-9, ...visible.map(item => item.t));
      const nodes = [];

      // 总量分面：堆叠面积（单日时用堆叠柱）
      nodes.push(h("rect", {
        key: "total-bg", x: left, y: top, width: chartW, height: totalH,
        rx: 10, fill: "var(--ts-inner)", opacity: 0.55,
      }));
      if (visible.length === 1) {
        const item = visible[0];
        const parts = item.parts || { cacheHit: 0, cacheMiss: 0, output: 0 };
        const values = leafRows.map(row => parts[row.key] || 0);
        const heights = stackSegmentHeights(values, totalMax, totalH - 8, MIN_STACK_SEGMENT_HEIGHT);
        const barW = Math.min(42, chartW * 0.5);
        let stacked = 0;
        for (let i = 0; i < leafRows.length; i += 1) {
          const hSeg = heights[i];
          if (!(values[i] > 0) || !(hSeg > 0)) continue;
          const yBottom = top + totalH - 4 - stacked;
          const yTop = Math.max(top + 4, yBottom - hSeg);
          stacked += yBottom - yTop;
          nodes.push(h("rect", {
            key: `total-bar-${leafRows[i].key}`,
            x: xAt(0) - barW / 2, y: yTop, width: barW, height: yBottom - yTop,
            fill: leafRows[i].color, opacity: 0.9,
          }, h("title", null, `${item.d} · ${leafRows[i].label} ${formatTokenCount(values[i], unit)}`)));
        }
      } else {
        let base = new Array(visible.length).fill(0);
        leafRows.forEach(row => {
          const values = visible.map(item => Math.max(0, Number(item.parts && item.parts[row.key]) || 0));
          const topValues = base.map((value, idx) => value + values[idx]);
          const topPoints = topValues.map((value, idx) => `${xAt(idx).toFixed(1)},${(top + totalH - (value / totalMax) * totalH).toFixed(1)}`);
          const bottomPoints = [...base].reverse().map((value, reverseIdx) => {
            const idx = visible.length - 1 - reverseIdx;
            return `${xAt(idx).toFixed(1)},${(top + totalH - (value / totalMax) * totalH).toFixed(1)}`;
          });
          nodes.push(h("polygon", {
            key: `total-area-${row.key}`,
            points: [...topPoints, ...bottomPoints].join(" "),
            fill: row.color, opacity: 0.86,
          }, h("title", null, `${row.label} 合计 ${formatTokenCount(row.total, unit)}`)));
          base = topValues;
        });
      }
      nodes.push(h("text", {
        key: "total-label", x: left + 8, y: top + 16,
        fontSize: 11, fontWeight: 600, fill: "var(--ts-text)",
      }, "总量"));
      nodes.push(h("text", {
        key: "total-max", x: W - right - 6, y: top + 16, textAnchor: "end",
        fontSize: 10, fill: "var(--ts-muted)",
      }, formatCompactAxis(totalMax)));

      leafRows.forEach((row, rowIndex) => {
        const y = top + totalH + sectionGap + rowIndex * (miniH + miniGap);
        const plotTop = y + 18;
        const plotH = miniH - 24;
        const rowMax = Math.max(1e-9, ...visible.map(item => Number(item.parts && item.parts[row.key]) || 0));
        nodes.push(h("rect", {
          key: `mini-bg-${row.key}`, x: left, y, width: chartW, height: miniH,
          rx: 10, fill: "var(--ts-inner)", opacity: 0.38,
        }));
        nodes.push(h("text", {
          key: `mini-label-${row.key}`, x: left + 8, y: y + 14,
          fontSize: 10.5, fontWeight: 600, fill: row.color,
        }, row.label));
        nodes.push(h("text", {
          key: `mini-max-${row.key}`, x: W - right - 6, y: y + 14, textAnchor: "end",
          fontSize: 9.5, fill: "var(--ts-muted)",
        }, formatCompactAxis(rowMax)));
        if (visible.length === 1) {
          const value = Number(visible[0].parts && visible[0].parts[row.key]) || 0;
          const barW = 20;
          const barH = Math.max(2, (value / rowMax) * plotH);
          nodes.push(h("rect", {
            key: `mini-bar-${row.key}`, x: xAt(0) - barW / 2, y: plotTop + plotH - barH,
            width: barW, height: barH, rx: 2, fill: row.color, opacity: 0.85,
          }, h("title", null, `${visible[0].d} · ${row.label} ${formatTokenCount(value, unit)}`)));
        } else {
          const points = visible.map((item, idx) => {
            const value = Number(item.parts && item.parts[row.key]) || 0;
            return {
              x: xAt(idx),
              y: plotTop + plotH - (value / rowMax) * plotH,
              date: item.d, value,
            };
          });
          const d = points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
          const areaPoints = `${points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} ${xAt(visible.length - 1).toFixed(1)},${(plotTop + plotH).toFixed(1)} ${xAt(0).toFixed(1)},${(plotTop + plotH).toFixed(1)}`;
          nodes.push(h("polygon", {
            key: `mini-area-${row.key}`, points: areaPoints,
            fill: row.color, opacity: 0.14,
          }));
          nodes.push(h("path", {
            key: `mini-line-${row.key}`, d, fill: "none",
            stroke: row.color, strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round",
          }, h("title", null, `${row.label} 合计 ${formatTokenCount(row.total, unit)}`)));
        }
      });
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "sm-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "每日 Token 小多图分面趋势（总量与各类 Token 独立纵轴，支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function weekdayIndex(dateStr) {
      const dt = parseDateStr(dateStr);
      if (!dt) return 0;
      const day = dt.getUTCDay();
      return day === 0 ? 6 : day - 1;
    }

    function quantile(sorted, p) {
      if (!sorted.length) return 0;
      const pos = (sorted.length - 1) * p;
      const base = Math.floor(pos);
      const rest = pos - base;
      const next = sorted[Math.min(sorted.length - 1, base + 1)];
      return sorted[base] + (next - sorted[base]) * rest;
    }

    function truncateChartLabel(value, maxLength) {
      const text = String(value || "");
      return text.length > maxLength ? `${text.slice(0, Math.max(1, maxLength - 1))}…` : text;
    }

    function formatSignedCompact(value) {
      const numeric = Number(value) || 0;
      if (numeric === 0) return "0";
      return `${numeric > 0 ? "+" : "-"}${formatCompactAxis(Math.abs(numeric))}`;
    }

    function niceBubbleScale(maxCost, distinctCount, W) {
      let tiers = W >= 700 ? 4 : W >= 480 ? 3 : 2;
      tiers = Math.max(1, Math.min(tiers, Math.max(1, distinctCount)));
      if (tiers === 1) return { tiers, upper: maxCost, thresholds: [maxCost] };
      const exp = Math.floor(Math.log10(maxCost / tiers));
      const base = 10 ** exp;
      const fraction = (maxCost / tiers) / base;
      const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
      const step = niceFraction * base;
      let upper = Math.ceil(maxCost / step - 1e-9) * step;
      if (upper < maxCost * 1.04) upper += step;
      const thresholds = [];
      for (let i = 1; i <= tiers; i += 1) thresholds.push(upper * i / tiers);
      return { tiers, upper, thresholds };
    }

    function renderBubbleScatterChart({ visible, leafRows, unit, W, costs }) {
      const H = 260;
      const left = 46;
      const right = 16;
      const top = 16;
      const bottomX = 204;
      const costRows = Array.isArray(costs) ? costs : [];
      const costCurrency = costRows.length ? costRows[0].currency : null;
      const costEstimated = costRows.some(row => row.estimated === true);
      const costValueFor = item => {
        if (!costCurrency) return 0;
        const row = (item.costs || []).find(c => c.currency === costCurrency);
        const numeric = row ? Number(row.amount) : 0;
        return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
      };
      const pointsData = visible.map(item => ({
        date: item.d,
        requests: Math.max(0, Number(item.r) || 0),
        tokens: Math.max(0, Number(item.t) || 0),
        cost: costValueFor(item),
        hitRate: typeof item.hitRate === "number" && Number.isFinite(item.hitRate) ? clampNumber(item.hitRate, 0, 1) : null,
      })).filter(item => item.requests > 0 || item.tokens > 0);
      if (!pointsData.length) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无气泡数据");
      const chartW = Math.max(40, W - left - right);
      const chartH = bottomX - top;
      const maxReq = Math.max(...pointsData.map(p => p.requests), 0);
      const maxTokens = Math.max(...pointsData.map(p => p.tokens), 0);
      const xMax = Math.max(maxReq * 1.12, 1);
      const yMax = Math.max(maxTokens * 1.12, 1);
      const avgReq = visible.reduce((sum, item) => sum + (Number(item.r) || 0), 0) / visible.length;
      const avgTokens = visible.reduce((sum, item) => sum + (Number(item.t) || 0), 0) / visible.length;
      const costsPositive = pointsData.map(p => p.cost).filter(v => v > 0);
      const distinctCosts = new Set(costsPositive.map(v => v.toFixed(8))).size;
      const scale = distinctCosts > 0 ? niceBubbleScale(Math.max(...costsPositive), distinctCosts, W) : null;
      const rMax = clampNumber(W * 0.018, 10, 16);
      const rMin = 2.5;
      const radiusFor = cost => {
        if (!scale) return rMin;
        return rMin + Math.sqrt(clampNumber(cost / scale.upper, 0, 1)) * (rMax - rMin);
      };
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const y = bottomX - ratio * chartH;
        nodes.push(h("g", { key: `bubble-y-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: y, y2: y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", { x: left - 7, y: y + 3.5, textAnchor: "end", fontSize: 10, fill: "var(--ts-muted)" },
            formatCompactAxis(yMax * ratio)),
        ));
      });
      [0, 0.5, 1].forEach((ratio, idx) => {
        const x = left + ratio * chartW;
        nodes.push(h("g", { key: `bubble-x-${idx}` },
          h("line", {
            x1: x, x2: x, y1: top, y2: bottomX,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", {
            x, y: bottomX + 15, textAnchor: idx === 0 ? "start" : idx === 2 ? "end" : "middle",
            fontSize: 10, fill: "var(--ts-muted)",
          }, formatCompactAxis(xMax * ratio)),
        ));
      });
      const avgX = left + clampNumber(avgReq / xMax, 0, 1) * chartW;
      const avgY = bottomX - clampNumber(avgTokens / yMax, 0, 1) * chartH;
      nodes.push(h("g", { key: "bubble-averages" },
        h("line", { x1: avgX, x2: avgX, y1: top, y2: bottomX, stroke: "var(--ts-muted)", strokeWidth: 1, strokeDasharray: "4 4", opacity: 0.65 }),
        h("line", { x1: left, x2: W - right, y1: avgY, y2: avgY, stroke: "var(--ts-muted)", strokeWidth: 1, strokeDasharray: "4 4", opacity: 0.65 }),
      ));
      let peak = pointsData[0];
      for (const point of pointsData) if (point.tokens > peak.tokens) peak = point;
      const bubbles = pointsData.map(point => {
        const px = left + clampNumber(point.requests / xMax, 0, 1) * chartW;
        const py = bottomX - clampNumber(point.tokens / yMax, 0, 1) * chartH;
        const r = point.cost > 0 ? Math.max(3, radiusFor(point.cost)) : 3;
        const hitPct = point.hitRate == null ? 0 : Math.round(point.hitRate * 100);
        const fill = point.hitRate == null
          ? "var(--ts-muted)"
          : `color-mix(in srgb, var(--ts-c-hit) ${hitPct}%, var(--ts-c-miss))`;
        const hitText = point.hitRate == null ? "缓存命中率未知" : `缓存命中率 ${formatPercent(point.hitRate)}`;
        const costText = costCurrency && point.cost > 0
          ? `${costEstimated ? "估算花费" : "花费"} ${formatMoneyAmount(point.cost, costCurrency)}`
          : "无花费数据";
        return h("circle", {
          key: `bubble-${point.date}`,
          cx: px, cy: py, r,
          fill, fillOpacity: 0.74,
          stroke: "var(--ts-card)", strokeWidth: 1.2,
        }, h("title", null, `${point.date} · ${point.requests} 次请求 · ${formatTokenCount(point.tokens, unit)} · ${costText} · ${hitText}`));
      });
      nodes.push(h("g", { key: "bubble-points" }, ...bubbles));
      const peakX = left + clampNumber(peak.requests / xMax, 0, 1) * chartW;
      const peakY = bottomX - clampNumber(peak.tokens / yMax, 0, 1) * chartH;
      const peakR = peak.cost > 0 ? Math.max(3, radiusFor(peak.cost)) : 3;
      const peakRightSide = peakX > W - right - 100;
      const peakLabel = `峰值 ${peak.date.slice(5)} · ${formatTokenCount(peak.tokens, unit)}`;
      nodes.push(h("text", {
        key: "bubble-peak-label",
        x: peakRightSide ? peakX - peakR - 4 : peakX + peakR + 4,
        y: Math.max(top + 10, peakY - peakR - 4),
        textAnchor: peakRightSide ? "end" : "start",
        fontSize: 9.5, fontWeight: 600, fill: "var(--ts-c-cost)",
      }, peakLabel));
      nodes.push(h("text", { key: "bubble-x-title", x: left + chartW / 2, y: bottomX + 30, textAnchor: "middle", fontSize: 10, fill: "var(--ts-muted)" }, "每日请求数"));
      nodes.push(h("text", {
        key: "bubble-y-title",
        x: 12, y: top + chartH / 2,
        transform: `rotate(-90 12 ${top + chartH / 2})`,
        textAnchor: "middle", fontSize: 10, fill: "var(--ts-muted)",
      }, "每日 Token"));
      if (scale && costCurrency) {
        const sizeNote = `气泡大小 = 每日${costEstimated ? "估算" : ""}花费（${costCurrency}）`;
        const legendNodes = [h("text", {
          key: "bubble-size-note",
          x: left, y: H - 6, fontSize: 9.5, fill: "var(--ts-muted)",
        }, sizeNote)];
        const noteWidth = [...sizeNote].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 9.5 : 5.4), 0);
        let cursorX = left + noteWidth + 14;
        for (const value of scale.thresholds) {
          const r = radiusFor(value);
          const label = formatMoneyAmount(value, costCurrency);
          const itemWidth = r * 2 + label.length * 5.6 + 13;
          if (cursorX + itemWidth > W - 4) break;
          const cx = cursorX + r;
          legendNodes.push(h("circle", {
            key: `size-dot-${value}`,
            cx, cy: H - 12, r: Math.max(2, Math.min(r, 11)),
            fill: "color-mix(in srgb, var(--ts-accent) 16%, var(--ts-card))",
            stroke: "var(--ts-border)", strokeWidth: 1,
          }));
          legendNodes.push(h("text", {
            key: `size-label-${value}`,
            x: cx + r + 4, y: H - 8, fontSize: 9.5, fill: "var(--ts-muted)",
          }, label));
          cursorX += itemWidth;
        }
        nodes.push(h("g", { key: "bubble-size-legend" }, ...legendNodes));
      } else {
        nodes.push(h("text", {
          key: "bubble-size-empty", x: left, y: H - 6, fontSize: 9.5, fill: "var(--ts-muted)",
        }, "暂无花费数据，气泡统一为最小尺寸"));
      }
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "每日请求数与 Token 总量气泡散点图（气泡大小表示花费，颜色表示缓存命中率，支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderModelDateHeatmap({ visible, leafRows, unit, W }) {
      const totals = new Map();
      for (const item of visible) {
        const models = item.models && typeof item.models === "object" ? item.models : {};
        for (const [name, value] of Object.entries(models)) {
          const numeric = Number(value) || 0;
          if (numeric > 0) totals.set(name, (totals.get(name) || 0) + numeric);
        }
      }
      if (!totals.size) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无模型拆分数据");
      const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const maxRows = 8;
      let rows;
      if (sorted.length <= maxRows) {
        rows = sorted.map(([name]) => name);
      } else {
        rows = sorted.slice(0, maxRows - 1).map(([name]) => name);
        rows.push("__other__");
      }
      const grandTotal = sorted.reduce((sum, [, value]) => sum + value, 0);
      const rowMeta = rows.map((name, idx) => {
        const values = visible.map(item => {
          const models = item.models && typeof item.models === "object" ? item.models : {};
          if (name !== "__other__") return Math.max(0, Number(models[name]) || 0);
          let sum = 0;
          for (const [model, value] of Object.entries(models)) {
            if (!sorted.slice(0, maxRows - 1).some(([topName]) => topName === model)) sum += Number(value) || 0;
          }
          return sum;
        });
        const total = values.reduce((a, b) => a + b, 0);
        return {
          key: name === "__other__" ? `other-${idx}` : name,
          name: name === "__other__" ? "其他" : name,
          values,
          total,
          share: grandTotal > 0 ? total / grandTotal : 0,
        };
      }).filter(row => row.total > 0);
      if (!rowMeta.length) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无模型拆分数据");
      const globalMax = Math.max(...rowMeta.flatMap(row => row.values), 1e-9);
      const left = W < 520 ? 102 : 128;
      const right = 10;
      const top = 10;
      const rowH = 30;
      const bottom = 28;
      const H = top + rowMeta.length * rowH + bottom;
      const chartW = Math.max(40, W - left - right);
      const cellW = chartW / visible.length;
      const gap = Math.min(2, cellW * 0.16);
      const cellH = 18;
      const peakRow = rowMeta.reduce((best, row, idx) => {
        let peak = best;
        for (const value of row.values) if (value > peak.value) peak = { value, idx };
        return peak;
      }, { value: -1, idx: 0 });
      const nodes = [];
      rowMeta.forEach((row, rowIdx) => {
        const cy = top + rowIdx * rowH + rowH / 2;
        nodes.push(h("text", {
          key: `md-name-${row.key}`, x: 2, y: cy - 1,
          fontSize: 10.5, fontWeight: 600, fill: "var(--ts-text)",
        }, truncateChartLabel(row.name, W < 520 ? 12 : 20), h("title", null, row.name)));
        nodes.push(h("text", {
          key: `md-meta-${row.key}`, x: 2, y: cy + 11,
          fontSize: 9.5, fill: "var(--ts-muted)",
        }, `${formatPercent(row.share)} · ${formatTokenCount(row.total, unit)}`));
        row.values.forEach((value, dayIdx) => {
          const x = left + dayIdx * cellW + gap / 2;
          const y = cy - cellH / 2;
          const width = Math.max(1, cellW - gap);
          const intensity = value > 0 ? 14 + 86 * (value / globalMax) : 0;
          if (value > 0) {
            nodes.push(h("rect", {
              key: `md-cell-${row.key}-${visible[dayIdx].d}`,
              x, y, width, height: cellH, rx: Math.min(2.5, width / 3),
              fill: `color-mix(in srgb, var(--ts-accent) ${intensity.toFixed(0)}%, var(--ts-card))`,
              stroke: rowIdx === peakRow.idx && value === peakRow.value ? "var(--ts-c-cost)" : "none",
              strokeWidth: rowIdx === peakRow.idx && value === peakRow.value ? 1.6 : 0,
            }, h("title", null, `${visible[dayIdx].d} · ${row.name} · ${formatTokenCount(value, unit)}`)));
          }
        });
      });
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "md-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "模型与日期 Token 用量热力矩阵（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderWeekdayDistributionChart({ visible, leafRows, unit, W }) {
      const H = 232;
      const left = 46;
      const right = 12;
      const top = 18;
      const bottom = 30;
      const chartW = Math.max(40, W - left - right);
      const chartH = H - top - bottom;
      const maxValue = Math.max(...visible.map(item => Number(item.t) || 0), 1e-9);
      const groups = Array.from({ length: 7 }, () => []);
      visible.forEach((item, idx) => {
        groups[weekdayIndex(item.d)].push({ ...item, visibleIndex: idx });
      });
      const latestDate = visible[visible.length - 1].d;
      const step = chartW / 7;
      const yFor = value => top + chartH - clampNumber(value / maxValue, 0, 1) * chartH;
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const y = top + chartH - ratio * chartH;
        nodes.push(h("g", { key: `wd-grid-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: y, y2: y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", { x: left - 7, y: y + 3.5, textAnchor: "end", fontSize: 10, fill: "var(--ts-muted)" },
            formatCompactAxis(maxValue * ratio)),
        ));
      });
      const weekLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      groups.forEach((group, idx) => {
        const cx = left + idx * step + step / 2;
        nodes.push(h("text", {
          key: `wd-label-${idx}`, x: cx, y: H - 9, textAnchor: "middle", fontSize: 10, fill: "var(--ts-muted)",
        }, weekLabels[idx]));
        if (!group.length) {
          nodes.push(h("text", { key: `wd-none-${idx}`, x: cx, y: top + chartH / 2, textAnchor: "middle", fontSize: 10, fill: "var(--ts-muted)" }, "—"));
          return;
        }
        const values = group.map(item => Math.max(0, Number(item.t) || 0)).sort((a, b) => a - b);
        const q1 = quantile(values, 0.25);
        const median = quantile(values, 0.5);
        const q3 = quantile(values, 0.75);
        const iqr = q3 - q1;
        const lowerFence = q1 - 1.5 * iqr;
        const upperFence = q3 + 1.5 * iqr;
        const whiskLo = Math.min(...values.filter(v => v >= lowerFence), q1);
        const whiskHi = Math.max(...values.filter(v => v <= upperFence), q3);
        const boxW = Math.min(26, step * 0.46);
        const capW = Math.min(14, boxW * 0.62);
        const yQ1 = yFor(q1);
        const yMed = yFor(median);
        const yQ3 = yFor(q3);
        const yLo = yFor(whiskLo);
        const yHi = yFor(whiskHi);
        nodes.push(h("g", { key: `wd-box-${idx}` },
          h("title", null, `${weekLabels[idx]} · ${group.length} 天 · 中位数 ${formatTokenCount(median, unit)} · 四分位 ${formatTokenCount(q1, unit)}–${formatTokenCount(q3, unit)}`),
          h("line", { x1: cx, x2: cx, y1: yHi, y2: yLo, stroke: "var(--ts-muted)", strokeWidth: 1.2, opacity: 0.75 }),
          h("line", { x1: cx - capW / 2, x2: cx + capW / 2, y1: yHi, y2: yHi, stroke: "var(--ts-muted)", strokeWidth: 1.2, opacity: 0.75 }),
          h("line", { x1: cx - capW / 2, x2: cx + capW / 2, y1: yLo, y2: yLo, stroke: "var(--ts-muted)", strokeWidth: 1.2, opacity: 0.75 }),
          h("rect", {
            x: cx - boxW / 2, y: Math.min(yQ1, yQ3), width: boxW, height: Math.max(1.5, Math.abs(yQ3 - yQ1)), rx: 3,
            fill: "color-mix(in srgb, var(--ts-accent) 16%, var(--ts-card))",
            stroke: "var(--ts-accent)", strokeWidth: 1.2,
          }),
          h("line", { x1: cx - boxW / 2, x2: cx + boxW / 2, y1: yMed, y2: yMed, stroke: "var(--ts-accent)", strokeWidth: 1.8 }),
        ));
        group.forEach((item, pointIdx) => {
          const value = Math.max(0, Number(item.t) || 0);
          if (value <= 0) return;
          let hash = 0;
          for (let i = 0; i < item.d.length; i += 1) hash = (hash * 31 + item.d.charCodeAt(i)) % 997;
          const jitter = ((hash / 996) - 0.5) * Math.min(22, step * 0.44);
          const latest = item.d === latestDate;
          nodes.push(h("circle", {
            key: `wd-dot-${item.d}-${pointIdx}`,
            cx: cx + jitter, cy: yFor(value), r: latest ? 3.3 : 2.2,
            fill: latest ? "var(--ts-c-cost)" : "var(--ts-accent)",
            fillOpacity: latest ? 1 : 0.58,
            stroke: "var(--ts-card)", strokeWidth: 0.8,
          }, h("title", null, `${item.d} · ${weekLabels[idx]} · ${formatTokenCount(value, unit)}${latest ? " · 最新一日" : ""}`)));
        });
      });
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "周内用量分布箱线图与每日散点（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderWeekDumbbellChart({ visible, leafRows, unit, W }) {
      if (visible.length < 14) {
        return h("div", { className: "dshTokenStatsChartEmpty" }, `周环比需要至少 14 天，当前显示 ${visible.length} 天`);
      }
      const prevDays = visible.slice(-14, -7);
      const currDays = visible.slice(-7);
      const H = 236;
      const left = 42;
      const right = 86;
      const top = 34;
      const bottom = 28;
      const chartW = Math.max(40, W - left - right);
      const rowH = (H - top - bottom) / 7;
      const prevTotal = prevDays.reduce((sum, item) => sum + (Number(item.t) || 0), 0);
      const currTotal = currDays.reduce((sum, item) => sum + (Number(item.t) || 0), 0);
      const maxValue = Math.max(...prevDays.map(d => Number(d.t) || 0), ...currDays.map(d => Number(d.t) || 0), 1e-9);
      const xMax = maxValue * 1.08;
      const xFor = value => left + clampNumber(value / xMax, 0, 1) * chartW;
      const weekLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      const prevByWeekday = new Map(prevDays.map(d => [weekdayIndex(d.d), d]));
      const currByWeekday = new Map(currDays.map(d => [weekdayIndex(d.d), d]));
      const changePct = prevTotal > 0 ? (currTotal - prevTotal) / prevTotal : null;
      const currRange = `${currDays[0].d.slice(5)} 至 ${currDays[6].d.slice(5)}`;
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const x = left + ratio * chartW;
        nodes.push(h("g", { key: `wdm-grid-${idx}` },
          h("line", {
            x1: x, x2: x, y1: top, y2: H - bottom,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", { x, y: H - 9, textAnchor: idx === 0 ? "start" : idx === 2 ? "end" : "middle", fontSize: 10, fill: "var(--ts-muted)" },
            formatCompactAxis(xMax * ratio)),
        ));
      });
      nodes.push(h("text", { key: "wdm-summary", x: left, y: 15, fontSize: 10.5, fontWeight: 600, fill: "var(--ts-text)" },
        `${currRange} 合计 ${formatTokenCount(currTotal, unit)}`));
      nodes.push(h("text", {
        key: "wdm-change", x: W - right, y: 15, textAnchor: "end", fontSize: 10.5, fontWeight: 600,
        fill: changePct == null ? "var(--ts-muted)" : changePct >= 0 ? "var(--ts-green)" : "var(--ts-red)",
      }, changePct == null ? "上周无数据" : `较上周 ${changePct >= 0 ? "+" : ""}${(changePct * 100).toFixed(1)}%`));
      for (let weekday = 0; weekday < 7; weekday += 1) {
        const cy = top + weekday * rowH + rowH / 2;
        const prev = prevByWeekday.get(weekday);
        const curr = currByWeekday.get(weekday);
        const prevValue = prev ? Math.max(0, Number(prev.t) || 0) : 0;
        const currValue = curr ? Math.max(0, Number(curr.t) || 0) : 0;
        const delta = currValue - prevValue;
        const xPrev = xFor(prevValue);
        const xCurr = xFor(currValue);
        nodes.push(h("line", {
          key: `wdm-bg-${weekday}`, x1: left, x2: W - right, y1: cy, y2: cy,
          stroke: "var(--ts-border-soft)", strokeWidth: 0.6, opacity: 0.7,
        }));
        nodes.push(h("text", { key: `wdm-label-${weekday}`, x: left - 8, y: cy + 3.5, textAnchor: "end", fontSize: 10.5, fill: "var(--ts-sub)" }, weekLabels[weekday]));
        nodes.push(h("line", {
          key: `wdm-line-${weekday}`, x1: xPrev, x2: xCurr, y1: cy, y2: cy,
          stroke: "var(--ts-muted)", strokeWidth: 2, opacity: 0.42, strokeLinecap: "round",
        }));
        nodes.push(h("circle", {
          key: `wdm-prev-${weekday}`, cx: xPrev, cy, r: 4.2,
          fill: "#b8c3d9", stroke: "var(--ts-card)", strokeWidth: 1,
        }, h("title", null, `${weekLabels[weekday]} · 上周 ${prev ? prev.d : "—"} · ${formatTokenCount(prevValue, unit)}`)));
        nodes.push(h("circle", {
          key: `wdm-curr-${weekday}`, cx: xCurr, cy, r: 4.8,
          fill: delta >= 0 ? "var(--ts-accent)" : "var(--ts-red)", stroke: "var(--ts-card)", strokeWidth: 1,
        }, h("title", null, `${weekLabels[weekday]} · 本周 ${curr ? curr.d : "—"} · ${formatTokenCount(currValue, unit)} · 较上周 ${delta >= 0 ? "+" : ""}${formatTokenCount(Math.abs(delta), unit)}`)));
        nodes.push(h("text", {
          key: `wdm-delta-${weekday}`, x: W - right + 8, y: cy + 3.5, textAnchor: "start", fontSize: 10,
          fontWeight: 600, fill: delta >= 0 ? "var(--ts-green)" : "var(--ts-red)",
        }, `${delta >= 0 ? "+" : "-"}${formatTokenCount(Math.abs(delta), unit)}`));
      }
      nodes.push(h("text", {
        key: "wdm-axis-title", x: left + chartW / 2, y: H - 8, textAnchor: "middle",
        fontSize: 9.5, fill: "var(--ts-muted)", opacity: 0,
      }, ""));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "本周与上周按星期对齐的周环比哑铃图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderMirroredBarsChart({ visible, leafRows, maxValue, unit, W, costs }) {
      const H = 286;
      const left = 46;
      const right = 14;
      const top = 26;
      const topH = 104;
      const gap = 26;
      const bottomH = 100;
      const topBase = top + topH;
      const bottomBase = topBase + gap;
      const costRows = Array.isArray(costs) ? costs : [];
      const costCurrency = costRows.length ? costRows[0].currency : null;
      const costEstimated = costRows.some(row => row.estimated === true);
      const costValueFor = item => {
        if (!costCurrency) return 0;
        const row = (item.costs || []).find(c => c.currency === costCurrency);
        const numeric = row ? Number(row.amount) : 0;
        return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
      };
      const costMax = Math.max(...visible.map(costValueFor), 0);
      const hasCost = !!costCurrency && costMax > 0;
      const chartW = Math.max(40, W - left - right);
      const step = visible.length > 1 ? chartW / visible.length : chartW;
      const barGap = visible.length > 1 ? Math.min(2, chartW / visible.length * 0.18) : 0;
      const barW = visible.length > 1 ? Math.max(1, chartW / visible.length - barGap) : Math.min(42, chartW);
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const yTop = topBase - ratio * topH;
        const yBottom = bottomBase + ratio * bottomH;
        if (idx > 0) {
          nodes.push(h("line", { key: `mir-top-grid-${idx}`, x1: left, x2: W - right, y1: yTop, y2: yTop, stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: "3 4" }));
          nodes.push(h("line", { key: `mir-bottom-grid-${idx}`, x1: left, x2: W - right, y1: yBottom, y2: yBottom, stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: "3 4" }));
        }
        nodes.push(h("text", { key: `mir-top-tick-${idx}`, x: left - 7, y: yTop + 3.5, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-muted)" }, formatCompactAxis(maxValue * ratio)));
        if (hasCost) {
          nodes.push(h("text", { key: `mir-bottom-tick-${idx}`, x: left - 7, y: yBottom + 3.5, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-c-cost)" }, formatCostAxis(costMax * ratio, costCurrency)));
        }
      });
      nodes.push(h("line", { key: "mir-top-base", x1: left, x2: W - right, y1: topBase, y2: topBase, stroke: "var(--ts-border-soft)", strokeWidth: 1 }));
      nodes.push(h("line", { key: "mir-bottom-base", x1: left, x2: W - right, y1: bottomBase, y2: bottomBase, stroke: "var(--ts-border-soft)", strokeWidth: 1 }));
      nodes.push(h("text", { key: "mir-top-title", x: left, y: 14, fontSize: 10, fontWeight: 600, fill: "var(--ts-text)" }, "Token"));
      nodes.push(h("text", {
        key: "mir-bottom-title", x: left, y: bottomBase - 8, fontSize: 10, fontWeight: 600, fill: "var(--ts-c-cost)",
      }, `${costEstimated ? "估算" : ""}花费${hasCost ? `（${costCurrency}）` : ""}`));
      visible.forEach((item, idx) => {
        const x = left + idx * step + (step - barW) / 2;
        const parts = item.parts || { cacheHit: 0, cacheMiss: 0, output: 0 };
        const values = leafRows.map(row => Math.max(0, parts[row.key] || 0));
        if (values.some(v => v > 0)) {
          const heights = stackSegmentHeights(values, maxValue, topH, MIN_STACK_SEGMENT_HEIGHT);
          let stacked = 0;
          const segs = [];
          for (let i = 0; i < leafRows.length; i += 1) {
            if (!(values[i] > 0) || !(heights[i] > 0)) continue;
            const yBottom = topBase - stacked;
            const yTop = Math.max(top, yBottom - heights[i]);
            stacked += yBottom - yTop;
            segs.push(h("rect", {
              key: `mir-top-${item.d}-${leafRows[i].key}`,
              x, y: yTop, width: barW, height: yBottom - yTop,
              rx: Math.min(1.5, barW / 2), fill: leafRows[i].color, opacity: 0.92,
            }));
          }
          nodes.push(h("g", { key: `mir-top-day-${item.d}` },
            h("title", null, `${item.d} · ${formatTokenCount(item.t, unit)} · ${item.r} 次请求`),
            ...segs,
          ));
        }
        if (hasCost) {
          const cost = costValueFor(item);
          if (cost > 0) {
            const barH = Math.max(1.5, (cost / costMax) * bottomH);
            nodes.push(h("rect", {
              key: `mir-cost-${item.d}`, x, y: bottomBase, width: barW, height: barH,
              rx: Math.min(1.5, barW / 2), fill: "var(--ts-c-cost)", opacity: 0.82,
            }, h("title", null, `${item.d} · ${costEstimated ? "估算花费" : "花费"} ${formatMoneyAmount(cost, costCurrency)}`)));
          }
        }
      });
      if (!hasCost) {
        nodes.push(h("text", {
          key: "mir-no-cost", x: left + chartW / 2, y: bottomBase + bottomH / 2 + 4,
          textAnchor: "middle", fontSize: 10.5, fill: "var(--ts-muted)",
        }, "暂无花费数据"));
      }
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "mir-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "上半区 Token 堆叠柱、下半区倒置花费柱的双轴镜像柱图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderCumulativeIncrementChart({ visible, leafRows, unit, W }) {
      const H = 268;
      const left = 46;
      const right = 12;
      const top = 20;
      const topH = 108;
      const topBase = top + topH;
      const bottomTop = topBase + 32;
      const bottomH = 70;
      const bottomBase = bottomTop + bottomH;
      const chartW = Math.max(40, W - left - right);
      const step = visible.length > 1 ? chartW / visible.length : chartW;
      const xAt = idx => left + (visible.length === 1 ? chartW / 2 : idx * step + step / 2);
      const barGap = visible.length > 1 ? Math.min(2, chartW / visible.length * 0.18) : 0;
      const barW = visible.length > 1 ? Math.max(1, chartW / visible.length - barGap) : Math.min(42, chartW);
      const total = visible.reduce((sum, item) => sum + (Number(item.t) || 0), 0);
      const maxDaily = Math.max(...visible.map(item => Number(item.t) || 0), 1e-9);
      const avgDaily = total / Math.max(1, visible.length);
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const y = topBase - ratio * topH;
        nodes.push(h("g", { key: `cum-grid-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: y, y2: y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", { x: left - 7, y: y + 3.5, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-muted)" },
            formatCompactAxis(total * ratio)),
        ));
      });
      nodes.push(h("text", { key: "cum-title", x: left, y: 13, fontSize: 10.5, fontWeight: 600, fill: "var(--ts-text)" },
        `累计 ${formatTokenCount(total, unit)}`));
      nodes.push(h("text", { key: "cum-ref-label", x: W - right, y: 13, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-muted)" }, "匀速参考"));
      nodes.push(h("line", {
        key: "cum-reference", x1: left, x2: W - right, y1: topBase, y2: top,
        stroke: "var(--ts-muted)", strokeWidth: 1.2, strokeDasharray: "4 4", opacity: 0.55,
      }));
      let running = 0;
      const cumulativePoints = visible.map((item, idx) => {
        running += Number(item.t) || 0;
        return {
          x: xAt(idx),
          y: topBase - clampNumber(running / Math.max(total, 1e-9), 0, 1) * topH,
          date: item.d, value: running,
        };
      });
      const cumLine = cumulativePoints.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
      nodes.push(h("path", {
        key: "cum-line", d: cumLine, fill: "none",
        stroke: "var(--ts-accent)", strokeWidth: 2.2, strokeLinejoin: "round", strokeLinecap: "round",
      }));
      if (cumulativePoints.length <= 60) {
        cumulativePoints.forEach(p => nodes.push(h("circle", {
          key: `cum-dot-${p.date}`, cx: p.x, cy: p.y, r: 2.4, fill: "var(--ts-accent)",
        }, h("title", null, `${p.date} · 累计 ${formatTokenCount(p.value, unit)}`))));
      }
      nodes.push(h("text", { key: "inc-title", x: left, y: bottomTop - 8, fontSize: 10.5, fontWeight: 600, fill: "var(--ts-text)" }, "每日增量"));
      nodes.push(h("text", { key: "inc-avg-label", x: W - right, y: bottomTop - 8, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-c-cost)" },
        `日均 ${formatTokenCount(avgDaily, unit)}`));
      nodes.push(h("line", { key: "inc-baseline", x1: left, x2: W - right, y1: bottomBase, y2: bottomBase, stroke: "var(--ts-border-soft)", strokeWidth: 1 }));
      nodes.push(h("text", { key: "inc-top-tick", x: left - 7, y: bottomTop + 3.5, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-muted)" }, formatCompactAxis(maxDaily)));
      nodes.push(h("text", { key: "inc-zero-tick", x: left - 7, y: bottomBase + 3.5, textAnchor: "end", fontSize: 9.5, fill: "var(--ts-muted)" }, "0"));
      visible.forEach((item, idx) => {
        if (!(item.t > 0)) return;
        const x = xAt(idx) - barW / 2;
        const parts = item.parts || {};
        const values = leafRows.map(row => Math.max(0, parts[row.key] || 0));
        const heights = stackSegmentHeights(values, maxDaily, bottomH, MIN_STACK_SEGMENT_HEIGHT);
        let stacked = 0;
        const segs = [];
        for (let i = 0; i < leafRows.length; i += 1) {
          if (!(values[i] > 0) || !(heights[i] > 0)) continue;
          const yBottom = bottomBase - stacked;
          const yTop = Math.max(bottomTop, yBottom - heights[i]);
          stacked += yBottom - yTop;
          segs.push(h("rect", {
            key: `inc-${item.d}-${leafRows[i].key}`, x, y: yTop, width: barW, height: yBottom - yTop,
            rx: Math.min(1.5, barW / 2), fill: leafRows[i].color, opacity: 0.9,
          }));
        }
        nodes.push(h("g", { key: `inc-day-${item.d}` }, h("title", null, `${item.d} · ${formatTokenCount(item.t, unit)}`), ...segs));
      });
      const avgY = bottomBase - clampNumber(avgDaily / maxDaily, 0, 1) * bottomH;
      nodes.push(h("line", {
        key: "inc-avg-line", x1: left, x2: W - right, y1: avgY, y2: avgY,
        stroke: "var(--ts-c-cost)", strokeWidth: 1.4, strokeDasharray: "4 4", opacity: 0.85,
      }));
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 9, "inc-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "累计用量曲线与每日增量柱状图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderModelRankBumpChart({ visible, leafRows, unit, W }) {
      const totals = new Map();
      for (const item of visible) {
        const models = item.models && typeof item.models === "object" ? item.models : {};
        for (const [name, value] of Object.entries(models)) {
          const numeric = Number(value) || 0;
          if (numeric > 0) totals.set(name, (totals.get(name) || 0) + numeric);
        }
      }
      if (!totals.size) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无模型拆分数据");
      const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const topNames = sorted.slice(0, 5).map(([name]) => name);
      const hasOther = sorted.length > 5;
      const grandTotal = sorted.reduce((sum, [, value]) => sum + value, 0);
      const series = topNames.map((name, idx) => ({
        key: name, name, total: totals.get(name) || 0,
        share: grandTotal > 0 ? (totals.get(name) || 0) / grandTotal : 0,
        color: MODEL_CHART_COLORS[idx % MODEL_CHART_COLORS.length],
      }));
      if (hasOther) {
        const otherTotal = sorted.slice(5).reduce((sum, [, value]) => sum + value, 0);
        series.push({
          key: "__other__", name: "其他", total: otherTotal,
          share: grandTotal > 0 ? otherTotal / grandTotal : 0,
          color: "#94a3b8",
        });
      }
      const valuesForDay = item => {
        const models = item.models && typeof item.models === "object" ? item.models : {};
        let other = 0;
        for (const [name, value] of Object.entries(models)) {
          if (!topNames.includes(name)) other += Number(value) || 0;
        }
        return series.map(s => s.key === "__other__" ? other : Math.max(0, Number(models[s.key]) || 0));
      };
      const dayRanks = visible.map(item => {
        const vals = valuesForDay(item);
        const order = series.map((s, idx) => ({ idx, value: vals[idx], total: s.total }))
          .sort((a, b) => b.value - a.value || b.total - a.total || a.idx - b.idx);
        const ranks = new Array(series.length).fill(1);
        order.forEach((entry, rankIdx) => { ranks[entry.idx] = rankIdx + 1; });
        return { date: item.d, vals, ranks };
      });
      const left = 32;
      const right = W < 560 ? 100 : 128;
      const top = 14;
      const bottom = 28;
      const rowH = 29;
      const chartW = Math.max(40, W - left - right);
      const step = chartW / visible.length;
      const xAt = idx => left + (visible.length === 1 ? chartW / 2 : idx * step + step / 2);
      const bodyH = series.length * rowH;
      const H = Math.max(150, top + bodyH + bottom);
      const offsetY = top + Math.max(0, (H - top - bottom - bodyH) / 2);
      const yForRank = rank => offsetY + (rank - 1) * rowH + rowH / 2;
      const nodes = [];
      series.forEach((s, idx) => {
        const cy = yForRank(idx + 1);
        if (idx % 2 === 1) {
          nodes.push(h("rect", {
            key: `bump-band-${s.key}`, x: left, y: cy - rowH / 2, width: chartW, height: rowH,
            rx: 6, fill: "var(--ts-inner)", opacity: 0.42,
          }));
        }
        nodes.push(h("text", {
          key: `bump-rank-${idx}`, x: left - 8, y: cy + 3.5, textAnchor: "end",
          fontSize: 9.5, fill: "var(--ts-muted)", fontWeight: 600,
        }, `#${idx + 1}`));
      });
      series.forEach((s, sIdx) => {
        const points = dayRanks.map((day, idx) => ({
          x: xAt(idx), y: yForRank(day.ranks[sIdx]), date: day.date, rank: day.ranks[sIdx], value: day.vals[sIdx],
        }));
        if (points.length > 1) {
          const d = points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
          nodes.push(h("path", {
            key: `bump-line-${s.key}`, d, fill: "none", stroke: s.color,
            strokeWidth: 2.1, strokeLinejoin: "round", strokeLinecap: "round", opacity: 0.92,
          }));
        }
        if (points.length <= 60) {
          points.forEach(p => nodes.push(h("circle", {
            key: `bump-dot-${s.key}-${p.date}`, cx: p.x, cy: p.y, r: 2.5, fill: s.color,
            stroke: "var(--ts-card)", strokeWidth: 0.8,
          }, h("title", null, `${p.date} · ${s.name} · 第 ${p.rank} 名 · ${formatTokenCount(p.value, unit)}`))));
        }
        const labelX = left + chartW + 8;
        const lastRank = points.length ? points[points.length - 1].rank : sIdx + 1;
        const labelY = yForRank(lastRank);
        nodes.push(h("g", { key: `bump-label-${s.key}` },
          h("circle", { cx: labelX + 3.5, cy: labelY - 3, r: 3.2, fill: s.color }),
          h("text", { x: labelX + 11, y: labelY - 1, fontSize: 10, fontWeight: 600, fill: "var(--ts-text)" }, truncateChartLabel(s.name, W < 560 ? 13 : 18), h("title", null, s.name)),
          h("text", { x: labelX + 11, y: labelY + 10, fontSize: 9, fill: "var(--ts-muted)" }, formatPercent(s.share)),
        ));
      });
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "bump-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "模型每日用量排名坡道图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function renderVolatilityBandChart({ visible, leafRows, unit, W }) {
      const H = 232;
      const left = 46;
      const right = 16;
      const top = 20;
      const bottom = 30;
      const chartW = Math.max(40, W - left - right);
      const chartH = H - top - bottom;
      const step = visible.length > 1 ? chartW / visible.length : chartW;
      const xAt = idx => left + (visible.length === 1 ? chartW / 2 : idx * step + step / 2);
      const maxValue = Math.max(...visible.map(item => Number(item.t) || 0), 1e-9);
      const stats = visible.map((item, idx) => {
        const slice = visible.slice(Math.max(0, idx - 6), idx + 1);
        const values = slice.map(d => Math.max(0, Number(d.t) || 0));
        return {
          min: Math.min(...values),
          max: Math.max(...values),
          avg: values.reduce((a, b) => a + b, 0) / Math.max(1, values.length),
        };
      });
      const yFor = value => top + chartH - clampNumber(value / maxValue, 0, 1) * chartH;
      const nodes = [];
      [0, 0.5, 1].forEach((ratio, idx) => {
        const y = top + chartH - ratio * chartH;
        nodes.push(h("g", { key: `vb-grid-${idx}` },
          h("line", {
            x1: left, x2: W - right, y1: y, y2: y,
            stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 0 ? undefined : "3 4",
          }),
          h("text", { x: left - 7, y: y + 3.5, textAnchor: "end", fontSize: 10, fill: "var(--ts-muted)" },
            formatCompactAxis(maxValue * ratio)),
        ));
      });
      const upper = stats.map((s, idx) => `${xAt(idx).toFixed(1)},${yFor(s.max).toFixed(1)}`);
      const lower = [...stats].reverse().map((s, reverseIdx) => {
        const idx = visible.length - 1 - reverseIdx;
        return `${xAt(idx).toFixed(1)},${yFor(s.min).toFixed(1)}`;
      });
      nodes.push(h("polygon", {
        key: "vb-band", points: [...upper, ...lower].join(" "),
        fill: "var(--ts-accent)", opacity: 0.13,
      }));
      const meanD = stats.map((s, idx) => `${idx === 0 ? "M" : "L"}${xAt(idx).toFixed(2)},${yFor(s.avg).toFixed(2)}`).join(" ");
      nodes.push(h("path", {
        key: "vb-mean", d: meanD, fill: "none", stroke: "var(--ts-accent)",
        strokeWidth: 1.5, strokeDasharray: "4 4", opacity: 0.75,
      }));
      const dailyD = visible.map((item, idx) => `${idx === 0 ? "M" : "L"}${xAt(idx).toFixed(2)},${yFor(Number(item.t) || 0).toFixed(2)}`).join(" ");
      nodes.push(h("path", {
        key: "vb-daily", d: dailyD, fill: "none", stroke: "var(--ts-accent)",
        strokeWidth: 2.2, strokeLinejoin: "round", strokeLinecap: "round",
      }));
      if (visible.length <= 60) {
        visible.forEach((item, idx) => nodes.push(h("circle", {
          key: `vb-dot-${item.d}`, cx: xAt(idx), cy: yFor(Number(item.t) || 0), r: 2.4,
          fill: "var(--ts-accent)",
        }, h("title", null, `${item.d} · ${formatTokenCount(item.t, unit)} · 7日区间 ${formatTokenCount(stats[idx].min, unit)}–${formatTokenCount(stats[idx].max, unit)}`))));
      }
      let peakIdx = 0;
      for (let i = 1; i < visible.length; i += 1) {
        if ((Number(visible[i].t) || 0) > (Number(visible[peakIdx].t) || 0)) peakIdx = i;
      }
      const peak = visible[peakIdx];
      const peakX = xAt(peakIdx);
      const peakY = yFor(Number(peak.t) || 0);
      const peakRightSide = peakX > W - right - 100;
      nodes.push(h("circle", {
        key: "vb-peak-dot", cx: peakX, cy: peakY, r: 4.2,
        fill: "var(--ts-c-cost)", stroke: "var(--ts-card)", strokeWidth: 1.4,
      }, h("title", null, `${peak.d} · 峰值 ${formatTokenCount(peak.t, unit)}`)));
      nodes.push(h("text", {
        key: "vb-peak-label",
        x: peakRightSide ? peakX - 7 : peakX + 7,
        y: Math.max(top + 10, peakY - 7),
        textAnchor: peakRightSide ? "end" : "start",
        fontSize: 9.5, fontWeight: 600, fill: "var(--ts-c-cost)",
      }, `峰值 ${peak.d.slice(5)} · ${formatTokenCount(peak.t, unit)}`));
      nodes.push(...buildTrendXAxis(visible, left, chartW, W, right, H - 8, "vb-x"));
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "每日总量、7 日均值与 7 日最小最大波动区间折线图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function radialSectorPath(cx, cy, rIn, rOut, a0, a1) {
      const p = (r, a) => `${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`;
      return `M${p(rIn, a0)} L${p(rOut, a0)} A${rOut.toFixed(2)},${rOut.toFixed(2)} 0 0 1 ${p(rOut, a1)} L${p(rIn, a1)} A${rIn.toFixed(2)},${rIn.toFixed(2)} 0 0 0 ${p(rIn, a0)} Z`;
    }

    function renderRadialCalendarChart({ visible, leafRows, unit, W }) {
      if (!visible.length) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无数据");
      const latestPositive = [...visible].reverse().find(item => (Number(item.t) || 0) > 0);
      if (!latestPositive) return h("div", { className: "dshTokenStatsChartEmpty" }, "暂无数据");
      const monthKey = monthKeyOf(latestPositive.d);
      const [yearStr, monthStr] = monthKey.split("-");
      const year = Number(yearStr);
      const month = Number(monthStr);
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const visibleByDate = new Map(visible.map(item => [item.d, item]));
      const dayInfos = [];
      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = `${monthKey}-${pad2(day)}`;
        dayInfos.push({ day, date, info: visibleByDate.get(date) || null });
      }
      const monthInfos = dayInfos.map(d => d.info).filter(Boolean);
      const monthTotal = monthInfos.reduce((sum, item) => sum + (Number(item.t) || 0), 0);
      const monthMax = Math.max(...monthInfos.map(item => Number(item.t) || 0), 1e-9);
      const peak = monthInfos.reduce((best, item) => ((Number(item.t) || 0) > (Number(best.t) || 0) ? item : best), monthInfos[0] || { d: latestPositive.d, t: 0 });
      const rangeDays = dayInfos.filter(d => !!d.info).length;
      const avgDaily = rangeDays > 0 ? monthTotal / rangeDays : 0;
      let hitMax = null;
      const rawTotals = { cacheHit: 0, cacheMiss: 0, output: 0 };
      for (const info of monthInfos) {
        if (!info) continue;
        if (typeof info.hitRate === "number" && Number.isFinite(info.hitRate)) {
          hitMax = hitMax == null ? info.hitRate : Math.max(hitMax, info.hitRate);
        }
        for (const key of Object.keys(rawTotals)) rawTotals[key] += Number(info.parts && info.parts[key]) || 0;
      }
      const rawTotal = rawTotals.cacheHit + rawTotals.cacheMiss + rawTotals.output;
      const compact = W < 560;
      const H = compact ? 450 : 318;
      const summaryW = 170;
      const plotW = compact ? W : Math.min(360, Math.max(250, W - summaryW - 40));
      const cx = compact ? W / 2 : 10 + plotW / 2;
      const cy = compact ? 168 : 164;
      const R = compact ? Math.min(118, W / 2 - 34) : Math.min(124, plotW / 2 - 12);
      const r0 = R * 0.22;
      const rSpan = R - r0 - 12;
      const nodes = [];
      nodes.push(h("text", { key: "rad-month-label", x: 10, y: 14, fontSize: 10.5, fontWeight: 600, fill: "var(--ts-text)" }, monthLabelOf(monthKey)));
      [0.44, 0.72, 1].forEach((ratio, idx) => {
        nodes.push(h("circle", {
          key: `rad-ring-${idx}`, cx, cy, r: R * ratio, fill: "none",
          stroke: "var(--ts-border-soft)", strokeWidth: 1, strokeDasharray: idx === 2 ? undefined : "3 4",
        }));
      });
      for (let i = 0; i < 8; i += 1) {
        const angle = -Math.PI / 2 + i * Math.PI / 4;
        nodes.push(h("line", {
          key: `rad-spoke-${i}`, x1: cx, y1: cy,
          x2: (cx + Math.cos(angle) * R).toFixed(2), y2: (cy + Math.sin(angle) * R).toFixed(2),
          stroke: "var(--ts-border-soft)", strokeWidth: 0.8, opacity: 0.7,
        }));
      }
      const angleStep = (Math.PI * 2) / daysInMonth;
      dayInfos.forEach(({ day, info }) => {
        if (!info || !(Number(info.t) > 0)) return;
        const angle = -Math.PI / 2 + (day - 1) * angleStep;
        const half = angleStep * 0.30;
        const parts = info.parts || {};
        const values = leafRows.map(row => Math.max(0, parts[row.key] || 0));
        const heights = stackSegmentHeights(values, monthMax, rSpan, MIN_STACK_SEGMENT_HEIGHT);
        let stacked = 0;
        for (let i = 0; i < leafRows.length; i += 1) {
          if (!(values[i] > 0) || !(heights[i] > 0)) continue;
          const rIn = r0 + stacked;
          const rOut = Math.min(R - 2, rIn + heights[i]);
          stacked += rOut - rIn;
          nodes.push(h("path", {
            key: `rad-${day}-${leafRows[i].key}`,
            d: radialSectorPath(cx, cy, rIn, rOut, angle - half, angle + half),
            fill: leafRows[i].color, opacity: 0.9,
          }, h("title", null, `${info.d} · ${leafRows[i].label} ${formatTokenCount(values[i], unit)}`)));
        }
      });
      nodes.push(h("text", { key: "rad-center-month", x: cx, y: cy + 3, textAnchor: "middle", fontSize: 13, fontWeight: 600, fill: "var(--ts-text)" }, `${month}月`));
      nodes.push(h("text", { key: "rad-center-year", x: cx, y: cy + 17, textAnchor: "middle", fontSize: 8.5, fill: "var(--ts-muted)" }, String(year)));
      [1, 6, 11, 16, 21, 26, 31].filter(day => day <= daysInMonth).forEach(day => {
        const angle = -Math.PI / 2 + (day - 1) * angleStep;
        const cos = Math.cos(angle);
        const anchor = cos > 0.25 ? "start" : cos < -0.25 ? "end" : "middle";
        const x = cx + cos * (R + 12);
        const y = cy + Math.sin(angle) * (R + 12) + 3.5;
        nodes.push(h("text", { key: `rad-tick-${day}`, x: x.toFixed(2), y: y.toFixed(2), textAnchor: anchor, fontSize: 9.5, fill: "var(--ts-muted)" }, `${day}日`));
      });
      const summaryItems = [
        ["本月合计", formatTokenCount(monthTotal, unit)],
        ["峰值日期", `${peak.d.slice(5)} · ${formatTokenCount(peak.t, unit)}`],
        ["日均用量", formatTokenCount(avgDaily, unit)],
        ["最高缓存命中率", hitMax == null ? "—" : formatPercent(hitMax)],
        ["输出占比", rawTotal > 0 ? formatPercent(rawTotals.output / rawTotal) : "—"],
      ];
      if (!compact) {
        const sx = Math.max(cx + R + 20, Math.min(W - 176, plotW + 6));
        nodes.push(h("text", { key: "rad-summary-title", x: sx, y: 76, fontSize: 12.5, fontWeight: 600, fill: "var(--ts-text)" }, "本月摘要"));
        summaryItems.forEach(([label, value], idx) => {
          const y = 102 + idx * 43;
          nodes.push(h("text", { key: `rad-summary-label-${idx}`, x: sx, y, fontSize: 10, fill: "var(--ts-muted)" }, label));
          nodes.push(h("text", { key: `rad-summary-value-${idx}`, x: sx, y: y + 17, fontSize: 12, fontWeight: 600, fill: "var(--ts-text)" }, value));
        });
      } else {
        const colW = Math.max(120, (W - 32) / 2);
        summaryItems.forEach(([label, value], idx) => {
          const col = idx < 3 ? 0 : 1;
          const row = idx < 3 ? idx : idx - 3;
          const x = 16 + col * colW;
          const y = 350 + row * 40;
          nodes.push(h("text", { key: `rad-summary-label-${idx}`, x, y, fontSize: 10, fill: "var(--ts-muted)" }, label));
          nodes.push(h("text", { key: `rad-summary-value-${idx}`, x, y: y + 16, fontSize: 12, fontWeight: 600, fill: "var(--ts-text)" }, value));
        });
      }
      return h("svg", {
        className: "dshTokenStatsChart",
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        "aria-label": "径向月历堆叠柱图（支持 Ctrl 加滚轮缩放）",
      }, ...nodes);
    }

    function TrendChart({ daily, unit, prefs, costs }) {
      const fullDaily = Array.isArray(daily) ? daily : [];
      const totalDays = fullDaily.length;
      const rangeKey = totalDays > 0 ? `${fullDaily[0].d}|${fullDaily[totalDays - 1].d}|${totalDays}` : "";
      const chartKinds = selectedTrendCharts(prefs);
      const [view, setView] = useState({ start: 0, count: null });
      const [chartWidth, setChartWidth] = useState(760);
      const [calendarMonth, setCalendarMonth] = useState(null);
      const [selectedDate, setSelectedDate] = useState(null);
      const wrapRef = useRef(null);
      const wheelAccumRef = useRef(0);
      const left = 46;
      const right = 10;
      const W = chartWidth;
      const chartW = Math.max(40, W - left - right);

      useEffect(() => {
        wheelAccumRef.current = 0;
        setView(prev => (prev.start === 0 && prev.count == null ? prev : { start: 0, count: null }));
      }, [rangeKey]);

      const hasData = totalDays > 0;
      useEffect(() => {
        const el = wrapRef.current;
        if (!el) return undefined;
        const measure = () => {
          const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
          const measured = Number(rect && rect.width ? rect.width : el.clientWidth) || 0;
          if (measured <= 0) return;
          const next = Math.max(240, Math.round(measured));
          setChartWidth(prev => (Math.abs(prev - next) > 1 ? next : prev));
        };
        measure();
        const RO = typeof ResizeObserver === "function"
          ? ResizeObserver
          : (typeof window !== "undefined" && typeof window.ResizeObserver === "function" ? window.ResizeObserver : null);
        if (RO) {
          const observer = new RO(measure);
          observer.observe(el);
          return () => observer.disconnect();
        }
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
          window.addEventListener("resize", measure);
          return () => window.removeEventListener("resize", measure);
        }
        return undefined;
      }, [hasData]);

      useEffect(() => {
        const el = wrapRef.current;
        if (!el || totalDays <= 0 || typeof el.addEventListener !== "function") return undefined;
        const onWheel = event => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          event.stopPropagation();
          const rawDelta = Number(event.deltaY) || 0;
          if (rawDelta === 0) return;
          const unitScale = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 300 : 1;
          const delta = rawDelta * unitScale;
          let steps = 0;
          // 鼠标滚轮一格直接缩放一格；触控板/捏合的小增量累计后按格缩放。
          if (Math.abs(delta) >= 80) {
            steps = delta < 0 ? -1 : 1;
            wheelAccumRef.current = 0;
          } else {
            wheelAccumRef.current += delta;
            const threshold = 40;
            while (Math.abs(wheelAccumRef.current) >= threshold) {
              const dir = wheelAccumRef.current < 0 ? -1 : 1;
              steps += dir;
              wheelAccumRef.current -= dir * threshold;
            }
            steps = clampNumber(steps, -1, 1);
          }
          if (steps === 0) return;
          const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
          let plotRatio = 0.5;
          if (rect && rect.width > 0) {
            const svgX = ((Number(event.clientX) || 0) - rect.left) / rect.width * W;
            plotRatio = clampNumber((svgX - left) / chartW, 0, 1);
          }
          setView(prev => {
            const prevCount = prev.count == null ? totalDays : Math.min(prev.count, totalDays);
            let next = { start: prev.start, count: prevCount };
            const dir = steps < 0 ? -1 : 1;
            for (let i = 0; i < Math.abs(steps); i += 1) {
              next = zoomDailyRange(next, totalDays, dir, plotRatio);
            }
            return next.start === prev.start && next.count === prevCount ? prev : next;
          });
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
      }, [totalDays, rangeKey, W]);

      if (totalDays === 0) {
        return h(Card, null,
          h("div", { className: "dshTokenStatsCardHead" }, h("h2", null, "每日趋势")),
          h("div", { className: "dshTokenStatsChartEmpty" }, "暂无数据"),
        );
      }

      const requestedCount = view.count == null
        ? totalDays
        : Math.max(1, Math.min(totalDays, Math.round(view.count)));
      const start = Math.max(0, Math.min(totalDays - requestedCount, Math.round(view.start) || 0));
      const visible = fullDaily.slice(start, start + requestedCount);
      const zoomed = requestedCount < totalDays || start > 0;
      const visibleTotal = visible.reduce((s, d) => s + d.t, 0);
      const maxValue = Math.max(...visible.map(d => d.t), 1);
      const selectedLeaves = tokenSelectionLeaves(prefs);
      const leafRows = TYPE_ROWS.filter(row => selectedLeaves.has(row.key)).map(row => ({
        ...row,
        total: visible.reduce((sum, item) => sum + ((item.parts && item.parts[row.key]) || 0), 0),
      })).filter(row => row.total > 0);
      const costRows = Array.isArray(costs) ? costs : [];
      const primaryCostCurrency = costRows.length ? costRows[0].currency : null;
      const costEstimated = costRows.some(row => row.estimated === true);
      const hasChartCost = !!primaryCostCurrency && visible.some(item =>
        (item.costs || []).some(cost => cost.currency === primaryCostCurrency && Number(cost.amount) > 0));
      const resetZoom = () => {
        wheelAccumRef.current = 0;
        setView({ start: 0, count: null });
      };

      const renderChartKind = (chartKind) => {
        if (chartKind === "calendarHeatmap") {
        const visibleByDate = new Map(visible.map(item => [item.d, item]));
        const startMonth = monthKeyOf(visible[0].d);
        const endMonth = monthKeyOf(visible[visible.length - 1].d);
        const fallbackDay = [...visible].reverse().find(item => item.t > 0) || visible[visible.length - 1];
        const selectedDateVisible = !!selectedDate && visibleByDate.has(selectedDate);
        const selectedDay = selectedDateVisible ? selectedDate : fallbackDay.d;
        const selectedMonth = monthKeyOf(selectedDay);
        const resolvedMonth = selectedDateVisible && calendarMonth && calendarMonth >= startMonth && calendarMonth <= endMonth
          ? calendarMonth
          : selectedMonth;
        const firstDateInMonth = monthKey => {
          const candidates = visible.filter(item => item.d.startsWith(monthKey));
          const withUsage = candidates.find(item => item.t > 0);
          return (withUsage || candidates[0] || { d: `${monthKey}-01` }).d;
        };
        const goMonth = delta => {
          const target = shiftMonthKey(resolvedMonth, delta);
          if (target < startMonth || target > endMonth) return;
          setCalendarMonth(target);
          setSelectedDate(firstDateInMonth(target));
        };
        const maxHeat = Math.max(...visible.map(item => item.t), 1e-9);
        const cells = calendarMonthCells(resolvedMonth);
        const selectedInfo = visibleByDate.get(selectedDay) || { d: selectedDay, t: 0, r: 0, parts: {} };
        const dayRows = leafRows.map(row => ({
          ...row,
          value: Number(selectedInfo.parts && selectedInfo.parts[row.key]) || 0,
        })).filter(row => row.value > 0);
        const dayTotal = dayRows.reduce((sum, row) => sum + row.value, 0);
        const dayWidths = stackSegmentHeights(dayRows.map(row => row.value), dayTotal, 100, 2);
        const heatLevels = [
          "color-mix(in srgb, var(--ts-accent) 14%, var(--ts-card))",
          "color-mix(in srgb, var(--ts-accent) 30%, var(--ts-card))",
          "color-mix(in srgb, var(--ts-accent) 55%, var(--ts-card))",
          "var(--ts-accent)",
        ];
        return h("div", { className: "dshTokenStatsChartWrap" },
          h("div", { className: "dshTokenStatsCalendar" },
            h("div", { className: "dshTokenStatsCalendarMain" },
              h("div", { className: "dshTokenStatsCalendarHead" },
                h("button", {
                  type: "button", className: "dshTokenStatsCalendarNav",
                  disabled: resolvedMonth <= startMonth,
                  onClick: () => goMonth(-1),
                  "aria-label": "上个月",
                }, "‹"),
                h("strong", null, monthLabelOf(resolvedMonth)),
                h("button", {
                  type: "button", className: "dshTokenStatsCalendarNav",
                  disabled: resolvedMonth >= endMonth,
                  onClick: () => goMonth(1),
                  "aria-label": "下个月",
                }, "›"),
              ),
              h("div", { className: "dshTokenStatsCalendarWeekdays" },
                ...["日", "一", "二", "三", "四", "五", "六"].map(day => h("span", { key: day }, day)),
              ),
              h("div", { className: "dshTokenStatsCalendarGrid" },
                ...cells.map((date, idx) => {
                  if (!date) return h("div", { key: `blank-${idx}`, className: "dshTokenStatsHeatBlank" });
                  const inRange = date >= visible[0].d && date <= visible[visible.length - 1].d;
                  const info = visibleByDate.get(date);
                  const total = info ? info.t : 0;
                  const level = total > 0 ? Math.min(4, Math.max(1, Math.ceil(total / maxHeat * 4))) : 0;
                  const active = inRange && date === selectedDay;
                  return h("button", {
                    key: date,
                    type: "button",
                    disabled: !inRange,
                    title: inRange ? `${date} · ${total > 0 ? formatTokenCount(total, unit) : "无用量"}` : date,
                    className: `dshTokenStatsHeatCell level-${level}${active ? " selected" : ""}`,
                    onClick: () => {
                      if (!inRange) return;
                      setSelectedDate(date);
                      setCalendarMonth(monthKeyOf(date));
                    },
                  }, String(Number(date.slice(8, 10))));
                }),
              ),
              h("div", { className: "dshTokenStatsHeatScale" },
                h("span", null, "少"),
                ...heatLevels.map((color, idx) => h("span", {
                  key: `scale-${idx}`, className: "dshTokenStatsHeatScaleDot",
                  style: { background: idx === 0 ? "var(--ts-inner)" : color },
                })),
                h("span", null, "多"),
              ),
            ),
            h("aside", { className: "dshTokenStatsCalendarDetail" },
              h("div", { className: "dshTokenStatsCalendarDetailDate" }, selectedDay),
              h("div", { className: "dshTokenStatsCalendarDetailTotal" },
                `${formatTokenCount(selectedInfo.t || 0, unit)} · ${selectedInfo.r || 0} 次请求`,
              ),
              dayRows.length === 0
                ? h("div", { className: "dshTokenStatsCalendarEmpty" }, "该日无用量")
                : h("div", { className: "dshTokenStatsDayBar" },
                    ...dayRows.map((row, idx) => h("span", {
                      key: `day-seg-${row.key}`, className: "dshTokenStatsDayBarSeg",
                      style: { width: `${dayWidths[idx]}%`, background: row.color },
                      title: `${row.label} ${formatTokenCount(row.value, unit)}`,
                    })),
                  ),
              dayRows.length > 0 ? h("div", { className: "dshTokenStatsDayRows" },
                ...dayRows.map(row => h("div", { key: `day-row-${row.key}`, className: "dshTokenStatsDayRow" },
                  h("span", { className: "dshTokenStatsLegendDot", style: { background: row.color } }),
                  h("span", { className: "name" }, row.label),
                  h("span", { className: "value" }, formatTokenCount(row.value, unit)),
                )),
              ) : null,
              h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, "点击日期查看当日构成"),
            ),
          ),
        );
        } else if (chartKind === "multiLine") {
          return renderMultiLineChart({ visible, leafRows, unit, W });
        } else if (chartKind === "smallMultiples") {
          return renderSmallMultiplesChart({ visible, leafRows, unit, W });
        } else if (chartKind === "bubbleScatter") {
          return renderBubbleScatterChart({ visible, leafRows, unit, W, costs: costRows });
        } else if (chartKind === "modelDateHeatmap") {
          return renderModelDateHeatmap({ visible, leafRows, unit, W });
        } else if (chartKind === "weekdayDistribution") {
          return renderWeekdayDistributionChart({ visible, leafRows, unit, W });
        } else if (chartKind === "weekDumbbell") {
          return renderWeekDumbbellChart({ visible, leafRows, unit, W });
        } else if (chartKind === "mirroredBars") {
          return renderMirroredBarsChart({ visible, leafRows, maxValue, unit, W, costs: costRows });
        } else if (chartKind === "cumulativeIncrement") {
          return renderCumulativeIncrementChart({ visible, leafRows, unit, W });
        } else if (chartKind === "modelRankBump") {
          return renderModelRankBumpChart({ visible, leafRows, unit, W });
        } else if (chartKind === "volatilityBand") {
          return renderVolatilityBandChart({ visible, leafRows, unit, W });
        } else if (chartKind === "radialCalendar") {
          return renderRadialCalendarChart({ visible, leafRows, unit, W });
        }
        return renderStackedCostChart({ visible, leafRows, maxValue, unit, W, costs: costRows });
      };

      const CHART_META = {
        multiLine: { title: "多系列折线", desc: "各类 Token 独立纵轴，输出放在右轴单独缩放" },
        smallMultiples: { title: "小多图分面", desc: "上方总量，下方按 Token 类型分面展示各自走势" },
        stackedCost: { title: "堆叠柱 + 花费", desc: "堆叠柱看每日 Token 构成，折线看每日官方花费" },
        calendarHeatmap: { title: "日历热力图", desc: "按月查看用量分布，点击日期查看当日 Token 构成" },
        bubbleScatter: { title: "气泡散点：请求数 × Token 总量", desc: "气泡越大花费越高，颜色越蓝缓存命中率越高；虚线为日均参考" },
        modelDateHeatmap: { title: "模型 × 日期热力矩阵", desc: "行是模型、列是日期；色深表示用量，橙框标出峰值格" },
        weekdayDistribution: { title: "周内分布：箱线图 + 每日散点", desc: "按星期聚合，观察周内高低与波动；橙点标出最新一日" },
        weekDumbbell: { title: "周环比哑铃图", desc: "对齐所选区间末尾连续两周，按星期比较本周与上周" },
        mirroredBars: { title: "双轴镜像柱：Token / 花费", desc: "上半区 Token 堆叠柱，下半区倒置花费柱，分区查看避免双轴误读" },
        cumulativeIncrement: { title: "累计曲线 + 每日增量", desc: "上方累计用量与匀速参考线，下方每日增量柱与日均线" },
        modelRankBump: { title: "模型排名坡道图", desc: "每日按模型用量排名，线条交叉表示排名反超" },
        volatilityBand: { title: "波动区间折线图", desc: "每日总量叠加 7 日均值线与 7 日最小–最大区间带" },
        radialCalendar: { title: "径向月历堆叠柱图", desc: "最近有用量的月份按天沿圆环排布，柱径向堆叠各类 Token" },
      };
      const legendDot = (key, color, label, value) => h("span", { key, className: "dshTokenStatsLegendItem" },
        h("span", { className: "dshTokenStatsLegendDot", style: { background: color } }),
        label,
        value ? h("span", { className: "dshTokenStatsLegendValue" }, value) : null,
      );
      const legendLine = (key, color, label, dashed) => h("span", { key, className: "dshTokenStatsLegendItem" },
        h("svg", {
          className: "dshTokenStatsLegendLineSvg",
          viewBox: "0 0 26 10",
          width: 26,
          height: 10,
          "aria-hidden": "true",
        },
          h("line", {
            x1: 1.5, y1: 5, x2: 24.5, y2: 5,
            stroke: color,
            strokeWidth: 2,
            strokeLinecap: "round",
            strokeDasharray: dashed ? "4 4" : undefined,
          }),
        ),
        label,
      );
      const legendTokenDots = (prefix, target) => {
        leafRows.forEach(row => target.push(legendDot(`${prefix}-${row.key}`, row.color, row.label, formatTokenCount(row.total, unit))));
      };
      const legendFor = kind => {
        const items = [];
        if (kind === "multiLine" || kind === "smallMultiples" || kind === "calendarHeatmap" || kind === "radialCalendar") {
          legendTokenDots(kind, items);
        } else if (kind === "stackedCost") {
          legendTokenDots(kind, items);
          if (hasChartCost) items.push(legendLine(`${kind}-cost`, "var(--ts-c-cost)", `每日${costEstimated ? "估算" : ""}花费（${primaryCostCurrency}）`));
        } else if (kind === "bubbleScatter") {
          items.push(h("span", { key: "bubble-hit", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendGradient", style: { background: "linear-gradient(90deg, var(--ts-c-miss), var(--ts-c-hit))" } }),
            "缓存命中率（低 → 高）",
          ));
          items.push(legendLine("bubble-avg", "var(--ts-muted)", "虚线：日均参考", true));
          items.push(h("span", { key: "bubble-size-cost", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendBubble" }),
            "气泡大小：每日花费（图内图例自适应）",
          ));        } else if (kind === "modelDateHeatmap") {
          items.push(h("span", { key: "md-grad", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendGradient", style: { background: "linear-gradient(90deg, color-mix(in srgb, var(--ts-accent) 14%, var(--ts-card)), var(--ts-accent))" } }),
            "色深：用量低 → 高",
          ));
          items.push(h("span", { key: "md-peak", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendOutline" }),
            "峰值格",
          ));
        } else if (kind === "weekdayDistribution") {
          items.push(h("span", { key: "wd-box", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendBox" }),
            "箱体：Q1–Q3 · 横线：中位数",
          ));
          items.push(legendDot("wd-dot", "var(--ts-accent)", "每日用量"));
          items.push(legendDot("wd-latest", "var(--ts-c-cost)", "最新一日"));
        } else if (kind === "weekDumbbell") {
          items.push(legendDot("wdm-prev", "#b8c3d9", "上周"));
          items.push(legendDot("wdm-up", "var(--ts-accent)", "本周上升"));
          items.push(legendDot("wdm-down", "var(--ts-red)", "本周下降"));
        } else if (kind === "mirroredBars") {
          legendTokenDots(kind, items);
          items.push(legendDot(`${kind}-cost`, "var(--ts-c-cost)", `每日${costEstimated ? "估算" : ""}花费${primaryCostCurrency ? `（${primaryCostCurrency}）` : ""}`));
        } else if (kind === "cumulativeIncrement") {
          legendTokenDots(kind, items);
          items.push(legendLine(`${kind}-cum`, "var(--ts-accent)", "累计"));
          items.push(legendLine(`${kind}-ref`, "var(--ts-muted)", "匀速参考", true));
          items.push(legendLine(`${kind}-avg`, "var(--ts-c-cost)", "日均增量", true));
        } else if (kind === "modelRankBump") {
          items.push(h("span", { key: "bump-note", className: "dshTokenStatsLegendItem" }, "右侧为区间占比；线条交叉表示排名反超"));
        } else if (kind === "volatilityBand") {
          items.push(legendLine("vb-daily", "var(--ts-accent)", "每日总量"));
          items.push(legendLine("vb-mean", "var(--ts-accent)", "7 日均值", true));
          items.push(h("span", { key: "vb-band", className: "dshTokenStatsLegendItem" },
            h("span", { className: "dshTokenStatsLegendBox", style: { background: "color-mix(in srgb, var(--ts-accent) 14%, var(--ts-card))", borderColor: "transparent" } }),
            "7 日最小–最大区间",
          ));
          items.push(legendDot("vb-peak", "var(--ts-c-cost)", "峰值"));
        }
        return items;
      };

      const headerMeta = chartKinds.length > 1
        ? `${chartKinds.length} 张图 · ${tokenSelectionLabel(prefs)} · ${formatTokenCount(visibleTotal, unit)}`
        : `${tokenSelectionLabel(prefs)} · ${formatTokenCount(visibleTotal, unit)}`;
      const chartsNode = visibleTotal <= 0
        ? h("div", { className: "dshTokenStatsChartWrap", ref: wrapRef },
            h("div", { className: "dshTokenStatsChartEmpty" }, "所选日期内暂无用量"),
          )
        : h("div", { className: "dshTokenStatsChartWrap dshTokenStatsCharts", ref: wrapRef },
            ...chartKinds.map((kind, index) => {
              const meta = CHART_META[kind] || CHART_META.stackedCost;
              const legendItems = legendFor(kind);
              return h("section", { key: kind, className: "dshTokenStatsTrendBlock", "data-chart-kind": kind },
                h("div", { className: "dshTokenStatsTrendBlockHead" },
                  h("div", null,
                    h("h3", { className: "dshTokenStatsTrendBlockTitle" }, meta.title),
                    h("p", { className: "dshTokenStatsTrendBlockDesc" }, meta.desc),
                  ),
                  chartKinds.length > 1 ? h("span", { className: "dshTokenStatsTrendBlockIndex" }, `${index + 1} / ${chartKinds.length}`) : null,
                ),
                legendItems.length ? h("div", { className: "dshTokenStatsTrendLegend" }, ...legendItems) : null,
                renderChartKind(kind),
              );
            }),
          );

      return h(Card, null,
        h("div", { className: "dshTokenStatsCardHead" },
          h("h2", null, "每日趋势"),
          h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, headerMeta),
        ),
        h("div", { className: "dshTokenStatsTrendTools" },
          h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" },
            `${visible[0].d} 至 ${visible[visible.length - 1].d} · ${visible.length} 天`,
          ),
          h("span", { className: "dshTokenStatsTrendActions" },
            zoomed ? h("button", {
              type: "button",
              className: "dshTokenStatsZoomBtn",
              onClick: resetZoom,
            }, "重置缩放") : null,
            h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, "Ctrl + 滚轮缩放"),
          ),
        ),
        chartsNode,
      );
    }

    function DetailTable({ vm, prefs }) {
      const [expanded, setExpanded] = useState(() => new Set());
      const [showAll, setShowAll] = useState(false);
      const rows = showAll ? vm.detailRows : vm.detailRows.slice(0, 8);
      const toggle = (date) => {
        setExpanded(prev => {
          const next = new Set(prev);
          if (next.has(date)) next.delete(date);
          else next.add(date);
          return next;
        });
      };
      const tokenHeading = tokenSelectionLabel(prefs);
      const estimatedCost = costsAreEstimated(vm.costRows);
      return h(Card, null,
        h("div", { className: "dshTokenStatsCardHead" },
          h("h2", null, "明细"),
          h("span", { className: "dshTokenStatsTiny dshTokenStatsMuted" }, "按日期展开模型 × API Key"),
        ),
        h("div", { style: { overflowX: "auto" } },
          h("table", { className: "dshTokenStatsTable" },
            h("thead", null, h("tr", null,
              h("th", null, "日期"),
              h("th", { className: "num" }, tokenHeading),
              h("th", { className: "num" }, "请求次数"),
              h("th", { className: "num" }, estimatedCost ? "估算花费" : "花费"),
              h("th", null, ""),
            )),
            h("tbody", null, ...rows.flatMap(day => {
              const isOpen = expanded.has(day.date);
              const mainRow = h("tr", {
                key: day.date,
                className: "dshTokenStatsDetailRow",
                onClick: () => toggle(day.date),
                "aria-expanded": isOpen ? "true" : "false",
              },
                h("td", null, day.date),
                h("td", { className: "num" }, formatTokenCount(day.tokens, prefs.unit)),
                h("td", { className: "num" }, day.requests.toLocaleString("en-US")),
                h("td", { className: "num" }, (day.costs && day.costs.length > 0) ? costSummaryText(day.costs) : "—"),
                h("td", null, h("span", { className: `dshTokenStatsDetailToggle${isOpen ? " open" : ""}` }, h(Glyph, { name: "expand", size: 14 }))),
              );
              if (!isOpen) return [mainRow];
              const sub = h("tr", { key: `${day.date}-detail` },
                h("td", { colSpan: 5, style: { paddingTop: 0 } },
                  h("div", { className: "dshTokenStatsSubTableWrap" },
                    h("table", { className: "dshTokenStatsSubTable" },
                      h("thead", null, h("tr", null,
                        h("th", null, "模型"),
                        h("th", null, "API Key"),
                        h("th", { className: "num" }, tokenHeading),
                        h("th", { className: "num" }, "请求"),
                        h("th", { className: "num" }, estimatedCost ? "估算花费" : "花费"),
                      )),
                      h("tbody", null, ...day.children.map((child, idx) => h("tr", { key: idx },
                        h("td", null, child.model),
                        h("td", null, child.api),
                        h("td", { className: "num" }, formatTokenCount(child.tokens, prefs.unit)),
                        h("td", { className: "num" }, child.requests.toLocaleString("en-US")),
                        h("td", { className: "num" }, (child.costs && child.costs.length > 0) ? costSummaryText(child.costs) : "—"),
                      ))),
                    ),
                  ),
                ),
              );
              return [mainRow, sub];
            })),
          ),
        ),
        vm.detailRows.length > 8 ? h("div", { style: { marginTop: "10px", textAlign: "center" } },
          h("button", {
            type: "button",
            className: "dshTokenStatsBtn link small",
            onClick: () => setShowAll(v => !v),
          }, showAll ? "收起明细" : `展开全部 ${vm.detailRows.length} 天`),
        ) : null,
      );
    }

    function LocationCard({ view, onOpen }) {
      const storage = view.storage || {};
      const snap = view.snapshot;
      return h(Card, { className: "tight" },
        h("div", { className: "dshTokenStatsLocationRow" },
          h("div", { style: { minWidth: 0, flex: 1 } },
            h("div", { className: "dshTokenStatsLocationPath" },
              h(Glyph, { name: "folder", size: 15 }),
              h("span", { className: "pathText" }, storage.path || "未知位置"),
              h("span", { className: "dshTokenStatsPill" }, storage.mode === "custom" ? "自定义位置" : "默认位置"),
            ),
            h("div", { className: "dshTokenStatsLocationMeta" },
              h("span", null, snap ? `${(snap.facts || []).length.toLocaleString("en-US")} 条 Token 记录` : "尚无本地记录"),
              h("span", null, snap ? `${(snap.costs || []).length.toLocaleString("en-US")} 条费用记录` : "0 条费用记录"),
              h("span", null, snap ? `${(snap.keys || []).length} 个 API Key` : "0 个 API Key"),
              h("span", null, snap && snap.lastSuccessfulSyncAt ? `最近完整同步 ${formatDateTime(snap.lastSuccessfulSyncAt)}` : "尚未完整同步"),
            ),
            h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted", style: { marginTop: "6px", lineHeight: 1.55 } },
              "只使用空文件夹或本插件专用数据文件夹；不会覆盖其他文件；自定义位置迁移时会连同密钥文件一起复制。",
            ),
          ),
          h("div", { className: "dshTokenStatsLocationActions" },
            h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: onOpen }, "更改保存位置"),
          ),
        ),
      );
    }

    function ProgressCard({ syncState }) {
      const pct = syncState.total > 0 ? Math.round(syncState.completed / syncState.total * 100) : 8;
      return h(Card, { className: "dshTokenStatsEmpty" },
        h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "refresh", size: 20 })),
        h("h2", null, "正在同步 DeepSeek 开放平台用量"),
        h("p", null,
          syncState.total > 0
            ? `已完成 ${syncState.completed}/${syncState.total} 个时间段${syncState.range ? ` · ${syncState.range}` : ""}`
            : "正在读取账号状态与历史用量，请稍候…",
        ),
        h("div", { className: "dshTokenStatsProgress" },
          h("div", { className: "dshTokenStatsProgressFill", style: { width: `${Math.max(4, Math.min(100, pct))}%` } }),
        ),
      );
    }

    function StorageUnavailableView({ storage, onRetry, onOpen, onRestore, busy }) {
      const isFormat = storage.code === "FORMAT_CHANGED";
      return h(Card, { className: "dshTokenStatsEmpty" },
        h("div", { className: "dshTokenStatsEmptyIcon", style: { color: "var(--ts-red)" } }, h(Glyph, { name: "alert", size: 20 })),
        h("h2", null, isFormat ? "本地数据格式已变更" : "保存位置不可用"),
        h("p", null, storage.message || "无法读取当前保存位置。为避免把未知状态显示为 0，本次未加载任何统计数字。"),
        h("p", { className: "dshTokenStatsMono", style: { color: "var(--ts-sub)", marginBottom: "18px" } }, storage.path || ""),
        h("div", { style: { display: "flex", gap: "8px", justifyContent: "center", flexWrap: "wrap" } },
          h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: onRetry, disabled: !!busy }, "重试读取"),
          h("button", { type: "button", className: "dshTokenStatsBtn outline", onClick: onOpen, disabled: !!busy }, "重新选择保存位置"),
          h("button", { type: "button", className: "dshTokenStatsBtn outline", onClick: onRestore, disabled: !!busy }, "恢复默认位置"),
        ),
      );
    }

    function StorageDialog({ view, initialError, onClose, onChanged, setToast }) {
      const storage = view.storage || {};
      const [path, setPath] = useState(storage.mode === "custom" ? storage.path || "" : "");
      const [check, setCheck] = useState(null);
      const [checking, setChecking] = useState(false);
      const [migrating, setMigrating] = useState(false);
      const [error, setError] = useState(initialError || "");
      const [confirmRestore, setConfirmRestore] = useState(false);
      const [busyAction, setBusyAction] = useState(null);

      const apiRequest = async (endpoint, body) => {
        const res = await fetch(`${API_BASE}${endpoint}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body || {}),
          credentials: "same-origin",
        });
        let payload = null;
        try { payload = await res.json(); } catch { /* ignore */ }
        if (!res.ok || !payload || payload.ok !== true) {
          const err = new Error(payload && payload.error && payload.error.message ? payload.error.message : "请求失败，请稍后重试。");
          err.code = payload && payload.error ? payload.error.code : undefined;
          throw err;
        }
        return payload.data;
      };

      const doValidate = async () => {
        setError("");
        setCheck(null);
        if (!path.trim()) {
          setError("请输入本机文件夹的完整路径。");
          return;
        }
        setChecking(true);
        try {
          const result = await apiRequest("/storage/validate", { path: path.trim() });
          setCheck(result);
        } catch (e) {
          setError(e.message || "校验失败。");
        } finally {
          setChecking(false);
        }
      };

      const doMigrate = async (mode) => {
        setError("");
        setMigrating(true);
        setBusyAction(mode);
        try {
          const result = await apiRequest("/storage/migrate", { path: path.trim(), mode });
          if (result.status === "needs_confirm") {
            setCheck({
              status: "has_data",
              valid: true,
              path: result.target.path,
              summary: result.target.summary,
              message: result.message,
            });
            setMigrating(false);
            setBusyAction(null);
            return;
          }
          if (result.view) onChanged(result.view, result.status === "migrated" ? "已迁移并切换到新的保存位置。旧位置文件保留为备份。" : "已切换为使用该位置现有的数据。");
          onClose();
        } catch (e) {
          setError(e.message || "切换保存位置失败，原保存位置未改动。");
        } finally {
          setMigrating(false);
          setBusyAction(null);
        }
      };

      const doRestore = async () => {
        setError("");
        setBusyAction("restore");
        try {
          const result = await apiRequest("/storage/restore-default", {});
          if (result.view) onChanged(result.view, "已恢复默认保存位置。自定义位置中的文件未被修改。");
          onClose();
        } catch (e) {
          setError(e.message || "恢复默认位置失败，原保存位置未改动。");
        } finally {
          setBusyAction(null);
        }
      };

      const checkIsHasData = check && check.status === "has_data" && check.valid;
      const checkIsReady = check && check.valid && (check.status === "available" || check.status === "empty");
      const summary = check && check.summary;

      return h("div", {
        className: "dshTokenStatsModalBackdrop",
        role: "presentation",
        onMouseDown: e => { if (e.target === e.currentTarget && !migrating) onClose(); },
      },
        h("div", {
          className: "dshTokenStatsModal",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "更改保存位置",
          onMouseDown: e => e.stopPropagation(),
        },
          h("div", { className: "dshTokenStatsModalHead" },
            h("h2", null, "更改保存位置"),
            h("button", { type: "button", className: "dshTokenStatsBtn ghost small", onClick: onClose, disabled: migrating, "aria-label": "关闭" },
              h(Glyph, { name: "close", size: 14 })),
          ),
          h("div", { className: "dshTokenStatsModalBody" },
            h("p", null, "当前保存位置"),
            h("p", { className: "dshTokenStatsMono", style: { color: "var(--ts-text)" } }, storage.mode === "custom" ? storage.path : `${storage.path}（默认位置）`),
            h("p", { style: { marginTop: "12px" } }, "目标文件夹（本机已存在的完整绝对路径；须为空文件夹或本插件专用数据文件夹）"),
            h("div", { style: { display: "flex", gap: "8px", alignItems: "center" } },
              h("input", {
                className: "dshTokenStatsInput",
                placeholder: storage.defaultPath ? storage.defaultPath : "例如 C:\\Users\\你\\Documents\\dsh-token-stats",
                value: path,
                onChange: e => { setPath(e.target.value); setCheck(null); setError(""); },
                disabled: migrating,
                "aria-label": "目标文件夹路径",
              }),
              h("button", {
                type: "button",
                className: "dshTokenStatsBtn outline small",
                onClick: doValidate,
                disabled: checking || migrating || !path.trim(),
              }, checking ? "校验中…" : "校验"),
            ),
            h("div", { className: "dshTokenStatsTiny dshTokenStatsMuted", style: { marginTop: "6px", lineHeight: 1.55 } },
              "迁移会复制当前插件数据（含快照、偏好、manifest 与本地密钥文件 secrets.json）到空闲或本插件专用的目标位置并校验完整性，旧位置文件保留为备份；不会覆盖其他文件。",
            ),
            error ? h("div", { className: "dshTokenStatsNotice error" }, error) : null,
            check && !check.valid ? h("div", { className: "dshTokenStatsNotice error" }, check.message || "目标位置不可用。") : null,
            check && check.valid && check.status === "available" ? h("div", { className: "dshTokenStatsNotice" },
              "目标文件夹可用，尚未包含插件数据。可以迁移当前数据到该位置。",
            ) : null,
            check && check.valid && check.status === "empty" ? h("div", { className: "dshTokenStatsNotice" },
              "目标文件夹中已有一个空的插件数据目录。迁移会把当前数据写入其中。",
            ) : null,
            checkIsHasData ? h("div", { className: "dshTokenStatsNotice warn" },
              `该位置已有有效数据：${summary && typeof summary.recordCount === "number" ? `${summary.recordCount.toLocaleString("en-US")} 条记录` : "已校验通过"}${summary && typeof summary.costCount === "number" ? `（含 ${summary.costCount.toLocaleString("en-US")} 条费用记录）` : ""}${summary && summary.lastSuccessfulSyncAt ? `，最近完整同步 ${formatDateTime(summary.lastSuccessfulSyncAt)}` : ""}。请选择“使用此位置的数据”，或取消；迁移不会覆盖该位置的数据。`,
            ) : null,
            migrating ? h("div", { className: "dshTokenStatsNotice" },
              h("div", null, busyAction === "use" ? "正在切换并读取该位置的有效数据…" : busyAction === "restore" ? "正在恢复默认保存位置…" : "正在复制、校验并切换保存位置…"),
            ) : null,
          ),
          h("div", { className: "dshTokenStatsModalFoot" },
            h("div", { style: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" } },
              (storage.mode === "custom" || storage.status === "unavailable") ? (
                !confirmRestore ? h("button", {
                  type: "button",
                  className: "dshTokenStatsBtn link small", style: { color: "var(--ts-sub)" },
                  onClick: () => setConfirmRestore(true),
                  disabled: migrating,
                }, "恢复默认位置") : h("span", { style: { display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--ts-sub)" } },
                  "恢复默认位置？",
                  h("button", { type: "button", className: "dshTokenStatsBtn danger small", onClick: doRestore, disabled: migrating }, "确认恢复"),
                  h("button", { type: "button", className: "dshTokenStatsBtn ghost small", onClick: () => setConfirmRestore(false), disabled: migrating }, "取消"),
                )
              ) : null,
            ),
            h("div", { style: { display: "flex", gap: "8px", marginLeft: "auto" } },
              h("button", { type: "button", className: "dshTokenStatsBtn ghost small", onClick: onClose, disabled: migrating }, "关闭"),
              checkIsReady ? h("button", {
                type: "button",
                className: "dshTokenStatsBtn primary small",
                onClick: () => doMigrate("copy"),
                disabled: migrating,
              }, migrating ? "迁移中…" : "迁移到此位置") : null,
              checkIsHasData ? h("button", {
                type: "button",
                className: "dshTokenStatsBtn primary small",
                onClick: () => doMigrate("use"),
                disabled: migrating,
              }, migrating ? "切换中…" : "使用此位置的数据") : null,
            ),
          ),
        ),
      );
    }

    class ErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      render() {
        if (this.state.error) {
          return h("div", { className: "dshTokenStats" },
            h("div", { className: "dshTokenStatsInner" },
              h(Card, { className: "dshTokenStatsEmpty" },
                h("div", { className: "dshTokenStatsEmptyIcon", style: { color: "var(--ts-red)" } }, h(Glyph, { name: "alert", size: 20 })),
                h("h2", null, "统计页面加载出错"),
                h("p", null, "请关闭并重新打开本页面；如果问题持续存在，请重新同步一次。"),
                h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: () => this.setState({ error: null }) }, "重试显示"),
              ),
            ),
          );
        }
        return this.props.children;
      }
    }

    /* ------------------------------------------------------------------ */
    /* 页面主组件                                                           */
    /* ------------------------------------------------------------------ */

    function TokenStatisticsPage(props) {
      const t = typeof props.t === "function" ? props.t : key => key;
      const [view, setView] = useState(null);
      const [prefs, setPrefs] = useState(defaultClientPrefs);
      const [loading, setLoading] = useState(true);
      const [loadError, setLoadError] = useState("");
      const [openMenu, setOpenMenu] = useState(null);
      const [busy, setBusy] = useState(null);
      const [toast, setToast] = useState(null);
      const [storageDialog, setStorageDialog] = useState(null); // { initialError? }
      const saveTimer = useRef(null);
      const dirtyRef = useRef(false);
      const toastTimer = useRef(null);
      const mountedRef = useRef(true);
      const lastPhaseRef = useRef("idle");

      const apiRequest = useCallback(async (path, options = {}) => {
        const method = options.method || "GET";
        const init = {
          method,
          credentials: "same-origin",
          headers: {},
        };
        if (options.body !== undefined) {
          init.headers["content-type"] = "application/json";
          init.body = JSON.stringify(options.body);
        }
        let res;
        try {
          res = await fetch(`${API_BASE}${path}`, init);
        } catch {
          throw new Error("无法连接插件服务，请确认插件已启用并重新打开页面。");
        }
        let payload = null;
        try { payload = await res.json(); } catch { /* ignore */ }
        if (!res.ok || !payload || payload.ok !== true) {
          const error = new Error(payload && payload.error && payload.error.message ? payload.error.message : "请求失败，请稍后重试。");
          error.code = payload && payload.error ? payload.error.code : undefined;
          throw error;
        }
        return payload.data;
      }, []);

      const adoptView = useCallback((next, adoptPrefs) => {
        if (!mountedRef.current) return;
        setView(next);
        setLoadError("");
        if (adoptPrefs && next && next.storage && next.storage.status === "ok") {
          const normalized = normalizeLookupPrefs(next.preferences || defaultClientPrefs(), next.snapshot);
          setPrefs(normalized);
          dirtyRef.current = false;
        }
      }, []);

      const loadInitial = useCallback(async () => {
        setLoading(true);
        try {
          const data = await apiRequest("/snapshot");
          adoptView(data, true);
        } catch (error) {
          if (mountedRef.current) setLoadError(error.message || "读取本地状态失败。");
        } finally {
          if (mountedRef.current) setLoading(false);
        }
      }, [apiRequest, adoptView]);

      useEffect(() => {
        mountedRef.current = true;
        loadInitial();
        return () => {
          mountedRef.current = false;
          if (saveTimer.current) clearTimeout(saveTimer.current);
          if (toastTimer.current) clearTimeout(toastTimer.current);
        };
      }, [loadInitial]);

      useEffect(() => {
        if (!toast) return undefined;
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => { if (mountedRef.current) setToast(null); }, 4200);
        return () => { if (toastTimer.current) clearTimeout(toastTimer.current); };
      }, [toast]);

      // 同步运行中轮询进度；结束后补拉一次最终快照（例如打开页面时已有同步在运行）。
      useEffect(() => {
        if (!view || !view.sync || view.sync.phase !== "running") return undefined;
        let stopped = false;
        let timer = null;
        const tick = async () => {
          if (stopped) return;
          timer = setTimeout(async () => {
            if (stopped) return;
            try {
              const data = await apiRequest("/snapshot");
              if (stopped) return;
              setView(data);
              if (data.sync && data.sync.phase === "running") {
                tick();
              } else {
                try {
                  const finalData = await apiRequest("/snapshot");
                  if (!stopped) adoptView(finalData, !dirtyRef.current);
                } catch { /* ignore */ }
              }
            } catch {
              if (!stopped) tick();
            }
          }, 700);
        };
        tick();
        return () => { stopped = true; if (timer) clearTimeout(timer); };
      }, [view && view.sync ? view.sync.phase : "idle", apiRequest, adoptView]);

      const updatePrefs = useCallback((next, immediate = false) => {
        const normalized = normalizeLookupPrefs(next, view ? view.snapshot : null);
        setPrefs(normalized);
        dirtyRef.current = true;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        const send = async () => {
          try {
            const saved = await apiRequest("/preferences", { method: "POST", body: normalized });
            dirtyRef.current = false;
            if (mountedRef.current) setPrefs(prev => normalizeLookupPrefs(saved, view ? view.snapshot : null));
          } catch (error) {
            if (mountedRef.current) setToast({ kind: "warn", text: `偏好保存失败：${error.message}` });
          }
        };
        if (immediate) send();
        else saveTimer.current = setTimeout(send, 350);
      }, [apiRequest, view]);

      const doSync = useCallback(async () => {
        if (busy) return;
        setOpenMenu(null);
        setBusy("sync");
        try {
          const result = await apiRequest("/sync", { method: "POST", body: {} });
          if (result && result.view) adoptView(result.view, true);
          else {
            const data = await apiRequest("/snapshot");
            adoptView(data, true);
          }
          if (result && result.outcome === "ok") {
            setToast({ kind: "ok", text: "已从 DeepSeek 开放平台同步最新用量。" });
          } else if (result && result.outcome === "partial") {
            setToast({ kind: "warn", text: result.message || "部分时间段同步失败。" });
          } else if (result && result.outcome === "cancelled") {
            setToast({ kind: "info", text: "已取消同步，已保留此前成功同步的数据。" });
          } else if (result && result.outcome === "auth") {
            setToast({ kind: "warn", text: result.message || "DeepSeek 登录已失效，请重新登录后重试。" });
          } else if (result && result.outcome === "error") {
            setToast({ kind: "error", text: result.message || "同步失败，当前显示上次成功同步的数据。" });
          }
        } catch (error) {
          if (mountedRef.current) setToast({ kind: "error", text: error.message || "同步失败，请稍后重试。" });
          try {
            const data = await apiRequest("/snapshot");
            adoptView(data, false);
          } catch { /* ignore */ }
        } finally {
          if (mountedRef.current) setBusy(null);
        }
      }, [apiRequest, adoptView, busy]);

      const doCancel = useCallback(async () => {
        if (busy) return;
        setBusy("cancel");
        try {
          await apiRequest("/sync/cancel", { method: "POST", body: {} });
          if (mountedRef.current) setToast({ kind: "info", text: "正在取消同步…" });
        } catch (error) {
          if (mountedRef.current) setToast({ kind: "warn", text: error.message || "取消同步失败。" });
        } finally {
          if (mountedRef.current) setBusy(null);
        }
      }, [apiRequest, busy]);

      const doRetryStorage = useCallback(async () => {
        setBusy("storage");
        try {
          const data = await apiRequest("/snapshot");
          adoptView(data, !!dirtyRef.current === false);
        } catch (error) {
          setToast({ kind: "error", text: error.message || "读取保存位置失败。" });
        } finally {
          if (mountedRef.current) setBusy(null);
        }
      }, [apiRequest, adoptView]);

      const doRestoreDefault = useCallback(async () => {
        setBusy("restore");
        try {
          const result = await apiRequest("/storage/restore-default", { method: "POST", body: {} });
          if (result && result.view) {
            adoptView(result.view, true);
            setToast({ kind: "ok", text: "已恢复默认保存位置。自定义位置中的文件未被修改。" });
          }
        } catch (error) {
          setToast({ kind: "error", text: error.message || "恢复默认位置失败，原保存位置未改动。" });
        } finally {
          if (mountedRef.current) setBusy(null);
        }
      }, [apiRequest, adoptView]);

      const handleStorageChanged = useCallback((nextView, message) => {
        adoptView(nextView, true);
        setToast({ kind: "ok", text: message });
      }, [adoptView]);

      const vm = useMemo(() => computeViewModel(view, prefs), [view, prefs]);
      const syncState = (view && view.sync) || { phase: "idle", completed: 0, total: 0, range: null };
      const running = syncState.phase === "running" || busy === "sync";
      const storage = view && view.storage ? view.storage : null;
      const snapshot = view && view.snapshot ? view.snapshot : null;
      const lastAttempt = snapshot && snapshot.lastAttempt ? snapshot.lastAttempt : null;
      const headerProgress = running
        ? (syncState.total > 0 ? `同步中 ${syncState.completed}/${syncState.total}` : "正在同步…")
        : "";

      const renderHeader = () => h("header", { className: "dshTokenStatsHeader" },
        h("div", null,
          h("h1", null, t("title") || "Token 统计"),
          h("p", null, "DeepSeek 开放平台官方 API 用量"),
        ),
        h("div", { className: "dshTokenStatsHeaderActions" },
          running ? h("span", { className: "dshTokenStatsSyncLabel" }, headerProgress) : null,
          running ? h("button", {
            type: "button",
            className: "dshTokenStatsBtn ghost",
            onClick: doCancel,
            disabled: busy === "cancel",
          }, busy === "cancel" ? "取消中…" : "取消同步") : h("button", {
            type: "button",
            className: "dshTokenStatsBtn primary",
            onClick: doSync,
            disabled: !!busy,
          },
            h(Glyph, { name: "refresh", size: 15 }),
            busy === "sync" ? "同步中…" : "立即同步",
          ),
        ),
      );

      const renderBanners = () => {
        const items = [];
        const gaps = (snapshot && snapshot.coverageGaps) || [];
        const gapText = gaps.length
          ? ` 覆盖缺口 ${gaps.length} 个时段：${gaps.slice(0, 3).map(g => `${g.start} 至 ${g.end}`).join("、")}${gaps.length > 3 ? " 等" : ""}；这些时段的旧数据已保留，但可能不是最新数据。`
          : "";
        if (lastAttempt && lastAttempt.outcome === "auth" && !running) {
          const hasData = snapshot && ((snapshot.facts || []).some(f => f.v > 0) || (snapshot.requests || []).some(r => r.r > 0) || (snapshot.costs || []).length > 0);
          items.push(h(Banner, {
            key: "auth",
            kind: "warn",
            title: "DeepSeek 登录已失效",
            actions: h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: doSync, disabled: !!busy }, "重试"),
          }, hasData ? `以下显示上次成功同步的数据。请重新登录 DeepSeek 账号后再同步。${gapText}` : "请重新登录 DeepSeek 账号后重试。"));
        } else if (lastAttempt && lastAttempt.outcome === "error" && !running) {
          items.push(h(Banner, {
            key: "error",
            kind: "error",
            title: "同步失败",
            actions: h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: doSync, disabled: !!busy }, "重试"),
          }, snapshot && ((snapshot.facts || []).length || (snapshot.requests || []).length || (snapshot.costs || []).length)
            ? `${lastAttempt.message || "本次同步失败。"} 当前显示上次成功同步的数据，平台接口失败不会清空本地历史。${gapText}`
            : (lastAttempt.message || "本次同步失败，本地尚无历史数据。")));
        } else if (lastAttempt && lastAttempt.outcome === "partial" && !running) {
          items.push(h(Banner, {
            key: "partial",
            kind: "warn",
            title: "部分时间段同步失败",
            actions: h("button", { type: "button", className: "dshTokenStatsBtn outline small", onClick: doSync, disabled: !!busy }, "重试"),
          }, `${lastAttempt.message || "已保留失败时段的旧数据与本次成功分段。"}${gapText}`));
        } else if (lastAttempt && lastAttempt.outcome === "cancelled" && !running) {
          items.push(h(Banner, { key: "cancelled", kind: "info" }, `${lastAttempt.message || "上次同步已取消，当前显示此前成功同步的数据。"}${gapText}`));
        }
        return items;
      };

      const renderWelcome = (kind) => {
        if (kind === "auth") {
          return h(Card, { className: "dshTokenStatsEmpty" },
            h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "alert", size: 20 })),
            h("h2", null, "需要登录 DeepSeek 账号"),
            h("p", null, "请先在 DSH NEXT 的账号设置中登录 DeepSeek，然后回到这里重试同步。"),
            h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: doSync, disabled: !!busy }, "重新检查"),
          );
        }
        if (kind === "error") {
          return h(Card, { className: "dshTokenStatsEmpty" },
            h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "alert", size: 20 })),
            h("h2", null, "还没有本地用量数据"),
            h("p", null, "上次同步没有成功，本地尚无可显示的记录。可以在网络和登录状态正常后重试。"),
            h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: doSync, disabled: !!busy }, "立即同步"),
          );
        }
        if (kind === "empty") {
          return h(Card, { className: "dshTokenStatsEmpty" },
            h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "folder", size: 20 })),
            h("h2", null, "这个账号还没有可统计的 Token 用量"),
            h("p", null, "已经成功连接 DeepSeek 开放平台，但所选账号在当前历史范围内没有 API 用量记录。"),
            h("button", { type: "button", className: "dshTokenStatsBtn outline", onClick: doSync, disabled: !!busy }, "重新同步"),
          );
        }
        return h(Card, { className: "dshTokenStatsEmpty" },
          h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "refresh", size: 20 })),
          h("h2", null, "还没有本地 Token 用量"),
          h("p", null, "点击“立即同步”，从 DeepSeek 开放平台官方接口读取当前账号全部 API Key 的历史用量。数据只保存在本机，不会读取或分析 DSH 会话内容。"),
          h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: doSync, disabled: !!busy }, "立即同步"),
        );
      };

      const renderEmptyRange = () => h(Card, { className: "dshTokenStatsEmpty" },
        h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "folder", size: 20 })),
        h("h2", null, "所选范围暂无数据"),
        h("p", null, "当前时间、模型、API Key 与 Token 类型组合下没有可用记录。可以调整筛选条件，或重新同步最新用量。"),
        h("div", { style: { display: "flex", gap: "8px", justifyContent: "center", flexWrap: "wrap" } },
          h("button", {
            type: "button",
            className: "dshTokenStatsBtn primary",
            onClick: () => updatePrefs({ ...prefs, timeRange: { mode: "all", start: null, end: null }, models: { mode: "all", selected: [] }, apiKeys: { mode: "all", selected: [] }, tokenMode: "single", tokenKinds: ["total"] }),
          }, "重置筛选"),
          h("button", { type: "button", className: "dshTokenStatsBtn outline", onClick: doSync, disabled: !!busy }, "重新同步"),
        ),
      );

      const renderMainCard = () => {
        const selectedType = tokenSelectionLabel(prefs);
        const coverage = snapshot && snapshot.coverage;
        const avgText = vm.average == null
          ? "暂无平均数据"
          : `${AVG_LABEL[prefs.averageBasis]} · ${formatTokenCount(vm.average, prefs.unit)}`;
        const filterBits = [];
        if (prefs.timeRange.mode !== "all") {
          filterBits.push(prefs.timeRange.mode === "custom" ? `${prefs.timeRange.start} 至 ${prefs.timeRange.end}` : TIME_LABEL[prefs.timeRange.mode]);
        }
        if (prefs.models.mode === "selected") filterBits.push(vm.singleModel || `已选 ${prefs.models.selected.length} 个模型`);
        if (prefs.apiKeys.mode === "selected") {
          filterBits.push(vm.singleApi ? keyDisplay(vm.singleApi) : `已选 ${prefs.apiKeys.selected.length} 个 API Key`);
        }
        const costRows = vm.costRows || [];
        const estimated = costsAreEstimated(costRows);
        const costHeading = `${estimated ? "估算花费" : "总花费"}${costRows.length === 1 ? `（${costRows[0].currency}）` : ""}`;
        const unit = prefs.unit;
        return h(Card, { className: "dshTokenStatsMainCard" },
          h("div", { className: "dshTokenStatsSummaryRow" },
            h("div", { className: "dshTokenStatsSummaryCol" },
              h("div", { className: "dshTokenStatsMainEyebrow" },
                h("span", null, `${selectedType} 用量`),
                h("span", { className: "dshTokenStatsPill" },
                  prefs.apiKeys.mode === "all" ? "全部 API" : `API 子集 · ${prefs.apiKeys.selected.length}`),
              ),
              h("div", { className: "dshTokenStatsMainValue" }, formatTokenCount(vm.totalTokens, unit)),
              h("div", { className: "dshTokenStatsMainSub" },
                h("span", null, avgText),
                h("span", { className: "dshTokenStatsDot" }, "·"),
                h("span", null, "共 ", h("b", null, vm.activeDays.toLocaleString("en-US")), " 个活跃日"),
                h("span", { className: "dshTokenStatsDot" }, "·"),
                h("span", null, h("b", null, vm.totalRequests.toLocaleString("en-US")), " 次请求"),
              ),
            ),
            h("div", { className: "dshTokenStatsSummaryCol dshTokenStatsSummaryCost" },
              h("div", { className: "dshTokenStatsMainEyebrow" },
                h("span", null, costHeading),
                h("span", { className: "dshTokenStatsPill" }, estimated ? "估算" : "官方合计"),
              ),
              costRows.length === 0
                ? h("div", { className: "dshTokenStatsCostEmpty" }, "暂无费用数据")
                : h("div", { className: "dshTokenStatsCostGrid" }, ...costRows.map(row => h("div", { key: row.currency, className: "dshTokenStatsCostItem" },
                  h("div", { className: "dshTokenStatsCostValue" }, formatMoneyAmount(row.amount, row.currency)),
                  h("div", { className: "dshTokenStatsCostSub" },
                    `${costRows.length > 1 ? `${row.currency} · ` : ""}${row.perUnit ? `平均每 ${unitLabel(unit)} Token 花费：${row.perUnit}` : "暂无平均成本"}`,
                  ),
                ))),
            ),
          ),
          h("div", { className: "dshTokenStatsMainFoot" },
            h("span", null, filterBits.length ? filterBits.join(" · ") : "时间：全部时间 · 模型：全部模型 · API：全部 API"),
            h("span", null, coverage ? `官方数据覆盖 ${coverage.earliest} 至 ${coverage.latest}` : "官方数据"),
          ),
          h("div", { className: "dshTokenStatsMainFoot", style: { marginTop: "6px", paddingTop: 0, borderTop: "none" } },
            h("span", null, snapshot && snapshot.lastSuccessfulSyncAt ? `最近完整同步 ${formatDateTime(snapshot.lastSuccessfulSyncAt)}` : snapshot && snapshot.lastPartialSuccessAt ? `仅部分同步 ${formatDateTime(snapshot.lastPartialSuccessAt)}` : "尚未完整同步"),
          ),
        );
      };

      if (loading && !view) {
        return h("div", { className: "dshTokenStats" },
          h("div", { className: "dshTokenStatsInner" },
            renderHeader(),
            h(Card, null,
              h("div", { className: "dshTokenStatsSkeleton", style: { width: "32%", marginBottom: "14px" } }),
              h("div", { className: "dshTokenStatsSkeleton", style: { width: "48%", height: "34px", marginBottom: "16px" } }),
              h("div", { className: "dshTokenStatsSkeleton", style: { width: "68%" } }),
            ),
            h(Card, null,
              h("div", { className: "dshTokenStatsSkeleton", style: { width: "24%", marginBottom: "14px" } }),
              h("div", { className: "dshTokenStatsSkeleton", style: { width: "100%", height: "90px" } }),
            ),
          ),
        );
      }

      if (loadError && !view) {
        return h("div", { className: "dshTokenStats" },
          h("div", { className: "dshTokenStatsInner" },
            renderHeader(),
            h(Card, { className: "dshTokenStatsEmpty" },
              h("div", { className: "dshTokenStatsEmptyIcon" }, h(Glyph, { name: "alert", size: 20 })),
              h("h2", null, "无法读取插件状态"),
              h("p", null, loadError),
              h("button", { type: "button", className: "dshTokenStatsBtn primary", onClick: () => { setLoadError(""); loadInitial(); } }, "重试"),
            ),
          ),
        );
      }

      if (storage && storage.status === "unavailable") {
        return h("div", { className: "dshTokenStats" },
          h("div", { className: "dshTokenStatsInner" },
            renderHeader(),
            h(StorageUnavailableView, {
              storage,
              busy,
              onRetry: doRetryStorage,
              onOpen: () => setStorageDialog({ initialError: "" }),
              onRestore: doRestoreDefault,
            }),
          ),
          storageDialog ? h(StorageDialog, {
            view,
            initialError: storageDialog.initialError || "",
            onClose: () => setStorageDialog(null),
            onChanged: handleStorageChanged,
            setToast,
          }) : null,
          toast ? h("div", { className: `dshTokenStatsToast ${toast.kind || ""}` }, toast.text) : null,
        );
      }

      let content = null;
      if (!snapshot) {
        if (running) content = h(ProgressCard, { syncState });
        else if (lastAttempt && lastAttempt.outcome === "auth") content = renderWelcome("auth");
        else if (lastAttempt && lastAttempt.outcome === "error") content = renderWelcome("error");
        else content = renderWelcome("never");
      } else if (vm.state === "auth_no_data") {
        content = renderWelcome("auth");
      } else if (vm.state === "empty_error") {
        content = renderWelcome("error");
      } else if (vm.state === "empty" || vm.state === "never") {
        content = renderWelcome("empty");
      } else if (vm.state === "empty_range") {
        content = [
          h("div", { key: "workspace", className: "dshTokenStatsWorkspace", style: { marginTop: "14px" } },
            h("div", { key: "main-col", className: "dshTokenStatsMainCol" },
              h("div", { key: "empty-range" }, renderEmptyRange()),
              h("div", { key: "location", style: { marginTop: "14px" } }, h(LocationCard, { view, onOpen: () => setStorageDialog({ initialError: "" }) })),
            ),
            h("aside", { key: "side-col", className: "dshTokenStatsSideCol" },
              h("div", { className: "dshTokenStatsSideSticky" },
                h("div", { className: "dshTokenStatsSideHeading" }, "选项"),
                h(FilterBar, {
                  prefs,
                  vm,
                  openMenu,
                  setOpenMenu,
                  onChange: next => updatePrefs(next),
                }),
                h("div", { className: "dshTokenStatsSideScroll" },
                  h(TrendChartPicker, { prefs, onChange: next => updatePrefs(next) }),
                ),
              ),
            ),
          ),
        ];
      } else {
        content = [
          h("div", { key: "workspace", className: "dshTokenStatsWorkspace", style: { marginTop: "14px" } },
            h("div", { key: "main-col", className: "dshTokenStatsMainCol" },
              h("div", { key: "main" }, renderMainCard()),
              h("div", { key: "grid", className: "dshTokenStatsGrid" },
                h(BreakdownTab, { vm, prefs }),
                h(TypeBreakdown, { vm, prefs }),
              ),
              h("div", { key: "trend" }, h(TrendChart, { daily: vm.daily, unit: prefs.unit, prefs, costs: vm.costRows })),
              h("div", { key: "detail" }, h(DetailTable, { vm, prefs })),
              h("div", { key: "location" }, h(LocationCard, { view, onOpen: () => setStorageDialog({ initialError: "" }) })),
            ),
            h("aside", { key: "side-col", className: "dshTokenStatsSideCol" },
              h("div", { className: "dshTokenStatsSideSticky" },
                h("div", { className: "dshTokenStatsSideHeading" }, "选项"),
                h(FilterBar, {
                  prefs,
                  vm,
                  openMenu,
                  setOpenMenu,
                  onChange: next => updatePrefs(next),
                }),
                h("div", { className: "dshTokenStatsSideScroll" },
                  h(TrendChartPicker, { prefs, onChange: next => updatePrefs(next) }),
                ),
              ),
            ),
          ),
        ];
      }

      return h("div", { className: "dshTokenStats" },
        h("div", { className: "dshTokenStatsInner" },
          renderHeader(),
          renderBanners(),
          content,
        ),
        storageDialog ? h(StorageDialog, {
          view,
          initialError: storageDialog.initialError || "",
          onClose: () => setStorageDialog(null),
          onChanged: handleStorageChanged,
          setToast,
        }) : null,
        toast ? h("div", { className: `dshTokenStatsToast ${toast.kind || ""}` }, toast.text) : null,
      );
    }

    /** 导出给外壳，外层加错误边界以免统计页异常影响 DSH 主界面。 */
    function TokenStatisticsEntry(props) {
      return h(ErrorBoundary, null, h(TokenStatisticsPage, props));
    }

    /* ------------------------------------------------------------------ */
    /* 注册                                                                 */
    /* ------------------------------------------------------------------ */

    const inject = ["slots", "locale"];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, {
        zh: { title: "Token 统计", panel: "Token 统计" },
        en: { title: "Token Statistics", panel: "Token Statistics" },
      }), "token-statistics: labels");
      ctx.effect(installStyles, "token-statistics: styles");
      const t = ctx.locale.bind(NS);
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 30,
        locale: NS,
        label: () => t("panel"),
      }, TokenStatisticsGlyph));
      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, TokenStatisticsEntry));
    }

    Object.defineProperty(exports, "__test", {
      value: {
        TokenStatisticsPage,
        computeViewModel,
        normalizeLookupPrefs,
        formatTokenCount,
        formatCompactAxis,
        zoomDailyRange,
        stackSegmentHeights,
        formatMoneyAmount,
        formatPerUnitCost,
        costRowsFromFacts,
        allocateCostAmount,
        allocatedCostFactsForSelection,
        costsAreEstimated,
        costSummaryText,
        tokenSelectionLabel,
        selectedTokenKinds,
        tokenSelectionLeaves,
        normalizeClientUnit,
        unitDefinition,
        BUILTIN_UNITS,
        TOKEN_TYPE_OPTIONS,
        TREND_CHART_OPTIONS,
        normalizeTrendCharts,
        selectedTrendCharts,
        niceBubbleScale,
        calendarMonthCells,
        shiftMonthKey,
        formatCostAxis,
        dateBoundsForTime,
        defaultClientPrefs,
        snapshotKeyOptions,
        KIND_LEAVES,
        CSS,
      },
      enumerable: false,
    });
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
