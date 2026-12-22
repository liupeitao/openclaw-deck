// Configuration hints only. This never probes an account or infers login success.
export function blockedPlugins(plugins) {
  return ['codex', 'openai'].filter(
    (key) =>
      plugins?.enabled === false ||
      plugins?.entries?.[key]?.enabled === false ||
      plugins?.deny?.includes(key) ||
      (plugins?.allow?.length && !plugins.allow.includes(key)),
  )
}
