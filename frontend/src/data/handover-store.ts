import { initialState } from '@/domain/seed-handover/logic'
import type { HandoverState } from '@/domain/seed-handover/types'

// 采种交割台账独立持久化，与通用模块的 nursery-marker:entries 分开存放。
const STORAGE_KEY = 'nursery-marker:seed-handover'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): HandoverState {
  const fallback = initialState()
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    return { ...fallback, ...(JSON.parse(raw) as HandoverState) }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: HandoverState | null = null

export function loadHandoverState(): HandoverState {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function saveHandoverState(state: HandoverState): HandoverState {
  cache = clone(state)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  }
  return cache
}

export function resetHandoverState(): HandoverState {
  cache = initialState()
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  }
  return clone(cache)
}

export function handoverStorageKey(): string {
  return STORAGE_KEY
}
