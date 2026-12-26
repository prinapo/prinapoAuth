export interface PasswordPolicy {
  minLength: number
}

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = Object.freeze({ minLength: 12 })

let currentPolicy: PasswordPolicy = { ...DEFAULT_PASSWORD_POLICY }

/** Impostata dal plugin (`createPrinapoAuth({ passwordPolicy })`) o dai test. */
export function setPasswordPolicy(policy?: Partial<PasswordPolicy>): void {
  currentPolicy = {
    ...DEFAULT_PASSWORD_POLICY,
    ...(policy ?? {}),
  }
}

export function getPasswordPolicy(): PasswordPolicy {
  return currentPolicy
}
