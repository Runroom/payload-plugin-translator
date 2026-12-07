'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import type { EntityQuery, StatusResponse } from '../shared/api.js'
import { STATUS_PATH } from '../shared/api.js'
import { deniesAccess, isInFlight, isRunning, requestStatus } from './statusRequest.js'
import { usePolling } from './usePolling.js'

// Re-exported for the UI modules that import them from this hook.
export { isInFlight, isRunning }

const INITIAL_RETRY_DELAYS_MS = [2_000, 4_000, 8_000]

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

// A 403/404 (a user without access, a collection without the translator) hides the control
// without retrying. Other failures are retried with backoff, and once the attempts run out
// the control stays hidden until a reload.
const loadInitialStatus = async (
  url: string,
  signal: AbortSignal,
): Promise<StatusResponse | null> => {
  for (const delay of [0, ...INITIAL_RETRY_DELAYS_MS]) {
    if (delay > 0) await wait(delay, signal)
    try {
      return await requestStatus(url, signal)
    } catch (error) {
      if (signal.aborted || deniesAccess(error)) return null
    }
  }
  return null
}

const markQueued = (status: StatusResponse, locales: string[]): StatusResponse => ({
  ...status,
  locales: status.locales.map(item =>
    locales.includes(item.locale) ? { ...item, state: 'queued', error: null } : item,
  ),
})

// `seen` holds the locales seen queued or translating during this visit, whoever started
// them. When they finish, these are the locales that become "ready" and ask for a reload.
const useStatusState = (): {
  status: StatusResponse | null
  seen: string[]
  apply: (next: StatusResponse | null) => void
  queueLocales: (locales: string[]) => void
  resetSeen: () => void
} => {
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [seen, setSeen] = useState<string[]>([])
  const see = useCallback((locales: string[]): void => {
    if (locales.length === 0) return
    setSeen(current =>
      locales.every(code => current.includes(code))
        ? current
        : [...new Set([...current, ...locales])],
    )
  }, [])
  const apply = useCallback(
    (next: StatusResponse | null): void => {
      setStatus(next)
      see(next?.locales.filter(isInFlight).map(item => item.locale) ?? [])
    },
    [see],
  )
  const queueLocales = useCallback(
    (locales: string[]): void => {
      setStatus(current => (current ? markQueued(current, locales) : current))
      see(locales)
    },
    [see],
  )
  const resetSeen = useCallback((): void => setSeen([]), [])
  return { status, seen, apply, queueLocales, resetSeen }
}

// Each request is numbered when sent and only applied if it is newer than the last one
// applied, so a slow `refresh()` cannot bring back "Translating…" over a newer poll that
// already said "ready".
const useSequence = (): (() => () => boolean) => {
  const issued = useRef(0)
  const applied = useRef(0)
  return useCallback(() => {
    issued.current += 1
    const sequence = issued.current
    return (): boolean => {
      if (sequence <= applied.current) return false
      applied.current = sequence
      return true
    }
  }, [])
}

export const useTranslatorStatus = ({
  apiBase,
  target,
  locale,
}: {
  apiBase: string
  target: EntityQuery | null
  // The locale open in the admin, which the server measures every row against.
  locale: string
}): {
  status: StatusResponse | null
  refresh: () => Promise<void>
  markQueued: (locales: string[]) => void
  seen: string[]
  stalled: boolean
  retry: () => void
} => {
  const { status, seen, apply, queueLocales, resetSeen } = useStatusState()
  const next = useSequence()
  const entity = target ? `${apiBase}${STATUS_PATH}?${new URLSearchParams(target)}` : null
  const url = entity ? `${entity}&${new URLSearchParams({ locale })}` : null

  const queuedAt = useRef(0)
  // On another document, what was seen running on the previous one no longer applies.
  // Another locale of the same document is still the same batch.
  useEffect(() => {
    resetSeen()
    queuedAt.current = 0
  }, [entity, resetSeen])

  // Failures are ignored because polling the queued locales goes on and brings the real
  // status. A response requested before the last `markQueued` predates the queued records
  // and is discarded.
  const refresh = useCallback(async (): Promise<void> => {
    if (!url) return
    const requestedAt = queuedAt.current
    const isLatest = next()
    try {
      const result = await requestStatus(url)
      if (requestedAt === queuedAt.current && isLatest()) apply(result)
    } catch {}
  }, [url, apply, next])

  // The server has already created the queued records when it answers 202, but the
  // current status still says `none`/`done`. Without this step the control would announce
  // a false "ready" and polling would not start.
  const queue = useCallback(
    (locales: string[]): void => {
      queuedAt.current += 1
      queueLocales(locales)
    },
    [queueLocales],
  )

  // An aborted load (the URL changed or the component unmounted) returns `null`, and
  // applying it would hide the control until the new URL's load arrives.
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    const isLatest = next()
    loadInitialStatus(url, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && isLatest()) apply(result)
      })
      .catch(() => {})
    return (): void => controller.abort()
  }, [url, apply, next])

  const { stalled, resume } = usePolling({ url, status, apply, next })
  const retry = useCallback((): void => {
    resume()
    void refresh()
  }, [resume, refresh])

  return { status, refresh, markQueued: queue, seen, stalled, retry }
}
