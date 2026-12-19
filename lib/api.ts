import { Capacitor, CapacitorHttp } from '@capacitor/core'

export class ApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const TOKEN_KEY = 'healix:token'
const API_BASE_OVERRIDE_KEY = 'healix:apiBaseUrl'
const PROBED_NATIVE_API_BASE_KEY = 'healix:probedNativeApiBase'
const DEFAULT_NATIVE_API_BASE = 'http://10.0.2.2:4000'

let resolvingNativeBasePromise: Promise<string> | null = null

function cleanBaseUrl(url?: string | null): string {
  return (url || '').trim().replace(/\/+$/, '')
}

function isLocalBrowserHost(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.')
  )
}

function isPrivateOrEmulatorUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
    url,
  )
}

export function getNativeApiCandidateUrls(): string[] {
  const candidates: string[] = []
  const pushUnique = (raw?: string | null) => {
    const cleaned = cleanBaseUrl(raw)
    if (cleaned && /^https?:\/\//i.test(cleaned) && !candidates.includes(cleaned)) {
      candidates.push(cleaned)
    }
  }

  if (typeof window !== 'undefined') {
    try {
      pushUnique(localStorage.getItem(API_BASE_OVERRIDE_KEY))
      pushUnique(sessionStorage.getItem(PROBED_NATIVE_API_BASE_KEY))
    } catch {
      // ignore storage errors
    }
  }

  const envBase = cleanBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL)
  const lanBase = cleanBaseUrl(process.env.NEXT_PUBLIC_LAN_API_BASE_URL)

  // Prefer non-emulator explicit/LAN targets for physical phones before falling back to emulator bridge
  if (envBase && !/^https?:\/\/10\.0\.2\.2(?::|\/|$)/i.test(envBase)) {
    pushUnique(envBase)
  }
  pushUnique(lanBase)
  pushUnique(envBase)
  pushUnique(DEFAULT_NATIVE_API_BASE)

  return candidates
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null, remember = true): void {
  if (typeof window === 'undefined') return
  localStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(TOKEN_KEY)
  if (token) {
    ;(remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token)
  }
}

export function isNativeMobile(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function getConfiguredApiBaseUrl(): string {
  const envBase = cleanBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL)
  const lanBase = cleanBaseUrl(process.env.NEXT_PUBLIC_LAN_API_BASE_URL)

  if (!isNativeMobile()) {
    if (typeof window !== 'undefined') {
      try {
        const saved = cleanBaseUrl(localStorage.getItem(API_BASE_OVERRIDE_KEY))
        if (saved && /^https?:\/\//i.test(saved)) return saved
      } catch {
        // ignore storage errors
      }
    }
    // Web running on localhost/LAN should always use same-origin /api/* rewrites to port 4000
    // unless a non-local remote production API base is explicitly configured.
    if (envBase && (!isLocalBrowserHost() || !isPrivateOrEmulatorUrl(envBase))) {
      return envBase
    }
    return ''
  }

  if (typeof window !== 'undefined') {
    try {
      const probed = cleanBaseUrl(sessionStorage.getItem(PROBED_NATIVE_API_BASE_KEY))
      if (probed && /^https?:\/\//i.test(probed)) return probed
    } catch {
      // ignore storage errors
    }
    try {
      const saved = cleanBaseUrl(localStorage.getItem(API_BASE_OVERRIDE_KEY))
      if (saved && /^https?:\/\//i.test(saved)) return saved
    } catch {
      // ignore storage errors
    }
  }

  if (envBase && !/^https?:\/\/10\.0\.2\.2(?::|\/|$)/i.test(envBase)) {
    return envBase
  }
  if (lanBase) return lanBase
  if (envBase) return envBase
  return DEFAULT_NATIVE_API_BASE
}

async function probeHealthDetails(
  baseUrl: string,
  timeoutMs = 2500,
): Promise<{ ok: boolean; dbConnected?: boolean; error?: string }> {
  const target = `${baseUrl}/api/health`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(target, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      return { ok: false, error: `Server responded with ${res.status}` }
    }
    return {
      ok: Boolean(data?.ok ?? true),
      dbConnected: Boolean(data?.dbConnected),
    }
  } catch (err) {
    if (isNativeMobile()) {
      try {
        const nativeRes = await CapacitorHttp.get({
          url: target,
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        })
        if (nativeRes.status >= 200 && nativeRes.status < 300) {
          const data = typeof nativeRes.data === 'string' ? JSON.parse(nativeRes.data || '{}') : nativeRes.data
          return {
            ok: Boolean(data?.ok ?? true),
            dbConnected: Boolean(data?.dbConnected),
          }
        }
        return { ok: false, error: `Server responded with ${nativeRes.status}` }
      } catch {
        // ignore native fallback error and return original error below
      }
    }
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? `Timed out reaching ${target}`
          : `Could not connect to ${target}`,
    }
  } finally {
    clearTimeout(timer)
  }
}

async function probeHealthEndpoint(baseUrl: string, timeoutMs = 2500): Promise<boolean> {
  const res = await probeHealthDetails(baseUrl, timeoutMs)
  return res.ok
}

export async function ensureNativeApiBaseResolved(options: { force?: boolean } = {}): Promise<string> {
  if (!isNativeMobile()) return getConfiguredApiBaseUrl()

  if (!options.force && typeof window !== 'undefined') {
    try {
      const cached = cleanBaseUrl(sessionStorage.getItem(PROBED_NATIVE_API_BASE_KEY))
      if (cached) return cached
    } catch {
      // ignore
    }
  }

  if (resolvingNativeBasePromise) return resolvingNativeBasePromise

  resolvingNativeBasePromise = (async () => {
    const candidates = getNativeApiCandidateUrls()
    const results = await Promise.all(
      candidates.map(async (candidate) => ({
        candidate,
        ok: await probeHealthEndpoint(candidate, 3000),
      })),
    )
    const winner = results.find((r) => r.ok)?.candidate
    if (winner && typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(PROBED_NATIVE_API_BASE_KEY, winner)
        const saved = cleanBaseUrl(localStorage.getItem(API_BASE_OVERRIDE_KEY))
        const savedOk = results.find((r) => r.candidate === saved)?.ok
        if (saved && !savedOk && isPrivateOrEmulatorUrl(saved)) {
          localStorage.removeItem(API_BASE_OVERRIDE_KEY)
        }
      } catch {
        // ignore storage errors
      }
      return winner
    }
    return getConfiguredApiBaseUrl()
  })().finally(() => {
    resolvingNativeBasePromise = null
  })

  return resolvingNativeBasePromise
}

if (typeof window !== 'undefined' && isNativeMobile()) {
  void ensureNativeApiBaseResolved()
}

export function setConfiguredApiBaseUrl(url: string | null): string {
  const cleaned = (url || '').trim().replace(/\/+$/, '')
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(PROBED_NATIVE_API_BASE_KEY)
      if (!cleaned) {
        localStorage.removeItem(API_BASE_OVERRIDE_KEY)
      } else {
        const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`
        localStorage.setItem(API_BASE_OVERRIDE_KEY, normalized.replace(/\/+$/, ''))
        return normalized.replace(/\/+$/, '')
      }
    } catch {
      // ignore storage errors
    }
  }
  return getConfiguredApiBaseUrl()
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const base = getConfiguredApiBaseUrl()
  if (base) {
    return `${base}${normalizedPath}`
  }
  return normalizedPath
}

export async function testBackendConnection(overrideBase?: string): Promise<{
  ok: boolean
  url: string
  dbConnected?: boolean
  error?: string
}> {
  const cleaned = (overrideBase ?? '').trim().replace(/\/+$/, '')
  let base = cleaned
    ? /^https?:\/\//i.test(cleaned)
      ? cleaned
      : `https://${cleaned}`
    : getConfiguredApiBaseUrl()

  if (!cleaned && isNativeMobile()) {
    base = await ensureNativeApiBaseResolved({ force: true })
  }

  if (base) {
    const details = await probeHealthDetails(base, 8000)
    return {
      ok: details.ok,
      url: base,
      dbConnected: details.dbConnected,
      ...(details.error ? { error: details.error } : {}),
    }
  }

  const target = '/api/health'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(target, { cache: 'no-store', signal: controller.signal })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return { ok: false, url: window.location.origin, error: `Server responded with ${res.status}` }
    }
    return {
      ok: Boolean(data?.ok ?? true),
      url: typeof window !== 'undefined' ? window.location.origin : '',
      dbConnected: Boolean(data?.dbConnected),
    }
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Timed out reaching ${target}`
        : `Could not connect to ${target}`
    return { ok: false, url: '', error: msg }
  } finally {
    clearTimeout(timer)
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { json?: unknown; timeoutMs?: number; authToken?: string | null } = {},
): Promise<T> {
  const { json, headers, timeoutMs = 20000, authToken, ...rest } = options
  const token = authToken === undefined ? getStoredToken() : authToken
  const finalHeaders = new Headers(headers)

  if (token && !finalHeaders.has('Authorization')) {
    finalHeaders.set('Authorization', `Bearer ${token}`)
  }
  if (json !== undefined && !finalHeaders.has('Content-Type')) {
    finalHeaders.set('Content-Type', 'application/json')
  }

  const sendRequest = async (overrideBase?: string): Promise<Response> => {
    const resolvedTarget =
      overrideBase && !/^https?:\/\//i.test(path)
        ? `${overrideBase}${path.startsWith('/') ? path : `/${path}`}`
        : resolveApiUrl(path)
    const controller = new AbortController()
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null
    const onExternalAbort = () => controller.abort()
    rest.signal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      return await fetch(resolvedTarget, {
        ...rest,
        cache: rest.cache ?? 'no-store',
        credentials: 'include',
        signal: controller.signal,
        headers: finalHeaders,
        body: json !== undefined ? JSON.stringify(json) : rest.body,
      })
    } finally {
      if (timer) clearTimeout(timer)
      rest.signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  const sendViaNativeHttp = async (targetBase?: string): Promise<T> => {
    const resolvedTarget =
      targetBase && !/^https?:\/\//i.test(path)
        ? `${targetBase}${path.startsWith('/') ? path : `/${path}`}`
        : resolveApiUrl(path)
    const headerRecord: Record<string, string> = {}
    finalHeaders.forEach((value, key) => {
      headerRecord[key] = value
    })
    const method = (rest.method || 'GET').toUpperCase()
    const payload =
      json !== undefined
        ? json
        : typeof rest.body === 'string'
          ? (() => {
              try {
                return JSON.parse(rest.body)
              } catch {
                return rest.body
              }
            })()
          : undefined

    const nativeRes = await CapacitorHttp.request({
      url: resolvedTarget,
      method,
      headers: headerRecord,
      ...(payload !== undefined ? { data: payload } : {}),
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    })

    const parsedData =
      typeof nativeRes.data === 'string'
        ? (() => {
            try {
              return JSON.parse(nativeRes.data)
            } catch {
              return null
            }
          })()
        : nativeRes.data ?? null

    if (nativeRes.status < 200 || nativeRes.status >= 300) {
      throw new ApiError(
        nativeRes.status,
        (parsedData && typeof parsedData === 'object' && 'error' in parsedData && String(parsedData.error)) ||
          `Request failed (${nativeRes.status})`,
        parsedData && typeof parsedData === 'object' && 'code' in parsedData ? String(parsedData.code) : undefined,
      )
    }

    return parsedData as T
  }

  let res: Response
  try {
    if (isNativeMobile() && typeof window !== 'undefined') {
      const hasProbedBase = Boolean(cleanBaseUrl(sessionStorage.getItem(PROBED_NATIVE_API_BASE_KEY)))
      if (!hasProbedBase) {
        await ensureNativeApiBaseResolved()
      }
    }
    res = await sendRequest()
  } catch (err) {
    if (isNativeMobile() && !(err instanceof Error && err.name === 'AbortError' && rest.signal?.aborted)) {
      const currentBase = getConfiguredApiBaseUrl()
      const recoveredBase = await ensureNativeApiBaseResolved({ force: true })
      const effectiveBase = recoveredBase || currentBase

      if (recoveredBase && recoveredBase !== currentBase) {
        try {
          res = await sendRequest(recoveredBase)
        } catch (retryErr) {
          if (!(rest.body instanceof FormData)) {
            try {
              return await sendViaNativeHttp(effectiveBase)
            } catch (nativeErr) {
              if (nativeErr instanceof ApiError) throw nativeErr
            }
          }
          const retryOrigin = effectiveBase || 'backend server'
          if (retryErr instanceof Error && retryErr.name === 'AbortError') {
            throw new ApiError(0, `Request timed out reaching ${retryOrigin}. Check your connection or Server URL.`, 'TIMEOUT')
          }
          throw new ApiError(
            0,
            `Cannot connect to HEALIX server (${retryOrigin}). Check your internet or Server URL in Connection Settings.`,
            'NETWORK_ERROR',
          )
        }
      } else {
        if (!(rest.body instanceof FormData)) {
          try {
            return await sendViaNativeHttp(effectiveBase)
          } catch (nativeErr) {
            if (nativeErr instanceof ApiError) throw nativeErr
          }
        }
        const apiOrigin = effectiveBase || 'backend server'
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ApiError(0, `Request timed out reaching ${apiOrigin}. Check your connection or Server URL.`, 'TIMEOUT')
        }
        throw new ApiError(
          0,
          `Cannot connect to HEALIX server (${apiOrigin}). Check your internet or Server URL in Connection Settings.`,
          'NETWORK_ERROR',
        )
      }
    } else {
      const apiOrigin = getConfiguredApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : 'backend server')
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError(0, `Request timed out reaching ${apiOrigin}. Check your connection or Server URL.`, 'TIMEOUT')
      }
      throw new ApiError(
        0,
        `Cannot connect to HEALIX server (${apiOrigin}). Check your internet or Server URL in Connection Settings.`,
        'NETWORK_ERROR',
      )
    }
  }

  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json') ? await res.json().catch(() => ({})) : null

  if (!res.ok) {
    throw new ApiError(
      res.status,
      (data && typeof data === 'object' && 'error' in data && String(data.error)) ||
        `Request failed (${res.status})`,
      data && typeof data === 'object' && 'code' in data ? String(data.code) : undefined,
    )
  }

  return data as T
}

export async function downloadApiFile(path: string, fallbackFilename: string, authToken?: string | null): Promise<void> {
  const token = authToken === undefined ? getStoredToken() : authToken
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(resolveApiUrl(path), {
    cache: 'no-store',
    credentials: 'include',
    headers,
  })
  if (!res.ok) {
    throw new ApiError(res.status, `Download failed (${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fallbackFilename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function fetchApiFileBlobUrl(
  path: string,
  authToken?: string | null,
): Promise<{ url: string; mimeType: string }> {
  const token = authToken === undefined ? getStoredToken() : authToken
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(resolveApiUrl(path), {
    cache: 'no-store',
    credentials: 'include',
    headers,
  })
  if (!res.ok) {
    throw new ApiError(res.status, `Unable to load document (${res.status})`)
  }
  const blob = await res.blob()
  return {
    url: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('content-type') || 'application/octet-stream',
  }
}
