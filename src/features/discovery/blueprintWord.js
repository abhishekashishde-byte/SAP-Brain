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
    projectId: 'Project Identification', projectName: 'Project Name', projectNumber: 'CPI/Project Number', projectType: 'Project Type',
    projectTypeHint: '(Business Consulting, Implementation, Upgrade, Internal, other)', implementation: 'Implementation',
    customerName: 'Customer Name', customerNumber: 'Customer Number', startFinish: 'Planned Start/Finish',
    sponsor: 'Project Sponsor', programManager: 'Program Manager', pmCustomer: 'Project Manager (Customer)',
    pmSap: 'Project Manager (SAP)', partner: 'SAP Service Partner(s)', pmPartner: 'Project Manager (Service Partner)',
    docInfo: 'Document Information', version: 'Version', date: 'Date', author: 'Author', status: 'Status', draft: 'Draft – generated from the discovery workshops',
    audience: { client: 'Customer version', internal: 'Internal version' }, legacy: 'Legacy system',
    toc: 'TABLE OF CONTENTS', tocHint: 'Right-click the table of contents and choose "Update Field" if page numbers are missing.',
    intro: 'Introduction', introSub: 'Introduction', exec: 'Management / Executive Summary', refs: 'Reference Documents', howTo: 'How to Read this Document',
    howToText: [
      'Project Charter: the current situation, the proposed resolution, scope, goal, objectives, stakeholders, assumptions, constraints and risks.',
      'Business Process Requirements: per topic, how the process runs today, the captured requirements, pain points, SAP considerations and open points.',
      'Master Data Concept: per master data element, the requirements, the current systems, and data conversion needs.',
      'Gaps, Interfaces, Forms and Reports: the registers captured in the workshops.',
      'Open Points and Next Steps, followed by the sign-off.',
    ],
    noRefs: 'No reference documents recorded.', refDoc: 'Document / session', refDate: 'Date', refType: 'Type', session: 'Workshop session', meeting: 'Recorded meeting', requested: 'Requested document',
    charter: 'Project Charter', overview: 'Project Overview', current: 'Current Situation', currentHint: '"As-is" situation',
    proposed: 'Proposed Resolution', proposedHint: 'The "to-be" situation – what the project will deliver',
    scope: 'Project Scope/Scope Document', scopeBox: 'Project Scope', scopeHint: 'What work needs to be completed during the project',
    solution: 'Solution/Service Description', goal: 'Project Goal', objectives: 'Project Objectives',
    objectivesHint: 'Aligned to the project goal; specific, measurable, accountable, realistic and time-bound where the captured data allows.',
    objective: 'Objective', measure: 'Measure of success',
    stakeholders: 'Project Stakeholders', name: 'Name', organisation: 'Organisation', role: 'Function / role', projectRole: 'Project role', responsible: 'Responsible for',
    assumptions: 'Assumptions and Constraints', assumptionsBox: 'Assumptions', constraintsBox: 'Constraints', dependencies: 'Dependencies',
    risks: 'Risk Assessment', risk: 'Risk', probability: 'Probability', impact: 'Impact', mitigation: 'Mitigation',
    processes: 'Business Process Requirements', processesIntro: 'Per topic discussed in the workshops: how the process runs today, what is required, the pain points, how SAP standard could cover it and what is still open.',
    painGoals: 'Pain Points and Goals', kind: 'Type', pain: 'Pain point', goalKind: 'Goal', priority: 'Priority', kpi: 'KPI / baseline',
    asIs: 'Current process (as-is)', requirements: 'Requirements', painPoints: 'Pain points', sapConsiderations: 'SAP considerations', openPoints: 'Open points',
    masterData: 'Master Data Concept', masterDataIntro: 'This section states the master data elements needed to operate the solution: requirements, the systems that hold the data today, data conversion from the legacy system, and the organisation of data maintenance.',
    volumes: 'Data Volumes', metric: 'Data', value: 'Volume', source: 'Source', approx: 'approx.',
    element: 'Master Data Element', reqExp: 'Requirements & Expectations', systemsList: 'Systems List', system: 'System', facility: 'Facility', bu: 'Business Unit',
    replaced: 'Replaced', notReplaced: 'Not replaced', iface: 'Interface', unclear: 'Not yet clear', note: 'Note',
    conversion: 'Data Conversion Requirements', volume: 'Volume', sourceData: 'Source', fields: 'Legacy fields and mapping', quality: 'Data quality / cleansing', approach: 'Migration approach',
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
    projectId: 'Projektidentifikation', projectName: 'Projektname', projectNumber: 'CPI/Projektnummer', projectType: 'Projektart',
    projectTypeHint: '(Business Consulting, Implementierung, Upgrade, Intern, Sonstiges)', implementation: 'Implementierung',
    customerName: 'Kundenname', customerNumber: 'Kundennummer', startFinish: 'Geplanter Start/Ende',
    sponsor: 'Projektsponsor', programManager: 'Programmmanager', pmCustomer: 'Projektleiter (Kunde)',
    pmSap: 'Projektleiter (SAP)', partner: 'SAP-Servicepartner', pmPartner: 'Projektleiter (Servicepartner)',
    docInfo: 'Dokumentinformationen', version: 'Version', date: 'Datum', author: 'Autor', status: 'Status', draft: 'Entwurf – erstellt aus den Discovery-Workshops',
    audience: { client: 'Kundenversion', internal: 'Interne Version' }, legacy: 'Altsystem',
    toc: 'INHALTSVERZEICHNIS', tocHint: 'Falls Seitenzahlen fehlen: Rechtsklick auf das Inhaltsverzeichnis → "Felder aktualisieren".',
    intro: 'Einleitung', introSub: 'Einleitung', exec: 'Management Summary', refs: 'Referenzdokumente', howTo: 'Aufbau dieses Dokuments',
    howToText: [
      'Projektauftrag: Ist-Situation, vorgeschlagene Lösung, Umfang, Ziel, Projektziele, Stakeholder, Annahmen, Rahmenbedingungen und Risiken.',
      'Anforderungen an die Geschäftsprozesse: je Thema der heutige Ablauf, die erfassten Anforderungen, Schwachstellen, SAP-Überlegungen und offene Punkte.',
      'Stammdatenkonzept: je Stammdatenobjekt die Anforderungen, die heutigen Systeme und der Bedarf an Datenübernahme.',
      'Lücken, Schnittstellen, Formulare und Berichte: die in den Workshops erfassten Listen.',
      'Offene Punkte und nächste Schritte, danach die Freigabe.',
    ],
    noRefs: 'Keine Referenzdokumente erfasst.', refDoc: 'Dokument / Termin', refDate: 'Datum', refType: 'Art', session: 'Workshop-Termin', meeting: 'Aufgezeichnetes Meeting', requested: 'Angefordertes Dokument',
    charter: 'Projektauftrag', overview: 'Projektüberblick', current: 'Ist-Situation', currentHint: 'Wie es heute läuft',
    proposed: 'Vorgeschlagene Lösung', proposedHint: 'Die Soll-Situation – was das Projekt liefert',
    scope: 'Projektumfang', scopeBox: 'Projektumfang', scopeHint: 'Welche Arbeiten im Projekt erledigt werden',
    solution: 'Lösungsbeschreibung', goal: 'Projektziel', objectives: 'Projektziele',
    objectivesHint: 'Abgeleitet vom Projektziel; spezifisch, messbar, zuordenbar, realistisch und terminiert, soweit die erfassten Daten es erlauben.',
    objective: 'Ziel', measure: 'Erfolgsmessung',
    stakeholders: 'Projektbeteiligte', name: 'Name', organisation: 'Organisation', role: 'Funktion / Rolle', projectRole: 'Projektrolle', responsible: 'Verantwortlich für',
    assumptions: 'Annahmen und Rahmenbedingungen', assumptionsBox: 'Annahmen', constraintsBox: 'Rahmenbedingungen', dependencies: 'Abhängigkeiten',
    risks: 'Risikobewertung', risk: 'Risiko', probability: 'Wahrscheinlichkeit', impact: 'Auswirkung', mitigation: 'Maßnahme',
    processes: 'Anforderungen an die Geschäftsprozesse', processesIntro: 'Je in den Workshops besprochenem Thema: wie der Prozess heute läuft, was benötigt wird, die Schwachstellen, wie der SAP-Standard es abdecken könnte und was noch offen ist.',
    painGoals: 'Schwachstellen und Ziele', kind: 'Art', pain: 'Schwachstelle', goalKind: 'Ziel', priority: 'Priorität', kpi: 'KPI / Ausgangswert',
    asIs: 'Heutiger Prozess (Ist)', requirements: 'Anforderungen', painPoints: 'Schwachstellen', sapConsiderations: 'SAP-Überlegungen', openPoints: 'Offene Punkte',
    masterData: 'Stammdatenkonzept', masterDataIntro: 'Dieser Abschnitt beschreibt die Stammdaten, die für den Betrieb der Lösung benötigt werden: Anforderungen, die Systeme, in denen die Daten heute liegen, die Datenübernahme aus dem Altsystem und die Organisation der Datenpflege.',
    volumes: 'Datenmengen', metric: 'Daten', value: 'Menge', source: 'Quelle', approx: 'ca.',
    element: 'Stammdatenobjekt', reqExp: 'Anforderungen & Erwartungen', systemsList: 'Systemliste', system: 'System', facility: 'Standort', bu: 'Geschäftsbereich',
    replaced: 'Abgelöst', notReplaced: 'Nicht abgelöst', iface: 'Schnittstelle', unclear: 'Noch offen', note: 'Hinweis',
    conversion: 'Anforderungen an die Datenübernahme', volume: 'Menge', sourceData: 'Quelle', fields: 'Altsystemfelder und Zuordnung', quality: 'Datenqualität / Bereinigung', approach: 'Vorgehen bei der Übernahme',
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

  // ---------- building blocks ----------
  const run = (text, o = {}) => new TextRun({ text: s(text), font: FONT, size: 20, ...o })
  const para = (text, o = {}) => new Paragraph({ spacing: { after: 120, line: 276 }, ...o, children: [run(text, o.run)] })
  const paras = text => s(text) ? s(text).split(/\n{2,}|\n/).filter(Boolean).map(x => para(x)) : [para(t.notDiscussed, { run: { italics: true, color: '7F7F7F' } })]
  const bullet = text => new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [run(text)] })
  const bullets = list => (list || []).filter(x => s(x)).length ? list.filter(x => s(x)).map(bullet) : [para(t.none, { run: { italics: true, color: '7F7F7F' } })]
  const h1 = text => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, spacing: { after: 200 }, children: [new TextRun({ text, font: FONT, bold: true, size: 40, color: GOLD })] })
  const h2 = text => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 100 }, children: [new TextRun({ text, font: FONT, size: 26, color: SLATE })] })
  const h3 = text => new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 80 }, children: [new TextRun({ text, font: FONT, bold: true, size: 21, color: SLATE })] })
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thin = { style: BorderStyle.SINGLE, size: 4, color: LINE }
  const cell = (children, o = {}) => new TableCell({
    margins: { top: 70, bottom: 70, left: 110, right: 110 }, verticalAlign: VerticalAlign.TOP, ...o,
    children: (Array.isArray(children) ? children : [children]).map(c => typeof c === 'string' || c == null ? new Paragraph({ children: [run(c, { size: 18 })] }) : c),
  })
  // Grey bar with a bold label (and a small hint), then the content — the blueprint "box".
  const box = (label, hint, content) => new Table({
    width: { size: CONTENT, type: WidthType.DXA }, columnWidths: [CONTENT],
    borders: { top: thin, bottom: thin, left: none, right: none, insideHorizontal: thin, insideVertical: none },
    rows: [
      new TableRow({ children: [cell([new Paragraph({ children: [run(label, { bold: true, size: 20 })] }), ...(hint ? [new Paragraph({ children: [run(hint, { size: 16, color: '404040' })] })] : [])], { shading: { type: ShadingType.CLEAR, fill: LIGHT, color: 'auto' } })] }),
      new TableRow({ children: [cell(content)] }),
    ],
  })
  // Label | value rows without a header (label cells grey).
  const kv = rows => {
    const cols = dxa([1.6, 5], 2)
    return new Table({
      width: { size: CONTENT, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
      borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
      rows: rows.map(([k, v]) => new TableRow({ cantSplit: true, children: [
        cell([new Paragraph({ children: [run(k, { bold: true, size: 17 })] })], { width: { size: cols[0], type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill: LIGHT, color: 'auto' } }),
        cell(s(v), { width: { size: cols[1], type: WidthType.DXA } }),
      ] })),
    })
  }
  const gap = () => new Paragraph({ spacing: { after: 160 }, children: [] })
  // Register table: header row grey, body rows thin lines.
  const CONTENT = 9525 // A4 width minus margins, in twips
  const dxa = (widths, n) => { const ws = widths || Array(n).fill(1); const total = ws.reduce((a, b) => a + b, 0); return ws.map(x => Math.floor(x / total * CONTENT)) }
  const grid = (head, rows, widths) => {
    if (!rows.length) return para(t.none, { run: { italics: true, color: '7F7F7F' } })
    const cols = dxa(widths, head.length)
    const w = i => ({ size: cols[i], type: WidthType.DXA })
    return new Table({
      width: { size: CONTENT, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
      borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
      rows: [
        new TableRow({ tableHeader: true, children: head.map((h, i) => cell([new Paragraph({ children: [run(h, { bold: true, size: 17 })] })], { width: w(i), shading: { type: ShadingType.CLEAR, fill: GREY, color: 'auto' } })) }),
        ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(s(v), { width: w(i) })) })),
      ],
    })
  }

  // ---------- cover ----------
  const pid = bp.project_identification || {}
  const scenario = moduleLabel || ''
  const processName = s(workshop.title) || scenario
  const idLabel = (text, hint) => cell([new Paragraph({ children: [run(text, { bold: true, size: 17 })] }), ...(hint ? [new Paragraph({ children: [run(hint, { bold: true, size: 12 })] })] : [])], { shading: { type: ShadingType.CLEAR, fill: GREY, color: 'auto' } })
  const idValue = v => cell(s(v))
  const navyBorder = { style: BorderStyle.SINGLE, size: 12, color: NAVY }
  const idTable = new Table({
    width: { size: CONTENT, type: WidthType.DXA }, columnWidths: dxa([43, 25, 28], 3), layout: TableLayoutType.FIXED,
    borders: { top: navyBorder, bottom: navyBorder, left: navyBorder, right: navyBorder, insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: '7F7F7F' }, insideVertical: { style: BorderStyle.SINGLE, size: 6, color: '7F7F7F' } },
    rows: [
      new TableRow({ children: [cell([new Paragraph({ children: [run(t.projectId, { bold: true, smallCaps: true, size: 24, color: 'FFFFFF' })] })], { columnSpan: 3, shading: { type: ShadingType.CLEAR, fill: NAVY, color: 'auto' }, margins: { top: 140, bottom: 140, left: 110, right: 110 } })] }),
      new TableRow({ children: [idLabel(t.projectName), idLabel(t.projectNumber), idLabel(t.projectType, t.projectTypeHint)] }),
      new TableRow({ children: [idValue(workshop.project_name), idValue(''), idValue(t.implementation)] }),
      new TableRow({ children: [idLabel(t.customerName), idLabel(t.customerNumber), idLabel(t.startFinish)] }),
      new TableRow({ children: [idValue(workshop.client_name), idValue(''), idValue('')] }),
      new TableRow({ children: [idLabel(t.sponsor), idLabel(t.programManager), idLabel(t.pmCustomer)] }),
      new TableRow({ children: [idValue(pid.project_sponsor), idValue(pid.program_manager), idValue(pid.project_manager_customer)] }),
      new TableRow({ children: [idLabel(t.pmSap), idLabel(t.partner), idLabel(t.pmPartner)] }),
      new TableRow({ children: [idValue(pid.project_manager_sap), idValue(pid.service_partner), idValue(pid.project_manager_service_partner)] }),
    ],
  })
  const today = new Date()
  const infoTable = grid([t.version, t.date, t.author, t.status], [['0.1', fmtDate(today, lang), s(workshop.consultant_name), t.draft + ' · ' + t.audience[audience]]], [1, 1.4, 2, 4])

  const cover = [
    new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 36, color: GOLD, space: 1 } }, spacing: { after: 600 }, children: [] }),
    new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: t.title, font: 'Arial Black', bold: true, size: 64, color: GOLD })] }),
    new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: `${t.scenario}: ${scenario.toUpperCase()}`, font: FONT, bold: true, size: 32, color: GOLD })] }),
    new Paragraph({ spacing: { after: 700 }, children: [new TextRun({ text: `${t.process}: ${processName.toUpperCase()}`, font: FONT, bold: true, size: 32, color: GOLD })] }),
    idTable,
    gap(),
    new Paragraph({ spacing: { before: 200, after: 80 }, children: [run(t.docInfo, { bold: true, size: 18, color: SLATE })] }),
    infoTable,
    ...(workshop.legacy_system ? [para(`${t.legacy}: ${s(workshop.legacy_system)}`, { spacing: { before: 120 }, run: { size: 18, color: '595959' } })] : []),
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: t.toc, font: FONT, bold: true, size: 36, color: GOLD })] }),
    new TableOfContents(t.toc, { hyperlink: true, headingStyleRange: '1-2' }),
    para(t.tocHint, { spacing: { before: 200 }, run: { size: 16, italics: true, color: '7F7F7F' } }),
  ]

  // ---------- 1 Introduction ----------
  const refRows = [
    ...(tables.sessions || []).map(x => [x.title, fmtDate(x.date, lang), t.session]),
    ...(tables.meetings || []).map(x => [x.meeting, fmtDate(x.date, lang), t.meeting]),
    ...(tables.requests || []).filter(x => ['received', 'done'].includes(x.status)).map(x => [x.item, fmtDate(x.due_date, lang), t.requested]),
  ]
  const intro = [
    h1(t.intro),
    h2(t.introSub), ...paras(bp.introduction),
    h2(t.exec), ...paras(bp.executive_summary),
    h2(t.refs), refRows.length ? grid([t.refDoc, t.refDate, t.refType], refRows, [5, 1.5, 2]) : para(t.noRefs, { run: { italics: true, color: '7F7F7F' } }),
    h2(t.howTo), ...t.howToText.map(bullet),
  ]

  // ---------- 2 Project Charter ----------
  const raid = tables.raid || []
  const charter = [
    h1(t.charter),
    h2(t.overview),
    box(t.current, t.currentHint, paras(bp.current_situation)), gap(),
    box(t.proposed, t.proposedHint, paras(bp.proposed_resolution)),
    h2(t.scope),
    box(t.solution, t.scopeHint, paras(bp.solution_description)), gap(),
    box(t.goal, '', paras(bp.project_goal)),
    h2(t.objectives),
    para(t.objectivesHint, { run: { size: 17, color: '404040' } }),
    grid([t.objective, t.measure], (bp.objectives || []).map(o => [o.objective, o.measure]), [3, 2]),
    h2(t.stakeholders),
    grid([t.name, t.organisation, t.role, t.projectRole, t.responsible],
      (tables.stakeholders || []).map(x => [x.name, x.organisation, x.function_role, x.project_role, (x.responsible_for || []).join(', ')]), [2, 2, 2, 2, 2.5]),
    h2(t.assumptions),
    box(t.assumptionsBox, '', bullets([...(bp.assumptions || []), ...raid.filter(x => x.kind === 'assumption').map(x => x.text)])), gap(),
    box(t.constraintsBox, '', bullets(bp.constraints)), gap(),
    ...(raid.some(x => x.kind === 'dependency') ? [box(t.dependencies, '', bullets(raid.filter(x => x.kind === 'dependency').map(x => x.text)))] : []),
    h2(t.risks),
    grid([t.risk, t.probability, t.impact, t.mitigation, t.status],
      raid.filter(x => x.kind === 'risk').map(x => [x.text, nice(x.probability), nice(x.impact), x.mitigation, nice(x.status)]), [3.6, 1.6, 1.3, 2.8, 1.2]),
  ]

  // ---------- 3 Business Process Requirements ----------
  const drivers = tables.drivers || []
  const processes = [
    h1(t.processes),
    para(t.processesIntro),
    ...(drivers.length ? [h2(t.painGoals), grid([t.kind, t.item, t.priority, t.kpi],
      drivers.map(x => [x.kind === 'pain' ? t.pain : t.goalKind, x.text, nice(x.priority), [x.kpi, x.baseline].filter(Boolean).join(' / ')]), [1.2, 5, 1.2, 2.5])] : []),
    ...(bp.processes || []).flatMap(pr => [
      h2([pr.area, pr.process].filter(Boolean).join(' – ')),
      box(t.asIs, '', paras(pr.as_is)), gap(),
      h3(t.requirements), ...bullets(pr.requirements),
      ...(pr.pain_points?.length ? [h3(t.painPoints), ...bullets(pr.pain_points)] : []),
      h3(t.sapConsiderations), ...paras(pr.sap_considerations),
      ...(pr.open_points?.length ? [h3(t.openPoints), ...bullets(pr.open_points)] : []),
    ]),
  ]

  // ---------- 4 Master Data Concept ----------
  const metricLabel = sizingLabels
  const sizing = (tables.sizing || []).filter(x => s(x.value))
  const mark = b => (b ? '✓' : '')
  const masterData = [
    h1(t.masterData),
    para(t.masterDataIntro),
    ...(sizing.length ? [h2(t.volumes), grid([t.metric, t.value, t.source, t.note],
      sizing.map(x => [x.custom_label || metricLabel[x.metric_id] || nice(x.metric_id), `${x.approx ? t.approx + ' ' : ''}${x.value}${x.custom_unit ? ' ' + x.custom_unit : ''}`, x.source, x.note]), [3, 1.5, 2, 3])] : []),
    ...(bp.master_data || []).flatMap(m => {
      const c = m.conversion || {}
      const convRows = [[t.volume, c.volume], [t.sourceData, c.source], [t.quality, c.quality], [t.approach, c.approach]].filter(([, v]) => s(v))
      return [
        h2(`${t.element}: ${s(m.element)}`),
        h3(t.reqExp), ...bullets(m.requirements),
        h3(t.systemsList),
        grid([t.system, t.facility, t.bu, t.replaced, t.notReplaced, t.iface, t.note],
          (m.systems || []).map(x => [x.system, x.facility, x.business_unit, mark(x.sap_treatment === 'replaced'), mark(x.sap_treatment === 'not_replaced'), mark(x.sap_treatment === 'interface'),
            [x.sap_treatment === 'unclear' ? t.unclear : '', x.note].filter(Boolean).join(' – ')]), [2.1, 1.3, 1.4, 1.35, 1.45, 1.4, 2.4]),
        h3(t.conversion),
        ...(convRows.length ? [kv(convRows)] : []),
        ...(c.fields?.length ? [new Paragraph({ spacing: { before: 120, after: 60 }, children: [run(t.fields, { bold: true })] }), ...bullets(c.fields)] : []),
        ...(!convRows.length && !c.fields?.length ? [para(t.notDiscussed, { run: { italics: true, color: '7F7F7F' } })] : []),
        ...(s(m.maintenance) ? [h3(t.maintenance), ...paras(m.maintenance)] : []),
        ...(m.open_points?.length ? [h3(t.openPoints), ...bullets(m.open_points)] : []),
      ]
    }),
  ]

  // ---------- 5–7 Registers ----------
  const gaps = (tables.gaps || []).slice().sort((a, b) => (a.seq || 0) - (b.seq || 0))
  const registers = [
    h1(t.gaps),
    grid([t.no, t.gapTitle, t.gapType, t.ricefw, t.size, t.priority, t.status, t.solutionIdea],
      gaps.map(g => [g.seq, [g.title, g.description].filter(Boolean).join(' – '), nice(g.gap_type), nice(g.ricefw), g.size, nice(g.priority), nice(g.status), g.solution_idea]), [0.7, 3.25, 1.7, 1.5, 0.75, 1.15, 1.05, 2.3]),
    h1(t.interfaces),
    grid([t.ifName, t.partnerSystem, t.direction, t.data, t.frequency, t.technology, t.status],
      (tables.interfaces || []).map(x => [x.name, x.partner_system, nice(x.direction), x.data_text, x.frequency, x.technology, nice(x.status)]), [1.9, 1.5, 1.3, 2.3, 1.4, 1.5, 1.1]),
    h1(t.forms),
    grid([t.formName, t.formKind, t.usedBy, t.frequency, t.todayIn, t.note],
      (tables.formsReports || []).map(x => [x.name, nice(x.kind), x.used_by, x.frequency, x.today_in, [x.decision, x.note].filter(Boolean).join(' – ')]), [2.5, 1, 1.6, 1.2, 1.6, 2.6]),
  ]

  // ---------- 8 Open points, 9 Sign-off ----------
  const openTodos = (tables.todos || []).filter(x => !x.done)
  const openRequests = (tables.requests || []).filter(x => !['received', 'done', 'dropped'].includes(x.status))
  const closing = [
    h1(t.next),
    h2(t.nextPhase), ...bullets(bp.next_steps),
    h2(t.actions), grid([t.action, t.owner, t.due], openTodos.map(x => [x.text, x.owner, fmtDate(x.due_date, lang)]), [5, 2, 1.4]),
    ...(openRequests.length ? [h2(t.requests), grid([t.item, t.due, t.status], openRequests.map(x => [x.item, fmtDate(x.due_date, lang), nice(x.status)]), [5, 1.4, 1.4])] : []),
    ...((tables.parking || []).length ? [h2(t.parking), ...bullets(tables.parking.map(x => x.text))] : []),
    h1(t.signoff),
    para(t.signoffText),
    grid([t.name, t.role, t.signature, t.date], [['', t.sponsor, '', ''], ['', t.pmCustomer, '', ''], ['', t.pmPartner, '', ''], ['', '', '', '']], [2.5, 2.5, 3, 1.4]),
    h2(t.history),
    grid([t.version, t.date, t.author, t.change], [['0.1', fmtDate(today, lang), s(workshop.consultant_name), t.generated]], [1, 1.4, 2, 4]),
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
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 26, color: SLATE }, paragraph: { spacing: { before: 280, after: 100 } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, bold: true, size: 21, color: SLATE }, paragraph: { spacing: { before: 200, after: 80 } } },
      ],
    },
    sections: [
      { properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1247, right: 1134 } }, titlePage: true },
        headers: { default: header }, footers: { default: footer },
        children: [...cover, ...intro, ...charter, ...processes, ...masterData, ...registers, ...closing] },
    ],
  })
  const blob = await Packer.toBlob(doc)
  const name = `Business_Blueprint_${fileBase(workshop.client_name)}_${fileBase(processName)}${lang === 'de' ? '_DE' : ''}.docx`
  if (typeof document === 'undefined') return { blob, name } // tests
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { blob, name }
}
