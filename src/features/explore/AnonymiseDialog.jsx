import { useEffect, useMemo, useState } from 'react'
import { collectScope, textsOf, knownTerms, countIn, applyAnonymise } from './anonymise.js'
import './Anonymise.css'

const joinAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]

// One dialog for the whole customer project (Prepare workshop + Explore + linked changes):
// review the names, let Wani find the ones the records don't know, replace them for good.
export default function AnonymiseDialog({ session, workshopId, exploreProjectId, onClose, onDone }) {
  const [scope, setScope] = useState(null)
  const [terms, setTerms] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [scanned, setScanned] = useState(false)
  const [files, setFiles] = useState(true)
  const [nv, setNv] = useState({ find: '', replace: '' })
  const [result, setResult] = useState(null)

  useEffect(() => {
    collectScope(session.user.id, { workshopId, exploreProjectId })
      .then(s => { setScope(s); setTerms(knownTerms(s)) })
      .catch(e => setError(e.message))
  }, [workshopId, exploreProjectId])
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [busy])

  const texts = useMemo(() => scope ? textsOf(scope) : [], [scope])
  const counted = useMemo(() => terms.map(t => ({ ...t, n: countIn(texts, t.find) })), [terms, texts])
  const places = counted.filter(t => t.on).reduce((a, t) => a + t.n, 0)
  const set = (i, v) => setTerms(ts => ts.map((t, k) => k === i ? { ...t, ...v } : t))

  async function scan() {
    setBusy('scan'); setError('')
    try {
      const known = terms.map(t => t.find)
      const all = texts.join('\n')
      const chunks = []; for (let i = 0; i < all.length && chunks.length < 6; i += 55000) chunks.push(all.slice(i, i + 55000))
      const outs = await Promise.all(chunks.map(async text => {
        const r = await fetch('/api/explore', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action: 'anon_scan', text, known }) })
        const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Wani could not read the project')
        return d.replacements || []
      }))
      const seen = new Set(known.map(k => k.toLowerCase()))
      const fresh = outs.flat().filter(r => r.find !== r.replace && !seen.has(r.find.toLowerCase()) && seen.add(r.find.toLowerCase())).map(r => ({ find: r.find, replace: r.replace, source: 'found by Wani · ' + (r.why || r.kind), on: true, ai: true }))
      setTerms(ts => [...ts, ...fresh]); setScanned(true)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const addTerm = e => { e.preventDefault(); if (!nv.find.trim()) return; setTerms(ts => [...ts, { find: nv.find.trim(), replace: nv.replace.trim() || 'removed', source: 'added by you', on: true }]); setNv({ find: '', replace: '' }) }
  async function apply() {
    if (!confirm('Replace the selected names everywhere in this project? This cannot be undone.')) return
    setBusy('apply'); setError('')
    try { setResult(await applyAnonymise(scope, terms, { deleteFiles: files })); onDone?.() }
    catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const sessions = scope?.workshops.length || 0
  return (
    <div className="an-back" role="dialog" aria-modal="true" aria-labelledby="an-h" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="an-box">
        <header className="an-head">
          <h2 id="an-h">Anonymise project data</h2>
          <button className="an-x" onClick={onClose} disabled={!!busy} aria-label="Close">×</button>
        </header>

        {!scope && !error && <p className="an-muted">Collecting everything stored for this project…</p>}
        {error && <p className="an-error" role="alert">{error}</p>}

        {scope && !result && <>
          <p className="an-scope">Covers {joinAnd([sessions && (sessions === 1 ? 'the Prepare workshop' : `the Prepare workshop (${sessions} sessions)`), scope.projects.length && (scope.projects.length === 1 ? 'the Explore project' : `${scope.projects.length} Explore projects`), scope.changes && `${scope.changes} linked ${scope.changes === 1 ? 'change' : 'changes'}`].filter(Boolean))}. Names are replaced in the stored data itself — on every screen and in everything Wani sends to the AI from now on.</p>

          <section className="an-sec">
            <h3>Names to replace</h3>
            {counted.length === 0 && <p className="an-muted">No names in the project records yet. Let Wani read the text, or add a name yourself.</p>}
            <ul className="an-terms">
              {counted.map((t, i) => <li key={i} className={t.on ? '' : 'is-off'}>
                <input type="checkbox" checked={t.on} onChange={e => set(i, { on: e.target.checked })} aria-label={'Replace ' + t.find} />
                <div className="an-term">
                  <span className="an-find">{t.find}</span>
                  <span className="an-src">{t.source} · {t.n} {t.n === 1 ? 'place' : 'places'}</span>
                </div>
                <span className="an-arrow" aria-hidden="true">→</span>
                <input className="an-to" value={t.replace} onChange={e => set(i, { replace: e.target.value })} aria-label={'Replacement for ' + t.find} />
              </li>)}
            </ul>
            <form className="an-add" onSubmit={addTerm}>
              <input value={nv.find} onChange={e => setNv({ ...nv, find: e.target.value })} placeholder="Another name, site, e-mail…" aria-label="Text to replace" />
              <input value={nv.replace} onChange={e => setNv({ ...nv, replace: e.target.value })} placeholder="Replace with" aria-label="Replacement" />
              <button className="an-btn" disabled={!nv.find.trim()}>Add</button>
            </form>
            {!scanned && <div className="an-scan">
              <button className="an-btn" disabled={!!busy || texts.length === 0} onClick={scan}>{busy === 'scan' ? 'Wani is reading the project…' : 'Let Wani find more names'}</button>
              <span className="an-muted">Wani reads the notes once and lists names, places and contacts the records don't know about. You decide on each.</span>
            </div>}
          </section>

          <label className="an-check"><input type="checkbox" checked={files} onChange={e => setFiles(e.target.checked)} /><span><strong>Also delete the original files</strong> — uploaded transcripts, legacy imports and report copies. They still contain the real names; what was captured from them stays.</span></label>

          <footer className="an-foot">
            <p className="an-muted">This can't be undone — Wani does not keep a copy of the real names.</p>
            <div className="an-row"><button className="an-btn an-ghost" onClick={onClose} disabled={!!busy}>Cancel</button>
              <button className="an-btn an-primary" disabled={!!busy || (!places && !files)} onClick={apply}>{busy === 'apply' ? 'Replacing…' : places ? `Replace in ${places} places` : 'Delete the files'}</button></div>
          </footer>
        </>}

        {result && <div className="an-done">
          <p><strong>Done.</strong> {result.changed} {result.changed === 1 ? 'record' : 'records'} rewritten{files ? `, ${result.files} ${result.files === 1 ? 'file' : 'files'} deleted` : ''}.</p>
          {Object.keys(result.failed).length > 0 && <p className="an-error">Could not change: {Object.entries(result.failed).map(([t, n]) => `${t.replace(/^(discovery|explore)_/, '').replace(/_/g, ' ')} (${n})`).join(', ')}.</p>}
          <button className="an-btn an-primary" onClick={() => location.reload()}>Reload</button>
        </div>}
      </div>
    </div>
  )
}
