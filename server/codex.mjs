// Existing 4.6.0 installations may still have the original agent ID.
const engineerIds = ['clawdex', 'codex']

export function isEngineer(id) {
  return engineerIds.includes(id)
}

export function findEngineer(agents) {
  // Keep the original Codex rig and history, but never fall back to it for work.
  return agents.find((agent) => agent.id === 'ken')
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
