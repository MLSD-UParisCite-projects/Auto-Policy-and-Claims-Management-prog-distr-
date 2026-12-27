const PREFIX = 'mock-scenario:'

export function consumeScenario(name: string): boolean {
  try {
    if (typeof localStorage === 'undefined' || localStorage.getItem(PREFIX + name) === null) return false
    localStorage.removeItem(PREFIX + name)
    return true
  } catch {
    return false
  }
}
