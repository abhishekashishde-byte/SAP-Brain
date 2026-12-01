// Structured workshop workbook (.xlsx). Wani's AI groups what was captured into
// business topics per object; this file lays it out as a readable Excel workbook:
// overview, findings by object, one consolidated list of open points, processes,
// systems/interfaces, legacy fields, stakeholders (and fit-gap for internal use).
import ExcelJS from 'exceljs'

const NAVY = 'FF1F2A44', SLATE = 'FF3E4F6B', GOLD = 'FFE3A03A', BAND = 'FFE7E6E6', TODAY = 'FFF2F2F2', LINE = 'FFD9D9D9', MUTED = 'FF595959'

const T = {
  en: {
    overview: 'Overview', findings: 'Findings by object', open: 'Open points', processes: 'Processes & jobs', systems: 'Systems & interfaces',
    legacy: 'Legacy fields', people: 'Stakeholders', gaps: 'Fit-gap', raid: 'Risks & assumptions',
    title: 'Discovery workshop results', customer: 'Customer', project: 'Project', dates: 'Workshop date(s)', consultant: 'Consultant', legacySys: 'Legacy system',
    module: 'SAP module', audienceL: 'Prepared for', client: 'Customer', internal: 'Internal project team', created: 'Created',
    summary: 'Management summary', keyFindings: 'Key findings', nextSteps: 'Next steps', areasT: 'Areas covered',
    area: 'Area', objects: 'Objects', areaSummary: 'Summary', openCount: 'Open points',
    topic: 'Topic', today: 'How it works today', requirement: 'Requirement', toClarify: 'To clarify',
    no: 'No.', object: 'Object / process', point: 'Open point', type: 'Type', owner: 'Owner', due: 'Due', status: 'Status',
    tQuestion: 'Question', tProcess: 'Process', tAction: 'Action', tRequest: 'Information request', tParked: 'Parked topic',
    process: 'Process / job', howRuns: 'How it runs today', frequency: 'Frequency', window: 'Run window', responsible: 'Responsible',
    applies: 'Applies today', clarify: 'To clarify', openS: 'Open', done: 'Done',
    legacySystems: 'Legacy systems', name: 'Name', sysType: 'Type', version: 'Version', notes: 'Notes',
    interfaces: 'Interfaces', partner: 'Partner system', direction: 'Direction', data: 'Data', technology: 'Technology',
    forms: 'Forms & reports', kind: 'Kind', usedBy: 'Used by', todayIn: 'Today in',
    sourceSystem: 'Source system', sourceField: 'Source field', meaning: 'Meaning', usedToday: 'Used today', sapHandling: 'SAP handling', sapTarget: 'SAP target',
    organisation: 'Organisation', role: 'Function / role', projectRole: 'Project role', responsibleFor: 'Responsible for', present: 'Present', yes: 'Yes', no2: 'No',
    gapId: 'Gap', gapTitle: 'Title', description: 'Description', gapType: 'Gap type', size: 'Size', priority: 'Priority', solution: 'Solution idea',
    probability: 'Probability', impact: 'Impact', mitigation: 'Mitigation',
    failed: 'This area could not be structured automatically — please try again.',
    footer: 'Preliminary — current situation from the discovery phase, no target solution.',
  },
  de: {
    overview: 'Übersicht', findings: 'Ergebnisse je Objekt', open: 'Offene Punkte', processes: 'Prozesse & Jobs', systems: 'Systeme & Schnittstellen',
    legacy: 'Altdatenfelder', people: 'Beteiligte', gaps: 'Fit-Gap', raid: 'Risiken & Annahmen',
    title: 'Ergebnisse der Discovery-Workshops', customer: 'Kunde', project: 'Projekt', dates: 'Workshop-Termin(e)', consultant: 'Berater', legacySys: 'Altsystem',
    module: 'SAP-Modul', audienceL: 'Erstellt für', client: 'Kunde', internal: 'Internes Projektteam', created: 'Erstellt am',
    summary: 'Management Summary', keyFindings: 'Wichtigste Erkenntnisse', nextSteps: 'Nächste Schritte', areasT: 'Behandelte Bereiche',
    area: 'Bereich', objects: 'Objekte', areaSummary: 'Zusammenfassung', openCount: 'Offene Punkte',
    topic: 'Thema', today: 'Wie es heute läuft', requirement: 'Anforderung', toClarify: 'Zu klären',
    no: 'Nr.', object: 'Objekt / Prozess', point: 'Offener Punkt', type: 'Art', owner: 'Verantwortlich', due: 'Fällig', status: 'Status',
    tQuestion: 'Klärungsfrage', tProcess: 'Prozess', tAction: 'Aufgabe', tRequest: 'Informationsanfrage', tParked: 'Geparktes Thema',
    process: 'Prozess / Job', howRuns: 'Wie es heute läuft', frequency: 'Häufigkeit', window: 'Zeitfenster', responsible: 'Verantwortlich',
    applies: 'Gilt heute', clarify: 'Zu klären', openS: 'Offen', done: 'Erledigt',
    legacySystems: 'Altsysteme', name: 'Name', sysType: 'Art', version: 'Version', notes: 'Anmerkungen',
    interfaces: 'Schnittstellen', partner: 'Partnersystem', direction: 'Richtung', data: 'Daten', technology: 'Technologie',
    forms: 'Formulare & Berichte', kind: 'Art', usedBy: 'Genutzt von', todayIn: 'Heute in',
    sourceSystem: 'Quellsystem', sourceField: 'Quellfeld', meaning: 'Bedeutung', usedToday: 'Heute genutzt', sapHandling: 'Behandlung in SAP', sapTarget: 'SAP-Ziel',
    organisation: 'Organisation', role: 'Funktion / Rolle', projectRole: 'Projektrolle', responsibleFor: 'Zuständig für', present: 'Anwesend', yes: 'Ja', no2: 'Nein',
    gapId: 'Gap', gapTitle: 'Titel', description: 'Beschreibung', gapType: 'Gap-Typ', size: 'Größe', priority: 'Priorität', solution: 'Lösungsidee',
    probability: 'Wahrscheinlichkeit', impact: 'Auswirkung', mitigation: 'Maßnahme',
    failed: 'Dieser Bereich konnte nicht automatisch strukturiert werden – bitte erneut versuchen.',
    footer: 'Vorläufig – Ist-Situation aus der Discovery-Phase, keine Soll-Lösung.',
  },
}

const s = v => String(v ?? '').trim()
const fmtDate = (d, de) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? s(d) : x.toLocaleDateString(de ? 'de-DE' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) }

// Excel does not grow wrapped rows by itself when a file is written by a library,
// so estimate the number of lines per cell from the column width.
function fitRow(row, widths, min = 1) {
  let lines = min
  row.eachCell({ includeEmpty: false }, (c, col) => {
    const w = widths[col - 1] || 12
    const text = s(c.value?.richText ? c.value.richText.map(r => r.text).join('') : c.value)
    const bold = c.font?.bold ? 1.08 : 1
    const n = text.split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length * bold / Math.max(4, w * 1.2))), 0)
    if (!c.isMerged) lines = Math.max(lines, n)
  })
  row.height = Math.min(400, Math.max(18, lines * 14.5 + 5))
}

function sheet(wb, name, widths, opts = {}) {
  const ws = wb.addWorksheet(name.slice(0, 31), {
    views: [{ showGridLines: false, ...(opts.freeze ? { state: 'frozen', ySplit: opts.freeze } : {}) }],
    pageSetup: { paperSize: 9, orientation: opts.portrait ? 'portrait' : 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.55, bottom: 0.55, header: 0.25, footer: 0.25 } },
    properties: { tabColor: { argb: opts.tab || SLATE } },
  })
  ws.columns = widths.map(w => ({ width: w }))
  if (opts.freeze) ws.pageSetup.printTitlesRow = opts.freeze + ':' + opts.freeze
  ws.headerFooter.oddFooter = '&L&8' + (opts.footer || '') + '&R&8&P / &N'
  ws.__widths = widths
  return ws
}

const thin = { style: 'thin', color: { argb: LINE } }
const border = { top: thin, bottom: thin, left: thin, right: thin }

function titleRow(ws, text, sub) {
  const n = ws.__widths.length
  const r = ws.addRow([text]); ws.mergeCells(r.number, 1, r.number, n)
  r.getCell(1).font = { name: 'Arial', size: 16, bold: true, color: { argb: NAVY } }
  r.height = 26
  if (sub) { const r2 = ws.addRow([sub]); ws.mergeCells(r2.number, 1, r2.number, n); r2.getCell(1).font = { name: 'Arial', size: 10, color: { argb: MUTED } } }
  const rule = ws.addRow([]); rule.height = 6
  for (let i = 1; i <= n; i++) rule.getCell(i).border = { bottom: { style: 'medium', color: { argb: GOLD } } }
  ws.addRow([]).height = 8
}

function header(ws, labels) {
  const r = ws.addRow(labels)
  r.eachCell(c => { c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', wrapText: true }; c.border = border })
  fitRow(r, ws.__widths); r.height = Math.max(r.height, 22)
  return r
}

function band(ws, text, fill, color = 'FFFFFFFF', size = 11) {
  const n = ws.__widths.length
  const r = ws.addRow([text]); ws.mergeCells(r.number, 1, r.number, n)
  const c = r.getCell(1)
  c.font = { name: 'Arial', size, bold: true, color: { argb: color } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
  c.alignment = { vertical: 'middle', wrapText: true, indent: 0 }
  r.height = size > 11 ? 24 : 20
  return r
}

function dataRow(ws, values, o = {}) {
  const r = ws.addRow(values)
  for (let i = 1; i <= ws.__widths.length; i++) {
    const c = r.getCell(i)
    c.font = { name: 'Arial', size: 10, ...(o.bold?.includes(i) ? { bold: true } : {}), ...(o.muted?.includes(i) ? { color: { argb: MUTED } } : {}) }
    c.alignment = { vertical: 'top', wrapText: true }
    c.border = border
    if (o.fill?.[i]) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill[i] } }
  }
  fitRow(r, ws.__widths)
  return r
}

function textBlock(ws, text, o = {}) {
  const n = ws.__widths.length
  const r = ws.addRow([text]); ws.mergeCells(r.number, 1, r.number, n)
  const c = r.getCell(1)
  c.font = { name: 'Arial', size: 10, ...(o.font || {}) }; c.alignment = { vertical: 'top', wrapText: true }
  const total = ws.__widths.reduce((a, b) => a + b, 0)
  const lines = s(text).split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / (total * 1.05))), 0)
  r.height = Math.min(400, Math.max(16, lines * 14.5 + 4))
  return r
}

export async function buildWorkbook({ workshop, workbook, tables, moduleLabel, language, audience, lookup, sessions = [] }) {
  const de = language === 'de', t = T[de ? 'de' : 'en']
  const L = id => lookup?.(id) || { title: id || '', area: '' }
  const wb = new ExcelJS.Workbook()
  wb.creator = workshop.consultant_name || ''
  wb.created = new Date()
  const footer = t.footer
  const areas = (workbook.areas || []).filter(a => a.objects?.length || a.failed)
  const sysName = Object.fromEntries((tables.sourceSystems || []).map(x => [x.id, x.name]))

  // ---- Open points (built first: the overview counts them per area)
  const open = []
  for (const a of areas) for (const o of a.objects) for (const tp of o.topics || []) if (tp.to_clarify) open.push({ area: a.title, object: o.title, point: (tp.topic ? tp.topic + ': ' : '') + tp.to_clarify, type: t.tQuestion })
  for (const p of workbook.processes || []) if (p.status === 'clarify') open.push({ area: t.processes, object: p.title, point: p.summary || p.title, type: t.tProcess })
  for (const x of (tables.todos || []).filter(x => !x.done)) { const l = L(x.object_id); open.push({ area: l.area, object: l.title, point: x.text, type: t.tAction, owner: x.owner, due: fmtDate(x.due_date, de) }) }
  for (const x of (tables.requests || []).filter(x => (x.status || 'open') === 'open')) { const l = L(x.related_id); open.push({ area: l.area, object: l.title, point: x.item + (x.note ? ' — ' + x.note : ''), type: t.tRequest, due: fmtDate(x.due_date, de) }) }
  for (const x of (tables.parking || [])) { const l = L(x.context_id); open.push({ area: l.area, object: l.title, point: x.text, type: t.tParked }) }

  // ---- 1. Overview
  {
    const ws = sheet(wb, t.overview, [26, 22, 60, 14], { portrait: true, footer, tab: GOLD })
    titleRow(ws, t.title, [workshop.client_name, moduleLabel].filter(Boolean).join(' – '))
    const dates = [...new Set((sessions.length ? sessions : [{ date: workshop.call_date }]).map(x => fmtDate(x.date, de)).filter(Boolean))].join(', ')
    const info = [[t.customer, workshop.client_name], [t.project, workshop.project_name], [t.module, moduleLabel], [t.dates, dates], [t.legacySys, workshop.legacy_system],
      [t.consultant, workshop.consultant_name], [t.audienceL, audience === 'internal' ? t.internal : t.client], [t.created, fmtDate(new Date(), de)]].filter(x => s(x[1]))
    for (const [k, v] of info) {
      const r = ws.addRow([k, s(v)]); ws.mergeCells(r.number, 2, r.number, 4)
      r.getCell(1).font = { name: 'Arial', size: 10, bold: true, color: { argb: MUTED } }; r.getCell(2).font = { name: 'Arial', size: 10 }
      r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; r.getCell(1).alignment = { vertical: 'top' }
      for (let i = 1; i <= 4; i++) r.getCell(i).border = { bottom: thin }
    }
    ws.addRow([]).height = 10
    if (workbook.executive_summary) { band(ws, t.summary, SLATE); textBlock(ws, workbook.executive_summary); ws.addRow([]).height = 8 }
    if (workbook.key_findings?.length) { band(ws, t.keyFindings, SLATE); for (const k of workbook.key_findings) textBlock(ws, '•  ' + k); ws.addRow([]).height = 8 }
    if (areas.length) {
      band(ws, t.areasT, SLATE)
      header(ws, [t.area, t.objects, t.areaSummary, t.openCount])
      for (const a of areas) {
        const r = dataRow(ws, [a.title, a.objects.map(o => o.title).join('\n'), a.failed ? t.failed : a.summary, open.filter(x => x.area === a.title).length || ''], { bold: [1] })
        r.getCell(4).alignment = { horizontal: 'center', vertical: 'top' }
      }
      ws.addRow([]).height = 8
    }
    if (workbook.next_steps?.length) { band(ws, t.nextSteps, SLATE); for (const k of workbook.next_steps) textBlock(ws, '•  ' + k) }
  }

  // ---- 2. Findings by object: area band → object band (with summary) → topic rows
  if (areas.length) {
    const ws = sheet(wb, t.findings, [24, 50, 38, 38], { freeze: 5, footer })
    titleRow(ws, t.findings, [workshop.client_name, moduleLabel].filter(Boolean).join(' – '))
    header(ws, [t.topic, t.today, t.requirement, t.toClarify])
    for (const a of areas) {
      band(ws, a.title, SLATE, 'FFFFFFFF', 12)
      if (a.failed) { textBlock(ws, t.failed, { font: { italic: true, color: { argb: MUTED } } }); continue }
      for (const o of a.objects) {
        const r = ws.addRow([o.title, o.summary]); ws.mergeCells(r.number, 2, r.number, 4)
        r.getCell(1).font = { name: 'Arial', size: 11, bold: true, color: { argb: NAVY } }
        r.getCell(2).font = { name: 'Arial', size: 10, italic: true, color: { argb: MUTED } }
        for (let i = 1; i <= 4; i++) { r.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } }; r.getCell(i).alignment = { vertical: 'top', wrapText: true }; r.getCell(i).border = { top: thin, bottom: thin } }
        const total = 50 + 38 + 38
        r.height = Math.min(400, Math.max(20, Math.ceil(s(o.summary).length / (total * 1.05)) * 14.5 + 6, Math.ceil(s(o.title).length / 25) * 15 + 6))
        for (const tp of o.topics || []) dataRow(ws, [tp.topic, tp.today, tp.requirement, tp.to_clarify], { bold: [1], fill: { 2: TODAY } })
      }
    }
  }

  // ---- 3. Open points
  if (open.length) {
    const ws = sheet(wb, t.open, [9, 20, 24, 56, 18, 16, 12], { freeze: 5, footer })
    titleRow(ws, t.open, open.length + ' ' + (de ? t.openCount : t.openCount.toLowerCase()))
    header(ws, [t.no, t.area, t.object, t.point, t.type, t.owner, t.due])
    open.forEach((x, i) => dataRow(ws, ['OP-' + String(i + 1).padStart(3, '0'), x.area, x.object, x.point, x.type, x.owner || '', x.due || ''], { muted: [1] }))
    ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + open.length, column: 7 } }
  }

  // ---- 4. Processes & jobs
  const procs = workbook.processes || []
  if (procs.length) {
    const ws = sheet(wb, t.processes, [30, 58, 16, 16, 18, 14], { freeze: 5, footer })
    titleRow(ws, t.processes)
    header(ws, [t.process, t.howRuns, t.frequency, t.window, t.responsible, t.status])
    for (const p of [...procs].sort((a, b) => (a.status === 'clarify') - (b.status === 'clarify')))
      dataRow(ws, [p.title, p.summary, p.frequency, p.run_window, p.responsible, p.status === 'clarify' ? t.clarify : t.applies], { bold: [1], fill: p.status === 'clarify' ? { 6: 'FFFFF2CC' } : {} })
  }

  // ---- 5. Systems & interfaces
  const sys = tables.sourceSystems || [], ifs = tables.interfaces || [], frs = tables.formsReports || []
  if (sys.length || ifs.length || frs.length) {
    const ws = sheet(wb, t.systems, [26, 20, 16, 24, 30, 16, 30], { footer })
    titleRow(ws, t.systems)
    if (sys.length) { band(ws, t.legacySystems, SLATE); header(ws, [t.name, t.sysType, t.version, t.notes, '', '', '']); for (const x of sys) { const r = dataRow(ws, [x.name, x.system_type, x.version, x.notes, '', '', ''], { bold: [1] }); ws.mergeCells(r.number, 4, r.number, 7) } ws.addRow([]).height = 10 }
    if (ifs.length) { band(ws, t.interfaces, SLATE); header(ws, [t.name, t.partner, t.direction, t.object, t.data, t.frequency, t.notes]); for (const x of ifs) dataRow(ws, [x.name, x.partner_system, x.direction, L(x.related_id).title, x.data_text, x.frequency, [x.technology, x.note].filter(Boolean).join(' — ')], { bold: [1] }); ws.addRow([]).height = 10 }
    if (frs.length) { band(ws, t.forms, SLATE); header(ws, [t.name, t.kind, t.frequency, t.object, t.usedBy, t.todayIn, t.notes]); for (const x of frs) dataRow(ws, [x.name, x.kind, x.frequency, L(x.related_id).title, x.used_by, x.today_in, x.note], { bold: [1] }) }
  }

  // ---- 6. Legacy fields
  const lf = (tables.legacyFields || []).filter(f => s(f.source_field))
  if (lf.length) {
    const internal = audience === 'internal'
    const widths = internal ? [24, 18, 24, 36, 22, 18, 24] : [26, 20, 26, 46, 30]
    const ws = sheet(wb, t.legacy, widths, { freeze: 5, footer })
    titleRow(ws, t.legacy)
    header(ws, [de ? 'Objekt' : 'Object', t.sourceSystem, t.sourceField, t.meaning, t.usedToday, ...(internal ? [t.sapHandling, t.sapTarget] : [])])
    const sorted = [...lf].sort((a, b) => L(a.object_id).title.localeCompare(L(b.object_id).title))
    for (const f of sorted) dataRow(ws, [L(f.object_id).title, sysName[f.source_system_id] || '', f.source_field, f.meaning, f.used_today, ...(internal ? [f.sap_handling, f.sap_target] : [])], { bold: [3] })
  }

  // ---- 7. Stakeholders
  const st = tables.stakeholders || []
  if (st.length) {
    const ws = sheet(wb, t.people, [24, 22, 26, 22, 30, 10], { footer })
    titleRow(ws, t.people)
    header(ws, [t.name, t.organisation, t.role, t.projectRole, t.responsibleFor, t.present])
    for (const x of st) dataRow(ws, [x.name, x.organisation, x.function_role, x.project_role, (x.responsible_for || []).join(', '), x.present ? t.yes : ''], { bold: [1] })
  }

  // ---- 8. Fit-gap (internal only, already filtered by the server)
  const gaps = tables.gaps || []
  if (gaps.length) {
    const ws = sheet(wb, t.gaps, [9, 28, 44, 16, 10, 12, 12, 36], { freeze: 5, footer, tab: 'FFC00000' })
    titleRow(ws, t.gaps)
    header(ws, [t.gapId, t.gapTitle, t.description, t.gapType, t.size, t.priority, t.status, t.solution])
    for (const g of [...gaps].sort((a, b) => (a.seq || 0) - (b.seq || 0))) dataRow(ws, ['G-' + String(g.seq || 0).padStart(3, '0'), g.title, g.description, g.gap_type, g.size, g.priority, g.status, g.solution_idea], { bold: [2], muted: [1] })
  }

  // ---- 9. Risks & assumptions
  const raid = tables.raid || []
  if (raid.length) {
    const ws = sheet(wb, t.raid, [16, 48, 14, 14, 40, 14], { footer })
    titleRow(ws, t.raid)
    header(ws, [t.kind, t.description, t.probability, t.impact, t.mitigation, t.status])
    for (const x of raid) dataRow(ws, [x.kind, x.text, x.probability, x.impact, x.mitigation, x.status])
  }

  // Text from notes can carry control characters that are not allowed in XML; Excel then
  // "repairs" the file by throwing away the sheet's content. Strip them everywhere.
  const bad = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
  wb.eachSheet(ws => ws.eachRow({ includeEmpty: false }, r => r.eachCell({ includeEmpty: false }, c => {
    if (typeof c.value === 'string') c.value = c.value.replace(bad, '').slice(0, 32000)
  })))
  return wb
}

export async function downloadWorkbook(args) {
  const wb = await buildWorkbook(args)
  const buf = await wb.xlsx.writeBuffer()
  const name = (args.workshop.client_name || 'customer').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 35) + '_' + (args.language === 'de' ? 'Workshop-Ergebnisse' : 'Workshop_results') + '.xlsx'
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
