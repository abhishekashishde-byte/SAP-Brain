// Explore downloads: status report (Word), fit-to-standard document (Word) and the
// Explore workbook (Excel). Figures and registers come straight from the stored data;
// only the narrative text (summary, key points, area summaries) is written by Wani.
import { TXT, CATEGORIES, CROSS_TOPICS, RICEFW_LABEL, objectsFor } from './exploreData.js'

import { decided, needsDecision } from './exploreRules.js'

const s = v => String(v ?? '').trim()
const STEP = { requirement: 'Requirement', standard: 'Standard & design', fs: 'Functional spec', code: 'Code check', tests: 'Tests', done: 'Done' }

const L = {
  en: {
    status: 'Explore – Status report', wip: 'Work in progress', final: 'Final', design: 'Fit-to-Standard Document', workbook: 'Explore workbook',
    customer: 'Customer', project: 'Project', legacy: 'Legacy system', date: 'Date', version: 'Version', author: 'Author', audience: { client: 'Customer version', internal: 'Internal version' },
    overall: 'Overall status', on_track: 'On track', attention: 'Needs attention', at_risk: 'At risk', summary: 'Summary', progress: 'Progress by area', area: 'Area', open: 'Open', total: 'Total',
    keyPoints: 'Key points', risks: 'Risks and blockers', next: 'Next steps', blocking: 'Blocking and overdue open points', point: 'Open point', object: 'Object', owner: 'Owner', due: 'Due', state: 'Status',
    impossible: 'Not possible in SAP standard', reason: 'Reason', decision: 'Decision', build: 'Extensions to build (WRICEF)', entry: 'Requirement', type: 'Type', change: 'Change', step: 'Step', notStarted: 'not started',
    intro: 'Introduction', exec: 'Management summary', decisions: 'Decisions by area', topic: 'Topic', today: 'Today', inSap: 'In SAP', note: 'Note', sapStd: 'SAP standard', toDecide: 'Still to decide',
    cross: 'Cross-area topics', agree: 'To agree', with: 'With', apps: 'Apps and transactions', app: 'App / transaction', id: 'ID', role: 'Used by', openPoints: 'Open points', none: 'None.',
    needed: 'needed in SAP', suggestion: 'Suggestion', confidence: 'Confidence', source: 'Source', fromPrepare: 'Prepare', added: 'added in Explore', requirement: 'Requirement', check: 'Standard check',
    entries: 'Entries', decidedN: 'Decided', page: 'Page', of: 'of', waiting: 'waiting for customer', overdue: 'overdue', overview: 'Overview', fit: 'Fit-to-standard',
    statusPreliminary: 'Status of the fit-to-standard workshops. Figures are taken directly from the project data.',
  },
  de: {
    status: 'Explore – Statusbericht', wip: 'Zwischenstand', final: 'Abschluss', design: 'Fit-to-Standard-Dokument', workbook: 'Explore-Arbeitsmappe',
    customer: 'Kunde', project: 'Projekt', legacy: 'Altsystem', date: 'Datum', version: 'Version', author: 'Autor', audience: { client: 'Kundenversion', internal: 'Interne Version' },
    overall: 'Gesamtstatus', on_track: 'Im Plan', attention: 'Aufmerksamkeit erforderlich', at_risk: 'Gefährdet', summary: 'Zusammenfassung', progress: 'Fortschritt nach Bereich', area: 'Bereich', open: 'Offen', total: 'Gesamt',
    keyPoints: 'Wichtige Punkte', risks: 'Risiken und Blocker', next: 'Nächste Schritte', blocking: 'Blockierende und überfällige offene Punkte', point: 'Offener Punkt', object: 'Objekt', owner: 'Verantwortlich', due: 'Fällig', state: 'Status',
    impossible: 'Im SAP-Standard nicht möglich', reason: 'Grund', decision: 'Entscheidung', build: 'Zu entwickelnde Erweiterungen (WRICEF)', entry: 'Anforderung', type: 'Art', change: 'Change', step: 'Schritt', notStarted: 'nicht begonnen',
    intro: 'Einleitung', exec: 'Management Summary', decisions: 'Entscheidungen nach Bereich', topic: 'Thema', today: 'Heute', inSap: 'In SAP', note: 'Anmerkung', sapStd: 'SAP-Standard', toDecide: 'Noch zu entscheiden',
    cross: 'Bereichsübergreifende Themen', agree: 'Abzustimmen', with: 'Mit', apps: 'Apps und Transaktionen', app: 'App / Transaktion', id: 'ID', role: 'Genutzt von', openPoints: 'Offene Punkte', none: 'Keine.',
    needed: 'in SAP erforderlich', suggestion: 'Vorschlag', confidence: 'Sicherheit', source: 'Quelle', fromPrepare: 'Prepare', added: 'in Explore ergänzt', requirement: 'Anforderung', check: 'Standardprüfung',
    entries: 'Einträge', decidedN: 'Entschieden', page: 'Seite', of: 'von', waiting: 'wartet auf Kunde', overdue: 'überfällig', overview: 'Übersicht', fit: 'Fit-to-Standard',
    statusPreliminary: 'Stand der Fit-to-Standard-Workshops. Die Zahlen stammen direkt aus den Projektdaten.',
  },
}

// One model for all three downloads.
export function buildModel(data, language, audience) {
  const lang = language === 'de' ? 'de' : 'en'
  const t = L[lang], tx = TXT[lang]
  const internal = audience === 'internal'
  const { areas, objects } = objectsFor(lang, data.objects)
  const { project, points, cross, objects: objRows } = data
  const items = data.items.filter(needsDecision) // plain facts from Prepare are context, not decisions
  const changes = data.changes || []
  const obj = id => objects.find(o => o.id === id)
  const areaOf = id => areas.find(a => a.id === obj(id)?.area)?.title || ''
  const today = new Date().toISOString().slice(0, 10)
  const changeOf = i => changes.find(c => (c.explore_item_ids || []).includes(i.id))
  const cat = c => tx.cat[c] || ''

  const byArea = areas.map(a => {
    const its = items.filter(i => obj(i.object_id)?.area === a.id)
    const count = Object.fromEntries(CATEGORIES.map(c => [c, its.filter(i => decided(i) && i.decision === c).length]))
    return { id: a.id, title: a.title, items: its, count, open: its.filter(i => !decided(i)).length,
      objects: objects.filter(o => o.area === a.id).map(o => ({ id: o.id, title: o.title, std: objRows.find(r => r.object_id === o.id)?.ai?.standard || '', summary: objRows.find(r => r.object_id === o.id)?.ai?.summary || '', items: its.filter(i => i.object_id === o.id) })).filter(o => o.items.length) }
  }).filter(a => a.items.length)

  const live = points.filter(p => p.status !== 'resolved')
  const overdue = p => p.due_date && p.due_date < today
  const pointRow = p => ({ text: p.text, object: obj(p.object_id)?.title || (p.cross_topic ? tx.cross[p.cross_topic] : ''), owner: p.owner_name || '', due: p.due_date || '',
    state: [p.blocking ? 'blocking' : '', p.status === 'waiting' ? t.waiting : '', overdue(p) ? t.overdue : ''].filter(Boolean).join(', ') })
  const apps = objRows.flatMap(r => (r.apps?.list || []).map((a, i) => ({ ...a, object: obj(r.object_id)?.title || r.object_id, use: r.apps.use?.[i] })))
  const entryRow = i => ({
    area: areaOf(i.object_id), object: obj(i.object_id)?.title || i.object_id, topic: i.label,
    source: i.origin === 'standard' ? t.needed : i.origin === 'manual' ? t.added : t.fromPrepare,
    today: i.origin === 'standard' ? s(i.ai?.why) : s(i.today), requirement: s(i.requirement),
    decision: decided(i) ? cat(i.decision) : '', note: s(i.decision_note),
    standard: s(i.ai?.standard), comment: s(i.ai?.comment), check: i.ai?.check?.coverage ? ({ full: 'full', partial: 'partial', none: 'none' }[i.ai.check.coverage.level] || '') + (i.ai.check.coverage.summary ? ' — ' + i.ai.check.coverage.summary : '') : '',
    cross: (i.ai?.cross_areas || []).map(c => tx.cross[c]).join(', '),
    suggestion: i.ai?.category ? cat(i.ai.category) : '', confidence: i.ai?.confidence || '',
    impossible: i.ai?.impossible ? s(i.ai.impossible_reason) : '',
  })
  const crossTopics = CROSS_TOPICS.map(c => {
    const its = items.filter(i => (i.ai?.cross_areas || []).includes(c))
    const row = cross.find(r => r.topic === c)
    return { code: c, title: tx.cross[c], with: tx.crossWith[c], items: its.map(entryRow), agreements: row?.ai?.agreements || [], summary: row?.ai?.summary || '', note: row?.note || '',
      points: live.filter(p => p.cross_topic === c || (p.item_id && its.some(i => i.id === p.item_id))) }
  }).filter(x => x.items.length || x.points.length)
  const total = items.length, done = items.filter(decided).length
  return {
    lang, t, tx, internal, project, areas: byArea, total, done,
    count: Object.fromEntries(CATEGORIES.map(c => [c, items.filter(i => decided(i) && i.decision === c).length])),
    entries: items.map(entryRow),
    impossible: items.filter(i => i.ai?.impossible).map(entryRow),
    build: items.filter(i => decided(i) && i.decision === 'add').map(i => { const c = changeOf(i); return { ...entryRow(i), type: RICEFW_LABEL[c?.ricefw || i.ai?.ricefw || 'other'], change: c ? String(c.number) : '', step: c ? (STEP[c.step] || c.step) : t.notStarted } }),
    openPoints: live.map(pointRow), blocking: live.filter(p => p.blocking || overdue(p)).map(pointRow), resolved: points.length - live.length,
    cross: crossTopics, apps: apps.filter(a => internal ? a.use !== false : a.use === true),
  }
}

// Compact facts for the narrative (no full texts of every entry).
export function narrativeInput(m) {
  return {
    project: { title: m.project.title, customer: m.project.client_name, legacy_system: m.project.legacy_system },
    progress: { entries: m.total, decided: m.done, ...m.count },
    areas: m.areas.map(a => ({ area: a.title, decided: a.count, open: a.open,
      objects: a.objects.map(o => ({ object: o.title, sap_standard: o.std, summary: o.summary, decisions: o.items.filter(decided).slice(0, 25).map(i => `${i.label}: ${m.tx.cat[i.decision]}${s(i.decision_note) ? ' (' + s(i.decision_note).slice(0, 160) + ')' : ''}`) })) })),
    impossible: m.impossible.slice(0, 30).map(e => `${e.object} — ${e.topic}: ${e.impossible}`),
    blocking_open_points: m.blocking.slice(0, 30).map(p => `${p.text}${p.object ? ' (' + p.object + ')' : ''}${p.state ? ' [' + p.state + ']' : ''}`),
    open_points: m.openPoints.length, resolved_points: m.resolved,
    extensions: m.build.slice(0, 40).map(b => `${b.object} — ${b.topic} (${b.type}, ${b.change ? 'change ' + b.change + ' ' + b.step : 'not started'})`),
    cross_area: m.cross.map(c => ({ topic: c.title, entries: c.items.length, open_points: c.points.length, agreements: c.agreements.map(a => a.topic) })),
  }
}

const fname = (m, what, ext) => [(m.project.client_name || 'customer'), what, new Date().toISOString().slice(0, 10)].join('_').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 80) + '.' + ext
function save(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000) }

/* ---------------- Word ---------------- */

const GOLD = 'E3A03A', NAVY = '1F2A44', SLATE = '3E4F6B', GREY = 'D9D9D9', LIGHT = 'F2F2F2', LINE = 'A6A6A6', FONT = 'Arial'
const CONTENT = 9525

async function wordKit(m) {
  const d = await import('docx')
  const { Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, TableLayoutType, VerticalAlign } = d
  const run = (text, o = {}) => new TextRun({ text: s(text), font: FONT, size: 20, ...o })
  const para = (text, o = {}) => new Paragraph({ spacing: { after: 120, line: 276 }, ...o, children: [run(text, o.run)] })
  const paras = text => s(text).split(/\n+/).filter(Boolean).map(x => para(x))
  const bullets = list => (list || []).filter(x => s(x)).length ? list.filter(x => s(x)).map(x => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [run(x)] })) : [para(m.t.none, { run: { italics: true, color: '7F7F7F' } })]
  const h1 = (text, br = false) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: br, keepNext: true, spacing: { before: br ? 0 : 360, after: 160 }, children: [new TextRun({ text, font: FONT, bold: true, size: 32, color: GOLD })] })
  const h2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, keepLines: true, spacing: { before: 260, after: 100 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BFBFBF', space: 2 } }, children: [new TextRun({ text, font: FONT, bold: true, size: 24, color: NAVY })] })
  const small = (text, o = {}) => para(text, { run: { size: 17, color: '595959', ...o } })
  const thin = { style: BorderStyle.SINGLE, size: 4, color: LINE }
  const cols = (widths) => { const tot = widths.reduce((a, b) => a + b, 0); return widths.map(x => Math.floor(x / tot * CONTENT)) }
  const cell = (text, w, o = {}) => new TableCell({ width: { size: w, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 }, verticalAlign: VerticalAlign.TOP, ...o,
    children: s(text).split('\n').map(line => new Paragraph({ children: [run(line, { size: 17, ...(o.run || {}) })] })) })
  const grid = (head, rows, widths) => {
    if (!rows.length) return para(m.t.none, { run: { italics: true, color: '7F7F7F' } })
    const c = cols(widths || head.map(() => 1))
    return new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: c, layout: TableLayoutType.FIXED,
      borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
      rows: [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, c[i], { shading: { type: ShadingType.CLEAR, fill: GREY, color: 'auto' }, run: { bold: true } })) }),
        ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, c[i])) }))] })
  }
  const gap = () => new Paragraph({ spacing: { after: 120 }, children: [] })
  return { d, run, para, paras, bullets, h1, h2, small, grid, gap, cols, cell, thin }
}

function cover(k, m, title, sub) {
  const { d, run } = k
  const { Paragraph, TextRun, BorderStyle, Table, TableRow, TableCell, WidthType, TableLayoutType, PageBreak } = d
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const rows = [[m.t.customer, m.project.client_name], [m.t.project, m.project.title], [m.t.legacy, m.project.legacy_system], [m.t.date, new Date().toLocaleDateString(m.lang === 'de' ? 'de-DE' : 'en-GB')], [m.t.version, m.t.audience[m.internal ? 'internal' : 'client']]].filter(r => s(r[1]))
  const c = k.cols([1.3, 4])
  return [
    new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 36, color: GOLD, space: 1 } }, spacing: { after: 600 }, children: [] }),
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: title, font: 'Arial', bold: true, size: 60, color: GOLD })] }),
    new Paragraph({ spacing: { after: 900 }, children: [new TextRun({ text: sub, font: FONT, bold: true, size: 28, color: GOLD })] }),
    new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: c, layout: TableLayoutType.FIXED,
      borders: { top: none, bottom: { style: BorderStyle.SINGLE, size: 4, color: GREY }, left: none, right: none, insideVertical: none, insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: GREY } },
      rows: rows.map(([l, v]) => new TableRow({ children: [
        new TableCell({ width: { size: c[0], type: WidthType.DXA }, margins: { top: 110, bottom: 110 }, children: [new Paragraph({ children: [run(l, { size: 17, color: '7F7F7F' })] })] }),
        new TableCell({ width: { size: c[1], type: WidthType.DXA }, margins: { top: 110, bottom: 110 }, children: [new Paragraph({ children: [run(v, { size: 21, bold: true, color: NAVY })] })] })] })) }),
    new Paragraph({ children: [new PageBreak()] }),
  ]
}

async function packDoc(k, m, children, title) {
  const { Document, Packer, Paragraph, TextRun, Header, Footer, AlignmentType, PageNumber } = k.d
  const doc = new Document({
    creator: s(m.project.client_name), title,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    sections: [{
      properties: { page: { margin: { top: 1134, bottom: 1134, left: 1191, right: 1191 } }, titlePage: true },
      headers: { default: new Header({ children: [new Paragraph({ children: [k.run(s(m.project.client_name) + ' · ' + title, { size: 16, color: '8C8C8C' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: m.t.page + ' ', font: FONT, size: 16, color: '8C8C8C' }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16, color: '8C8C8C' }), new TextRun({ text: ' ' + m.t.of + ' ', font: FONT, size: 16, color: '8C8C8C' }), new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 16, color: '8C8C8C' })] })] }) },
      children,
    }],
  })
  return Packer.toBlob(doc)
}

export async function downloadStatus(m, narrative, final) {
  const k = await wordKit(m)
  const { t } = m, n = narrative || {}
  const head = [t.area, ...CATEGORIES.map(c => m.tx.cat[c]), t.open, t.total]
  const rows = m.areas.map(a => [a.title, ...CATEGORIES.map(c => String(a.count[c] || '')), String(a.open || ''), String(a.items.length)])
  rows.push([t.total, ...CATEGORIES.map(c => String(m.count[c])), String(m.total - m.done), String(m.total)])
  const children = [
    ...cover(k, m, t.status, final ? t.final : t.wip),
    k.h1(t.summary),
    k.para(`${t.overall}: ${t[n.overall] || t.attention}`, { run: { bold: true, color: n.overall === 'on_track' ? '2E7D32' : n.overall === 'at_risk' ? 'C62828' : 'B26A00' } }),
    ...k.paras(n.summary), k.small(t.statusPreliminary),
    k.h2(t.progress), k.grid(head, rows, [3, 1, 1, 1, 1, 1, 1]),
    k.h2(t.keyPoints), ...k.bullets(n.key_points),
    k.h2(t.blocking), k.grid([t.point, t.object, t.owner, t.due, t.state], m.blocking.map(p => [p.text, p.object, p.owner, p.due, p.state]), [4, 2, 1.5, 1.2, 1.5]),
    k.h2(t.impossible), k.grid([t.object, t.topic, t.reason, t.decision], m.impossible.map(e => [e.object, e.topic, e.impossible, e.decision || '–']), [1.6, 2, 4, 1.2]),
    k.h2(t.build), k.grid([t.object, t.entry, t.type, t.change, t.step], m.build.map(b => [b.object, b.topic, b.type, b.change || '–', b.step]), [1.6, 3, 1.6, 1.1, 1.5]),
    k.h2(t.risks), ...k.bullets(n.risks),
    k.h2(t.next), ...k.bullets(n.next_steps),
  ]
  save(await packDoc(k, m, children, t.status), fname(m, m.lang === 'de' ? 'Explore_Statusbericht' : 'Explore_Status_report', 'docx'))
}

export async function downloadDesign(m, narrative) {
  const k = await wordKit(m)
  const { t } = m, n = narrative || {}
  const areaText = a => n.areas?.[a.title] || ''
  const children = [...cover(k, m, t.design, m.t.fit + ' · SAP S/4HANA Plant Maintenance')]
  children.push(k.h1(t.intro), ...k.paras(n.introduction), k.h2(t.exec), ...k.paras(n.executive_summary))
  children.push(k.h2(t.decisions), k.grid([t.area, ...CATEGORIES.map(c => m.tx.cat[c]), t.toDecide], m.areas.map(a => [a.title, ...CATEGORIES.map(c => String(a.count[c] || '')), String(a.open || '')]), [3, 1, 1, 1, 1, 1.3]))
  for (const a of m.areas) {
    children.push(k.h1(a.title, a === m.areas[0]))
    if (areaText(a)) children.push(...k.paras(areaText(a)))
    for (const o of a.objects) {
      children.push(k.h2(o.title))
      if (o.std) children.push(k.small(`${t.sapStd}: ${o.std}`))
      const done = o.items.filter(decided), todo = o.items.filter(i => !decided(i))
      if (done.length) children.push(k.grid([t.topic, t.today, t.decision, t.inSap], done.map(i => [i.label + (i.origin === 'standard' ? ` (${t.needed})` : ''), i.origin === 'standard' ? s(i.ai?.why) : s(i.today), m.tx.cat[i.decision] + (s(i.decision_note) ? '\n' + s(i.decision_note) : ''), [s(i.ai?.standard), m.internal ? s(i.ai?.comment) : ''].filter(Boolean).join('\n')]), [2.2, 3, 1.6, 3]))
      if (todo.length) { children.push(k.para(t.toDecide, { run: { bold: true, size: 18, color: SLATE }, spacing: { before: 160, after: 60 } }), ...k.bullets(todo.map(i => i.label + (m.internal && i.ai?.category ? ` — ${t.suggestion}: ${m.tx.cat[i.ai.category]}` : '')))) }
    }
  }
  children.push(k.h1(t.build, true), k.grid([t.object, t.entry, t.type, t.note, t.change], m.build.map(b => [b.object, b.topic, b.type, b.note, b.change ? b.change + ' · ' + b.step : '–']), [1.6, 2.4, 1.5, 3, 1.4]))
  children.push(k.h1(t.cross), ...(m.cross.length ? m.cross.flatMap(c => [k.h2(`${c.title} (${c.with})`), ...(c.summary ? k.paras(c.summary) : []), ...(c.agreements.length ? [k.grid([t.agree, t.with], c.agreements.map(g => [g.topic + (g.why ? '\n' + g.why : ''), g.with]), [5, 1.5])] : []), ...k.bullets(c.items.map(i => `${i.object} — ${i.topic}`))]) : [k.para(t.none)]))
  if (m.apps.length) children.push(k.h1(t.apps), k.grid([t.app, t.id, t.object, t.role], m.apps.map(a => [a.name + (a.purpose ? '\n' + a.purpose : ''), [a.app_id, a.tcode].filter(Boolean).join(' / '), a.object, a.role]), [4, 1.3, 2, 1.6]))
  children.push(k.h1(t.openPoints), k.grid([t.point, t.object, t.owner, t.due, t.state], m.openPoints.map(p => [p.text, p.object, p.owner, p.due, p.state]), [4, 2, 1.5, 1.2, 1.5]))
  children.push(k.h1(t.next), ...k.bullets(n.next_steps))
  save(await packDoc(k, m, children, t.design), fname(m, m.lang === 'de' ? 'Fit-to-Standard' : 'Fit-to-Standard', 'docx'))
}

/* ---------------- Excel ---------------- */

export async function downloadExcel(m) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const { t } = m
  const NAVYF = 'FF1F2A44', BAND = 'FFE7E6E6', LINEF = 'FFD9D9D9'
  const thin = { style: 'thin', color: { argb: LINEF } }
  const sheet = (name, cols) => {
    const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
    ws.columns = cols.map(([header, width]) => ({ header, width }))
    const h = ws.getRow(1); h.height = 22
    h.eachCell(c => { c.font = { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVYF } }; c.alignment = { vertical: 'middle', wrapText: true } })
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }
    return ws
  }
  const add = (ws, values, o = {}) => {
    const r = ws.addRow(values.map(v => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') : v))
    let lines = 1
    r.eachCell({ includeEmpty: true }, (c, i) => {
      c.font = { name: 'Arial', size: 10, ...(o.bold ? { bold: true } : {}) }; c.alignment = { vertical: 'top', wrapText: true }; c.border = { top: thin, bottom: thin, left: thin, right: thin }
      if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } }
      const w = ws.getColumn(i).width || 12
      lines = Math.max(lines, String(c.value ?? '').split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / (w * 1.15))), 0))
    })
    r.height = Math.min(400, Math.max(16, lines * 13.5 + 4))
    return r
  }

  const ov = sheet(t.overview, [[t.area, 32], ...CATEGORIES.map(c => [m.tx.cat[c], 11]), [t.open, 11], [t.total, 11]])
  for (const a of m.areas) add(ov, [a.title, ...CATEGORIES.map(c => a.count[c]), a.open, a.items.length])
  add(ov, [t.total, ...CATEGORIES.map(c => m.count[c]), m.total - m.done, m.total], { bold: true, fill: BAND })

  const cols = [[t.area, 22], [t.object, 22], [t.topic, 30], [t.source, 14], [t.today, 44], [t.requirement, 30], [t.decision, 12], [t.note, 30], [t.sapStd, 34], [t.check, 34], [m.lang === 'de' ? 'Bereichsübergreifend' : 'Cross-area', 22],
    ...(m.internal ? [[t.suggestion, 12], [t.confidence, 11], [m.lang === 'de' ? 'Kommentar' : 'Comment', 40], [t.impossible, 34]] : [])]
  const fit = sheet(t.fit, cols)
  for (const e of m.entries) add(fit, [e.area, e.object, e.topic, e.source, e.today, e.requirement, e.decision, e.note, e.standard, e.check, e.cross, ...(m.internal ? [e.suggestion, e.confidence, e.comment, e.impossible] : [])], e.impossible ? { fill: 'FFFDECEA' } : {})

  const op = sheet(t.openPoints, [[t.point, 60], [t.object, 26], [t.owner, 18], [t.due, 12], [t.state, 26]])
  for (const p of m.openPoints) add(op, [p.text, p.object, p.owner, p.due, p.state], p.state.includes('blocking') ? { fill: 'FFFDECEA' } : {})

  const bd = sheet('WRICEF', [[t.object, 24], [t.entry, 34], [t.type, 20], [t.note, 44], [t.change, 12], [t.step, 18]])
  for (const b of m.build) add(bd, [b.object, b.topic, b.type, b.note, b.change, b.step])

  if (m.impossible.length) { const im = sheet(t.impossible, [[t.object, 24], [t.topic, 32], [t.reason, 60], [t.decision, 14]]); for (const e of m.impossible) add(im, [e.object, e.topic, e.impossible, e.decision]) }
  if (m.cross.length) {
    const cr = sheet(t.cross, [[m.lang === 'de' ? 'Thema' : 'Topic', 28], [t.with, 12], [t.entries, 50], [t.agree, 50], [t.openPoints, 40]])
    for (const c of m.cross) add(cr, [c.title, c.with, c.items.map(i => i.topic).join('\n'), c.agreements.map(g => g.topic + (g.with ? ' (' + g.with + ')' : '')).join('\n'), c.points.map(p => p.text).join('\n')])
  }
  if (m.apps.length) { const ap = sheet(t.apps, [[t.app, 36], [t.id, 14], [t.object, 24], [t.role, 18], [m.lang === 'de' ? 'Zweck' : 'Purpose', 50]]); for (const a of m.apps) add(ap, [a.name, [a.app_id, a.tcode].filter(Boolean).join(' / '), a.object, a.role, a.purpose]) }

  const buf = await wb.xlsx.writeBuffer()
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname(m, m.lang === 'de' ? 'Explore_Arbeitsmappe' : 'Explore_workbook', 'xlsx'))
}
