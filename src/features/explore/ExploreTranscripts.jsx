import { useEffect, useMemo, useState } from 'react'
import './Anonymise.css'
import {
  TXT, objectsFor, uploadExploreTranscript, deleteExploreTranscript, analyseExploreTranscript, reloadTranscriptState,
  updateSuggestion, updateItem, addItem, addPoint, updatePoint, saveCross,
} from './exploreData.js'

const CONSENT = 'All participants agreed that the workshop is recorded and the transcript is used for the project documentation.'
const KIND = { decision: 'Decision', note: 'Note', new_entry: 'New entry', open_point: 'New open point', resolve_point: 'Answers an open point', cross: 'Cross-area' }

// Workshop transcripts for Explore: upload, let Wani read them, then accept or reject
// each proposal on its own. Nothing is applied without the consultant's click.
export default function ExploreTranscripts({ data, lang, session, onClose, setData }) {
  const t = TXT[lang]
  const { project, items, points } = data
  const transcripts = data.transcripts || [], suggestions = data.suggestions || []
  const { objects } = useMemo(() => objectsFor(lang, data.objects), [lang, data.objects])
  const title = id => objects.find(o => o.id === id)?.title || ''
  const [file, setFile] = useState(null)
  const [meta, setMeta] = useState({ title: '', date: new Date().toISOString().slice(0, 10), days: 90, consent: false })
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [show, setShow] = useState('pending')
  const busy = !!progress
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [busy])

  const refresh = async () => { const st = await reloadTranscriptState(project.id); setData(d => ({ ...d, ...st })) }
  const run = async (tr, again = false) => {
    setError(''); setProgress({ message: 'Starting…' })
    try {
      await analyseExploreTranscript(session, tr.id, project.id, objects.map(o => ({ id: o.id, title: o.title })), e => {
        if (e.type === 'stage') setProgress({ message: e.message })
        if (e.type === 'segment') setProgress({ message: `Reading part ${e.index} of ${e.total}`, found: e.found, index: e.index, total: e.total })
      }, again)
    } catch (e) { setError(e.message) }
    finally { setProgress(null); await refresh() }
  }
  const upload = async e => {
    e.preventDefault(); if (!file || !meta.consent) return
    setError(''); setProgress({ message: 'Uploading…' })
    try {
      const tr = await uploadExploreTranscript(project, session.user.id, file, { title: meta.title, date: meta.date, days: Number(meta.days) || null, consentText: CONSENT })
      setFile(null); setMeta(m => ({ ...m, title: '', consent: false }))
      setData(d => ({ ...d, transcripts: [tr, ...(d.transcripts || [])] }))
      await run(tr)
    } catch (err) { setError(err.message); setProgress(null) }
  }
  const remove = async tr => { if (!confirm('Delete this transcript and its open suggestions?')) return; await deleteExploreTranscript(tr); await refresh() }

  // Accept applies exactly this one suggestion.
  const accept = async sg => {
    setError('')
    try {
      const p = sg.payload || {}
      const item = items.find(i => i.id === sg.item_id)
      if (sg.kind === 'decision' && item) { const row = await updateItem(item.id, { decision: p.category, decided_at: new Date().toISOString(), decision_note: [item.decision_note, p.reason].filter(Boolean).join('\n') || null }); setData(d => ({ ...d, items: d.items.map(x => x.id === row.id ? row : x) })) }
      if (sg.kind === 'note' && item) { const row = await updateItem(item.id, { requirement: [item.requirement, p.text].filter(Boolean).join('\n') }); setData(d => ({ ...d, items: d.items.map(x => x.id === row.id ? row : x) })) }
      if (sg.kind === 'new_entry') { const row = await addItem({ project_id: project.id, object_id: sg.object_id, origin: 'manual', kind: 'requirement', label: p.label, today: p.today || null, requirement: p.requirement || null, sort: 100000 + Date.now() % 100000 }); setData(d => ({ ...d, items: [...d.items, row] })) }
      if (sg.kind === 'open_point') { const row = await addPoint({ project_id: project.id, object_id: sg.object_id || null, text: p.text, owner_name: p.owner || null, due_date: p.due || null, blocking: !!p.blocking, origin: 'ai' }); setData(d => ({ ...d, points: [...d.points, row] })) }
      if (sg.kind === 'resolve_point') { const row = await updatePoint(sg.point_id, { status: 'resolved', resolution: p.resolution }); setData(d => ({ ...d, points: d.points.map(x => x.id === row.id ? row : x) })) }
      if (sg.kind === 'cross') { const cur = (data.cross || []).find(c => c.topic === p.topic); const row = await saveCross({ project_id: project.id, topic: p.topic, ai: cur?.ai || {}, ai_at: cur?.ai_at || null, note: [cur?.note, p.text + (p.with ? ' (' + p.with + ')' : '')].filter(Boolean).join('\n') }); setData(d => ({ ...d, cross: [...(d.cross || []).filter(c => c.topic !== p.topic), row] })) }
      const s = await updateSuggestion(sg.id, { status: 'accepted' }); setData(d => ({ ...d, suggestions: d.suggestions.map(x => x.id === s.id ? s : x) }))
    } catch (e) { setError(e.message) }
  }
  const reject = async sg => { const s = await updateSuggestion(sg.id, { status: 'rejected' }); setData(d => ({ ...d, suggestions: d.suggestions.map(x => x.id === s.id ? s : x) })) }

  const list = suggestions.filter(s => show === 'pending' ? s.status === 'pending' : s.status !== 'pending')
  const groups = [...new Set(list.map(s => s.object_id || ''))].map(o => ({ o, list: list.filter(s => (s.object_id || '') === o) }))
  const target = sg => {
    if (sg.item_id) return items.find(i => i.id === sg.item_id)?.label
    if (sg.point_id) return points.find(p => p.id === sg.point_id)?.text
    return ''
  }
  const what = sg => {
    const p = sg.payload || {}
    if (sg.kind === 'decision') return <><span className={'ex-pill c-' + p.category}>{t.cat[p.category]}</span> {p.reason}</>
    if (sg.kind === 'note') return p.text
    if (sg.kind === 'new_entry') return <><strong>{p.label}</strong>{p.today ? ' — ' + p.today : ''}{p.requirement ? ' · ' + p.requirement : ''}</>
    if (sg.kind === 'open_point') return <>{p.text}{p.owner ? ' · ' + p.owner : ''}{p.due ? ' · ' + p.due : ''}{p.blocking ? <span className="ex-state-bad"> · blocking</span> : null}</>
    if (sg.kind === 'resolve_point') return p.resolution
    if (sg.kind === 'cross') return <>{t.cross[p.topic]}: {p.text}</>
  }
  const pending = suggestions.filter(s => s.status === 'pending').length

  return (
    <div className="an-back" role="dialog" aria-modal="true" aria-labelledby="tp-h" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="an-box tp-box">
        <header className="an-head"><h2 id="tp-h">Workshop transcripts</h2><button className="an-x" onClick={onClose} disabled={busy} aria-label="Close">×</button></header>

        <form className="tp-upload" onSubmit={upload}>
          <label className="tp-file"><input type="file" accept=".txt,.vtt,.docx,.mp3,.m4a,.wav" onChange={e => setFile(e.target.files?.[0] || null)} disabled={busy} /><span>{file ? file.name : 'Choose a transcript or recording (TXT, VTT, DOCX, MP3, M4A, WAV — max. 20 MB)'}</span></label>
          {file && <>
            <div className="tp-row">
              <label>Workshop<input value={meta.title} onChange={e => setMeta({ ...meta, title: e.target.value })} placeholder="e.g. Fit-to-standard: technical objects" /></label>
              <label>Date<input type="date" value={meta.date} onChange={e => setMeta({ ...meta, date: e.target.value })} /></label>
              <label>Keep text for<select value={meta.days} onChange={e => setMeta({ ...meta, days: e.target.value })}><option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>180 days</option><option value="">Until I delete it</option></select></label>
            </div>
            <label className="an-check"><input type="checkbox" checked={meta.consent} onChange={e => setMeta({ ...meta, consent: e.target.checked })} /><span>{CONSENT}</span></label>
            <div className="an-row"><button className="an-btn an-primary" disabled={!meta.consent || busy}>Upload and read</button></div>
            <p className="an-muted">The file is deleted as soon as Wani has read it; only the text is kept for the period you chose.</p>
          </>}
        </form>
        {progress && <p className="tp-progress"><span className="ex-spin" /> {progress.message}{progress.found != null ? ` · ${progress.found} found` : ''}</p>}
        {error && <p className="an-error" role="alert">{error}</p>}

        {transcripts.length > 0 && <ul className="tp-list">{transcripts.map(tr => <li key={tr.id}>
          <span className="tp-t"><strong>{tr.meeting_title || tr.file_name || 'Transcript'}</strong><small>{[tr.meeting_date, tr.status === 'analysed' ? `${suggestions.filter(s => s.transcript_id === tr.id && s.status === 'pending').length} to review` : tr.status === 'failed' ? 'failed' + (tr.error ? ': ' + tr.error : '') : tr.status, tr.delete_after && 'text kept until ' + tr.delete_after].filter(Boolean).join(' · ')}</small></span>
          <span className="an-row">{(tr.status === 'failed' || tr.status === 'analysed' || tr.status === 'uploaded') && <button className="ex-link" disabled={busy} onClick={() => run(tr, tr.status === 'analysed')}>{tr.status === 'analysed' ? 'Read again' : 'Retry'}</button>}<button className="ex-link ex-quietlink" disabled={busy} onClick={() => remove(tr)}>Delete</button></span>
        </li>)}</ul>}

        {suggestions.length > 0 && <section className="tp-sugg">
          <div className="ex-switch ex-switch-sm" role="tablist"><button role="tab" aria-selected={show === 'pending'} onClick={() => setShow('pending')}>To review <span>{pending}</span></button><button role="tab" aria-selected={show === 'done'} onClick={() => setShow('done')}>Done <span>{suggestions.length - pending}</span></button></div>
          {list.length === 0 && <p className="an-muted">{show === 'pending' ? 'Nothing left to review.' : 'Nothing reviewed yet.'}</p>}
          {groups.map(g => <div key={g.o} className="tp-group"><h3>{title(g.o) || 'General'}</h3>
            <ul>{g.list.map(sg => <li key={sg.id} className={'tp-s' + (sg.status !== 'pending' ? ' is-' + sg.status : '')}>
              <p className="tp-kind">{KIND[sg.kind]}{target(sg) ? <> · <span>{target(sg)}</span></> : null}{sg.confidence !== 'high' && <em> · {sg.confidence}</em>}</p>
              <p className="tp-what">{what(sg)}</p>
              <blockquote>“{sg.quote}”</blockquote>
              {sg.status === 'pending' ? <div className="an-row"><button className="an-btn" onClick={() => reject(sg)}>Reject</button><button className="an-btn an-primary" onClick={() => accept(sg)}>Accept</button></div>
                : <p className="an-muted">{sg.status === 'accepted' ? 'Accepted' : 'Rejected'}</p>}
            </li>)}</ul>
          </div>)}
        </section>}
        {!transcripts.length && !file && <p className="an-muted">Upload the transcript of a fit-to-standard workshop. Wani proposes decisions, notes, new entries, open points, answers to open points and cross-area agreements — each with the quote it is based on. You accept or reject them one by one.</p>}
      </div>
    </div>
  )
}
