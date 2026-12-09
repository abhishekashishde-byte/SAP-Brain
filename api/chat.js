// api/chat.js — v9 RAG + Synthesis Architecture
// ─────────────────────────────────────────────────────────────────────────────
// ARCHITECTURE:
//   Groq           → intent classification only
//   GPT-4o mini    → query rewriting, Tavily relevance filtering, synthesis merging,
//                    conversation compression, document requirement gathering
//   GPT-4o         → all SAP Q&A answers (primary)
//   Claude Sonnet  → all SAP Q&A answers (parallel complement) + code + deliverables
//   pgvector RAG   → SAP book chunk retrieval (fires in parallel with search)
//   Tavily         → SAP Community + blogs targeted search
//   OpenAI search  → SAP Notes + broader official docs
// ─────────────────────────────────────────────────────────────────────────────

import {
  BASE_SYSTEM_PROMPT, TONE_ADDITIONS, callOpenAISearch, callClaude,
  ANSWER_CONTAINER_PROMPT, parseAnswerContainer, extractQuickAnswer, stripStrayContainerMarkers,
  QUICK_MARKER_START, QUICK_MARKER_END, META_MARKER_START,
  ON_DEMAND_VISUAL_PROMPT, validateVisualData,
} from '../server/shared/_shared.js'
import { INTENT_PROMPTS, CODE_INTENTS, DELIVERABLE_INTENTS } from '../server/shared/intent-prompts.js'
import { assessEvidenceRouting, attachSelectedTavilyResults } from '../lib/evidence-routing.js'
import { createClient } from '@supabase/supabase-js'
import { buildHistory, planTurn, updateCaseFile, caseFileText, modePrompt } from '../server/chat/case-memory.js'
import { findLargePrograms, renderMap, applyProgramMaps } from '../server/chat/program-map.js'
import { isAdminEmail } from '../server/shared/admin.js'
import { traceQuotes } from '../server/chat/quote-trace.js'
import { fetchRelevantFindings, findingLabel } from '../server/findings/findings.js'

// ── ANSWER MODEL ──────────────────────────────────────────────────────────────
// One place for the Claude model that writes Wani's answers (Q&A, code, deliverables).
// Override with WANI_ANSWER_MODEL (e.g. back to ANSWER_MODEL) without a code change.
const ANSWER_MODEL = process.env.WANI_ANSWER_MODEL || 'claude-sonnet-5-5'
const REWRITE_MODEL = process.env.WANI_REWRITE_MODEL || 'claude-haiku-5-5'
// Used only if the answer model rejects a request (retired model, unsupported option).
const FALLBACK_ANSWER_MODEL = process.env.WANI_FALLBACK_MODEL || 'claude-opus-5-5'
// USD per million tokens: input, 5-minute cache write, cache read, output.
const CLAUDE_PRICES = {
  'claude-sonnet-5-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.2, output: 10 },
  'claude-sonnet-4-5': { input: 3, cacheWrite: 3.75, cacheRead: 0.3, output: 15 },
  'claude-haiku-5-5': { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 },
  'claude-opus-5-5': { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
}

// ── APPROVED SOURCE DOMAINS ───────────────────────────────────────────────────
// The ONLY domains allowed to appear as links in a final answer. Tavily lanes are
// already restricted to these via include_domains; this list also backstops the final
// answer so that (a) any non-authentic URL a search lane slips through and (b) any URL
// Sonnet writes from its own memory get stripped before they reach the user. SAP Notes /
// KBAs are constructible on me.sap.com and covered here.
const APPROVED_SAP_DOMAINS = [
  'community.sap.com',
  'blogs.sap.com',
  'help.sap.com',
  'me.sap.com',
  'support.sap.com',
  'launchpad.support.sap.com',
  'fioriappslibrary.hana.ondemand.com',
  'api.sap.com',
  'learning.sap.com',
]

function isApprovedUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    return APPROVED_SAP_DOMAINS.some(d => host === d || host.endsWith('.' + d))
  } catch { return false }
}

// Strip any markdown link or bare URL in the answer whose host isn't approved. For a
// markdown link [label](bad-url) we keep the label text but drop the link, so the answer
// still reads naturally — it just won't hand the user a non-authentic or invented source.
function stripUnapprovedLinks(text) {
  if (!text) return { text, removed: [] }
  const removed = []
  // Markdown links (incl. bold-wrapped): keep label, drop link if host not approved
  let out = text.replace(/(\*\*)?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(\*\*)?/g, (m, b1, label, url, b2) => {
    if (isApprovedUrl(url)) return m
    removed.push(url)
    return (b1 || '') + label + (b2 || '') // keep the text, drop the link
  })
  // Bare URLs on non-approved domains → remove entirely
  out = out.replace(/https?:\/\/[^\s)<>\]]+/g, (u) => {
    if (isApprovedUrl(u)) return u
    removed.push(u); return ''
  })
  return { text: out, removed }
}


// Public Verified Links must be deterministic. The model may return an empty
// references array even when Wani retrieved valid SAP pages, so merge its
// references with the actual retrieved/validated search results before sending
// the answer to the browser. Never invent a URL here.
function referenceTypeFromSource(source = '', url = '') {
  const value = `${source} ${url}`.toLowerCase()
  if (value.includes('community.sap.com') || value.includes('sap community')) return 'SAP Community'
  if (value.includes('blogs.sap.com') || value.includes('sap blog')) return 'SAP Blog'
  if (value.includes('help.sap.com') || value.includes('sap help')) return 'SAP Help'
  if (value.includes('me.sap.com') || value.includes('support.sap.com') || value.includes('sap support')) return 'SAP Support'
  if (value.includes('fioriappslibrary')) return 'SAP Fiori Library'
  if (value.includes('learning.sap.com')) return 'SAP Learning'
  return 'SAP'
}

function mergeVerifiedReferences(_modelReferences = [], ...retrievedGroups) {
  const out = []
  const seen = new Set()
  const add = (ref, fallbackNote = '') => {
    const url = typeof ref?.url === 'string' ? ref.url.trim() : ''
    if (!url || !isApprovedUrl(url) || seen.has(url)) return
    seen.add(url)
    const type = ref.type || referenceTypeFromSource(ref.source, url)
    out.push({
      type,
      source: ref.source || type,
      title: ref.title || url,
      url,
      note: ref.note || fallbackNote,
    })
  }

  // Reliability rule: only URLs returned by Wani's actual retrieval lanes become
  // clickable "verified" pages. A model-written URL, even on an SAP domain, can
  // still be a plausible-looking but nonexistent path, so it is not accepted here.
  for (const group of retrievedGroups) {
    for (const ref of Array.isArray(group) ? group : []) {
      add(ref, 'SAP source retrieved by Wani for this question.')
      if (out.length >= 3) return out
    }
  }
  return out.slice(0, 3)
}

// SAP Note/KBA references are special: their canonical SAP for Me URL is
// deterministic from the numeric identifier. If the final answer names a Note/KBA,
// always expose a clickable reference for that exact identifier. Prefer metadata from
// a retrieved source when available; otherwise construct only the canonical official
// me.sap.com/notes/<number> route. We never construct arbitrary SAP documentation URLs.
function extractMentionedSapNoteNumbers(text = '') {
  const numbers = []
  const seen = new Set()
  const pattern = /\b(?:SAP\s+)?(?:Note|KBA)\s*(?:No\.?\s*)?#?\s*(\d{5,10})\b/gi
  let match
  while ((match = pattern.exec(String(text || ''))) !== null) {
    const number = match[1]
    if (!seen.has(number)) {
      seen.add(number)
      numbers.push(number)
    }
  }
  return numbers
}

function sapNoteNumberFromReference(ref = {}) {
  const haystack = `${ref?.url || ''} ${ref?.title || ''} ${ref?.note || ''}`
  const pathMatch = haystack.match(/(?:\/notes\/|\b(?:SAP\s+)?(?:Note|KBA)\s*(?:No\.?\s*)?#?\s*)(\d{5,10})\b/i)
  return pathMatch?.[1] || null
}

function buildMentionedSapNoteReferences(answerText, ...retrievedGroups) {
  const mentioned = extractMentionedSapNoteNumbers(answerText)
  if (!mentioned.length) return []

  const retrieved = retrievedGroups.flatMap(group => Array.isArray(group) ? group : [])
  return mentioned.map(number => {
    const exact = retrieved.find(ref => sapNoteNumberFromReference(ref) === number)
    const canonicalUrl = `https://me.sap.com/notes/${number}`
    return {
      type: 'SAP Note / KBA',
      source: 'SAP Support',
      title: exact?.title && exact.title !== exact.url ? exact.title : `SAP Note / KBA ${number}`,
      url: exact?.url && isApprovedUrl(exact.url) ? exact.url : canonicalUrl,
      note: exact?.note || 'Open this exact Note/KBA in SAP for Me. SAP authentication may be required.',
      sapNoteNumber: number,
    }
  })
}

const SEARCH_STOPWORDS = new Set(`
a an and are as at be because been but by can could did do does for from had has have how i if in into is it its me my no not of on or our please should so than that the their them then there these they this to us was we were what when where which who why will with would you your
actually answer correct correction explain give tell show think sure wrong right question user still really maybe just about more using use used possible standard way need want wants asking asked
aber als am an auf aus bei bitte das dass dein deine dem den der die ein eine einem einen einer es für hat haben ich im in ist kann können mit noch oder sein sind so über um und von war was welche welcher welches wenn wer wie warum wo zu zum zur
`.trim().split(/\s+/))

function compactSapSearchKeywords(query) {
  const normalized = String(query || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[“”"'`?,.!:;()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return ''

  const kept = []
  const seen = new Set()
  for (const part of normalized.split(' ')) {
    const token = part.replace(/^[^A-Za-z0-9_\/-]+|[^A-Za-z0-9_\/-]+$/g, '')
    if (!token) continue
    const lower = token.toLowerCase()
    if (lower === 'sap') continue
    const technical = /[0-9_\/-]/.test(token) || /^[A-Z][A-Z0-9_-]{1,11}$/.test(token)
    if (!technical && (SEARCH_STOPWORDS.has(lower) || lower.length < 3)) continue
    if (seen.has(lower)) continue
    seen.add(lower)
    kept.push(token)
    if (kept.length >= 10) break
  }

  const result = kept.join(' ').trim()
  return (result || normalized.split(' ').slice(0, 8).join(' ')).slice(0, 140)
}

function buildSearchShortcuts(query) {
  const keywords = compactSapSearchKeywords(query)
  if (!keywords) return []
  const googleQuery = /^SAP\b/i.test(keywords) ? keywords : `SAP ${keywords}`
  const enc = encodeURIComponent(keywords)
  const googleEnc = encodeURIComponent(googleQuery)
  return [
    {
      type: 'Google', source: 'Google', title: `Google: ${keywords.slice(0, 70)}`,
      url: `https://www.google.com/search?q=${googleEnc}`,
      note: 'Keyword search shortcut. This is not supporting evidence for the answer.',
      isSearchFallback: true,
    },
    {
      type: 'SAP Community', source: 'SAP Community', title: `SAP Community: ${keywords.slice(0, 70)}`,
      url: `https://community.sap.com/t5/forums/searchpage/tab/message?advanced=false&allow_punctuation=false&q=${enc}`,
      note: 'Keyword search shortcut on SAP Community. This is not supporting evidence for the answer.',
      isSearchFallback: true,
    },
    {
      type: 'SAP Help', source: 'SAP Help', title: `SAP Help: ${keywords.slice(0, 70)}`,
      url: `https://help.sap.com/docs/search?q=${enc}`,
      note: 'Keyword search shortcut on SAP Help. This is not supporting evidence for the answer.',
      isSearchFallback: true,
    },
  ]
}

function buildSapSearchFallback(query) {
  return buildSearchShortcuts(query)
}

// ── SUPABASE CLIENT ───────────────────────────────────────────────────────────
function getSupabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!url) throw new Error('SUPABASE_URL not configured')
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY not configured')
  return createClient(url, key)
}

// ── 1. GROQ — intent classification ──────────────────────────────────────────
async function groqClassify(question, gate = {}) {
  const { deliverableRequested = false, docWizardStage = null } = gate
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        max_tokens: 180,
        temperature: 0,
        messages: [{
          role: 'user',
          content: `Classify this SAP consultant request. Return ONLY valid JSON.

intent options (pick the SINGLE best match):
SAP_QA         = SAP customizing or configuration question
PROCESS_QA     = SAP business process or behavioural question
CODE_ANALYSIS  = user pasted ABAP/code for analysis
ERROR_ANALYSIS = user pasted SAP error, dump, SM21/ST22 log
PROBLEM_ANALYSIS = complex scenario with unexpected system behaviour
SAVE_TO_MEMORY  = user wants to save conversation to memory
FS_SPEC        = generate functional specification document (for a development requirement/Z-program)
TECH_SPEC      = generate technical/developer specification
TEST_CASES     = generate test cases or test script
GAP_ANALYSIS   = find gaps, missing items
WORKSHOP_PLAN  = create workshop plan or agenda
WORKSHOP_TOPICS= what topics to cover for a module/phase
WORKSHOP_PPT   = create PowerPoint for a workshop
FORMS_SPEC     = SAP output/print forms specification (Smart Forms/Adobe Forms development — NOT a general write-up)
GENERAL_DOC    = user wants the conversation/technical content discussed so far compiled into a document, with no specific structured type requested (not a dev spec, not test cases, not a workshop deck, not a print form). Use this whenever the request is just "write this up", "create a document with what we discussed", "put this in a Word doc" — do NOT default to FS_SPEC or FORMS_SPEC just because the word "document" or "specification" appears loosely.
FIORI_REC      = recommend Fiori apps
TEACH_ME       = user explicitly wants a deeper conceptual/mentor-style explanation of a topic, app, or process — not a quick fact. Trigger phrases: "tell me more about X", "explain X to me", "help me understand X", "what's the idea/purpose behind X", "walk me through X", especially when asked on behalf of teaching someone junior/new. This is different from SAP_QA (which is a quick precise answer) — TEACH_ME means the user explicitly wants depth, context, and the "why", not a minimal answer.
SLIDE_CONTENT  = create presentation content
BEST_PRACTICES = SAP best practices, Activate methodology
CUSTOMIZING    = SPRO configuration paths and settings
DOC_CONFIRM    = user is confirming or denying a document generation request (yes/no/go ahead/correct/wrong)
DOC_REQUIREMENTS = user is answering requirement questions for document generation
GENERAL        = anything else

CRITICAL DISAMBIGUATION: Deliverable-generation intents (FS_SPEC, TECH_SPEC, TEST_CASES, GAP_ANALYSIS, WORKSHOP_PLAN, WORKSHOP_TOPICS, WORKSHOP_PPT, FORMS_SPEC, GENERAL_DOC, SLIDE_CONTENT) apply ONLY when the user is explicitly asking to create/generate/draft/build that deliverable. A genuine functional or conceptual question — "can we do X", "what happens if Y", "is it possible to Z", especially when it's a real question ending in a question mark — is SAP_QA or PROCESS_QA, even if the question's subject matter happens to touch on a related word. For example: a question asking whether an order can be costed when an operation is "not confirmed" is asking about SAP's confirmation status/settlement behavior — it has nothing to do with generating test cases, even though the word "confirm" appears. Do not let a single word association override the actual intent of the message. When in doubt between a deliverable intent and SAP_QA/PROCESS_QA, prefer SAP_QA/PROCESS_QA — answering a question directly is always safe; misfiring into a deliverable-generation wizard interrupts the user and is a worse failure.

confidence: 0.0-1.0
flags:
isCode: true if ABAP keywords present
isError: true if error text, dump, ST22 present
isCorrection: true only if the user disputes a fact in the previous answer (says it is wrong, corrects it). Asking again, "please tell me", "how do I", or "I don't understand" is NOT a correction
needsSearch: true if question needs live/specific data verification

Question: "${question.slice(0, 500)}"

{"intent":"SAP_QA","confidence":0.9,"secondaryIntent":null,"isCode":false,"isError":false,"isCorrection":false,"needsSearch":false}`
        }]
      })
    })
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content?.trim() || '{}'
    const result = JSON.parse(raw.replace(/```json|```/g, '').trim())

    // Detect correction/pushback BEFORE code classification. A sentence such as
    // "you are still wrong, go to edit material master..." is SAP correction context,
    // not ABAP merely because the classifier happened to set isCode=true.
    const isCorrectionRegex = /\b(actually|still wrong|you(?:'re| are| r|re)?\s*(?:still\s*)?(?:wrong|incorrect)|u\s*(?:are|r)?\s*(?:still\s*)?(?:wrong|incorrect)|that(?:'s| is) (?:wrong|incorrect|not right)|wrong answer|incorrect answer|it should be|the correct|please (?:note|correct)|i(?:'m| am) correcting|no[, —-]+.*(?:wrong|incorrect))\b/i.test(question)
    const isCorrection = result.isCorrection === true || isCorrectionRegex

    // isCode should not trigger on 'function module' questions — those are Q&A not code.
    // On a correction turn, only treat it as code when the message itself contains strong
    // code structure. A model-only isCode flag cannot override explicit pushback.
    const hasFmPhrase = /\b(function module|bapi|rfc module)\b/i.test(question)
    const hasStrongCodePayload = /(?:^|\n)\s*(?:REPORT\s+\w+|CLASS\s+\w+|METHOD\s+\w+|FUNCTION\s+\w+|FORM\s+\w+|DATA\s*:\s*\w+|SELECT\s+.+\s+FROM\s+\w+|LOOP\s+AT\s+\w+)/im.test(question)
    const isCode = hasStrongCodePayload || (!isCorrection && (result.isCode === true || (!hasFmPhrase && /METHOD |CLASS |LOOP AT |SELECT |DATA:|FIELD-SYMBOL|ENDLOOP|ENDIF|FORM |\bFUNCTION\b/i.test(question))))
    const isError = result.isError === true || /\b(dump|ST22|SM21|short dump|ABAP runtime|Runtime Error|DBIF_|SAPSQL_|TSV_TNEW|message class|message no\.)\b/i.test(question)

    const isFsKeyword    = /\b(functional spec|FS|create.*spec|write.*spec|generate.*spec|specification for)\b/i.test(question)
    // Generic "turn what we discussed into a document" request — has no natural home in the
    // specific deliverable types below (FS_SPEC is for dev requirements, FORMS_SPEC is for SAP
    // print/output form development, TECH_SPEC is a developer handoff doc, etc.). Without this,
    // the LLM classifier has to force-fit a generic doc request into the closest wrong bucket.
    const isGeneralDocKeyword = /\b(create a document|make (me )?a document|put (this|it|everything) (in|into) a (word|doc)|write (this |it |everything )?up (as|into) a doc|compile (this|everything|it) into|document (this|the above|everything|what we)|turn this into a document|save this as a document)\b/i.test(question)
    const isTestKeyword  = /\b(test case|test script|test scenario|UAT|SIT|generate.*test|write.*test)\b/i.test(question)
    const isFioriKeyword = /\b(fiori|app.*recommendation|recommend.*app|which.*app|tile)\b/i.test(question)
    const isTeachMeKeyword = /\b(tell me more about|explain (this|that|to me)?|help (me|him|her|them) understand|what'?s the (purpose|idea|point|prospect) (of|behind)|walk me through|can you elaborate|dig deeper into|understand.*(better|deeper|more))\b/i.test(question)
    const isWorkshopPPT  = /\b(workshop.*ppt|workshop.*presentation|workshop.*slides|ppt.*workshop)\b/i.test(question)
    const isCustomizing  = /\b(spro|customiz|IMG|where.*config|config.*where|how.*config|configure.*path|where.*set up|where.*maintain)\b/i.test(question)
    const isBestPractice = /\b(best practice|sap activate|fit.to.standard|scope item|standard process|activate methodology)\b/i.test(question)
    const isNoteSearch   = /\b(sap note|oss note|correction note|note\s*\d{5,}|known issue|patch)\b/i.test(question) ||
      /\bnotes?\b/i.test(question) && /\b(find|search|any|look up|look for|check|got|is there|which|show)\b/i.test(question)
    // General explicit lookup/search intent — independent of topic (blogs, release notes, latest updates, etc.)
    // Without this, a request like "find me a blog about X" or "latest PP notes" could fall through
    // intent classification as GENERAL and never trigger search at all (needsSearch=false).
    const isExplicitSearchRequest = /\b(search|find (me|a|any)|look up|look for|any (blog|note|article|post)|latest|recent|show me (a|any))\b/i.test(question)
    const isErrorSearch  = /\b(dump|ST22|SM21|short dump|ABAP runtime|Runtime Error|DBIF_|SAPSQL_|TSV_TNEW)\b/i.test(question)
    const isNewFeature   = /\b(2024|2025|2026|S\/4HANA 2|latest|new in|what changed|release note)\b/i.test(question)
    const isTroubleshoot = /\b(not working|doesn't work|missing|error|wrong|incorrect|failed|why is|why does|not found|not appearing|problem|issue)\b/i.test(question)
    const isVersionSpecific = /\b(s\/4hana \d|ecc|r\/3|vs\.|versus|difference between.*version|upgrade|migration)\b/i.test(question)
    const isBapiSearch   = /\b(bapi|function module|fm|rfc|which.*bapi|bapi.*for|function.*module|module.*function)\b/i.test(question)
    const isExitSearch   = /\b(user exit|badi|enhancement spot|which.*exit|exit.*for)\b/i.test(question)
    // Signals that the conversation MIGHT be heading toward a tabular/Excel deliverable —
    // triggers Stage 2 nuanced check via GPT-4o mini. Intentionally broad; Stage 2 filters precision.
    const hasTabularSignal = /\b(compare|comparison|validate|validation|reconcil|mapping|map.*field|migrat|table.*by.*table|field.*by.*field|discrepanc|gap list|cross.?reference|two systems|source.*target|before.*after)\b/i.test(question)

    // Signal that the question uses a WORD that is genuinely overloaded in SAP-consultant
    // speech — most commonly "code", which can mean T-code (transaction) or ABAP/BAPI code.
    // Broad and cheap on purpose; Stage 2 (classifyAmbiguity, GPT-4o mini) makes the real call.
    // Only fires when the question gives NO disambiguating context either way.
    const hasBareCodeWord = /\bcode\b/i.test(question)
    const hasAbapContext  = /\b(abap|bapi|function module|f(?:unction)? ?module|class |report |program|badi|z-?program|rfc\b)\b/i.test(question)
    const hasTcodeContext = /\b(t-?code|tcode|transaction)\b/i.test(question)
    const hasOverloadedTermSignal = hasBareCodeWord && !hasAbapContext && !hasTcodeContext

    // User confirming or answering doc wizard
    const isDocConfirm = /\b(yes|go ahead|create it|generate it|proceed|do it|sure|yeah|correct|that's right)\b/i.test(question)
    const isDocDeny    = /\b(no|don't|stop|cancel|not now|not yet|wrong|incorrect)\b/i.test(question)

    let intent = result.intent || 'SAP_QA'
    let confidence = typeof result.confidence === 'number' ? result.confidence : 0.7
    let secondaryIntent = result.secondaryIntent || null

    if (isCode && !hasFmPhrase) { intent = 'CODE_ANALYSIS';   confidence = 1.0 }
    if (isError)          { intent = 'ERROR_ANALYSIS';   confidence = 1.0 }
    // Correction turns inherit the SAP Q&A path unless the user actually pasted code
    // or an SAP runtime error. This keeps the prior SAP context/evidence path active
    // instead of switching to the code-only Sonnet route.
    if (isCorrection && !hasStrongCodePayload && !isError) {
      intent = 'SAP_QA'
      confidence = Math.max(confidence, 0.95)
      secondaryIntent = null
    }
    if (isFsKeyword && !isCode && !isError)    { intent = 'FS_SPEC';        confidence = 0.95 }
    if (isTestKeyword && !isCode && !isError)  { intent = 'TEST_CASES';     confidence = 0.95 }
    if (isFioriKeyword && !isCode && !isError) { intent = 'FIORI_REC';      confidence = 0.95 }
    if (isWorkshopPPT && !isCode && !isError)  { intent = 'WORKSHOP_PPT';   confidence = 1.0  }
    if (isCustomizing && !isCode && !isError)  { intent = 'CUSTOMIZING';    confidence = 0.95 }
    if (isBestPractice && !isCode && !isError) { intent = 'BEST_PRACTICES'; confidence = 0.95 }
    // Checked after the more specific overrides above so explicit teaching phrasing ("tell me
    // more about X", "explain X to me") wins even when X happens to also mention an app/table/etc.
    if (isTeachMeKeyword && !isCode && !isError) { intent = 'TEACH_ME'; confidence = 0.9 }
    // Only applies when nothing more specific matched — a generic "write this up as a document"
    // request should not be force-fit into FS_SPEC/FORMS_SPEC/TECH_SPEC.
    let docKeywordHint = false
    if (isGeneralDocKeyword && !isCode && !isError && !isFsKeyword && !isTestKeyword && !isWorkshopPPT) {
      // Kept as a hint only. Previously this set intent='GENERAL_DOC' with a hardcoded
      // confidence of 0.9, which overrode the LLM classifier and sailed past the
      // confidence guard below. Documents are now gated on an explicit UI action, so a
      // phrase in prose no longer decides intent.
      docKeywordHint = true
    }

    const DELIVERABLE_INTENTS_SET = new Set(['FS_SPEC','TECH_SPEC','TEST_CASES','GAP_ANALYSIS','WORKSHOP_PLAN','WORKSHOP_TOPICS','FORMS_SPEC','SLIDE_CONTENT','WORKSHOP_PPT','GENERAL_DOC'])

    // Documents are a deliberate user action, never inferred from prose.
    // deliverableRequested is set by an explicit UI control (button / doc picker); the
    // wizard stages are the follow-up turns of a flow the user already opted into.
    // Without that signal, any deliverable classification is downgraded to a normal
    // answer — so a question that merely MENTIONS a spec gets answered, not turned into
    // a document offer. This replaces the old keyword forcing, which set confidence 0.9
    // from a regex and so bypassed the confidence check below entirely.
    const inDocFlow = docWizardStage === 'confirmed' || docWizardStage === 'gathering'
                   || docWizardStage === 'generate'  || docWizardStage === 'awaiting_confirm'
    if (DELIVERABLE_INTENTS_SET.has(intent) && deliverableRequested !== true && !inDocFlow) {
      intent = 'SAP_QA'
      secondaryIntent = null
    }

    if (DELIVERABLE_INTENTS_SET.has(intent) && confidence < 0.75) {
      intent = 'SAP_QA'
      secondaryIntent = null
    }

    // Tavily fires by default for all SAP questions
    // Only skip for pure conversational messages and memory saves
    const isNonSAPMessage = intent === 'GENERAL' && !isBapiSearch && !isExitSearch && !isNoteSearch && !isExplicitSearchRequest
    let needsSearch = (!isNonSAPMessage || isExplicitSearchRequest) && intent !== 'SAVE_TO_MEMORY'

    // ── TEMPORARY A/B TEST TOGGLE ──────────────────────────────────────────
    // Set env var WANI_DISABLE_SEARCH=true to force ALL search (Tavily general +
    // community + OpenAI) off, to measure what web search actually contributes to
    // answer quality. Native Sonnet self-verification search is NOT affected by
    // this — that's a separate mechanism. Remove this block after the test.
    // Sonnet's own tool would still be able to fire; to test a TRULY search-free
    // answer, also see the enableWebSearch flag note below.
    if (process.env.WANI_DISABLE_SEARCH === 'true') {
      needsSearch = false
    }

    return {
      intent, confidence, secondaryIntent,
      isCode, isError, isCorrection, needsSearch,
      isDocConfirm, isDocDeny,
      isTroubleshoot, isVersionSpecific,
      isBapiSearch, isExitSearch, isNoteSearch, isErrorSearch, isExplicitSearchRequest,
      hasTabularSignal, hasOverloadedTermSignal,
    }
  } catch {
    return {
      intent: 'SAP_QA', confidence: 0.5, secondaryIntent: null,
      isCode: false, isError: false, isCorrection: false, needsSearch: false,
      isDocConfirm: false, isDocDeny: false,
      isTroubleshoot: false, isVersionSpecific: false,
      isBapiSearch: false, isExitSearch: false, isNoteSearch: false, isErrorSearch: false, isExplicitSearchRequest: false,
      hasTabularSignal: false, hasOverloadedTermSignal: false,
    }
  }
}

// ── 2. DETECT MODULE from question ────────────────────────────────────────────
function detectModule(question, intent) {
  const q = question.toUpperCase()
  const modulePatterns = [
    { module: 'PM', patterns: ['PM', 'PLANT MAINT', 'MAINTENANCE ORDER', 'REQUEST MAINTENANCE', 'REPORT MALFUNCTION', 'F1511', 'F1511A', 'F2023', 'IW31', 'IW32', 'IW33', 'IP10', 'IP11', 'EQUI', 'IFLOT', 'MPLA', 'STRATEGY GROUP', 'MAINTENANCE PLAN', 'FUNCTIONAL LOCATION', 'EQUIPMENT', 'EQUIPMENT MASTER', 'IH08', 'IE03', 'IE05', 'MEASUREM', 'MEASUR', 'MEASUREMENT POINT', 'COUNTER READING', 'IMRG', 'IMRC', 'IMPT', 'IK01', 'IK11', 'IK21', 'PYEAR'] },
    { module: 'PP', patterns: ['PP', 'PRODUCTION', 'CO01', 'CO02', 'CO03', 'MD01', 'MD04', 'PRODUCTION ORDER', 'PLANNED ORDER', 'BOM', 'ROUTING', 'WORK CENTER', 'MRP', 'MRP AREA', 'PRODUCTION VERSION'] },
    { module: 'MM', patterns: ['MM', 'MATERIAL', 'MM01', 'MM02', 'ME21N', 'ME51N', 'MIGO', 'PURCHASE ORDER', 'GOODS RECEIPT', 'MATERIAL MASTER', 'VENDOR', 'PURCHASING'] },
    { module: 'SD', patterns: ['SD', 'SALES', 'VA01', 'VA02', 'VF01', 'VL01N', 'SALES ORDER', 'DELIVERY', 'BILLING', 'CUSTOMER ORDER'] },
    { module: 'QM', patterns: ['QM', 'QUALITY', 'QA01', 'QA32', 'MIC', 'INSPECTION LOT', 'INSPECTION POINT', 'CALIBRATION'] },
    { module: 'FI', patterns: ['FI', 'FINANCE', 'FB01', 'F-02', 'GENERAL LEDGER', 'ACCOUNTS PAYABLE', 'ACCOUNTS RECEIVABLE'] },
    { module: 'CO', patterns: ['CO', 'CONTROLLING', 'KS01', 'KP26', 'COST CENTER', 'COST ELEMENT', 'SETTLEMENT', 'COSTING'] },
    { module: 'WM', patterns: ['WM', 'WAREHOUSE', 'LT01', 'LT0A', 'TRANSFER ORDER', 'STORAGE LOCATION'] },
  ]
  // Word-boundary matching — a plain .includes() check let short patterns like 'PP '
  // match inside ordinary words (e.g. "the Fiori APP" silently matched module PP).
  // \b ensures the pattern is a standalone word/phrase, not a substring of something else.
  //
  // Score-based, not first-match-wins — a generic single word (e.g. "MATERIAL", which
  // appears in almost any SAP question) shouldn't beat a specific, decisive T-code or
  // multi-word phrase (e.g. "VF01", "BILLING") just because its module happens to be
  // earlier in the list above. Weight specific signals higher than generic ones.
  let best = null, bestScore = 0
  for (const { module, patterns } of modulePatterns) {
    let score = 0
    for (const p of patterns) {
      if (new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q)) {
        const isTcodeLike = /\d/.test(p)          // e.g. VF01, MM01, IW31 — very specific
        const isPhrase     = p.includes(' ')       // e.g. "SALES ORDER" — fairly specific
        score += isTcodeLike ? 3 : isPhrase ? 2 : 1
      }
    }
    if (score > bestScore) { bestScore = score; best = module }
  }
  return best
}

// ── 3. CONVERSATION CONTEXT — keep last 12 messages, no compression ──────────
// Compression removed — was causing context loss and wrong answers
function getConversationContext(allMessages) {
  const recentMsgs = allMessages.slice(-12)
  return { recentMsgs, summary: '' }
}

// ── 3b. EXCEL/VALIDATION CLASSIFIER — Stage 2 nuanced check via GPT-4o mini ──
// Only fires when Groq flags possible deliverable ambiguity.
// Separates "what type of deliverable" from "is the user ready to generate"
async function classifyExcelIntent(lastMsg, conversationHistory) {
  try {
    const convText = (conversationHistory || [])
      .slice(-6)
      .map(m => `${m.role === 'user' ? 'Consultant' : 'Wani'}: ${m.content.slice(0, 300)}`)
      .join('\n')

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 150,
        temperature: 0,
        messages: [{
          role: 'user',
          content: `Read this SAP consultant conversation and answer two separate questions.

QUESTION 1 — isExcelIntent: Is this conversation about comparing, validating, or tracking MULTIPLE records/fields against each other in a way that would naturally live in rows and columns (a spreadsheet)? Examples: data migration validation, table-by-table comparison, field mapping, gap lists, reconciliation. NOT excel: narrative documents, single explanations, process descriptions, conceptual questions.

QUESTION 2 — readyToGenerate: Has the user given an EXPLICIT instruction to create/generate/build the file NOW? Examples of ready: "create it", "generate the file", "make this for me", "build the macro", "yes go ahead". 
NOT ready: questions like "what will it look like", "how should I structure this", "can we do X", "what format" — these are still clarifying/discussing, even if document-shaped. Asking ABOUT the output is not the same as asking FOR the output.

Conversation:
${convText}

Latest message: "${lastMsg}"

Return ONLY valid JSON: {"isExcelIntent": true/false, "readyToGenerate": true/false, "reasoning": "one short sentence"}`
        }]
      })
    })
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content?.trim() || '{}'
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim())
    return {
      isExcelIntent: parsed.isExcelIntent === true,
      readyToGenerate: parsed.readyToGenerate === true,
      reasoning: parsed.reasoning || '',
    }
  } catch (e) {
    console.error('[EXCEL CLASSIFY] Error:', e.message)
    return { isExcelIntent: false, readyToGenerate: false, reasoning: '' }
  }
}

// ── 3c. AMBIGUITY CLASSIFIER — Stage 2 nuanced check for overloaded terms ────
// Only fires when Groq flags a bare overloaded term (e.g. "code") with no
// disambiguating context. Mirrors classifyExcelIntent — cheap Stage 1 signal,
// then GPT-4o mini makes the actual judgment call so cost stays low on the
// vast majority of questions that were never ambiguous to begin with.
async function classifyAmbiguity(lastMsg, conversationHistory) {
  try {
    const convText = (conversationHistory || [])
      .slice(-6)
      .map(m => `${m.role === 'user' ? 'Consultant' : 'Wani'}: ${m.content.slice(0, 300)}`)
      .join('\n')

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 150,
        temperature: 0,
        messages: [{
          role: 'user',
          content: `An SAP consultant sent a message containing a word that is genuinely overloaded in SAP-consultant speech — most commonly "code", which can mean either:
(a) a T-code / transaction code (e.g. "what's the code for X" → MD50, ME21N, etc.), or
(b) actual ABAP/BAPI program code to do something programmatically.
These two interpretations require completely different answers, so guessing wrong wastes the consultant's time or produces a fabricated answer.

Read the conversation and the latest message. Decide:
1. isAmbiguous: Is it genuinely unclear which meaning is intended? Answer false if the conversation already disambiguates — e.g. the user pasted ABAP earlier, explicitly said "transaction"/"tcode"/"program"/"BAPI", or the context otherwise makes only one reading plausible.
2. clarifyingQuestion: If ambiguous, write ONE short, friendly, specific clarifying question that names the two likely interpretations in plain terms (not just "can you clarify?"). If not ambiguous, return an empty string.

Conversation:
${convText}

Latest message: "${lastMsg}"

Return ONLY valid JSON: {"isAmbiguous": true/false, "clarifyingQuestion": "...", "reasoning": "one short sentence"}`
        }]
      })
    })
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content?.trim() || '{}'
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim())
    return {
      isAmbiguous: parsed.isAmbiguous === true,
      clarifyingQuestion: parsed.clarifyingQuestion || '',
      reasoning: parsed.reasoning || '',
    }
  } catch (e) {
    console.error('[AMBIGUITY CLASSIFY] Error:', e.message)
    return { isAmbiguous: false, clarifyingQuestion: '', reasoning: '' }
  }
}

// ── 4. QUERY REWRITING for search — context-aware ────────────────────────────
async function rewriteForSearch(question, recentContext) {
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 80,
        temperature: 0,
        messages: [{
          role: 'system',
          content: `You rewrite SAP questions into precise search queries for SAP Community and SAP documentation.

The goal is a query specific enough that results match the actual SAP TOPIC, not just generic words. Generic words like "approval", "management", "change", "process", "workflow", "data" match thousands of unrelated SAP results — a query built mostly from those retrieves junk (a question about maintenance approval workflows matching "travel expense approval", etc).

Rules:
- Lead with the SAP module prefix (PP/PM/MM/SD/QM/PM-WCM etc.) AND the specific SAP object/process name, not just the generic activity. E.g. NOT "PM multi-level approval workflow" (too generic) but "PM maintenance order flexible workflow approval SPRO" (names the actual mechanism).
- Include the distinctive technical anchor the question is really about — the specific transaction, table, Fiori app, config area, or SAP-specific feature name — so results can't match on generic words alone.
- If the question is about a niche SAP concept (Management of Change, Work Clearance Management, phase-based maintenance), keep that exact SAP term in the query rather than paraphrasing it into generic words.
- Connect follow-up questions to the conversation context below so a bare "which is best?" carries its real subject.
- Return ONLY the search query, 5-10 words, nothing else.

Conversation context: ${recentContext || 'No previous context'}`
        }, {
          role: 'user',
          content: question
        }]
      })
    })
    const data = await res.json()
    return data.choices?.[0]?.message?.content?.trim() || question
  } catch { return question }
}

// ── 5. TAVILY SEARCH — general web, unrestricted ────────────────────────────
async function tavilySearch(searchQuery, intent) {
  try {
    const key = process.env.TAVILY_API_KEY
    if (!key) { console.error('[TAVILY] No API key'); return [] }

    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: key,
        query: searchQuery,
        search_depth: (intent === 'PROBLEM_ANALYSIS' || intent === 'ERROR_ANALYSIS') ? 'advanced' : 'basic',
        max_results: 7,
        include_answer: false,
        include_raw_content: false,
        // Restricted again, deliberately: unrestricted search kept surfacing tangentially-
        // related results (e.g. a LinkedIn post about Power BI modeling) ranked ABOVE the
        // actually relevant SAP sources, which is worse than not finding them at all —
        // a bad #1 result poisons the whole list since people read top to bottom.
        // Using the real Tavily param this time (include_domains), not the broken
        // 'prefer_domains' from before.
        include_domains: [
          'community.sap.com',
          'blogs.sap.com',
          'help.sap.com',
          'me.sap.com',
          'fioriappslibrary.hana.ondemand.com',
        ],
        max_tokens_per_result: 1000,
      })
    })

    if (!res.ok) {
      const err = await res.text()
      console.error('[TAVILY] Error:', res.status, err.slice(0, 200))
      return []
    }

    const data = await res.json()
    const results = (data.results || []).map(r => ({
      title:   r.title || '',
      url:     r.url   || '',
      snippet: r.content?.slice(0, 1000) || '',
      score:   r.score || 0,
      source:  r.url?.includes('community.sap.com') ? 'SAP Community'
             : r.url?.includes('blogs.sap.com')     ? 'SAP Blog'
             : r.url?.includes('help.sap.com')       ? 'SAP Help'
             : r.url?.includes('me.sap.com')         ? 'SAP Support'
             : r.url?.includes('linkedin.com')       ? 'LinkedIn'
             : 'Web',
    }))

    console.log('[TAVILY] Results:', results.length)
    return results
  } catch (e) {
    console.error('[TAVILY] Exception:', e.message)
    return []
  }
}

// ── 5b. TAVILY SEARCH — SAP Community only (real include_domains restriction) ──
// Runs in parallel with the general search above. Scoped to community.sap.com
// specifically — not SAP Notes, which sit behind the Support Portal login and
// are often only partially retrievable by a search crawler. Community threads
// are fully public and are where practitioner-verified answers to specific
// "I hit this exact problem" questions actually live.
async function tavilySearchNotes(searchQuery) {
  try {
    const key = process.env.TAVILY_API_KEY
    if (!key) return []

    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: key,
        query: searchQuery,
        search_depth: 'basic',
        max_results: 3,
        include_answer: false,
        include_raw_content: false,
        include_domains: ['community.sap.com'], // the real Tavily param for a hard restriction
        max_tokens_per_result: 800,
      })
    })

    if (!res.ok) return []

    const data = await res.json()
    return (data.results || []).map(r => ({
      title:   r.title || '',
      url:     r.url   || '',
      snippet: r.content?.slice(0, 800) || '',
      score:   r.score || 0,
      source:  'SAP Community',
    }))
  } catch (e) {
    console.error('[TAVILY COMMUNITY] Exception:', e.message)
    return []
  }
}

// ── 6. RELEVANCE FILTERING — GPT-4o mini scores Tavily results ───────────────
// ── WEB FETCH — get full content from top Tavily URLs ────────────────────────
// Tavily snippets are short — fetch the actual page for richer content
async function fetchUrlContent(url, maxChars = 3000) {
  try {
    // Only fetch from known safe SAP sources — avoid fetching arbitrary sites
    const safeDomains = [
      'community.sap.com', 'blogs.sap.com', 'help.sap.com',
      'me.sap.com', 'ganeshsapscm.com', 'saplearninghub.plateau.com',
      'sap-press.com', 'sapgurus.com', 'erpgreat.com', 'sapcommunity.com'
    ]
    const isSafe = safeDomains.some(d => url.includes(d))
    if (!isSafe) {
      console.log(`[FETCH] Skipping non-SAP URL: ${url.slice(0, 60)}`)
      return ''
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000) // 5s timeout

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WaniBot/1.0; SAP research)',
        'Accept': 'text/html,application/xhtml+xml',
      }
    })
    clearTimeout(timeout)

    if (!res.ok) return ''

    const html = await res.text()

    // Extract text content from HTML — remove tags, scripts, styles
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim()
      .slice(0, maxChars)

    console.log(`[FETCH] ${url.slice(0, 60)} → ${text.length} chars`)
    return text
  } catch (e) {
    console.log(`[FETCH] Failed: ${url.slice(0, 60)} — ${e.message}`)
    return ''
  }
}

async function filterRelevantResults(results, originalQuestion) {
  if (results.length === 0) return []
  try {
    const listText = results.map((r, i) =>
      `[${i}] Title: ${r.title}\nSnippet: ${r.snippet?.slice(0, 200)}`
    ).join('\n\n')

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 100,
        temperature: 0,
        messages: [{
          role: 'user',
          content: `You are filtering SAP search results. The user's actual question is: "${originalQuestion}"

Score each result 1-5 for whether it genuinely addresses the SAME SAP topic/process the user is asking about — NOT whether it shares keywords.

CRITICAL: shared words are NOT relevance. A question about "PM maintenance approval workflow" and a result about "travel expense approval" both contain "approval" but are about completely different SAP areas — that result scores 1, not 3. A question about "Management of Change in QM/WCM" and a result about "Deletion of Personal Data in Work Clearance Management" share "Management" and "Clearance" but are unrelated topics — score 1. Judge the actual subject matter, not word overlap.

5 = same SAP topic AND directly useful for this exact question
4 = same SAP topic/module, useful context even if not a perfect match
3 = same broad area but only tangentially touches the question
2 = different SAP topic that merely shares some words
1 = unrelated, or matches only on generic words (approval/management/change/process/data)

Return ONLY a JSON array of scores in order, e.g. [4,2,5,1,3,4,2]. No explanation.

Results:
${listText}`
        }]
      })
    })
    const data = await res.json()
    const raw = data.choices?.[0]?.message?.content?.trim() || '[]'
    const scores = JSON.parse(raw.replace(/```json|```/g, '').trim())

    // Keep only score >= 4 (genuinely same-topic), sorted by score desc, max 3.
    // Better to show 1 real link — or none — than 3 that only match on keywords.
    const scored = results
      .map((r, i) => ({ ...r, relevanceScore: scores[i] || 1 }))
      .filter(r => r.relevanceScore >= 4)
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, 3)

    console.log('[FILTER] Tavily results kept after filtering:', scored.length, '/', results.length)
    return scored
  } catch (e) {
    console.error('[FILTER] Error:', e.message)
    // Fallback on error: return nothing rather than unfiltered junk — a wrong
    // link ranked #1 is worse than no link. Empty is the safe failure mode.
    return []
  }
}

// ── BOOK RAG RERANKING / DEDUPLICATION ───────────────────────────────────────
// pgvector remains the broad candidate retriever. This second-stage reranker only scores
// relevance to the exact question and flags true repetition. It never rewrites book content
// or decides SAP correctness. Any Groq failure returns the pgvector candidates unchanged.
function normalizeBookChunkForDedupe(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

function getBookChunkText(chunk) {
  return chunk?.content || chunk?.chunk_text || chunk?.text || ''
}

function removeExactBookDuplicates(chunks) {
  const unique = [], seen = new Set()
  let removed = 0
  for (const chunk of chunks || []) {
    const key = normalizeBookChunkForDedupe(getBookChunkText(chunk))
    if (key && seen.has(key)) { removed++; continue }
    if (key) seen.add(key)
    unique.push(chunk)
  }
  return { unique, removed }
}

async function rerankBookChunksWithMini(question, chunks) {
  if (!Array.isArray(chunks) || chunks.length <= 1 || !process.env.OPENAI_API_KEY) return chunks || []
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3500)
  try {
    const compact = chunks.map((c, i) => {
      const title = c.title || c.book_title || c.doc_name || c.source || 'Unknown book'
      const page = c.page || c.page_number || c.page_num || ''
      const body = getBookChunkText(c).slice(0, 1200)
      return `CHUNK ${i}\nBOOK: ${title}\nPAGE: ${page}\nTEXT: ${body}`
    }).join('\n\n')

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini', temperature: 0, max_tokens: 500,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: `You are a conservative reranker for SAP book excerpts. The user's exact question is:\n\n${question}\n\nFor each chunk, score ONLY how directly useful the excerpt is for answering that exact question. Do not judge whether SAP facts are true and do not add outside knowledge.\n\n5 = directly answers the exact question or contains a decisive fact\n4 = clearly same SAP object/process and materially useful\n3 = related context but not enough to answer\n2 = same broad module but mostly tangential\n1 = unrelated to the actual question\n\nSet duplicate_of to another chunk index ONLY when this chunk repeats essentially the same useful factual content and contributes no meaningful extra condition, exception, scope, app/t-code, or outcome. Similar topic is NOT a duplicate.\n\nReturn ONLY valid JSON in exactly this shape: {"ratings":[{"index":0,"score":5,"duplicate_of":null}]}\nReturn one ratings item for EVERY chunk index from 0 through ${chunks.length - 1}.\n\n${compact}` }]
      })
    })
    if (!response.ok) {
      const errBody = await response.text().catch(() => '')
      console.log('[BOOK RERANK MINI] OpenAI HTTP', response.status, errBody.slice(0, 500), '— keeping pgvector candidates')
      return Object.assign(chunks, { _rerankDetails: { status: 'fallback', reason: `OpenAI mini HTTP ${response.status}: ${errBody.slice(0, 180)}`, ratings: [], keptIndices: chunks.map((_, i) => i) } })
    }
    const data = await response.json()
    const raw = data.choices?.[0]?.message?.content?.trim() || '{}'
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim())
    const ratings = Array.isArray(parsed.ratings) ? parsed.ratings : []
    if (!ratings.length) {
      return Object.assign(chunks, { _rerankDetails: { status: 'fallback', reason: 'OpenAI mini returned no ratings', ratings: [], keptIndices: chunks.map((_, i) => i) } })
    }

    const valid = new Map()
    for (const r of ratings) {
      const index = Number(r.index), score = Number(r.score)
      const duplicateOf = r.duplicate_of == null ? null : Number(r.duplicate_of)
      if (Number.isInteger(index) && index >= 0 && index < chunks.length && Number.isFinite(score) && score >= 1 && score <= 5) {
        valid.set(index, { score, duplicateOf: Number.isInteger(duplicateOf) ? duplicateOf : null })
      }
    }
    if (!valid.size) {
      return Object.assign(chunks, { _rerankDetails: { status: 'fallback', reason: 'OpenAI mini ratings failed validation', ratings: [], keptIndices: chunks.map((_, i) => i) } })
    }

    const ranked = chunks.map((chunk, index) => ({ chunk, index, ...(valid.get(index) || { score: 1, duplicateOf: null }) }))
      .filter(item => !(item.duplicateOf != null && item.duplicateOf >= 0 && item.duplicateOf < chunks.length))
      .sort((a, b) => b.score - a.score || a.index - b.index)

    // Keep all directly useful chunks (4/5), plus at most ONE score-3 context chunk
    // when it is not a duplicate. This preserves useful adjacent book context without
    // flooding Sonnet with tangential excerpts. Score 1/2 chunks remain excluded.
    let kept = ranked.filter(item => item.score >= 4).slice(0, 4)
    const bestContext = ranked.find(item => item.score === 3)
    if (bestContext && kept.length < 4) kept.push(bestContext)
    if (!kept.length && ranked[0]?.score === 3) kept = [ranked[0]]
    const selected = kept.map(item => item.chunk)
    const ratingsForDebug = chunks.map((chunk, index) => {
      const r = valid.get(index) || { score: 1, duplicateOf: null }
      return {
        index,
        score: r.score,
        duplicateOf: r.duplicateOf,
        kept: kept.some(k => k.index === index),
        book: chunk?.source_book || chunk?.book_title || chunk?.source || 'Unknown book',
        page: chunk?.page_number || chunk?.page || chunk?.page_num || '',
        title: chunk?.lesson_title || chunk?.title || '',
        preview: getBookChunkText(chunk).slice(0, 180),
      }
    })
    console.log('[BOOK RERANK MINI]', JSON.stringify({ candidates: chunks.length, ratings: ratingsForDebug, kept: kept.map(r => r.index) }))
    return Object.assign(selected, { _rerankDetails: { status: 'applied', model: 'gpt-4o-mini', ratings: ratingsForDebug, keptIndices: kept.map(r => r.index) } })
  } catch (err) {
    const reason = err.name === 'AbortError' ? 'timeout' : err.message
    console.log('[BOOK RERANK MINI] skipped:', reason, '— keeping pgvector candidates')
    return Object.assign(chunks, { _rerankDetails: { status: 'fallback', reason, ratings: [], keptIndices: chunks.map((_, i) => i) } })
  } finally { clearTimeout(timeout) }
}

// ── 7. BOOK RAG — fetch relevant SAP book chunks from pgvector ────────────────
async function fetchBookChunks(question, detectedModule, userToken) {
  try {
    // sap_book_chunks is Wani's shared server-owned reference corpus, not user data.
    // Using an anon client carrying the end-user JWT made Book RAG subject to
    // authenticated-role RLS/grants and could silently return zero rows even though
    // the same RPC/data works in SQL Editor. The API request is already authenticated
    // before this function is called, so retrieve the shared corpus with Wani's
    // server-side service-role client, exactly like other server-owned resources.
    const bookClient = getSupabase()

    // Generate embedding for the question
    const embeddingRes = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: 'text-embedding-3-small', input: question.slice(0, 8000) })
    })
    const embeddingData = await embeddingRes.json()
    const queryEmbedding = embeddingData.data?.[0]?.embedding
    if (!queryEmbedding) return []

    const { data, error } = await bookClient.rpc('match_sap_book_chunks', {
      query_embedding:  queryEmbedding,
      match_threshold:  0.55,
      match_count:      8,
      filter_module:    detectedModule || null,
      filter_version:   null,
    })

    if (error) { console.error('[BOOK RAG] Error:', error.message); return [] }

    const candidates = data || []
    const { unique: exactUnique, removed: exactRemoved } = removeExactBookDuplicates(candidates)
    const reranked = await rerankBookChunksWithMini(question, exactUnique)
    const rerankDetails = reranked._rerankDetails || { status: 'not-run', ratings: [], keptIndices: exactUnique.map((_, i) => i) }
    console.log('[BOOK RAG] Candidates:', candidates.length, '| exact duplicates removed:', exactRemoved, '| chunks kept:', reranked.length, '| module filter:', detectedModule || 'none')
    return Object.assign(reranked, { _bookRerankMeta: {
      candidates: candidates.length,
      exactRemoved,
      afterExactDedupe: exactUnique.length,
      kept: reranked.length,
      status: rerankDetails.status,
      reason: rerankDetails.reason || '',
      ratings: rerankDetails.ratings || [],
      keptIndices: rerankDetails.keptIndices || [],
    } })
  } catch (e) {
    console.error('[BOOK RAG] Exception:', e.message)
    return []
  }
}

// ── 8. SYNTHESIS — Claude Sonnet merges GPT-4o + its own answer ──────────────
// Mini removed — it was introducing hallucinated table names and technical terms
// Sonnet merges because: better instruction following, less hallucination risk,
// already produced the best standalone answers in testing
async function synthesiseAnswers(sonnetAnswer, geminiAns, originalQuestion, bookChunksText, tavilyText, onChunk) {
  try {
    // Build the analyst prompt with all 4 sources
    const sourcesBlock = []

    if (bookChunksText) {
      sourcesBlock.push(`📚 SAP BOOK DOCUMENTATION (highest authority — always cite with page numbers):
${bookChunksText}`)
    }

    if (tavilyText) {
      sourcesBlock.push(`🔍 WEB SEARCH RESULTS (SAP Community, SAP Help, blogs):
${tavilyText}`)
    }

    if (sonnetAnswer) {
      sourcesBlock.push(`🧠 EXPERT ANSWER 1:\n`
      + sonnetAnswer)
    }

    if (geminiAns) {
      sourcesBlock.push(`🤖 EXPERT ANSWER 2:
${geminiAns}`)
    }

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o',
        max_tokens: 2048,
        temperature: 0.1,
        stream: true,
        messages: [{
          role: 'system',
          content: `You are an expert SAP analyst. You receive a question and multiple sources. Your job is to produce one clean, expert answer using ALL provided sources.

RULES — non-negotiable:
1. USE ALL SOURCES: Use content from ALL sources provided. Do not ignore any source unless it is completely off-topic (different SAP module entirely, completely unrelated process). If a web result touches the topic even partially — cite it.
2. NO OWN KNOWLEDGE: Do not add anything from your own training. Only use what is in the provided sources.
3. BOOK CHUNKS = HIGHEST AUTHORITY: If book documentation covers the topic — cite it with page numbers inline e.g. (Production Planning, p.27). It overrides other sources.
4. CONSULTANT ANSWERS = PRIMARY CONTENT: Use the consultant answers as the main content. They contain the key insights, gotchas, and mechanisms. PRESERVE ALL unique insights — especially gotchas, edge cases, table names, program names, and warnings. Do not drop any point that adds value.
5. WEB RESULTS = ALWAYS CITE: For every Tavily/web result provided — always include at least one reference to it in the answer. Add the URL as an inline citation [Source Title](URL). Even if the web result only partially addresses the question — cite it for further reading.
6. NO GREETINGS: Start directly with the answer. No "Good morning", "Let's dive into", or preamble.
7. NO STEP-BY-STEP FOR CONSULTANTS: Write in consultant prose. Not numbered documentation steps.
8. CONCISE BUT COMPLETE: Remove duplicates. Say each point once. But never drop a unique insight just to be shorter.
9. CITATIONS: Weave citations inline — (Book, p.XX) for books, [Title](URL) for web results.
10. NEVER write model names or source labels in the output. Never write [Claude Sonnet], [Gemini], [Expert Answer 1] or any attribution. Write as one seamless expert voice.`
        }, {
          role: 'user',
          content: 'SAP Question: ' + originalQuestion + '\n\n' + sourcesBlock.join('\n\n---\n\n') + '\n\nProduce one clean expert answer using only the relevant content above:'
        }]
      })
    })

    if (!res.ok) {
      const err = await res.text()
      console.error('[SYNTHESIS] Error:', res.status, err.slice(0, 100))
      onChunk && sonnetAnswer.split(' ').forEach(w => onChunk(w + ' '))
      return sonnetAnswer
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = '', fullText = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const data = line.slice(6).trim()
        if (data === '[DONE]') continue
        try {
          const text = JSON.parse(data)?.choices?.[0]?.delta?.content || ''
          if (text) { fullText += text; onChunk && onChunk(text) }
        } catch {}
      }
    }
    console.log('[SYNTHESIS] Final answer length:', fullText.length)
    return fullText
  } catch (e) {
    console.error('[SYNTHESIS] Exception:', e.message)
    return sonnetAnswer
  }
}


// ── 8b. GEMINI removed from pipeline — confirmed across multiple tests to fabricate specific
// technical claims (wrong field names, invented SAP Notes, invented mechanisms) that got absorbed
// into Sonnet's own answers. Replaced by expanded OpenAI search (see callOpenAISearch in _shared.js).

// ── 9. DOCUMENT WIZARD — gather requirements before generating ────────────────
// Stage tracking: 'confirm' → 'gather' → 'generate'
async function buildDocConfirmMessage(intent, conversationHistory) {
  const docNames = {
    FS_SPEC:      'Functional Specification',
    TECH_SPEC:    'Technical Specification',
    TEST_CASES:   'Test Cases',
    WORKSHOP_PPT: 'Workshop Presentation',
    WORKSHOP_PLAN:'Workshop Plan',
    GAP_ANALYSIS: 'Gap Analysis',
    FORMS_SPEC:   'Forms Specification',
    EXCEL_VALIDATION: 'Excel validation/comparison file',
    GENERAL_DOC:  'Document summarizing what we discussed',
  }
  const docName = docNames[intent] || 'Document'
  return `I've understood that you need a **${docName}**. Should I go ahead and create it?`
}

async function gatherDocRequirements(intent, conversationHistory, userConfirmation) {
  try {
    const convText = conversationHistory
      .slice(-10)
      .map(m => `${m.role === 'user' ? 'Consultant' : 'Wani'}: ${m.content.slice(0, 300)}`)
      .join('\n')

    const docNames = {
      FS_SPEC:      'Functional Specification',
      TECH_SPEC:    'Technical Specification',
      TEST_CASES:   'Test Cases',
      WORKSHOP_PPT: 'Workshop Presentation',
      WORKSHOP_PLAN:'Workshop Plan',
      GAP_ANALYSIS: 'Gap Analysis',
      EXCEL_VALIDATION: 'Excel validation/comparison file',
      GENERAL_DOC:  'Document summarizing what we discussed',
    }
    const docName = docNames[intent] || 'Document'

    const isExcel = intent === 'EXCEL_VALIDATION'
    const excelGuidance = isExcel ? `\n\nFor an Excel validation file specifically, you need to know: exact table/field names being compared, the key/mapping field that links source to target records, sample data format if available, and whether the user wants a macro (VBA) or formula-based (VLOOKUP/Power Query) approach.` : ''

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 300,
        temperature: 0.2,
        messages: [{
          role: 'system',
          content: `You help gather requirements for SAP documents before generating them.
Read the conversation and identify what information is ALREADY known vs what is MISSING.
Ask ONLY for what is missing — never ask for things already mentioned in the conversation.
Format your response as a friendly numbered list of specific questions (max 4 questions).
Be specific to the SAP context discussed.${excelGuidance}`
        }, {
          role: 'user',
          content: `The consultant wants a ${docName}. Based on this conversation, what specific information do I still need?


Conversation:
${convText}

Ask only what's missing. Max 4 questions:`
        }]
      })
    })
    const data = await res.json()
    const questions = data.choices?.[0]?.message?.content?.trim() || ''
    return `Great! To make this **${docName}** complete and accurate, I need a few details:\n\n${questions}`
  } catch (e) {
    console.error('[DOC WIZARD] Requirements error:', e.message)
    return `Great! To create the best possible document, please provide:\n\n1. Which plant / company code scope?\n2. Which SAP version (ECC / S/4HANA)?\n3. Any specific process variants or exceptions?\n4. Should I include integration points with other modules?`
  }
}

// ── 10. GPT-4o streaming ──────────────────────────────────────────────────────
async function streamGPT(systemPrompt, messages, onChunk, model = 'gpt-4o', maxTokens = 4096) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature: 0.1,
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: 'system', content: systemPrompt }, ...messages]
    })
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`GPT error ${res.status}: ${errText.slice(0, 100)}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '', fullText = ''
  let inputTokens = 0, outputTokens = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6).trim()
      if (data === '[DONE]') continue
      try {
        const json = JSON.parse(data)
        const text = json?.choices?.[0]?.delta?.content || ''
        if (json?.usage) {
          inputTokens = json.usage.prompt_tokens || 0
          outputTokens = json.usage.completion_tokens || 0
        }
        if (text) { fullText += text; onChunk && onChunk(text) }
      } catch {}
    }
  }
  return { text: fullText, usage: { inputTokens, outputTokens } }
}

// ── 11. Claude streaming ──────────────────────────────────────────────────────
async function streamClaude(model, systemPrompt, messages, onChunk, maxTokens = 4000, opts = {}) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set')
  // Prompt caching: the fixed instructions (BASE + intent prompt) stay in a cached
  // system block; everything that changes per turn (book passages, search results,
  // case file, mode) moves into the latest user message, so the conversation history
  // before it is cached too. Cached input costs ~10× less than fresh input.
  let system = systemPrompt
  let msgs = messages
  const staticSystem = opts.cacheStatic
  if (staticSystem && typeof systemPrompt === 'string' && systemPrompt.startsWith(staticSystem) && messages.length) {
    const dynamic = systemPrompt.slice(staticSystem.length).trim()
    system = [{ type: 'text', text: staticSystem, cache_control: { type: 'ephemeral' } }]
    msgs = messages.map(m => ({ ...m }))
    const last = msgs[msgs.length - 1]
    if (dynamic && last.role === 'user' && typeof last.content === 'string') {
      last.content = `<wani_context>\nInstructions and sources for THIS answer (they apply on top of your standing instructions):\n${dynamic}\n</wani_context>\n\n${last.content}`
    }
    if (msgs.length >= 2) {
      const prev = msgs[msgs.length - 2]
      if (typeof prev.content === 'string' && prev.content.trim()) {
        prev.content = [{ type: 'text', text: prev.content, cache_control: { type: 'ephemeral' } }]
      }
    }
  }
  const body = {
    model,
    max_tokens: maxTokens,
    system,
    messages: msgs,
    stream: true,
  }
  if (opts.enableWebSearch) {
    body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]
    // Anthropic tool_choice `any` guarantees at least one tool call. Because web_search
    // is the only tool in this request, this guarantees a real verification search on
    // turns Wani explicitly classified as needing live verification.
    // Current models reject a forced tool_choice ("any"/"tool"); ask for the search in
    // the request itself instead and leave the choice on auto.
    if (opts.forceWebSearch) {
      const last = msgs[msgs.length - 1]
      const ask = '\n\n(Verify this with web_search before you answer.)'
      if (typeof last?.content === 'string') last.content += ask
      else if (Array.isArray(last?.content)) last.content = [...last.content, { type: 'text', text: ask.trim() }]
    }
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const errText = await res.text()
    // Safety net for the model upgrade: if the newer model rejects the request (bad request,
    // unknown model, permission), answer with Sonnet 4.5 instead of failing — and log it.
    if (model !== FALLBACK_ANSWER_MODEL && [400, 403, 404].includes(res.status) && !opts._fallback) {
      console.error(`[MODEL_FALLBACK] ${model} → ${FALLBACK_ANSWER_MODEL}: ${res.status} ${errText.slice(0, 200)}`)
      const fallback = await streamClaude(FALLBACK_ANSWER_MODEL, systemPrompt, messages, onChunk, maxTokens, { ...opts, _fallback: true })
      return { ...fallback, fallbackFrom: model }
    }
    throw new Error(`Claude ${res.status}: ${errText.slice(0, 100)}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '', fullText = ''
  let webSearchCount = 0
  let inputTokens = 0, outputTokens = 0
  let cacheCreationTokens = 0, cacheReadTokens = 0
  const webSearchQueries = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6).trim()
      if (data === '[DONE]') continue
      try {
        const json = JSON.parse(data)
        if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
          const text = json.delta.text || ''
          if (text) { fullText += text; onChunk && onChunk(text) }
        }
        // Sonnet's own verification search — server-side tool, Anthropic executes it directly.
        // We just track that it happened for cost/credibility visibility in the debug doc.
        if (json.type === 'content_block_start' && json.content_block?.type === 'server_tool_use' && json.content_block?.name === 'web_search') {
          webSearchCount++
          opts.onActivity?.('active')
        }
        if (json.type === 'content_block_start' && json.content_block?.type === 'web_search_tool_result') {
          opts.onActivity?.('done')
        }
        if (json.type === 'content_block_delta' && json.delta?.type === 'input_json_delta' && json.delta?.partial_json) {
          // Query text streams in as partial JSON on the server_tool_use block — best-effort capture, not critical
        }
        // Token usage: input/cache fields arrive once on message_start; output_tokens
        // arrives (cumulative) on message_delta, most reliably on the final one.
        // Wani doesn't set cache_control anywhere today, so the cache fields will
        // read 0 in practice — captured anyway so the numbers are correct the
        // moment caching is ever introduced, instead of silently under-counting.
        if (json.type === 'message_start' && json.message?.usage) {
          inputTokens = json.message.usage.input_tokens || 0
          cacheCreationTokens = json.message.usage.cache_creation_input_tokens || 0
          cacheReadTokens = json.message.usage.cache_read_input_tokens || 0
        }
        if (json.type === 'message_delta' && json.usage?.output_tokens) {
          outputTokens = json.usage.output_tokens
        }
      } catch {}
    }
  }
  // Per-tier pricing for claude-sonnet-4-5: input $3/MTok, cache write (5m,
  // the default ephemeral duration) $3.75/MTok, cache read $0.30/MTok,
  // output $15/MTok. Only ordinary input + output are ever non-zero today.
  // Per-model pricing (USD per million tokens); unknown models fall back to Sonnet 4.5 prices
  // so cost is over- rather than under-estimated.
  const price = CLAUDE_PRICES[model] || CLAUDE_PRICES['claude-sonnet-5-5']
  const estimatedCostUsd =
    (inputTokens * price.input + cacheCreationTokens * price.cacheWrite + cacheReadTokens * price.cacheRead + outputTokens * price.output) / 1_000_000
  const usage = { inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, estimatedCostUsd }
  return opts.enableWebSearch ? { text: fullText, webSearchCount, webSearchQueries, usage, model } : { text: fullText, usage, model }
}


// Image palettes are server-owned. The client sends only one of the profile
// theme keys; unknown values fall back to Light and are never interpolated into
// prompts directly. This keeps theme customization deterministic and safe.
const IMAGE_THEME_PROFILES = {
  aurora: {
    name: 'Aurora',
    page: 'deep midnight indigo / near-black violet canvas (#0C0A1A to #140B1F)',
    text: 'high-contrast soft lavender and near-white text (#F4F1FF / #CECBF6)',
    accents: 'violet, periwinkle and muted lavender accents (#7F77DD / #AFA9EC); no orange or bright cyan unless semantically necessary',
    cards: 'slightly lighter translucent indigo panels with subtle violet borders',
    footer: 'the same deep midnight indigo background',
  },
  ember: {
    name: 'Ember',
    page: 'deep warm espresso / burnt-brown canvas (#140B08 to #1C0F0A)',
    text: 'high-contrast warm cream text (#FFF0E9 / #F5C4B3)',
    accents: 'coral, terracotta and warm orange accents (#F0997B / #D85A30); avoid purple-blue styling',
    cards: 'slightly lighter warm-brown panels with restrained coral borders',
    footer: 'the same deep warm espresso background',
  },
  graphite: {
    name: 'Graphite',
    page: 'deep neutral graphite / charcoal canvas (#0D0D0C to #141412)',
    text: 'high-contrast warm off-white and light stone text (#F0EFE9 / #D3D1C7)',
    accents: 'silver, slate and restrained warm-gray accents (#B4B2A9 / #888780); avoid purple or saturated colors',
    cards: 'slightly lighter charcoal panels with subtle silver-gray borders',
    footer: 'the same neutral graphite background',
  },
  midnight: {
    name: 'Midnight',
    page: 'jet black canvas (#000000 to #0A0A0B)',
    text: 'high-contrast white and light grey text (#F2F2F3 / #D4D4D8)',
    accents: 'neutral silver and cool grey accents (#A1A1AA / #71717A); no purple, violet or saturated colours',
    cards: 'slightly lighter near-black panels (#111113) with subtle grey borders',
    footer: 'the same jet black background',
  },
  light: {
    name: 'Light',
    page: 'clean white to very pale ice-blue canvas (#FFFFFF / #F5F8FD)',
    text: 'deep navy and dark blue text (#0C3158 / #0C447C)',
    accents: 'SAP-like blue with restrained soft violet accents (#185FA5 / #7F77DD); keep the overall page bright and airy',
    cards: 'white or very pale blue cards with fine blue-gray borders',
    footer: 'very pale ice-blue (#F5F8FD)',
  },
}

function resolveImageTheme(themeKey) {
  const key = typeof themeKey === 'string' && Object.prototype.hasOwnProperty.call(IMAGE_THEME_PROFILES, themeKey)
    ? themeKey
    : 'light'
  return { key, ...IMAGE_THEME_PROFILES[key] }
}

// ── ON-DEMAND HANDOUT — image generation from the already-verified answer.
// This never re-runs RAG, Tavily, or Sonnet. The image model only turns the
// existing answer into a concise handwritten one-page consultant handout.
async function formulateConversationNote(messages, audience = 'consultant') {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured')

  const clean = (Array.isArray(messages) ? messages : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-40)

  if (!clean.length) return ''

  // Keep the complete recent conversation within a bounded request. Later turns remain
  // intact and therefore receive the strongest evidence/priority.
  let budget = 28000
  const selected = []
  for (let i = clean.length - 1; i >= 0 && budget > 0; i--) {
    const text = clean[i].content.trim()
    const take = Math.min(text.length, budget)
    selected.unshift({ role: clean[i].role, content: text.slice(0, take) })
    budget -= take
  }
  const transcript = selected.map((m, i) =>
    `TURN ${i + 1} — ${m.role.toUpperCase()}:\n${m.content}`
  ).join('\n\n')

  const audienceRule = audience === 'customer'
    ? 'Write a client-facing Customer Brief: business-readable, polished and concise. Keep SAP technical identifiers when they matter, but explain them in customer-appropriate language.'
    : 'Write a Consultant Note: technically precise, implementation-useful, and compact. Preserve SAP terminology, identifiers, conditions, caveats, transactions, tables, fields, configuration and troubleshooting details that matter.'

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':`Bearer ${apiKey}` },
    body:JSON.stringify({
      model:'gpt-4o',
      temperature:0,
      max_tokens:1800,
      messages:[
        { role:'system', content:`You formulate the FINAL source text for a one-page Wani SAP note from an entire conversation. The image model will receive your finalized text, so YOU—not the image model—must decide what information matters.

${audienceRule}

NON-NEGOTIABLE CONSOLIDATION RULES:
- Read the whole supplied conversation, not just one question/answer.
- The LATEST assistant answer has the highest authority because later turns often refine or correct earlier answers.
- When later information corrects or supersedes earlier information, use the later version and do not repeat the obsolete version as if still true.
- Preserve every UNIQUE, still-valid, materially useful point from earlier answers. Do not lose an earlier point merely because it is old.
- Remove repetition, conversational filler, apologies, meta-commentary and duplicated explanations.
- Be extremely precise. Prefer compact bullets, short sections, relationships, conditions and distinctions over prose.
- Never invent SAP facts. Use only information present in the conversation.
- Preserve exact T-codes, app IDs, SAP Notes, tables, fields, BAdIs, SPRO paths, quantities and explicit uncertainty.
- If the conversation contains unresolved disagreement or uncertainty, state it rather than silently choosing.
- Do not mention that you summarized a conversation.
- Output ONLY the finalized note content. No JSON, no markdown fences.` },
        { role:'user', content:transcript }
      ]
    })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error?.message || 'Conversation note formulation failed')
  return String(data?.choices?.[0]?.message?.content || '').trim()
}

async function generateHandoutOnDemand(question, answerText, themeKey, messages = []) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured')
  const theme = resolveImageTheme('light')
  const finalizedNote = await formulateConversationNote(messages, 'consultant') || answerText

  const prompt = `Create a single-page portrait handwritten consultant cheat-sheet from the verified SAP answer below.

MANDATORY ART DIRECTION — WHITE ENTERPRISE CONSULTANT NOTE:
- background/canvas MUST be clean white (#FFFFFF) or an almost-white neutral (#FAFBFC). This is a HARD PRODUCT RULE and overrides the workspace/profile theme.
- NEVER use a full-page purple, violet, red, orange, black, charcoal, navy, gradient, cosmic, neon, or other dark/colored background.
- body text must be deep navy / charcoal on white for maximum readability.
- accents may use restrained SAP-like blue, green, yellow, and small muted purple ONLY as local highlights. Accent colors must never become the page background.
- cards/panels must remain white or very pale gray/blue with thin subtle borders.

STYLE AND INFORMATION DENSITY:
- create a professional SAP training handout / senior-consultant sketchnote / technical explainer on WHITE PAPER.
- hand-drawn arrows or small annotations are allowed sparingly, but typography must be clean and highly legible. NO chalkboard aesthetic, neon, glow, cosmic, cyberpunk, nightclub, or generic AI-poster styling.
- prioritize INFORMATION ARCHITECTURE over decoration: diagrams, object trees, process arrows, comparison panels, legends, callout boxes, purpose boxes, key-point boxes, gotchas, and technical relationships should teach the answer visually.
- NEVER turn a detailed SAP answer into a sparse poster. Preserve the useful technical substance, conditions, hierarchy, practical impact, caveats, exceptions, and distinctions.
- aim for 5-8 clearly separated information sections when the verified answer supports them.
- include roughly 90-100% of the substantive information from the FINALIZED CONVERSATION NOTE, shortened into visual phrases rather than deleted.
- if the answer compares multiple transactions/contexts, use side-by-side columns or panels and preserve what is different in each context.
- include purpose, practical impact, key points, important behavior/gotchas, and relationships whenever they exist in the verified answer.
- for a short note, use ONLY the FINALIZED CONVERSATION NOTE. Never add new SAP facts from the image model's own knowledge.
- preserve technical identifiers EXACTLY as supplied (T-codes, app IDs, SAP Notes, tables, fields, BAdIs, SPRO paths). Never invent, alter, or autocorrect them.
- if the verified answer contains uncertainty, preserve that uncertainty visibly.
- use a sensible title size; the title must not consume excessive page space.
- leave the bottom 7-8% COMPLETELY BLANK WHITE for exact Wani branding added later. Do not draw branding yourself.

HARD NEGATIVE RULES:
- no purple/red/dark full-canvas backgrounds
- no gradients or colored page background
- no sparse 3-box/3-panel summary when the answer contains materially more information
- no huge decorative headline or excessive empty space
- no decorative graphics that replace useful SAP information

FINALIZED CONVERSATION NOTE — use this as the sole factual source:
${(finalizedNote || '').slice(0, 12000)}`

  const imageRes = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1.5',
      prompt,
      size: '1024x1536',
      quality: 'medium',
      output_format: 'png',
    }),
  })

  const data = await imageRes.json().catch(() => ({}))
  if (!imageRes.ok) throw new Error(data?.error?.message || 'Handout image generation failed')
  const imageBase64 = data?.data?.[0]?.b64_json
  if (!imageBase64) throw new Error('Image API returned no image data')
  return { imageBase64 }
}

// ── ON-DEMAND CUSTOMER BRIEF — image generation from an already-verified answer.
// Never part of the main RAG/search/Sonnet pipeline.
async function generateVisualOnDemand(question, answerText, themeKey, messages = []) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured')
  const theme = resolveImageTheme('light')
  const finalizedNote = await formulateConversationNote(messages, 'customer') || answerText
  const prompt = `Create a single-page portrait CUSTOMER BRIEF from the verified SAP answer below.

MANDATORY ART DIRECTION — WHITE ENTERPRISE CUSTOMER BRIEF:
- background/canvas MUST be clean white (#FFFFFF) or an almost-white neutral (#FAFBFC). This is a HARD PRODUCT RULE and overrides the workspace/profile theme.
- NEVER use a full-page purple, violet, red, orange, black, charcoal, navy, gradient, cosmic, neon, or other dark/colored background.
- body text must be deep navy / charcoal on white for excellent readability.
- use restrained SAP-like blue as the primary accent; green, yellow, and small muted purple may distinguish concepts only where useful. Never flood the page with one accent color.
- cards/panels must remain white or very pale gray/blue with thin blue-gray borders and subtle separation.

STYLE AND INFORMATION DENSITY:
- premium SAP training infographic + management consulting handout + technical architecture diagram.
- polished, formal, client-facing; NOT handwritten, playful, futuristic, neon, glowing, chalkboard, cosmic, cyberpunk, or generic AI-poster styling.
- prioritize INFORMATION ARCHITECTURE over decoration. DESIGN THE ANSWER VISUALLY instead of putting a short summary on a background.
- use comparison columns, SAP object trees, process diagrams, arrows, legends, callout boxes, purpose boxes, key-point boxes, relationships, and concise explanatory labels whenever supported by the verified answer.
- NEVER reduce a detailed SAP answer into a sparse poster. Preserve major distinctions, transaction contexts, mechanisms, purpose, practical impact, caveats, exceptions, and technical relationships.
- aim for 5-8 clearly separated information sections when the verified answer supports them.
- include roughly 75-90% of the substantive VERIFIED ANSWER, shortened into visual phrases rather than deleted.
- when the answer compares 2-4 SAP contexts, dedicate a clear column/panel to each and retain the differences between them.
- include a compact legend and/or key-takeaways section when it ADDS information rather than merely repeating the panels.
- for detailed answers, prefer a dense but readable customer-workshop handout over a minimalist poster.
- never add facts that are not in the FINALIZED CONVERSATION NOTE.
- preserve SAP technical identifiers EXACTLY as supplied; never invent or autocorrect T-codes, tables, fields, app IDs, BAdIs, SAP Notes, or SPRO paths.
- if uncertainty exists in the verified answer, preserve it visibly.
- use clean professional typography with a sensible title size; the title must not consume excessive vertical space.
- leave the bottom 7-8% COMPLETELY BLANK WHITE for exact Wani branding added later. Do not draw branding yourself.

HARD NEGATIVE RULES:
- no purple/red/dark full-canvas backgrounds
- no gradient or colored page background of any kind
- no sparse 3-panel poster when the verified answer contains substantially more useful information
- no excessive whitespace created by deleting technical content
- no decorative graphics that replace useful SAP information

FINALIZED CONVERSATION NOTE — use this as the sole factual source:
${(finalizedNote || '').slice(0, 12000)}`
  const imageRes = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify({ model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1.5', prompt, size: '1024x1536', quality: 'medium', output_format: 'png' }),
  })
  const data = await imageRes.json().catch(() => ({}))
  if (!imageRes.ok) throw new Error(data?.error?.message || 'Customer brief image generation failed')
  const imageBase64 = data?.data?.[0]?.b64_json
  if (!imageBase64) throw new Error('Image API returned no image data')
  return { imageBase64 }
}

// ── 12. MISC HELPERS ──────────────────────────────────────────────────────────
async function embed(text) {
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: text.slice(0, 8000) })
  })
  const data = await res.json()
  return data.data?.[0]?.embedding || null
}

async function loadGlobalCorrections() {
  try {
    const URL = process.env.SUPABASE_URL
    const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
    if (!URL || !KEY) return []
    const res = await fetch(
      `${URL}/rest/v1/sap_corrections?select=fact&order=created_at.desc&limit=5`,
      { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }
    )
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data) ? data.map(d => d.fact).filter(f => f && f.length > 10) : []
  } catch { return [] }
}

async function saveMemory(userId, fact) {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!url || !key || !userId || !fact) return
  try {
    await fetch(`${url}/rest/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': key, 'Authorization': `Bearer ${key}`, 'Prefer': 'return=minimal' },
      body: JSON.stringify([{ user_id: userId, content: fact, source: 'user_saved', created_at: new Date().toISOString() }])
    })
  } catch(e) { console.error('saveMemory error:', e.message) }
}

// Per-answer cost logging — the numbers from the cost-measurement plan:
// request id, intent, visual mode, model, token breakdown (including cache,
// for when caching is eventually introduced), estimated cost. Fire-and-
// forget in spirit but awaited by the caller (safer in serverless — see
// call site). Requires a `wani_cost_log` table:
//   create table wani_cost_log (
//     id bigint generated always as identity primary key,
//     created_at timestamptz default now(),
//     request_id text, intent text, visual_mode text,
//     provider text default 'anthropic', model text,
//     input_tokens int default 0, output_tokens int default 0,
//     cache_creation_input_tokens int default 0, cache_read_input_tokens int default 0,
//     hidden_json_chars int default 0, visual_data_chars int default 0,
//     anthropic_cost_usd numeric(12,8)
//   );
// Named anthropic_cost_usd (not "total cost") deliberately — this is only
// the Sonnet call. Wani also spends on Groq/Tavily/OpenAI per answer; this
// table doesn't claim to cover those.
async function logUserTokenUsage(userId, provider, model, usage) {
  if (!userId || !usage) return
  const inputTokens = Math.max(0, Number(usage.inputTokens ?? usage.prompt_tokens ?? usage.input_tokens ?? 0) || 0)
  const outputTokens = Math.max(0, Number(usage.outputTokens ?? usage.completion_tokens ?? usage.output_tokens ?? 0) || 0)
  if (!inputTokens && !outputTokens) return
  try {
    const supabase = getSupabase()
    const { error } = await supabase.from('wani_token_usage').insert({
      user_id: userId,
      provider,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    })
    if (error) console.error('[TOKEN_USAGE] Persist failed:', error.message)
  } catch (e) {
    // Telemetry must never break a successful Wani answer.
    console.error('[TOKEN_USAGE] Persist exception:', e.message)
  }
}

async function logCostMetric({ requestId, intent, visualMode, model, usage, hiddenJsonChars, visualDataChars }) {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!url || !key || !usage) return
  try {
    await fetch(`${url}/rest/v1/wani_cost_log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': key, 'Authorization': `Bearer ${key}`, 'Prefer': 'return=minimal' },
      body: JSON.stringify([{
        request_id: requestId, intent, visual_mode: visualMode || 'plain_text',
        provider: 'anthropic', model,
        input_tokens: usage.inputTokens, output_tokens: usage.outputTokens,
        cache_creation_input_tokens: usage.cacheCreationTokens || 0,
        cache_read_input_tokens: usage.cacheReadTokens || 0,
        hidden_json_chars: hiddenJsonChars || 0, visual_data_chars: visualDataChars || 0,
        anthropic_cost_usd: usage.estimatedCostUsd,
      }])
    })
  } catch (e) { console.error('logCostMetric error:', e.message) }
}

async function saveGlobalCorrection(userMsg, assistantMsg, userId) {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b', max_tokens: 150, temperature: 0,
        messages: [{ role: 'user', content: `Extract the corrected SAP fact. Return JSON: {"fact":"clear statement","topic":"1-3 words"} or {"fact":"","topic":""}\nUser: "${userMsg}"\nWrong answer: "${assistantMsg?.slice(0, 300)}"` }]
      })
    })
    const data = await res.json()
    const parsed = JSON.parse(data.choices?.[0]?.message?.content?.replace(/```json|```/g, '').trim() || '{}')
    if (!parsed.fact || parsed.fact.length < 10) return
    const URL = process.env.SUPABASE_URL
    const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
    if (!URL || !KEY) return
    await fetch(`${URL}/rest/v1/sap_corrections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}`, Prefer: 'return=minimal' },
      body: JSON.stringify([{ fact: parsed.fact, topic: parsed.topic, corrected_by: userId || 'anonymous', created_at: new Date().toISOString() }]),
    })
  } catch (err) { console.error('saveCorrection error:', err.message) }
}

async function fetchUserMemories(question, userId) {
  try {
    const url = process.env.SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
    if (!url || !key || !userId) return []
    const words = question.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 3).slice(0, 5)
    if (words.length === 0) return []
    const filters = words.map(w => `content.ilike.*${w}*`).join(',')
    const memUrl = `${url}/rest/v1/memories?user_id=eq.${userId}&or=(${filters})&order=created_at.desc&limit=5`
    const res = await fetch(memUrl, { headers: { 'apikey': key, 'Authorization': `Bearer ${key}` } })
    if (!res.ok) return []
    return await res.json() || []
  } catch (e) { console.error('fetchUserMemories error:', e.message); return [] }
}

async function fetchCodeLibraryIndex(userToken) {
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
    if (!url || !anonKey || !userToken) return []
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${userToken}` } } })
    // Only entries the consultant added to the library; plain analysed programs stay private history.
    let { data, error } = await userClient.from('code_library').select('title,summary').eq('in_library', true).order('created_at', { ascending: false }).limit(40)
    if (error && /in_library/.test(error.message)) ({ data, error } = await userClient.from('code_library').select('title,summary').order('created_at', { ascending: false }).limit(40))
    if (error) { if (!/does not exist|schema cache/i.test(error.message)) console.error('code library error:', error.message); return [] }
    return data || []
  } catch (err) {
    console.error('fetchCodeLibraryIndex error:', err.message)
    return []
  }
}

async function fetchRelevantKnowledge(question, userId, userToken) {
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
    if (!url || !anonKey || !userToken) return []
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${userToken}` } } })
    const queryEmbedding = await embed(question)
    if (!queryEmbedding) return []
    // Saved findings are DECLARATIVE ("Startup Date is mandatory for MTBF…") but the
    // query is a conversational QUESTION. That asymmetry pushes even a correct, same-topic
    // match below a strict 0.75 cutoff — which is why this returned 0 on every real turn.
    // Fetch the top matches unthresholded, then keep those clearing a realistic bar for
    // statement-vs-question similarity. The similarity is attached so the debug doc shows
    // the real scores (no logs needed) and the threshold can be tuned from evidence.
    const KNOWLEDGE_THRESHOLD = 0.45
    const { data, error } = await userClient.rpc('match_wani_knowledge', { query_embedding: queryEmbedding, match_threshold: 0.0, match_count: 5 })
    if (error) { console.error('knowledge search error:', error.message); return [] }
    const rows = data || []
    // The RPC was created directly in Supabase and its return shape isn't guaranteed here.
    // Handle both cases safely:
    //  - if rows carry a similarity/score, keep those clearing KNOWLEDGE_THRESHOLD;
    //  - if they DON'T, the RPC already ordered by relevance, so trust its top rows.
    const hasScore = rows.length > 0 && (rows[0].similarity != null || rows[0].score != null)
    const scored = rows.map(d => ({ ...d, similarity: d.similarity ?? d.score ?? null }))
    const kept = hasScore
      ? scored.filter(d => d.similarity >= KNOWLEDGE_THRESHOLD).slice(0, 3)
      : scored.slice(0, 3)
    return Object.assign(kept, { _allCandidates: scored.map(d => ({ finding: (d.finding||'').slice(0,60), score: d.similarity == null ? 'n/a' : +d.similarity.toFixed(3) })) })
  } catch (err) { console.error('fetchRelevantKnowledge error:', err.message); return [] }
}

async function suggestFinding(messages, module) {
  try {
    const conversation = messages.slice(-10).filter(m => m.role && m.content)
      .map(m => `${m.role === 'user' ? 'Consultant' : 'Wani'}: ${m.content.slice(0, 700)}`).join('\n')

    // This is only a SUGGESTION for the consultant to approve/edit — it never saves
    // automatically. Prefer a reliable structured extractor here so the popup does not
    // silently disappear because a classifier returned prose around the JSON.
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 260,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{
          role: 'user',
          content: `You are deciding whether an SAP consultant conversation has produced ONE useful understanding worth offering to save to Wani's consultant knowledge base.

Return exactly one JSON object.

Use found=true when the conversation contains a specific reusable SAP fact, resolved behavior, implementation decision, gotcha, confirmed distinction, or a correction that materially improves future answers. A consultant correcting Wani and establishing the right behavior is especially worth suggesting.

Use found=false for greetings, unresolved speculation, generic explanations with no reusable insight, or when the latest exchange did not establish anything new.

IMPORTANT:
- This is only a popup suggestion. The consultant will explicitly approve/edit before anything is saved.
- Do not invent a fact. The finding must be directly supported by the conversation.
- Keep finding to one clear standalone sentence.
- Prefer the supplied module when sensible: ${module || 'unknown'}.
- topic should be 1-4 words; object should be the most specific SAP object/app/T-code/table/process mentioned.
- confidence is "verified" only when the consultant explicitly confirmed/corrected it or the exchange clearly established it; otherwise use "candidate".

Shape when found:
{"found":true,"module":"PM","topic":"Fiori Apps","object":"W0017","finding":"specific reusable fact","confidence":"verified"}

Otherwise:
{"found":false}

Conversation:
${conversation}`
        }]
      })
    })

    if (!res.ok) {
      console.error('[SUGGEST FINDING] OpenAI HTTP', res.status)
      return { found: false }
    }
    const data = await res.json()
    const parsed = JSON.parse(data.choices?.[0]?.message?.content?.trim() || '{}')
    if (parsed?.found !== true || !parsed?.finding || String(parsed.finding).trim().length < 12) return { found: false }
    return {
      found: true,
      module: parsed.module || module || 'SAP',
      topic: parsed.topic || 'Consultant Finding',
      object: parsed.object || 'SAP',
      finding: String(parsed.finding).trim(),
      confidence: parsed.confidence === 'verified' ? 'verified' : 'candidate',
    }
  } catch (e) {
    console.error('[SUGGEST FINDING] Exception:', e.message)
    return { found: false }
  }
}

async function getAuthenticatedUser(req) {
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) throw new Error('Missing auth token')
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  const client = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data, error } = await client.auth.getUser()
  if (error || !data?.user?.id) throw new Error('Invalid auth token')
  return { userId: data.user.id, token, userEmail: data.user.email || '' }
}

// ── 13. SUPPLEMENTAL PILL LINKS from clean query ─────────────────────────────
function buildPillLinks(searchQuery) {
  return buildSearchShortcuts(searchQuery)
}

function extractNoteNumbers(results) {
  const notePattern = /\b(?:SAP\s+)?[Nn]ote[s]?\s+#?(\d{6,10})\b|\b(\d{7,10})\b/g
  const found = new Map()
  for (const r of results) {
    const text = `${r.title} ${r.snippet || ''}`
    let match
    while ((match = notePattern.exec(text)) !== null) {
      const num = match[1] || match[2]
      if (num && num.length >= 6 && !found.has(num)) {
        found.set(num, { number: num, url: `https://me.sap.com/notes/${num}`, sourceTitle: r.title })
      }
    }
  }
  return Array.from(found.values()).slice(0, 5)
}

// ── MAIN HANDLER ──────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const requestId = crypto.randomUUID()
  const body = req.body

  // ── EARLY-EXIT: classify_doc — no auth needed ─────────────────────────────
  if (body.action === 'classify_doc') {
    try {
      const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b', max_tokens: 15, temperature: 0,
          messages: [{ role: 'user', content: `Classify this SAP document. Return ONLY one word:\nFUNCTIONAL_SPEC, TEST_SCRIPT, MEETING_NOTES, PROJECT_PLAN, TECHNICAL_SPEC, OTHER\n\nDocument: ${(body.content || '').slice(0, 1000)}` }]
        })
      })
      const groqData = await groqRes.json()
      const docType = groqData.choices?.[0]?.message?.content?.trim().toUpperCase() || 'OTHER'
      const valid = ['FUNCTIONAL_SPEC', 'TEST_SCRIPT', 'MEETING_NOTES', 'PROJECT_PLAN', 'TECHNICAL_SPEC', 'OTHER']
      return res.status(200).json({ docType: valid.includes(docType) ? docType : 'OTHER' })
    } catch { return res.status(200).json({ docType: 'OTHER' }) }
  }

  // ── AUTH ──────────────────────────────────────────────────────────────────
  let authUser
  try {
    authUser = await getAuthenticatedUser(req)
  } catch (e) {
    return res.status(401).json({ error: e.message })
  }
  const { userId, token: userToken, userEmail } = authUser

  // ── ADMIN EMAIL CHECK ─────────────────────────────────────────────────────
  // Server is the single source of truth for admin-only controls and A/B execution.
  const ADMIN_EMAILS = [process.env.ADMIN_EMAIL_1, process.env.ADMIN_EMAIL_2, 'abhishek.ashish.de@gmail.com']
    .filter(Boolean).map(e => e.toLowerCase())
  const isAdmin = ADMIN_EMAILS.includes((userEmail || '').toLowerCase())

  if (body.action === 'admin_status') {
    return res.status(200).json({ isAdmin })
  }

  // ── ACTION: improve_prompt — lightweight preflight only. No RAG/search/quota. ──
  if (body.action === 'improve_prompt') {
    const original = String(body.prompt || '').trim()
    console.log('[PROMPT_IMPROVER] received', { chars: original.length, contextMessages: Array.isArray(body.messages) ? body.messages.length : 0 })
    const simpleContinuation = /^(yes|no|ok|okay|sure|thanks|thank you|correct|right|continue|go ahead|do it|ja|nein|danke)[.! ]*$/i.test(original)
    if (!original || original.length < 8 || simpleContinuation) {
      return res.status(200).json({ suggest:false, reason:'clear_or_continuation' })
    }
    try {
      const context = (Array.isArray(body.messages) ? body.messages : [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-4)
        .map(m => `${m.role.toUpperCase()}: ${m.content.slice(0, 900)}`)
        .join('\n')

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 3500)
      let modelRes
      try {
        modelRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method:'POST', signal:controller.signal,
          headers:{ 'Content-Type':'application/json', 'Authorization':`Bearer ${process.env.OPENAI_API_KEY}` },
          body:JSON.stringify({
            model:'gpt-4o-mini', temperature:0, max_tokens:220,
            response_format:{ type:'json_object' },
            messages:[
              { role:'system', content:`You are Wani's SAP question improver, not a grammar checker.
Return JSON only: {"suggest":boolean,"suggestion":string,"confidence":number,"reason":string}.

Your job is to turn a vague or underspecified SAP question into a more useful SAP question BEFORE Wani answers it.

Suggest ONLY when the rewrite adds meaningful SAP clarity, scope, troubleshooting intent, process context, or retrieval value. Never suggest merely to improve English, grammar, spelling, punctuation, tone, or fluency.

Preserve the user's intent. Never answer the question. Never invent a T-code, table, field, release, configuration, root cause, business scenario, or requirement not supported by the user's words or unambiguous recent context. If two interpretations are plausible, suggest=false.

Examples:
User: "Maintenance order use?"
Return: {"suggest":true,"suggestion":"What is a maintenance order used for in SAP, and what role does it play in the maintenance process?","confidence":0.98,"reason":"Adds useful SAP process scope rather than only correcting grammar."}

User: "How can I checking production version?"
Return: {"suggest":false,"suggestion":"","confidence":0.98,"reason":"The SAP question is already clear; only grammar could be improved."}

User: "I m not sure why i m getting routing not available while creation of a production version"
Return: {"suggest":true,"suggestion":"Why do I get the \"routing not available\" error when creating a production version in SAP, and what should I check in the routing and production-version setup?","confidence":0.97,"reason":"Makes the implied troubleshooting goal explicit."}

Only set suggest=true when confidence >= 0.92. Keep the suggestion concise.` },
              { role:'user', content:`Module hint: ${body.module || 'none'}\nTopic hint: ${body.topic || 'none'}\n\nRECENT CONTEXT:\n${context || '(new conversation)'}\n\nCURRENT PROMPT:\n${original}` }
            ]
          })
        })
      } finally { clearTimeout(timer) }

      if (!modelRes.ok) {
        const providerError = await modelRes.text().catch(() => '')
        console.error('[PROMPT_IMPROVER] openai_http', modelRes.status, providerError.slice(0, 300))
        return res.status(200).json({ suggest:false, reason:'improver_unavailable' })
      }
      const data = await modelRes.json()
      let parsed
      try {
        // GPT-OSS may wrap valid JSON in markdown fences or brief surrounding text.
        // Extract the JSON object defensively instead of rejecting the whole result.
        const raw = String(data?.choices?.[0]?.message?.content || '')
          .replace(/```json/gi, '')
          .replace(/```/g, '')
          .trim()
        const start = raw.indexOf('{')
        const end = raw.lastIndexOf('}')
        if (start < 0 || end <= start) throw new Error('no_json_object')
        parsed = JSON.parse(raw.slice(start, end + 1))
      }
      catch { console.error('[PROMPT_IMPROVER] invalid_json'); return res.status(200).json({ suggest:false, reason:'invalid_result' }) }
      const suggestion = typeof parsed.suggestion === 'string' ? parsed.suggestion.trim() : ''
      const confidence = Number(parsed.confidence || 0)
      console.log('[PROMPT_IMPROVER] decision', { modelSuggest: parsed.suggest === true, confidence, changed: !!suggestion && suggestion.toLowerCase() !== original.toLowerCase(), suggestionChars: suggestion.length, reason: parsed.reason || null })
      if (parsed.suggest !== true || confidence < 0.92 || !suggestion || suggestion.toLowerCase() === original.toLowerCase() || suggestion.length > 700) {
        return res.status(200).json({ suggest:false, reason:parsed.reason || 'not_needed' })
      }
      return res.status(200).json({ suggest:true, suggestion, confidence, reason:parsed.reason || 'clarity' })
    } catch (err) {
      console.error('[PROMPT_IMPROVER] exception', err?.name, err?.message)
      return res.status(200).json({ suggest:false, reason:err?.name === 'AbortError' ? 'timeout' : 'unavailable' })
    }
  }

  // ── ACTION: generate_handout — optional handwritten image made from the
  // already-completed verified answer. No RAG/search/Sonnet rerun. ────────────
  if (body.action === 'generate_handout') {
    try {
      const { question = '', answerText = '', messages = [], themeKey = 'light' } = body
      if (!answerText.trim() && !messages.length) return res.status(400).json({ error: 'Missing conversation content' })
      const result = await generateHandoutOnDemand(question, answerText, themeKey, messages)
      return res.status(200).json(result)
    } catch (err) {
      console.error('[HANDOUT]', err)
      return res.status(500).json({ error: err.message || 'Could not create handout' })
    }
  }

  // ── ACTION: generate_visual — on-demand Customer Brief image from an already-
  // completed verified answer; never part of the main answer pipeline. ─────────
  if (body.action === 'generate_visual') {
    try {
      const { question = '', answerText = '', messages = [], themeKey = 'light' } = body
      if (!answerText.trim() && !messages.length) return res.status(400).json({ error: 'Missing conversation content' })
      const result = await generateVisualOnDemand(question, answerText, themeKey, messages)
      return res.status(200).json(result)
    } catch (err) {
      return res.status(500).json({ error: err.message })
    }
  }

  // ── ACTIONS: store_chunks ─────────────────────────────────────────────────
  if (body.action === 'store_chunks') {
    try {
      const { content, docName, docType } = body
      if (!content) return res.status(400).json({ error: 'Missing content' })
      const supabase = getSupabase()
      await supabase.from('wani_doc_chunks').delete().eq('user_id', userId).eq('doc_name', docName)
      const chunks = []
      const chunkSize = 1200, overlap = 150
      for (let i = 0; i < content.length; i += chunkSize - overlap) {
        const chunk = content.slice(i, i + chunkSize).trim()
        if (chunk.length > 100) chunks.push(chunk)
        if (i + chunkSize >= content.length) break
      }
      let stored = 0
      for (let i = 0; i < Math.min(chunks.length, 50); i++) {
        const embedding = await embed(chunks[i])
        if (!embedding) continue
        await supabase.from('wani_doc_chunks').insert({ user_id: userId, doc_name: docName, doc_type: docType, chunk_index: i, chunk_text: chunks[i], embedding })
        stored++
      }
      return res.status(200).json({ stored, total: chunks.length })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'retrieve_chunks') {
    try {
      const { question, docName } = body
      if (!question) return res.status(200).json({ chunks: [] })
      const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
      const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
      const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${userToken}` } } })

      // Broad/summary questions ("what is this about", "summarize this") don't map well
      // to semantic similarity against any single chunk — go straight to ordered fallback.
      const isBroadSummaryQuestion = /\b(what is this (document|file)?\s*about|summar(y|ize|ise)|overview|what does this (document|file) (say|cover|contain)|main (points|topics)|tell me about this)\b/i.test(question)

      let chunks = []
      if (!isBroadSummaryQuestion) {
        const queryEmbedding = await embed(question)
        if (queryEmbedding) {
          const { data } = await userClient.rpc('match_wani_chunks', { query_embedding: queryEmbedding, match_threshold: 0.70, match_count: 6 })
          chunks = (data || []).map(d => d.chunk_text)
        }
      }

      // Fallback: broad question OR semantic search found nothing — pull the first
      // several chunks in document order instead of leaving the model with nothing.
      if (chunks.length === 0 && docName) {
        const { data: orderedData } = await userClient
          .from('wani_doc_chunks')
          .select('chunk_text')
          .eq('doc_name', docName)
          .order('chunk_index', { ascending: true })
          .limit(6)
        chunks = (orderedData || []).map(d => d.chunk_text)
      }

      return res.status(200).json({ chunks, fallbackUsed: chunks.length > 0 && (isBroadSummaryQuestion || chunks.length === 6) })
    } catch { return res.status(200).json({ chunks: [] }) }
  }

  if (body.action === 'suggest_finding') {
    try {
      const { messages, module } = body
      return res.status(200).json(await suggestFinding(messages || [], module))
    } catch { return res.status(200).json({ found: false }) }
  }

  if (body.action === 'save_finding') {
    try {
      const { module, topic, object, finding, confidence } = body
      if (!finding) return res.status(400).json({ error: 'Missing finding' })
      const supabase = getSupabase()
      // Embed the finding text alone — module/topic/object come from an automatic,
      // sometimes-wrong classification (e.g. a routing/MAPL fact mistagged as "Migration").
      // Prefixing the embedding with those labels pulls the vector away from what a future
      // question will actually look like, and can push real matches below match_threshold.
      const embedding = await embed(finding)
      const { error } = await supabase.from('wani_knowledge').insert({ user_id: userId, module, topic, object, finding, confidence: confidence || 'verified', embedding })
      if (error) throw error
      return res.status(200).json({ saved: true })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'load_knowledge') {
    try {
      const supabase = getSupabase()
      const { data } = await supabase.from('wani_knowledge').select('id, module, topic, object, finding, confidence, created_at').eq('user_id', userId).order('created_at', { ascending: false })
      return res.status(200).json({ entries: data || [] })
    } catch { return res.status(200).json({ entries: [] }) }
  }

  if (body.action === 'delete_finding') {
    try {
      const { id } = body
      if (!id) return res.status(400).json({ error: 'Missing id' })
      const supabase = getSupabase()
      await supabase.from('wani_knowledge').delete().eq('id', id).eq('user_id', userId)
      return res.status(200).json({ deleted: true })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'get_memories') {
    try {
      const supaUrl = process.env.SUPABASE_URL
      const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
      const r = await fetch(`${supaUrl}/rest/v1/memories?user_id=eq.${userId}&order=created_at.desc&limit=50`, { headers: { 'apikey': supaKey, 'Authorization': `Bearer ${supaKey}` } })
      return res.status(200).json({ memories: await r.json() || [] })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'delete_memory') {
    try {
      const { memoryId } = body
      if (!memoryId || !/^[0-9a-f-]{36}$/i.test(String(memoryId))) return res.status(400).json({ error: 'Missing memoryId' })
      const supaUrl = process.env.SUPABASE_URL
      const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
      await fetch(`${supaUrl}/rest/v1/memories?id=eq.${memoryId}&user_id=eq.${userId}`, { method: 'DELETE', headers: { 'apikey': supaKey, 'Authorization': `Bearer ${supaKey}` } })
      return res.status(200).json({ deleted: true })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'save_memory') {
    try {
      const { summary } = body
      if (!summary || !userId) return res.status(400).json({ error: 'Missing data' })
      const supaUrl = process.env.SUPABASE_URL
      const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
      const bullets = summary.split('\n').filter(l => l.trim().length > 10)
      let savedCount = 0
      for (const bullet of bullets.slice(0, 8)) {
        const fact = bullet.replace(/^[-•*]\s*/, '').trim()
        if (!fact) continue
        const keywords = fact.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 4).slice(0, 3)
        if (keywords.length > 0) {
          const filters = keywords.map(w => `content.ilike.*${w}*`).join(',')
          const checkRes = await fetch(`${supaUrl}/rest/v1/memories?user_id=eq.${userId}&or=(${filters})&limit=1`, { headers: { 'apikey': supaKey, 'Authorization': `Bearer ${supaKey}` } })
          const existing = await checkRes.json()
          if (existing?.length > 0) continue
        }
        await saveMemory(userId, fact)
        savedCount++
      }
      return res.status(200).json({ saved: true, count: savedCount })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  if (body.action === 'save_correction') {
    try {
      const { userMsg, assistantMsg } = body
      if (!userMsg || !assistantMsg) return res.status(400).json({ error: 'Missing messages' })
      await saveGlobalCorrection(userMsg, assistantMsg, userId)
      return res.status(200).json({ saved: true })
    } catch (err) { return res.status(500).json({ error: err.message }) }
  }

  // ── STREAMING HANDLER ─────────────────────────────────────────────────────
  const { messages, tone = 'balanced', userName, userRole, userModules = [], docWizardStage, deliverableRequested = false } = body
  const incomingCaseFile = body.caseFile && typeof body.caseFile === 'object' ? body.caseFile : null
  const incomingCaseAt = Number.isInteger(body.caseAt) && body.caseAt >= 0 ? body.caseAt : 0
  const lastMsg = messages?.[messages.length - 1]?.content || ''
  const prevAssistantMsg = [...(messages || [])].reverse().find(m => m.role === 'assistant')?.content || ''

  const hour = new Date().getHours()
  const timeGreeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const firstName = userName?.split(' ')[0] || null
  const isFirstMessage = !messages?.some(m => m.role === 'assistant')

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')

  // Internal diagnostics (debug document, case file) are for admins only — never sent to
  // other users, even though the UI would not display them.
  const send = (data) => {
    if (!isAdmin && data && typeof data === 'object' && 'debugDoc' in data) {
      const { debugDoc: _omit, ...rest } = data
      data = rest
    }
    return res.write(`data: ${JSON.stringify(data)}\n\n`)
  }
  const debugLog = {}  // admin debug info collected throughout
  debugLog.question = lastMsg
  let todayTopicHint = null // e.g. { module: 'PM', count: 6, totalToday: 8 } — used for occasional light callback

  // Builds the debug doc + full pipeline from whatever state exists at the moment it's
  // called. EVERY answer path (clarify, doc-wizard confirm/gather/drop, daily limit, and
  // the main answer) passes its own send() through here so no reply is ever emitted
  // without debug + pipeline attached. Any variable not yet in scope is read off a state
  // bag with safe fallbacks, so early-return paths (before search/RAG ran) still get a
  // valid — if sparser — debug object rather than none.
  const sendDone = (extra = {}, state = {}) => {
    const bookChunks_    = state.bookChunks     || []
    const tavilyFiltered_= state.tavilyFiltered || []
    const relatedLinks_  = state.relatedLinks   || []
    const openAIText_    = state.openAISearchText || ''
    const needsSearch_   = state.needsSearch ?? (debugLog.needsSearch ?? false)
    const intent_        = state.intent || debugLog.intent || extra.docIntent || 'SAP_QA'
    debugLog.totalMs = debugLog.totalMs || null
    const debugDoc_ = state.debugDoc || buildDebugDoc(debugLog, intent_)
    send({
      ...extra,
      type: 'done',
      debugDoc: debugDoc_,
      sourceInfo: {
        intent: intent_,
        routing:        debugLog.routing      || extra.model || 'n/a',
        bookChunks:     debugLog.bookChunks    || bookChunks_.length || 0,
        bookSources:    bookChunks_.map(c => `${c.source_book}, p.${c.page_number}`),
        tavilyRaw:      debugLog.tavilyRaw     || 0,
        tavilyFiltered: debugLog.tavilyFiltered|| tavilyFiltered_.length || 0,
        tavilyNotes:    debugLog.tavilyNotes   || 0,
        openAISources:  debugLog.openAISources || 0,
        relatedLinks:   relatedLinks_.map(r => ({ title: r.title, url: r.url, source: r.source })),
        sonnetVerificationSearches: debugLog.sonnetVerificationSearches || 0,
        needsSearch:    needsSearch_,
        detectedModule: debugLog.detectedModule || null,
        totalMs:        debugLog.totalMs || null,
        pipeline: {
          bookRerank: debugLog.bookRerank || null,
          bookChunkDetails: bookChunks_.map(c => ({
            book: c.source_book, page: c.page_number,
            title: c.lesson_title || '', content: c.content?.slice(0, 400) || '',
          })),
          tavilyResults: tavilyFiltered_.map(r => ({
            source: r.source, title: r.title?.slice(0, 80) || '',
            url: r.url || '', snippet: r.snippet?.slice(0, 300) || '',
          })),
          openAISnippet: openAIText_.slice(0, 500),
          gptAnswer:     debugLog.rawGptAnswer    || '',
          claudeAnswer:  debugLog.rawClaudeAnswer || '',
          mergedAnswer:  debugLog.rawMergedAnswer || '',
        },
      },
    })
  }

  // Renders the debug document from debugLog alone (no path-local variables), so any
  // early-return path can produce a complete, correctly-structured doc. The main answer
  // path populates the same debugLog fields, so both routes render identically.
  const buildDebugDoc = (dl, intentVal) => [
    'WANI DEBUG DOCUMENT',
    `Generated: ${new Date().toISOString()}`,
    `Total time: ${dl.totalMs || 0}ms`,
    '═══════════════════════════════════════════════════════════',
    '',
    '1. QUESTION',
    '─────────────────────────────────────────────────────────',
    dl.question || '(n/a)',
    '',
    '2. CLASSIFICATION (Groq)',
    '─────────────────────────────────────────────────────────',
    `Intent: ${intentVal} (confidence: ${dl.confidence ?? 'n/a'})`,
    `Module detected: ${dl.detectedModule || 'none'}`,
    `needsSearch: ${dl.needsSearch ?? 'n/a'}`,
    `Routing: ${dl.routing || 'n/a'}`,
    `Path: ${dl.answerPath || 'main'}`,
    '',
    '3. BOOK RAG',
    '─────────────────────────────────────────────────────────',
    `Pgvector candidates retrieved: ${dl.bookRerank?.candidates ?? dl.bookChunks ?? 0}`,
    `Exact duplicates removed before mini: ${dl.bookRerank?.exactRemoved ?? 0}`,
    `Candidates sent to GPT-4o mini reranker: ${dl.bookRerank?.afterExactDedupe ?? dl.bookChunks ?? 0}`,
    `GPT-4o mini reranker status: ${dl.bookRerank?.status || 'not available'}${dl.bookRerank?.reason ? ` (${dl.bookRerank.reason})` : ''}`,
    ...((dl.bookRerank?.ratings || []).length
      ? ['GPT-4o mini ratings (5=direct, 4=useful, 3=context, 2=tangential, 1=unrelated):',
         ...dl.bookRerank.ratings.map(r => `    [R${r.index+1}] score ${r.score} — ${r.kept ? 'KEPT → SONNET' : (r.duplicateOf != null ? `DROPPED duplicate of R${r.duplicateOf+1}` : 'DROPPED')} — ${r.book}, p.${r.page}${r.title ? ` — ${r.title}` : ''}        ${r.preview || ''}`)]
      : ['Groq ratings: (not available — reranker did not run or used fallback)']),
    `Chunks transferred to Sonnet: ${dl.bookChunks || 0}`,
    ...(dl.bookChunkList || []).map((c, i) =>
      `[${i+1}] ${c.source_book}, p.${c.page_number}\n    Title: ${c.lesson_title || 'n/a'}\n    Content: ${c.content?.slice(0, 300) || ''}`),
    '',
    '3b. CONSULTANT KNOWLEDGE BASE (wani_knowledge)',
    '─────────────────────────────────────────────────────────',
    `Entries matched: ${dl.knowledgeChunks || 0}`,
    ...(dl.knowledgeList || []).map((k, i) => `[K${i+1}] ${k.module} > ${k.topic} > ${k.object}\n    Finding: ${k.finding}`),
    `All candidates considered (top 5 by similarity, kept if ≥ 0.45):`,
    ...((dl.knowledgeCandidates || []).length
        ? dl.knowledgeCandidates.map(c => `    score ${c.score} — ${c.finding}`)
        : ['    (none returned by match_wani_knowledge — table empty for this user, RLS blocking, or RPC rejected threshold 0)']),
    '',
    '3c. EVIDENCE QUALITY / ROUTING',
    '─────────────────────────────────────────────────────────',
    `RAG/KB score: ${dl.evidenceDecision?.rag?.score ?? 'n/a'} / 1.00`,
    `RAG/KB sufficient: ${dl.evidenceDecision?.rag?.sufficient ?? 'n/a'}`,
    `RAG/KB reason: ${dl.evidenceDecision?.rag?.reason || '(not evaluated)'}`,
    `Pushback/re-verification detected: ${dl.evidenceDecision?.pushback?.detected ?? false}`,
    `Pushback reason: ${dl.evidenceDecision?.pushback?.reason || '(none)'}`,
    `Web candidates shown as Verified Links: ${dl.tavilySelected ?? 0}`,
    `Web candidates sent to Sonnet: ${dl.tavilySentToSonnet ?? 0}`,
    `Answer evidence: ${dl.evidenceDecision?.useTavilyForAnswer ? 'RAG/KB + SELECTED TAVILY' : 'RAG/KB ONLY'}`,
    `Routing reason: ${dl.evidenceDecision?.routingReason || '(not evaluated)'}`,
    ...((dl.evidenceDecision?.tavilyRatings || []).map(r => {
      const src = (dl.tavilyList || [])[r.index] || {}
      const selected = (dl.evidenceDecision?.selectedTavily || []).some(x => x.index === r.index)
      const sent = selected && dl.evidenceDecision?.useTavilyForAnswer
      return `    [T${r.index+1}] score ${r.score.toFixed(2)} | relevance ${r.relevance.toFixed(2)} | authority ${r.authority.toFixed(2)} | support ${r.support.toFixed(2)} — ${sent ? 'SENT TO SONNET' : selected ? 'REFERENCE ONLY' : 'DROPPED'} — ${src.source || 'Web'} — ${src.title || ''}\n        ${r.reason || ''}`
    })),
    '',
    '4. WEB SEARCH',
    '─────────────────────────────────────────────────────────',
    `Query sent: ${dl.searchQuery || dl.question || '(n/a)'}`,
    `Tavily general: ${dl.tavilyRaw ?? 0} raw → ${dl.tavilyFiltered ?? 0} filtered`,
    `Tavily community: ${dl.tavilyNotes ?? 0}`,
    `OpenAI (related links only, not injected): ${dl.openAISources ?? 0}`,
    ...(dl.tavilyList || []).map((r, i) => `[TG${i+1}] ${r.source} — ${r.title}\n    URL: ${r.url}`),
    '',
    '5. SONNET',
    '─────────────────────────────────────────────────────────',
    `Verification searches used: ${dl.sonnetVerificationSearches || 0}${dl.forceSonnetVerification ? ' (MANDATORY)' : ''}`,
    `Models time: ${dl.modelsMs || 0}ms`,
    '',
    '7. FINAL OUTPUT TO USER',
    '─────────────────────────────────────────────────────────',
    dl.finalAnswer || '(see answer above)',
  ].filter(l => l !== undefined).join('\n')

  try {
    // ── DAILY LIMIT CHECK ──────────────────────────────────────────────────
    if (userId && !isAdminEmail(userEmail)) {
      try {
        const supaUrl = process.env.SUPABASE_URL
        const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
        const berlinDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
        const countRes = await fetch(
          `${supaUrl}/rest/v1/conversations?user_id=eq.${userId}&updated_at=gte.${berlinDate}T00:00:00&select=messages,module,topic`,
          { headers: { 'apikey': supaKey, 'Authorization': `Bearer ${supaKey}` } }
        )
        const convs = await countRes.json()
        const todayStr = berlinDate
        const todayCount = (convs || []).reduce((total, conv) => {
          return total + (conv.messages || []).filter(m => {
            if (m.role !== 'user') return false
            if (m.created_at) return m.created_at.startsWith(todayStr)
            return true
          }).length
        }, 0)
        if (todayCount >= 50) {
          debugLog.answerPath = 'daily-limit'
          sendDone({ full: `⏳ You've reached your daily limit of 50 messages. Your limit resets at midnight Berlin time.`, messageCount: 50, dailyLimit: 50, isUnlimited: false, deliverableType: 'NONE', model: 'limit' }, { intent: 'LIMIT' })
          return res.end()
        }

        // Same-day module pattern — only surfaced if there's a genuinely dominant theme
        // today (a real observation, not something to force every conversation).
        const moduleCounts = {}
        for (const conv of (convs || [])) {
          if (!conv.module) continue
          moduleCounts[conv.module] = (moduleCounts[conv.module] || 0) + 1
        }
        const sortedModules = Object.entries(moduleCounts).sort((a, b) => b[1] - a[1])
        if (sortedModules.length > 0 && todayCount >= 4) {
          const [topModule, topCount] = sortedModules[0]
          if (topCount >= 3 && topCount / sortedModules.reduce((s, [, c]) => s + c, 0) >= 0.6) {
            todayTopicHint = { module: topModule, count: topCount, totalToday: todayCount }
          }
        }
      } catch(e) { console.error('Limit check error:', e.message) }
    }

    const t0 = Date.now()

    // Live activity for the waiting screen: each event reports a step Wani is really doing
    // (never a decorative animation), so the user sees which sources are being checked.
    const activity = (id, label, state = 'active') => send({ type: 'activity', id, label, state })
    activity('understand', 'Understanding your question')

    // ── STEP 1: Classify + load corrections in parallel ────────────────────
    // Case memory: full conversation within a character budget (not a fixed last-12).
    const allMessages = (messages || []).filter(m => m.role && m.content?.trim())
    const history = buildHistory(allMessages)
    debugLog.historyKept = history.recentMsgs.length
    debugLog.historyDropped = history.dropped

    // Planner: decides what the message really asks, what to search, which answer
    // mode and audience fit. Skipped for an opening one-line question (nothing to resolve).
    const userTurns = allMessages.filter(m => m.role === 'user').length
    // Large programs pasted earlier: the planner sees their maps and picks the sections
    // this question needs; the answer model then gets map + those sections only.
    const largePrograms = findLargePrograms(allMessages)
    const programMaps = largePrograms.map((p, i) => renderMap(p, i + 1)).join('\n\n')
    debugLog.largePrograms = largePrograms.map(p => ({ name: p.name, lines: p.lineCount, blocks: p.blocks.length }))
    const needsPlan = !!process.env.ANTHROPIC_API_KEY && (userTurns > 1 || lastMsg.length > 600)
    const planPromise = needsPlan
      ? planTurn({ caseFile: incomingCaseFile, recentMsgs: history.recentMsgs, lastMsg, programMaps }).catch(e => { console.warn('[planner]', e.message); return null })
      : Promise.resolve(null)
    // Case file: updated with everything since the last saved case file (including this
    // message), in parallel; awaited just before the answer is written.
    const caseWorthy = !!process.env.ANTHROPIC_API_KEY && (userTurns > 1 || lastMsg.length > 1500)
    const casePromise = caseWorthy
      ? updateCaseFile({ caseFile: incomingCaseFile, newMessages: allMessages.slice(Math.min(incomingCaseAt, Math.max(0, allMessages.length - 1))) })
          .catch(e => { console.warn('[case-file]', e.message); return null })
      : Promise.resolve(null)

    const [classification, globalCorrections, plan] = await Promise.all([
      groqClassify(lastMsg, { deliverableRequested, docWizardStage }),
      loadGlobalCorrections().catch(() => []),
      planPromise,
    ])
    debugLog.plan = plan && { mode: plan.mode, register: plan.register, standalone: plan.standalone, searchQuery: plan.searchQuery, needsWeb: plan.needsWeb, reason: plan.reason }
    if (plan) console.log(`[planner] mode=${plan.mode} register=${plan.register} web=${plan.needsWeb} model=${plan.model} in=${plan.usage?.input_tokens} out=${plan.usage?.output_tokens}`)
    // The question as it stands on its own — used for every retrieval step.
    const retrievalQ = plan?.standalone || lastMsg
    const planMode = plan?.mode || 'quick'

    let { intent, confidence, secondaryIntent, isCorrection, needsSearch, isCode, isError,
          isBapiSearch, isExitSearch, isNoteSearch, isErrorSearch, isExplicitSearchRequest, isDocConfirm, isDocDeny,
          hasTabularSignal, hasOverloadedTermSignal } = classification

    debugLog.intent     = intent
    debugLog.confidence = confidence
    debugLog.needsSearch = needsSearch
    activity('understand', 'Question understood', 'done')

    // ── STEP 1b: Stage 2 Excel/validation classifier ────────────────────────
    // Only fires when Groq flags possible tabular/comparison signal — keeps cost low
    let excelClassification = { isExcelIntent: false, readyToGenerate: false }
    if (hasTabularSignal && !isCode && intent !== 'SAVE_TO_MEMORY') {
      excelClassification = await classifyExcelIntent(lastMsg, messages || []).catch(() => excelClassification)
      debugLog.excelClassify = excelClassification
      if (excelClassification.isExcelIntent) {
        intent = 'EXCEL_VALIDATION'
        confidence = 0.9
      }
    }

    // ── STEP 1c: Stage 2 ambiguity classifier ───────────────────────────────
    // Only fires when Groq flags a bare overloaded term (e.g. "code" with no
    // ABAP/BAPI or T-code context) — keeps cost low on the vast majority of
    // unambiguous questions. If genuinely ambiguous, ask rather than guess —
    // skips the entire RAG/search/synthesis pipeline for a cheap one-line reply.
    let ambiguityClassification = { isAmbiguous: false, clarifyingQuestion: '' }
    if (hasOverloadedTermSignal && !isCode && intent !== 'SAVE_TO_MEMORY' && !isDocConfirm && !isDocDeny
        && docWizardStage !== 'confirmed' && docWizardStage !== 'gathering' && docWizardStage !== 'generate') {
      ambiguityClassification = await classifyAmbiguity(lastMsg, messages || []).catch(() => ambiguityClassification)
      debugLog.ambiguityClassify = ambiguityClassification
      if (ambiguityClassification.isAmbiguous && ambiguityClassification.clarifyingQuestion) {
        send({ type: 'start', intent: 'CLARIFY' })
        send({ type: 'chunk', text: ambiguityClassification.clarifyingQuestion })
        debugLog.answerPath = 'clarify (ambiguity)'
        debugLog.routing = 'gpt4o-mini (clarify)'
        sendDone({ full: ambiguityClassification.clarifyingQuestion, model: 'gpt4o-mini', deliverableType: 'NONE', docWizardStage: null, messageCount: 0, dailyLimit: 50, isUnlimited: false }, { intent: 'CLARIFY' })
        return res.end()
      }
    }

    const isDeliverable = ['FS_SPEC', 'FS_EDIT', 'TECH_SPEC', 'WORKSHOP_PPT', 'EXCEL_VALIDATION', 'GENERAL_DOC'].includes(intent)
    const DELIVERABLE_INTENTS_SET = new Set(['FS_SPEC','FS_EDIT','TECH_SPEC','TEST_CASES','GAP_ANALYSIS','WORKSHOP_PLAN','WORKSHOP_TOPICS','FORMS_SPEC','SLIDE_CONTENT','WORKSHOP_PPT','EXCEL_VALIDATION','GENERAL_DOC'])

    console.log('CLASSIFICATION:', JSON.stringify({ q: lastMsg.slice(0, 60), intent, confidence, needsSearch }))

    // ── STEP 2: DOC WIZARD HANDLING ────────────────────────────────────────
    // Stage 1: Wani detected a doc intent → ask for confirmation
    // EXCEL_VALIDATION has an extra gate: only trigger the wizard if Stage 2
    // classifier confirmed the user is actually ready to generate — never on
    // a clarifying question like "what will the format look like".
    const excelNotReady = intent === 'EXCEL_VALIDATION' && !excelClassification.readyToGenerate
      && docWizardStage !== 'confirmed' && docWizardStage !== 'gathering' && docWizardStage !== 'generate'

    if (DELIVERABLE_INTENTS_SET.has(intent) && !excelNotReady && docWizardStage !== 'confirmed' && docWizardStage !== 'gathering' && docWizardStage !== 'generate') {
      const confirmMsg = await buildDocConfirmMessage(intent, messages || [])
      send({ type: 'start', intent })
      send({ type: 'chunk', text: confirmMsg })
      debugLog.answerPath = 'doc-wizard (confirm)'
      sendDone({ full: confirmMsg, model: 'gpt4o-mini', deliverableType: 'NONE', docWizardStage: 'awaiting_confirm', docIntent: intent, messageCount: 0, dailyLimit: 50, isUnlimited: false }, { intent })
      return res.end()
    }

    // Stage 2: User said yes → gather requirements
    if (docWizardStage === 'confirmed' && isDocConfirm) {
      const requirementsMsg = await gatherDocRequirements(body.docIntent || intent, messages || [], lastMsg)
      send({ type: 'start', intent })
      send({ type: 'chunk', text: requirementsMsg })
      debugLog.answerPath = 'doc-wizard (gathering)'
      sendDone({ full: requirementsMsg, model: 'gpt4o-mini', deliverableType: 'NONE', docWizardStage: 'gathering', docIntent: body.docIntent || intent, messageCount: 0, dailyLimit: 50, isUnlimited: false }, { intent: body.docIntent || intent })
      return res.end()
    }

    // Stage 2: User said no → drop back to Q&A
    if (docWizardStage === 'awaiting_confirm' && isDocDeny) {
      const dropMsg = `No problem — let me know what you'd like to discuss.`
      send({ type: 'start', intent: 'GENERAL' })
      send({ type: 'chunk', text: dropMsg })
      debugLog.answerPath = 'doc-wizard (drop)'
      sendDone({ full: dropMsg, model: 'gpt4o-mini', deliverableType: 'NONE', docWizardStage: null, messageCount: 0, dailyLimit: 50, isUnlimited: false }, { intent })
      return res.end()
    }

    // Stage 3: User answered requirements → set intent to generate
    // docWizardStage === 'gathering' means user just answered the requirement questions
    // docWizardStage === 'generate' means we should now generate the document
    const shouldGenerateDoc = docWizardStage === 'generate' || docWizardStage === 'gathering'

    // ── STEP 3: Conversation context — last 12 messages, no summarization ──
    // How much history goes to the answer model depends on the kind of turn:
    // quick questions need recent context only; investigations, reviews and code
    // need the whole case; rewrites only need the text being rewritten.
    // Earlier large programs → map + planner-chosen sections (full program if the
    // planner is unavailable, so the answer never rests on code it cannot see).
    const answerMessages = largePrograms.length && plan
      ? applyProgramMaps(allMessages, largePrograms, plan.codeSections)
      : allMessages
    debugLog.codeSections = plan?.codeSections || []
    const recentMsgs = planMode === 'quick' && !isCode
      ? buildHistory(answerMessages, 24_000).recentMsgs.slice(-12)
      : planMode === 'rewrite'
        ? buildHistory(answerMessages, 30_000).recentMsgs.slice(-6)
        : buildHistory(answerMessages).recentMsgs
    debugLog.historySent = recentMsgs.length
    // Lightweight, non-LLM context string for search rewriting/module detection —
    // just the last real exchange verbatim. Deliberately not a summarized/compressed
    // version: that approach was removed earlier for causing context loss and wrong
    // answers. Raw recent text can't drift or hallucinate the way a summary can.
    const recentContext = recentMsgs.slice(-2).map(m => `${m.role}: ${m.content.slice(0, 300)}`).join('\n')

    // ── STEP 4: Detect module for RAG filtering ────────────────────────────
    const detectedModule = detectModule(retrievalQ + ' ' + recentContext, intent)
    debugLog.detectedModule = detectedModule

    // ── STEP 5: Fire parallel async operations ─────────────────────────────
    // All kicked off simultaneously — resolve before building system prompt
    const t1 = Date.now()

    // 5a. Book RAG — always fires for SAP Q&A intents, skip for code/deliverables
    const SAP_QA_INTENTS = new Set(['SAP_QA','PROCESS_QA','ERROR_ANALYSIS','PROBLEM_ANALYSIS','CUSTOMIZING','BEST_PRACTICES','FIORI_REC','CODE_ANALYSIS'])
    if (plan && planMode !== 'rewrite' && plan.needsWeb && !isDeliverable) needsSearch = true
    if (planMode === 'rewrite') needsSearch = false
    const bookRagPromise = (!isDeliverable && planMode !== 'rewrite' && (SAP_QA_INTENTS.has(intent) || isBapiSearch || isExitSearch))
      ? fetchBookChunks(retrievalQ, detectedModule, userToken).catch(() => [])
      : Promise.resolve([])

    // 5b. Search query rewrite (context-aware, uses recent real messages)
    const searchQueryPromise = (!isDeliverable && needsSearch)
      ? (plan?.searchQuery ? Promise.resolve(plan.searchQuery) : rewriteForSearch(retrievalQ, recentContext).catch(() => retrievalQ))
      : Promise.resolve(retrievalQ)

    // 5c. User knowledge + memories
    const knowledgePromise = userId ? fetchRelevantKnowledge(retrievalQ, userId, userToken).catch(() => []) : Promise.resolve([])
    const memoriesPromise  = userId ? fetchUserMemories(retrievalQ, userId).catch(() => []) : Promise.resolve([])

    // 5d. Search — Tavily (general + community-only) and OpenAI, all run in parallel,
    // all fed the SAME rewritten, conversation-aware query — not each other's raw
    // last message. A bare follow-up like "which app is best" only makes sense
    // combined with what was asked two messages ago; rewriteForSearch folds that
    // context in once, and every engine gets the same context-aware query.
    let tavilyResultsPromise      = Promise.resolve([])
    let tavilyNotesResultsPromise = Promise.resolve([])
    let openAIResultPromise       = Promise.resolve(null)

    if (!isDeliverable && needsSearch) {
      tavilyResultsPromise      = searchQueryPromise.then(q => tavilySearch(q, intent)).catch(() => [])
      tavilyNotesResultsPromise = searchQueryPromise.then(q => tavilySearchNotes(q)).catch(() => [])
      // OpenAI search lane DISABLED. Measured across real traffic: 0 of 23 returned links
      // were ever cited, it was the most expensive lane, and it was the ONLY source of
      // non-authentic domains (unogeeks.com, ageistechnova.com, myscmhelp.in) — which then
      // got laundered into answers as "solid resources". Tavily lanes are domain-restricted
      // to authentic SAP sources; those now stand alone. Re-enable only behind a domain
      // allow-list if ever needed.
      openAIResultPromise = searchQueryPromise.then(q => callOpenAISearch(q)).catch(() => null)
    }

    // Report each source as it starts and when it returns (side branches; values unchanged).
    if (!isDeliverable && (SAP_QA_INTENTS.has(intent) || isBapiSearch || isExitSearch)) {
      activity('books', 'Searching your SAP books')
      bookRagPromise.then(c => activity('books', c?.length ? `Found ${c.length} relevant passage${c.length === 1 ? '' : 's'} in your SAP books` : 'Checked your SAP books', 'done')).catch(() => {})
    }
    if (!isDeliverable && needsSearch) {
      activity('web', 'Searching SAP Help & SAP Community')
      tavilyResultsPromise.then(r => activity('web', r?.length ? `Found ${r.length} SAP page${r.length === 1 ? '' : 's'}` : 'Searched SAP Help & SAP Community', 'done')).catch(() => {})
      activity('notes', 'Looking for SAP Notes')
      tavilyNotesResultsPromise.then(r => activity('notes', r?.length ? `Found ${r.length} SAP Note result${r.length === 1 ? '' : 's'}` : 'Checked SAP Notes', 'done')).catch(() => {})
    }

    // Consultant's saved code library (Code section). Small per user, so the whole
    // index goes to the model and it judges relevance itself — no keyword matching.
    const codeLibraryPromise = (!isDeliverable && SAP_QA_INTENTS.has(intent) && userToken)
      ? fetchCodeLibraryIndex(userToken).catch(() => [])
      : Promise.resolve([])

    // Consultant's saved findings (numbered solved tickets): the closest ones to this
    // question by meaning; the answer model judges whether they really apply.
    const findingsPromise = (!isDeliverable && planMode !== 'rewrite' && userToken)
      ? fetchRelevantFindings(retrievalQ, userToken).catch(() => [])
      : Promise.resolve([])
    if (!isDeliverable && planMode !== 'rewrite' && userToken) {
      activity('findings', 'Checking your saved findings')
      findingsPromise.then(f => activity('findings', f.length ? `Found ${f.length} related finding${f.length === 1 ? '' : 's'} (${f.map(x => x.number).join(', ')})` : 'Checked your saved findings', 'done')).catch(() => {})
    }

    // ── STEP 6: Resolve all parallel promises ─────────────────────────────
    const [
      bookChunks,
      searchQuery,
      relevantKnowledge,
      userMemories,
      tavilyRaw,
      tavilyNotesRaw,
      openAIResult,
    ] = await Promise.all([
      bookRagPromise,
      searchQueryPromise,
      knowledgePromise,
      memoriesPromise,
      tavilyResultsPromise,
      tavilyNotesResultsPromise,
      openAIResultPromise,
    ])

    const codeLibrary = await codeLibraryPromise
    debugLog.codeLibraryEntries = codeLibrary.length
    const savedFindings = await findingsPromise
    debugLog.findings = savedFindings.map(f => ({ number: f.number, title: f.title, similarity: Math.round((f.similarity || 0) * 1000) / 1000 }))

    const t2 = Date.now()
    debugLog.parallelMs = t2 - t1

    // Preserve reranker audit metadata before any downstream array mutation.
    const bookRerankMeta = bookChunks._bookRerankMeta || null

    // Deduplicate book chunks by source_book + page_number
    const seenChunkKeys = new Set()
    const dedupedBookChunks = bookChunks.filter(c => {
      const key = `${c.source_book}-${c.page_number}`
      if (seenChunkKeys.has(key)) return false
      seenChunkKeys.add(key)
      return true
    })
    // Replace bookChunks with deduped version for all downstream use
    bookChunks.splice(0, bookChunks.length, ...dedupedBookChunks)

    // 5e. Filter Tavily results (after resolving)
    const tavilyFiltered = (tavilyRaw.length > 0)
      ? await filterRelevantResults(tavilyRaw, lastMsg).catch(() => tavilyRaw.slice(0, 3))
      : []

    // 5f. Web fetch top 2 Tavily URLs for full content
    // Runs in parallel for speed — enriches snippets significantly
    if (tavilyFiltered.length > 0) {
      const readCount = Math.min(2, tavilyFiltered.length)
      activity('read', `Reading ${readCount} SAP page${readCount === 1 ? '' : 's'} in full`)
      const fetchPromises = tavilyFiltered.slice(0, 2).map(async (r, i) => {
        const fullContent = await fetchUrlContent(r.url).catch(() => '')
        if (fullContent && fullContent.length > r.snippet.length) {
          tavilyFiltered[i].snippet = fullContent  // Replace short snippet with full content
          console.log(`[FETCH] Enriched result ${i+1}: ${fullContent.length} chars`)
        }
      })
      await Promise.all(fetchPromises)
      activity('read', `Read ${readCount} SAP page${readCount === 1 ? '' : 's'}`, 'done')
    }

    // Filter the community lane through the same relevance check — it was
    // bypassing filtering entirely, which is how off-topic results (e.g. a
    // travel-expense thread for a maintenance-approval question) reached the UI.
    const tavilyNotesFiltered = (tavilyNotesRaw.length > 0)
      ? await filterRelevantResults(tavilyNotesRaw, lastMsg).catch(() => [])
      : []

    // Combine search sources — general Tavily, community Tavily (both filtered), and OpenAI.
    const openAISourcesRaw = (openAIResult?.sources || []).filter(r => r?.url && isApprovedUrl(r.url))
    const openAISources = (openAISourcesRaw.length > 0)
      ? await filterRelevantResults(openAISourcesRaw, lastMsg).catch(() => openAISourcesRaw)
      : []
    const openAISearchText = openAIResult?.text || ''

    // Discovery and answer grounding are separate decisions. Tavily always discovers
    // possible further-reading links for substantive SAP questions, but its content is
    // only allowed into Sonnet when the dynamic evidence judge says internal RAG/KB is
    // insufficient, or when the user is pushing back/re-verifying an earlier answer.
    const tavilyCandidates = [...tavilyFiltered, ...tavilyNotesFiltered].filter((r, i, arr) =>
      r?.url && arr.findIndex(x => x?.url === r.url) === i
    )
    // Combine the two independently retrieved web pools only after each has passed
    // same-topic filtering. Dedupe by URL and retain only Wani-approved SAP domains.
    const webCandidates = [...tavilyCandidates, ...openAISources]
      .filter(r => r?.url && isApprovedUrl(r.url))
      .filter((r, i, arr) => arr.findIndex(x => x.url === r.url) === i)
    const evidenceDecision = await assessEvidenceRouting({
      question: lastMsg,
      messages: allMessages,
      bookChunks,
      knowledgeEntries: relevantKnowledge,
      tavilyResults: webCandidates,
      isCorrection,
    })
    const selectedTavily = attachSelectedTavilyResults(evidenceDecision, webCandidates)
    const knowledgeForPrompt = evidenceDecision.pushback?.detected ? [] : relevantKnowledge

    // Two independent Tavily lanes:
    // - DISPLAY: every result that already passed Wani's same-topic relevance filter
    //   remains eligible for Verified Links. The second evidence judge must never make
    //   authentic, relevant SAP findings disappear from the answer-level UI.
    // - GROUNDING: only evidence-router-selected results may enter Sonnet's prompt.
    // This preserves the product rule: low-rated Tavily findings stay visible but cannot
    // influence the answer.
    const referenceSearchResults = webCandidates
    const selectedGroundingResults = selectedTavily.map(x => x.result)
    const answerSearchResults = evidenceDecision.useTavilyForAnswer ? selectedGroundingResults : []
    const allSearchResults = webCandidates
    const relatedLinks = []

    debugLog.tavilyRaw      = tavilyRaw.length
    debugLog.tavilyFiltered = tavilyFiltered.length
    debugLog.tavilyNotes    = tavilyNotesFiltered.length
    debugLog.openAISources  = openAISources.length
    debugLog.bookChunks     = bookChunks.length
    debugLog.bookRerank      = bookRerankMeta
    debugLog.knowledgeChunks = relevantKnowledge.length
    debugLog.knowledgeSuppressedForPushback = evidenceDecision.pushback?.detected ? relevantKnowledge.length : 0
    debugLog.knowledgeCandidates = relevantKnowledge._allCandidates || []
    debugLog.searchQuery    = searchQuery
    debugLog.evidenceDecision = evidenceDecision
    debugLog.tavilySelected = referenceSearchResults.length
    debugLog.tavilySentToSonnet = answerSearchResults.length
    // List copies for the shared buildDebugDoc renderer (used by all answer paths)
    debugLog.bookChunkList  = bookChunks
    debugLog.knowledgeList  = relevantKnowledge
    debugLog.tavilyList     = webCandidates

    // Search shortcuts are always generated from a compact, context-aware keyword query
    const googleLinks = buildPillLinks(searchQuery)
    const noteRefs    = answerSearchResults.length > 0 ? extractNoteNumbers(answerSearchResults) : []

    // ── STEP 7: Build system prompt ────────────────────────────────────────
    const hasCodeInHistory = allMessages.slice(-12).some(m =>
      /METHOD |CLASS |LOOP AT |SELECT |DATA:|FIELD-SYMBOL|ENDLOOP|ENDIF|FORM |\bFUNCTION\b/i.test(m.content || '')
    )

    const intentPrompt = INTENT_PROMPTS[intent] || INTENT_PROMPTS['SAP_QA']
    const toneAddition = TONE_ADDITIONS[tone] || ''
    let systemPrompt = isDeliverable
      ? intentPrompt + toneAddition
      : BASE_SYSTEM_PROMPT + '\n\n' + intentPrompt + toneAddition
    // Fixed part of the prompt — cached across turns (see streamClaude).
    const cacheStatic = systemPrompt

    if (todayTopicHint && !isDeliverable) {
      systemPrompt += `\n\n📅 TODAY'S PATTERN (background only): This user has asked ${todayTopicHint.count} of their ${todayTopicHint.totalToday} questions today about ${todayTopicHint.module}. You MAY make ONE brief, light, natural callback to this if it genuinely fits the moment — e.g. noticing it's been a real ${todayTopicHint.module} kind of day. Keep it to a single short aside, never a recurring habit — do NOT mention this in every answer, only when it would land naturally, and never force it if the current question doesn't call for it. If in doubt, skip it and just answer.`
    }

    if (intent === 'PROCESS_QA' && secondaryIntent === 'SAP_QA') secondaryIntent = null
    if (secondaryIntent && secondaryIntent !== intent && INTENT_PROMPTS[secondaryIntent]) {
      systemPrompt += `\n\nADDITIONAL REQUEST: After completing the primary task, also provide a ${secondaryIntent.replace(/_/g, ' ')} section. Keep it clearly separated with a "---" divider and heading.`
    }

    const LONG_INTENTS  = new Set(['FS_SPEC','FS_EDIT','TECH_SPEC','TEST_CASES','GAP_ANALYSIS','WORKSHOP_PLAN','WORKSHOP_TOPICS','FORMS_SPEC','SLIDE_CONTENT','EXCEL_VALIDATION','GENERAL_DOC'])
    const SHORT_INTENTS = new Set(['SAP_QA','PROCESS_QA','ERROR_ANALYSIS','FIORI_REC','GENERAL'])
    // Separate from SHORT_INTENTS on purpose: TEACH_ME answers are deliberately
    // longer/deeper and should NOT get the "skip obvious steps, peer-level" tone
    // rules below — but they're exactly the kind of explanatory answer a
    // process_flow/concept_explainer visual helps most, so they ARE eligible
    // for the visual routing decision.
    const VISUAL_ELIGIBLE_INTENTS = new Set([...SHORT_INTENTS, 'TEACH_ME'])
    if (SHORT_INTENTS.has(intent))  systemPrompt += `\n\nAUDIENCE AND TONE: You are speaking to a senior SAP consultant with 10+ years experience. They are mid-project and need the insight, not the manual.
- Skip obvious steps like "enter material number" or "go to transaction"
- Open with the mechanism, the gotcha, or the version-specific behaviour — not a definition
- Write like a colleague who has done this 50 times talking to someone who has done it 20 times
- Never explain what a T-code is. Never add generic SAP background.
- The non-obvious insight is worth 10x more than the obvious step
- If you are uncertain about a T-code or technical term — say "verify in your system" rather than guessing`
    // Must match `useContainer` in the Sonnet branch below: the marker instructions are
    // only sent when the server will also strip the markers. Previously they were sent in
    // every plan mode but only stripped in 'quick', so raw WANI_QUICK/WANI_META blocks
    // reached the user in investigation-style conversations.
    if (VISUAL_ELIGIBLE_INTENTS.has(intent) && planMode === 'quick')  systemPrompt += ANSWER_CONTAINER_PROMPT
    if (LONG_INTENTS.has(intent))   systemPrompt += `\n\nOUTPUT LENGTH: This is a deliverable. Be thorough and complete all sections.`
    if (LONG_INTENTS.has(intent))   systemPrompt += `\n\nNever invent SAP T-codes, table names, BAdI names, or Fiori app IDs. Write "verify in your system" when uncertain.`

    // ── Inject Book RAG chunks ─────────────────────────────────────────────
    if (bookChunks.length > 0) {
      const chunkText = bookChunks.map((c, i) => {
        const versionNote = (c.sap_version && c.sap_version !== 'S4HANA' && c.sap_version !== 'unknown')
          ? ` [${c.sap_version} — verify paths in your S/4HANA system]`
          : ''
        return `[Book ${i+1}] ${c.source_book}, p.${c.page_number}${versionNote}\n${c.lesson_title ? `Topic: ${c.lesson_title}\n` : ''}${c.content}`
      }).join('\n\n---\n\n')
      systemPrompt += `\n\n📚 SAP DOCUMENTATION (from indexed books — use as primary reference):\n${chunkText}\n\nCITATION RULES — MANDATORY:\n- You MUST cite book chunks when they cover the topic. Never state a fact from your own training when the book covers it.\n- Every fact derived from a book chunk MUST include an inline citation: (Book Title, p.XX)\n- If multiple chunks are relevant, cite each one where used\n- Book citations are not optional — they are the primary value Wani provides\n- Example: "The call horizon is configured in IP10 (PM Maintenance Planning, p.129)"`
    }

    // ── Inject the consultant's code library index ─────────────────────────
    if (codeLibrary.length > 0) {
      const lines = codeLibrary.map((e, i) => {
        const s = e.summary || {}
        return `[L${i+1}] ${e.title}\n    Problem: ${s.problem || ''}\n    Approach: ${s.approach || ''}\n    Objects: ${(s.objects || []).join(', ')}\n    Use when: ${s.when_to_use || ''}${s.when_not_to_use ? `\n    Not when: ${s.when_not_to_use}` : ''}${s.standard_alternative ? `\n    Standard alternative: ${s.standard_alternative}` : ''}${typeof s.standard_coverage === 'string' && s.standard_coverage ? ` (standard coverage: ${s.standard_coverage})` : ''}`
      }).join('\n')
      systemPrompt += `\n\n🗂️ CONSULTANT'S CODE LIBRARY (solutions this consultant saved earlier from real programs):\n${lines}\n\nHOW TO USE THE CODE LIBRARY:\n- Standard SAP always comes first. Suggest a saved entry ONLY when (a) it genuinely solves the problem the consultant is describing now AND standard SAP has no real solution for it (or only one whose gaps clearly matter here), or (b) the consultant explicitly asks for a custom / Z solution or for their earlier code. In every other case say nothing about the library — not even that an entry exists.\n- When it does apply: state briefly why standard does not cover it, then one short line such as "You have a saved solution for this in your Code library: <title> — <one-line approach>." Do not paste or reconstruct code.\n- Never invent library entries or details beyond what is listed above.`
    }

    // ── Inject the consultant's saved findings (numbered solved tickets) ───
    if (savedFindings.length > 0) {
      const blocks = savedFindings.map(f => [
        `[${findingLabel(f)}${f.ticket_ref ? ` · customer ticket ${f.ticket_ref}` : ''}] ${f.title}${f.module ? ` (${f.module})` : ''} — status: ${f.status === 'solved' ? 'solved' : f.status === 'root_cause_found' ? 'root cause found, no fix recorded' : 'open'}`,
        f.problem && `Problem: ${f.problem}`,
        f.investigation && `Investigation:\n${String(f.investigation).slice(0, 5000)}`,
        f.root_cause && `Root cause: ${f.root_cause}`,
        f.solution && `Solution: ${f.solution}`,
        f.sap_objects?.length && `SAP objects: ${f.sap_objects.join(', ')}`,
      ].filter(Boolean).join('\n')).join('\n\n')
      systemPrompt += `\n\n🎫 CONSULTANT'S SAVED FINDINGS (investigations this consultant solved earlier on real tickets):\n${blocks}\n\nHOW TO USE SAVED FINDINGS:\n- Use a finding only if it genuinely concerns the same problem or mechanism as the current question; otherwise ignore it and do not mention it.\n- When you use one, name it by its number and date, e.g. "This matches Finding ${savedFindings[0].number}${savedFindings[0].found_on ? ` from ${String(savedFindings[0].found_on).split('-').reverse().join('.')}` : ''}: …", and say what carries over and what may differ for this case.\n- Quote its wording only exactly as written above. Never invent details, steps or fixes the finding does not contain; if it has no solution recorded, say so.`
    }

    // ── Inject verified knowledge ──────────────────────────────────────────
    // These are findings THIS consultant previously confirmed as correct (via the
    // Knowledge Base save flow) — not generic training data or search results.
    // Wani must surface that provenance explicitly rather than blending it in silently.
    if (knowledgeForPrompt.length > 0) {
      systemPrompt += `\n\n📌 VERIFIED FROM REAL PROJECTS — CONFIRMED BY THIS CONSULTANT EARLIER:\n${knowledgeForPrompt.map(k => `- ${k.finding} (${k.module} > ${k.topic} > ${k.object})`).join('\n')}\n\nATTRIBUTION RULE — MANDATORY: These findings came from this consultant's own earlier confirmed discussion, not from books, web search, or your training. Treat them as the highest-priority, authoritative source — they override generic documentation or training knowledge on the same topic. When you use one, say so explicitly and naturally, e.g. "Based on our earlier discussion, this is correct: ..." or "You confirmed this before — ...". Do not present it as if it were a fresh answer or a generic citation.`
    }

    // ── Inject personal memories ───────────────────────────────────────────
    if (userMemories.length > 0) {
      systemPrompt += `\n\n🧠 THIS CONSULTANT'S PERSONAL KNOWLEDGE (always prioritise):\n${userMemories.map(m => `- ${m.content}`).join('\n')}`
    }

    // ── Inject search results ──────────────────────────────────────────────
    // OpenAI search text is NOT injected. Measured across real traffic: 23 links
    // returned over 10 turns, 0 cited in any answer. It contributed ~600 tokens of
    // prompt per turn (67% of all injected search text) for zero measured effect on
    // the answer. Its links are still fetched and surfaced to the user as "related
    // reading" via sourceInfo.relatedLinks — but Sonnet never sees them, so it can
    // never cite a page it did not read.

    if (answerSearchResults.length > 0) {
      const tavilyText = answerSearchResults.map((r, i) =>
        `[T${i+1}] ${r.source} — ${r.title}\n${r.snippet}`
      ).join('\n\n')
      systemPrompt += `\n\nSAP COMMUNITY & BLOGS (selected Tavily evidence — SAP sources only):\n${tavilyText}`
    }

    if (answerSearchResults.length > 0) {
      const sourceRef = answerSearchResults.map((r, i) => `[${i+1}] ${r.title} — ${r.url}`).join('\n')
      systemPrompt += `\n\nSOURCE REFERENCES:\n${sourceRef}\n\nCITATION RULES: Cite sparingly with INLINE [1] [2] markers — only after a specific claim the consultant may want to check. Never attribute in words ("one community answer says…"): the answer is your judgement, the markers point to the evidence. Do NOT add a Sources section at the end. This rule applies identically when you use your own web_search tool mid-answer — those results also get cited inline as [1] [2], never as a manually-typed list of raw URLs at the end of your answer. The UI renders a proper sources panel automatically from whatever you cite inline; a hand-typed link dump duplicates it and looks broken.`
    }

    // If classification says this SAP answer needs live verification, do not leave
    // Sonnet's native search optional. It must independently check the answer on the
    // FIRST turn, even when Book RAG or selected Tavily evidence already exists. This
    // specifically protects exact T-codes, tables, fields, BAdIs, app IDs and behavior
    // claims from an upstream evidence judge being confidently wrong.
    const forceSonnetVerification = !isDeliverable && needsSearch && SAP_QA_INTENTS.has(intent)
    if (forceSonnetVerification) {
      systemPrompt += `\n\n🌐 LIVE VERIFICATION REQUIRED — MANDATORY FOR THIS TURN:\nBefore writing the final answer, you MUST use your native web_search tool at least once. Do not treat Book RAG, Tavily scoring, saved knowledge, or your training memory as a substitute for this independent check. Verify the central SAP mechanism and every exact technical identifier you intend to rely on (especially T-codes, tables/fields, BAdIs, app IDs, SAP Notes, and SPRO paths). If live search conflicts with retrieved context, surface the conflict and prefer directly verified evidence. If a specific identifier cannot be verified, do not present it as fact.`
    }

    if (bookChunks.length===0 && knowledgeForPrompt.length===0 && savedFindings.length===0 && openAISources.length===0 && answerSearchResults.length===0) {
      systemPrompt += `\n\n⚠️ ZERO GROUNDING THIS TURN: no book chunks, no saved knowledge, no search sources — nothing was actually retrieved for this question. You are answering purely from your own training. If the answer requires stating a specific table field, TDOBJECT/TDID value, T-code, BAdI, or other named technical object, you must flag it as unverified ("verify in your system") rather than stating it with confidence — this is the exact situation the grounding rule above exists for.`
    }

    // ── Pushback / correction verification mode ─────────────────────────────
    if (evidenceDecision.pushback?.detected) {
      const disputed = (evidenceDecision.pushback.disputedClaims || []).map((c, i) => `${i+1}. ${c}`).join('\n') || 'The previous answer is being challenged; identify the disputed claim from the conversation.'
      systemPrompt += `

🚨 PUSHBACK / RE-VERIFICATION MODE — MANDATORY:
The user has challenged the previous answer. Treat the previous answer and any matching saved KB finding as UNTRUSTED for this turn. Re-evaluate the claim from evidence; do not defend it merely because you said it before, but equally do not abandon it merely because the user disagrees.

DISPUTED CLAIMS:
${disputed}

EVIDENCE HIERARCHY AND RESPONSE RULES:
- USER DISAGREEMENT IS NOT EVIDENCE. "You're wrong", "are you sure?", or repeated insistence cannot by itself lower a technically supported conclusion.
- Re-evaluate from independent evidence only: book evidence, directly supporting selected web evidence, or your native web_search. Same-topic evidence is not enough; it must support or contradict the disputed mechanism.
- Before stating an exact SAP technical identifier (table-field, T-code, BAdI, SAP Note, Fiori app ID, SPRO path), verify that exact identifier. If it cannot be verified, do not guess another one.
- If independent evidence still supports the previous conclusion, PUSH BACK clearly. Say that you do not think the proposed correction is right for the stated scope/standard SAP, then explain why. Do not say "you may be right" merely to be agreeable.
- If this is a SECOND OR LATER challenge to the same claim and the user has added no new evidence, hold the verified position more firmly. Repetition is not evidence. State what concrete observation/source would change your conclusion.
- If the user supplies a REAL SYSTEM OBSERVATION — e.g. "I tried it", plus the transaction/app, screenshot, field/value, table result, error, configuration, or reproducible steps — treat that as strong system-specific evidence. Investigate whether release/version, customizing, business function, enhancement/custom code, or UI differences explain the mismatch. Do not dismiss observed system behaviour just because generic documentation says otherwise.
- If the user's concrete observation is credible but differs from standard behaviour, say both: what standard SAP does and what their system is demonstrably doing.
- A Note/KBA/table/T-code/source cited by the user is a claim to verify, not automatic proof.
- Change your conclusion only when new evidence warrants it. If the evidence supports a correction, correct the earlier answer plainly and say exactly what changed your mind.
- If evidence remains genuinely mixed, do not capitulate and do not bluff. State the uncertainty and ask for the single concrete system check that would resolve it.`
    }

    if (!evidenceDecision.pushback?.detected && evidenceDecision.clarification?.detected) {
      systemPrompt += `\n\n🔁 THE CONSULTANT IS ASKING AGAIN — the last answer did not make this clear${evidenceDecision.clarification.what ? `: ${evidenceDecision.clarification.what}` : ''}. Answer exactly that, directly and simply, in the first sentence. No defence of earlier answers, no corrections section, no repeated option lists. A few lines are usually enough.`
    }

    // ── Document context ───────────────────────────────────────────────────
    const { documentChunks, documentName, documentType } = body
    if (documentChunks?.length > 0) {
      systemPrompt += `\n\n📄 DOCUMENT CONTEXT: User uploaded "${documentName}" (${documentType})\n${documentChunks.map((c, i) => `[${i+1}] ${c}`).join('\n\n')}`
    } else if (documentName) {
      // A document was uploaded but no chunks came back for this question — say so
      // explicitly instead of leaving the model with zero signal a document exists
      // (which previously led it to silently fabricate an answer).
      systemPrompt += `\n\n📄 DOCUMENT STATUS: User uploaded "${documentName}" but no relevant sections could be retrieved for this question. Do NOT guess or invent what the document contains. Tell the user plainly that you couldn't retrieve relevant content from the document for this question, and ask them to paste the relevant section or rephrase.`
    }

    // ── Anti-hallucination rules ───────────────────────────────────────────
    if (isNoteSearch || intent === 'ERROR_ANALYSIS') {
      systemPrompt += `\n\n⚠️ SAP NOTE RULE: NEVER invent note numbers. Only cite note numbers found in search results above. If none found, tell user to search support.sap.com/notes.`
    }
    if (isExplicitSearchRequest) {
      systemPrompt += `\n\n⚠️ SEARCH RESULT RULE: The user explicitly asked you to find/search for something. Only report items (notes, blogs, articles, links) that actually appear in the search results injected above. Do NOT invent or guess plausible-sounding results dressed up as matches (no "the timing and context match" type hedges). If the search results above are empty or don't contain a real match, say plainly that the search didn't return a relevant result — don't substitute your own guess.`
    }
    if (noteRefs.length > 0) {
      systemPrompt += `\n\n📋 SAP NOTES FOUND:\n${noteRefs.map(n => `- SAP Note ${n.number}: ${n.url}`).join('\n')}`
    }
    if (isBapiSearch) systemPrompt += `\n\n⚠️ BAPI/FM ACCURACY RULE: NEVER invent BAPI or Function Module names. Only state names you are 100% certain exist. Verify in SE37 or https://api.sap.com`
    if (isExitSearch) systemPrompt += `\n\n⚠️ USER EXIT/BAdI RULE: Format as markdown table: Exit/BAdI Name | Type | T-code | What It Controls. Only state exits you are certain exist. Verify in SE84.`

    // ── Global corrections ─────────────────────────────────────────────────
    if (globalCorrections.length > 0) {
      systemPrompt += `\n\n⚠️ VERIFIED CORRECTIONS:\n${globalCorrections.map(c => `- ${c}`).join('\n')}`
    }

    // ── User context ───────────────────────────────────────────────────────
    if (firstName) {
      systemPrompt += `\n\nConsultant: ${firstName}${userRole ? `, ${userRole}` : ''}${userModules?.length ? `, SAP: ${userModules.join('/')}` : ''}.`
    }
    // Note: no scripted greeting injected here — see NO SCRIPTED GREETING /
    // REACT LIKE A COLLEAGUE rules in BASE_SYSTEM_PROMPT (_shared.js).
    // timeGreeting is retained only in case other logic references it.

    // ── Build valid messages ───────────────────────────────────────────────
    // mergeConsecutiveRoles: defense-in-depth against a broken history where
    // two turns of the same role end up back to back with no reply between
    // them (e.g. a client-side bug that lets a follow-up be sent before the
    // previous answer finished saving — see the ordering fix in Brain.jsx's
    // handleSend for the actual root cause this was written to guard
    // against — or an already-broken conversation saved before that fix).
    // The Anthropic API doesn't reject non-alternating roles, but Sonnet
    // given two raw consecutive user turns with nothing in between tends to
    // answer both at once or get confused about which one to prioritize —
    // exactly the "took both questions together" symptom this prevents.
    // Merging (not dropping) keeps both questions' content intact.
    const mergeConsecutiveRoles = (msgs) => {
      const out = []
      for (const m of msgs) {
        const prev = out[out.length - 1]
        if (prev && prev.role === m.role) {
          prev.content = `${prev.content}\n\n${m.content}`
        } else {
          out.push({ ...m })
        }
      }
      return out
    }

    const validMessages = mergeConsecutiveRoles(recentMsgs
      .filter(m => m.role && m.role !== 'system' && m.content?.trim())
      .map(m => ({
        role: m.role,
        content: String(m.content).trim()
      })))

    activity('write', 'Writing the answer')
    send({ type: 'start', intent })
    let fullAnswer = ''
    let modelUsed  = ''
    let containerResult = null
    let usedContainerFormat = false

    const t3 = Date.now()
    debugLog.promptBuildMs = t3 - t2

    // ── STEP 8: MODEL ROUTING ──────────────────────────────────────────────
    //
    // Real ABAP code pasted    → Claude Sonnet only
    // Deliverables (FS/PPT)    → Claude Sonnet only
    // BAPI/FM name questions   → Q&A path (Groq misclassifies as CODE_ANALYSIS)
    // All SAP Q&A              → GPT-4o + Claude Haiku parallel → GPT-4o mini synthesises
    //

    // BAPI/FM question override — names like MEASUREM_POINT_UPD_PYEAR look like
    // code to Groq but are SAP Q&A questions. Override isCode when no code was actually pasted.
    const isBapiFmQuestion = isBapiSearch || isExitSearch ||
      (/\b(function module|bapi|rfc|user exit|badi|enhancement spot|custom logic|custom code|z-program|z program|abap program)\b/i.test(lastMsg) && !body.attachedCode && !/(SELECT |DATA:|LOOP AT|ENDLOOP|METHOD |CLASS |FORM |PERFORM )/i.test(lastMsg))
    const isRealCode = isCode && !isBapiFmQuestion && !evidenceDecision.pushback?.detected

    // ── Case memory + answer mode (non-deliverable answers) ───────────────
    const caseUpdate = await casePromise
    const activeCaseFile = caseUpdate?.caseFile || incomingCaseFile
    if (caseUpdate) {
      send({ type: 'case', caseFile: caseUpdate.caseFile })
      console.log(`[case-file] model=${caseUpdate.model} in=${caseUpdate.usage?.input_tokens} out=${caseUpdate.usage?.output_tokens} is_case=${caseUpdate.caseFile?.is_case}`)
    }
    debugLog.caseFile = activeCaseFile
    if (!isDeliverable && !shouldGenerateDoc) {
      const caseText = caseFileText(activeCaseFile)
      if (caseText) {
        systemPrompt += `\n\n🗂️ CASE FILE — running memory of this conversation${history.dropped ? ` (the ${history.dropped} oldest messages are no longer shown; this file carries what they established)` : ''}. Use it to stay on the case. If it conflicts with the messages themselves, the messages win.\n${caseText}`
      }
      const modeText = modePrompt(plan)
      if (modeText) systemPrompt += `\n\n${modeText}`
      if (plan?.standalone && plan.standalone !== lastMsg) {
        systemPrompt += `\n\nWHAT THE LATEST MESSAGE ASKS (resolved against the conversation): ${plan.standalone}`
      }
    }

    const isComplexAbap = isRealCode && (
      /\b(CLASS|INTERFACE|BADI|ENHANCEMENT|METHOD\s+\w+|CALL METHOD)\b/i.test(systemPrompt) ||
      /\b(risk|vulnerabilit|impact|performance|optimi[sz]e)\b/i.test(lastMsg)
    )
    const isComplexDeliverable = ['FS_SPEC', 'TECH_SPEC', 'WORKSHOP_PPT', 'GENERAL_DOC'].includes(intent)
    const isMeaningfulQuery = lastMsg.trim().split(/\s+/).length >= 4 || (!!plan && allMessages.length > 1)

    if (isRealCode || isComplexAbap) {
      // Real ABAP code pasted → Claude Sonnet only
      send({ type: 'model_label', label: 'by Claude Sonnet' })
      const codeResult = await streamClaude(ANSWER_MODEL, systemPrompt, validMessages, chunk => send({ type: 'chunk', text: chunk }), 8000, { cacheStatic })
      fullAnswer = codeResult.text
      debugLog.tokenUsage = codeResult.usage
      debugLog.tokenProvider = 'anthropic'
      debugLog.tokenModel = codeResult.model || ANSWER_MODEL
      modelUsed = 'claude-sonnet'
      debugLog.routing = 'claude-sonnet (code)'
      debugLog.rawClaudeAnswer = fullAnswer
      debugLog.enrichedPromptSnippet = systemPrompt.slice(0, 2000)

    } else if (intent === 'EXCEL_VALIDATION' && shouldGenerateDoc) {
      // Excel/macro/VBA generation → GPT-4o only (better at formulas, VBA syntax, tabular logic)
      send({ type: 'model_label', label: 'by GPT-4o' })
      const gptResult = await streamGPT(systemPrompt, validMessages, chunk => send({ type: 'chunk', text: chunk }), 'gpt-4o', 16000)
      fullAnswer = gptResult.text
      debugLog.tokenUsage = gptResult.usage
      debugLog.tokenProvider = 'openai'
      debugLog.tokenModel = 'gpt-4o'
      modelUsed = 'gpt4o'
      debugLog.routing = 'gpt4o (excel/macro)'

    } else if (isComplexDeliverable || shouldGenerateDoc) {
      // Deliverables → Claude Sonnet only
      send({ type: 'model_label', label: 'by Claude Sonnet' })
      const deliverableResult = await streamClaude(ANSWER_MODEL, systemPrompt, validMessages, chunk => send({ type: 'chunk', text: chunk }), 16000, { cacheStatic })
      fullAnswer = deliverableResult.text
      debugLog.tokenUsage = deliverableResult.usage
      debugLog.tokenProvider = 'anthropic'
      debugLog.tokenModel = deliverableResult.model || ANSWER_MODEL
      modelUsed = 'claude-sonnet'
      debugLog.routing = 'claude-sonnet (deliverable)'
      debugLog.rawClaudeAnswer = fullAnswer
      debugLog.rawMergedAnswer = fullAnswer
      debugLog.enrichedPromptSnippet = systemPrompt.slice(0, 2000)

    } else if (isMeaningfulQuery) {
      // ALL SAP Q&A → Sonnet answers directly. Tavily content is gated by the
      // evidence judge; selected Tavily links are retained separately for further reading.
      modelUsed = 'sonnet-direct'
      debugLog.routing = evidenceDecision.useTavilyForAnswer
        ? 'sonnet-direct (RAG/KB + selected Tavily evidence)'
        : 'sonnet-direct (RAG/KB only; Tavily retained for references)'

      // Build enriched system prompt with books and Tavily baked in
      let enrichedSystemPrompt = systemPrompt

      // Inject book chunks directly into Sonnet's prompt
      if ((bookChunks || []).length > 0) {
        const bookText = bookChunks.map((c, i) =>
          `[Book ${i+1}] ${c.source_book}, p.${c.page_number}${c.lesson_title ? ` — ${c.lesson_title}` : ''}\n${c.content}`
        ).join('\n\n')
        enrichedSystemPrompt += `\n\n📚 SAP BOOK DOCUMENTATION — cite these with page numbers inline:\n${bookText}\n\nWhen using book content, cite it as: (${bookChunks[0]?.source_book || 'Book'}, p.XX)`
      }

      // Inject only dynamically selected Tavily evidence when internal RAG/KB
      // was judged insufficient or pushback/re-verification was detected.
      if (answerSearchResults.length > 0) {
        const tavilyText = answerSearchResults.map((r, i) =>
          `[Web ${i+1}] ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 1000)}`
        ).join('\n\n')
        enrichedSystemPrompt += `\n\n🔍 SELECTED WEB EVIDENCE (Tavily + OpenAI) — cite relevant ones with URL inline:\n${tavilyText}\n\nWhen using web content, cite it as: [Title](URL)`
      }

      // Unconditional — reaches Sonnet even when Tavily/OpenAI found nothing and only
      // Sonnet's own native search succeeds, which is exactly the case that produced a
      // raw hand-typed URL dump at the end of an answer before this was added.
      enrichedSystemPrompt += `\n\nIf you use your own web_search tool during this answer, cite what you find inline as [1] [2] etc., the same as any other source — never as a manually-typed list of raw URLs at the end of your answer. The UI builds a sources panel automatically from inline citations; a hand-typed link list duplicates and breaks that.`

      send({ type: 'model_label', label: 'by Claude Sonnet' })

      const useContainer = VISUAL_ELIGIBLE_INTENTS.has(intent) && planMode === 'quick'
      usedContainerFormat = useContainer

      // Four-phase server-side buffering so the client never sees raw marker
      // text, in either direction, while still getting BOTH the quick answer
      // and the full answer as a live, word-by-word stream (not a single
      // lump dropped in once a marker closes):
      //   'quick_waiting'   — buffering from the very start until the quick-
      //                       answer OPENING marker arrives. Normally this
      //                       is the first few tokens, so effectively no
      //                       visible delay. A safety cap gives up and
      //                       treats everything as normal answer text if
      //                       Sonnet never opens the block at all.
      //   'quick_streaming' — the quick answer's own content is now
      //                       streaming live, forwarded as incremental
      //                       'quick_answer' events exactly the way 'chunk'
      //                       events already work for the full answer — the
      //                       reader watches it get typed, not pasted in.
      //                       Holds back only the last few characters to
      //                       detect the closing marker before it leaks
      //                       into visible text. A second safety cap covers
      //                       "opened but never closed".
      //   'answer'          — forward everything live except the last
      //                       (marker-length) characters, held back just
      //                       long enough to detect the trailing meta
      //                       marker starting before it's already on screen.
      //   'meta'            — stop forwarding entirely; nothing after the
      //                       meta marker (the raw references/follow-ups
      //                       JSON) ever reaches the client as visible text.
      let streamAccum = ''
      let sentPos = 0
      let phase = useContainer ? 'quick_waiting' : 'answer'
      const QUICK_SAFETY_CAP = 800 // chars — give up waiting past this if no marker shows up
      const QUICK_HOLDBACK = QUICK_MARKER_END.length
      const HOLDBACK = META_MARKER_START.length
      const onChunk = (chunk) => {
        if (phase === 'meta') return
        streamAccum += chunk

        if (phase === 'quick_waiting') {
          const startIdx = streamAccum.indexOf(QUICK_MARKER_START)
          if (startIdx !== -1) {
            phase = 'quick_streaming'
            sentPos = startIdx + QUICK_MARKER_START.length
          } else if (streamAccum.length > QUICK_SAFETY_CAP) {
            // Never opened — stop waiting, treat everything buffered so far
            // as normal answer text.
            phase = 'answer'
            sentPos = 0
          } else {
            return
          }
        }

        if (phase === 'quick_streaming') {
          const endIdx = streamAccum.indexOf(QUICK_MARKER_END, sentPos)
          if (endIdx !== -1) {
            const finalPiece = streamAccum.slice(sentPos, endIdx)
            if (finalPiece) send({ type: 'quick_answer', text: finalPiece })
            sentPos = endIdx + QUICK_MARKER_END.length
            phase = 'answer'
          } else {
            const safeUpTo = Math.max(sentPos, streamAccum.length - QUICK_HOLDBACK)
            if (safeUpTo > sentPos) {
              send({ type: 'quick_answer', text: streamAccum.slice(sentPos, safeUpTo) })
              sentPos = safeUpTo
            }
            if (streamAccum.length > QUICK_SAFETY_CAP * 3) {
              // Opened but never closed within a sane length — stop waiting.
              phase = 'answer'
            } else {
              return
            }
          }
        }

        if (phase === 'answer') {
          const idx = streamAccum.indexOf(META_MARKER_START, sentPos)
          if (idx !== -1) {
            const toSend = streamAccum.slice(sentPos, idx)
            if (toSend) send({ type: 'chunk', text: toSend })
            sentPos = idx
            phase = 'meta'
            // The visible answer just finished but generation hasn't —
            // Sonnet is still writing the trailing references/follow-ups
            // JSON. Without this, the cursor just sits there for a moment
            // looking stalled/broken. One-shot signal, not a heartbeat.
            send({ type: 'finalizing' })
            return
          }
          const safeUpTo = Math.max(sentPos, streamAccum.length - HOLDBACK)
          if (safeUpTo > sentPos) {
            send({ type: 'chunk', text: streamAccum.slice(sentPos, safeUpTo) })
            sentPos = safeUpTo
          }
        }
      }

      // Sonnet answers directly — THIS is the final answer, streamed live.
      // Native web_search tool is enabled here specifically for self-
      // verification: before stating a specific technical identifier not
      // already grounded above, Sonnet can check itself rather than rely
      // solely on the prompt instruction to hedge.
      // Container-eligible intents get a higher token budget — the quick-
      // answer block plus the trailing references/follow-ups JSON add real
      // length on top of the answer itself.
      debugLog.forceSonnetVerification = forceSonnetVerification
      // Rewrites only re-word what the conversation already established, so the
      // smaller model handles them; everything else stays on the answer model.
      const isRewrite = planMode === 'rewrite'
      const sonnetResult = await streamClaude(
        isRewrite ? REWRITE_MODEL : ANSWER_MODEL,
        enrichedSystemPrompt,
        validMessages,
        onChunk,
        useContainer ? 6144 : 4096,
        {
          cacheStatic,
          enableWebSearch: !isRewrite && process.env.WANI_DISABLE_SEARCH !== 'true',
          forceWebSearch: !isRewrite && forceSonnetVerification && process.env.WANI_DISABLE_SEARCH !== 'true',
          onActivity: state => activity('verify', state === 'done' ? 'Checked details on SAP sites' : 'Verifying details on SAP sites', state),
        }
      )
      fullAnswer = sonnetResult.text
      debugLog.sonnetVerificationSearches = sonnetResult.webSearchCount || 0
      debugLog.tokenUsage = sonnetResult.usage
      debugLog.tokenProvider = 'anthropic'
      debugLog.tokenModel = sonnetResult.model || ANSWER_MODEL

      // Final flush: send whatever text was held back mid-stream and never
      // flushed — covers "no marker at all" and "a marker arrived in the
      // very last delta before the buffer could react". Two edge cases,
      // handled separately so a partially-streamed quick answer is never
      // re-sent in full (which would duplicate it client-side, since
      // 'quick_answer' events are increments, not overwrites):
      //   - 'quick_waiting' at the end: NOTHING was ever streamed for the
      //     quick answer — extract it fresh from the complete text.
      //   - 'quick_streaming' at the end: SOME of it already streamed, but
      //     the closing marker never arrived before generation ended —
      //     flush only what's left, using sentPos as the cursor.
      if (phase === 'quick_waiting' && useContainer) {
        const { quickAnswer: finalQuick, rest } = extractQuickAnswer(fullAnswer)
        if (finalQuick) send({ type: 'quick_answer', text: finalQuick })
        const metaIdx = rest.indexOf(META_MARKER_START)
        const cleanForStream = metaIdx !== -1 ? rest.slice(0, metaIdx) : rest
        if (cleanForStream) send({ type: 'chunk', text: cleanForStream })
      } else if (phase === 'quick_streaming') {
        const endIdx = fullAnswer.indexOf(QUICK_MARKER_END)
        if (endIdx !== -1 && endIdx >= sentPos) {
          const remainder = fullAnswer.slice(sentPos, endIdx)
          if (remainder) send({ type: 'quick_answer', text: remainder })
          sentPos = endIdx + QUICK_MARKER_END.length
        }
        const metaIdx = fullAnswer.indexOf(META_MARKER_START, sentPos)
        const cleanForStream = metaIdx !== -1 ? fullAnswer.slice(0, metaIdx) : fullAnswer
        if (cleanForStream.length > sentPos) {
          send({ type: 'chunk', text: cleanForStream.slice(sentPos) })
        }
      } else {
        const metaIdx = fullAnswer.indexOf(META_MARKER_START)
        const cleanForStream = metaIdx !== -1 ? fullAnswer.slice(0, metaIdx) : fullAnswer
        if (cleanForStream.length > sentPos) {
          send({ type: 'chunk', text: cleanForStream.slice(sentPos) })
        }
      }

      debugLog.rawClaudeAnswer = fullAnswer
      debugLog.rawMergedAnswer = fullAnswer
      debugLog.rawGptAnswer    = ''

      const t4 = Date.now()
      debugLog.modelsMs    = t4 - t3
      debugLog.synthesisMs = 0
      debugLog.enrichedPromptSnippet = enrichedSystemPrompt.slice(0, 4000)
      debugLog.visualPromptIncluded = enrichedSystemPrompt.includes(QUICK_MARKER_START)

      // Parse the container now, this early, so downstream code (STEP 10
      // onward) can treat fullAnswer as already-clean text either way —
      // container mode's "text" for cost logging / debug doc purposes is the
      // full written answer, same role cleanAnswer played before.
      if (useContainer) {
        containerResult = parseAnswerContainer(fullAnswer)
        debugLog.containerParseOk = containerResult.parseOk
        if (!containerResult.parseOk) {
          console.error('[CONTAINER] Parse failed for intent', intent, '— falling back to raw text as detailed_explanation')
        }
      }
    } else {
      // Short/greeting — GPT-4o only
      send({ type: 'model_label', label: 'by GPT-4o' })
      fullAnswer = await streamGPT(systemPrompt, validMessages, chunk => send({ type: 'chunk', text: chunk }), 'gpt-4o', 1024)
      modelUsed  = 'gpt4o'
      debugLog.routing = 'gpt4o (short)'
    }

    const t5 = Date.now()
    debugLog.totalMs = t5 - t0

    // ── STEP 9: SAVE TO MEMORY ────────────────────────────────────────────
    if (intent === 'SAVE_TO_MEMORY') {
      try {
        const convText = (messages || []).slice(-20)
          .filter(m => m.role && m.content?.trim())
          .map(m => `${m.role === 'user' ? 'Consultant' : 'Wani'}: ${m.content.slice(0, 600)}`)
          .join('\n')

        const summRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.GROQ_API_KEY}` },
          body: JSON.stringify({
            model: 'openai/gpt-oss-120b', max_tokens: 400, temperature: 0,
            messages: [{ role: 'user', content: `Extract key SAP findings from this conversation as bullet points (max 8). Each bullet = standalone fact. Include T-codes, table names, decisions, problems solved.\n\nConversation:\n${convText}\n\nKey findings:` }]
          })
        })
        const summData = await summRes.json()
        let summary = summData.choices?.[0]?.message?.content?.trim() || ''
        if (!summary || summary.length < 20) {
          const lastAssistant = (messages || []).slice().reverse().find(m => m.role === 'assistant')
          const lastUser = (messages || []).slice().reverse().find(m => m.role === 'user')
          if (lastAssistant && lastUser) summary = `Q: ${lastUser.content.slice(0, 100)}\nA: ${lastAssistant.content.slice(0, 300)}`
        }
        if (!summary || summary.length < 20) {
          send({ type: 'error', error: 'Could not generate summary' })
          return res.end()
        }
        send({ type: 'save_to_memory_confirm', summary })
        return res.end()
      } catch (e) {
        send({ type: 'error', error: 'Could not summarise conversation' })
        return res.end()
      }
    }

    // ── STEP 10: FS / PPT completion detection ────────────────────────────
    // Container-mode intents (VISUAL_ELIGIBLE_INTENTS) never produce FS/PPT
    // markers — those live entirely in LONG_INTENTS deliverables, a separate
    // branch above. Skip fsComplete/pptComplete detection and the old
    // trailing-marker extraction entirely when the container was used.
    const fsSectionCount = usedContainerFormat ? 0 : (fullAnswer.match(/---SECTION \d+:/g) || []).length
    const fsComplete = !usedContainerFormat && (fullAnswer.includes('WANI_FS_COMPLETE') || (intent === 'FS_SPEC' && fsSectionCount >= 6))
    const cleanAnswer = usedContainerFormat ? fullAnswer : fullAnswer.replace(/WANI_FS_COMPLETE[\s\S]*$/, '').trim()

    const slideBlockCount = usedContainerFormat ? 0 : (fullAnswer.match(/---SLIDE \d+---/g) || []).length
    const pptComplete = !usedContainerFormat && (fullAnswer.includes('WANI_PPT_COMPLETE') || (intent === 'WORKSHOP_PPT' && slideBlockCount >= 5))
    const cleanPPTAnswer = usedContainerFormat ? '' : fullAnswer.replace(/WANI_PPT_COMPLETE[\s\S]*$/, '').trim()

    // Answer text: container mode reads the already-parsed containerResult
    // (quick answer + references/follow-ups already stripped off the end);
    // non-container answers are just the raw text as-is. Visuals are no
    // longer part of this extraction at all — see generateVisualOnDemand /
    // the 'generate_visual' action for the on-demand path.
    // Safety net: even outside container mode, never let marker text reach the user.
    const cleanText = usedContainerFormat ? containerResult.cleanText : stripStrayContainerMarkers(fullAnswer)

    let chatAnswer
    if (fsComplete) {
      const fsTitleMatch = cleanAnswer.match(/FS_TITLE:\s*(.+)/i)
      const fsTitle = (fsTitleMatch?.[1]?.trim() || 'Functional Specification').replace(/\*/g, '').trim()
      const sectionCount = (cleanAnswer.match(/---SECTION \d+:/g) || []).length
      chatAnswer = `✅ **Functional Specification generated — ${fsTitle}**\n\n📄 Your Word document has been downloaded automatically. It contains **${sectionCount} sections**.\n\n_If the download didn't start, use the button below to download again._`
    } else if (pptComplete) {
      const slideCount = (cleanPPTAnswer.match(/---SLIDE \d+---/g) || []).length
      chatAnswer = `✅ **Workshop Presentation generated — ${slideCount} slides**\n\n📊 Your PowerPoint file has been downloaded automatically.\n\n_If the download didn't start, use the button below to download again._`
    } else {
      chatAnswer = cleanText
    }

    if (!chatAnswer?.trim()) {
      send({ type: 'error', error: 'Empty response — please try again' })
      return res.end()
    }
    // Backstop: strip any link whose host isn't an approved SAP domain — catches both a
    // non-authentic URL a lane slipped through and any URL Sonnet wrote from memory. The
    // streamed copy already reached the user, but the primary defense is upstream (only
    // approved-domain links are in the grounding, and the prompt forbids inventing URLs);
    // this guarantees the SAVED/reloaded answer and any generated doc are clean.
    const linkCheck = stripUnapprovedLinks(chatAnswer)
    if (linkCheck.removed.length) {
      console.log('[link-backstop] stripped non-approved URLs:', linkCheck.removed.join(', '))
      debugLog.strippedLinks = linkCheck.removed
      chatAnswer = linkCheck.text
    }
    debugLog.finalAnswer = chatAnswer

    // ── STEP 10b: Quote trace ─────────────────────────────────────────────
    // Every quotation / citation in the answer → the book page, web page or confirmed
    // knowledge it came from, and whether the quoted wording is literally in that source.
    // Shown under the answer (Sources) and written to the logs so it can be checked later.
    debugLog.quoteTrace = []
    if (!fsComplete && !pptComplete && (bookChunks.length || answerSearchResults.length || knowledgeForPrompt.length || savedFindings.length)) {
      activity('trace', 'Checking where quotes come from')
      debugLog.quoteTrace = await traceQuotes({ answer: chatAnswer, books: bookChunks, web: answerSearchResults, knowledge: knowledgeForPrompt, findings: savedFindings }).catch(() => [])
      activity('trace', debugLog.quoteTrace.length ? `Traced ${debugLog.quoteTrace.length} quote${debugLog.quoteTrace.length === 1 ? '' : 's'} / citation${debugLog.quoteTrace.length === 1 ? '' : 's'} to their source` : 'No quotes or citations to trace', 'done')
      if (debugLog.quoteTrace.length) {
        console.log('[QUOTE TRACE]', JSON.stringify({ question: String(lastMsg || '').slice(0, 160), items: debugLog.quoteTrace.map(q => ({ kind: q.kind, status: q.status, text: q.text, source: q.source ? `${q.source.id} ${q.source.label}${q.source.url ? ' ' + q.source.url : ''}` : null })) }))
      }
    }

    // ── STEP 11: Send search links ────────────────────────────────────────
    // Link delivery must NOT depend on container-mode. CUSTOMIZING and other
    // substantive SAP answer types can use the classic answer path, and previously
    // that meant the user saw no links even when Wani had a useful fallback.
    const isSubstantialAnswer = /\b(T-code|SPRO|table|BAdI|BAPI|transaction|configuration|SAP|S\/4HANA|ABAP|Fiori|order|material|routing|BOM|settlement|movement|notification|equipment|work center|capacity|CM25)\b/i.test(fullAnswer || '')
    const publicSearchResults = referenceSearchResults.length > 0
      ? referenceSearchResults
      : (isSubstantialAnswer ? buildSapSearchFallback(searchQuery || lastMsg) : [])

    if (publicSearchResults.length > 0) {
      send({ type: 'search_results', results: publicSearchResults })
    }

    const allFurtherReading = isSubstantialAnswer
      ? [...publicSearchResults.slice(0, 3), ...googleLinks]
          .filter((ref, index, arr) => ref?.url && arr.findIndex(x => x?.url === ref.url) === index)
          .slice(0, 6)
      : []
    if (allFurtherReading.length > 0) {
      send({ type: 'further_reading', links: allFurtherReading })
    }

    // ── STEP 12: Daily message count ──────────────────────────────────────
    const DAILY_LIMIT = 50
    let messageCount = 0

    if (userId && !isAdminEmail(userEmail)) {
      try {
        const supaUrl = process.env.SUPABASE_URL
        const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
        const berlinDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
        const countRes = await fetch(
          `${supaUrl}/rest/v1/conversations?user_id=eq.${userId}&updated_at=gte.${berlinDate}T00:00:00&select=messages`,
          { headers: { 'apikey': supaKey, 'Authorization': `Bearer ${supaKey}` } }
        )
        const convs = await countRes.json()
        messageCount = (convs || []).reduce((total, conv) => {
          return total + (conv.messages || []).filter(m => m.role === 'user').length
        }, 0)
      } catch(e) { console.error('Message count error:', e.message) }
    }

    // ── STEP 13: Admin debug panel ────────────────────────────────────────
    if (isAdmin) {
      send({
        type: 'debug_info',
        data: {
          intent:             debugLog.intent,
          confidence:         debugLog.confidence,
          detectedModule:     debugLog.detectedModule,
          routing:            debugLog.routing,
          needsSearch:        debugLog.needsSearch,
          searchQuery:        debugLog.searchQuery,
          bookChunks:         debugLog.bookChunks,
          tavilyRaw:          debugLog.tavilyRaw,
          tavilyFiltered:     debugLog.tavilyFiltered,
          tavilyNotes:        debugLog.tavilyNotes,
          openAISources:      debugLog.openAISources,
          sonnetVerificationSearches: debugLog.sonnetVerificationSearches || 0,
          knowledgeChunks:    debugLog.knowledgeChunks,
          evidenceDecision:    debugLog.evidenceDecision || null,
          timing: {
            parallelMs:    debugLog.parallelMs,
            promptBuildMs: debugLog.promptBuildMs,
            modelsMs:      debugLog.modelsMs,
            synthesisMs:   debugLog.synthesisMs,
            geminiMs:      debugLog.geminiMs,
            totalMs:       debugLog.totalMs,
          },
          // Full pipeline data for answer pipeline debugger
          pipeline: {
            bookRerank: debugLog.bookRerank || null,
            evidenceDecision: debugLog.evidenceDecision || null,
            bookChunkDetails: (bookChunks || []).map(c => ({
              book:    c.source_book,
              page:    c.page_number,
              title:   c.lesson_title || '',
              content: c.content?.slice(0, 300) || '',
            })),
            tavilyResults: (tavilyCandidates || []).map(r => ({
              source:  r.source,
              title:   r.title?.slice(0, 80) || '',
              url:     r.url || '',
              snippet: r.snippet?.slice(0, 200) || '',
            })),
            openAISnippet: openAISearchText?.slice(0, 400) || '',
            gptAnswer:     '',  // GPT-4o is now analyst not answerer
            claudeAnswer:  debugLog.rawClaudeAnswer || '',
            mergedAnswer:  debugLog.rawMergedAnswer || '',
          }
        }
      })
    }

    // ── STEP 14: Send done ────────────────────────────────────────────────
    // Do not make public links depend on Sonnet remembering to populate its hidden
    // references JSON. If Wani found approved SAP pages, merge those real URLs in.
    const mergedVerifiedReferences = usedContainerFormat
      ? mergeVerifiedReferences(containerResult.references, referenceSearchResults, relatedLinks)
      : []
    const basePublicReferences = usedContainerFormat
      ? (mergedVerifiedReferences.length === 0 ? buildSapSearchFallback(searchQuery || lastMsg) : mergedVerifiedReferences)
      : publicSearchResults
    // A Note/KBA explicitly named in the answer must never be stranded as plain text.
    // Join it back to retrieved evidence when possible, otherwise use only SAP's
    // deterministic canonical Note route (me.sap.com/notes/<number>).
    const mentionedSapNoteReferences = buildMentionedSapNoteReferences(
      chatAnswer || fullAnswer || '',
      referenceSearchResults,
      relatedLinks,
      openAISources,
      tavilyFiltered,
      tavilyNotesFiltered,
    )
    const finalVerifiedReferences = isSubstantialAnswer
      ? [...mentionedSapNoteReferences, ...basePublicReferences, ...googleLinks]
          .filter((ref, index, arr) => ref?.url && arr.findIndex(x => x?.url === ref.url) === index)
          .slice(0, 6)
      : [...mentionedSapNoteReferences, ...basePublicReferences]
          .filter((ref, index, arr) => ref?.url && arr.findIndex(x => x?.url === ref.url) === index)
          .slice(0, 6)

    const DELIVERABLE_TYPES_FINAL = new Set(['FS_SPEC','TECH_SPEC','TEST_CASES','GAP_ANALYSIS','WORKSHOP_PLAN','WORKSHOP_TOPICS','FORMS_SPEC','SLIDE_CONTENT','FIORI_REC','WORKSHOP_PPT','CUSTOMIZING','BEST_PRACTICES','EXCEL_VALIDATION','GENERAL_DOC'])
    const deliverableType = DELIVERABLE_TYPES_FINAL.has(intent) ? intent : 'NONE'

    // ── Build full debug document ─────────────────────────────────────────
    const debugDoc = [
      '═══════════════════════════════════════════════════════════',
      'WANI DEBUG DOCUMENT',
      `Generated: ${new Date().toISOString()}`,
      `Total time: ${debugLog.totalMs}ms`,
      '═══════════════════════════════════════════════════════════',
      '',
      '1. QUESTION',
      '─────────────────────────────────────────────────────────',
      lastMsg,
      '',
      '2. CLASSIFICATION (Groq)',
      '─────────────────────────────────────────────────────────',
      `Intent: ${intent} (confidence: ${debugLog.confidence})`,
      `Module detected: ${debugLog.detectedModule || 'none'}`,
      `needsSearch: ${needsSearch}`,
      `Routing: ${debugLog.routing}`,
      '',
      '3. BOOK RAG',
      '─────────────────────────────────────────────────────────',
      `Pgvector candidates retrieved: ${debugLog.bookRerank?.candidates ?? debugLog.bookChunks ?? 0}`,
      `Exact duplicates removed before mini: ${debugLog.bookRerank?.exactRemoved ?? 0}`,
      `Candidates sent to GPT-4o mini reranker: ${debugLog.bookRerank?.afterExactDedupe ?? debugLog.bookChunks ?? 0}`,
      `GPT-4o mini reranker status: ${debugLog.bookRerank?.status || 'not-run'}${debugLog.bookRerank?.reason ? ` (${debugLog.bookRerank.reason})` : ''}`,
      ...((debugLog.bookRerank?.ratings || []).length
        ? ['GPT-4o mini ratings (5=direct, 4=useful, 3=context, 2=tangential, 1=unrelated):',
           ...debugLog.bookRerank.ratings.map(r => `    [R${r.index+1}] score ${r.score} — ${r.kept ? 'KEPT → SONNET' : (r.duplicateOf != null ? `DROPPED duplicate of R${r.duplicateOf+1}` : 'DROPPED')} — ${r.book}, p.${r.page}${r.title ? ` — ${r.title}` : ''}\n        ${r.preview || ''}`)]
        : ['GPT-4o mini ratings: (none — reranker did not run or used fallback)']),
      `Chunks transferred to Sonnet: ${debugLog.bookChunks || 0}`,
      ...(bookChunks || []).map((c, i) =>
        `[${i+1}] ${c.source_book}, p.${c.page_number}\n    Title: ${c.lesson_title || 'n/a'}\n    Content: ${c.content?.slice(0, 300) || ''}`
      ),
      '',
      '3b. CONSULTANT KNOWLEDGE BASE (wani_knowledge — your saved/verified findings)',
      '─────────────────────────────────────────────────────────',
      `Entries matched: ${debugLog.knowledgeChunks || 0} (kept if similarity ≥ 0.45)`,
      ...(relevantKnowledge || []).map((k, i) =>
        `[K${i+1}] ${k.module} > ${k.topic} > ${k.object}\n    Finding: ${k.finding}`
      ),
      `All candidates considered (top 5 by similarity):`,
      ...((debugLog.knowledgeCandidates || []).length
          ? debugLog.knowledgeCandidates.map(c => `    score ${c.score} — ${c.finding}`)
          : ['    (none returned — table empty for this user, RLS blocking, or RPC rejected threshold 0)']),
      '',
      '3c. EVIDENCE QUALITY / ROUTING',
      '─────────────────────────────────────────────────────────',
      `RAG/KB score: ${evidenceDecision?.rag?.score ?? 'n/a'} / 1.00`,
      `RAG/KB sufficient: ${evidenceDecision?.rag?.sufficient ?? 'n/a'}`,
      `RAG/KB reason: ${evidenceDecision?.rag?.reason || '(not evaluated)'}`,
      `Pushback/re-verification detected: ${evidenceDecision?.pushback?.detected ?? false}`,
      `Pushback reason: ${evidenceDecision?.pushback?.reason || '(none)'}`,
      `Tavily shown as Verified Links: ${referenceSearchResults.length}`,
      `Tavily sent to Sonnet: ${answerSearchResults.length}`,
      `Answer evidence: ${evidenceDecision?.useTavilyForAnswer ? 'RAG/KB + SELECTED TAVILY' : 'RAG/KB ONLY'}`,
      `Routing reason: ${evidenceDecision?.routingReason || '(not evaluated)'}`,
      ...((evidenceDecision?.tavilyRatings || []).map(r => {
        const src = webCandidates[r.index] || {}
        const selected = (evidenceDecision?.selectedTavily || []).some(x => x.index === r.index)
        const sent = selected && evidenceDecision?.useTavilyForAnswer
        return `    [T${r.index+1}] score ${r.score.toFixed(2)} | relevance ${r.relevance.toFixed(2)} | authority ${r.authority.toFixed(2)} | support ${r.support.toFixed(2)} — ${sent ? 'SENT TO SONNET' : selected ? 'REFERENCE ONLY' : 'DROPPED'} — ${src.source || 'Web'} — ${src.title || ''}\n        ${r.reason || ''}`
      })),
      '',
      '4a. WEB SEARCH — TAVILY GENERAL (unrestricted)',
      '─────────────────────────────────────────────────────────',
      `Query sent: ${searchQuery || lastMsg}`,
      `Results found: ${debugLog.tavilyRaw ?? 0} raw → ${debugLog.tavilyFiltered ?? 0} after relevance filter`,
      ...(tavilyFiltered || []).map((r, i) =>
        `[TG${i+1}] ${r.source} — ${r.title}\n    URL: ${r.url}`
      ),
      (debugLog.tavilyFiltered ?? 0) === 0 ? '(No results, or needsSearch was false)' : '',
      '',
      '4b. WEB SEARCH — TAVILY COMMUNITY (community.sap.com only)',
      '─────────────────────────────────────────────────────────',
      `Query sent: ${(searchQuery || lastMsg)}`,
      `Results found: ${debugLog.tavilyNotes ?? 0}`,
      ...(tavilyNotesFiltered || []).map((r, i) =>
        `[TC${i+1}] ${r.source} — ${r.title}\n    URL: ${r.url}`
      ),
      (debugLog.tavilyNotes ?? 0) === 0 ? '(No results, or needsSearch was false)' : '',
      '',
      '4c. WEB SEARCH — OpenAI',
      '─────────────────────────────────────────────────────────',
      `Query sent: ${searchQuery || lastMsg}`,
      `OpenAI search sources: ${(debugLog.openAISources ?? 0)}`,
      openAISearchText ? `Search summary text:\n${openAISearchText.slice(0, 1500)}` : '(No search results — either needsSearch was false, or OpenAI search returned nothing)',
      ...(openAISources || []).map((r, i) =>
        `[W${i+1}] ${r.source} — ${r.title}\n    URL: ${r.url}`
      ),
      '',
      '4d. SONNET SELF-VERIFICATION SEARCHES (native tool, run by Sonnet itself while answering)',
      '─────────────────────────────────────────────────────────',
      `Verification searches used: ${debugLog.sonnetVerificationSearches ?? 0}${debugLog.forceSonnetVerification ? ' (MANDATORY)' : ''}`,
      (debugLog.sonnetVerificationSearches ?? 0) > 0
        ? 'Sonnet checked at least one specific claim against a live search before including it in the answer below.'
        : '(Sonnet did not need to verify anything this turn — either nothing uncertain was stated, or it was already grounded above.)',
      '',
      '5. CLAUDE SONNET (PRIMARY ANSWERER — FINAL ANSWER)',
      '─────────────────────────────────────────────────────────',
      '→ FULL ENRICHED PROMPT SENT TO SONNET (includes books + web search):',
      (debugLog.enrichedPromptSnippet || systemPrompt || '').slice(0, 4000),
      '',
      '← ANSWER RECEIVED:',
      debugLog.rawClaudeAnswer || 'No answer',
      '',
      '6. GPT-4o ANALYST (removed from Q&A pipeline)',
      '─────────────────────────────────────────────────────────',
      '→ NOT USED — Sonnet answers directly. GPT-4o only used for short greetings.',
      `  Book chunks: ${(bookChunks || []).length}`,
      `  Web search sources (Tavily general + community + OpenAI): ${((tavilyFiltered||[]).length + (tavilyNotesFiltered||[]).length + (openAISources || []).length)}`,
      `  Sonnet verification searches: ${debugLog.sonnetVerificationSearches ?? 0}`,
      `  Answer (Sonnet): ${(debugLog.rawClaudeAnswer || '').length} chars`,
      '',
      '← FINAL ANSWER RECEIVED:',
      debugLog.rawMergedAnswer || fullAnswer || '',
      '',
      '6b. ANSWER STRUCTURE (quick answer + references/follow-ups)',
      '─────────────────────────────────────────────────────────',
      `Eligible for container format (VISUAL_ELIGIBLE_INTENTS): ${VISUAL_ELIGIBLE_INTENTS.has(intent)}`,
      `Quick-answer prompt actually in text sent to Sonnet: ${debugLog.visualPromptIncluded ?? 'n/a for this routing path'}`,
      `Quick-answer marker present in raw answer: ${fullAnswer.includes(QUICK_MARKER_START)}`,
      `Meta (references/follow-ups) marker present in raw answer: ${fullAnswer.includes(META_MARKER_START)}`,
      usedContainerFormat ? `Container format used: true (parseOk: ${containerResult.parseOk})` : 'Container format used: false (short-answer/greeting path)',
      usedContainerFormat && !containerResult.parseOk ? '⚠ Container JSON parse FAILED — raw text was used as the answer, quick_answer/references/follow_ups all empty for this answer' : null,
      usedContainerFormat ? `Quick answer: ${containerResult.quickAnswer ? containerResult.quickAnswer.slice(0, 200) : '(none)'}` : null,
      usedContainerFormat ? `References returned by Sonnet: ${containerResult.references.length}` : null,
      `Final public links: ${finalVerifiedReferences.length}`,
      `Fallback SAP search link used: ${finalVerifiedReferences.some(r => r.isSearchFallback)}`,
      `Link delivery path: ${usedContainerFormat ? 'container + SSE' : 'classic SSE'}`,
      usedContainerFormat ? `Follow-ups: ${containerResult.followUps.length}` : null,
      'Visual: no longer generated automatically — only on request via the "View as visual" button (see api "generate_visual" action).',
      '',
      '6c. COST (anthropic_cost_usd for THIS Sonnet call only — Wani also spends on Groq/Tavily/OpenAI, not included here)',
      '─────────────────────────────────────────────────────────',
      `request_id: ${requestId}`,
      debugLog.tokenUsage ? `model: ${debugLog.tokenModel || ANSWER_MODEL}` : 'Token usage: not captured for this routing path',
      debugLog.tokenUsage ? `input_tokens: ${debugLog.tokenUsage.inputTokens} | output_tokens: ${debugLog.tokenUsage.outputTokens}` : null,
      debugLog.tokenUsage ? `cache_creation_input_tokens: ${debugLog.tokenUsage.cacheCreationTokens || 0} | cache_read_input_tokens: ${debugLog.tokenUsage.cacheReadTokens || 0}` : null,
      debugLog.tokenUsage ? `anthropic_cost_usd: $${debugLog.tokenUsage.estimatedCostUsd.toFixed(6)}` : null,
      usedContainerFormat ? `hidden_json_chars: ${containerResult.hiddenJsonChars || 0} (~${Math.round((containerResult.hiddenJsonChars || 0) / 4)} est. tokens)` : null,
    ].filter(Boolean).concat([
      '',
      '6d. QUOTE TRACE (where each quote / citation in the answer comes from)',
      '─────────────────────────────────────────────────────────',
      ...((debugLog.quoteTrace || []).length
        ? debugLog.quoteTrace.map((q, i) => `[Q${i + 1}] ${q.kind.toUpperCase()} · ${q.status === 'exact' ? 'EXACT WORDING FOUND' : q.status === 'paraphrase' ? 'PARAPHRASED (wording not literally in source)' : q.status === 'cited' ? 'CITED' : 'NO SOURCE FOUND'}\n    Answer: ${q.text}\n    Source: ${q.source ? `${q.source.id} ${q.source.label}${q.source.topic ? ' — ' + q.source.topic : ''}${q.source.url ? ' — ' + q.source.url : ''}` : '(none of the retrieved sources)'}${q.sourceSentence ? `\n    Source text: ${q.sourceSentence}` : ''}`)
        : ['(no quotes or citations in this answer, or no retrieved sources)']),
      '',
      '7. FINAL OUTPUT TO USER',
      '─────────────────────────────────────────────────────────',
      chatAnswer || fullAnswer || '',
      '',
      '═══════════════════════════════════════════════════════════',
      'END OF DEBUG DOCUMENT',
      '═══════════════════════════════════════════════════════════',
    ]).join('\n')

    if (debugLog.tokenUsage) {
      await logUserTokenUsage(userId, debugLog.tokenProvider || 'anthropic', debugLog.tokenModel || ANSWER_MODEL, debugLog.tokenUsage)
      try {
        await logCostMetric({
          requestId, intent, visualMode: 'on_demand', model: ANSWER_MODEL,
          usage: debugLog.tokenUsage,
          hiddenJsonChars: usedContainerFormat ? (containerResult.hiddenJsonChars || 0) : 0,
          visualDataChars: 0,
        })
      } catch (e) {
        // Belt-and-suspenders: logCostMetric already catches internally and
        // never throws, but per the "never lose an answer to analytics"
        // requirement, this call is wrapped regardless.
        console.error('[COST_LOG_FAILED]', e.message)
      }
    }

    send({
      type: 'done',
      model: modelUsed,
      full: chatAnswer,
      deliverableType,
      isCorrection,
      messageCount,
      dailyLimit: DAILY_LIMIT,
      isUnlimited: UNLIMITED_EMAILS.includes(userEmail || ''),
      ...(fsComplete  ? { fsComplete:  true, fsText:  cleanAnswer    } : {}),
      ...(pptComplete ? { pptComplete: true, pptText: cleanPPTAnswer } : {}),
      // Always carry the final public references in the terminal event.
      // The UI must not rely on an earlier transient `further_reading` SSE event;
      // network/proxy chunking can make that event easy to lose while `done` still arrives.
      references: finalVerifiedReferences,
      ...(usedContainerFormat ? {
        containerMode: true,
        quickAnswer: containerResult.quickAnswer || null,
        followUps: containerResult.followUps || [],
      } : { containerMode: false }),
      debugDoc,
      sourceInfo: {
        intent,
        routing:        debugLog.routing      || modelUsed,
        bookChunks:     debugLog.bookChunks   || 0,
        bookSources:    (bookChunks || []).map(c => `${c.source_book}, p.${c.page_number}`),
        quoteTrace:     debugLog.quoteTrace || [],
        findings:       debugLog.findings || [],
        tavilyRaw:      debugLog.tavilyRaw    || 0,
        tavilyFiltered: debugLog.tavilyFiltered || 0,
        tavilyNotes:    debugLog.tavilyNotes  || 0,
        openAISources:  debugLog.openAISources || 0,
        // Links found by OpenAI search but NOT shown to Sonnet. Render these under a
        // heading that clearly separates them from cited sources (e.g. "Related reading"),
        // since the answer was written without them.
        relatedLinks:   (relatedLinks || []).map(r => ({ title: r.title, url: r.url, source: r.source })),
        sonnetVerificationSearches: debugLog.sonnetVerificationSearches || 0,
        needsSearch,
        detectedModule:      debugLog.detectedModule || null,
        totalMs:             debugLog.totalMs || null,
        // Full pipeline — always sent, collapsed by default in UI
        pipeline: {
          bookRerank: debugLog.bookRerank || null,
          bookChunkDetails: (bookChunks || []).map(c => ({
            book:    c.source_book,
            page:    c.page_number,
            title:   c.lesson_title || '',
            content: c.content?.slice(0, 400) || '',
          })),
          tavilyResults: (tavilyCandidates || []).map(r => ({
            source:  r.source,
            title:   r.title?.slice(0, 80) || '',
            url:     r.url || '',
            snippet: r.snippet?.slice(0, 300) || '',
          })),
          openAISnippet:     openAISearchText?.slice(0, 500) || '',
          gptAnswer:         debugLog.rawGptAnswer    || '',
          claudeAnswer:      debugLog.rawClaudeAnswer || '',
          mergedAnswer:      debugLog.rawMergedAnswer || '',
        },
      },
    })

  } catch (err) {
    console.error('HANDLER ERROR:', err.message)
    send({ type: 'error', error: err.message })
  } finally {
    res.end()
  }
}
