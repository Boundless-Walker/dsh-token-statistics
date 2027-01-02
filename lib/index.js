/**
 * DSH NEXT Host 入口。
 * 只负责挂载同源路由；真正的同步、解析与持久化都在 core.js。
 */
import { isAbsolute } from 'node:path'
import { ServiceError, TokenStatisticsService } from './core.js'

export const name = 'token-statistics'
// 只把 connection 作为加载依赖；deepseekAccount 在每次同步时按需读取，
// 账号服务暂不可用时插件本身仍可加载并诚实显示“无法读取账号状态”。
export const inject = ['connection']

const PREFIX = '/api/token-statistics'
const MAX_BODY_BYTES = 64 * 1024

function jsonResponse(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function ok(data) {
  return jsonResponse({ ok: true, data })
}

function fail(error) {
  if (error instanceof ServiceError) {
    const status = error.code === 'SYNC_RUNNING' ? 409 : 400
    return jsonResponse({ ok: false, error: { code: error.code, message: error.message } }, status)
  }
  const safeCode = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'INTERNAL'
  return jsonResponse({ ok: false, error: { code: safeCode, message: '插件服务暂时不可用，请稍后重试。' } }, 500)
}

async function readJsonBody(request) {
  if (!request || typeof request.text !== 'function') return {}
  const text = await request.text()
  if (!text || !text.trim()) return {}
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    throw new ServiceError('INVALID_REQUEST', '请求内容过大。')
  }
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    throw new ServiceError('INVALID_REQUEST', '请求内容不是有效的 JSON。')
  }
}

async function handle(work) {
  try {
    return ok(await work())
  } catch (error) {
    if (!(error instanceof ServiceError)) {
      console.warn('[token-statistics] request failed', { code: typeof error?.code === 'string' ? error.code : 'INTERNAL' })
    }
    return fail(error)
  }
}

export function apply(ctx, config = {}) {
  ctx.inject(['connection'], (inner) => {
    const accountProvider = {
      getPlatformSession: () => {
        let account
        try {
          account = inner.get('deepseekAccount') ?? inner.deepseekAccount
        } catch {
          account = undefined
        }
        return account?.getPlatformSession?.()
      },
    }
    const configuredDataRoot = typeof config?.dataDir === 'string' ? config.dataDir.trim() : ''
    const dataRoot = configuredDataRoot && isAbsolute(configuredDataRoot) && !configuredDataRoot.includes('\u0000')
      ? configuredDataRoot
      : undefined
    const service = new TokenStatisticsService({ accountProvider, dataRoot })
    try {
      inner.effect(() => () => service.dispose(), 'token-statistics: service')
    } catch { /* 旧版 Host 没有 effect 时仍可通过插件卸载释放路由 */ }

    const register = (path, methods, fetch) => {
      inner.connection.fetch.register({
        path: `${PREFIX}${path}`,
        methods,
        requestBody: 'buffered',
        fetch,
      })
    }

    register('/snapshot', ['GET'], async () => handle(() => service.getView()))
    // 兼容旧骨架里的 /state 路径；新客户端统一走 /snapshot。
    register('/state', ['GET'], async () => handle(() => service.getView()))

    register('/sync', ['POST'], async () => handle(async () => service.sync()))
    register('/sync/cancel', ['POST'], async () => handle(async () => service.cancelSync()))

    register('/preferences', ['POST'], async (request) => handle(async () => {
      const body = await readJsonBody(request)
      return service.savePreferences(body)
    }))

    register('/storage/validate', ['POST'], async (request) => handle(async () => {
      const body = await readJsonBody(request)
      return service.validateStorage(body.path)
    }))

    register('/storage/migrate', ['POST'], async (request) => handle(async () => {
      const body = await readJsonBody(request)
      return service.migrateStorage({ path: body.path, mode: body.mode })
    }))

    register('/storage/restore-default', ['POST'], async () => handle(async () => service.restoreDefault()))
  })
}
