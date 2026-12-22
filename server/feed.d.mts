export type Ticket = {
  key: string
  kind: 'issue' | 'pr'
  number: string
  title: string
  state: string
  project: string
  url: string
  body?: string
  updated: number
  assignee: string
  priority: string
  labels: string[]
}
export function normalizeFeed(data: unknown): { items: Ticket[]; warning: string }
