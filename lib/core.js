/**
 * DSH NEXT Token 统计插件 Host 核心。
 *
 * 约束：
 * - 只访问 DeepSeek 开放平台官方用量接口，不读取 DSH 会话。
 * - 平台会话凭据只在本模块内使用，不进入返回值、日志或本地文件。
 * - 本地数据采用不可变代数快照 + manifest 原子提交；平台原始
 *   tracking_id / sensitive_id / API Key 明文不落盘。
 */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import {
  chmod, cp, mkdir, open, readFile, readdir, realpath, rename, rm, rmdir, stat, unlink, writeFile,
} from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'

export const SCHEMA_VERSION = 1
export const TOKEN_KINDS = Object.freeze(['cacheHit', 'cacheMiss', 'output'])
export const TOKEN_TYPE_OPTIONS = Object.freeze(['total', 'input', 'output', 'cacheHit', 'cacheMiss'])
export const TREND_CHART_IDS = Object.freeze([
  'multiLine',
  'smallMultiples',
  'stackedCost',
  'calendarHeatmap',
  'bubbleScatter',
  'modelDateHeatmap',
  'weekdayDistribution',
  'weekDumbbell',
  'mirroredBars',
  'cumulativeIncrement',
  'modelRankBump',
  'volatilityBand',
  'radialCalendar',
])
export const DEFAULT_TREND_CHART = 'stackedCost'
export const BUILTIN_UNITS = Object.freeze({
  raw: { coefficient: '1' },
  million: { coefficient: '1000000' },
  tenMillion: { coefficient: '10000000' },
  hundredMillion: { coefficient: '100000000' },
  billion: { coefficient: '1000000000' },
})
export const PLUGIN_ID = 'token-statistics'
const SYNC_CHUNK_DAYS = 30
const MAX_RESPONSE_BYTES = 12 * 1024 * 1024
const WINDOW_TIMEOUT_MS = 25_000
const MAX_SYNC_RETRIES = 2
const MAX_KEY_META = 500
const MAX_FACTS = 2_000_000
const MAX_REQUESTS = 1_000_000
const MAX_COSTS = 1_000_000
const GEN_RE = /^gen-(\d{6})\.json$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CURRENCY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/
const DECIMAL_RE = /^[+-]?(?:\d+)(?:\.\d+)?$/

/* ------------------------------------------------------------------ */
/* 错误类型                                                             */
/* ------------------------------------------------------------------ */

export class ServiceError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'ServiceError'
    this.code = code
    Object.assign(this, extra)
  }
}

export class StorageUnavailableError extends ServiceError {
  constructor(code, message, extra = {}) {
    super(code, message, extra)
    this.name = 'StorageUnavailableError'
    this.kind = extra.kind ?? 'io'
  }
}

export class AuthError extends ServiceError {
  constructor(code = 'AUTH_EXPIRED', message = 'DeepSeek 登录已失效，请重新登录后重试。') {
    super(code, message)
    this.name = 'AuthError'
  }
}

export class AdapterError extends ServiceError {
  constructor(code = 'FORMAT_CHANGED', message = '平台返回的数据格式与预期不符，未改动本地历史。') {
    super(code, message)
    this.name = 'AdapterError'
  }
}

/* ------------------------------------------------------------------ */
/* 通用工具                                                             */
/* ------------------------------------------------------------------ */

/** 1.1.3–1.2.1 的 Windows 固定默认目录；仅用于升级时只读复制旧数据。 */
export const WINDOWS_PREVIOUS_DATA_ROOT = 'D:\\DSH-Token-Statistics'
export const DATA_DIR_ENV = 'DSH_TOKEN_STATISTICS_DATA_DIR'

const STORAGE_DIR_NAME = 'dsh-token-statistics'

function windowsLocalAppData(env = process.env) {
  return env.LOCALAPPDATA || join(env.USERPROFILE || homedir(), 'AppData', 'Local')
}

export function defaultDataRoot(env = process.env, platform = process.platform) {
  const configured = typeof env[DATA_DIR_ENV] === 'string' ? env[DATA_DIR_ENV].trim() : ''
  if (configured && isAbsolute(configured) && !configured.includes('\u0000')) return resolve(configured)
  if (platform === 'win32') return join(windowsLocalAppData(env), STORAGE_DIR_NAME)
  if (platform === 'darwin') {
    return join(env.HOME || homedir(), 'Library', 'Application Support', STORAGE_DIR_NAME)
  }
  return join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), STORAGE_DIR_NAME)
}

export function defaultLegacyDataRoot(env = process.env, platform = process.platform) {
  if (platform !== 'win32') return null
  return WINDOWS_PREVIOUS_DATA_ROOT
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isSafeInteger(value, min = 0) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function isoNow(nowMs) {
  return new Date(nowMs).toISOString()
}

function randomToken(bytes = 8) {
  return randomBytes(bytes).toString('hex')
}

function delay(ms, signal) {
  return new Promise((resolveDelay, rejectDelay) => {
    if (signal?.aborted) {
      rejectDelay(new ServiceError('CANCELLED', '同步已取消'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolveDelay()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      rejectDelay(new ServiceError('CANCELLED', '同步已取消'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function atomicWriteFile(filePath, data, options = {}) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${randomToken(4)}`
  let handle
  try {
    handle = await open(tmp, 'w', options.mode ?? 0o644)
    await handle.writeFile(data)
    await handle.sync()
    await handle.close()
    handle = null
    await rename(tmp, filePath)
  } catch (error) {
    try { await handle?.close() } catch { /* ignore */ }
    try { await unlink(tmp) } catch { /* ignore */ }
    throw error
  }
}

function errorCode(error) {
  return typeof error?.code === 'string' ? error.code : undefined
}

/* ------------------------------------------------------------------ */
/* 脱敏与规范化                                                         */
/* ------------------------------------------------------------------ */

export function sanitizeLabel(raw) {
  if (typeof raw !== 'string') return ''
  let value = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  value = value.replace(/sk-[A-Za-z0-9_-]{4,}/g, 'sk-***')
  if (value.length > 48) value = `${value.slice(0, 47)}…`
  return value
}

export function maskedHintFromSensitive(raw) {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  if (!value) return ''
  // 只接受平台已脱敏的串或带 sk- 前缀的展示串；普通短文本不截取尾部当提示。
  if (!value.includes('*') && !value.toLowerCase().startsWith('sk-') && value.length <= 8) return ''
  const tail = value.replace(/[^A-Za-z0-9]/g, '').slice(-4)
  if (tail.length < 4) return ''
  return `…${tail}`
}

export function localDateKeyFromEpoch(seconds, tzOffsetSeconds) {
  if (!Number.isFinite(seconds)) throw new AdapterError()
  return new Date((seconds + tzOffsetSeconds) * 1000).toISOString().slice(0, 10)
}

export function todayLocalDate(nowMs, tzOffsetSeconds) {
  return new Date(nowMs + tzOffsetSeconds * 1000).toISOString().slice(0, 10)
}

/** 历史回补下界固定为开放平台最早可查询日期 2024-04-26，不随本地年份或时区滚动。 */
export const HISTORY_START_DATE = '2024-04-26'

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function localMidnightEpoch(dateStr, tzOffsetSeconds) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 1000) - tzOffsetSeconds
}

/** 与 Platform Web 端 hh() 相同的区间换算，兼容非整小时时区。 */
export function platformQueryRange(startSec, endSec, tzOffsetSeconds) {
  const tzSec = 3600 * Math.floor(tzOffsetSeconds / 3600)
  const remainder = tzOffsetSeconds - tzSec
  return { start: startSec + remainder, end: endSec + remainder, tz: tzSec }
}

export function planSyncWindows(nowMs, tzOffsetSeconds, options = {}) {
  const chunkDays = options.chunkDays ?? SYNC_CHUNK_DAYS
  const today = todayLocalDate(nowMs, tzOffsetSeconds)
  const minDate = options.minDate ?? HISTORY_START_DATE
  const windows = []
  let cursor = minDate
  if (cursor > today) return windows
  while (cursor <= today) {
    let endDate = addDays(cursor, chunkDays - 1)
    const isLast = endDate >= today
    if (isLast) endDate = today
    const startSec = localMidnightEpoch(cursor, tzOffsetSeconds)
    // 与 Platform Web 端 hn() 一致：即使包含今天，也查询到「次日零点」的完整日桶。
    // 传入当前时刻会得到一个平台不接受的半截日窗（旧版因此整窗失败并留下覆盖缺口）。
    const endSec = localMidnightEpoch(addDays(endDate, 1), tzOffsetSeconds)
    const query = platformQueryRange(startSec, endSec, tzOffsetSeconds)
    windows.push({
      index: windows.length,
      startDate: cursor,
      endDate,
      startSec,
      endSec,
      query,
    })
    cursor = addDays(endDate, 1)
  }
  return windows
}

/* ------------------------------------------------------------------ */
/* 偏好设置                                                             */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* 十进制金额与偏好                                                     */
/* ------------------------------------------------------------------ */

/** 将平台返回的金额（number 或字符串，允许负数调整项）规范为无指数的十进制字符串。 */
export function normalizeDecimalString(raw) {
  let text
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    text = String(raw)
  } else if (typeof raw === 'string') {
    text = raw.trim()
  } else {
    return null
  }
  if (!text || text.length > 80) return null
  if (/[eE]/.test(text)) {
    const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text)
    if (!match) return null
    const exp = Number(match[4])
    if (!Number.isSafeInteger(exp) || Math.abs(exp) > 60) return null
    const digits = match[2] + (match[3] || '')
    const point = match[2].length + exp
    let intPart
    let fracPart
    if (point <= 0) {
      intPart = '0'
      fracPart = '0'.repeat(-point) + digits
    } else if (point >= digits.length) {
      intPart = digits + '0'.repeat(point - digits.length)
      fracPart = ''
    } else {
      intPart = digits.slice(0, point)
      fracPart = digits.slice(point)
    }
    text = `${match[1] === '-' ? '-' : ''}${intPart}${fracPart ? `.${fracPart}` : ''}`
  }
  if (!DECIMAL_RE.test(text)) return null
  let sign = ''
  if (text[0] === '-' || text[0] === '+') {
    sign = text[0] === '-' ? '-' : ''
    text = text.slice(1)
  }
  let [intPart, fracPart = ''] = text.split('.')
  intPart = intPart.replace(/^0+(?=\d)/, '')
  fracPart = fracPart.replace(/0+$/, '')
  if (intPart === '0' && !fracPart) return '0'
  return `${sign}${intPart}${fracPart ? `.${fracPart}` : ''}`
}

export function decimalToScaled(text, scale) {
  const negative = text.startsWith('-')
  const body = negative ? text.slice(1) : text
  const [intPart, fracPart = ''] = body.split('.')
  const padded = fracPart.padEnd(scale, '0')
  const value = BigInt(`${intPart}${padded || ''}`)
  return negative ? -value : value
}

export function addDecimalStrings(left, right) {
  const a = normalizeDecimalString(left)
  const b = normalizeDecimalString(right)
  if (a === null || b === null) return null
  const scale = Math.max((a.split('.')[1] || '').length, (b.split('.')[1] || '').length)
  const sum = decimalToScaled(a, scale) + decimalToScaled(b, scale)
  const negative = sum < 0n
  let digits = (negative ? -sum : sum).toString().padStart(scale + 1, '0')
  const intPart = digits.slice(0, digits.length - scale) || '0'
  const fracPart = scale > 0 ? digits.slice(digits.length - scale).replace(/0+$/, '') : ''
  if (intPart === '0' && !fracPart) return '0'
  return `${negative ? '-' : ''}${intPart}${fracPart ? `.${fracPart}` : ''}`
}

const TIME_MODES = new Set(['all', '7d', '30d', '90d', 'thisMonth', 'lastMonth', 'custom'])
const UNITS = new Set(Object.keys(BUILTIN_UNITS))
const AVG_BASES = new Set(['activeDay', 'naturalDay', 'perRequest'])

export function normalizeUnitName(raw) {
  if (typeof raw !== 'string') return ''
  const value = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return value && value.length <= 16 ? value : ''
}

export function normalizeCustomUnit(raw) {
  if (!isPlainObject(raw) || raw.kind !== 'custom') return null
  const name = normalizeUnitName(raw.name)
  const coefficient = normalizeDecimalString(raw.coefficient)
  if (!name || !coefficient || coefficient.startsWith('-') || coefficient === '0') return null
  const numeric = Number(coefficient)
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 1e18) return null
  return { kind: 'custom', name, coefficient }
}

export function sanitizeUnit(raw, fallback = 'million') {
  if (typeof raw === 'string' && UNITS.has(raw)) return raw
  const custom = normalizeCustomUnit(raw)
  if (custom) return custom
  return fallback
}

export function defaultPreferences() {
  return {
    schemaVersion: 1,
    timeRange: { mode: 'all', start: null, end: null },
    models: { mode: 'all', selected: [] },
    apiKeys: { mode: 'all', selected: [] },
    tokenMode: 'single',
    tokenKinds: ['total'],
    unit: 'million',
    averageBasis: 'activeDay',
    trendChartMode: 'single',
    trendCharts: [DEFAULT_TREND_CHART],
    trendChart: DEFAULT_TREND_CHART,
  }
}

function validTrendCharts(raw) {
  const out = []
  if (!Array.isArray(raw)) return out
  for (const item of raw.slice(0, 30)) {
    if (typeof item === 'string' && TREND_CHART_IDS.includes(item) && !out.includes(item)) out.push(item)
  }
  return out
}

function validDateStr(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function sanitizeSelection(raw, maxItemLength = 160) {
  const selected = []
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 300)) {
      if (typeof item !== 'string') continue
      const value = item.trim()
      if (!value || value.length > maxItemLength || selected.includes(value)) continue
      selected.push(value)
      if (selected.length >= 200) break
    }
  }
  return selected
}

function sanitizeTokenKinds(input) {
  const out = []
  const rawList = Array.isArray(input.tokenKinds)
    ? input.tokenKinds
    : (typeof input.tokenKind === 'string' ? [input.tokenKind] : [])
  for (const item of rawList.slice(0, 20)) {
    if (typeof item === 'string' && TOKEN_TYPE_OPTIONS.includes(item) && !out.includes(item)) out.push(item)
  }
  if (out.length === 0) out.push('total')
  const mode = input.tokenMode === 'multi' ? 'multi' : 'single'
  return { tokenMode: mode, tokenKinds: mode === 'single' ? [out[0]] : out }
}

export function sanitizePreferences(input) {
  const defaults = defaultPreferences()
  if (!isPlainObject(input)) return defaults

  let timeRange = defaults.timeRange
  const tr = input.timeRange
  if (isPlainObject(tr) && TIME_MODES.has(tr.mode)) {
    if (tr.mode === 'custom') {
      if (validDateStr(tr.start) && validDateStr(tr.end) && tr.start <= tr.end) {
        timeRange = { mode: 'custom', start: tr.start, end: tr.end }
      }
    } else {
      timeRange = { mode: tr.mode, start: null, end: null }
    }
  }

  const models = isPlainObject(input.models) && input.models.mode === 'selected'
    ? { mode: 'selected', selected: sanitizeSelection(input.models.selected, 160) }
    : { mode: 'all', selected: [] }
  const apiKeys = isPlainObject(input.apiKeys) && input.apiKeys.mode === 'selected'
    ? { mode: 'selected', selected: sanitizeSelection(input.apiKeys.selected, 64) }
    : { mode: 'all', selected: [] }

  const token = sanitizeTokenKinds(input)
  let trendCharts = Array.isArray(input.trendCharts)
    ? validTrendCharts(input.trendCharts)
    : (typeof input.trendChart === 'string' && TREND_CHART_IDS.includes(input.trendChart) ? [input.trendChart] : [])
  if (trendCharts.length === 0) trendCharts = [DEFAULT_TREND_CHART]
  const trendChartMode = input.trendChartMode === 'multi'
    ? 'multi'
    : (input.trendChartMode === 'single' ? 'single' : (Array.isArray(input.trendCharts) && input.trendCharts.length > 1 ? 'multi' : 'single'))
  if (trendChartMode === 'single') trendCharts = [trendCharts[0]]
  return {
    schemaVersion: 1,
    timeRange,
    models,
    apiKeys,
    tokenMode: token.tokenMode,
    tokenKinds: token.tokenKinds,
    unit: sanitizeUnit(input.unit, defaults.unit),
    averageBasis: AVG_BASES.has(input.averageBasis) ? input.averageBasis : defaults.averageBasis,
    trendChartMode,
    trendCharts,
    trendChart: trendCharts[0],
  }
}

/** 保存前严格校验：非法单位或空的多选 Token 类型直接拒绝，不用默认值悄悄覆盖。 */
export function validatePreferencesInput(input) {
  if (!isPlainObject(input)) throw new ServiceError('INVALID_PREFERENCES', '偏好设置格式无效。')
  if (input.unit !== undefined) {
    const validBuiltin = typeof input.unit === 'string' && UNITS.has(input.unit)
    if (!validBuiltin && !normalizeCustomUnit(input.unit)) {
      throw new ServiceError('INVALID_PREFERENCES', '单位设置无效：请选择内置单位，或填写 1–16 字名称与正数换算系数。')
    }
  }
  if (input.tokenMode !== undefined && input.tokenMode !== 'single' && input.tokenMode !== 'multi') {
    throw new ServiceError('INVALID_PREFERENCES', 'Token 类型模式无效。')
  }
  if (input.tokenKinds !== undefined) {
    if (!Array.isArray(input.tokenKinds)) throw new ServiceError('INVALID_PREFERENCES', 'Token 类型选择格式无效。')
    const valid = input.tokenKinds.filter(k => typeof k === 'string' && TOKEN_TYPE_OPTIONS.includes(k))
    if (valid.length !== input.tokenKinds.length || new Set(valid).size !== valid.length) {
      throw new ServiceError('INVALID_PREFERENCES', 'Token 类型包含未知或重复选项。')
    }
    if (input.tokenMode === 'multi') {
      if (valid.length === 0) throw new ServiceError('INVALID_PREFERENCES', 'Token 类型至少保留一项。')
    } else if (valid.length !== 1) {
      throw new ServiceError('INVALID_PREFERENCES', '单选模式下只能保留一种 Token 类型。')
    }
  } else if (input.tokenMode === 'multi') {
    throw new ServiceError('INVALID_PREFERENCES', '多选模式下缺少 Token 类型选择。')
  }
  if (input.tokenKinds === undefined && input.tokenKind !== undefined && !TOKEN_TYPE_OPTIONS.includes(input.tokenKind)) {
    throw new ServiceError('INVALID_PREFERENCES', 'Token 类型无效。')
  }
  if (input.trendChartMode !== undefined && input.trendChartMode !== 'single' && input.trendChartMode !== 'multi') {
    throw new ServiceError('INVALID_PREFERENCES', '趋势图选择模式无效。')
  }
  if (input.trendChart !== undefined && !TREND_CHART_IDS.includes(input.trendChart)) {
    throw new ServiceError('INVALID_PREFERENCES', '趋势图类型无效。')
  }
  if (input.trendCharts !== undefined) {
    if (!Array.isArray(input.trendCharts)) throw new ServiceError('INVALID_PREFERENCES', '趋势图选择格式无效。')
    const valid = input.trendCharts.filter(k => typeof k === 'string' && TREND_CHART_IDS.includes(k))
    if (valid.length !== input.trendCharts.length || new Set(valid).size !== valid.length) {
      throw new ServiceError('INVALID_PREFERENCES', '趋势图包含未知或重复选项。')
    }
    if (valid.length === 0) throw new ServiceError('INVALID_PREFERENCES', '趋势图至少选择一种。')
    const mode = input.trendChartMode === undefined ? (valid.length > 1 ? 'multi' : 'single') : input.trendChartMode
    if (mode === 'multi' && valid.length === 0) throw new ServiceError('INVALID_PREFERENCES', '多选模式下至少选择一种趋势图。')
    if (mode === 'single' && valid.length !== 1) throw new ServiceError('INVALID_PREFERENCES', '单选模式下只能选择一种趋势图。')
  } else if (input.trendChartMode === 'multi') {
    if (input.trendChart === undefined) throw new ServiceError('INVALID_PREFERENCES', '多选模式下缺少趋势图选择。')
    // 旧版只传 trendChart 且显式切换为 multi 时宿主会归一为单元素多选，保持兼容处理。
  }
}

/* ------------------------------------------------------------------ */
/* 平台响应解析（单一严格适配器）                                        */
/* ------------------------------------------------------------------ */

function readUsageNumber(usage, key, required) {
  const value = usage[key]
  if (value === undefined || value === null) {
    if (required) throw new AdapterError('FORMAT_CHANGED', '平台用量字段缺失，未改动本地历史。')
    return 0
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const num = Number(value)
    if (Number.isSafeInteger(num)) return num
  }
  throw new AdapterError('FORMAT_CHANGED', '平台用量字段格式异常，未改动本地历史。')
}

function parseEnvelope(payload) {
  if (!isPlainObject(payload)) throw new AdapterError('FORMAT_CHANGED')
  if (payload.code === 40003) throw new AuthError()
  if (payload.code !== 0) throw new AdapterError('PLATFORM_ERROR', 'DeepSeek 平台返回了错误响应，未改动本地历史。')
  if (!isPlainObject(payload.data)) throw new AdapterError('FORMAT_CHANGED')
  if (payload.data.biz_code === 40003) throw new AuthError()
  if (payload.data.biz_code !== 0) {
    throw new AdapterError('PLATFORM_ERROR', 'DeepSeek 平台返回了错误响应，未改动本地历史。')
  }
  if (!isPlainObject(payload.data.biz_data)) throw new AdapterError('FORMAT_CHANGED')
  return payload.data.biz_data
}

/**
 * 解析 /api/v0/usage/by_api_key/amount 的严格单形态响应。
 * 规则：同一 (date, model, keyScope, kind) 只保留一次；小时桶先累加到日；
 * 缺字段、非法数值、过大桶粒度均抛出 AdapterError，由上层保留旧数据。
 */
export function parseAmountPayload(payload, options) {
  const { windowStart, windowEnd, tzOffsetSeconds, mapApiKey } = options
  const biz = parseEnvelope(payload)
  const bucket = biz.bucket
  if (bucket !== 3600 && bucket !== 86400) {
    throw new AdapterError('FORMAT_CHANGED', '平台返回的时间粒度无法换算为按日数据，未改动本地历史。')
  }
  if (!Array.isArray(biz.series)) throw new AdapterError('FORMAT_CHANGED')

  const facts = new Map()
  const requests = new Map()
  const keys = new Map()

  for (const series of biz.series) {
    if (!isPlainObject(series)) throw new AdapterError('FORMAT_CHANGED')
    const model = typeof series.model === 'string' ? series.model.trim() : ''
    if (!model || model.length > 160) throw new AdapterError('FORMAT_CHANGED')
    if (!isPlainObject(series.api_key)) throw new AdapterError('FORMAT_CHANGED')
    const meta = mapApiKey(series.api_key)
    if (!meta || typeof meta.keyScope !== 'string') throw new AdapterError('FORMAT_CHANGED')
    keys.set(meta.keyScope, meta)
    if (!Array.isArray(series.buckets)) throw new AdapterError('FORMAT_CHANGED')

    for (const bucketRow of series.buckets) {
      if (!isPlainObject(bucketRow)) throw new AdapterError('FORMAT_CHANGED')
      const time = bucketRow.time
      if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new AdapterError('FORMAT_CHANGED')
      const date = localDateKeyFromEpoch(time, tzOffsetSeconds)
      if (!validDateStr(date)) throw new AdapterError('FORMAT_CHANGED')
      if (date < windowStart || date > windowEnd) continue
      if (!isPlainObject(bucketRow.usage)) throw new AdapterError('FORMAT_CHANGED')
      const usage = bucketRow.usage
      const hit = readUsageNumber(usage, 'PROMPT_CACHE_HIT_TOKEN', true)
      const miss = readUsageNumber(usage, 'PROMPT_CACHE_MISS_TOKEN', true)
      const out = readUsageNumber(usage, 'RESPONSE_TOKEN', true)
      const req = readUsageNumber(usage, 'REQUEST', false)

      for (const [kind, value] of [['cacheHit', hit], ['cacheMiss', miss], ['output', out]]) {
        const id = `${date}\u0000${model}\u0000${meta.keyScope}\u0000${kind}`
        const prev = facts.get(id)
        if (prev) prev.v += value
        else facts.set(id, { d: date, m: model, a: meta.keyScope, k: kind, v: value })
      }
      const reqId = `${date}\u0000${model}\u0000${meta.keyScope}`
      const prevReq = requests.get(reqId)
      if (prevReq) prevReq.r += req
      else requests.set(reqId, { d: date, m: model, a: meta.keyScope, r: req })
    }
  }

  return { facts, requests, keys }
}

/**
 * 解析 /api/v0/usage/by_api_key/cost 的严格单形态响应。
 * 形态：biz_data.data = [{ currency, series: [{ api_key, model, buckets: [{ time, cost }] }] }]
 * 费用可包含带符号调整项；仅保留在当前窗口日期内的桶，同键以十进制精确相加。
 */
export function parseCostPayload(payload, options) {
  const { windowStart, windowEnd, tzOffsetSeconds, mapApiKey } = options
  const biz = parseEnvelope(payload)
  const bucket = biz.bucket
  if (bucket !== 3600 && bucket !== 86400) {
    throw new AdapterError('FORMAT_CHANGED', '平台返回的费用时间粒度无法换算为按日数据，未改动本地历史。')
  }
  if (!Array.isArray(biz.data)) throw new AdapterError('FORMAT_CHANGED')

  const costs = new Map()
  const keys = new Map()
  for (const group of biz.data) {
    if (!isPlainObject(group)) throw new AdapterError('FORMAT_CHANGED')
    const currency = typeof group.currency === 'string' ? group.currency.trim().toUpperCase() : ''
    if (!CURRENCY_RE.test(currency)) throw new AdapterError('FORMAT_CHANGED')
    const collectSeries = (seriesList) => {
      if (seriesList === undefined || seriesList === null) return
      if (!Array.isArray(seriesList)) throw new AdapterError('FORMAT_CHANGED')
      for (const series of seriesList) {
        if (!isPlainObject(series)) throw new AdapterError('FORMAT_CHANGED')
        const model = typeof series.model === 'string' ? series.model.trim() : ''
        if (!model || model.length > 160) throw new AdapterError('FORMAT_CHANGED')
        if (!isPlainObject(series.api_key)) throw new AdapterError('FORMAT_CHANGED')
        const meta = mapApiKey(series.api_key)
        if (!meta || typeof meta.keyScope !== 'string') throw new AdapterError('FORMAT_CHANGED')
        keys.set(meta.keyScope, meta)
        if (!Array.isArray(series.buckets)) throw new AdapterError('FORMAT_CHANGED')
        for (const bucketRow of series.buckets) {
          if (!isPlainObject(bucketRow)) throw new AdapterError('FORMAT_CHANGED')
          const time = bucketRow.time
          if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new AdapterError('FORMAT_CHANGED')
          const date = localDateKeyFromEpoch(time, tzOffsetSeconds)
          if (!validDateStr(date)) throw new AdapterError('FORMAT_CHANGED')
          if (date < windowStart || date > windowEnd) continue
          const amount = normalizeDecimalString(bucketRow.cost)
          if (amount === null) throw new AdapterError('FORMAT_CHANGED', '平台费用字段格式异常，未改动本地历史。')
          const id = `${date}\u0000${model}\u0000${meta.keyScope}\u0000${currency}`
          const prev = costs.get(id)
          if (prev) {
            const sum = addDecimalStrings(prev.v, amount)
            if (sum === null) throw new AdapterError('FORMAT_CHANGED')
            prev.v = sum
          } else {
            costs.set(id, { d: date, m: model, a: meta.keyScope, c: currency, v: amount })
          }
        }
      }
    }
    if (!Array.isArray(group.series)) throw new AdapterError('FORMAT_CHANGED')
    collectSeries(group.series)
    // 官方费用响应同时返回 series（Token 用量费用）与 function_series（函数调用费用）；
    // 两者同属该币种总花费，必须按同一日期 × 模型 × API Key × 币种键精确相加。
    if (group.function_series !== undefined && group.function_series !== null) {
      if (!Array.isArray(group.function_series)) throw new AdapterError('FORMAT_CHANGED')
      collectSeries(group.function_series)
    }
  }
  return { costs, keys }
}

/* ------------------------------------------------------------------ */
/* 快照结构                                                             */
/* ------------------------------------------------------------------ */

function emptySnapshot(accountKey, tzOffsetSeconds, nowMs) {
  return buildSnapshot({
    accountKey,
    tzOffsetSeconds,
    updatedAt: isoNow(nowMs),
    lastSuccessfulSyncAt: null,
    lastPartialSuccessAt: null,
    lastAttempt: null,
    coverageGaps: [],
    keys: [],
    facts: [],
    requests: [],
    costs: [],
  })
}

export function buildSnapshot(input) {
  const facts = [...input.facts].sort((a, b) => (
    a.d.localeCompare(b.d) || a.m.localeCompare(b.m) || a.a.localeCompare(b.a) || a.k.localeCompare(b.k)
  ))
  const requests = [...input.requests].sort((a, b) => (
    a.d.localeCompare(b.d) || a.m.localeCompare(b.m) || a.a.localeCompare(b.a)
  ))
  const costs = [...(input.costs ?? [])].sort((a, b) => (
    a.d.localeCompare(b.d) || a.m.localeCompare(b.m) || a.a.localeCompare(b.a) || a.c.localeCompare(b.c)
  ))
  const keys = [...input.keys].sort((a, b) => a.keyScope.localeCompare(b.keyScope))
  const dates = new Set()
  for (const f of facts) dates.add(f.d)
  for (const r of requests) dates.add(r.d)
  for (const c of costs) dates.add(c.d)
  const sortedDates = [...dates].sort()
  const gaps = [...(input.coverageGaps ?? [])]
    .map(gap => ({ start: gap.start, end: gap.end, code: gap.code }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.code.localeCompare(b.code))
  return {
    schemaVersion: SCHEMA_VERSION,
    accountKey: String(input.accountKey ?? ''),
    timezoneOffsetSeconds: input.tzOffsetSeconds,
    updatedAt: input.updatedAt,
    lastSuccessfulSyncAt: input.lastSuccessfulSyncAt ?? null,
    lastPartialSuccessAt: input.lastPartialSuccessAt ?? null,
    lastAttempt: input.lastAttempt ?? null,
    coverage: sortedDates.length ? { earliest: sortedDates[0], latest: sortedDates[sortedDates.length - 1] } : null,
    coverageGaps: gaps,
    keys,
    facts,
    requests,
    costs,
  }
}

function snapshotToMaps(snapshot) {
  const facts = new Map()
  for (const f of snapshot.facts) {
    facts.set(`${f.d}\u0000${f.m}\u0000${f.a}\u0000${f.k}`, { ...f })
  }
  const requests = new Map()
  for (const r of snapshot.requests) {
    requests.set(`${r.d}\u0000${r.m}\u0000${r.a}`, { ...r })
  }
  const costs = new Map()
  for (const c of snapshot.costs || []) {
    costs.set(`${c.d}\u0000${c.m}\u0000${c.a}\u0000${c.c}`, { ...c })
  }
  const keys = new Map()
  for (const k of snapshot.keys) keys.set(k.keyScope, { ...k })
  return { facts, requests, costs, keys }
}

export function countSnapshotRecords(snapshot) {
  return snapshot.facts.length + snapshot.requests.length + (snapshot.costs || []).length + snapshot.keys.length
}

export function validateSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) return 'snapshot 不是对象'
  if (snapshot.schemaVersion !== SCHEMA_VERSION) return 'schemaVersion 不匹配'
  if (typeof snapshot.accountKey !== 'string') return 'accountKey 缺失'
  if (!Number.isSafeInteger(snapshot.timezoneOffsetSeconds)) return 'timezoneOffsetSeconds 缺失'
  if (typeof snapshot.updatedAt !== 'string') return 'updatedAt 缺失'
  if (snapshot.lastSuccessfulSyncAt !== null && typeof snapshot.lastSuccessfulSyncAt !== 'string') return 'lastSuccessfulSyncAt 非法'
  if (snapshot.coverage !== null) {
    if (!isPlainObject(snapshot.coverage) || !validDateStr(snapshot.coverage.earliest) || !validDateStr(snapshot.coverage.latest)) {
      return 'coverage 非法'
    }
  }
  if (!Array.isArray(snapshot.keys) || snapshot.keys.length > MAX_KEY_META) return 'keys 非法'
  for (const key of snapshot.keys) {
    if (!isPlainObject(key) || typeof key.keyScope !== 'string' || !/^k_[0-9a-f]{16,64}$/.test(key.keyScope)) return 'key keyScope 非法'
    if (typeof key.label !== 'string' || typeof key.maskedHint !== 'string') return 'key 元数据非法'
    if (typeof key.firstSeenAt !== 'string' || typeof key.lastSeenAt !== 'string') return 'key 时间非法'
    if (key.statusNote !== 'active' && key.statusNote !== 'historical') return 'key 状态非法'
  }
  if (!Array.isArray(snapshot.facts) || snapshot.facts.length > MAX_FACTS) return 'facts 非法'
  for (const fact of snapshot.facts) {
    if (!isPlainObject(fact) || !validDateStr(fact.d) || typeof fact.m !== 'string' || !fact.m || fact.m.length > 160) return 'fact 日期/模型非法'
    if (typeof fact.a !== 'string' || !/^k_[0-9a-f]{16,64}$/.test(fact.a)) return 'fact keyScope 非法'
    if (!TOKEN_KINDS.includes(fact.k)) return 'fact kind 非法'
    if (!isSafeInteger(fact.v)) return 'fact 数值非法'
  }
  if (!Array.isArray(snapshot.requests) || snapshot.requests.length > MAX_REQUESTS) return 'requests 非法'
  for (const row of snapshot.requests) {
    if (!isPlainObject(row) || !validDateStr(row.d) || typeof row.m !== 'string' || !row.m || row.m.length > 160) return 'request 日期/模型非法'
    if (typeof row.a !== 'string' || !/^k_[0-9a-f]{16,64}$/.test(row.a)) return 'request keyScope 非法'
    if (!isSafeInteger(row.r)) return 'request 数值非法'
  }
  if (snapshot.costs !== undefined) {
    if (!Array.isArray(snapshot.costs) || snapshot.costs.length > MAX_COSTS) return 'costs 非法'
    for (const row of snapshot.costs) {
      if (!isPlainObject(row) || !validDateStr(row.d) || typeof row.m !== 'string' || !row.m || row.m.length > 160) return 'cost 日期/模型非法'
      if (typeof row.a !== 'string' || !/^k_[0-9a-f]{16,64}$/.test(row.a)) return 'cost keyScope 非法'
      if (typeof row.c !== 'string' || !CURRENCY_RE.test(row.c)) return 'cost 币种非法'
      if (typeof row.v !== 'string' || normalizeDecimalString(row.v) === null || normalizeDecimalString(row.v) !== row.v) return 'cost 金额非法'
    }
  }
  if (snapshot.lastPartialSuccessAt !== undefined && snapshot.lastPartialSuccessAt !== null && typeof snapshot.lastPartialSuccessAt !== 'string') {
    return 'lastPartialSuccessAt 非法'
  }
  if (snapshot.coverageGaps !== undefined) {
    if (!Array.isArray(snapshot.coverageGaps) || snapshot.coverageGaps.length > 1000) return 'coverageGaps 非法'
    for (const gap of snapshot.coverageGaps) {
      if (!isPlainObject(gap) || !validDateStr(gap.start) || !validDateStr(gap.end) || gap.start > gap.end) return 'coverageGap 日期非法'
      if (typeof gap.code !== 'string' || !gap.code || gap.code.length > 64) return 'coverageGap 状态非法'
    }
  }
  return null
}

export function publicSnapshot(snapshot) {
  const costs = snapshot.costs || []
  return {
    schemaVersion: snapshot.schemaVersion,
    updatedAt: snapshot.updatedAt,
    lastSuccessfulSyncAt: snapshot.lastSuccessfulSyncAt,
    lastPartialSuccessAt: snapshot.lastPartialSuccessAt ?? null,
    lastAttempt: snapshot.lastAttempt,
    timezoneOffsetSeconds: snapshot.timezoneOffsetSeconds,
    coverage: snapshot.coverage,
    coverageGaps: snapshot.coverageGaps || [],
    hasSynced: snapshot.lastSuccessfulSyncAt !== null
      || snapshot.facts.length > 0 || snapshot.requests.length > 0 || costs.length > 0,
    keys: snapshot.keys,
    facts: snapshot.facts,
    requests: snapshot.requests,
    costs,
  }
}

/* ------------------------------------------------------------------ */
/* 本地存储                                                             */
/* ------------------------------------------------------------------ */

async function readJsonFile(filePath) {
  let text
  try {
    text = await readFile(filePath, 'utf8')
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { missing: true }
    throw error
  }
  try {
    return { missing: false, text, value: JSON.parse(text) }
  } catch {
    return { missing: false, text, invalid: true }
  }
}

async function hasGenerationFiles(dir) {
  try {
    const names = await readdir(join(dir, 'snapshots'))
    return names.some(name => GEN_RE.test(name))
  } catch {
    return false
  }
}

function storageCorrupt(message, path) {
  return new StorageUnavailableError('DATA_CORRUPT', message, { kind: 'corrupt', path })
}

export async function readStore(dir, { isCustom = false } = {}) {
  const manifestPath = join(dir, 'manifest.json')
  const manifestFile = await readJsonFile(manifestPath)
  if (manifestFile.missing) {
    if (await hasGenerationFiles(dir)) {
      throw storageCorrupt('保存位置中的数据索引缺失，无法安全读取。', dir)
    }
    if (isCustom) {
      throw new StorageUnavailableError('DATA_MISSING', '保存位置中找不到插件的用量数据文件。', { kind: 'data_missing', path: dir })
    }
    return { empty: true, snapshot: null, manifest: null }
  }
  if (manifestFile.invalid || !isPlainObject(manifestFile.value)) {
    throw storageCorrupt('保存位置中的数据索引已损坏。', dir)
  }
  const manifest = manifestFile.value
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    throw new StorageUnavailableError('FORMAT_CHANGED', '本地数据格式版本不受支持，未做任何修改。', { kind: 'format', path: dir })
  }
  if (!isSafeInteger(manifest.generation, 1) || typeof manifest.snapshot !== 'string'
    || !/^snapshots\/gen-\d{6}\.json$/.test(manifest.snapshot) || typeof manifest.sha256 !== 'string'
    || !/^[0-9a-f]{64}$/.test(manifest.sha256) || !isSafeInteger(manifest.recordCount)) {
    throw storageCorrupt('保存位置中的数据索引字段不完整。', dir)
  }
  let snapshotText
  try {
    snapshotText = await readFile(join(dir, manifest.snapshot), 'utf8')
  } catch {
    throw storageCorrupt('保存位置中的快照文件缺失。', dir)
  }
  if (sha256Hex(snapshotText) !== manifest.sha256) {
    throw storageCorrupt('保存位置中的快照校验失败。', dir)
  }
  let snapshot
  try {
    snapshot = JSON.parse(snapshotText)
  } catch {
    throw storageCorrupt('保存位置中的快照无法解析。', dir)
  }
  const invalid = validateSnapshot(snapshot)
  if (invalid) throw storageCorrupt(`保存位置中的数据校验失败：${invalid}`, dir)
  if (countSnapshotRecords(snapshot) !== manifest.recordCount) {
    throw storageCorrupt('保存位置中的记录数量与数据索引不一致。', dir)
  }
  return { empty: false, snapshot, manifest }
}

async function cleanupOldGenerations(dir, keep = 3) {
  try {
    const names = (await readdir(join(dir, 'snapshots'))).filter(name => GEN_RE.test(name)).sort()
    const remove = names.slice(0, Math.max(0, names.length - keep))
    for (const name of remove) {
      await unlink(join(dir, 'snapshots', name)).catch(() => {})
    }
  } catch { /* 清理失败不影响当前数据 */ }
}

async function writeGeneration(dir, snapshot, generation, options = {}) {
  const snapshotText = `${JSON.stringify(snapshot, null, 2)}\n`
  const sha = sha256Hex(snapshotText)
  const snapshotName = `gen-${String(generation).padStart(6, '0')}.json`
  const snapshotRel = `snapshots/${snapshotName}`
  await atomicWriteFile(join(dir, snapshotRel), snapshotText, options)
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    generation,
    snapshot: snapshotRel,
    sha256: sha,
    recordCount: countSnapshotRecords(snapshot),
    updatedAt: snapshot.updatedAt,
  }
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
  await atomicWriteFile(join(dir, 'manifest.json'), manifestText, options)
  if (!options.keepAll) await cleanupOldGenerations(dir)
  return manifest
}

async function loadPreferencesFromDisk(dir) {
  const file = await readJsonFile(join(dir, 'preferences.json'))
  if (file.missing || file.invalid) return defaultPreferences()
  return sanitizePreferences(file.value)
}

export function deriveAccountKey(hmacKey, account) {
  return `a_${createHmac('sha256', hmacKey).update(`account:${account}`).digest('hex').slice(0, 24)}`
}

export function deriveKeyScope(hmacKey, accountKey, trackingId) {
  const stable = trackingId === null || trackingId === undefined || trackingId === ''
    ? '__untracked__'
    : `track:${trackingId}`
  return `k_${createHmac('sha256', hmacKey).update(`key:${accountKey}:${stable}`).digest('hex').slice(0, 24)}`
}

function mapApiKey(hmacKey, accountKey, apiKey) {
  const rawTracking = apiKey.tracking_id
  if (rawTracking !== null && rawTracking !== undefined && typeof rawTracking !== 'string') {
    throw new AdapterError('FORMAT_CHANGED')
  }
  const tracking = rawTracking === '' ? null : rawTracking
  const isUntracked = tracking === null
  // tracking_id 缺失时，优先用平台脱敏敏感串 / 名称做 HMAC 身份区分，避免多个
  // 未标注 Key 被合并；两者都没有时退回共享的「未标注 API」占位身份。
  let scopeIdentity = tracking
  if (isUntracked) {
    const sensitive = typeof apiKey.sensitive_id === 'string' ? apiKey.sensitive_id.trim() : ''
    const safeName = sanitizeLabel(apiKey.name)
    if (sensitive) scopeIdentity = `__untracked_sensitive__:${sensitive}`
    else if (safeName) scopeIdentity = `__untracked_name__:${safeName}`
  }
  const keyScope = deriveKeyScope(hmacKey, accountKey, scopeIdentity)
  const nowIso = new Date().toISOString()
  const label = sanitizeLabel(apiKey.name) || (isUntracked ? '未标注 API' : '未命名 API')
  const maskedHint = maskedHintFromSensitive(apiKey.sensitive_id)
  return {
    keyScope,
    label,
    maskedHint,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    statusNote: 'active',
  }
}

function buildPlatformHeaders(session) {
  const headers = {}
  if (isPlainObject(session.requestHeaders)) {
    for (const [key, value] of Object.entries(session.requestHeaders)) {
      if (typeof value === 'string') headers[key.toLowerCase()] = value
    }
  }
  headers.accept = 'application/json'
  headers['x-dsh-auth-token'] = session.token
  return headers
}

function validatePlatformOrigin(origin) {
  let url
  try {
    url = new URL(origin)
  } catch {
    throw new AuthError('AUTH_PROTOCOL', 'DeepSeek 账号地址无效，请重新登录后重试。')
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new AuthError('AUTH_PROTOCOL', 'DeepSeek 账号地址无效，请重新登录后重试。')
  }
  // 只允许官方开放平台 origin，绝不把平台会话凭据发往任意第三方主机。
  if (url.origin !== 'https://platform.deepseek.com') {
    throw new AuthError('AUTH_PROTOCOL', '当前账号地址不是受支持的 DeepSeek 开放平台地址，已停止同步。')
  }
  return url.origin
}

/* ------------------------------------------------------------------ */
/* 服务                                                                 */
/* ------------------------------------------------------------------ */

export class TokenStatisticsService {
  constructor(options = {}) {
    this.defaultRoot = options.dataRoot ?? defaultDataRoot()
    this.legacyRoot = options.legacyDataRoot !== undefined
      ? options.legacyDataRoot
      : (options.dataRoot === undefined ? defaultLegacyDataRoot() : null)
    if (this.legacyRoot && resolve(this.legacyRoot).toLowerCase() === resolve(this.defaultRoot).toLowerCase()) {
      this.legacyRoot = null
    }
    this.accountProvider = options.accountProvider ?? null
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.now = options.now ?? (() => Date.now())
    this.logger = options.logger ?? null
    this.startDate = options.startDate ?? null
    this.syncChunkDays = options.syncChunkDays ?? SYNC_CHUNK_DAYS
    this.requestTimeoutMs = options.requestTimeoutMs ?? WINDOW_TIMEOUT_MS
    this.retryBaseMs = options.retryBaseMs ?? 1200
    this.activeSync = null
    this.writeTail = Promise.resolve()
    this.secretCache = null
    this.secretPromise = null
    this.legacyImportPromise = null
  }

  withWriteLock(task) {
    const run = this.writeTail.then(task, task)
    this.writeTail = run.then(() => {}, () => {})
    return run
  }

  /**
   * 从 1.1.3–1.2.1 的 Windows 旧固定默认目录（D 盘）向标准用户数据目录做一次安全导入。
   * - 只在新目录没有数据、新目录和旧目录都没有保存位置指针时触发；
   * - 先复制到同盘暂存目录并校验有效，再原子改名，避免半截导入被当成有效数据；
   * - 只读取旧目录，不删除旧快照，旧版仍可回退使用；自定义保存位置不受影响。
   */
  async ensureLegacyDefaultImported() {
    if (!this.legacyRoot) return
    if (this.legacyImportPromise) return this.legacyImportPromise
    this.legacyImportPromise = (async () => {
      try {
        const newPointer = await readJsonFile(join(this.defaultRoot, 'pointer.json'))
        if (!newPointer.missing) return
        const legacyPointer = await readJsonFile(join(this.legacyRoot, 'pointer.json'))
        if (!legacyPointer.missing) return
        const legacyManifest = await readJsonFile(join(this.legacyRoot, 'manifest.json'))
        if (legacyManifest.missing) return
        if (legacyManifest.invalid) {
          throw new StorageUnavailableError('LEGACY_DATA_CORRUPT', '旧默认目录中的数据索引已损坏，未导入到新的默认保存位置，旧数据未被改动。', { kind: 'corrupt', path: this.legacyRoot })
        }
        const existing = await stat(this.defaultRoot).catch(() => null)
        if (existing) {
          if (!existing.isDirectory()) return
          const entries = await readdir(this.defaultRoot)
          if (entries.length > 0) return
        }
        let legacyStore
        try {
          legacyStore = await readStore(this.legacyRoot, { isCustom: false })
        } catch (error) {
          if (error instanceof StorageUnavailableError) {
            throw new StorageUnavailableError('LEGACY_DATA_CORRUPT', '旧默认保存位置中的数据校验失败，未导入到新的默认位置；旧数据未被改动。可重试、修复旧目录，或手动改用旧保存位置。', { kind: error.kind || 'corrupt', path: this.legacyRoot })
          }
          throw error
        }
        if (legacyStore.empty) return
        // Windows 上对已存在的盘符根（如 D:\）调用 mkdir(..., { recursive: true })
        // 会抛 EPERM；只在父目录确实不存在时才创建它。
        const parent = dirname(this.defaultRoot)
        let parentInfo = null
        try {
          parentInfo = await stat(parent)
        } catch (error) {
          if (errorCode(error) !== 'ENOENT') throw error
        }
        if (!parentInfo) await mkdir(parent, { recursive: true })
        else if (!parentInfo.isDirectory()) throw new Error('default data root parent is not a directory')
        const staging = `${this.defaultRoot}.import-${process.pid}-${randomToken(4)}`
        try {
          await cp(this.legacyRoot, staging, { recursive: true, force: false, errorOnExist: true })
          const check = await readStore(staging, { isCustom: false })
          if (check.empty || check.manifest.sha256 !== legacyStore.manifest.sha256) {
            throw new Error('legacy copy verification failed')
          }
          if (existing) await rmdir(this.defaultRoot)
          await rename(staging, this.defaultRoot)
        } catch (error) {
          await rm(staging, { recursive: true, force: true }).catch(() => {})
          throw new StorageUnavailableError('LEGACY_IMPORT_FAILED', '旧数据导入新的默认保存位置失败；旧数据保持不变，仍可改用旧目录或重试。', { kind: 'io', path: this.defaultRoot })
        }
      } finally {
        this.legacyImportPromise = null
      }
    })()
    return this.legacyImportPromise
  }

  async ensureSecret(dir = null) {
    if (this.secretCache) return this.secretCache
    if (this.secretPromise) return this.secretPromise
    this.secretPromise = (async () => {
      const primary = dir ?? this.defaultRoot
      const candidates = primary === this.defaultRoot ? [this.defaultRoot] : [primary, this.defaultRoot]
      for (const candidate of candidates) {
        const filePath = join(candidate, 'secrets.json')
        const file = await readJsonFile(filePath)
        if (file.missing) continue
        if (file.invalid || !isPlainObject(file.value) || file.value.schemaVersion !== 1 || typeof file.value.hmacKey !== 'string') {
          throw new StorageUnavailableError('SECRET_CORRUPT', '本机密钥文件已损坏，无法安全解析本地数据。', { kind: 'secret', path: candidate })
        }
        const key = Buffer.from(file.value.hmacKey, 'base64')
        if (key.length < 32) {
          throw new StorageUnavailableError('SECRET_CORRUPT', '本机密钥文件已损坏，无法安全解析本地数据。', { kind: 'secret', path: candidate })
        }
        this.secretCache = key
        return key
      }
      await mkdir(this.defaultRoot, { recursive: true })
      const filePath = join(this.defaultRoot, 'secrets.json')
      const key = randomBytes(32)
      const payload = { schemaVersion: 1, hmacKey: key.toString('base64') }
      await atomicWriteFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
      try { await chmod(filePath, 0o600) } catch { /* Windows 上忽略 */ }
      this.secretCache = key
      return key
    })().finally(() => { this.secretPromise = null })
    return this.secretPromise
  }

  async readSecretFileText(dir) {
    for (const candidate of dir === this.defaultRoot ? [this.defaultRoot] : [dir, this.defaultRoot]) {
      try {
        const text = await readFile(join(candidate, 'secrets.json'), 'utf8')
        const value = JSON.parse(text)
        if (isPlainObject(value) && value.schemaVersion === 1 && typeof value.hmacKey === 'string'
          && Buffer.from(value.hmacKey, 'base64').length >= 32) {
          return text.endsWith('\n') ? text : `${text}\n`
        }
      } catch { /* 尝试下一个候选 */ }
    }
    await this.ensureSecret(this.defaultRoot)
    const text = await readFile(join(this.defaultRoot, 'secrets.json'), 'utf8')
    return text.endsWith('\n') ? text : `${text}\n`
  }

  async readPointer() {
    let file = await readJsonFile(join(this.defaultRoot, 'pointer.json'))
    // 旧版可能把自定义保存位置指针写在旧的默认根；新根还没有配置时继续尊重它。
    if (file.missing && this.legacyRoot) file = await readJsonFile(join(this.legacyRoot, 'pointer.json'))
    if (file.missing) return { storageDir: null }
    if (file.invalid || !isPlainObject(file.value) || file.value.schemaVersion !== 1) {
      throw new StorageUnavailableError('STORAGE_POINTER_INVALID', '保存位置配置已损坏，请重新选择保存位置或恢复默认。', { kind: 'pointer', path: this.defaultRoot })
    }
    const dir = file.value.storageDir
    if (dir === null || dir === undefined) return { storageDir: null }
    if (typeof dir !== 'string' || !dir.trim() || !isAbsolute(dir) || dir.includes('\u0000')) {
      throw new StorageUnavailableError('STORAGE_POINTER_INVALID', '保存位置配置已损坏，请重新选择保存位置或恢复默认。', { kind: 'pointer', path: this.defaultRoot })
    }
    return { storageDir: dir }
  }

  async getStorageInfo() {
    await this.ensureLegacyDefaultImported()
    const pointer = await this.readPointer()
    if (!pointer.storageDir) {
      return { dir: this.defaultRoot, isCustom: false, mode: 'default' }
    }
    const dir = pointer.storageDir
    let info
    try {
      info = await stat(dir)
    } catch {
      throw new StorageUnavailableError('STORAGE_DIR_MISSING', '保存位置不可用：自定义文件夹不存在或无法访问。', { kind: 'dir_missing', path: dir })
    }
    if (!info.isDirectory()) {
      throw new StorageUnavailableError('STORAGE_DIR_MISSING', '保存位置不可用：配置的路径不是文件夹。', { kind: 'dir_missing', path: dir })
    }
    return { dir, isCustom: true, mode: 'custom' }
  }

  unavailableView(error, info, sync) {
    return {
      storage: {
        status: 'unavailable',
        kind: error.kind ?? 'io',
        code: error.code ?? 'STORAGE_UNAVAILABLE',
        message: error.message,
        mode: info?.mode ?? 'default',
        path: error.path ?? info?.dir ?? this.defaultRoot,
        defaultPath: this.defaultRoot,
      },
      snapshot: null,
      preferences: defaultPreferences(),
      sync: sync ?? this.getSyncState(),
    }
  }

  getSyncState() {
    if (!this.activeSync) {
      return { phase: 'idle', completed: 0, total: 0, startedAt: null, range: null, current: null, message: null }
    }
    return { ...this.activeSync.state }
  }

  async getView() {
    const sync = this.getSyncState()
    let info
    try {
      info = await this.getStorageInfo()
    } catch (error) {
      if (error instanceof StorageUnavailableError) return this.unavailableView(error, null, sync)
      throw error
    }
    try {
      const store = await readStore(info.dir, { isCustom: info.isCustom })
      const preferences = await loadPreferencesFromDisk(info.dir)
      return {
        storage: {
          status: 'ok',
          mode: info.mode,
          path: info.dir,
          defaultPath: this.defaultRoot,
        },
        snapshot: store.empty ? null : publicSnapshot(store.snapshot),
        preferences,
        sync,
      }
    } catch (error) {
      if (error instanceof StorageUnavailableError) return this.unavailableView(error, info, sync)
      const wrapped = new StorageUnavailableError('STORAGE_READ_FAILED', '读取本地数据失败，未显示任何数字。', {
        kind: 'io', path: info.dir,
      })
      return this.unavailableView(wrapped, info, sync)
    }
  }

  async savePreferences(input) {
    validatePreferencesInput(input)
    const info = await this.getStorageInfo()
    const sanitized = sanitizePreferences(input)
    await this.withWriteLock(async () => {
      await atomicWriteFile(join(info.dir, 'preferences.json'), `${JSON.stringify(sanitized, null, 2)}\n`)
    })
    return sanitized
  }

  async resetSelectionPreferences(dir) {
    const current = await loadPreferencesFromDisk(dir)
    const next = sanitizePreferences({
      ...current,
      timeRange: { mode: 'all' },
      models: { mode: 'all', selected: [] },
      apiKeys: { mode: 'all', selected: [] },
    })
    await atomicWriteFile(join(dir, 'preferences.json'), `${JSON.stringify(next, null, 2)}\n`)
  }

  async commitSnapshot(info, snapshot) {
    return this.withWriteLock(async () => {
      const current = await readStore(info.dir, { isCustom: info.isCustom })
      const generation = (current.manifest?.generation ?? 0) + 1
      return writeGeneration(info.dir, snapshot, generation)
    })
  }

  /* -------------------------- 同步 -------------------------- */

  sync() {
    if (this.activeSync) return this.activeSync.promise
    const controller = new AbortController()
    const state = {
      phase: 'running',
      completed: 0,
      total: 0,
      startedAt: isoNow(this.now()),
      range: null,
      current: null,
      message: null,
    }
    const active = { controller, state, cancelled: false, promise: null }
    active.promise = Promise.resolve()
      .then(() => this.runSync(active))
      .finally(() => {
        if (this.activeSync === active) this.activeSync = null
      })
    this.activeSync = active
    return active.promise
  }

  cancelSync() {
    if (!this.activeSync) return { cancelled: false }
    this.activeSync.cancelled = true
    this.activeSync.controller.abort()
    return { cancelled: true }
  }

  dispose() {
    if (this.activeSync) {
      this.activeSync.cancelled = true
      this.activeSync.controller.abort()
    }
  }

  async fetchWindowOnce(session, window, syncSignal, headers, endpointPath) {
    const url = new URL(endpointPath, `${validatePlatformOrigin(session.origin)}/`)
    url.searchParams.set('start', String(window.query.start))
    url.searchParams.set('end', String(window.query.end))
    url.searchParams.set('tz', String(window.query.tz))

    const timeoutController = new AbortController()
    const timer = setTimeout(() => timeoutController.abort(new DOMException('timeout', 'TimeoutError')), this.requestTimeoutMs)
    let signal
    try {
      signal = AbortSignal.any([syncSignal, timeoutController.signal])
    } catch {
      signal = timeoutController.signal
    }
    let response
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal,
      })
    } catch (error) {
      if (syncSignal?.aborted) throw new ServiceError('CANCELLED', '同步已取消')
      if (timeoutController.signal.aborted) {
        throw new ServiceError('TIMEOUT', '访问 DeepSeek 开放平台超时，请稍后重试。', { retryable: true })
      }
      throw new ServiceError('NETWORK', '网络连接失败，未改动本地历史。', { retryable: true })
    } finally {
      clearTimeout(timer)
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => {})
      throw new AuthError()
    }
    if (response.status === 429) {
      await response.body?.cancel().catch(() => {})
      const retryAfter = Number(response.headers?.get?.('retry-after'))
      const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : undefined
      throw new ServiceError('RATE_LIMITED', '平台限流，稍后重试。', { retryable: true, retryAfterMs })
    }
    if (response.status >= 500) {
      await response.body?.cancel().catch(() => {})
      throw new ServiceError(`HTTP_${response.status}`, 'DeepSeek 平台暂时不可用。', { retryable: true })
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new ServiceError(`HTTP_${response.status}`, 'DeepSeek 平台拒绝了本次请求。')
    }
    let buffer
    try {
      buffer = await response.arrayBuffer()
    } catch (error) {
      if (syncSignal?.aborted) throw new ServiceError('CANCELLED', '同步已取消')
      if (timeoutController.signal.aborted) {
        throw new ServiceError('TIMEOUT', '读取 DeepSeek 平台响应超时。', { retryable: true })
      }
      throw new ServiceError('NETWORK', '读取平台响应失败，未改动本地历史。', { retryable: true })
    }
    if (buffer.byteLength > MAX_RESPONSE_BYTES) {
      throw new AdapterError('RESPONSE_TOO_LARGE', '平台返回的数据量异常，未改动本地历史。')
    }
    let payload
    try {
      payload = JSON.parse(Buffer.from(buffer).toString('utf8'))
    } catch {
      throw new AdapterError('FORMAT_CHANGED', '平台返回的数据无法解析，未改动本地历史。')
    }
    return payload
  }

  async fetchWindowWithRetry(session, window, signal, headers, endpointPath) {
    let attempt = 0
    while (true) {
      try {
        const payload = await this.fetchWindowOnce(session, window, signal, headers, endpointPath)
        if (signal.aborted) throw new ServiceError('CANCELLED', '同步已取消')
        return payload
      } catch (error) {
        if (signal.aborted || error?.code === 'CANCELLED') {
          throw new ServiceError('CANCELLED', '同步已取消')
        }
        if (error?.retryable && attempt < MAX_SYNC_RETRIES) {
          const waitMs = error.retryAfterMs ?? this.retryBaseMs * (attempt + 1)
          attempt += 1
          await delay(waitMs, signal)
          continue
        }
        throw error
      }
    }
  }

  async finishWithoutSession(active, info, outcome, code, message) {
    const nowMs = this.now()
    const iso = isoNow(nowMs)
    const tzSec = -new Date(nowMs).getTimezoneOffset() * 60
    const current = await readStore(info.dir, { isCustom: info.isCustom })
    let maps
    if (current.empty) {
      maps = { facts: new Map(), requests: new Map(), costs: new Map(), keys: new Map() }
    } else {
      maps = snapshotToMaps(current.snapshot)
    }
    const snapshot = buildSnapshot({
      accountKey: current.empty ? '' : current.snapshot.accountKey,
      tzOffsetSeconds: current.empty ? tzSec : current.snapshot.timezoneOffsetSeconds,
      updatedAt: iso,
      lastSuccessfulSyncAt: current.empty ? null : current.snapshot.lastSuccessfulSyncAt,
      lastPartialSuccessAt: current.empty ? null : (current.snapshot.lastPartialSuccessAt ?? null),
      lastAttempt: {
        at: iso,
        outcome,
        code,
        message,
        failedWindows: 0,
        successfulWindows: 0,
        totalWindows: active.state.total,
      },
      coverageGaps: current.empty ? [] : (current.snapshot.coverageGaps ?? []),
      keys: [...maps.keys.values()],
      facts: [...maps.facts.values()],
      requests: [...maps.requests.values()],
      costs: [...maps.costs.values()],
    })
    await this.commitSnapshot(info, snapshot)
    active.state.phase = outcome
    active.state.message = message
    return {
      outcome,
      code,
      message,
      failedWindows: [],
      successfulWindows: 0,
      totalWindows: active.state.total,
      view: await this.getView(),
    }
  }

  async runSync(active) {
    const info = await this.getStorageInfo()
    const abortResult = async (message = '同步已取消') => {
      return this.finishWithoutSession(active, info, 'cancelled', 'CANCELLED', message)
    }

    if (active.cancelled || active.controller.signal.aborted) return abortResult()

    let session
    try {
      if (!this.accountProvider || typeof this.accountProvider.getPlatformSession !== 'function') {
        throw new AuthError('AUTH_UNAVAILABLE', '无法读取 DeepSeek 账号状态，请重新登录后重试。')
      }
      session = await this.accountProvider.getPlatformSession()
    } catch (error) {
      if (active.cancelled) return abortResult()
      return this.finishWithoutSession(
        active, info, 'auth', 'AUTH_UNAVAILABLE',
        error instanceof ServiceError ? error.message : '无法读取 DeepSeek 登录状态，请重新登录后重试。',
      )
    }
    if (active.cancelled) return abortResult()
    if (!session || typeof session.token !== 'string' || !session.token || typeof session.origin !== 'string' || !session.origin) {
      return this.finishWithoutSession(active, info, 'auth', 'SIGNED_OUT', '尚未登录 DeepSeek 账号，请登录后重试。')
    }

    let origin
    try {
      origin = validatePlatformOrigin(session.origin)
    } catch (error) {
      return this.finishWithoutSession(active, info, 'auth', error.code ?? 'AUTH_PROTOCOL', error.message)
    }

    const hmacKey = await this.ensureSecret(info.dir)
    const accountIdentity = session.userId !== null && session.userId !== undefined && session.userId !== ''
      ? String(session.userId)
      : origin
    const accountKey = deriveAccountKey(hmacKey, accountIdentity)
    const nowMs = this.now()
    const iso = isoNow(nowMs)
    const tzSec = -new Date(nowMs).getTimezoneOffset() * 60

    const current = await readStore(info.dir, { isCustom: info.isCustom })
    const previous = current.empty ? null : current.snapshot
    let existing = previous
    if (existing && existing.accountKey && existing.accountKey !== accountKey) {
      await this.resetSelectionPreferences(info.dir)
      existing = null
    } else if (existing && existing.accountKey === '') {
      await this.resetSelectionPreferences(info.dir)
      existing = null
    } else if (existing && existing.timezoneOffsetSeconds !== tzSec) {
      // 时区变化后旧日桶的归属不再一致：清空旧桶并从固定历史下界重新完整拉取。
      await this.resetSelectionPreferences(info.dir)
      existing = null
    }
    const maps = existing
      ? snapshotToMaps(existing)
      : { facts: new Map(), requests: new Map(), costs: new Map(), keys: new Map() }

    const windows = planSyncWindows(nowMs, tzSec, {
      minDate: this.startDate ?? HISTORY_START_DATE,
      chunkDays: this.syncChunkDays,
    })
    active.state.total = windows.length
    active.state.range = windows.length ? `${windows[0].startDate} 至 ${windows[windows.length - 1].endDate}` : null

    const headers = buildPlatformHeaders(session)
    const failures = []
    const gaps = []
    const seenKeys = new Set()
    let successfulWindows = 0
    const gapOf = (window, code) => ({ start: window.startDate, end: window.endDate, code })

    const mergeKeys = (keysMap) => {
      for (const [scope, meta] of keysMap) {
        seenKeys.add(scope)
        const old = maps.keys.get(scope)
        maps.keys.set(scope, {
          ...meta,
          label: old?.label === '未命名 API' && meta.label !== '未命名 API' ? meta.label : (meta.label || old?.label || '未命名 API'),
          firstSeenAt: old?.firstSeenAt ?? meta.firstSeenAt,
          lastSeenAt: meta.lastSeenAt,
          statusNote: 'active',
        })
      }
    }

    for (let index = 0; index < windows.length; index += 1) {
      const window = windows[index]
      if (active.cancelled || active.controller.signal.aborted) {
        for (let remaining = index; remaining < windows.length; remaining += 1) {
          gaps.push(gapOf(windows[remaining], 'CANCELLED'))
        }
        break
      }
      active.state.current = `${window.startDate} 至 ${window.endDate}`
      try {
        const amountPayload = await this.fetchWindowWithRetry(
          session, window, active.controller.signal, headers, '/api/v0/usage/by_api_key/amount',
        )
        const costPayload = await this.fetchWindowWithRetry(
          session, window, active.controller.signal, headers, '/api/v0/usage/by_api_key/cost',
        )
        const parsed = parseAmountPayload(amountPayload, {
          windowStart: window.startDate,
          windowEnd: window.endDate,
          tzOffsetSeconds: tzSec,
          mapApiKey: apiKey => mapApiKey(hmacKey, accountKey, apiKey),
        })
        const parsedCosts = parseCostPayload(costPayload, {
          windowStart: window.startDate,
          windowEnd: window.endDate,
          tzOffsetSeconds: tzSec,
          mapApiKey: apiKey => mapApiKey(hmacKey, accountKey, apiKey),
        })

        // 成功窗口按“整窗替换”更新：官方在该窗内删除/纠正而未再返回的旧条目不会残留。
        const inWindow = row => row.d >= window.startDate && row.d <= window.endDate
        for (const [id, row] of maps.facts) {
          if (inWindow(row)) maps.facts.delete(id)
        }
        for (const [id, row] of maps.requests) {
          if (inWindow(row)) maps.requests.delete(id)
        }
        for (const [id, row] of maps.costs) {
          if (inWindow(row)) maps.costs.delete(id)
        }
        for (const [id, fact] of parsed.facts) maps.facts.set(id, fact)
        for (const [id, request] of parsed.requests) maps.requests.set(id, request)
        for (const [id, cost] of parsedCosts.costs) maps.costs.set(id, cost)
        mergeKeys(parsed.keys)
        mergeKeys(parsedCosts.keys)
        successfulWindows += 1
      } catch (error) {
        const wasCancelled = active.cancelled || active.controller.signal.aborted || error?.code === 'CANCELLED'
        if (wasCancelled) {
          gaps.push(gapOf(window, 'CANCELLED'))
          for (let remaining = index + 1; remaining < windows.length; remaining += 1) {
            gaps.push(gapOf(windows[remaining], 'CANCELLED'))
          }
          break
        }
        if (error instanceof AuthError) {
          failures.push({ range: `${window.startDate} 至 ${window.endDate}`, code: error.code, auth: true })
          gaps.push(gapOf(window, error.code))
          for (let remaining = index + 1; remaining < windows.length; remaining += 1) {
            gaps.push(gapOf(windows[remaining], 'AUTH_BLOCKED'))
          }
          break
        }
        const failureCode = error instanceof ServiceError ? error.code : 'SYNC_FAILED'
        failures.push({ range: `${window.startDate} 至 ${window.endDate}`, code: failureCode })
        gaps.push(gapOf(window, failureCode))
        this.logger?.warn?.('[token-statistics] sync window failed', { code: failureCode })
      }
      active.state.completed += 1
    }

    const authFailed = failures.some(item => item.auth)
    let outcome = 'ok'
    let code = 'OK'
    let message = ''
    if (active.cancelled) {
      outcome = 'cancelled'
      code = 'CANCELLED'
      message = '同步已取消，已保留此前成功同步的数据。'
    } else if (authFailed) {
      const authFailure = failures.find(item => item.auth)
      outcome = 'auth'
      code = authFailure?.code ?? 'AUTH_EXPIRED'
      message = code === 'AUTH_PROTOCOL'
        ? '当前账号地址无法用于 DeepSeek 开放平台用量同步，已停止。'
        : 'DeepSeek 登录已失效，请重新登录后重试。'
    } else if (failures.length > 0 && successfulWindows > 0) {
      outcome = 'partial'
      code = 'PARTIAL_FAILURE'
      message = `有 ${failures.length} 个时间段同步失败，已保留这些时段的旧数据与本次成功分段。`
    } else if (failures.length > 0) {
      outcome = 'error'
      code = failures[0]?.code ?? 'SYNC_FAILED'
      message = '本次同步失败，当前显示上次成功同步的数据。'
    }

    if (outcome === 'ok') {
      for (const key of maps.keys.values()) {
        if (!seenKeys.has(key.keyScope)) key.statusNote = 'historical'
        else key.statusNote = 'active'
      }
    }

    const lastSuccessfulSyncAt = outcome === 'ok' ? iso : (existing?.lastSuccessfulSyncAt ?? null)
    const lastPartialSuccessAt = outcome === 'ok'
      ? null
      : (successfulWindows > 0 ? iso : (existing?.lastPartialSuccessAt ?? null))
    const lastAttempt = {
      at: iso,
      outcome,
      code,
      message,
      failedWindows: failures.length,
      successfulWindows,
      totalWindows: windows.length,
    }
    const snapshot = buildSnapshot({
      accountKey,
      tzOffsetSeconds: tzSec,
      updatedAt: iso,
      lastSuccessfulSyncAt,
      lastPartialSuccessAt,
      lastAttempt,
      coverageGaps: outcome === 'ok' ? [] : gaps,
      keys: [...maps.keys.values()],
      facts: [...maps.facts.values()],
      requests: [...maps.requests.values()],
      costs: [...maps.costs.values()],
    })
    await this.commitSnapshot(info, snapshot)

    active.state.phase = outcome
    active.state.message = message
    active.state.current = null
    return {
      outcome,
      code,
      message,
      failedWindows: failures.map(item => ({ range: item.range, code: item.code })),
      successfulWindows,
      totalWindows: windows.length,
      view: await this.getView(),
    }
  }

  /* -------------------------- 保存位置 -------------------------- */

  async inspectCandidateStorage(rawPath) {
    if (typeof rawPath !== 'string') {
      return { status: 'missing', valid: false, message: '请输入本机文件夹的完整路径。' }
    }
    const input = rawPath.trim().replace(/^"(.*)"$/, '$1')
    if (!input || !isAbsolute(input) || input.includes('\u0000')) {
      return { status: 'invalid', valid: false, message: '请输入本机文件夹的完整绝对路径。' }
    }
    let dir
    try {
      dir = await realpath(input)
    } catch {
      return { status: 'missing', valid: false, path: input, message: '目标文件夹不存在。' }
    }
    let dirStat
    try {
      dirStat = await stat(dir)
    } catch {
      return { status: 'missing', valid: false, path: input, message: '目标文件夹无法访问。' }
    }
    if (!dirStat.isDirectory()) {
      return { status: 'invalid', valid: false, path: dir, message: '目标路径不是文件夹。' }
    }
    const probe = join(dir, `.dsh-token-statistics-write-test-${process.pid}-${randomToken(4)}`)
    try {
      await writeFile(probe, 'probe', { flag: 'wx' })
      await unlink(probe)
    } catch {
      return { status: 'inaccessible', valid: false, path: dir, message: '目标文件夹当前不可写。' }
    }
    const manifestExists = await readJsonFile(join(dir, 'manifest.json')).then(file => !file.missing).catch(() => false)
    if (manifestExists) {
      try {
        const store = await readStore(dir, { isCustom: true })
        const recordCount = store.manifest?.recordCount ?? 0
        if (recordCount > 0) {
          return {
            status: 'has_data',
            valid: true,
            path: dir,
            message: '该位置已有插件用量数据。',
            summary: {
              recordCount,
              facts: store.snapshot.facts.length,
              costCount: (store.snapshot.costs || []).length,
              keys: store.snapshot.keys.length,
              updatedAt: store.snapshot.updatedAt,
              lastSuccessfulSyncAt: store.snapshot.lastSuccessfulSyncAt,
            },
          }
        }
        return { status: 'empty', valid: true, path: dir, message: '目标文件夹可用。' }
      } catch (error) {
        return {
          status: 'incompatible',
          valid: false,
          path: dir,
          message: error instanceof StorageUnavailableError ? error.message : '目标位置已有无法识别的插件数据。',
        }
      }
    }
    if (await hasGenerationFiles(dir)) {
      return {
        status: 'incompatible',
        valid: false,
        path: dir,
        message: '目标位置存在不完整的插件快照文件，未做任何修改。',
      }
    }
    let entries
    try {
      entries = await readdir(dir)
    } catch {
      return { status: 'inaccessible', valid: false, path: dir, message: '目标文件夹无法读取。' }
    }
    if (entries.length > 0) {
      return {
        status: 'not_empty',
        valid: false,
        path: dir,
        message: '目标文件夹不是空文件夹。为避免覆盖现有文件，请选择空文件夹或已有插件数据的文件夹。',
      }
    }
    return { status: 'available', valid: true, path: dir, message: '目标文件夹为空，可以迁移当前数据到该位置。' }
  }

  async validateStorage(rawPath) {
    return this.inspectCandidateStorage(rawPath)
  }

  async writePointer(storageDir) {
    await mkdir(this.defaultRoot, { recursive: true })
    const payload = { schemaVersion: 1, storageDir, updatedAt: isoNow(this.now()) }
    await atomicWriteFile(join(this.defaultRoot, 'pointer.json'), `${JSON.stringify(payload, null, 2)}\n`)
  }

  async migrateStorage({ path: rawPath, mode = 'auto' } = {}) {
    if (this.activeSync) {
      throw new ServiceError('SYNC_RUNNING', '正在同步，请等待同步完成或先取消同步，再切换保存位置。')
    }
    const inspection = await this.inspectCandidateStorage(rawPath)
    if (!inspection.valid) {
      const code = inspection.status === 'missing' ? 'DIR_MISSING'
        : inspection.status === 'inaccessible' ? 'DIR_INACCESSIBLE'
          : inspection.status === 'incompatible' ? 'INCOMPATIBLE'
            : inspection.status === 'not_empty' ? 'DIR_NOT_EMPTY' : 'INVALID_PATH'
      throw new ServiceError(code, inspection.message, { status: inspection.status })
    }
    const target = inspection.path
    const sameAsDefault = resolve(target).toLowerCase() === resolve(this.defaultRoot).toLowerCase()
    const pointerValue = sameAsDefault ? null : target

    if (inspection.status === 'has_data') {
      if (mode !== 'use') {
        return {
          status: 'needs_confirm',
          target: { path: target, summary: inspection.summary },
          message: '目标位置已有有效数据。请选择使用该位置的数据，或取消。',
        }
      }
      return this.withWriteLock(async () => {
        await this.writePointer(pointerValue)
        return { status: 'switched', view: await this.getView() }
      })
    }

    const sourceInfo = await this.getStorageInfo()
    const targetWasEmptyDir = inspection.status === 'available'
    const cleanupEmptyTarget = async () => {
      if (!targetWasEmptyDir) return
      await rm(join(target, 'snapshots'), { recursive: true, force: true }).catch(() => {})
      for (const name of ['manifest.json', 'preferences.json', 'secrets.json']) {
        await unlink(join(target, name)).catch(() => {})
      }
    }
    return this.withWriteLock(async () => {
      try {
        const sourceStore = await readStore(sourceInfo.dir, { isCustom: sourceInfo.isCustom })
        const prefs = await loadPreferencesFromDisk(sourceInfo.dir)
        const secretText = await this.readSecretFileText(sourceInfo.dir)
        const targetStore = inspection.status === 'empty'
          ? await readStore(target, { isCustom: true })
          : { empty: true, snapshot: null, manifest: null }
        const baseGeneration = targetStore.manifest?.generation ?? 0
        const snapshot = sourceStore.empty
          ? emptySnapshot('', -new Date(this.now()).getTimezoneOffset() * 60, this.now())
          : sourceStore.snapshot
        const generation = baseGeneration + 1
        const written = await writeGeneration(target, snapshot, generation, { keepAll: true })

        let verify
        try {
          verify = await readStore(target, { isCustom: true })
        } catch (error) {
          throw new ServiceError('VERIFY_FAILED', '迁移后的数据校验失败，原保存位置保持不变。', { cause: error })
        }
        if (verify.empty || verify.manifest.sha256 !== written.sha256
          || verify.manifest.recordCount !== countSnapshotRecords(snapshot)
          || verify.snapshot.facts.length !== snapshot.facts.length
          || (verify.snapshot.costs || []).length !== (snapshot.costs || []).length) {
          throw new ServiceError('VERIFY_FAILED', '迁移后的数据校验失败，原保存位置保持不变。')
        }
        await atomicWriteFile(join(target, 'secrets.json'), secretText, { mode: 0o600 })
        try { await chmod(join(target, 'secrets.json'), 0o600) } catch { /* Windows 上忽略 */ }
        await atomicWriteFile(join(target, 'preferences.json'), `${JSON.stringify(prefs, null, 2)}\n`)
        try {
          await this.writePointer(pointerValue)
        } catch (error) {
          throw new ServiceError('POINTER_WRITE_FAILED', '写入保存位置配置失败，原保存位置保持不变。', { cause: error })
        }
        return {
          status: 'migrated',
          verified: {
            recordCount: written.recordCount,
            hash: written.sha256,
            generation: written.generation,
          },
          view: await this.getView(),
        }
      } catch (error) {
        await cleanupEmptyTarget()
        throw error
      }
    })
  }

  async restoreDefault() {
    if (this.activeSync) {
      throw new ServiceError('SYNC_RUNNING', '正在同步，请等待同步完成或先取消同步，再恢复默认保存位置。')
    }
    return this.withWriteLock(async () => {
      await this.writePointer(null)
      return { status: 'restored', view: await this.getView() }
    })
  }
}

/* ------------------------------------------------------------------ */
/* 供测试/复用的小工具                                                   */
/* ------------------------------------------------------------------ */

export const __internals = {
  emptySnapshot,
  writeGeneration,
  loadPreferencesFromDisk,
  buildPlatformHeaders,
  mapApiKey,
}
