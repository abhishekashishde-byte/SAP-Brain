// Make a whole customer project anonymous: the Prepare workshop (all its sessions), the
// Explore projects built on it and the changes started from them. Names are replaced in
// the stored data itself, so both the screens and everything sent to the AI afterwards
// only see the generic terms. Runs under the user's own row-level security.
import { supabase } from '../../supabaseClient.js'

const DISCOVERY = [
  ['discovery_entries', ['workshop_id', 'object_id', 'item_type', 'item_id']],
  ['discovery_process_entries', ['workshop_id', 'process_id']],
  ['discovery_object_sources', ['workshop_id', 'object_id']],
  ['discovery_sizing', ['workshop_id', 'metric_id']],
  ...['discovery_todos', 'discovery_minutes', 'discovery_legacy_hints', 'discovery_drivers', 'discovery_email_drafts', 'discovery_forms_reports', 'discovery_gaps',
    'discovery_interfaces', 'discovery_legacy_fields', 'discovery_parking', 'discovery_raid', 'discovery_requests', 'discovery_source_systems',
    'discovery_stakeholders', 'discovery_transcript_suggestions', 'discovery_transcripts'].map(t => [t, ['id']]),
]
// Columns that hold keys, codes or states — never rewritten.
const SKIP = /^(id|seq|number|status|item_type|mark|language|module|catalog_id|origin|kind|decision|step|ricefw|file_path|source_ref|metric_id|object_id|process_id|item_id|topic|cross_topic|confidence)$|_id$|_ids$|_at$|_date$/

async function rowsOf(table, by, ids, key) {
  if (!ids.length) return []
  const r = await supabase.from(table).select('*').in(by, ids)
  if (r.error) return [] // table not set up (older installation) — nothing to clean there
  return (r.data || []).map(row => ({ table, key, row }))
}

export async function collectScope(userId, { workshopId, exploreProjectId }) {
  const wids = new Set(), pids = new Set(), engIds = new Set()
  const addWorkshops = async ids => {
    if (!ids.length) return
    const r = await supabase.from('discovery_workshops').select('id,engagement_id').in('id', ids)
    for (const w of r.data || []) { wids.add(w.id); if (w.engagement_id) engIds.add(w.engagement_id) }
    if (engIds.size) { const s = await supabase.from('discovery_workshops').select('id').in('engagement_id', [...engIds]); for (const w of s.data || []) wids.add(w.id) }
  }
  if (workshopId) await addWorkshops([workshopId])
  if (exploreProjectId) {
    pids.add(exploreProjectId)
    const p = await supabase.from('explore_projects').select('source_workshop_ids').eq('id', exploreProjectId).maybeSingle()
    await addWorkshops(p.data?.source_workshop_ids || [])
  }
  // Explore projects built on these workshops belong to the same customer project.
  const ex = await supabase.from('explore_projects').select('id,source_workshop_ids').eq('owner_id', userId)
  for (const p of ex.data || []) if ((p.source_workshop_ids || []).some(id => wids.has(id))) pids.add(p.id)

  const W = [...wids], P = [...pids]
  const parts = await Promise.all([
    rowsOf('discovery_workshops', 'id', W, ['id']),
    rowsOf('discovery_engagements', 'id', [...engIds], ['id']),
    ...DISCOVERY.map(([t, key]) => rowsOf(t, 'workshop_id', W, key)),
    rowsOf('explore_projects', 'id', P, ['id']),
    rowsOf('explore_items', 'project_id', P, ['id']),
    rowsOf('explore_open_points', 'project_id', P, ['id']),
    rowsOf('explore_objects', 'project_id', P, ['project_id', 'object_id']),
    rowsOf('explore_cross', 'project_id', P, ['project_id', 'topic']),
    rowsOf('wani_changes', 'explore_project_id', P, ['id']),
    rowsOf('explore_transcripts', 'project_id', P, ['id']),
    rowsOf('explore_suggestions', 'project_id', P, ['id']),
  ])
  const rows = parts.flat()
  const workshops = rows.filter(r => r.table === 'discovery_workshops').map(r => r.row)
  const projects = rows.filter(r => r.table === 'explore_projects').map(r => r.row)
  const changes = rows.filter(r => r.table === 'wani_changes').length
  return { rows, workshops, projects, changes, userId, projectIds: P }
}

// Every rewritable string of the scope, once.
export function textsOf(scope) {
  const out = new Set()
  const walk = v => { if (typeof v === 'string') { if (v.trim().length >= 3 && !/^[\d\s.:\-/]+$/.test(v)) out.add(v) } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk) }
  for (const { row } of scope.rows) for (const [k, v] of Object.entries(row)) if (!SKIP.test(k)) walk(v)
  return [...out]
}

// Names the project's own records already know: customer, stakeholders, their contacts.
export function knownTerms(scope) {
  const terms = [], seen = new Set()
  const add = (find, replace, source, on = true) => { const f = String(find || '').trim(); if (f.length < 2 || seen.has(f.toLowerCase())) return; seen.add(f.toLowerCase()); terms.push({ find: f, replace, source, on }) }
  for (const r of scope.rows) {
    if (r.table === 'discovery_workshops' || r.table === 'discovery_engagements' || r.table === 'explore_projects') add(r.row.client_name, 'Customer', 'customer')
  }
  let n = 0
  for (const r of scope.rows.filter(r => r.table === 'discovery_stakeholders')) {
    if (!r.row.name || seen.has(String(r.row.name).trim().toLowerCase())) continue
    add(r.row.name, 'Person ' + String.fromCharCode(65 + (n++ % 26)), 'stakeholder' + (r.row.function_role ? ' · ' + r.row.function_role : ''))
    if (r.row.contact) add(r.row.contact, /@/.test(r.row.contact) ? 'person@example.com' : 'contact removed', 'contact')
  }
  for (const r of scope.rows.filter(r => r.table === 'discovery_workshops')) add(r.row.consultant_name, 'Consultant', 'you, as consultant', false)
  return terms
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function makeReplacer(terms) {
  const list = terms.filter(t => t.on && t.find.trim() && t.find !== t.replace).sort((a, b) => b.find.length - a.find.length)
  const rx = list.map(t => ({ re: new RegExp(t.find.trim().length < 5 ? `(?<![\\p{L}\\p{N}])${esc(t.find.trim())}(?![\\p{L}\\p{N}])` : esc(t.find.trim()), 'giu'), to: t.replace }))
  return s => rx.reduce((acc, { re, to }) => acc.replace(re, to), s)
}
export function countIn(texts, find) {
  const f = find.trim(); if (!f) return 0
  const re = new RegExp(f.length < 5 ? `(?<![\\p{L}\\p{N}])${esc(f)}(?![\\p{L}\\p{N}])` : esc(f), 'giu')
  return texts.reduce((n, t) => n + (t.match(re)?.length || 0), 0)
}

export async function applyAnonymise(scope, terms, { deleteFiles }) {
  const rep = makeReplacer(terms)
  const deep = v => typeof v === 'string' ? rep(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v
  const jobs = []
  for (const { table, key, row } of scope.rows) {
    const patch = {}
    for (const [k, v] of Object.entries(row)) {
      if (SKIP.test(k) || v == null || typeof v === 'number' || typeof v === 'boolean') continue
      const nv = deep(v)
      if (JSON.stringify(nv) !== JSON.stringify(v)) patch[k] = nv
    }
    if (Object.keys(patch).length) jobs.push({ table, key, row, patch })
  }
  let changed = 0
  const failed = {}
  for (let i = 0; i < jobs.length; i += 8) {
    await Promise.all(jobs.slice(i, i + 8).map(async j => {
      let q = supabase.from(j.table).update(j.patch)
      for (const k of j.key) q = q.eq(k, j.row[k])
      const r = await q
      if (r.error) failed[j.table] = (failed[j.table] || 0) + 1; else changed++
    }))
  }
  let files = 0
  if (deleteFiles) {
    for (const w of scope.workshops) {
      for (const bucket of ['discovery-transcripts', 'discovery-legacy']) {
        for (const folder of [scope.userId + '/' + w.id, scope.userId + '/' + w.id + '/reports']) {
          try {
            const l = await supabase.storage.from(bucket).list(folder, { limit: 1000 })
            const paths = (l.data || []).filter(x => x.id && x.name).map(x => folder + '/' + x.name)
            for (let i = 0; i < paths.length; i += 100) { const r = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100)); if (!r.error) files += Math.min(100, paths.length - i) }
          } catch { failed['files in ' + bucket] = (failed['files in ' + bucket] || 0) + 1 }
        }
      }
    }
  }
  if (deleteFiles) {
    for (const pid of scope.projectIds || []) {
      const folder = scope.userId + '/explore/' + pid
      try {
        const l = await supabase.storage.from('discovery-transcripts').list(folder, { limit: 1000 })
        const paths = (l.data || []).filter(x => x.id && x.name).map(x => folder + '/' + x.name)
        if (paths.length) { const r = await supabase.storage.from('discovery-transcripts').remove(paths); if (!r.error) files += paths.length }
      } catch { failed['explore transcript files'] = (failed['explore transcript files'] || 0) + 1 }
    }
  }
  return { changed, failed, files }
}
