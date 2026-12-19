import { useEffect, useEffectEvent } from 'react'
import { readApiError } from './api/client'
import type { ApiError } from './api/generated'

export function useApiRead<T>(
  loading: boolean,
  read: () => Promise<T>,
  onSuccess: (value: T) => void,
  onError: (error?: ApiError) => void,
) {
  const load = useEffectEvent(async (active: () => boolean) => {
    let value: T
    try {
      value = await read()
    } catch (error) {
      const problem = await readApiError(error)
      if (active()) onError(problem)
      return
    }
    if (active()) onSuccess(value)
  })

  useEffect(() => {
    if (!loading) return
    let active = true
    // В StrictMode первый эффект отменяется до отправки запроса.
    queueMicrotask(() => {
      if (active) void load(() => active)
    })
    return () => {
      active = false
    }
  }, [loading])
}
