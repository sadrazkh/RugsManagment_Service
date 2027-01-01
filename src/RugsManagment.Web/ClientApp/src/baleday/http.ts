/** درخواست به سامانه از «دفتر عدل‌بندی» و آپلود عکس‌هایش. پیام برای کاربر را صدازننده از روی `status` می‌گذارد. */

/** پاسخ ناموفق. `status` صفر یعنی جوابی نیامد، پس معلوم نیست کار انجام شده یا نه. */
export class RequestFailure extends Error {
  constructor(readonly status: number, /** پیام فارسی خودِ سامانه، یا خالی */ readonly said = '') {
    super(said || `HTTP ${status}`)
  }

  /** جواب نیامد، یا پراکسی به‌جای سامانه جواب داد: نتیجهٔ کار نامعلوم است. */
  get unknownOutcome(): boolean {
    return this.status === 0 || this.status >= 500
  }
}

const TIMEOUT_MS = 60_000

/** با `body` یعنی POST. */
export async function request<T>(url: string, token?: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token) headers['X-CSRF-TOKEN'] = token
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'

  let response: Response
  let text: string
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    text = await response.text()
  } catch {
    throw new RequestFailure(0)
  }

  let json: unknown
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = undefined
  }
  if (response.ok && json) return json as T
  // پاسخ ۲۰۰ غیر JSON، صفحهٔ ورود وای‌فای یا پراکسی است، نه سامانه
  if (response.ok) throw new RequestFailure(0)
  const said = (json as { message?: unknown } | null | undefined)?.message
  throw new RequestFailure(response.status, typeof said === 'string' ? said : '')
}
