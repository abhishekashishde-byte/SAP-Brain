import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { pathOf } from './exploreMap.js'
import './ExploreMap.css'

// The Explore map. Every node has a fixed slot worked out from the tree, so a change of
// focus only moves nodes between known positions (CSS transitions on transform); nothing
// is laid out at runtime by a physics engine, so nothing can overlap or drift.
// Hidden nodes stay in the DOM, folded into their nearest visible ancestor, which is what
// makes opening a stage look like it fans out of its parent.

const L = {
  overview: 'Overview', checking: 'Wani is checking…', failed: 'Check stopped — open it to retry',
  queued: "Waiting for Wani's check", notDiscussed: 'Not discussed in Prepare', added: 'Added by you',
  nothing: 'Nothing to decide', notYet: 'Not checked yet', add: 'Add object', placeholder: 'Name, e.g. External refurbishment',
}
const progress = s => s.n ? `${s.d} of ${s.n} decided${s.att ? ` · ${s.att} ${s.att === 1 ? 'needs' : 'need'} you` : ''}` : ''

function layout(nodes, F, W, phone, canAdd) {
  const stages = nodes.filter(n => !n.parent)
  const kids = id => nodes.filter(n => n.parent === id)
  const home = {}, pos = {}
  stages.forEach((s, i) => { home[s.id] = phone ? { x: 44, y: 64 + i * 124, r: 30, m: 'right', big: 1 } : { x: W * (.18 + .32 * i), y: 190, r: 46, m: 'below', big: 1 } })
  let add = null, H
  if (!F) { Object.assign(pos, home); H = phone ? 64 + (stages.length - 1) * 124 + 84 : 420 }
  else {
    const path = pathOf(nodes, F), par = path.length > 1 ? path[path.length - 2] : null, ch = kids(F), k = ch.length + (canAdd ? 1 : 0)
    if (phone) {
      const ay = par ? 112 : 56, gap = 60
      pos[F] = { x: 40, y: ay, r: 22, m: 'right' }
      if (par) pos[par.id] = { x: 26, y: 40, r: 10, m: 'right', back: 1 }
      ch.forEach((c, i) => { pos[c.id] = { x: 84, y: ay + 66 + i * gap, r: 12, m: 'right' } })
      if (canAdd) add = { x: 84, y: ay + 66 + (k - 1) * gap, r: 12, m: 'right' }
      H = ay + 66 + (k - 1) * gap + 56
    } else {
      H = Math.max(440, Math.max(k, 1) * 52 + 110)
      const ay = H / 2 + (par ? 20 : 0), ax = Math.max(110, W * .15), gap = Math.min(64, (H - 70) / k), fx = ax + Math.min(W * .33, 320), m = (k - 1) / 2
      const slot = i => { const d = m ? (i - m) / m : 0; return { x: fx - 60 * d * d, y: ay + (i - m) * gap, r: 15, m: 'right' } }
      pos[F] = { x: ax, y: ay, r: 34, m: 'below' }
      if (par) pos[par.id] = { x: ax, y: ay - 128, r: 14, m: 'right', back: 1 }
      ch.forEach((c, i) => { pos[c.id] = slot(i) })
      if (canAdd) add = slot(k - 1)
    }
  }
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]))
  for (const n of nodes) {
    if (pos[n.id]) continue
    let p = n.parent
    while (p && !pos[p]) p = byId[p]?.parent
    if (p) pos[n.id] = { ...pos[p], r: 4, h: 1, big: 0, back: 0 }
    else { const root = n.id.split('/')[0]; pos[n.id] = { ...home[root], r: n.parent ? 4 : 8, h: 1, big: 0 } }
  }
  return { pos, add, H }
}

function wires(nodes, F, pos, add, phone) {
  const out = []
  if (!F) {
    const s = nodes.filter(n => !n.parent).map(n => pos[n.id])
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i], b = s[i + 1]
      out.push({ d: phone ? `M${a.x} ${a.y + a.r + 8}L${b.x} ${b.y - b.r - 8}` : `M${a.x + a.r + 16} ${a.y}L${b.x - b.r - 16} ${b.y}`, cls: 'is-arrow' })
    }
    return out
  }
  const f = pos[F], parent = nodes.find(n => n.id === F)?.parent
  if (parent) { const p = pos[parent]; out.push({ d: phone ? `M${p.x} ${p.y + p.r + 4}L${p.x} ${f.y - f.r - 6}` : `M${p.x} ${p.y + p.r + 4}L${f.x} ${f.y - f.r - 4}` }) }
  const targets = nodes.filter(n => n.parent === F).map(n => pos[n.id])
  if (add) targets.push({ ...add, ad: 1 })
  for (const c of targets) {
    const x1 = c.x - c.r - 4
    const d = phone ? `M${f.x} ${f.y + f.r + 4}L${f.x} ${c.y - 10}Q${f.x} ${c.y} ${f.x + 10} ${c.y}L${x1} ${c.y}`
      : (() => { const x0 = f.x + f.r + 4, mx = (x0 + x1) / 2; return `M${x0} ${f.y}C${mx} ${f.y} ${mx} ${c.y} ${x1} ${c.y}` })()
    out.push({ d, cls: c.ad ? 'is-add' : '' })
  }
  return out
}

const LEGEND = [['g', 'Decided'], ['b', 'Wani suggested'], ['r', 'Nothing yet'], ['att', 'Needs your attention'], ['dash', 'Not discussed in Prepare']]

// The ring is the status: green = finalized, blue = Wani has suggested, red = nothing yet,
// each as its share of the object's entries. s: { n, d, s } (d green, s blue, rest red);
// with n = 0 the ring is all red while nothing is there yet (empty) and neutral otherwise.
const C = 239
function segments(st) {
  const n = st.n || 0
  if (!n) return st.empty ? [['r', C, 0]] : []
  const g = Math.min(st.d || 0, n), b = Math.min(st.s || 0, n - g), r = n - g - b
  const parts = [['g', g], ['b', b], ['r', r]].filter(x => x[1] > 0)
  const gap = parts.length > 1 ? 3 : 0
  let at = 0
  return parts.map(([k, v]) => { const len = Math.max(v / n * C - gap, 1.5), seg = [k, len, at]; at += v / n * C; return seg })
}
const Ring = ({ st }) => {
  const segs = Object.fromEntries(segments(st).map(([k, len, at]) => [k, [len, at]]))
  return ['g', 'b', 'r'].map(k => <circle key={k} className={'xm-seg xm-seg-' + k} cx="44" cy="44" r="38" strokeDasharray={`${segs[k]?.[0] || 0} ${C}`} strokeDashoffset={-(segs[k]?.[1] || 0)} style={{ opacity: segs[k] ? 1 : 0 }} />)
}
const Bar = ({ st }) => { const n = st.n || 0; const w = v => (n ? v / n * 100 : 0) + '%'; const g = Math.min(st.d || 0, n), b = Math.min(st.s || 0, n - g)
  return <span className="xm-mini" aria-hidden="true">{n ? <><i className="g" style={{ width: w(g) }} /><i className="b" style={{ width: w(b) }} /><i className="r" style={{ width: w(n - g - b) }} /></> : st.empty ? <i className="r" style={{ width: '100%' }} /> : null}</span> }

const vars = P => { const k = P.r / 44; return { '--x': P.x + 'px', '--y': P.y + 'px', '--k': k, '--r': P.r, '--sw': (3 / Math.max(k, .15)).toFixed(2) } }

// Used by Explore (decisions) and Prepare (answers). stat(objectId) gives { n, d, att } and may
// override the line under a node (sub), the dashed ring (dashed) and the finished look (done);
// summary(objectIds) does the same for a stage or group. Without onAdd there is no "+".
// On by default (Prepare and Explore). depth: nodes as raised discs with shadows, levels you are not in recede. zoom: opening a
// stage moves "into" it (the map scales from the new focus; the dot grid moves less, for parallax).
export default function ExploreMap({ nodes, stat, summary, focus, onFocus, onOpen, onAdd, legend = LEGEND, depth = true, zoom = true }) {
  const canAdd = !!onAdd
  const box = useRef(null)
  const [W, setW] = useState(0)
  useLayoutEffect(() => {
    const el = box.current, ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el); setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const phone = W > 0 && W < 600
  const F = focus && nodes.some(n => n.id === focus && n.kind !== 'obj') ? focus : null
  const { pos, add, H } = useMemo(() => layout(nodes, F, W || 960, phone, canAdd), [nodes, F, W, phone, canAdd])

  // Progress of a stage or group: every object below it once, even if it sits in two places.
  const agg = id => {
    const ids = [...new Set(nodes.filter(n => n.kind === 'obj' && n.id.startsWith(id + '/')).map(n => n.objectId))]
    if (summary) return summary(ids)
    // An object with nothing yet (no entries) counts as one red share, so it still shows on the stage.
    return ids.map(stat).reduce((a, s) => ({ n: a.n + (s.n || (s.empty ? 1 : 0)), items: a.items + s.n, d: a.d + s.d, s: a.s + (s.s || 0), att: a.att + s.att, busy: a.busy || s.busy }), { n: 0, items: 0, d: 0, s: 0, att: 0, busy: false })
  }

  // Lines fade out while nodes move and come back once they have settled.
  const sig = JSON.stringify(pos) + JSON.stringify(add)
  const [lines, setLines] = useState([])
  const [linesOff, setLinesOff] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    const next = wires(nodes, F, pos, add, phone)
    if (first.current) { first.current = false; setLines(next); return }
    setLinesOff(true)
    const t = setTimeout(() => { setLines(next); setLinesOff(false) }, 290)
    return () => clearTimeout(t)
  }, [sig])

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [fresh, setFresh] = useState(null)
  const [addErr, setAddErr] = useState('')
  useEffect(() => { setAdding(false); setName(''); setAddErr('') }, [F])
  const submitAdd = async e => {
    e.preventDefault()
    if (!name.trim()) return
    try { const id = await onAdd(F, name.trim()); setAdding(false); setName(''); setFresh(id); setTimeout(() => setFresh(null), 2000) }
    catch (err) { setAddErr(err.message) }
  }

  useEffect(() => {
    const k = e => {
      if (e.key !== 'Escape' || !F || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('[role=dialog]')) return
      onFocus(nodes.find(n => n.id === F)?.parent || null)
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [F, nodes])

  const stages = nodes.filter(n => !n.parent)
  const root = F ? F.split('/')[0] : null

  const stage = useRef(null), grid = useRef(null), prevF = useRef(F)
  useLayoutEffect(() => {
    const was = prevF.current; prevF.current = F
    if (!zoom || was === F || !stage.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const lvl = id => id ? id.split('/').length : 0, inward = lvl(F) > lvl(was)
    const o = (inward ? pos[F] : was && pos[was.split('/')[0]]) || { x: (W || 960) / 2, y: H / 2 }
    const opt = { duration: 340, easing: 'cubic-bezier(.2,.75,.2,1)' }
    stage.current.style.transformOrigin = `${o.x}px ${o.y}px`
    stage.current.animate([{ transform: `scale(${inward ? .9 : 1.1})`, opacity: .4, filter: 'blur(2px)' }, { transform: 'scale(1)', opacity: 1, filter: 'blur(0)' }], opt)
    grid.current?.animate([{ transform: `scale(${inward ? .96 : 1.04})` }, { transform: 'scale(1)' }], opt)
  }, [F])

  return (
    <div className={'xm-wrap' + (depth ? ' xm-depth' : '')}>
      <nav className="xm-path" aria-label="Map">
        <button className={'xm-chip' + (F ? '' : ' is-on')} onClick={() => onFocus(null)}>{L.overview}</button>
        {stages.map(s => { const a = agg(s.id); return (
          <button key={s.id} className={'xm-chip' + (root === s.id ? ' is-on' : '')} onClick={() => onFocus(s.id)}>
            <span>{s.title}</span><Bar st={a} />{a.att > 0 && <b title="Need your attention">{a.att}</b>}
          </button>) })}
      </nav>
      <div className="xm" ref={box} style={{ height: H }}>
        {depth && <div className="xm-grid" ref={grid} aria-hidden="true" />}
        <div className="xm-stage" ref={stage}>
        <svg className={'xm-w' + (linesOff ? ' is-off' : '')} aria-hidden="true">
          <defs><marker id="xm-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor" /></marker></defs>
          {lines.map((l, i) => <path key={i} d={l.d} className={l.cls} markerEnd={l.cls === 'is-arrow' ? 'url(#xm-ar)' : undefined} />)}
        </svg>
        {nodes.map(n => {
          const P = pos[n.id], obj = n.kind === 'obj'
          const s = obj ? stat(n.objectId) : agg(n.id)
          const sub = s.sub !== undefined ? s.sub : obj
            ? (s.busy ? L.checking : s.failed ? L.failed : !s.checked ? (n.custom ? L.added : s.discussed ? L.queued : L.notDiscussed) : s.n ? progress(s) : L.nothing)
            : ((s.items ?? s.n) ? progress({ ...s, n: s.items ?? s.n }) : s.busy ? L.checking : L.notYet)
          const dashed = s.dashed !== undefined ? s.dashed : obj && !s.checked && !s.busy && !s.discussed
          const cls = ['xm-n', P.h && 'is-hid', P.big && 'is-big', P.back && 'is-back', dashed && 'is-dash', s.busy && 'is-busy', obj && s.failed && 'is-bad', fresh === n.objectId && 'is-fresh', n.id === F && 'is-anchor'].filter(Boolean).join(' ')
          return (
            <button key={n.id} className={cls} data-m={P.m || 'right'} style={vars(P)} tabIndex={P.h ? -1 : 0} aria-hidden={P.h ? true : undefined}
              aria-label={`${n.title}${sub ? ', ' + sub : ''}`} onClick={() => obj ? onOpen(n) : n.id !== F && onFocus(n.id)}>
              <span className="xm-ring"><svg viewBox="0 0 88 88"><circle className="xm-trk" cx="44" cy="44" r="38" /><Ring st={s} />{obj && s.att > 0 && <circle className="xm-dot" cx="44" cy="44" r="12" />}</svg></span>
              {!obj && s.att > 0 && P.r >= 20 && <b className="xm-cnt">{s.att}</b>}
              <span className="xm-lb"><span className="xm-t">{n.title}</span>{sub && <span className="xm-s">{sub}</span>}</span>
            </button>
          )
        })}
        {add && (
          <div className="xm-n xm-add" data-m="right" style={vars(add)}>
            <span className="xm-ring"><svg viewBox="0 0 88 88"><circle className="xm-trk" cx="44" cy="44" r="38" /></svg><span className="xm-plus" aria-hidden="true">+</span>
              {!adding && <button className="xm-addbtn" aria-label={L.add} onClick={() => setAdding(true)} />}</span>
            <span className="xm-lb">
              {adding
                ? <form onSubmit={submitAdd}><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={L.placeholder} aria-label="Name of the new object" maxLength={120}
                    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); setName('') } }} onBlur={() => !name.trim() && setAdding(false)} />{addErr && <small className="xm-err">{addErr}</small>}</form>
                : <button className="xm-t xm-addlabel" onClick={() => setAdding(true)}>{L.add}</button>}
            </span>
          </div>
        )}
        </div>
      </div>
      <p className="xm-key">{legend.map(([k, text]) => <span key={k}><i className={'xm-k-' + k} />{text}</span>)}</p>
    </div>
  )
}
