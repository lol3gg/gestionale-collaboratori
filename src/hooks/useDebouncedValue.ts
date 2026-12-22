import { useEffect, useState } from 'react'

export function scheduleDebouncedUpdate<T>(
  delayMs: number,
  value: T,
  commit: (value: T) => void,
): () => void {
  const timer = setTimeout(() => commit(value), delayMs)
  return () => clearTimeout(timer)
}

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => scheduleDebouncedUpdate(delayMs, value, setDebounced), [value, delayMs])

  return debounced
}
