// Existing 4.6.0 installations may still have the original agent ID.
const engineerIds = ['clawdex', 'codex']

export function isEngineer(id) {
  return engineerIds.includes(id)
}

export function findEngineer(agents) {
  for (const id of engineerIds) {
    const agent = agents.find((a) => a.id === id)
    if (agent) return agent
  }
}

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
