// Explore phase data: projects, items (one per captured entry), object alignment,
// open points and cross-area topics. Import turns a Prepare-phase PM workshop (all its
// sessions) into Explore items and open points.
import { supabase } from '../../supabaseClient'
import { DISCOVERY_MODULES } from '../discovery/catalog.js'
import { PROCESS_CATALOGS } from '../discovery/processCatalog.js'
import { localizeObject, localizeProcess, getAreaTitle } from '../discovery/i18n.js'

const need = r => { if (r.error) throw r.error; return r.data }
export const PM = DISCOVERY_MODULES.pm.catalog
export const PM_PROCESSES = PROCESS_CATALOGS.pm

export const CATEGORIES = ['adopt', 'adapt', 'add', 'abstain']
export const CROSS_TOPICS = ['asset_accounting', 'controlling', 'materials', 'production', 'purchasing', 'hr_time', 'quality', 'warehouse', 'projects', 'ehs']
export const PROCESS_OBJECT = 'processes'

export const TXT = {
  en: {
    cat: { adopt: 'Adopt', adapt: 'Adapt', add: 'Add', abstain: 'Abstain' },
    catHint: { adopt: 'SAP standard as delivered', adapt: 'Standard with configuration or a changed way of working', add: 'Extension on top of standard (development, extensibility, add-on)', abstain: 'Not done in SAP' },
    cross: { asset_accounting: 'Asset accounting', controlling: 'Cost centres & controlling', materials: 'Materials & spare parts', production: 'Production & work centres', purchasing: 'Purchasing & services', hr_time: 'HR & time recording', quality: 'Quality & calibration', warehouse: 'Warehouse & stock', projects: 'Projects & capex', ehs: 'Safety & work permits' },
    crossWith: { asset_accounting: 'FI-AA', controlling: 'CO', materials: 'MM', production: 'PP', purchasing: 'MM-PUR', hr_time: 'HCM / CATS', quality: 'QM', warehouse: 'EWM / IM', projects: 'PS', ehs: 'EHS' },
    processes: 'Processes & background jobs', added: 'Added in Explore', usedToday: 'Used today', today: 'How it works today', note: 'Note', toClarify: 'to clarify',
  },
  de: {
    cat: { adopt: 'Adopt', adapt: 'Adapt', add: 'Add', abstain: 'Abstain' },
    catHint: { adopt: 'SAP-Standard wie ausgeliefert', adapt: 'Standard mit Customizing oder geänderter Arbeitsweise', add: 'Erweiterung zum Standard (Entwicklung, Erweiterbarkeit, Add-on)', abstain: 'Nicht in SAP abgebildet' },
    cross: { asset_accounting: 'Anlagenbuchhaltung', controlling: 'Kostenstellen & Controlling', materials: 'Material & Ersatzteile', production: 'Produktion & Arbeitsplätze', purchasing: 'Einkauf & Dienstleistungen', hr_time: 'Personal & Zeiterfassung', quality: 'Qualität & Kalibrierung', warehouse: 'Lager & Bestand', projects: 'Projekte & Investitionen', ehs: 'Arbeitssicherheit & Freigaben' },
    crossWith: { asset_accounting: 'FI-AA', controlling: 'CO', materials: 'MM', production: 'PP', purchasing: 'MM-PUR', hr_time: 'HCM / CATS', quality: 'QM', warehouse: 'EWM / IM', projects: 'PS', ehs: 'EHS' },
    processes: 'Prozesse & Hintergrundjobs', added: 'In Explore ergänzt', usedToday: 'Wird heute genutzt', today: 'Wie es heute läuft', note: 'Notiz', toClarify: 'zu klären',
  },
}

// Objects of the PM catalog (localized), plus a pseudo-object for processes without one,
// plus the objects the consultant added on the Explore map (rows of explore_objects whose
// id starts with "custom:"; their title and place on the map are kept in ai.custom).
export const isCustom = id => String(id || '').startsWith('custom:')
export function objectsFor(language, rows = []) {
  const t = TXT[language] || TXT.en
  const areas = PM.areas.map(a => ({ id: a.id, title: getAreaTitle(a, language) }))
  const objects = PM.objects.map(o => localizeObject(o, language))
  const custom = (rows || []).filter(r => isCustom(r.object_id) && r.ai?.custom?.title)
    .map(r => ({ id: r.object_id, area: 'custom', title: r.ai.custom.title, plain: r.ai.custom.plain || '', mapParent: r.ai.custom.parent || null, custom: true, tcodes: [], fields: [], questions: [] }))
  return {
    areas: [...areas, { id: 'processes', title: t.processes }, ...(custom.length ? [{ id: 'custom', title: t.added }] : [])],
    objects: [...objects, { id: PROCESS_OBJECT, area: 'processes', title: t.processes, plain: 'Periodic processes, background jobs and process variants', tcodes: [], fields: [], questions: [] }, ...custom],
  }
}

// ---- CRUD
export const listProjects = ownerId => supabase.from('explore_projects').select('*').eq('owner_id', ownerId).order('updated_at', { ascending: false }).then(need)
export const createProject = v => supabase.from('explore_projects').insert(v).select('*').single().then(need)
export const updateProject = (id, v) => supabase.from('explore_projects').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id).select('*').single().then(need)
export const deleteProject = id => supabase.from('explore_projects').delete().eq('id', id).then(need)
export async function loadProject(id) {
  const [p, items, objects, points, cross, changes, transcripts, suggestions] = await Promise.all([
    supabase.from('explore_projects').select('*').eq('id', id).single().then(need),
    supabase.from('explore_items').select('*').eq('project_id', id).order('sort').then(need),
    supabase.from('explore_objects').select('*').eq('project_id', id).then(need),
    supabase.from('explore_open_points').select('*').eq('project_id', id).order('created_at').then(need),
    supabase.from('explore_cross').select('*').eq('project_id', id).then(need),
    supabase.from('wani_changes').select('id,number,title,step,ricefw,explore_item_ids,updated_at').eq('explore_project_id', id).order('number').then(need).catch(() => []),
    supabase.from('explore_transcripts').select('id,file_name,meeting_title,meeting_date,status,error,delete_after,created_at').eq('project_id', id).order('created_at', { ascending: false }).then(need).catch(() => []),
    supabase.from('explore_suggestions').select('*').eq('project_id', id).order('created_at').then(need).catch(() => []),
  ])
  return { project: p, items, objects, points, cross, changes, transcripts, suggestions }
}
export const addItem = v => supabase.from('explore_items').insert(v).select('*').single().then(need)
export const updateItem = (id, v) => supabase.from('explore_items').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id).select('*').single().then(need)
export const deleteItem = id => supabase.from('explore_items').delete().eq('id', id).then(need)
export const saveObject = v => supabase.from('explore_objects').upsert(v, { onConflict: 'project_id,object_id' }).select('*').single().then(need)
// An object added on the map: its own row, so Wani checks it like any catalog object.
export const addCustomObject = (projectId, title, parent) => saveObject({ project_id: projectId, object_id: 'custom:' + crypto.randomUUID(), ai: { custom: { title: title.slice(0, 120), parent } } })
export async function deleteCustomObject(projectId, objectId) {
  if (!isCustom(objectId)) throw Error('Only objects added in Explore can be removed')
  await supabase.from('explore_items').delete().eq('project_id', projectId).eq('object_id', objectId).then(need)
  await supabase.from('explore_objects').delete().eq('project_id', projectId).eq('object_id', objectId).then(need)
}
export const addPoint = v => supabase.from('explore_open_points').insert(v).select('*').single().then(need)
export const updatePoint = (id, v) => supabase.from('explore_open_points').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id).select('*').single().then(need)
export const deletePoint = id => supabase.from('explore_open_points').delete().eq('id', id).then(need)
export const saveCross = v => supabase.from('explore_cross').upsert(v, { onConflict: 'project_id,topic' }).select('*').single().then(need)

// ---- Import from Prepare (discovery workshops, PM)
export async function prepareWorkshops(ownerId) {
  const rows = await supabase.from('discovery_workshops').select('id,client_name,title,project_name,call_date,catalog_id,engagement_id,session_no,legacy_system,client_language').eq('owner_id', ownerId).order('call_date', { ascending: false }).then(need)
  return rows.filter(w => !w.catalog_id || w.catalog_id === PM.catalogId)
}

const plain = v => v == null ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? Object.values(v).filter(x => typeof x === 'string' || typeof x === 'number').join(', ') : String(v)
const filled = v => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)

async function collectFromPrepare(workshop, project, language) {
  const t = TXT[language] || TXT.en
  // All sessions of the same engagement, oldest first; later sessions win for the same entry.
  let sessions = [workshop]
  if (workshop.engagement_id) {
    sessions = await supabase.from('discovery_workshops').select('id,call_date,session_no').eq('engagement_id', workshop.engagement_id).order('session_no').then(need)
  }
  const ids = sessions.map(s => s.id)
  const q = table => supabase.from(table).select('*').in('workshop_id', ids).then(need)
  const [entries, legacy, todos, processes, requests, parking] = await Promise.all([
    q('discovery_entries'), q('discovery_legacy_fields'), q('discovery_todos'), q('discovery_process_entries'), q('discovery_requests'), q('discovery_parking'),
  ])
  const order = Object.fromEntries(ids.map((id, i) => [id, i]))
  const latest = (rows, key) => { const m = new Map(); for (const r of [...rows].sort((a, b) => order[a.workshop_id] - order[b.workshop_id])) m.set(key(r), r); return [...m.values()] }
  const ent = latest(entries, e => [e.object_id, e.item_type, e.item_id].join('::'))
  const procs = latest(processes, p => p.process_id)
  const outOfScope = new Set(ent.filter(e => e.item_type === 'object_status' && e.value?.status === 'out_of_scope').map(e => e.object_id))
  const { objects } = objectsFor(language)
  const byId = Object.fromEntries(objects.map(o => [o.id, o]))

  const items = [], points = []
  let sort = 0
  const push = (object_id, x) => items.push({ project_id: project.id, object_id, origin: 'prepare', sort: sort++, ...x })
  for (const o of objects) {
    if (o.id === PROCESS_OBJECT || outOfScope.has(o.id)) continue
    const mine = ent.filter(e => e.object_id === o.id)
    for (const e of mine) {
      const v = e.value || {}
      const ref = [e.object_id, e.item_type, e.item_id].join('::')
      if (e.item_type === 'field' || e.item_type === 'custom_field') {
        if (!['needed', 'clarify'].includes(v.mark)) continue
        const label = e.item_type === 'field' ? (o.fields.find(f => f.id === e.item_id)?.label || e.item_id) : (v.label || v.text || e.item_id)
        push(o.id, { kind: 'field', source_ref: ref, label, today: v.note || t.usedToday })
        if (v.mark === 'clarify') points.push({ object_id: o.id, text: label + (v.note ? ' — ' + v.note : '') + ' (' + t.toClarify + ')', origin: 'prepare', source_ref: ref })
      } else if (e.item_type === 'question' || e.item_type === 'custom_question') {
        if (!filled(v.answer) && !v.note) continue
        const label = e.item_type === 'question' ? (o.questions.find(x => x.id === e.item_id)?.text || e.item_id) : (v.text || v.label || e.item_id)
        push(o.id, { kind: 'question', source_ref: ref, label, today: [plain(v.answer), v.other, v.note].filter(Boolean).join(' — ') })
      } else if ((e.item_type === 'legacy_today' || e.item_type === 'note') && v.text) {
        push(o.id, { kind: 'note', source_ref: ref, label: e.item_type === 'note' ? t.note : t.today, today: v.text })
      }
    }
    for (const f of legacy.filter(f => f.object_id === o.id && f.sap_handling !== 'not_needed')) {
      push(o.id, { kind: 'legacy_field', source_ref: 'legacy::' + f.id, label: f.source_field, today: [f.meaning, f.used_today].filter(Boolean).join(' — '), requirement: f.note || '' })
    }
  }
  for (const p of procs.filter(p => ['valid', 'clarify'].includes(p.status))) {
    const cat = PM_PROCESSES.processes.find(x => x.id === p.process_id)
    const def = cat ? localizeProcess(cat, language) : null
    const title = def?.title || p.custom?.title || p.process_id
    const rel = String(def?.relatedObjects || '').split(',').map(s => s.trim()).find(id => byId[id] && !outOfScope.has(id))
    const answers = Object.entries(p.answers || {}).map(([qid, a]) => { const qq = def?.questions?.find(x => x.id === qid); return filled(a?.answer) ? (qq ? qq.text + ': ' : '') + plain(a.answer) : '' }).filter(Boolean)
    push(rel || PROCESS_OBJECT, { kind: 'process', source_ref: 'process::' + p.process_id, label: title, today: [p.frequency, p.run_window, p.responsible, p.today, ...answers, p.note].filter(Boolean).join(' — ') })
    if (p.status === 'clarify') points.push({ object_id: rel || PROCESS_OBJECT, text: title + ' (' + t.toClarify + ')' + (p.note ? ' — ' + p.note : ''), origin: 'prepare', source_ref: 'process::' + p.process_id })
  }
  const seen = new Set()
  const once = s => { const k = String(s).trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true }
  for (const x of todos.filter(x => !x.done && once(x.text))) points.push({ object_id: byId[x.object_id] ? x.object_id : null, text: x.text, owner_name: x.owner || null, due_date: x.due_date || null, origin: 'prepare', source_ref: 'todo::' + x.id })
  for (const x of requests.filter(x => (x.status || 'open') === 'open' && once(x.item))) points.push({ object_id: byId[x.related_id] ? x.related_id : null, text: x.item + (x.note ? ' — ' + x.note : ''), due_date: x.due_date || null, origin: 'prepare', source_ref: 'request::' + x.id })
  for (const x of parking.filter(x => x.status !== 'dropped' && once(x.text))) points.push({ object_id: byId[x.context_id] ? x.context_id : null, text: x.text, origin: 'prepare', source_ref: 'parking::' + x.id })

  return { items, points: points.map(p => ({ ...p, project_id: project.id })), ids }
}

const insertAll = async (table, rows) => { const out = []; for (let i = 0; i < rows.length; i += 200) out.push(...await supabase.from(table).insert(rows.slice(i, i + 200)).select('*').then(need)); return out }

export async function importFromPrepare(workshop, project, language) {
  const { items, points, ids } = await collectFromPrepare(workshop, project, language)
  const inserted = await insertAll('explore_items', items)
  await insertAll('explore_open_points', points)
  await updateProject(project.id, { source_workshop_ids: ids })
  return { items: inserted.length, points: points.length }
}

// Reads the Prepare workshop again: new entries come in, changed ones are updated and
// checked again by Wani (their decision stays, marked as based on the old text). Entries
// removed in Prepare stay, so no decision is lost silently.
export async function refreshFromPrepare(project, current, language) {
  const first = await supabase.from('discovery_workshops').select('id,engagement_id').in('id', project.source_workshop_ids || []).limit(1).then(need)
  if (!first.length) throw Error('The Prepare workshop of this project no longer exists.')
  const { items, points, ids } = await collectFromPrepare(first[0], project, language)
  const byRef = new Map(current.items.filter(i => i.source_ref).map(i => [i.source_ref, i]))
  const fresh = [], changed = []
  let sort = Math.max(0, ...current.items.filter(i => i.origin === 'prepare').map(i => i.sort || 0)) + 1
  for (const x of items) {
    const old = byRef.get(x.source_ref)
    if (!old) { fresh.push({ ...x, sort: sort++ }); continue }
    if ((old.label || '') !== (x.label || '') || (old.today || '') !== (x.today || '') || (old.requirement || '') !== (x.requirement || '')) changed.push({ old, x })
  }
  const added = await insertAll('explore_items', fresh)
  const updated = []
  for (const { old, x } of changed) updated.push(await updateItem(old.id, { label: x.label, today: x.today || null, requirement: x.requirement || null, ai: old.decision ? { changed_after_decision: true } : null, ai_at: null }))
  const knownPts = new Set(current.points.map(p => p.source_ref).filter(Boolean))
  const newPts = await insertAll('explore_open_points', points.filter(p => !p.source_ref || !knownPts.has(p.source_ref)))
  await updateProject(project.id, { source_workshop_ids: ids })
  return { added, updated, points: newPts }
}

// ---- WRICEF: "Add" entries are built as changes in the Changes section, linked to the project.
export const RICEFW = ['workflow', 'report', 'interface', 'conversion', 'enhancement', 'form', 'extensibility', 'other']
export const RICEFW_LABEL = { workflow: 'Workflow', report: 'Report', interface: 'Interface', conversion: 'Conversion', enhancement: 'Enhancement', form: 'Form', extensibility: 'Key-user extensibility', other: 'Other' }
export const loadChanges = projectId => supabase.from('wani_changes').select('id,number,title,step,ricefw,explore_item_ids,updated_at').eq('explore_project_id', projectId).order('number').then(need)

function requirementText(project, items, titleOf, ricefw) {
  const lines = [
    `Requirement from the Explore phase (fit-to-standard, SAP PM) of "${project.title}"${project.client_name ? ' for ' + project.client_name : ''}${project.legacy_system ? ', replacing ' + project.legacy_system : ''}. Decided as Add${ricefw ? ' (' + (RICEFW_LABEL[ricefw] || ricefw) + ')' : ''}: it needs something on top of SAP standard.`,
  ]
  for (const it of items) {
    const a = it.ai || {}
    lines.push('', `${titleOf(it.object_id)} — ${it.label}`)
    if (it.today) lines.push('How it works today: ' + it.today)
    if (it.requirement) lines.push('Requirement: ' + it.requirement)
    if (a.standard) lines.push('Closest SAP standard: ' + a.standard)
    if (a.comment) lines.push('Assessment in Explore: ' + a.comment)
    if (a.impossible_reason) lines.push('Why standard does not fit: ' + a.impossible_reason)
    if (it.decision_note) lines.push('Decision note: ' + it.decision_note)
  }
  lines.push('', 'Help me make this requirement complete for a functional specification.')
  return lines.join('\n')
}

export async function startChange(project, items, titleOf, ricefw) {
  const row = await supabase.from('wani_changes').insert({
    title: items.length === 1 ? items[0].label : `${titleOf(items[0].object_id)}: ${items.length} requirements`,
    module: 'PM', ricefw: ricefw || null, explore_project_id: project.id, explore_item_ids: items.map(i => i.id),
    requirement: { conversation: [{ role: 'user', text: requirementText(project, items, titleOf, ricefw) }] },
    // The standard check already run in Explore carries over to the "Standard & design" step.
    ...(items.length === 1 && items[0].ai?.check?.coverage ? { standard: { coverage: items[0].ai.check.coverage, design: items[0].ai.check.design || undefined, decision: 'custom', decision_note: items[0].decision_note || '' } } : {}),
  }).select('id,number,title,step,ricefw,explore_item_ids,updated_at').single().then(need)
  return row
}
export const linkToChange = (change, itemIds) => supabase.from('wani_changes').update({ explore_item_ids: [...new Set([...(change.explore_item_ids || []), ...itemIds])] }).eq('id', change.id).select('id,number,title,step,ricefw,explore_item_ids,updated_at').single().then(need)
export const unlinkFromChange = (change, itemId) => supabase.from('wani_changes').update({ explore_item_ids: (change.explore_item_ids || []).filter(x => x !== itemId) }).eq('id', change.id).select('id,number,title,step,ricefw,explore_item_ids,updated_at').single().then(need)

// ---- Workshop transcripts (fit-to-standard workshops)
const TYPES = { txt: 'text/plain', vtt: 'text/vtt', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' }
export async function uploadExploreTranscript(project, userId, file, { title, date, days, consentText }) {
  const ext = file.name.split('.').at(-1).toLowerCase()
  if (!TYPES[ext]) throw Error('Use a TXT, VTT, DOCX, MP3, M4A or WAV file')
  if (file.size > 20 * 1024 * 1024) throw Error('Maximum file size is 20 MB')
  const path = userId + '/explore/' + project.id + '/' + crypto.randomUUID() + '.' + ext
  const up = await supabase.storage.from('discovery-transcripts').upload(path, file, { upsert: false, contentType: TYPES[ext] })
  if (up.error) throw up.error
  try {
    return await supabase.from('explore_transcripts').insert({
      project_id: project.id, file_path: path, file_name: file.name.slice(0, 200), meeting_title: title?.trim() || null, meeting_date: date || null,
      consent_given_at: new Date().toISOString(), consent_text: consentText, delete_after: days ? new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) : null,
    }).select('id,file_name,meeting_title,meeting_date,status,error,delete_after,created_at').single().then(need)
  } catch (e) { await supabase.storage.from('discovery-transcripts').remove([path]); throw e }
}
export async function deleteExploreTranscript(t, userId, projectId) {
  const row = await supabase.from('explore_transcripts').select('file_path').eq('id', t.id).maybeSingle()
  if (row.data?.file_path) await supabase.storage.from('discovery-transcripts').remove([row.data.file_path])
  await supabase.from('explore_transcripts').delete().eq('id', t.id).then(need)
}
export const updateSuggestion = (id, v) => supabase.from('explore_suggestions').update(v).eq('id', id).select('*').single().then(need)
export const reloadTranscriptState = async id => ({
  transcripts: await supabase.from('explore_transcripts').select('id,file_name,meeting_title,meeting_date,status,error,delete_after,created_at').eq('project_id', id).order('created_at', { ascending: false }).then(need),
  suggestions: await supabase.from('explore_suggestions').select('*').eq('project_id', id).order('created_at').then(need),
})
// Runs the analysis and reports progress (Server-Sent Events).
export async function analyseExploreTranscript(session, transcriptId, projectId, objects, onEvent, reanalyse = false) {
  const r = await fetch('/api/explore-transcript', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ transcriptId, projectId, reanalyse, objects }) })
  if (!r.ok || !r.body) { const d = await r.json().catch(() => ({})); throw Error(d.error || 'Transcript analysis failed') }
  const reader = r.body.getReader(), dec = new TextDecoder()
  let buf = '', last = null
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2)
      const line = chunk.split('\n').find(l => l.startsWith('data: '))
      if (!line) continue
      const e = JSON.parse(line.slice(6)); last = e; onEvent?.(e)
      if (e.type === 'error') throw Error(e.error)
    }
  }
  return last
}
