export type PasswordScore = 0 | 1 | 2 | 3 | 4

export interface PasswordStrength {
  score: PasswordScore
  warning: string | null
  suggestions: string[]
  guesses: number | null
}

interface Engine {
  zxcvbn: (password: string) => {
    score: number
    feedback: { warning: string | null; suggestions: string[] }
    guesses: number
  }
}

let enginePromise: Promise<Engine> | null = null

async function loadEngine(): Promise<Engine> {
  const [core, common, italian] = await Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-it'),
  ])
  const engine = new core.ZxcvbnFactory({
    translations: italian.translations,
    graphs: common.adjacencyGraphs,
    dictionary: {
      ...common.dictionary,
      ...italian.dictionary,
    },
  })
  return { zxcvbn: password => engine.check(password) }
}

/**
 * Stima la robustezza con zxcvbn-ts, caricato in lazy solo quando serve.
 * Restituisce un punteggio 0–4 senza mai inviare la password da nessuna parte.
 */
export async function estimatePasswordStrength(password: string): Promise<PasswordStrength> {
  if (!password) return { score: 0, warning: null, suggestions: [], guesses: null }
  enginePromise ??= loadEngine()
  const engine = await enginePromise
  const result = engine.zxcvbn(password)
  return {
    score: Math.max(0, Math.min(4, result.score)) as PasswordScore,
    warning: result.feedback.warning || null,
    suggestions: result.feedback.suggestions ?? [],
    guesses: result.guesses ?? null,
  }
}

export function passwordScoreLabelKey(score: PasswordScore): string {
  return `strength.${score}`
}
