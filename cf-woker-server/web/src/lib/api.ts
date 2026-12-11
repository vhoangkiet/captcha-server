export class ApiError extends Error {
  code: string
  status: number
  data: unknown

  constructor(message: string, code: string, status: number, data?: unknown) {
    super(message)
    this.name = "ApiError"
    this.code = code
    this.status = status
    this.data = data
  }
}

type RequestOptions = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (method !== "GET" && method !== "HEAD") {
    headers["X-Requested-With"] = "XMLHttpRequest"
  }
  let body: string | undefined
  if (options.body !== undefined && options.body !== null) {
    headers["Content-Type"] = "application/json"
    body = JSON.stringify(options.body)
  }

  let res: Response
  try {
    res = await fetch(path, { method, headers, body, credentials: "same-origin" })
  } catch {
    throw new ApiError("Không kết nối được máy chủ.", "NETWORK_ERROR", 0)
  }

  const data = await parseBody(res)
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error
    const code = err?.code ?? `HTTP_${res.status}`
    const message = err?.message ?? (res.statusText || "Lỗi máy chủ")
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent("captcha:unauthorized"))
    }
    throw new ApiError(message, code, res.status, data)
  }
  return data as T
}

export const apiGet = <T>(path: string) => api<T>(path)
export const apiPost = <T>(path: string, body?: unknown) => api<T>(path, { method: "POST", body })
export const apiPut = <T>(path: string, body?: unknown) => api<T>(path, { method: "PUT", body })
export const apiDelete = <T>(path: string) => api<T>(path, { method: "DELETE" })
