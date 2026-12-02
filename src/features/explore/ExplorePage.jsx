import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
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
const AnonymiseDialog = lazy(() => import('./AnonymiseDialog.jsx'))
const ExploreTranscripts = lazy(() => import('./ExploreTranscripts.jsx'))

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
  return !!(a.impossible || a.confidence === 'low' || a.category === 'add' || a.category === 'abstain')
}
const decided = it => !!it.decision && (!['add', 'abstain'].includes(it.decision) || !!(it.decision_note || '').trim())
// What an undecided entry needs from the consultant — shown on the row itself.
const signal = it => {
  if (decided(it)) return null
  const a = it.ai || {}
  if (a.impossible) return 'bad'
  if (it.origin === 'standard') return 'new'
  if (!it.ai_at) return null
  if (a.confidence === 'low') return 'unsure'
  if (a.category === 'add') return 'ext'
  if (a.category === 'abstain') return 'drop'
  return null
}
const SIGNAL = { bad: "Can't map to standard", new: 'New from SAP standard', unsure: 'Unsure — needs information', ext: 'Extension needed', drop: 'Maybe not in SAP' }
const tone = k => k === 'bad' ? 'bad' : k === 'new' ? 'new' : k ? 'warn' : ''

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
            <li key={p.id} className="ex-list-row"><a href={url({ project: p.id })}>
              <span className="ex-list-name">{p.client_name || p.title}</span>
              <span className="ex-list-meta">{p.title}{p.source_workshop_ids?.length ? ' · from Prepare' : ''}</span>
              <span className="ex-list-date">{fmt(p.updated_at)}</span>
            </a><button className="ex-list-del" aria-label={'Delete ' + (p.client_name || p.title)} onClick={async () => {
              if (!confirm(`Delete the Explore project "${p.title}"${p.client_name ? ' (' + p.client_name + ')' : ''} with all its decisions, open points and transcripts? The Prepare workshop is not affected.`)) return
              try { await deleteProject(p.id); setRows(r => r.filter(x => x.id !== p.id)) } catch (e) { setError(e.message) }
            }}>Delete</button></li>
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


/* ---------------- One project ----------------
   Four places only: Review (the work), Open points, Build (WRICEF), Overview.
   Everything else opens where it is needed instead of sitting on the screen. */

const STEP = { requirement: 'Requirement', standard: 'Standard & design', fs: 'Functional spec', code: 'Code check', tests: 'Tests', done: 'Done' }
const LEVEL = { full: 'Standard covers it', partial: 'Partly covered', none: 'Not covered by standard' }
const TABS = [['review', 'Review', 'Review'], ['points', 'Open points', 'Open'], ['build', 'Build', 'Build'], ['overview', 'Overview', 'Overview']]

function useIsPhone() {
  const q = '(max-width: 820px)'
  const [v, setV] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => { const m = matchMedia(q); const f = () => setV(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  return v
}

function Project({ id, session }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState(() => { const t = new URLSearchParams(location.search).get('tab'); return TABS.some(x => x[0] === t) ? t : 'review' })
  useEffect(() => { loadProject(id).then(setData).catch(e => setError(e.message)) }, [id])
  useEffect(() => { const u = new URL(location.href); u.searchParams.set('tab', tab); history.replaceState(null, '', u) }, [tab])
  if (error) return <p className="ex-error ex-pad" role="alert">{error}</p>
  if (!data) return <p className="ex-muted ex-pad">Loading…</p>
  const { project, items, points } = data
  const lang = project.language === 'de' ? 'de' : 'en'
  const set = key => fn => setData(d => ({ ...d, [key]: typeof fn === 'function' ? fn(d[key] || []) : fn }))
  const ctx = { data, setData, lang, t: TXT[lang], session, setItems: set('items'), setPoints: set('points'), setObjects: set('objects'), setCross: set('cross'), setChanges: set('changes'), go: setTab }

  const done = items.filter(decided).length
  const openPts = points.filter(p => p.status !== 'resolved')
  const blocking = openPts.filter(p => p.blocking).length
  const impossible = items.filter(i => i.ai?.impossible && !decided(i)).length
  const toBuild = items.filter(i => decided(i) && i.decision === 'add')
  const unbuilt = toBuild.filter(i => !(data.changes || []).some(c => (c.explore_item_ids || []).includes(i.id))).length
  const count = { review: items.length - done, points: openPts.length, build: unbuilt, overview: 0 }

  return (
    <>
      <ProjectHead project={project} onSaved={p => setData(d => ({ ...d, project: p }))} />
      <div className="ex-progress">
        <div className="ex-bar" aria-hidden="true">{CATEGORIES.map(c => { const n = items.filter(i => decided(i) && i.decision === c).length; return <i key={c} className={'c-' + c} style={{ width: (items.length ? n / items.length * 100 : 0) + '%' }} /> })}</div>
        <p><strong>{done}</strong> of {items.length} decided{impossible > 0 && <> · <button className="ex-inline-bad" onClick={() => setTab('overview')}>{impossible} impossible to map</button></>}{blocking > 0 && <> · <button className="ex-inline-bad" onClick={() => setTab('points')}>{blocking} blocking</button></>}</p>
      </div>
      <nav className="ex-tabs" aria-label="Project sections">
        {TABS.map(([k, l, short]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><span className="ex-tab-long">{l}</span><span className="ex-tab-short">{short}</span>{count[k] > 0 && <span className={'ex-count' + (k === 'points' && blocking ? ' is-bad' : '')}>{count[k]}</span>}</button>)}
      </nav>
      {tab === 'review' && <Review {...ctx} />}
      {tab === 'points' && <OpenPoints {...ctx} />}
      {tab === 'build' && <Build {...ctx} />}
      {tab === 'overview' && <Overview {...ctx} />}
    </>
  )
}

function ProjectHead({ project, onSaved }) {
  const [title, setTitle] = useState(project.title)
  const save = async () => { if (title.trim() && title !== project.title) onSaved(await updateProject(project.id, { title: title.trim() })) }
  const remove = async () => {
    if (!confirm(`Delete this Explore project with all its decisions, open points and transcripts? The Prepare workshop is not affected.`)) return
    await deleteProject(project.id); location.href = url()
  }
  return (
    <div className="ex-head">
      <div className="ex-head-row"><input className="ex-title" value={title} onChange={e => setTitle(e.target.value)} onBlur={save} aria-label="Project title" /><button className="ex-link ex-quietlink" onClick={remove}>Delete project</button></div>
      <p className="ex-meta">{[project.client_name, project.legacy_system && 'from ' + project.legacy_system, project.language === 'de' ? 'Deutsch' : null].filter(Boolean).join(' · ')}</p>
    </div>
  )
}

/* ---------------- Review ---------------- */

function Review({ data, setData, lang, t, session, setItems, setObjects, setPoints }) {
  const { project, items, objects: objRows, points } = data
  const { areas, objects } = useMemo(() => objectsFor(lang), [lang])
  const phone = useIsPhone()
  const discussed = new Set(items.filter(i => i.origin === 'prepare').map(i => i.object_id))
  const [sel, setSel] = useState(() => objects.find(o => discussed.has(o.id))?.id || objects[0].id)
  const [busy, setBusy] = useState({})
  const [checking, setChecking] = useState({})
  const [error, setError] = useState('')
  const [picker, setPicker] = useState(false)
  const [tp, setTp] = useState(false)
  const obj = objects.find(o => o.id === sel) || objects[0]
  const itemsRef = useRef(items); itemsRef.current = items
  const objRef = useRef(objRows); objRef.current = objRows
  const areaTitle = o => areas.find(a => a.id === o.area)?.title

  async function check(it) {
    setChecking(c => ({ ...c, [it.id]: true }))
    try {
      const o = objects.find(x => x.id === it.object_id)
      const out = await api(session, { action: 'standard', language: lang, legacySystem: project.legacy_system, item: { object: o?.title, label: it.label, today: it.today, requirement: it.requirement, comment: it.ai?.comment } })
      const cur = itemsRef.current.find(x => x.id === it.id) || it
      const row = await updateItem(it.id, { ai: { ...(cur.ai || {}), check: { ...out, at: new Date().toISOString() } } })
      setItems(all => all.map(x => x.id === row.id ? row : x))
    } catch (e) { setError(it.label + ': ' + e.message) }
    finally { setChecking(c => ({ ...c, [it.id]: false })) }
  }

  // One pass per object: what SAP standard needs here (even if unused today), alignment of
  // every captured entry, then the full standard check for the critical ones.
  const [step, setStep] = useState({})
  const [lastRun, setLastRun] = useState({})
  async function align(o, again = false) {
    setBusy(b => ({ ...b, [o.id]: true })); setError('')
    const say = text => setStep(x => ({ ...x, [o.id]: text }))
    const run = { added: [], aligned: 0, checked: 0 }
    try {
      const prev = objRef.current.find(r => r.object_id === o.id)
      let objectAi = { ...(prev?.ai || {}) }
      let list = itemsRef.current.filter(i => i.object_id === o.id)
      const saveObj = async () => { const row = await saveObject({ project_id: project.id, object_id: o.id, ai: objectAi, ai_at: new Date().toISOString(), apps: prev?.apps || {} }); setObjects(r => [...r.filter(x => x.object_id !== o.id), row]) }
      if (!objectAi.scope_at || again) {
        say('1/3 · Finding what SAP standard needs for ' + o.title + ' — also what the legacy system does not have')
        const topics = o.id === PROCESS_OBJECT ? PM_PROCESSES.processes.map(p => p.title) : [...(o.fields || []).map(f => f.label), ...(o.questions || []).map(q => q.text)]
        const out = await api(session, { action: 'scope', language: lang, legacySystem: project.legacy_system, object: { id: o.id, title: o.title, plain: o.plain, area: areaTitle(o), tcodes: o.tcodes, topics }, items: list.filter(i => i.origin !== 'standard').map(i => ({ label: i.label, today: i.today })) })
        const known = new Set(list.map(i => i.label.trim().toLowerCase()))
        const now = new Date().toISOString()
        const added = await Promise.all(out.items.filter(x => !known.has(x.label.trim().toLowerCase())).map((x, k) => addItem({ project_id: project.id, object_id: o.id, origin: 'standard', kind: 'standard', label: x.label, ai: x.ai, ai_at: now, sort: 50000 + k })))
        if (added.length) { setItems(all => [...all, ...added]); list = [...list, ...added]; run.added = added.map(x => x.label) }
        objectAi.scope_at = now
        await saveObj()
      }
      const toAlign = list.filter(i => i.origin !== 'standard' && (again || !i.ai_at))
      const done = list.filter(i => i.origin === 'standard')
      for (let i = 0; i < toAlign.length; i += 30) {
        const chunk = toAlign.slice(i, i + 30)
        say(`2/3 · Comparing ${toAlign.length} ${toAlign.length === 1 ? 'entry' : 'entries'} from Prepare with SAP standard`)
        const out = await api(session, { action: 'align', language: lang, legacySystem: project.legacy_system, object: { id: o.id, title: o.title, plain: o.plain, area: areaTitle(o), tcodes: o.tcodes }, items: chunk.map(x => ({ id: x.id, kind: x.kind, label: x.label, today: x.today, requirement: x.requirement })) })
        if (out.object?.standard) objectAi = { ...objectAi, ...out.object }
        const now = new Date().toISOString()
        const saved = await Promise.all(out.items.filter(r => !r.missing).map(r => { const { id, ...ai } = r; return updateItem(id, { ai, ai_at: now }) }))
        const m = Object.fromEntries(saved.map(s => [s.id, s]))
        setItems(all => all.map(x => m[x.id] || x))
        done.push(...saved); run.aligned += saved.length
      }
      if (toAlign.length) await saveObj()
      const critical = done.filter(x => !x.ai?.check && (x.ai?.category === 'add' || x.ai?.impossible || x.ai?.confidence === 'low'))
      if (critical.length) say(`3/3 · Full standard check (SAP Help, Fiori apps library) for ${critical.length} critical ${critical.length === 1 ? 'entry' : 'entries'}`)
      for (let k = 0; k < critical.length; k += 2) await Promise.all(critical.slice(k, k + 2).map(check))
      run.checked = critical.length
      setLastRun(x => ({ ...x, [o.id]: run }))
    } catch (e) { setError(o.title + ': ' + e.message) }
    finally { setBusy(b => ({ ...b, [o.id]: false })); say('') }
  }
  const checked = o => !!objRows.find(r => r.object_id === o.id)?.ai?.scope_at

  const stat = o => {
    const its = items.filter(i => i.object_id === o.id), sig = its.map(signal)
    const blk = points.filter(p => p.object_id === o.id && p.blocking && p.status !== 'resolved').length
    return { n: its.length, d: its.filter(decided).length, bad: sig.filter(x => x === 'bad').length + blk, warn: sig.filter(x => ['unsure', 'ext', 'drop'].includes(x)).length, fresh: sig.filter(x => x === 'new').length, checked: checked(o) }
  }
  const Badges = ({ s }) => <>
    {s.bad > 0 && <b className="ex-badge t-bad" title="Can't map to standard / blocking">{s.bad}</b>}
    {s.warn > 0 && <b className="ex-badge t-warn" title="Needs attention">{s.warn}</b>}
    {s.fresh > 0 && <b className="ex-badge t-new" title="New from SAP standard">{s.fresh}</b>}
  </>
  const pick = id => { setSel(id); setPicker(false); if (phone) window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const list = (
    <div className="ex-objlist">
      {areas.map(a => {
        const os = objects.filter(o => o.area === a.id)
        return <div key={a.id} className="ex-objlist-area"><span className="ex-objlist-h">{a.title}</span>
          {os.map(o => { const s = stat(o); return (
            <button key={o.id} className={'ex-obj' + (o.id === obj.id ? ' is-on' : '') + (discussed.has(o.id) ? '' : ' is-quiet')} onClick={() => pick(o.id)} aria-current={o.id === obj.id ? 'true' : undefined}>
              <span className="ex-obj-t">{o.title}</span>
              <span className="ex-obj-m">{busy[o.id] ? <span className="ex-spin" aria-label="checking" /> : <><Badges s={s} />{s.checked ? (s.n ? <Ring d={s.d} n={s.n} /> : null) : <small className="ex-unchecked">not checked</small>}</>}</span>
            </button>) })}
        </div>
      })}
    </div>
  )

  return (
    <div className="ex-review">
      <div className="ex-tline">
        <span>Workshop transcripts{(data.suggestions || []).some(s => s.status === 'pending') ? <> · <strong>{(data.suggestions || []).filter(s => s.status === 'pending').length} suggestions to review</strong></> : (data.transcripts || []).length ? ` · ${(data.transcripts || []).length}` : ''}</span>
        <button className="ex-link" onClick={() => setTp(true)}>{(data.transcripts || []).length ? 'Open' : 'Add a transcript'}</button>
      </div>
      {tp && <Suspense fallback={null}><ExploreTranscripts data={data} lang={lang} session={session} setData={setData} onClose={() => setTp(false)} /></Suspense>}
      {!objects.some(checked) && <p className="ex-howto">Go object by object: <b>check it against SAP standard</b>, look at what is marked, then decide each entry.</p>}
      <div className="ex-split">
        {!phone && <aside className="ex-side" aria-label="PM objects">{list}</aside>}
        <section className="ex-main" aria-label={obj.title}>
          {phone && <button className="ex-objbtn" onClick={() => setPicker(true)} aria-haspopup="dialog">
            <span><small>{areaTitle(obj)}</small>{obj.title}</span><span className="ex-objbtn-r"><Badges s={stat(obj)} />{stat(obj).n ? <Ring d={stat(obj).d} n={stat(obj).n} /> : null}<i aria-hidden="true">▾</i></span>
          </button>}
          {picker && <div className="ex-sheet" role="dialog" aria-label="Choose a PM object" onClick={e => e.target === e.currentTarget && setPicker(false)}>
            <div className="ex-sheet-body"><div className="ex-sheet-head"><strong>PM objects</strong><button className="ex-link" onClick={() => setPicker(false)}>Close</button></div>{list}</div>
          </div>}
          <ObjectView key={obj.id} obj={obj} t={t} lang={lang} data={data} discussed={discussed.has(obj.id)} busy={!!busy[obj.id]} step={step[obj.id]} lastRun={lastRun[obj.id]} onDismissRun={() => setLastRun(x => ({ ...x, [obj.id]: null }))} checking={checking} onAlign={again => align(obj, again)} onCheck={check} setItems={setItems} setPoints={setPoints} setObjects={setObjects} session={session} />
          {error && <p className="ex-error" role="alert">{error}</p>}
        </section>
      </div>
    </div>
  )
}

function Ring({ d, n }) {
  const p = n ? d / n : 0, r = 7, c = 2 * Math.PI * r
  return <span className="ex-ring" title={`${d} of ${n} decided`}><svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><circle cx="9" cy="9" r={r} className="ex-ring-bg" /><circle cx="9" cy="9" r={r} className="ex-ring-fg" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 9 9)" /></svg><span>{d}/{n}</span></span>
}

function ObjectView({ obj, t, lang, data, discussed, busy, step, lastRun, onDismissRun, checking, onAlign, onCheck, setItems, setPoints, setObjects, session }) {
  const { project, items, objects: objRows, points } = data
  const row = objRows.find(r => r.object_id === obj.id)
  const objAi = row?.ai || {}
  const mine = items.filter(i => i.object_id === obj.id)
  const [view, setView] = useState('todo')
  const [open, setOpen] = useState(null)
  const todo = mine.filter(i => !decided(i)), doneList = mine.filter(decided)
  const order = { bad: 0, unsure: 1, ext: 2, drop: 3, new: 4 }
  const rank = i => order[signal(i)] ?? (i.ai_at ? 5 : 6)
  const groups = { bad: mine.filter(i => signal(i) === 'bad'), warn: mine.filter(i => ['unsure', 'ext', 'drop'].includes(signal(i))), new: mine.filter(i => signal(i) === 'new'), fit: todo.filter(i => i.ai_at && !signal(i)) }
  const pool = view === 'done' ? doneList : view === 'todo' ? todo : groups[view] || todo
  const shown = pool.slice().sort((a, b) => rank(a) - rank(b) || a.sort - b.sort)
  const blockers = points.filter(p => p.object_id === obj.id && p.blocking && p.status !== 'resolved')
  return (
    <div className="ex-object">
      <header className="ex-object-head">
        <div>
          <h2>{obj.title}</h2>
          <p className="ex-object-sub">{objAi.standard || obj.plain}</p>
        </div>
        <button className={'ex-btn' + (objAi.scope_at ? '' : ' ex-primary')} disabled={busy} onClick={() => onAlign(!!objAi.scope_at)}>{busy ? 'Checking…' : objAi.scope_at ? 'Check again' : 'Check against SAP standard'}</button>
      </header>
      {objAi.summary && <p className="ex-object-sum">{objAi.summary}</p>}
      {busy && <div className="ex-running"><span className="ex-spin" /><div><strong>Wani is checking {obj.title}</strong><p>{step || 'Starting…'}</p></div></div>}
      {!busy && lastRun && <div className="ex-ran">
        <div><strong>Check finished</strong>
          <p>{lastRun.added.length ? <>Added <b>{lastRun.added.length} new {lastRun.added.length === 1 ? 'entry' : 'entries'} from SAP standard</b> ({lastRun.added.join(', ')}). </> : 'No new entries from SAP standard. '}
            {lastRun.aligned ? `Compared ${lastRun.aligned} ${lastRun.aligned === 1 ? 'entry' : 'entries'} from Prepare. ` : ''}{lastRun.checked ? `Full standard check on ${lastRun.checked}.` : ''}</p></div>
        <button className="ex-link ex-quietlink" onClick={onDismissRun}>OK</button>
      </div>}
      {!busy && !objAi.scope_at && <p className="ex-note">{discussed ? 'Not checked yet.' : 'Not discussed in Prepare — SAP still needs it set up.'} The check lists what SAP needs here and gives Wani's view on each entry.</p>}
      {blockers.length > 0 && <div className="ex-blockers"><strong>Blocked by</strong>{blockers.map(p => <p key={p.id}>{p.text}</p>)}</div>}

      {objAi.scope_at && (groups.bad.length + groups.warn.length + groups.new.length > 0) && <div className="ex-flags" role="group" aria-label="What needs your attention">
        {groups.bad.length > 0 && <button className={'t-bad' + (view === 'bad' ? ' is-on' : '')} onClick={() => setView(view === 'bad' ? 'todo' : 'bad')}><b>{groups.bad.length}</b> can't map to standard</button>}
        {groups.warn.length > 0 && <button className={'t-warn' + (view === 'warn' ? ' is-on' : '')} onClick={() => setView(view === 'warn' ? 'todo' : 'warn')}><b>{groups.warn.length}</b> need attention</button>}
        {groups.new.length > 0 && <button className={'t-new' + (view === 'new' ? ' is-on' : '')} onClick={() => setView(view === 'new' ? 'todo' : 'new')}><b>{groups.new.length}</b> new from SAP standard</button>}
        {groups.fit.length > 0 && <button className={'t-fit' + (view === 'fit' ? ' is-on' : '')} onClick={() => setView(view === 'fit' ? 'todo' : 'fit')}><b>{groups.fit.length}</b> fit standard</button>}
      </div>}
      {mine.length > 0 && <div className="ex-switch" role="tablist" aria-label="Entries">
        <button role="tab" aria-selected={!['done'].includes(view)} onClick={() => setView('todo')}>To review <span>{todo.length}</span></button>
        <button role="tab" aria-selected={view === 'done'} onClick={() => setView('done')}>Decided <span>{doneList.length}</span></button>
      </div>}
      {mine.length > 0 && shown.length === 0 && <p className="ex-empty">{view === 'done' ? 'Nothing decided yet.' : 'Everything here is decided.'}</p>}
      <ul className="ex-entries">
        {shown.map(it => <Entry key={it.id} it={it} t={t} open={open === it.id} onToggle={() => setOpen(open === it.id ? null : it.id)} project={project} points={points} change={(data.changes || []).find(c => (c.explore_item_ids || []).includes(it.id))} checking={!!checking[it.id]} onCheck={() => onCheck(it)} setItems={setItems} setPoints={setPoints} />)}
      </ul>
      <AddItem project={project} objectId={obj.id} onAdd={r => { setItems(all => [...all, r]); setView('todo'); setOpen(r.id) }} />
      {mine.length > 0 && <AppsSection obj={obj} lang={lang} row={row} items={mine} project={project} session={session} setObjects={setObjects} />}
    </div>
  )
}

function Entry({ it, t, open, onToggle, project, points, change, checking, onCheck, setItems, setPoints }) {
  const a = it.ai || {}
  const [note, setNote] = useState(it.decision_note || '')
  const [err, setErr] = useState('')
  const isDecided = decided(it)
  const needsReason = ['add', 'abstain'].includes(it.decision) && !(it.decision_note || '').trim()
  const patch = async v => { setErr(''); try { const row = await updateItem(it.id, v); setItems(all => all.map(x => x.id === row.id ? row : x)) } catch (e) { setErr(e.message) } }
  const choose = c => patch(it.decision === c ? { decision: null, decided_at: null } : { decision: c, decided_at: new Date().toISOString() })
  const saveNote = () => (note.trim() || null) !== (it.decision_note || null) && patch({ decision_note: note.trim() || null })
  const onList = points.some(p => p.item_id === it.id)
  const raise = async () => { const row = await addPoint({ project_id: project.id, object_id: it.object_id, item_id: it.id, text: a.open_question, origin: 'ai' }); setPoints(p => [...p, row]) }
  const remove = async () => { if (confirm('Remove this entry?')) { await deleteItem(it.id); setItems(all => all.filter(x => x.id !== it.id)) } }
  const sub = it.origin === 'standard' ? (a.why || 'Needed in SAP') : it.today || it.requirement || ''
  const sig = signal(it)
  return (
    <li className={'ex-entry' + (open ? ' is-open' : '') + (sig ? ' t-' + tone(sig) : '') + (isDecided ? ' is-done c-' + it.decision : '')}>
      <button className="ex-entry-row" onClick={onToggle} aria-expanded={open}>
        <span className="ex-entry-text">
          {sig && <span className={'ex-flag t-' + tone(sig)}>{SIGNAL[sig]}</span>}
          <span className="ex-entry-label">{it.label}</span>
          {!open && sub && <span className="ex-entry-sub">{sub}</span>}
        </span>
        <span className="ex-entry-state">
          {isDecided ? <span className={'ex-pill c-' + it.decision}>{t.cat[it.decision]}</span>
            : it.ai_at ? <span className={'ex-pill is-sugg c-' + a.category}>{t.cat[a.category]}?</span> : null}
          <i className="ex-chev" aria-hidden="true" />
        </span>
      </button>
      {open && <div className="ex-entry-body">
        {it.origin === 'standard' ? <Field label="Why SAP needs it">{a.why}</Field> : <>
          {it.today && <Field label="Today">{it.today}</Field>}
          {it.requirement && <Field label="Requirement">{it.requirement}</Field>}
        </>}
        {it.ai_at && <div className="ex-wani">
          <p className="ex-wani-h">Wani's view <span className={'ex-pill is-sugg c-' + a.category}>{t.cat[a.category]}</span>{a.confidence === 'low' && <span className="ex-unsure">unsure</span>}</p>
          {a.impossible && <p className="ex-bad-text">{a.impossible_reason}</p>}
          {a.comment && <p>{a.comment}</p>}
          {a.standard && <p className="ex-quiet">SAP: {a.standard}</p>}
          {(a.cross_areas || []).length > 0 && <p className="ex-quiet">Touches {a.cross_areas.map(c => t.cross[c]).join(', ')}</p>}
          <StandardCheck check={a.check} checking={checking} onCheck={onCheck} />
          {a.open_question && <p className="ex-question">{a.open_question} {onList ? <em>· on the open points list</em> : <button className="ex-link" onClick={raise}>Add to open points</button>}</p>}
        </div>}
        <div className="ex-decide">
          <p className="ex-decide-h">Your decision</p>
          <div className="ex-seg" role="radiogroup" aria-label={'Decision for ' + it.label}>
            {CATEGORIES.map(c => <button key={c} role="radio" aria-checked={it.decision === c} className={'c-' + c + (it.decision === c ? ' is-on' : '')} onClick={() => choose(c)}>{t.cat[c]}</button>)}
          </div>
          <p className="ex-decide-hint">{it.decision ? t.catHint[it.decision] : 'Adopt as delivered · Adapt by configuration · Add on top · Abstain from doing it in SAP'}</p>
          {(['add', 'abstain'].includes(it.decision) || it.decision_note) && <label className={'ex-reason' + (needsReason ? ' is-missing' : '')}>
            <span>{needsReason ? 'Why ' + t.cat[it.decision] + '? (needed to count as decided)' : 'Note'}</span>
            <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} onBlur={saveNote} />
          </label>}
          {it.decision === 'add' && (change ? <a className="ex-buildlink" href={'/changes?n=' + change.number}>Change {change.number} · {STEP[change.step] || change.step}</a> : !needsReason && <p className="ex-quiet">Goes to Build, where you start the change.</p>)}
          {it.origin === 'manual' && <button className="ex-link ex-quietlink" onClick={remove}>Remove entry</button>}
          {err && <p className="ex-error">{err}</p>}
        </div>
      </div>}
    </li>
  )
}

const Field = ({ label, children }) => <div className="ex-field"><span>{label}</span><p>{children}</p></div>

function StandardCheck({ check, checking, onCheck }) {
  const [open, setOpen] = useState(false)
  if (checking) return <p className="ex-note"><span className="ex-spin" /> Checking SAP standard…</p>
  if (!check) return <button className="ex-link" onClick={onCheck}>Run the full standard check</button>
  const c = check.coverage || {}
  return (
    <div className={'ex-std lv-' + c.level}>
      <button className="ex-std-head" onClick={() => setOpen(!open)} aria-expanded={open}><b>{LEVEL[c.level] || c.level}</b><span>{c.summary}</span><i className="ex-chev" aria-hidden="true" /></button>
      {open && <div className="ex-std-body">
        {(c.options || []).map((o, i) => <div key={i} className="ex-opt"><strong>{o.name}</strong><span className="ex-quiet"> {[o.kind, o.release].filter(Boolean).join(' · ')}</span>{o.covers && <p>Covers: {o.covers}</p>}{o.limits && <p>Limits: {o.limits}</p>}</div>)}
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
  if (!open) return <button className="ex-link ex-addlink" onClick={() => setOpen(true)}>+ Add an entry</button>
  return (
    <form className="ex-card ex-form-grid" onSubmit={go}>
      <label>Topic<input ref={ref} value={v.label} onChange={e => setV({ ...v, label: e.target.value })} required placeholder="e.g. Equipment numbering" /></label>
      <label>How it works today<textarea rows={2} value={v.today} onChange={e => setV({ ...v, today: e.target.value })} /></label>
      <label>Requirement<textarea rows={2} value={v.requirement} onChange={e => setV({ ...v, requirement: e.target.value })} /></label>
      <div className="ex-row"><button className="ex-btn ex-primary">Add</button><button type="button" className="ex-btn ex-ghost" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  )
}

function AppsSection({ obj, lang, row, items, project, session, setObjects }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ap = row?.apps || {}
  const used = (ap.list || []).filter((_, i) => ap.use?.[i] === true).length
  const save = async apps => { const r = await saveObject({ project_id: project.id, object_id: obj.id, ai: row?.ai || {}, ai_at: row?.ai_at || null, apps }); setObjects(x => [...x.filter(y => y.object_id !== obj.id), r]) }
  const run = async () => {
    setBusy(true); setError('')
    try {
      const out = await api(session, { action: 'apps', language: lang, object: { id: obj.id, title: obj.title, plain: obj.plain }, items: items.filter(i => i.decision !== 'abstain').map(i => ({ label: i.label, decision: i.decision || i.ai?.category, standard: i.ai?.standard })) })
      await save({ list: out.apps, use: {}, at: new Date().toISOString() })
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const mark = (i, v) => save({ ...ap, use: { ...(ap.use || {}), [i]: ap.use?.[i] === v ? undefined : v } })
  return (
    <section className={'ex-apps' + (open ? ' is-open' : '')}>
      <button className="ex-apps-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><strong>Apps & T-codes</strong><small>{ap.at ? `${used} of ${ap.list?.length || 0} chosen` : 'Which Fiori apps and transactions users will work with'}</small></span><i className="ex-chev" aria-hidden="true" />
      </button>
      {open && <div className="ex-apps-body">
        {!ap.at && <button className="ex-btn" disabled={busy} onClick={run}>{busy ? 'Checking the Fiori apps library…' : 'Find apps & T-codes'}</button>}
        {error && <p className="ex-error">{error}</p>}
        <ul className="ex-applist">{(ap.list || []).map((x, i) => <li key={i} className={ap.use?.[i] === true ? 'is-used' : ap.use?.[i] === false ? 'is-dropped' : ''}>
          <div><strong>{x.name}</strong><span className="ex-ids">{x.app_id && <code>{x.app_id}</code>}{x.tcode && <code>{x.tcode}</code>}{x.role}</span><p>{x.purpose}{x.note ? ' — ' + x.note : ''}</p></div>
          <div className="ex-seg ex-seg-sm"><button className={ap.use?.[i] === true ? 'is-on c-adopt' : ''} aria-pressed={ap.use?.[i] === true} onClick={() => mark(i, true)}>Use</button><button className={ap.use?.[i] === false ? 'is-on c-abstain' : ''} aria-pressed={ap.use?.[i] === false} onClick={() => mark(i, false)}>Skip</button></div>
        </li>)}</ul>
        {ap.at && <button className="ex-link" disabled={busy} onClick={run}>{busy ? 'Checking…' : 'Check again'}</button>}
      </div>}
    </section>
  )
}

/* ---------------- Open points ---------------- */

function OpenPoints({ data, lang, t, setPoints }) {
  const { project, points, items } = data
  const { objects } = useMemo(() => objectsFor(lang), [lang])
  const title = id => objects.find(o => o.id === id)?.title || ''
  const [open, setOpen] = useState(null)
  const [text, setText] = useState('')
  const [showDone, setShowDone] = useState(false)
  const [showRaised, setShowRaised] = useState(false)
  const patch = async (p, v) => { const row = await updatePoint(p.id, v); setPoints(all => all.map(x => x.id === row.id ? row : x)) }
  const add = async e => { e.preventDefault(); if (!text.trim()) return; const row = await addPoint({ project_id: project.id, text: text.trim(), origin: 'manual' }); setPoints(all => [...all, row]); setText(''); setOpen(row.id) }
  const remove = async p => { if (confirm('Delete this open point?')) { await deletePoint(p.id); setPoints(all => all.filter(x => x.id !== p.id)) } }
  const today = new Date().toISOString().slice(0, 10)
  const overdue = p => p.due_date && p.status !== 'resolved' && p.due_date < today
  const live = points.filter(p => p.status !== 'resolved')
  const groups = [
    ['Blocking', live.filter(p => p.blocking)],
    ['Open', live.filter(p => !p.blocking && (p.status || 'open') === 'open')],
    ['Waiting for customer', live.filter(p => !p.blocking && p.status === 'waiting')],
  ]
  const resolved = points.filter(p => p.status === 'resolved')
  const raised = items.filter(i => i.ai?.open_question && !points.some(p => p.item_id === i.id))
  const Row = p => (
    <li key={p.id} className={'ex-pt' + (open === p.id ? ' is-open' : '') + (p.blocking && p.status !== 'resolved' ? ' is-blocking' : '')}>
      <button className="ex-pt-row" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
        <span className="ex-entry-text"><span className="ex-entry-label">{p.text}</span>
          <span className="ex-entry-sub">{[title(p.object_id) || (p.cross_topic ? t.cross[p.cross_topic] : 'General'), p.owner_name, p.due_date && (overdue(p) ? 'overdue ' : 'due ') + fmt(p.due_date)].filter(Boolean).join(' · ')}</span></span>
        <i className="ex-chev" aria-hidden="true" />
      </button>
      {open === p.id && <div className="ex-pt-body">
        <div className="ex-pt-fields">
          <label>Owner<input defaultValue={p.owner_name || ''} onBlur={e => e.target.value !== (p.owner_name || '') && patch(p, { owner_name: e.target.value || null })} /></label>
          <label>Due<input type="date" defaultValue={p.due_date || ''} onChange={e => patch(p, { due_date: e.target.value || null })} /></label>
          <label>Status<select value={p.status || 'open'} onChange={e => patch(p, { status: e.target.value })}><option value="open">Open</option><option value="waiting">Waiting for customer</option><option value="resolved">Resolved</option></select></label>
        </div>
        <label className="ex-toggle"><input type="checkbox" checked={p.blocking} onChange={e => patch(p, { blocking: e.target.checked })} /><span>Blocking — a design decision waits for this</span></label>
        {p.status === 'resolved' && <label className="ex-reason"><span>Answer</span><textarea rows={2} defaultValue={p.resolution || ''} onBlur={e => e.target.value !== (p.resolution || '') && patch(p, { resolution: e.target.value })} /></label>}
        <p className="ex-quiet">{p.origin === 'prepare' ? 'From the Prepare phase' : p.origin === 'ai' ? 'Raised by Wani' : 'Added in Explore'} · <button className="ex-link ex-quietlink" onClick={() => remove(p)}>Delete</button></p>
      </div>}
    </li>
  )
  return (
    <div className="ex-narrow">
      <form className="ex-addline" onSubmit={add}><input value={text} onChange={e => setText(e.target.value)} placeholder="Add an open point…" aria-label="New open point" /><button className="ex-btn" disabled={!text.trim()}>Add</button></form>
      {live.length === 0 && <p className="ex-empty">No open points.</p>}
      {groups.map(([h, list]) => list.length > 0 && <section key={h} className="ex-group"><h3 className={h === 'Blocking' ? 'is-bad' : ''}>{h} <span>{list.length}</span></h3><ul className="ex-entries">{list.map(Row)}</ul></section>)}
      {raised.length > 0 && <section className="ex-group">
        <button className="ex-fold" onClick={() => setShowRaised(!showRaised)} aria-expanded={showRaised}>Wani raised {raised.length} {raised.length === 1 ? 'question' : 'questions'} during review<i className="ex-chev" aria-hidden="true" /></button>
        {showRaised && <ul className="ex-entries">{raised.map(i => <li key={i.id} className="ex-entry"><div className="ex-raised">
          <span className="ex-entry-text"><span className="ex-entry-label">{i.ai.open_question}</span><span className="ex-entry-sub">{title(i.object_id)} · {i.label}</span></span>
          <button className="ex-btn" onClick={async () => { const row = await addPoint({ project_id: project.id, object_id: i.object_id, item_id: i.id, text: i.ai.open_question, origin: 'ai' }); setPoints(all => [...all, row]) }}>Add</button></div></li>)}</ul>}
      </section>}
      {resolved.length > 0 && <section className="ex-group">
        <button className="ex-fold" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>{resolved.length} resolved<i className="ex-chev" aria-hidden="true" /></button>
        {showDone && <ul className="ex-entries">{resolved.map(Row)}</ul>}
      </section>}
    </div>
  )
}

/* ---------------- Build (WRICEF) ---------------- */

function Build({ data, lang, setChanges, go }) {
  const { project, items } = data
  const changes = data.changes || []
  const { objects } = useMemo(() => objectsFor(lang), [lang])
  const titleOf = id => objects.find(o => o.id === id)?.title || id
  const [sel, setSel] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = items.filter(i => decided(i) && i.decision === 'add')
  const changeOf = i => changes.find(c => (c.explore_item_ids || []).includes(i.id))
  const typeOf = i => i.ai?.ricefw || 'other'
  const todo = add.filter(i => !changeOf(i)), started = add.filter(changeOf)
  const picked = todo.filter(i => sel[i.id])
  const start = async list => {
    setBusy(true); setError('')
    try { const row = await startChange(project, list, titleOf, typeOf(list[0])); setChanges(c => [...c, row]); location.href = '/changes?n=' + row.number }
    catch (e) { setError(/explore_project_id|column/i.test(e.message) ? 'Run migration 028 in Supabase first.' : e.message); setBusy(false) }
  }
  const link = async (i, id) => { const c = changes.find(x => x.id === id); if (!c) return; const row = await linkToChange(c, [i.id]); setChanges(all => all.map(x => x.id === row.id ? row : x)) }
  const unlink = async i => { const c = changeOf(i); const row = await unlinkFromChange(c, i.id); setChanges(all => all.map(x => x.id === row.id ? row : x)) }
  if (!add.length) return <div className="ex-narrow"><p className="ex-empty">Nothing to build yet. Entries you decide as <strong>Add</strong> in Review show up here, ready to become a change with FS, code check and tests.</p><button className="ex-link" onClick={() => go('review')}>Go to Review</button></div>
  return (
    <div className="ex-narrow">
      <p className="ex-intro">Each entry decided as Add becomes a change in <a href="/changes">Changes</a> — prefilled with the requirement and the standard check, linked to this project. Select several to cover them with one change.</p>
      {error && <p className="ex-error" role="alert">{error}</p>}
      {todo.length > 0 && <section className="ex-group"><h3>To start <span>{todo.length}</span></h3>
        <ul className="ex-entries">{todo.map(i => <li key={i.id} className="ex-entry"><div className="ex-build">
          <input type="checkbox" checked={!!sel[i.id]} onChange={e => setSel(s => ({ ...s, [i.id]: e.target.checked }))} aria-label={'Select ' + i.label} />
          <span className="ex-entry-text"><span className="ex-entry-label">{i.label}</span><span className="ex-entry-sub">{titleOf(i.object_id)} · {RICEFW_LABEL[typeOf(i)]}</span></span>
          {!picked.length && <span className="ex-build-ctl">
            {changes.length > 0 && <select value="" onChange={e => link(i, e.target.value)} aria-label="Add to an existing change"><option value="">Add to…</option>{changes.map(x => <option key={x.id} value={x.id}>{x.number} · {x.title}</option>)}</select>}
            <button className="ex-btn" disabled={busy} onClick={() => start([i])}>Start change</button>
          </span>}
        </div></li>)}</ul>
        {picked.length > 0 && <div className="ex-stickybar"><span>{picked.length} selected</span><button className="ex-btn ex-ghost" onClick={() => setSel({})}>Clear</button><button className="ex-btn ex-primary" disabled={busy} onClick={() => start(picked)}>Start one change</button></div>}
      </section>}
      {started.length > 0 && <section className="ex-group"><h3>Started <span>{started.length}</span></h3>
        <ul className="ex-entries">{started.map(i => { const c = changeOf(i); return <li key={i.id} className="ex-entry"><div className="ex-build">
          <span className="ex-entry-text"><span className="ex-entry-label">{i.label}</span><span className="ex-entry-sub">{titleOf(i.object_id)} · {RICEFW_LABEL[c.ricefw] || RICEFW_LABEL[typeOf(i)]}</span></span>
          <span className="ex-build-ctl"><a className="ex-buildlink" href={'/changes?n=' + c.number}>{c.number} · {STEP[c.step] || c.step}</a><button className="ex-link ex-quietlink" onClick={() => unlink(i)}>Unlink</button></span>
        </div></li> })}</ul></section>}
    </div>
  )
}

/* ---------------- Overview ---------------- */

function Overview({ data, lang, t, session, setCross, setPoints, go }) {
  const { project, items, points, cross, objects: objRows } = data
  const { areas, objects } = useMemo(() => objectsFor(lang), [lang])
  const titleOf = id => objects.find(o => o.id === id)?.title || id
  const area = id => objects.find(o => o.id === id)?.area
  const [topic, setTopic] = useState(null)
  const [anon, setAnon] = useState(false)
  const rows = areas.map(a => { const its = items.filter(i => area(i.object_id) === a.id); return { a, its, d: its.filter(decided).length } }).filter(r => r.its.length)
  const impossible = items.filter(i => i.ai?.impossible)
  const topics = CROSS_TOPICS.map(c => {
    const its = items.filter(i => (i.ai?.cross_areas || []).includes(c))
    const pts = points.filter(p => p.status !== 'resolved' && (p.cross_topic === c || (p.item_id && its.some(i => i.id === p.item_id))))
    return { c, its, pts, row: cross.find(r => r.topic === c) }
  }).filter(x => x.its.length || x.pts.length)
  const apps = objRows.flatMap(r => (r.apps?.list || []).filter((_, i) => r.apps.use?.[i] === true).map(a => ({ ...a, object: titleOf(r.object_id) })))
  const remove = async () => { if (confirm('Delete this Explore project with all decisions and open points?')) { await deleteProject(project.id); location.href = url() } }
  return (
    <div className="ex-narrow ex-overview">
      <Downloads data={data} session={session} />
      <section className="ex-group"><h3>Progress by area</h3>
        {rows.length === 0 ? <p className="ex-empty">Nothing captured yet.</p> : <ul className="ex-areas">{rows.map(r => <li key={r.a.id}>
          <span>{r.a.title}</span>
          <span className="ex-bar ex-bar-sm" aria-hidden="true">{CATEGORIES.map(c => <i key={c} className={'c-' + c} style={{ width: r.its.filter(i => decided(i) && i.decision === c).length / r.its.length * 100 + '%' }} />)}</span>
          <span className="ex-quiet">{r.d}/{r.its.length}</span>
        </li>)}</ul>}
        <p className="ex-legend">{CATEGORIES.map(c => <span key={c}><i className={'c-' + c} />{t.cat[c]}</span>)}</p>
      </section>

      <section className="ex-group"><h3 className={impossible.length ? 'is-bad' : ''}>Impossible to map <span>{impossible.length}</span></h3>
        {impossible.length === 0 ? <p className="ex-empty">Nothing so far.</p> : <ul className="ex-entries">{impossible.map(i => <li key={i.id} className="ex-entry f-bad"><div className="ex-plain">
          <span className="ex-entry-label">{i.label}</span><span className="ex-entry-sub">{titleOf(i.object_id)}{i.decision ? ' · decided: ' + t.cat[i.decision] : ''}</span><p>{i.ai.impossible_reason}</p></div></li>)}</ul>}
      </section>

      <section className="ex-group"><h3>Cross-area topics <span>{topics.length}</span></h3>
        {topics.length === 0 ? <p className="ex-empty">Shows up once objects are checked against SAP standard.</p> :
          <ul className="ex-entries">{topics.map(x => <li key={x.c} className={'ex-entry' + (topic === x.c ? ' is-open' : '')}>
            <button className="ex-entry-row" onClick={() => setTopic(topic === x.c ? null : x.c)} aria-expanded={topic === x.c}>
              <span className="ex-entry-text"><span className="ex-entry-label">{t.cross[x.c]} <span className="ex-quiet">{t.crossWith[x.c]}</span></span><span className="ex-entry-sub">{x.its.length} entries{x.pts.length ? ` · ${x.pts.length} open points` : ''}</span></span>
              <span className="ex-entry-state">{x.pts.some(p => p.blocking) && <span className="ex-state-bad">Blocking</span>}<i className="ex-chev" aria-hidden="true" /></span>
            </button>
            {topic === x.c && <CrossDetail x={x} t={t} lang={lang} project={project} session={session} titleOf={titleOf} points={points} setCross={setCross} setPoints={setPoints} />}
          </li>)}</ul>}
      </section>

      {apps.length > 0 && <section className="ex-group"><h3>Apps & T-codes chosen <span>{apps.length}</span></h3>
        <ul className="ex-applist ex-applist-flat">{apps.map((x, i) => <li key={i}><div><strong>{x.name}</strong><span className="ex-ids">{x.app_id && <code>{x.app_id}</code>}{x.tcode && <code>{x.tcode}</code>}{x.object}{x.role ? ' · ' + x.role : ''}</span></div></li>)}</ul>
      </section>}

      <section className="ex-group"><h3>Customer data</h3>
        <div className="ex-anon"><p>Replace the customer's name, people, sites and contacts with generic terms — in this project, its Prepare workshop and the changes started from it. Screens and everything sent to the AI then only see the generic terms.</p>
          <button className="ex-btn" onClick={() => setAnon(true)}>Anonymise project data</button></div>
      </section>
      {anon && <Suspense fallback={null}><AnonymiseDialog session={session} exploreProjectId={project.id} onClose={() => setAnon(false)} /></Suspense>}

      <p className="ex-foot"><button className="ex-link ex-quietlink" onClick={remove}>Delete this Explore project</button></p>
    </div>
  )
}

function Downloads({ data, session }) {
  const [lang, setLang] = useState(data.project.language === 'de' ? 'de' : 'en')
  const [audience, setAudience] = useState('client')
  const [final, setFinal] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const narrative = async (m, kind) => {
    const { narrativeInput } = await import('./exploreExport.js')
    const r = await fetch('/api/explore', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action: 'report', kind, language: lang, audience, data: narrativeInput(m) }) })
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Wani could not write the text')
    return d.narrative
  }
  const go = async what => {
    setBusy(what); setError('')
    try {
      const x = await import('./exploreExport.js')
      const m = x.buildModel(data, lang, audience)
      if (what === 'excel') await x.downloadExcel(m)
      if (what === 'status') await x.downloadStatus(m, await narrative(m, 'status'), final)
      if (what === 'design') await x.downloadDesign(m, await narrative(m, 'design'))
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const row = (key, title, sub, label, wait) => (
    <li className="ex-dl"><span className="ex-entry-text"><span className="ex-entry-label">{title}</span><span className="ex-entry-sub">{sub}</span></span>
      <button className="ex-btn" disabled={!!busy} onClick={() => go(key)}>{busy === key ? wait : label}</button></li>
  )
  return (
    <section className="ex-group"><h3>Downloads</h3>
      <div className="ex-dl-opts">
        <div className="ex-switch ex-switch-sm" role="radiogroup" aria-label="Language">{[['en', 'English'], ['de', 'Deutsch']].map(([k, l]) => <button key={k} role="radio" aria-selected={lang === k} onClick={() => setLang(k)}>{l}</button>)}</div>
        <div className="ex-switch ex-switch-sm" role="radiogroup" aria-label="Version">{[['client', 'Customer'], ['internal', 'Internal']].map(([k, l]) => <button key={k} role="radio" aria-selected={audience === k} onClick={() => setAudience(k)}>{l}</button>)}</div>
      </div>
      <ul className="ex-entries">
        {row('status', 'Status report (Word)', <>Where Explore stands — progress per area, blockers, extensions, next steps. <label className="ex-inline-check"><input type="checkbox" checked={final} onChange={e => setFinal(e.target.checked)} /> Final report</label></>, 'Download', 'Writing… (about a minute)')}
        {row('design', 'Fit-to-standard document (Word)', 'The Explore result — decisions per area and object, extensions, cross-area agreements, apps, open points.', 'Download', 'Writing… (about a minute)')}
        {row('excel', 'Explore workbook (Excel)', 'Every entry with decision and SAP standard, open points, WRICEF, cross-area topics, apps.', 'Download', 'Preparing…')}
      </ul>
      <p className="ex-quiet ex-dl-hint">{audience === 'client' ? 'Customer version: decisions only — no internal comments or suggestions.' : 'Internal version: includes Wani\'s suggestions, comments and confidence.'}</p>
      {error && <p className="ex-error" role="alert">{error}</p>}
    </section>
  )
}

function CrossDetail({ x, t, lang, project, session, titleOf, points, setCross, setPoints }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ai = x.row?.ai
  const ask = async () => {
    setBusy(true); setError('')
    try {
      const out = await api(session, { action: 'cross', language: lang, topic: { code: x.c, title: t.cross[x.c] }, items: x.its.map(i => ({ object: titleOf(i.object_id), label: i.label, today: i.today, requirement: i.requirement, category: i.decision || i.ai?.category, comment: i.ai?.comment })), openPoints: x.pts.map(p => p.text) })
      const row = await saveCross({ project_id: project.id, topic: x.c, ai: out, ai_at: new Date().toISOString(), note: x.row?.note || null })
      setCross(r => [...r.filter(y => y.topic !== x.c), row])
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const addQ = async q => { const row = await addPoint({ project_id: project.id, cross_topic: x.c, text: q, origin: 'ai' }); setPoints(p => [...p, row]) }
  return (
    <div className="ex-entry-body">
      {!ai ? <button className="ex-btn" disabled={busy} onClick={ask}>{busy ? 'Thinking…' : `What must be agreed with ${t.crossWith[x.c]}?`}</button> : <div className="ex-wani">
        <p>{ai.summary}</p>
        {ai.agreements?.map((g, i) => <Field key={i} label={g.with || 'Agree'}>{g.topic}{g.why ? ' — ' + g.why : ''}</Field>)}
        {ai.questions?.length > 0 && <div className="ex-field"><span>Questions for the joint workshop</span>{ai.questions.map((q, i) => <p key={i}>{q} {points.some(p => p.cross_topic === x.c && p.text === q) ? <em className="ex-quiet">· on the list</em> : <button className="ex-link" onClick={() => addQ(q)}>Add to open points</button>}</p>)}</div>}
        <button className="ex-link ex-quietlink" disabled={busy} onClick={ask}>{busy ? 'Thinking…' : 'Ask again'}</button>
      </div>}
      {error && <p className="ex-error">{error}</p>}
      <div className="ex-field"><span>Entries</span>{x.its.map(i => <p key={i.id}>{titleOf(i.object_id)} — {i.label} <span className="ex-quiet">· {i.decision ? t.cat[i.decision] : t.cat[i.ai?.category] + '?'}</span></p>)}</div>
    </div>
  )
}
