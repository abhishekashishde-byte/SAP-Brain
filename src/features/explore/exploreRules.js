// Shared rules of the Explore review, used by the screen and the downloads alike.
// The judgement (fact or decision, category, confidence) is Wani's; these only read it.

// A plain fact from Prepare ("2 plants", "42 technicians") is context for the object,
// not a fit-to-standard decision. Wani says which is which; the consultant can override.
export const isFact = it => it.ai?.fact === true && !it.decision
export const needsDecision = it => !isFact(it)

// Adopt needs nothing more; Adapt needs the "how", Add and Abstain the "why".
export const NOTE_NEEDED = ['adapt', 'add', 'abstain']
export const decided = it => !!it.decision && (!NOTE_NEEDED.includes(it.decision) || !!String(it.decision_note || '').trim())

// The full standard check (web-verified) is only worth its cost where the entry leaves
// standard: Wani suggests Add, can't map it, is unsure, or the consultant goes further
// from standard than Wani suggested.
const RANK = { adopt: 0, adapt: 1, add: 2, abstain: 1 }
export const deepCheckWanted = it => {
  const a = it.ai || {}
  if (a.check || isFact(it)) return false
  if (a.category === 'add' || a.impossible || a.confidence === 'low') return true
  return !!it.decision && it.decision !== 'abstain' && (RANK[it.decision] ?? 0) > (RANK[a.category] ?? 0)
}

// How much attention an open entry needs: 0 = most.
export const group = it => {
  const a = it.ai || {}
  if (!it.ai_at) return 'wait'
  if (a.impossible || a.category === 'add' || a.category === 'abstain' || a.confidence === 'low') return 'attention'
  if (a.category === 'adapt') return 'adapt'
  return 'adopt'
}
export const GROUP_ORDER = ['attention', 'adapt', 'adopt', 'wait']

// Where an entry came from, in words the consultant recognises.
export const sourceHead = it => it.origin === 'standard' ? 'Not in Prepare' : it.origin === 'manual' ? 'Added in Explore' : 'From Prepare'
export function sourceOf(it, legacy) {
  if (it.origin !== 'prepare') return ''
  switch (it.kind) {
    case 'field': return 'field marked as needed'
    case 'question': return 'answer to a workshop question'
    case 'legacy_field': return 'field in ' + (legacy || 'the legacy system')
    case 'process': return 'process'
    case 'note': return 'note on how it works today'
    default: return ''
  }
}
