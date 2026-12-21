export const accept: string
export const maxCount: number
export const maxBytes: number
export function mimeFor(name: string): string
export function checkFiles(files: ReadonlyArray<{ name: string; size: number }>): void
