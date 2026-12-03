// Shared: changes need a PR note and a teammate review.
// Purpose: error thrown when a booking rule blocks an action. The real backend should answer 4xx with { code, message }.
import type { RuleCode } from '../types'

export class RuleError extends Error {
  code: RuleCode
  /** The HTTP status when the error came from the server (not set for mock errors). */
  status?: number

  constructor(code: RuleCode, message: string, status?: number) {
    super(message)
    this.name = 'RuleError'
    this.code = code
    this.status = status
  }
}

/**
 * Real mode only: a list the backend does not serve yet (a 404, see "Backend gaps" in docs/api-contract.md) counts as empty,
 * so one missing endpoint cannot stop a whole page from loading. Every other error still reaches the person.
 */
export async function emptyIfMissing<T>(list: Promise<T[]>): Promise<T[]> {
  try {
    return await list
  } catch (err) {
    if (err instanceof RuleError && err.status === 404) return []
    throw err
  }
}
