export function isEngineer(id: string): boolean
export function findEngineer<T extends { id: string }>(agents: readonly T[]): T | undefined
export function blockedPlugins(plugins?: {
  enabled?: boolean
  entries?: Record<string, { enabled?: boolean }>
  deny?: string[]
  allow?: string[]
}): string[]
