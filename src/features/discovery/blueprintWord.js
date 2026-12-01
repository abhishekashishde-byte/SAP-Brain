// Business Blueprint (.docx) in the classic blueprint layout: cover with project
// identification, table of contents, introduction, project charter, business process
// requirements, master data concept, gaps (RICEFW), interfaces, forms & reports,
// open points and sign-off. Narrative and analysis come from Wani (action 'blueprint');
// the registers (stakeholders, gaps, interfaces …) are printed exactly as captured.

const GOLD = 'E3A03A', NAVY = '000066', GREY = 'BFBFBF', LIGHT = 'E7E6E6', SLATE = '3E4F6B', LINE = 'A6A6A6'
const FONT = 'Arial'

const T = {
  en: {
    title: 'BUSINESS BLUEPRINT', scenario: 'SCENARIO (BUSINESS AREA)', process: 'BUSINESS PROCESS',
    coverTitle: 'Business Blueprint', coverKicker: 'Preliminary · Prepare phase', scenarioLabel: 'Scenario (business area)',
    projectId: 'Project Identification', projectName: 'Project Name', projectNumber: 'CPI/Project Number', projectType: 'Project Type',
    projectTypeHint: '(Business Consulting, Implementation, Upgrade, Internal, other)', implementation: 'Implementation',
    customerName: 'Customer Name', customerNumber: 'Customer Number', startFinish: 'Planned Start/Finish',
    sponsor: 'Project Sponsor', programManager: 'Program Manager', pmCustomer: 'Project Manager (Customer)',
    pmSap: 'Project Manager (SAP)', partner: 'SAP Service Partner(s)', pmPartner: 'Project Manager (Service Partner)',
    docInfo: 'Document Information', version: 'Version', date: 'Date', author: 'Author', status: 'Status', draft: 'Preliminary, from the discovery workshops',
    audience: { client: 'Customer version', internal: 'Internal version' }, legacy: 'Legacy system',
    toc: 'TABLE OF CONTENTS', tocHint: 'Right-click the table of contents and choose "Update Field" if page numbers are missing.',
    intro: 'Introduction', introSub: 'Introduction', exec: 'Management / Executive Summary', refs: 'Reference Documents', howTo: 'How to Read this Document',
    preliminary: 'Preliminary document from the Prepare phase: it reiterates what was captured in the discovery workshops. The SAP solution is not part of it; it follows in the later phases.',
    current: 'Current Situation', legacySystems: 'Legacy Systems', sysType: 'Type', usedToday: 'Used today', notUsedToday: 'Not used today', legacyData: 'Legacy data',
    related: 'Related gaps, interfaces, forms and risks', registers: 'Interfaces, Forms and Reports', areaFailed: 'This area could not be written automatically — please download again.',
    howToText: [
      'Project Charter: the current situation, the proposed resolution, scope, goal, objectives, stakeholders, assumptions, constraints and risks.',
      'Business Process Requirements: per topic, how the process runs today, the captured requirements, pain points and open points.',
      'Master Data Concept: per master data element, the requirements, the current systems, and data conversion needs.',
      'Gaps, Interfaces, Forms and Reports: the registers captured in the workshops.',
      'Open Points and Next Steps.',
      'This is a preliminary document from the Prepare phase: it describes the current situation and the requirements. The solution parts are left blank and are completed in the following phases.',
    ],
    noRefs: 'No reference documents recorded.', refDoc: 'Document / session', refDate: 'Date', refType: 'Type', session: 'Workshop session', meeting: 'Recorded meeting', requested: 'Requested document',
    charter: 'Project Charter', overview: 'Project Overview', current: 'Current Situation', currentHint: '"As-is" situation',
    proposed: 'Proposed Resolution', proposedHint: 'The "to-be" situation – what the project will deliver',
    scope: 'Project Scope/Scope Document', scopeBox: 'Project Scope', scopeHint: 'What work needs to be completed during the project',
    solution: 'Solution/Service Description', goal: 'Project Goal', objectives: 'Project Objectives',
    objectivesHint: 'Aligned to the project goal; specific, measurable, accountable, realistic and time-bound where the captured data allows.',
    objective: 'Objective', measure: 'Measure of success',
    stakeholders: 'Participants and Stakeholders', name: 'Name', organisation: 'Organisation', role: 'Function / role', projectRole: 'Project role', responsible: 'Responsible for',
    assumptions: 'Assumptions and Constraints', assumptionsBox: 'Assumptions', constraintsBox: 'Constraints', dependencies: 'Dependencies',
    risks: 'Risk Assessment', risk: 'Risk', probability: 'Probability', impact: 'Impact', mitigation: 'Mitigation',
    processes: 'Processes and Background Jobs', processesIntro: 'Per topic discussed in the workshops: how the process runs today, what is required, the pain points and what is still open.',
    painGoals: 'Pain Points and Goals', kind: 'Type', pain: 'Pain point', goalKind: 'Goal', priority: 'Priority', kpi: 'KPI / baseline',
    asIs: 'How it works today', requirements: 'Requirements', painPoints: 'Pain points', sapConsiderations: 'SAP considerations', openPoints: 'Open points',
    masterData: 'Master Data Concept', masterDataIntro: 'This section states the master data elements needed to operate the solution: requirements, the systems that hold the data today, data conversion from the legacy system, and the organisation of data maintenance.',
    volumes: 'Data Volumes', metric: 'Data', value: 'Volume', source: 'Source', approx: 'approx.',
    element: 'Master Data Element', reqExp: 'Requirements & Expectations', systemsList: 'Systems List', system: 'System', facility: 'Facility', bu: 'Business Unit',
    replaced: 'Replaced', notReplaced: 'Not replaced', iface: 'Interface', unclear: 'Not yet clear', note: 'Note',
    conversion: 'Data Conversion Requirements', volume: 'Volume', sourceData: 'Source', fields: 'Legacy fields', quality: 'Data quality / cleansing', approach: 'Migration approach',
    maintenance: 'Data Maintenance and Responsibilities',
    gaps: 'Gaps and Development Requirements (RICEFW)', no: 'No.', gapTitle: 'Gap / requirement', gapType: 'Type', ricefw: 'RICEFW', size: 'Size', solutionIdea: 'Solution idea',
    interfaces: 'Interfaces', ifName: 'Interface', partnerSystem: 'Partner system', direction: 'Direction', data: 'Data', frequency: 'Frequency', technology: 'Technology',
    forms: 'Forms and Reports', formName: 'Form / report', formKind: 'Kind', usedBy: 'Used by', todayIn: 'Today in',
    next: 'Open Points and Next Steps', nextPhase: 'Next steps', actions: 'Open action items', action: 'Action', owner: 'Owner', due: 'Due',
    requests: 'Requested documents', item: 'Item', parking: 'Parking lot',
    signoff: 'Approval', signoffText: 'By signing, the parties confirm that this blueprint reflects the business requirements discussed in the workshops.',
    signature: 'Signature', history: 'Document History', change: 'Change', generated: 'Generated by Wani from the discovery workshops',
    none: 'None recorded.', notDiscussed: 'Not discussed in the workshops.', page: 'Page', of: 'of',
  },
  de: {
    title: 'BUSINESS BLUEPRINT', scenario: 'SZENARIO (GESCHÄFTSBEREICH)', process: 'GESCHÄFTSPROZESS',
    coverTitle: 'Business Blueprint', coverKicker: 'Vorläufig · Prepare-Phase', scenarioLabel: 'Szenario (Geschäftsbereich)',
    projectId: 'Projektidentifikation', projectName: 'Projektname', projectNumber: 'CPI/Projektnummer', projectType: 'Projektart',
    projectTypeHint: '(Business Consulting, Implementierung, Upgrade, Intern, Sonstiges)', implementation: 'Implementierung',
    customerName: 'Kundenname', customerNumber: 'Kundennummer', startFinish: 'Geplanter Start/Ende',
    sponsor: 'Projektsponsor', programManager: 'Programmmanager', pmCustomer: 'Projektleiter (Kunde)',
    pmSap: 'Projektleiter (SAP)', partner: 'SAP-Servicepartner', pmPartner: 'Projektleiter (Servicepartner)',
    docInfo: 'Dokumentinformationen', version: 'Version', date: 'Datum', author: 'Autor', status: 'Status', draft: 'Vorläufig, aus den Discovery-Workshops',
    audience: { client: 'Kundenversion', internal: 'Interne Version' }, legacy: 'Altsystem',
    toc: 'INHALTSVERZEICHNIS', tocHint: 'Falls Seitenzahlen fehlen: Rechtsklick auf das Inhaltsverzeichnis → "Felder aktualisieren".',
    intro: 'Einleitung', introSub: 'Einleitung', exec: 'Management Summary', refs: 'Referenzdokumente', howTo: 'Aufbau dieses Dokuments',
    preliminary: 'Vorläufiges Dokument aus der Prepare-Phase: Es gibt wieder, was in den Discovery-Workshops erfasst wurde. Die SAP-Lösung ist nicht Bestandteil; sie folgt in den späteren Phasen.',
    current: 'Ist-Situation', legacySystems: 'Altsysteme', sysType: 'Art', usedToday: 'Heute genutzt', notUsedToday: 'Heute nicht genutzt', legacyData: 'Daten im Altsystem',
    related: 'Zugehörige Lücken, Schnittstellen, Formulare und Risiken', registers: 'Schnittstellen, Formulare und Berichte', areaFailed: 'Dieser Bereich konnte nicht automatisch erstellt werden – bitte erneut herunterladen.',
    howToText: [
      'Projektauftrag: Ist-Situation, vorgeschlagene Lösung, Umfang, Ziel, Projektziele, Stakeholder, Annahmen, Rahmenbedingungen und Risiken.',
      'Anforderungen an die Geschäftsprozesse: je Thema der heutige Ablauf, die erfassten Anforderungen, Schwachstellen und offene Punkte.',
      'Stammdatenkonzept: je Stammdatenobjekt die Anforderungen, die heutigen Systeme und der Bedarf an Datenübernahme.',
      'Lücken, Schnittstellen, Formulare und Berichte: die in den Workshops erfassten Listen.',
      'Offene Punkte und nächste Schritte.',
      'Dies ist ein vorläufiges Dokument aus der Prepare-Phase: Es beschreibt die Ist-Situation und die Anforderungen. Die Lösungsteile bleiben leer und werden in den folgenden Phasen ergänzt.',
    ],
    noRefs: 'Keine Referenzdokumente erfasst.', refDoc: 'Dokument / Termin', refDate: 'Datum', refType: 'Art', session: 'Workshop-Termin', meeting: 'Aufgezeichnetes Meeting', requested: 'Angefordertes Dokument',
    charter: 'Projektauftrag', overview: 'Projektüberblick', current: 'Ist-Situation', currentHint: 'Wie es heute läuft',
    proposed: 'Vorgeschlagene Lösung', proposedHint: 'Die Soll-Situation – was das Projekt liefert',
    scope: 'Projektumfang', scopeBox: 'Projektumfang', scopeHint: 'Welche Arbeiten im Projekt erledigt werden',
    solution: 'Lösungsbeschreibung', goal: 'Projektziel', objectives: 'Projektziele',
    objectivesHint: 'Abgeleitet vom Projektziel; spezifisch, messbar, zuordenbar, realistisch und terminiert, soweit die erfassten Daten es erlauben.',
    objective: 'Ziel', measure: 'Erfolgsmessung',
    stakeholders: 'Teilnehmer und Beteiligte', name: 'Name', organisation: 'Organisation', role: 'Funktion / Rolle', projectRole: 'Projektrolle', responsible: 'Verantwortlich für',
    assumptions: 'Annahmen und Rahmenbedingungen', assumptionsBox: 'Annahmen', constraintsBox: 'Rahmenbedingungen', dependencies: 'Abhängigkeiten',
    risks: 'Risikobewertung', risk: 'Risiko', probability: 'Wahrscheinlichkeit', impact: 'Auswirkung', mitigation: 'Maßnahme',
    processes: 'Prozesse und Hintergrundjobs', processesIntro: 'Je in den Workshops besprochenem Thema: wie der Prozess heute läuft, was benötigt wird, die Schwachstellen und was noch offen ist.',
    painGoals: 'Schwachstellen und Ziele', kind: 'Art', pain: 'Schwachstelle', goalKind: 'Ziel', priority: 'Priorität', kpi: 'KPI / Ausgangswert',
    asIs: 'Wie es heute läuft', requirements: 'Anforderungen', painPoints: 'Schwachstellen', sapConsiderations: 'SAP-Überlegungen', openPoints: 'Offene Punkte',
    masterData: 'Stammdatenkonzept', masterDataIntro: 'Dieser Abschnitt beschreibt die Stammdaten, die für den Betrieb der Lösung benötigt werden: Anforderungen, die Systeme, in denen die Daten heute liegen, die Datenübernahme aus dem Altsystem und die Organisation der Datenpflege.',
    volumes: 'Datenmengen', metric: 'Daten', value: 'Menge', source: 'Quelle', approx: 'ca.',
    element: 'Stammdatenobjekt', reqExp: 'Anforderungen & Erwartungen', systemsList: 'Systemliste', system: 'System', facility: 'Standort', bu: 'Geschäftsbereich',
    replaced: 'Abgelöst', notReplaced: 'Nicht abgelöst', iface: 'Schnittstelle', unclear: 'Noch offen', note: 'Hinweis',
    conversion: 'Anforderungen an die Datenübernahme', volume: 'Menge', sourceData: 'Quelle', fields: 'Felder im Altsystem', quality: 'Datenqualität / Bereinigung', approach: 'Vorgehen bei der Übernahme',
    maintenance: 'Datenpflege und Verantwortlichkeiten',
    gaps: 'Lücken und Entwicklungsbedarf (RICEFW)', no: 'Nr.', gapTitle: 'Lücke / Anforderung', gapType: 'Art', ricefw: 'RICEFW', size: 'Größe', solutionIdea: 'Lösungsidee',
    interfaces: 'Schnittstellen', ifName: 'Schnittstelle', partnerSystem: 'Partnersystem', direction: 'Richtung', data: 'Daten', frequency: 'Häufigkeit', technology: 'Technologie',
    forms: 'Formulare und Berichte', formName: 'Formular / Bericht', formKind: 'Art', usedBy: 'Genutzt von', todayIn: 'Heute in',
    next: 'Offene Punkte und nächste Schritte', nextPhase: 'Nächste Schritte', actions: 'Offene Aufgaben', action: 'Aufgabe', owner: 'Verantwortlich', due: 'Fällig',
    requests: 'Angeforderte Dokumente', item: 'Dokument', parking: 'Themenspeicher',
    signoff: 'Freigabe', signoffText: 'Mit ihrer Unterschrift bestätigen die Beteiligten, dass dieser Blueprint die in den Workshops besprochenen Geschäftsanforderungen wiedergibt.',
    signature: 'Unterschrift', history: 'Dokumenthistorie', change: 'Änderung', generated: 'Von Wani aus den Discovery-Workshops erstellt',
    none: 'Nichts erfasst.', notDiscussed: 'Im Workshop nicht besprochen.', page: 'Seite', of: 'von',
  },
}

const s = v => String(v ?? '').trim()
const fmtDate = (v, lang) => {
  if (!v) return ''
  const d = new Date(v)
  return isNaN(d) ? s(v) : d.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
}
const nice = v => s(v).replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
const fileBase = t => (t || 'Business_Blueprint').replace(/[^\w-]+/g, '_').slice(0, 80)

export async function downloadBlueprint({ workshop, blueprint: bp, tables = {}, moduleLabel, language = 'en', audience = 'client', sizingLabels = {} }) {
  const d = await import('docx')
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
    AlignmentType, TableOfContents, PageBreak, Header, Footer, PageNumber, VerticalAlign, TableLayoutType } = d
  const lang = language === 'de' ? 'de' : 'en'
  const t = T[lang]

  // ---------- layout estimate (for the page numbers in the table of contents) ----------
  // Every block records its approximate height in twips; headings also record level and title.
  const EST = new WeakMap()
  const tag = (o, h, head) => { EST.set(o, { h, head }); return o }
  const CHAR = globalThis.__bpChar ?? 0.46 // average Arial character width as a share of the font size
  const nLines = (text, width, size) => String(text ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length * size * 10 * CHAR / Math.max(width, 500))), 0)
  const lh = size => size * 10 * (globalThis.__bpLine ?? 1.12)
  const estH = c => EST.get(c)?.h ?? lh(20)

  // ---------- building blocks ----------
  const run = (text, o = {}) => new TextRun({ text: s(text), font: FONT, size: 20, ...o })
  const para = (text, o = {}) => {
    const size = o.run?.size || 20, sp = o.spacing, after = sp ? (sp.after || 0) : 120, factor = sp && !sp.line ? 1 : 1.15
    return tag(new Paragraph({ spacing: { after: 120, line: 276 }, ...o, children: [run(text, o.run)] }), (sp?.before || 0) + nLines(text, CONTENT, size) * lh(size) * factor + after)
  }
  const paras = text => s(text) ? s(text).split(/\n{2,}|\n/).filter(Boolean).map(x => para(x)) : [para(t.notDiscussed, { run: { italics: true, color: '7F7F7F' } })]
  const bullet = text => tag(new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [run(text)] }), nLines(text, CONTENT - 720, 20) * lh(20) + 60)
  const bullets = list => (list || []).filter(x => s(x)).length ? list.filter(x => s(x)).map(bullet) : [para(t.none, { run: { italics: true, color: '7F7F7F' } })]
  const h1 = text => tag(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, spacing: { after: 200 }, children: [new TextRun({ text, font: FONT, bold: true, size: 40, color: GOLD })] }), lh(40) + 200, { level: 1, title: text, pageBreak: true })
  const h2 = text => tag(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, keepLines: true, spacing: { before: 280, after: 120 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BFBFBF', space: 2 } }, children: [new TextRun({ text, font: FONT, bold: true, size: 26, color: '1F2A44' })] }), 280 + nLines(text, CONTENT, 26 * 1.08) * lh(26) + 120 + 60, { level: 2, title: text, keep: true })
  const h3 = text => tag(new Paragraph({ heading: HeadingLevel.HEADING_3, keepNext: true, keepLines: true, spacing: { before: 200, after: 80 }, children: [new TextRun({ text, font: FONT, bold: true, size: 21, color: SLATE })] }), 200 + nLines(text, CONTENT, 21) * lh(21) + 80, { level: 3, keep: true })
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thin = { style: BorderStyle.SINGLE, size: 4, color: LINE }
  const cell = (children, o = {}) => new TableCell({
    margins: { top: 70, bottom: 70, left: 110, right: 110 }, verticalAlign: VerticalAlign.TOP, ...o,
    children: (Array.isArray(children) ? children : [children]).map(c => typeof c === 'string' || c == null ? new Paragraph({ children: [run(c, { size: 18 })] }) : c),
  })
  // Grey bar with a bold label (and a small hint), then the content — the blueprint "box".
  const box = (label, hint, content) => tag(new Table({
    width: { size: CONTENT, type: WidthType.DXA }, columnWidths: [CONTENT],
    borders: { top: thin, bottom: thin, left: none, right: none, insideHorizontal: thin, insideVertical: none },
    rows: [
      new TableRow({ children: [cell([new Paragraph({ children: [run(label, { bold: true, size: 20 })] }), ...(hint ? [new Paragraph({ children: [run(hint, { size: 16, color: '404040' })] })] : [])], { shading: { type: ShadingType.CLEAR, fill: 'D9D9D9', color: 'auto' } })] }),
      new TableRow({ children: [cell(content, { shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } })] }),
    ],
  }), 140 + lh(20) + (hint ? lh(16) : 0) + 140 + (Array.isArray(content) ? content : [content]).reduce((a, c) => a + estH(c), 0))
  // Label | value rows without a header (label cells grey).
  const kv = rows => {
    const cols = dxa([1.6, 5], 2)
    const h = rows.reduce((a, [k, v]) => a + 140 + Math.max(nLines(k, cols[0] - 220, 17) * lh(17), nLines(s(v), cols[1] - 220, 18) * lh(18)), 0)
    return tag(new Table({
      width: { size: CONTENT, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
      borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
      rows: rows.map(([k, v]) => new TableRow({ cantSplit: true, children: [
        cell([new Paragraph({ children: [run(k, { bold: true, size: 17 })] })], { width: { size: cols[0], type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill: LIGHT, color: 'auto' } }),
        cell(s(v), { width: { size: cols[1], type: WidthType.DXA } }),
      ] })),
    }), h)
  }
  // Solution parts stay empty in this preliminary document: a few blank lines to write in later.
  const blank = () => [new Paragraph({ children: [] }), new Paragraph({ children: [] }), new Paragraph({ children: [] })]
  const gap = () => tag(new Paragraph({ spacing: { after: 160 }, children: [] }), lh(20) + 160)
  // Register table: header row grey, body rows thin lines.
  const CONTENT = 9525 // A4 width minus margins, in twips
  const dxa = (widths, n) => { const ws = widths || Array(n).fill(1); const total = ws.reduce((a, b) => a + b, 0); return ws.map(x => Math.floor(x / total * CONTENT)) }
  const grid = (head, rows, widths) => {
    if (!rows.length) return para(t.none, { run: { italics: true, color: '7F7F7F' } })
    const cols = dxa(widths, head.length)
    const w = i => ({ size: cols[i], type: WidthType.DXA })
    const rowH = (cells, size) => 140 + Math.max(...cells.map((v, i) => nLines(s(v), cols[i] - 220, size) * lh(size)))
    const h = rowH(head, 17) + rows.reduce((a, r) => a + rowH(r, 18), 0)
    return tag(new Table({
      width: { size: CONTENT, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
      borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
      rows: [
        new TableRow({ tableHeader: true, children: head.map((h, i) => cell([new Paragraph({ children: [run(h, { bold: true, size: 17 })] })], { width: w(i), shading: { type: ShadingType.CLEAR, fill: GREY, color: 'auto' } })) }),
        ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(s(v), { width: w(i) })) })),
      ],
    }), h)
  }

  // ---------- cover ----------
  const pid = bp.project_identification || {}
  const scenario = moduleLabel || ''
  const processName = s(bp.business_process) || s(workshop.title) || scenario
  // Cover: classic title block, customer, a clean two-column project list, document info.
  const hair = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' }
  const noB = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }
  const labelRun = text => new Paragraph({ children: [run(text, { size: 16, color: '7F7F7F' })] })
  const valueRun = v => new Paragraph({ children: [run(s(v) || '–', { size: 21, bold: !!s(v), color: s(v) ? '1F2A44' : 'BFBFBF' })] })
  // Project identification as label/value pairs, two per row.
  const pairs = [
    [t.projectName, workshop.project_name], [t.projectNumber, ''],
    [t.customerName, workshop.client_name], [t.customerNumber, ''],
    [t.projectType, t.implementation], [t.startFinish, ''],
    [t.sponsor, pid.project_sponsor], [t.programManager, pid.program_manager],
    [t.pmCustomer, pid.project_manager_customer], [t.pmSap, pid.project_manager_sap],
    [t.partner, pid.service_partner], [t.pmPartner, pid.project_manager_service_partner],
    ...(workshop.legacy_system ? [[t.legacy, workshop.legacy_system], ['', '']] : []),
  ]
  const half = dxa([1, 1], 2)
  const idTable = new Table({
    width: { size: CONTENT, type: WidthType.DXA }, columnWidths: half, layout: TableLayoutType.FIXED,
    borders: { ...noB, insideHorizontal: hair, bottom: hair },
    rows: Array.from({ length: Math.ceil(pairs.length / 2) }, (_, r) => new TableRow({ cantSplit: true, children: [0, 1].map(c => {
      const [label, value] = pairs[r * 2 + c] || ['', '']
      return new TableCell({ width: { size: half[c], type: WidthType.DXA }, margins: { top: 110, bottom: 110, left: c ? 240 : 0, right: 120 },
        children: label ? [labelRun(label), valueRun(value)] : [new Paragraph({ children: [] })] })
    }) })),
  })
  const today = new Date()
  const info = [[t.version, '0.1'], [t.date, fmtDate(today, lang)], [t.author, s(workshop.consultant_name)], [t.status, `${t.draft} · ${t.audience[audience]}`]]
  const infoCols = dxa([0.8, 1.1, 1.8, 3.6], 4)
  const infoTable = new Table({
    width: { size: CONTENT, type: WidthType.DXA }, columnWidths: infoCols, layout: TableLayoutType.FIXED,
    borders: { ...noB, top: { style: BorderStyle.SINGLE, size: 8, color: '1F2A44' } },
    rows: [new TableRow({ children: info.map(([l, v], i) => new TableCell({ width: { size: infoCols[i], type: WidthType.DXA }, margins: { top: 120, bottom: 60, left: i ? 160 : 0, right: 80 },
      children: [labelRun(l), new Paragraph({ children: [run(v, { size: 18, color: '1F2A44' })] })] })) })],
  })

  const cover = [
    // Title block as in the classic blueprint template.
    new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 36, color: GOLD, space: 1 } }, spacing: { after: 600 }, children: [] }),
    new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: t.title, font: 'Arial', bold: true, size: 60, color: GOLD })] }),
    new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: `${t.scenario}: ${scenario.toUpperCase()}`, font: FONT, bold: true, size: 32, color: GOLD })] }),
    new Paragraph({ spacing: { after: 700 }, children: [new TextRun({ text: `${t.process}: ${processName.toUpperCase()}`, font: FONT, bold: true, size: 32, color: GOLD })] }),
    new Paragraph({ spacing: { after: 120 }, children: [run(t.projectId, { bold: true, size: 20, color: GOLD })] }),
    idTable,
    new Paragraph({ spacing: { before: 900 }, children: [] }),
    infoTable,
    new Paragraph({ children: [new PageBreak()] }),
  ]

  // ---------- 1 Introduction ----------
  const intro = [
    h1(t.intro),
    h2(t.introSub), ...paras(bp.introduction), para(t.preliminary, { run: { italics: true, color: '595959' } }),
    h2(t.exec), ...paras(bp.executive_summary),
    ...((tables.stakeholders || []).length ? [h2(t.stakeholders), grid([t.name, t.organisation, t.role, t.projectRole, t.responsible],
      tables.stakeholders.map(x => [x.name, x.organisation, x.function_role, x.project_role, (x.responsible_for || []).join(', ')]), [2, 2, 2, 2, 2.5])] : []),
  ]

  // ---------- 2 Current situation ----------
  const systems = tables.sourceSystems || []
  const current = [
    h1(t.current),
    ...paras(bp.current_situation),
    ...(systems.length ? [h2(t.legacySystems), grid([t.system, t.sysType, t.version, t.note], systems.map(x => [x.name, nice(x.system_type), x.version, x.notes]), [2.2, 1.6, 1.2, 4])] : []),
  ]

  // ---------- 3 One chapter per SAP area, one section per object ----------
  const listBlock = (label, list) => (list || []).filter(x => s(x)).length ? [h3(label), ...bullets(list)] : []
  const areas = (bp.areas || []).flatMap(a => [
    h1(a.title),
    ...(s(a.summary) ? paras(a.summary) : []),
    ...(a.failed ? [para(t.areaFailed, { run: { italics: true, color: 'C00000' } })] : []),
    ...(a.objects || []).flatMap(o => [
      h2(o.title),
      ...(s(o.overview) ? [para(o.overview, { run: { bold: false } })] : []),
      box(t.asIs, '', [
        ...(s(o.today_text) ? [para(o.today_text)] : []),
        ...(o.today_points || []).filter(x => s(x)).map(bullet),
        ...(!s(o.today_text) && !(o.today_points || []).length ? [para(t.notDiscussed, { run: { italics: true, color: '7F7F7F' } })] : []),
      ]), gap(),
      ...listBlock(t.requirements, o.requirements),
      ...listBlock(t.openPoints, o.open_points),
    ]),
  ])

  // ---------- 4 Processes and jobs ----------
  const processes = (bp.processes || []).length ? [
    h1(t.processes),
    ...bp.processes.flatMap(pr => [h3(pr.process), ...paras(pr.summary)]),
  ] : []

  // ---------- 5 Registers as captured (only when something was captured) ----------
  const ifs = tables.interfaces || [], forms = tables.formsReports || []
  const registers = ifs.length || forms.length ? [
    h1(t.registers),
    ...(ifs.length ? [h2(t.interfaces), grid([t.ifName, t.partnerSystem, t.direction, t.data, t.frequency, t.technology, t.status],
      ifs.map(x => [x.name, x.partner_system, nice(x.direction), x.data_text, x.frequency, x.technology, nice(x.status)]), [1.9, 1.5, 1.3, 2.3, 1.4, 1.5, 1.1])] : []),
    ...(forms.length ? [h2(t.forms), grid([t.formName, t.formKind, t.usedBy, t.frequency, t.todayIn, t.note],
      forms.map(x => [x.name, nice(x.kind), x.used_by, x.frequency, x.today_in, x.note]), [2.5, 1, 1.6, 1.2, 1.6, 2.6])] : []),
  ] : []

  // ---------- 6 Open points and next steps ----------
  const openTodos = (tables.todos || []).filter(x => !x.done)
  const openRequests = (tables.requests || []).filter(x => !['received', 'done', 'dropped'].includes(x.status))
  const closing = [
    h1(t.next),
    h2(t.nextPhase), ...bullets(bp.next_steps),
    ...(openTodos.length ? [h2(t.actions), grid([t.action, t.owner, t.due], openTodos.map(x => [x.text, x.owner, fmtDate(x.due_date, lang)]), [5, 2, 1.4])] : []),
    ...(openRequests.length ? [h2(t.requests), grid([t.item, t.due, t.status], openRequests.map(x => [x.item, fmtDate(x.due_date, lang), nice(x.status)]), [5, 1.4, 1.4])] : []),
    ...((tables.parking || []).length ? [h2(t.parking), ...bullets(tables.parking.map(x => x.text))] : []),
  ]

  // ---------- table of contents with calculated page numbers ----------
  // Pages are estimated from the layout above (A4, fixed margins); Word recalculates them
  // exactly when it updates the field, but viewers that never update fields still show numbers.
  const body = [...intro, ...current, ...areas, ...processes, ...registers, ...closing]
  const BODY = 16838 - 1134 - 1134
  const heads = []
  let page = 0, y = 0
  const tagged = body.filter(c => EST.get(c))
  const KEEP = globalThis.__bpKeep ?? 0
  for (let i = 0; i < tagged.length; i++) {
    const c = tagged[i], e = EST.get(c)
    if (e.head?.pageBreak && y > 0) { page++; y = 0 }
    if (!(c instanceof Table) && e.h < BODY / 4 && y + e.h > BODY) { page++; y = 0 } // short blocks move to the next page whole
    else if (e.head?.keep && y > 0 && y + e.h + Math.min(EST.get(tagged[i + 1] || c)?.h || 0, KEEP) > BODY) { page++; y = 0 } // headings stay with the start of what follows
    if (e.head && e.head.level <= 2) heads.push({ title: e.head.title, level: e.head.level, rel: page })
    y += e.h
    while (y > BODY) { page++; y -= BODY }
  }
  const tocLine = h => (h.level === 1 ? 120 + 40 : 20) + nLines(h.title, 9025 - (h.level - 1) * 240 - 600, 20) * lh(20)
  const tocPages = Math.max(1, Math.ceil((lh(36) + 200 + heads.reduce((a, h) => a + tocLine(h), 0)) / BODY))
  const firstBodyPage = 2 + tocPages // page 1 cover, then the contents
  const toc = [
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: t.toc, font: FONT, bold: true, size: 36, color: GOLD })] }),
    new TableOfContents(t.toc, { hyperlink: true, headingStyleRange: '1-2', cachedEntries: heads.map(h => ({ title: h.title, level: h.level, page: firstBodyPage + h.rel })) }),
  ]

  const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
    new TextRun({ text: `${t.title} – ${processName}   ·   ${t.page} `, font: FONT, size: 16, color: '7F7F7F' }),
    new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16, color: '7F7F7F' }),
    new TextRun({ text: ` ${t.of} `, font: FONT, size: 16, color: '7F7F7F' }),
    new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 16, color: '7F7F7F' }),
  ] })] })
  const header = new Header({ children: [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: GOLD, space: 4 } }, children: [run(s(workshop.client_name), { size: 16, color: '7F7F7F' })] })] })

  const doc = new Document({
    creator: 'Wani', title: `${t.title} – ${processName}`, description: 'Business Blueprint generated from discovery workshops',
    features: { updateFields: true },
    styles: {
      default: { document: { run: { font: FONT, size: 20 } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, bold: true, size: 40, color: GOLD }, paragraph: { spacing: { after: 200 } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, bold: true, size: 26, color: '1F2A44' }, paragraph: { spacing: { before: 280, after: 100 } } },
        { id: 'TOC1', name: 'toc 1', basedOn: 'Normal', next: 'Normal', run: { font: FONT, bold: true, size: 20 }, paragraph: { spacing: { before: 120, after: 40 } } },
        { id: 'TOC2', name: 'toc 2', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 20 }, paragraph: { indent: { left: 240 }, spacing: { after: 20 } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, bold: true, size: 21, color: SLATE }, paragraph: { spacing: { before: 200, after: 80 } } },
      ],
    },
    sections: [
      { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1247, right: 1134 } }, titlePage: true },
        headers: { default: header }, footers: { default: footer },
        children: [...cover, ...toc, ...body] },
    ],
  })
  const blob = await Packer.toBlob(doc)
  const name = `Business_Blueprint_${fileBase(workshop.client_name)}_${fileBase(processName)}${lang === 'de' ? '_DE' : ''}.docx`
  if (typeof document === 'undefined') return { blob, name, toc: heads.map(h => ({ title: h.title, page: firstBodyPage + h.rel })) } // tests
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { blob, name }
}
