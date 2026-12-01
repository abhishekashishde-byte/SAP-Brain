import { useEffect, useMemo, useRef, useState } from 'react'
import { WaniLogo, WaniWordmark } from '../../pages/Login.jsx'
import SectionNav from '../../components/SectionNav.jsx'
import {
  TXT, CATEGORIES, CROSS_TOPICS, PROCESS_OBJECT, PM_PROCESSES, objectsFor,
  listProjects, createProject, updateProject, deleteProject, loadProject,
  addItem, updateItem, deleteItem, saveObject, addPoint, updatePoint, deletePoint, saveCross,
  prepareWorkshops, importFromPrepare,
  RICEFW, RICEFW_LABEL, startChange, linkToChange, unlinkFromChange,
} from './exploreData.js'
import './Explore.css'

const url = (q = {}) => '/explore?' + new URLSearchParams({ module: 'pm', ...q }).toString()
const fmt = d => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : ''

async function api(session, body) {
  const r = await fetch('/api/explore', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Wani could not answer')
  return d
}

// An item needs the consultant's attention when Wani could not map it, is unsure,
// suggests something beyond standard, or a question is open.
const attention = it => {
  const a = it.ai || {}
  return !!(a.impossible || a.confidence === 'low' || a.category === 'add' || a.category === 'abstain' || a.open_question)
}
const decided = it => !!it.decision && (!['add', 'abstain'].includes(it.decision) || !!(it.decision_note || '').trim())

export default function ExplorePage({ session }) {
  const params = new URLSearchParams(location.search)
  const projectId = params.get('project')
  return (
    <main className="ex has-sn">
      <header className="ex-top">
        <a className="ex-brand" href="/" aria-label="Back to Wani chat"><WaniLogo size={24} dark /><WaniWordmark height={13} dark /></a>
        <SectionNav current="implementation" />
      </header>
      <nav className="ex-crumbs" aria-label="Breadcrumb">
        <a href="/implementation">Implementation</a><span aria-hidden="true">/</span>
        {projectId ? <a href={url()}>Explore</a> : <span aria-current="page">Explore</span>}
      </nav>
      {projectId ? <Project id={projectId} session={session} /> : <Projects session={session} />}
    </main>
  )
}

/* ---------------- Project list + new project ---------------- */

function Projects({ session }) {
  const uid = session.user.id
  const [rows, setRows] = useState(null)
  const [mode, setMode] = useState(null) // 'blank' | 'import'
  const [error, setError] = useState('')
  useEffect(() => { listProjects(uid).then(setRows).catch(e => { setError(e.message); setRows([]) }) }, [uid])

  return (
    <>
      <section className="ex-hero">
        <p className="ex-phase">Phase 03 · SAP PM</p>
        <h1>Explore</h1>
        <p className="ex-lead">Fit-to-standard: hold every requirement from the Prepare phase against SAP standard PM. Wani suggests how each one fits — you decide Adopt, Adapt, Add or Abstain, entry by entry.</p>
      </section>

      <section className="ex-start" aria-label="Start an Explore project">
        <button className={'ex-start-card' + (mode === 'import' ? ' is-on' : '')} onClick={() => setMode(mode === 'import' ? null : 'import')} aria-expanded={mode === 'import'}>
          <strong>Continue from a Prepare workshop</strong>
          <span>Bring in everything captured — fields, answers, legacy fields, processes and open points — object by object.</span>
        </button>
        <button className={'ex-start-card' + (mode === 'blank' ? ' is-on' : '')} onClick={() => setMode(mode === 'blank' ? null : 'blank')} aria-expanded={mode === 'blank'}>
          <strong>Start directly in Explore</strong>
          <span>No Prepare phase in Wani? Create the project and enter the requirements yourself per SAP PM object.</span>
        </button>
      </section>
      {mode === 'import' && <ImportForm session={session} onError={setError} />}
      {mode === 'blank' && <BlankForm onError={setError} />}
      {error && <p className="ex-error" role="alert">{error}</p>}

      <h2 className="ex-sub">Explore projects</h2>
      {rows === null && <p className="ex-muted">Loading…</p>}
      {rows?.length === 0 && <p className="ex-muted">No Explore project yet.</p>}
      {rows?.length > 0 && (
        <ul className="ex-list">
          {rows.map(p => (
            <li key={p.id}><a href={url({ project: p.id })}>
              <span className="ex-list-name">{p.client_name || p.title}</span>
              <span className="ex-list-meta">{p.title}{p.source_workshop_ids?.length ? ' · from Prepare' : ''}</span>
              <span className="ex-list-date">{fmt(p.updated_at)}</span>
            </a></li>
          ))}
        </ul>
      )}
    </>
  )
}

function BlankForm({ onError }) {
  const [v, setV] = useState({ client_name: '', title: 'PM fit-to-standard', language: 'en', legacy_system: '' })
  const [busy, setBusy] = useState(false)
  const go = async e => {
    e.preventDefault(); setBusy(true); onError('')
    try { const p = await createProject({ ...v, client_name: v.client_name.trim() || null, legacy_system: v.legacy_system.trim() || null }); location.href = url({ project: p.id }) }
    catch (err) { onError(err.message); setBusy(false) }
  }
  return (
    <form className="ex-form" onSubmit={go}>
      <label>Customer<input value={v.client_name} onChange={e => setV({ ...v, client_name: e.target.value })} required /></label>
      <label>Project title<input value={v.title} onChange={e => setV({ ...v, title: e.target.value })} required /></label>
      <label>Legacy system<input value={v.legacy_system} onChange={e => setV({ ...v, legacy_system: e.target.value })} placeholder="e.g. Maximo" /></label>
      <label>Language for Wani's comments<select value={v.language} onChange={e => setV({ ...v, language: e.target.value })}><option value="en">English</option><option value="de">German</option></select></label>
      <button className="ex-btn ex-primary" disabled={busy}>{busy ? 'Creating…' : 'Create Explore project'}</button>
    </form>
  )
}

function ImportForm({ session, onError }) {
  const [ws, setWs] = useState(null)
  const [pick, setPick] = useState('')
  const [language, setLanguage] = useState('en')
  const [busy, setBusy] = useState('')
  useEffect(() => { prepareWorkshops(session.user.id).then(setWs).catch(e => { onError(e.message); setWs([]) }) }, [session.user.id])
  // One row per engagement (all its sessions come along).
  const groups = useMemo(() => {
    const m = new Map()
    for (const w of ws || []) { const k = w.engagement_id || w.id; if (!m.has(k)) m.set(k, { ...w, sessions: 0 }); m.get(k).sessions++ }
    return [...m.values()]
  }, [ws])
  const chosen = groups.find(g => g.id === pick)
  useEffect(() => { if (chosen) setLanguage(chosen.client_language === 'de' ? 'de' : 'en') }, [pick])
  const go = async () => {
    if (!chosen) return
    setBusy('Creating project…'); onError('')
    try {
      const p = await createProject({ client_name: chosen.client_name, title: chosen.project_name || chosen.title || 'PM fit-to-standard', language, legacy_system: chosen.legacy_system || null })
      setBusy('Bringing in what was captured…')
      await importFromPrepare(chosen, p, language)
      location.href = url({ project: p.id })
    } catch (e) { onError(e.message); setBusy('') }
  }
  return (
    <div className="ex-form">
      {ws === null && <p className="ex-muted">Loading PM workshops…</p>}
      {ws?.length === 0 && <p className="ex-muted">No PM workshop found. Start directly in Explore instead.</p>}
      {groups.length > 0 && (
        <fieldset className="ex-pick">
          <legend>Prepare workshop</legend>
          {groups.map(g => (
            <label key={g.id} className={pick === g.id ? 'is-on' : ''}>
              <input type="radio" name="ws" value={g.id} checked={pick === g.id} onChange={() => setPick(g.id)} />
              <span><strong>{g.client_name}</strong> · {g.project_name || g.title}</span>
              <small>{g.sessions > 1 ? g.sessions + ' sessions' : fmt(g.call_date)}</small>
            </label>
          ))}
        </fieldset>
      )}
      {chosen && <>
        <label>Language for Wani's comments<select value={language} onChange={e => setLanguage(e.target.value)}><option value="en">English</option><option value="de">German</option></select></label>
        <button className="ex-btn ex-primary" disabled={!!busy} onClick={go}>{busy || 'Create and import'}</button>
      </>}
    </div>
  )
}

/* ---------------- One project ---------------- */

function Project({ id, session }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') || 'align')
  const reload = () => loadProject(id).then(setData).catch(e => setError(e.message))
  useEffect(() => { reload() }, [id])
  useEffect(() => { const u = new URL(location.href); u.searchParams.set('tab', tab); history.replaceState(null, '', u) }, [tab])
  if (error) return <p className="ex-error" role="alert">{error}</p>
  if (!data) return <p className="ex-muted ex-pad">Loading…</p>
  const { project, items, points } = data
  const lang = project.language === 'de' ? 'de' : 'en'
  const t = TXT[lang]
  const setItems = fn => setData(d => ({ ...d, items: typeof fn === 'function' ? fn(d.items) : fn }))
  const setPoints = fn => setData(d => ({ ...d, points: typeof fn === 'function' ? fn(d.points) : fn }))
  const setObjects = fn => setData(d => ({ ...d, objects: typeof fn === 'function' ? fn(d.objects) : fn }))
  const setCross = fn => setData(d => ({ ...d, cross: typeof fn === 'function' ? fn(d.cross) : fn }))
  const setChanges = fn => setData(d => ({ ...d, changes: typeof fn === 'function' ? fn(d.changes) : fn }))
  const toBuild = items.filter(i => decided(i) && i.decision === 'add')
  const unbuilt = toBuild.filter(i => !(data.changes || []).some(c => (c.explore_item_ids || []).includes(i.id))).length

  const done = items.filter(decided).length
  const impossible = items.filter(i => i.ai?.impossible).length
  const openPts = points.filter(p => p.status !== 'resolved')
  const blocking = openPts.filter(p => p.blocking).length
  const byCat = Object.fromEntries(CATEGORIES.map(c => [c, items.filter(i => decided(i) && i.decision === c).length]))

  return (
    <>
      <ProjectHead project={project} onSaved={p => setData(d => ({ ...d, project: p }))} />
      <div className="ex-stats" aria-label="Progress">
        <div className="ex-stat"><span className="ex-stat-n">{done}<small>/{items.length}</small></span><span>decided</span>
          <div className="ex-bar" aria-hidden="true">{CATEGORIES.map(c => <i key={c} className={'c-' + c} style={{ width: (items.length ? byCat[c] / items.length * 100 : 0) + '%' }} />)}</div>
          <span className="ex-legend">{CATEGORIES.map(c => <span key={c}><i className={'c-' + c} />{t.cat[c]} {byCat[c]}</span>)}</span>
        </div>
        <button className={'ex-stat ex-stat-btn' + (impossible ? ' is-bad' : '')} onClick={() => setTab('summary')}><span className="ex-stat-n">{impossible}</span><span>impossible to map</span></button>
        <button className={'ex-stat ex-stat-btn' + (blocking ? ' is-bad' : '')} onClick={() => setTab('points')}><span className="ex-stat-n">{blocking}</span><span>blocking open points</span><small className="ex-stat-sub">{openPts.length} open in total</small></button>
      </div>
      <div className="ex-tabs" role="tablist">
        {[['align', 'Alignment'], ['points', 'Open points' + (openPts.length ? ` (${openPts.length})` : '')], ['cross', 'Cross-area topics'], ['build', 'WRICEF' + (toBuild.length ? ` (${toBuild.length})` : '')], ['apps', 'Apps & T-codes'], ['summary', 'Summary']].map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{l}{k === 'points' && blocking > 0 && <span className="ex-dot" aria-label={blocking + ' blocking'} />}{k === 'build' && unbuilt > 0 && <span className="ex-dot ex-dot-amber" aria-label={unbuilt + ' not started'} />}</button>)}
      </div>
      {tab === 'align' && <Alignment data={data} lang={lang} session={session} setItems={setItems} setObjects={setObjects} setPoints={setPoints} />}
      {tab === 'points' && <OpenPoints data={data} lang={lang} setPoints={setPoints} />}
      {tab === 'cross' && <Cross data={data} lang={lang} session={session} setCross={setCross} setPoints={setPoints} />}
      {tab === 'build' && <Build data={data} lang={lang} setChanges={setChanges} />}
      {tab === 'apps' && <Apps data={data} lang={lang} session={session} setObjects={setObjects} />}
      {tab === 'summary' && <Summary data={data} lang={lang} />}
    </>
  )
}

function ProjectHead({ project, onSaved }) {
  const [title, setTitle] = useState(project.title)
  const save = async () => { if (title.trim() && title !== project.title) onSaved(await updateProject(project.id, { title: title.trim() })) }
  const remove = async () => { if (confirm('Delete this Explore project with all decisions and open points?')) { await deleteProject(project.id); location.href = url() } }
  return (
    <div className="ex-head">
      <div>
        <p className="ex-phase">Explore · {project.client_name || 'Customer'}{project.legacy_system ? ' · from ' + project.legacy_system : ''}</p>
        <input className="ex-title" value={title} onChange={e => setTitle(e.target.value)} onBlur={save} aria-label="Project title" />
      </div>
      <button className="ex-btn ex-ghost" onClick={remove}>Delete</button>
    </div>
  )
}

/* ---------------- Alignment ---------------- */

function Alignment({ data, lang, session, setItems, setObjects, setPoints }) {
  const t = TXT[lang]
  const { project, items, objects: objRows, points } = data
  const { areas, objects } = useMemo(() => objectsFor(lang), [lang])
  // Objects shown: those with entries (or all, for a blank project).
  // Every PM object is in scope of fit-to-standard, also those the Prepare phase never touched.
  const shown = objects
  const discussed = new Set(items.filter(i => i.origin === 'prepare').map(i => i.object_id))
  const [sel, setSel] = useState(() => shown[0]?.id)
  const [filter, setFilter] = useState('attention')
  const [busy, setBusy] = useState({})
  const [error, setError] = useState('')
  const obj = objects.find(o => o.id === sel) || shown[0]
  const objAi = objRows.find(r => r.object_id === obj?.id)?.ai || {}
  const mine = items.filter(i => i.object_id === obj?.id)
  const openFor = id => points.filter(p => p.object_id === id && p.status !== 'resolved')

  // Standard check — the same loop as in Changes, verified against SAP Help / Fiori apps library.
  const [checking, setChecking] = useState({})
  async function check(it) {
    setChecking(c => ({ ...c, [it.id]: true }))
    try {
      const o = objects.find(x => x.id === it.object_id)
      const out = await api(session, { action: 'standard', language: lang, legacySystem: project.legacy_system, item: { object: o?.title, label: it.label, today: it.today, requirement: it.requirement, comment: it.ai?.comment } })
      const row = await updateItem(it.id, { ai: { ...(it.ai || {}), check: { ...out, at: new Date().toISOString() } } })
      setItems(all => all.map(x => x.id === row.id ? row : x))
    } catch (e) { setError(it.label + ': ' + e.message) }
    finally { setChecking(c => ({ ...c, [it.id]: false })) }
  }
  // One pass per object: (1) what SAP standard needs here even if the legacy system has
  // nothing for it, (2) align every captured entry, (3) full standard check for the
  // critical ones. "again" re-runs everything for the object.
  const itemsRef = useRef(items); itemsRef.current = items
  const objRef = useRef(objRows); objRef.current = objRows
  async function align(o, again = false) {
    setBusy(b => ({ ...b, [o.id]: true })); setError('')
    try {
      const prev = objRef.current.find(r => r.object_id === o.id)
      let objectAi = { ...(prev?.ai || {}) }
      let list = itemsRef.current.filter(i => i.object_id === o.id)
      const saveObj = async () => { const row = await saveObject({ project_id: project.id, object_id: o.id, ai: objectAi, ai_at: new Date().toISOString(), apps: prev?.apps || {} }); setObjects(r => [...r.filter(x => x.object_id !== o.id), row]) }
      if (!objectAi.scope_at || again) {
        const topics = o.id === PROCESS_OBJECT ? PM_PROCESSES.processes.map(p => p.title) : [...(o.fields || []).map(f => f.label), ...(o.questions || []).map(q => q.text)]
        const out = await api(session, { action: 'scope', language: lang, legacySystem: project.legacy_system, object: { id: o.id, title: o.title, plain: o.plain, area: areas.find(a => a.id === o.area)?.title, tcodes: o.tcodes, topics }, items: list.filter(i => i.origin !== 'standard').map(i => ({ label: i.label, today: i.today })) })
        const known = new Set(list.map(i => i.label.trim().toLowerCase()))
        const now = new Date().toISOString()
        const fresh = out.items.filter(x => !known.has(x.label.trim().toLowerCase()))
        const added = await Promise.all(fresh.map((x, k) => addItem({ project_id: project.id, object_id: o.id, origin: 'standard', kind: 'standard', label: x.label, ai: x.ai, ai_at: now, sort: 50000 + k })))
        if (added.length) { setItems(all => [...all, ...added]); list = [...list, ...added] }
        objectAi.scope_at = now
        await saveObj()
      }
      const toAlign = list.filter(i => i.origin !== 'standard' && (again || !i.ai_at))
      const done = [...list.filter(i => i.origin === 'standard')]
      for (let i = 0; i < toAlign.length; i += 30) {
        const chunk = toAlign.slice(i, i + 30)
        const out = await api(session, { action: 'align', language: lang, legacySystem: project.legacy_system, object: { id: o.id, title: o.title, plain: o.plain, area: areas.find(a => a.id === o.area)?.title, tcodes: o.tcodes }, items: chunk.map(x => ({ id: x.id, kind: x.kind, label: x.label, today: x.today, requirement: x.requirement })) })
        if (out.object?.standard) objectAi = { ...objectAi, ...out.object }
        const now = new Date().toISOString()
        const saved = await Promise.all(out.items.filter(r => !r.missing).map(r => { const { id, ...ai } = r; return updateItem(id, { ai, ai_at: now }) }))
        const m = Object.fromEntries(saved.map(s => [s.id, s]))
        setItems(all => all.map(x => m[x.id] || x))
        done.push(...saved)
      }
      if (toAlign.length) await saveObj()
      // Entries Wani would build on top of standard, cannot map, or is unsure about go
      // through the full standard check before anyone decides them.
      const critical = done.filter(x => !x.ai?.check && (x.ai?.category === 'add' || x.ai?.impossible || x.ai?.confidence === 'low'))
      for (let k = 0; k < critical.length; k += 2) await Promise.all(critical.slice(k, k + 2).map(check))
    } catch (e) { setError(o.title + ': ' + e.message) }
    finally { setBusy(b => ({ ...b, [o.id]: false })) }
  }
  const pending = shown.filter(o => !objRows.find(r => r.object_id === o.id)?.ai?.scope_at || items.some(i => i.object_id === o.id && !i.ai_at))
  async function alignAll() {
    for (let i = 0; i < pending.length; i += 3) await Promise.all(pending.slice(i, i + 3).map(o => align(o)))
  }
  const anyBusy = Object.values(busy).some(Boolean)

  const seen = mine.some(i => i.ai_at)
  // Before Wani has looked at an object there is nothing to flag yet: show every entry.
  const f = seen ? filter : 'all'
  const visible = mine.filter(i => f === 'all' ? true : f === 'open' ? !decided(i) : attention(i) && !decided(i))
    .sort((a, b) => (b.ai?.impossible ? 1 : 0) - (a.ai?.impossible ? 1 : 0) || (attention(b) ? 1 : 0) - (attention(a) ? 1 : 0) || a.sort - b.sort)

  return (
    <div className="ex-align">
      <aside className="ex-rail" aria-label="SAP PM objects">
        {pending.length > 0 && <button className="ex-btn ex-primary ex-wide" disabled={anyBusy} onClick={alignAll}>{anyBusy ? 'Wani is checking…' : `Check ${pending.length} PM objects against SAP standard`}</button>}
        <label className="ex-rail-select">Object
          <select value={obj?.id} onChange={e => setSel(e.target.value)}>{shown.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
        </label>
        <div className="ex-rail-list">
          {areas.map(a => {
            const os = shown.filter(o => o.area === a.id)
            if (!os.length) return null
            return <div key={a.id} className="ex-rail-area"><span className="ex-rail-h">{a.title}</span>
              {os.map(o => {
                const its = items.filter(i => i.object_id === o.id), d = its.filter(decided).length
                const bad = its.some(i => i.ai?.impossible), blk = openFor(o.id).some(p => p.blocking)
                return <button key={o.id} className={'ex-rail-o' + (o.id === obj?.id ? ' is-on' : '')} onClick={() => setSel(o.id)} aria-current={o.id === obj?.id}>
                  <span className={'ex-rail-t' + (discussed.has(o.id) ? '' : ' is-new')}>{o.title}</span>
                  <span className="ex-rail-m">{busy[o.id] ? <span className="ex-spin" aria-label="aligning" /> : its.length ? `${d}/${its.length}` : '–'}{bad && <i className="ex-flag-bad" title="Impossible to map" />}{blk && <i className="ex-flag-blk" title="Blocking open point" />}</span>
                </button>
              })}
            </div>
          })}
        </div>
      </aside>

      {obj && <section className="ex-object" aria-label={obj.title}>
        <div className="ex-object-head">
          <div>
            <h2>{obj.title}</h2>
            {objAi.standard ? <p className="ex-std"><span>SAP standard</span>{objAi.standard}</p> : <p className="ex-muted">{obj.plain}</p>}
            {objAi.summary && <p className="ex-object-sum">{objAi.summary}</p>}
          </div>
          <button className="ex-btn" disabled={busy[obj.id]} onClick={() => align(obj, !!objAi.scope_at)}>{busy[obj.id] ? 'Checking…' : objAi.scope_at ? 'Check again' : 'Check against SAP standard'}</button>
        </div>
        {error && <p className="ex-error" role="alert">{error}</p>}
        {openFor(obj.id).some(p => p.blocking) && <div className="ex-blocking-note">
          <strong>Blocking for this object</strong>
          <ul>{openFor(obj.id).filter(p => p.blocking).map(p => <li key={p.id}>{p.text}</li>)}</ul>
        </div>}
        {seen && <div className="ex-filter" role="radiogroup" aria-label="Show entries">
          {[['attention', 'Needs attention', mine.filter(i => attention(i) && !decided(i)).length], ['open', 'Not decided', mine.filter(i => !decided(i)).length], ['all', 'All', mine.length]].map(([k, l, n]) =>
            <button key={k} role="radio" aria-checked={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>{l} <span>{n}</span></button>)}
        </div>}
        {!objAi.scope_at && !busy[obj.id] && <p className="ex-hint">{discussed.has(obj.id) ? 'Wani has not looked at this object yet.' : 'Not discussed in Prepare — but SAP still needs it set up.'} The check lists what SAP standard needs here (even what the legacy system does not have), and gives a suggestion and comment for each entry.</p>}
        {busy[obj.id] && <p className="ex-check-run"><span className="ex-spin" /> Checking {obj.title} against SAP standard…</p>}
        {visible.length === 0 && mine.length > 0 && <p className="ex-muted ex-pad">{f === 'attention' ? 'Nothing here needs special attention. Switch to "Not decided" to go through the rest.' : 'Every entry is decided.'}</p>}
        <div className="ex-items">
          {visible.map(it => <Item key={it.id} it={it} t={t} onCheck={() => check(it)} checking={!!checking[it.id]} project={project} setItems={setItems} setPoints={setPoints} points={points} change={(data.changes || []).find(c => (c.explore_item_ids || []).includes(it.id))} />)}
        </div>
        <AddItem project={project} objectId={obj.id} onAdd={row => { setItems(all => [...all, row]); setFilter('all') }} />
      </section>}
    </div>
  )
}

function Item({ it, t, project, setItems, setPoints, points, change, onCheck, checking }) {
  const a = it.ai || {}
  const [note, setNote] = useState(it.decision_note || '')
  const [err, setErr] = useState('')
  const needsReason = ['add', 'abstain'].includes(it.decision) && !(it.decision_note || '').trim()
  const choose = async c => {
    setErr('')
    try { const row = await updateItem(it.id, { decision: it.decision === c ? null : c, decided_at: it.decision === c ? null : new Date().toISOString() }); setItems(all => all.map(x => x.id === row.id ? row : x)) }
    catch (e) { setErr(e.message) }
  }
  const saveNote = async () => {
    if ((note || '') === (it.decision_note || '')) return
    try { const row = await updateItem(it.id, { decision_note: note.trim() || null }); setItems(all => all.map(x => x.id === row.id ? row : x)) } catch (e) { setErr(e.message) }
  }
  const remove = async () => { if (confirm('Remove this entry?')) { await deleteItem(it.id); setItems(all => all.filter(x => x.id !== it.id)) } }
  const already = points.some(p => p.item_id === it.id)
  const raise = async () => {
    const row = await addPoint({ project_id: project.id, object_id: it.object_id, item_id: it.id, text: a.open_question, origin: 'ai' })
    setPoints(p => [...p, row])
  }
  const state = decided(it) ? 'is-decided c-' + it.decision : a.impossible ? 'is-impossible' : attention(it) ? 'is-attention' : ''
  return (
    <article className={'ex-item ' + state}>
      <div className="ex-item-main">
        <h3>{it.label}{it.origin === 'manual' && <span className="ex-tag">added in Explore</span>}{it.origin === 'standard' && <span className="ex-tag ex-tag-std">needed in SAP</span>}</h3>
        {it.today && <p className="ex-today">{it.today}</p>}
        {it.origin === 'standard' && a.why && <p className="ex-today">{a.why}</p>}
        {it.requirement && <p className="ex-req"><span>Requirement</span>{it.requirement}</p>}
      </div>
      {it.ai_at && <div className="ex-wani">
        {a.impossible && <p className="ex-impossible"><strong>Impossible to map to standard.</strong> {a.impossible_reason}</p>}
        <p className="ex-wani-line"><span className={'ex-sugg c-' + a.category}>Wani suggests {t.cat[a.category]}</span>{a.confidence === 'low' && <span className="ex-low">unsure</span>}{a.standard && <span className="ex-wani-std">{a.standard}</span>}</p>
        {a.comment && <p className="ex-wani-c">{a.comment}</p>}
        {(a.cross_areas || []).length > 0 && <p className="ex-crossline">{a.cross_areas.map(c => <span key={c} className="ex-chip">{t.cross[c]}</span>)}</p>}
        <StandardCheck check={a.check} checking={checking} onCheck={onCheck} />
        {a.open_question && <p className="ex-q"><span>To clarify</span>{a.open_question}{already ? <em>on the open points list</em> : <button className="ex-link" onClick={raise}>Add to open points</button>}</p>}
      </div>}
      <div className="ex-decide">
        <div className="ex-seg" role="radiogroup" aria-label={'Decision for ' + it.label}>
          {CATEGORIES.map(c => <button key={c} role="radio" aria-checked={it.decision === c} title={t.catHint[c]} className={'c-' + c + (it.decision === c ? ' is-on' : '')} onClick={() => choose(c)}>{t.cat[c]}{a.category === c && !it.decision && <i className="ex-ai-mark" title="Wani's suggestion" />}</button>)}
        </div>
        {(['add', 'abstain'].includes(it.decision) || note) && <label className={'ex-reason' + (needsReason ? ' is-missing' : '')}>
          <span>{needsReason ? 'Reason needed — why ' + t.cat[it.decision] + '?' : 'Reason / decision note'}</span>
          <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} onBlur={saveNote} />
        </label>}
        {it.decision && !['add', 'abstain'].includes(it.decision) && !note && <button className="ex-link" onClick={() => setNote(' ')}>Add a note</button>}
        {it.decision === 'add' && (change
          ? <a className="ex-build-link" href={'/changes?n=' + change.number}>Change {change.number} · {STEP[change.step] || change.step}</a>
          : <span className="ex-build-hint">Build it from the WRICEF tab</span>)}
        {it.origin === 'manual' && <button className="ex-link ex-del" onClick={remove}>Remove</button>}
        {err && <p className="ex-error">{err}</p>}
      </div>
    </article>
  )
}

const LEVEL = { full: 'Standard covers it', partial: 'Partly covered', none: 'Not covered by standard' }
function StandardCheck({ check, checking, onCheck }) {
  const [open, setOpen] = useState(false)
  if (checking) return <p className="ex-check-run"><span className="ex-spin" /> Checking SAP standard (SAP Help, Fiori apps library)…</p>
  if (!check) return <button className="ex-link ex-check-btn" onClick={onCheck}>Run standard check</button>
  const c = check.coverage || {}
  return (
    <div className={'ex-stdcheck lv-' + c.level}>
      <button className="ex-stdcheck-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="ex-lv">{LEVEL[c.level] || c.level}</span><span className="ex-stdcheck-sum">{c.summary}</span><span className="ex-caret" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="ex-stdcheck-body">
        {(c.options || []).map((o, i) => <div key={i} className="ex-opt"><strong>{o.name}</strong> <span className="ex-muted">{[o.kind, o.release].filter(Boolean).join(' · ')}</span>
          {o.covers && <p><span className="ex-okt">Covers</span>{o.covers}</p>}{o.limits && <p><span className="ex-not">Limits</span>{o.limits}</p>}</div>)}
        {c.recommendation && <p className="ex-reco">{c.recommendation}</p>}
        <button className="ex-link" onClick={onCheck}>Check again</button>
      </div>}
    </div>
  )
}

function AddItem({ project, objectId, onAdd }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ label: '', today: '', requirement: '' })
  const ref = useRef(null)
  useEffect(() => { if (open) ref.current?.focus() }, [open])
  const go = async e => {
    e.preventDefault()
    const row = await addItem({ project_id: project.id, object_id: objectId, origin: 'manual', kind: 'requirement', label: v.label.trim(), today: v.today.trim() || null, requirement: v.requirement.trim() || null, sort: 100000 + Date.now() % 100000 })
    onAdd(row); setV({ label: '', today: '', requirement: '' }); setOpen(false)
  }
  if (!open) return <button className="ex-btn ex-add" onClick={() => setOpen(true)}>+ Add an entry for this object</button>
  return (
    <form className="ex-form ex-additem" onSubmit={go}>
      <label>Topic<input ref={ref} value={v.label} onChange={e => setV({ ...v, label: e.target.value })} required placeholder="e.g. Equipment numbering" /></label>
      <label>How it works today<textarea rows={2} value={v.today} onChange={e => setV({ ...v, today: e.target.value })} /></label>
      <label>Requirement<textarea rows={2} value={v.requirement} onChange={e => setV({ ...v, requirement: e.target.value })} /></label>
      <div className="ex-row"><button className="ex-btn ex-primary">Add entry</button><button type="button" className="ex-btn ex-ghost" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  )
}

/* ---------------- Open points ---------------- */

function OpenPoints({ data, lang, setPoints }) {
  const t = TXT[lang]
  const { project, points, items } = data
  const { objects } = useMemo(() => objectsFor(lang), [lang])
  const title = id => objects.find(o => o.id === id)?.title || ''
  const [show, setShow] = useState('open')
  const [nv, setNv] = useState({ text: '', object_id: '', blocking: false })
  const patch = async (p, v) => { const row = await updatePoint(p.id, v); setPoints(all => all.map(x => x.id === row.id ? row : x)) }
  const add = async e => {
    e.preventDefault()
    const row = await addPoint({ project_id: project.id, text: nv.text.trim(), object_id: nv.object_id || null, blocking: nv.blocking, origin: 'manual' })
    setPoints(all => [...all, row]); setNv({ text: '', object_id: '', blocking: false })
  }
  const remove = async p => { if (confirm('Delete this open point?')) { await deletePoint(p.id); setPoints(all => all.filter(x => x.id !== p.id)) } }
  const open = points.filter(p => p.status !== 'resolved')
  const list = (show === 'resolved' ? points.filter(p => p.status === 'resolved') : open)
    .sort((a, b) => (b.blocking - a.blocking) || (a.due_date || '9999').localeCompare(b.due_date || '9999'))
  // Questions Wani raised during alignment that are not on the list yet (added one by one).
  const raised = items.filter(i => i.ai?.open_question && !points.some(p => p.item_id === i.id))
  const overdue = p => p.due_date && p.status !== 'resolved' && p.due_date < new Date().toISOString().slice(0, 10)

  return (
    <div className="ex-points">
      <div className="ex-pt-stats">
        <span className="is-bad"><b>{open.filter(p => p.blocking).length}</b> blocking</span>
        <span><b>{open.filter(p => (p.status || 'open') === 'open').length}</b> open</span>
        <span><b>{open.filter(p => p.status === 'waiting').length}</b> waiting for customer</span>
        <span className={open.some(overdue) ? 'is-bad' : ''}><b>{open.filter(overdue).length}</b> overdue</span>
        <span><b>{points.filter(p => p.status === 'resolved').length}</b> resolved</span>
      </div>
      <p className="ex-hint">Open points decide the pace of Explore. Mark the ones that stop a design decision as <strong>blocking</strong>, give each an owner and a date.</p>
      <form className="ex-pt-add" onSubmit={add}>
        <input value={nv.text} onChange={e => setNv({ ...nv, text: e.target.value })} placeholder="New open point" required aria-label="New open point" />
        <select value={nv.object_id} onChange={e => setNv({ ...nv, object_id: e.target.value })} aria-label="Object"><option value="">General</option>{objects.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
        <label className="ex-check"><input type="checkbox" checked={nv.blocking} onChange={e => setNv({ ...nv, blocking: e.target.checked })} />Blocking</label>
        <button className="ex-btn ex-primary">Add</button>
      </form>
      <div className="ex-filter">
        <button className={show === 'open' ? 'is-on' : ''} onClick={() => setShow('open')}>Open <span>{open.length}</span></button>
        <button className={show === 'resolved' ? 'is-on' : ''} onClick={() => setShow('resolved')}>Resolved <span>{points.length - open.length}</span></button>
      </div>
      {list.length === 0 && <p className="ex-muted ex-pad">{show === 'open' ? 'No open points.' : 'Nothing resolved yet.'}</p>}
      <ul className="ex-pt-list">
        {list.map(p => (
          <li key={p.id} className={(p.blocking && p.status !== 'resolved' ? 'is-blocking ' : '') + (overdue(p) ? 'is-overdue' : '')}>
            <div className="ex-pt-text">
              <p>{p.text}</p>
              <span className="ex-pt-meta">{[title(p.object_id) || (p.cross_topic ? t.cross[p.cross_topic] : 'General'), p.origin === 'prepare' ? 'from Prepare' : p.origin === 'ai' ? 'raised by Wani' : ''].filter(Boolean).join(' · ')}</span>
              {p.status === 'resolved' && <textarea rows={2} defaultValue={p.resolution || ''} placeholder="Answer / resolution" onBlur={e => e.target.value !== (p.resolution || '') && patch(p, { resolution: e.target.value })} aria-label="Resolution" />}
            </div>
            <div className="ex-pt-ctl">
              <label className="ex-check ex-blk"><input type="checkbox" checked={p.blocking} onChange={e => patch(p, { blocking: e.target.checked })} />Blocking</label>
              <input defaultValue={p.owner_name || ''} placeholder="Owner" onBlur={e => e.target.value !== (p.owner_name || '') && patch(p, { owner_name: e.target.value || null })} aria-label="Owner" />
              <input type="date" defaultValue={p.due_date || ''} onChange={e => patch(p, { due_date: e.target.value || null })} aria-label="Due date" />
              <select value={p.status} onChange={e => patch(p, { status: e.target.value })} aria-label="Status"><option value="open">Open</option><option value="waiting">Waiting for customer</option><option value="resolved">Resolved</option></select>
              <button className="ex-link ex-del" onClick={() => remove(p)} aria-label="Delete open point">Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {raised.length > 0 && show === 'open' && <section className="ex-raised">
        <h3>Questions Wani raised during alignment <span>{raised.length}</span></h3>
        <p className="ex-hint">Not on the list yet. Add the ones that really need an answer.</p>
        <ul>{raised.map(i => <li key={i.id}><div><p>{i.ai.open_question}</p><span className="ex-pt-meta">{title(i.object_id)} · {i.label}</span></div>
          <button className="ex-btn" onClick={async () => { const row = await addPoint({ project_id: project.id, object_id: i.object_id, item_id: i.id, text: i.ai.open_question, origin: 'ai' }); setPoints(all => [...all, row]) }}>Add</button></li>)}</ul>
      </section>}
    </div>
  )
}

/* ---------------- Cross-area topics ---------------- */

function Cross({ data, lang, session, setCross, setPoints }) {
  const t = TXT[lang]
  const { project, items, points, cross } = data
  const { objects } = useMemo(() => objectsFor(lang), [lang])
  const title = id => objects.find(o => o.id === id)?.title || ''
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const topics = CROSS_TOPICS.map(c => {
    const its = items.filter(i => (i.ai?.cross_areas || []).includes(c))
    const pts = points.filter(p => p.cross_topic === c || (p.item_id && its.some(i => i.id === p.item_id)))
    return { c, its, pts, row: cross.find(r => r.topic === c) }
  })
  const active = topics.filter(x => x.its.length || x.pts.length)
  const aligned = items.some(i => i.ai_at)
  const ask = async x => {
    setBusy(x.c); setError('')
    try {
      const out = await api(session, { action: 'cross', language: lang, topic: { code: x.c, title: t.cross[x.c] }, items: x.its.map(i => ({ object: title(i.object_id), label: i.label, today: i.today, requirement: i.requirement, category: i.decision || i.ai?.category, comment: i.ai?.comment })), openPoints: x.pts.filter(p => p.status !== 'resolved').map(p => p.text) })
      const row = await saveCross({ project_id: project.id, topic: x.c, ai: out, ai_at: new Date().toISOString(), note: x.row?.note || null })
      setCross(r => [...r.filter(y => y.topic !== x.c), row])
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const addQ = async (c, q) => { const row = await addPoint({ project_id: project.id, cross_topic: c, text: q, origin: 'ai' }); setPoints(p => [...p, row]) }
  if (!aligned) return <p className="ex-hint ex-pad">Cross-area topics come from the alignment: once Wani has aligned the objects, every entry that depends on asset accounting, controlling, materials, production and the other areas shows up here.</p>
  return (
    <div className="ex-cross">
      {error && <p className="ex-error" role="alert">{error}</p>}
      <div className="ex-cross-grid">
        {topics.map(x => (
          <button key={x.c} className={'ex-cross-card' + (open === x.c ? ' is-on' : '') + (x.its.length || x.pts.length ? '' : ' is-empty')} onClick={() => setOpen(open === x.c ? null : x.c)} disabled={!x.its.length && !x.pts.length} aria-expanded={open === x.c}>
            <span className="ex-cross-with">{t.crossWith[x.c]}</span>
            <strong>{t.cross[x.c]}</strong>
            <span className="ex-cross-n">{x.its.length} entries{x.its.some(i => i.ai?.impossible) && <i className="ex-flag-bad" />}{x.pts.filter(p => p.status !== 'resolved').length > 0 && ` · ${x.pts.filter(p => p.status !== 'resolved').length} open`}{x.pts.some(p => p.blocking && p.status !== 'resolved') && <i className="ex-flag-blk" />}</span>
          </button>
        ))}
      </div>
      {active.length === 0 && <p className="ex-muted ex-pad">No entry touches another area so far.</p>}
      {open && (() => { const x = topics.find(y => y.c === open); const ai = x.row?.ai; return (
        <section className="ex-cross-detail" aria-label={t.cross[x.c]}>
          <div className="ex-object-head"><h2>{t.cross[x.c]} <small>{t.crossWith[x.c]}</small></h2>
            <button className="ex-btn" disabled={busy === x.c} onClick={() => ask(x)}>{busy === x.c ? 'Thinking…' : ai ? 'Ask again' : 'What must be agreed?'}</button></div>
          {ai && <div className="ex-agree">
            {ai.summary && <p>{ai.summary}</p>}
            {ai.agreements?.length > 0 && <><h3>To agree</h3><ul>{ai.agreements.map((g, i) => <li key={i}><strong>{g.topic}</strong>{g.with && <span className="ex-chip">{g.with}</span>}<span className="ex-muted"> {g.why}</span></li>)}</ul></>}
            {ai.questions?.length > 0 && <><h3>Questions for the joint workshop</h3><ul>{ai.questions.map((q, i) => <li key={i}>{q}{points.some(p => p.cross_topic === x.c && p.text === q) ? <em className="ex-muted"> on the open points list</em> : <button className="ex-link" onClick={() => addQ(x.c, q)}>Add to open points</button>}</li>)}</ul></>}
          </div>}
          <h3 className="ex-sub">Entries that depend on {t.cross[x.c]}</h3>
          <ul className="ex-cross-items">{x.its.map(i => <li key={i.id} className={i.ai?.impossible ? 'is-impossible' : ''}>
            <span className="ex-pt-meta">{title(i.object_id)}</span><strong>{i.label}</strong>
            <span className={'ex-sugg c-' + (i.decision || i.ai?.category)}>{i.decision ? t.cat[i.decision] : 'Wani suggests ' + t.cat[i.ai?.category]}</span>
            {i.ai?.comment && <p>{i.ai.comment}</p>}</li>)}</ul>
          {x.pts.length > 0 && <><h3 className="ex-sub">Open points</h3><ul className="ex-cross-items">{x.pts.map(p => <li key={p.id} className={p.blocking && p.status !== 'resolved' ? 'is-blocking' : ''}><p>{p.text}</p><span className="ex-pt-meta">{p.status}{p.owner_name ? ' · ' + p.owner_name : ''}</span></li>)}</ul></>}
          <label className="ex-reason"><span>Notes for the alignment with the {t.crossWith[x.c]} team</span>
            <textarea rows={3} defaultValue={x.row?.note || ''} onBlur={async e => { const row = await saveCross({ project_id: project.id, topic: x.c, ai: x.row?.ai || {}, ai_at: x.row?.ai_at || null, note: e.target.value || null }); setCross(r => [...r.filter(y => y.topic !== x.c), row]) }} /></label>
        </section>) })()}
    </div>
  )
}

/* ---------------- WRICEF ---------------- */

const STEP = { requirement: 'Requirement', standard: 'Standard & design', fs: 'Functional spec', code: 'Code check', tests: 'Tests', done: 'Done' }

function Build({ data, lang, setChanges }) {
  const t = TXT[lang]
  const { project, items } = data
  const changes = data.changes || []
  const { objects } = useMemo(() => objectsFor(lang), [lang])
  const titleOf = id => objects.find(o => o.id === id)?.title || id
  const [sel, setSel] = useState({})
  const [kind, setKind] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const add = items.filter(i => decided(i) && i.decision === 'add')
  const suggested = items.filter(i => !decided(i) && i.ai?.category === 'add')
  const changeOf = i => changes.find(c => (c.explore_item_ids || []).includes(i.id))
  const typeOf = i => kind[i.id] || i.ai?.ricefw || 'other'
  const picked = add.filter(i => sel[i.id] && !changeOf(i))
  const go = async list => {
    setBusy('start'); setError('')
    try { const row = await startChange(project, list, titleOf, typeOf(list[0])); setChanges(c => [...c, row]); location.href = '/changes?n=' + row.number }
    catch (e) { setError(/explore_project_id|column/i.test(e.message) ? 'Run migration 028 in Supabase first.' : e.message); setBusy('') }
  }
  const link = async (i, changeId) => {
    const c = changes.find(x => x.id === changeId); if (!c) return
    try { const row = await linkToChange(c, [i.id]); setChanges(all => all.map(x => x.id === row.id ? row : x)) } catch (e) { setError(e.message) }
  }
  const unlink = async i => { const c = changeOf(i); const row = await unlinkFromChange(c, i.id); setChanges(all => all.map(x => x.id === row.id ? row : x)) }
  const groups = RICEFW.map(r => ({ r, list: add.filter(i => typeOf(i) === r) })).filter(g => g.list.length)
  return (
    <div className="ex-build">
      <p className="ex-hint">Every entry decided as <strong>Add</strong> needs something built. Start a change for it: it opens in <a href="/changes">Changes</a>, already filled with the requirement from Explore, where you work out what to build and how, write the FS, check the code and test it. Each change stays linked to this project.</p>
      {error && <p className="ex-error" role="alert">{error}</p>}
      {add.length === 0 && <p className="ex-muted ex-pad">No entry is decided as Add yet.</p>}
      {picked.length > 1 && <div className="ex-build-bar"><span>{picked.length} entries selected</span><button className="ex-btn ex-primary" disabled={!!busy} onClick={() => go(picked)}>Start one change for these</button><button className="ex-btn ex-ghost" onClick={() => setSel({})}>Clear</button></div>}
      {groups.map(g => <section key={g.r} className="ex-build-group">
        <h3>{RICEFW_LABEL[g.r]} <span>{g.list.length}</span></h3>
        <ul>{g.list.map(i => { const c = changeOf(i); return <li key={i.id} className={c ? 'is-linked' : ''}>
          {!c && <input type="checkbox" checked={!!sel[i.id]} onChange={e => setSel(s => ({ ...s, [i.id]: e.target.checked }))} aria-label={'Select ' + i.label} />}
          <div className="ex-build-main">
            <span className="ex-pt-meta">{titleOf(i.object_id)}</span>
            <strong>{i.label}</strong>
            {(i.decision_note || i.ai?.comment) && <p>{i.decision_note || i.ai.comment}</p>}
          </div>
          <div className="ex-build-ctl">
            {c ? <>
              <a className="ex-build-link" href={'/changes?n=' + c.number}>Change {c.number} · {STEP[c.step] || c.step}</a>
              <button className="ex-link" onClick={() => unlink(i)}>Unlink</button>
            </> : <>
              <select value={typeOf(i)} onChange={e => setKind(k => ({ ...k, [i.id]: e.target.value }))} aria-label="WRICEF type">{RICEFW.map(r => <option key={r} value={r}>{RICEFW_LABEL[r]}</option>)}</select>
              <button className="ex-btn" disabled={!!busy} onClick={() => go([i])}>Start change</button>
              {changes.length > 0 && <select value="" onChange={e => link(i, e.target.value)} aria-label="Add to an existing change"><option value="">Add to existing change…</option>{changes.map(x => <option key={x.id} value={x.id}>{x.number} · {x.title}</option>)}</select>}
            </>}
          </div>
        </li> })}</ul>
      </section>)}
      {suggested.length > 0 && <p className="ex-muted">Wani suggests Add for {suggested.length} more {suggested.length === 1 ? 'entry' : 'entries'} not decided yet — decide them in Alignment first.</p>}
      {changes.length > 0 && <>
        <h2 className="ex-sub">Changes of this project</h2>
        <ul className="ex-list">{changes.map(c => <li key={c.id}><a href={'/changes?n=' + c.number}>
          <span className="ex-list-name">{c.number} · {c.title}</span>
          <span className="ex-list-meta">{RICEFW_LABEL[c.ricefw] || 'Change'} · {(c.explore_item_ids || []).length} {(c.explore_item_ids || []).length === 1 ? 'entry' : 'entries'}</span>
          <span className="ex-list-date">{STEP[c.step] || c.step}</span></a></li>)}</ul>
      </>}
    </div>
  )
}

/* ---------------- Apps & T-codes ---------------- */

function Apps({ data, lang, session, setObjects }) {
  const { project, items, objects: objRows } = data
  const { areas, objects } = useMemo(() => objectsFor(lang), [lang])
  const [busy, setBusy] = useState({})
  const [error, setError] = useState('')
  const rowsRef = useRef(objRows); rowsRef.current = objRows
  const withData = objects.filter(o => items.some(i => i.object_id === o.id))
  const appsOf = id => objRows.find(r => r.object_id === id)?.apps || {}
  const save = async (o, apps) => {
    const prev = rowsRef.current.find(r => r.object_id === o.id)
    const row = await saveObject({ project_id: project.id, object_id: o.id, ai: prev?.ai || {}, ai_at: prev?.ai_at || null, apps })
    setObjects(r => [...r.filter(x => x.object_id !== o.id), row])
  }
  const run = async o => {
    setBusy(b => ({ ...b, [o.id]: true })); setError('')
    try {
      const its = items.filter(i => i.object_id === o.id && i.decision !== 'abstain')
      const out = await api(session, { action: 'apps', language: lang, object: { id: o.id, title: o.title, plain: o.plain }, items: its.map(i => ({ label: i.label, decision: i.decision || i.ai?.category, standard: i.ai?.standard })) })
      await save(o, { list: out.apps, use: {}, at: new Date().toISOString() })
    } catch (e) { setError(o.title + ': ' + e.message) } finally { setBusy(b => ({ ...b, [o.id]: false })) }
  }
  const todo = withData.filter(o => !appsOf(o.id).at)
  const runAll = async () => { for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map(run)) }
  const toggle = (o, i, v) => { const a = appsOf(o.id); save(o, { ...a, use: { ...(a.use || {}), [i]: v } }) }
  const anyBusy = Object.values(busy).some(Boolean)
  const chosen = withData.flatMap(o => (appsOf(o.id).list || []).filter((_, i) => appsOf(o.id).use?.[i] === true).map(a => ({ ...a, object: o.title })))
  return (
    <div className="ex-apps">
      <p className="ex-hint">The last check: which Fiori apps and transactions the users will work with in the target process, per object. Wani verifies app IDs against the SAP Fiori apps library. Tick what the project will use — that list becomes the basis for roles and training.</p>
      {todo.length > 0 && <button className="ex-btn ex-primary" disabled={anyBusy} onClick={runAll}>{anyBusy ? 'Wani is checking…' : `Check apps for ${todo.length} objects`}</button>}
      {error && <p className="ex-error" role="alert">{error}</p>}
      {areas.map(a => {
        const os = withData.filter(o => o.area === a.id)
        if (!os.length) return null
        return <section key={a.id} className="ex-apps-area"><h2 className="ex-sub">{a.title}</h2>
          {os.map(o => { const ap = appsOf(o.id); return <div key={o.id} className="ex-apps-obj">
            <div className="ex-apps-head"><h3>{o.title}</h3><button className="ex-btn" disabled={busy[o.id]} onClick={() => run(o)}>{busy[o.id] ? 'Checking…' : ap.at ? 'Check again' : 'Check apps'}</button></div>
            {ap.list?.length > 0 ? <ul className="ex-apps-list">{ap.list.map((x, i) => <li key={i} className={ap.use?.[i] === true ? 'is-used' : ap.use?.[i] === false ? 'is-dropped' : ''}>
              <div className="ex-apps-main">
                <strong>{x.name}</strong>
                <span className="ex-apps-ids">{x.app_id && <code>{x.app_id}</code>}{x.tcode && <code>{x.tcode}</code>}<span>{x.kind}</span>{x.role && <span>· {x.role}</span>}</span>
                <p>{x.purpose}</p>{x.note && <p className="ex-muted">{x.note}</p>}
              </div>
              <div className="ex-seg ex-seg-sm" role="radiogroup" aria-label={'Use ' + x.name}>
                <button role="radio" aria-checked={ap.use?.[i] === true} className={ap.use?.[i] === true ? 'is-on c-adopt' : ''} onClick={() => toggle(o, i, ap.use?.[i] === true ? undefined : true)}>Use</button>
                <button role="radio" aria-checked={ap.use?.[i] === false} className={ap.use?.[i] === false ? 'is-on c-abstain' : ''} onClick={() => toggle(o, i, ap.use?.[i] === false ? undefined : false)}>Not needed</button>
              </div>
            </li>)}</ul> : !busy[o.id] && <p className="ex-muted">Not checked yet.</p>}
          </div> })}
        </section>
      })}
      {chosen.length > 0 && <><h2 className="ex-sub">Chosen for the project ({chosen.length})</h2>
        <div className="ex-table-wrap"><table className="ex-table"><thead><tr><th>App / transaction</th><th>ID</th><th>Object</th><th>Who</th></tr></thead>
          <tbody>{chosen.map((x, i) => <tr key={i}><td>{x.name}</td><td>{[x.app_id, x.tcode].filter(Boolean).join(' / ')}</td><td>{x.object}</td><td>{x.role}</td></tr>)}</tbody></table></div></>}
    </div>
  )
}

/* ---------------- Summary ---------------- */

function Summary({ data, lang }) {
  const t = TXT[lang]
  const { items } = data
  const { areas, objects } = useMemo(() => objectsFor(lang), [lang])
  const area = id => objects.find(o => o.id === id)?.area
  const rows = areas.map(a => {
    const its = items.filter(i => area(i.object_id) === a.id)
    return { a, its, cat: Object.fromEntries(CATEGORIES.map(c => [c, its.filter(i => decided(i) && i.decision === c).length])), open: its.filter(i => !decided(i)).length, bad: its.filter(i => i.ai?.impossible).length }
  }).filter(r => r.its.length)
  const impossible = items.filter(i => i.ai?.impossible)
  const title = id => objects.find(o => o.id === id)?.title || id
  return (
    <div className="ex-summary">
      <div className="ex-table-wrap"><table className="ex-table">
        <thead><tr><th>Area</th>{CATEGORIES.map(c => <th key={c}><i className={'ex-sw c-' + c} />{t.cat[c]}</th>)}<th>Not decided</th><th>Impossible</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.a.id}><th>{r.a.title}</th>{CATEGORIES.map(c => <td key={c}>{r.cat[c] || ''}</td>)}<td>{r.open || ''}</td><td className={r.bad ? 'is-bad' : ''}>{r.bad || ''}</td></tr>)}</tbody>
      </table></div>
      <h2 className="ex-sub">Impossible to map to SAP standard</h2>
      {impossible.length === 0 ? <p className="ex-muted">Nothing so far{items.some(i => i.ai_at) ? '' : ' — align the objects first'}.</p> :
        <ul className="ex-imp-list">{impossible.map(i => <li key={i.id}><span className="ex-pt-meta">{title(i.object_id)}</span><strong>{i.label}</strong><p>{i.ai.impossible_reason}</p>{i.decision && <span className={'ex-sugg c-' + i.decision}>Decided: {t.cat[i.decision]}</span>}</li>)}</ul>}
    </div>
  )
}
