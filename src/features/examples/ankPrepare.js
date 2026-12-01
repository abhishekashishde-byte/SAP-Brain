// Example Prepare-phase project for SAP PM: Ank GmbH replaces its "Firework" CMMS with
// SAP S/4HANA PM. Fictional company, people and data — for demos and for trying Explore.
// Creates one complete discovery workshop for the signed-in user (only Prepare data:
// no decisions, no fit-gap).
import { supabase } from '../../supabaseClient.js'

const need = r => { if (r.error) throw r.error; return r.data }
const F = (id, note, mark = 'needed') => ['field', id, { mark, ...(note ? { note } : {}) }]
const Q = (id, answer, note) => ['question', id, { answer, ...(note ? { note } : {}) }]
const T = text => ['legacy_today', 'main', { text }]

const ENTRIES = {
  org: [
    F('org.f1', 'Two plants: Werk Nord (machining & assembly) and Werk Süd (foundry).'),
    F('org.f2', 'Each plant plans its own work today. Head of Maintenance would like one central planning view.', 'clarify'),
    F('org.f3', 'Per plant: mechanical, electrical, facility; Werk Süd also has a furnace team.'),
    F('org.f5', 'Halls and buildings are used as locations in Firework.'),
    F('org.f7', 'One company in finance (SAP ECC).'),
    F('org.f8', 'One maintenance cost centre per plant in ECC controlling.'),
    Q('org.q1', 2), Q('org.q2', 'Per site'),
    Q('org.q3', '4 planners (2 per plant) and 2 maintenance supervisors.'),
    Q('org.q4', 42), Q('org.q5', 'Mechanical, electrical, facility; furnace team in the foundry.'), Q('org.q6', '25–50 %'),
  ],
  fl: [
    F('fl.f1', 'Plant > hall > line > machine position, coded like N-H2-L04.'),
    F('fl.f2'), F('fl.f6'),
    F('fl.f7', 'Criticality A/B/C is only maintained in the foundry.', 'clarify'),
    F('fl.f10', 'Cost centre per plant, taken from the location.'),
    Q('fl.q1', 'Site → hall → production line → machine position.'), Q('fl.q2', 4), Q('fl.q3', 380),
    Q('fl.q4', 'Yes', 'Facility work on halls, roofs and compressed-air network.'), Q('fl.q5', 'Yes', 'The four test benches in Werk Nord are identical.'),
    Q('fl.q6', 'The planner of each plant.'),
  ],
  eq: [
    F('eq.f1', 'Machines, vehicles (forklifts) and building equipment kept apart.'),
    F('eq.f2'),
    F('eq.f3', 'Asset number encodes type and plant: M-N-000123 (M = machine, N = Werk Nord).'),
    F('eq.f4'), F('eq.f5'), F('eq.f6', 'Kept for pumps and compressors only.'), F('eq.f7'),
    F('eq.f8', 'Acquisition values live in ECC asset accounting, not in Firework.', 'clarify'),
    F('eq.f10', 'Each asset sits at one machine position; motors and gearboxes hang under their machine.'),
    F('eq.f11', 'Foundry only.'),
    F('eq.f16', 'Warranty end date kept in the free field WARR_END.'),
    F('eq.f19', 'Statuses Active, Stored, Scrapped.'),
    F('eq.f21', 'PDF manuals attached to the asset.'),
    Q('eq.q1', 1800), Q('eq.q2', 'Whole machines; in the foundry also motors and gearboxes as separate assets.'),
    Q('eq.q3', 'Active, Stored, Scrapped — set manually by the planner.'),
    Q('eq.q4', 'Yes', 'Pump motors and gearboxes are swapped and repaired.'), Q('eq.q5', 'Yes'),
    Q('eq.q6', 'Power rating, voltage, oil type, last overhaul date.'), Q('eq.q7', 'Yes', 'Controlling asked for it; not decided.'),
    Q('eq.q8', 'Yes', 'Pumps move between the test benches.'),
    T('Firework holds all assets with a flat parent/child link; documents are attached as PDF. The numbering logic is known only to the two planners.'),
  ],
  bom: [
    Q('bom.q1', 'No', 'Only an Excel spare-parts list for the 25 compressors.'),
    Q('bom.q2', 'Manufacturer documentation.'), Q('bom.q3', 'Yes'), Q('bom.q4', 'Not decided — planners have no time today.'),
  ],
  mp: [
    F('mp.f1'), F('mp.f2'), F('mp.f3', 'Run hours on compressors.'),
    Q('mp.q1', 'Run hours on 25 compressors, furnace temperature.'), Q('mp.q2', 40),
    Q('mp.q3', ['Paper', 'Manual entry']), Q('mp.q4', 'Nothing automatic; the planner looks at the readings weekly.'),
    Q('mp.q5', 'Shift supervisor, once a week.'),
  ],
  wc: [
    Q('wc.q1', 'Mechanical, electrical, facility, furnace team.'), Q('wc.q2', '3 shifts in the foundry, 2 shifts in Werk Nord.'),
    Q('wc.q3', 'Per team'), Q('wc.q4', 'Not today. Controlling wants an average hourly rate per trade.'),
    Q('wc.q5', 'Yes'), Q('wc.q6', 'SAP HCM for payroll; no time recording linked to maintenance.'),
  ],
  cat: [
    F('cat.f2', 'About 60 damage codes.'), F('cat.f3', 'No cause codes today.', 'clarify'),
    Q('cat.q1', 'About 60 damage codes, no cause or activity codes.'), Q('cat.q2', 'Partly'),
    Q('cat.q3', 'Top 10 failures per line and month.'), Q('cat.q4', 'Yes'),
  ],
  notif: [
    F('notif.f1', 'Request types: breakdown, defect, facility request.'),
    F('notif.f2'), F('notif.f3'), F('notif.f4'), F('notif.f6'),
    F('notif.f8', 'Downtime is only written in the text.', 'clarify'),
    F('notif.f9'),
    Q('notif.q1', 'Shift leaders and operators — about 120 people.'), Q('notif.q2', ['Phone', 'Email', 'Paper']),
    Q('notif.q3', 650), Q('notif.q4', 'Yes', 'The planner checks each request before a work order is created.'),
    Q('notif.q5', 'Yes'), Q('notif.q6', 'No'),
    T('Requests come by phone or e-mail; the planner types them into Firework as requests and converts them into work orders.'),
  ],
  order: [
    F('order.f1', 'Work order types: breakdown, corrective, preventive, project.'),
    F('order.f3'), F('order.f4'), F('order.f5'), F('order.f6'),
    F('order.f9', 'Several steps per job, but no planned hours.'),
    F('order.f11', 'Parts are issued from the Firework store to the work order.'),
    F('order.f12', 'Contractor purchase requisitions are typed into SAP ECC by hand.'),
    F('order.f17', 'Waiting for parts, waiting for contractor.'),
    F('order.f18', 'A4 job card printed for every work order.'),
    Q('order.q1', 'Several steps'), Q('order.q2', 'Breakdown, corrective, preventive, small jobs, projects.'),
    Q('order.q3', 'The planner plans; the supervisor releases.'), Q('order.q4', 'Yes', 'Above 5,000 EUR the plant manager approves.'),
    Q('order.q5', 'Planner types a requisition into SAP ECC; central purchasing orders.'), Q('order.q6', 'Yes — samples requested.'),
    T('About 900 work orders a month. Parts and contractor costs are known only in ECC; Firework shows no costs.'),
  ],
  conf: [
    F('conf.f2', 'Hours written on the job card, typed in by the planner.'), F('conf.f4'), F('conf.f7'),
    F('conf.f8', 'Goods issue booked in Firework store.'), F('conf.f12'),
    Q('conf.q1', 'Technician'), Q('conf.q2', 'Paper'), Q('conf.q3', 'No'),
    Q('conf.q4', 'SAP HCM, not linked to maintenance.'), Q('conf.q5', 'No'), Q('conf.q6', 'Rarely.'),
  ],
  tl: [
    Q('tl.q1', 220), Q('tl.q2', 'Mixed'), Q('tl.q3', 'No', 'Times only on some checklists, never parts.'),
    Q('tl.q4', 'Yes', 'Cranes, pressure vessels, fire doors — tracked in Excel by HSE.'),
    Q('tl.q5', 'Planner writes; HSE approves the statutory ones.'),
  ],
  mplan: [
    F('mplan.f1', 'Time-based and run-hour based.'), F('mplan.f2'),
    Q('mplan.q1', 650), Q('mplan.q2', ['Time interval', 'Counter / meter', 'Weekday-based (e.g. 2nd Tuesday)']),
    Q('mplan.q3', 'Actual completion'), Q('mplan.q4', '14 days ahead.'), Q('mplan.q5', 'The planner of each plant.'),
    Q('mplan.q6', 'Yes, ±7 days.'),
  ],
  sched: [
    Q('sched.q1', 'Weekly schedule in Excel / board'), Q('sched.q2', 'No'), Q('sched.q3', 'Named person'),
    Q('sched.q4', 'Yes', 'Planning meeting every Thursday.'),
    Q('sched.q5', 'Foundry shutdown of two weeks in August, planned in MS Project.'), Q('sched.q6', 'No'),
  ],
  mat: [
    F('mat.f1'), F('mat.f2'), F('mat.f3'), F('mat.f5'), F('mat.f6', 'Three stores: Nord, Süd, central tool store.'), F('mat.f7'),
    F('mat.f9', 'Min/max quantities in Firework.'),
    F('mat.f15', 'Critical spares only marked in a comment.', 'clarify'),
    Q('mat.q1', 6500), Q('mat.q2', 'Several stores'), Q('mat.q3', 'No', 'Spare parts are expensed when received.'),
    Q('mat.q4', 'Storekeeper by min/max list in Firework.'), Q('mat.q5', 'Yes'), Q('mat.q6', 'Yes'),
  ],
  purch: [
    F('purch.f1', 'Purchase requisitions are typed into SAP ECC by hand.'),
    Q('purch.q1', 'Central purchasing'), Q('purch.q2', 'SAP ECC 6.0 (MM) for purchasing and goods receipt.'),
    Q('purch.q3', 'Up to 2,500 EUR planner; above that the plant manager.'),
    Q('purch.q4', 'Ordered by phone, purchase order created afterwards.'), Q('purch.q5', 'Yes'),
    Q('purch.q6', 'Stores book goods receipts in ECC; invoices by accounts payable.'),
  ],
  refurb: [
    Q('refurb.q1', 'Pump motors, gearboxes.'), Q('refurb.q2', 'Both'), Q('refurb.q3', 'No'),
    Q('refurb.q4', 'Excel list kept by the storekeeper.'), Q('refurb.q5', 120), Q('refurb.q6', 'Yes'),
  ],
  cost: [
    Q('cost.q1', 'Monthly Excel combining ECC controlling reports and a Firework export.'), Q('cost.q2', 'Yes'),
    Q('cost.q3', 'No'), Q('cost.q4', 'Yes'), Q('cost.q5', 'No'),
  ],
  safety: [
    Q('safety.q1', 'Yes'), Q('safety.q2', 'Hot work, electrical work, confined space (furnaces).'),
    Q('safety.q4', 'HSE issues paper permits; the supervisor signs.'), Q('safety.q5', 'Yes'), Q('safety.q6', 'No'),
    Q('safety.q7', 80),
  ],
  users: [
    Q('users.q1', '4 planners, 2 supervisors, 42 technicians, 3 storekeepers, about 120 requesters.'),
    Q('users.q2', ['Shared PC', 'Phone']), Q('users.q3', 'Partial'), Q('users.q5', 'German, English, Polish.'),
  ],
  kpi: [
    F('kpi.f2'), F('kpi.f3'), F('kpi.f6'),
    Q('kpi.q1', 'Monthly downtime and PM compliance report (Excel).'), Q('kpi.q2', 'Foundry availability above 92 %.'),
    Q('kpi.q3', 'Downtime, PM compliance, contractor spend.'),
  ],
  legacy: [
    Q('legacy.q1', 'Firework CMMS 7.2, on-premise since 2012.'), Q('legacy.q2', '1–2 years'), Q('legacy.q3', 'Medium'),
    Q('legacy.q4', 'IT (Firework administrator) together with the planners.'),
  ],
}

const PROCESSES = [
  ['jobs.p1', 'valid', 'daily', 'Night', 'IT', 'Firework creates due preventive work orders every night.'],
  ['jobs.p2', 'valid', 'weekly', 'Monday', 'Storekeeper', 'Min/max reorder list printed from Firework.'],
  ['jobs.p8', 'valid', 'daily', 'Morning', 'Planner', 'Job cards printed for the day.'],
  ['corr.p1', 'valid', 'event_driven', null, 'Shift supervisor', 'Breakdowns reported by phone; technician goes directly, work order typed in afterwards.'],
  ['corr.p2', 'valid', 'on_demand', null, 'Planner', null],
  ['corr.p3', 'valid', 'on_demand', null, 'Technician', 'Small jobs are written on a list and entered weekly.'],
  ['corr.p5', 'valid', 'on_demand', null, 'Facility team', null],
  ['prev.p1', 'valid', 'daily', null, 'Planner', null],
  ['prev.p2', 'valid', 'weekly', null, 'Planner', 'Run hours of compressors.'],
  ['prev.p6', 'valid', 'yearly', null, 'HSE', 'Cranes and pressure vessels — Excel list outside Firework.'],
  ['prev.p7', 'clarify', null, null, 'QA', 'Calibration of measuring equipment is done by QA in its own Excel.'],
  ['prev.p8', 'valid', 'yearly', 'August', 'Head of Maintenance', 'Two-week foundry shutdown, planned in MS Project.'],
  ['prev.p9', 'valid', 'monthly', null, 'Planner', 'Some checks on the 2nd Tuesday of the month.'],
  ['spares.p1', 'valid', 'on_demand', null, 'Workshop Nord', 'Pump motors repaired in-house.'],
  ['spares.p2', 'valid', 'on_demand', null, 'Storekeeper', 'Gearboxes sent to the vendor for repair.'],
  ['spares.p5', 'valid', 'on_demand', null, 'Planner', 'Phone order first, purchase order afterwards.'],
  ['spares.p7', 'valid', 'yearly', 'December', 'Storekeeper', null],
  ['ext.p1', 'valid', 'on_demand', null, 'Planner', null],
  ['ext.p2', 'valid', 'on_demand', null, 'Purchasing', 'Framework contracts with 3 contractors.'],
  ['ext.p5', 'valid', 'on_demand', null, 'Plant manager', 'Approval above 5,000 EUR.'],
  ['ops.p1', 'valid', 'on_demand', null, 'HSE', 'Paper permits.'],
  ['ops.p3', 'valid', 'weekly', 'Thursday', 'Planners & supervisors', null],
  ['assets.p2', 'valid', 'on_demand', null, 'Planner', 'Pumps between test benches.'],
]

export async function createAnkExample(userId, consultantName = '') {
  const day = d => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)
  const w = await supabase.from('discovery_workshops').insert({
    owner_id: userId, client_name: 'Ank GmbH', title: 'SAP PM Discovery Workshop (example)', project_name: 'Firework to SAP S/4HANA PM',
    consultant_name: consultantName, call_date: day(-7), start_time: '09:00', end_time: '16:30',
    participants: 'Head of Maintenance, planners Werk Nord and Werk Süd, IT (Firework), Controlling, Purchasing',
    legacy_system: 'Firework CMMS 7.2', catalog_id: 'sap-pm-discovery', status: 'done', client_language: 'en',
  }).select('*').single().then(need)
  const wid = w.id
  try {
    const ins = (table, rows) => rows.length ? supabase.from(table).insert(rows.map(r => ({ workshop_id: wid, ...r }))).select('*').then(need) : []

    const entries = Object.entries(ENTRIES).flatMap(([object_id, list]) => list.map(([item_type, item_id, value]) => ({ object_id, item_type, item_id, value, is_internal: false })))
    // Prepare is finished: every object was discussed.
    entries.push(...Object.keys(ENTRIES).concat('safety').filter((x, i, a) => a.indexOf(x) === i).map(object_id => ({ object_id, item_type: 'object_status', item_id: 'main', value: { status: 'done' }, is_internal: false })))
    await ins('discovery_entries', entries)

    const [fw, ecc, xls] = await ins('discovery_source_systems', [
      { name: 'Firework CMMS', system_type: 'non_sap_cmms', version: '7.2', owner: 'IT – Firework administrator', notes: 'On-premise since 2012; assets, work orders, PM schedules, store.' },
      { name: 'SAP ECC 6.0', system_type: 'sap_ecc', version: 'EHP8', owner: 'IT – SAP team', notes: 'Finance, controlling, purchasing, HCM payroll.' },
      { name: 'Excel lists', system_type: 'excel_access', version: null, owner: 'HSE / QA', notes: 'Statutory inspections, calibration, refurbishment tracking.' },
    ])
    const src = (ids, note, not_maintained = false) => ({ source_system_ids: ids, note, not_maintained })
    const sources = {
      org: src([fw.id, ecc.id]), fl: src([fw.id]), eq: src([fw.id]), bom: src([xls.id], 'Compressors only.'), mp: src([fw.id, xls.id]),
      wc: src([], 'No teams or work centres in Firework — technicians are assigned by name.', true),
      cat: src([fw.id]), notif: src([fw.id]), order: src([fw.id]), conf: src([fw.id]), tl: src([fw.id], 'Word documents attached.'), mplan: src([fw.id]),
      sched: src([xls.id], 'Weekly Excel plan.'), mat: src([fw.id]), purch: src([ecc.id]), refurb: src([xls.id]), cost: src([ecc.id]),
      safety: src([], 'Paper permits.', false), kpi: src([xls.id]),
    }
    await ins('discovery_object_sources', Object.entries(sources).map(([object_id, v]) => ({ object_id, ...v })))

    await ins('discovery_legacy_fields', [
      ['eq', 'ASSET_NO', 'Asset number with type and plant prefix (M-N-000123)', 'yes'],
      ['eq', 'WARR_END', 'Warranty end date', 'yes'],
      ['eq', 'CRIT', 'Criticality A/B/C (foundry only)', 'partly'],
      ['eq', 'OIL_TYPE', 'Lubricant type', 'yes'],
      ['fl', 'LOC_CODE', 'Location code plant-hall-line', 'yes'],
      ['order', 'WO_CAT', 'Work order category (breakdown, corrective, PM, project)', 'yes'],
      ['notif', 'DOWNTIME_TXT', 'Downtime written as free text', 'partly'],
      ['mat', 'MIN_QTY / MAX_QTY', 'Reorder levels per store', 'yes'],
      ['mat', 'BIN', 'Storage bin', 'yes'],
    ].map(([object_id, source_field, meaning, used_today], i) => ({ object_id, source_system_id: fw.id, source_field, meaning, used_today, sort_order: i })))

    await ins('discovery_process_entries', PROCESSES.map(([process_id, status, frequency, run_window, responsible, today]) => ({ process_id, status, frequency, run_window, responsible, today })))

    const people = await ins('discovery_stakeholders', [
      ['Petra Lang', 'client', 'Head of Maintenance', 'sponsor', ['org', 'kpi'], true],
      ['Jonas Weber', 'client', 'Maintenance planner Werk Nord', 'key_user', ['eq', 'order', 'mplan'], true],
      ['Murat Kaya', 'client', 'Maintenance planner Werk Süd', 'key_user', ['fl', 'notif', 'sched'], true],
      ['Sabine Roth', 'client', 'IT – Firework administrator', 'it', ['legacy'], true],
      ['Thomas Brandt', 'client', 'Controlling', 'finance', ['cost'], true],
      ['Elena Nowak', 'client', 'Purchasing', 'purchasing', ['purch', 'mat'], false],
    ].map(([name, organisation, function_role, project_role, responsible_for, present], i) => ({ name, organisation, function_role, project_role, responsible_for, present, sort_order: i })))
    const who = n => people.find(p => p.name === n)?.id || null

    await ins('discovery_drivers', [
      ['pain', 'Purchase requisitions are typed twice (Firework → SAP ECC).', 'must', 'Jonas Weber', ['purch', 'order']],
      ['pain', 'No labour cost on work orders.', 'should', 'Thomas Brandt', ['cost', 'conf']],
      ['pain', 'Statutory inspections are tracked in Excel outside the CMMS.', 'must', 'Petra Lang', ['tl', 'mplan']],
      ['pain', 'Downtime only in free text — no reliable availability figure.', 'should', 'Murat Kaya', ['notif', 'kpi']],
      ['goal', 'One system for maintenance, stores and purchasing.', 'must', 'Petra Lang', ['order', 'mat', 'purch']],
      ['goal', 'PM compliance above 90 %.', 'should', 'Petra Lang', ['mplan', 'kpi']],
      ['goal', 'Technicians confirm work on a phone or tablet.', 'could', 'Murat Kaya', ['conf', 'users']],
    ].map(([kind, text, priority, by, affected], i) => ({ kind, text, priority, raised_by: who(by), affected, sort_order: i })))

    await ins('discovery_sizing', [
      ['sites', 2], ['locations', 380], ['assets', 1800], ['pm_schedules', 650], ['checklists', 220], ['meters', 40], ['orders_month', 900],
      ['requests_month', 650], ['spare_parts', 6500], ['stores', 3], ['suppliers', 140], ['technicians', 42], ['planners', 4], ['requesters', 120], ['history_years', 3],
    ].map(([metric_id, value]) => ({ metric_id, value, approx: ['locations', 'orders_month', 'requests_month', 'spare_parts', 'suppliers', 'requesters'].includes(metric_id), source: 'client' })))

    const requests = await ins('discovery_requests', [
      ['Asset list export from Firework', 'eq', 'excel', 'Sabine Roth', 7],
      ['Sample job card prints', 'order', 'sample_print', 'Jonas Weber', 7],
      ['PM schedule list with next due dates', 'mplan', 'excel', 'Jonas Weber', 10],
      ['Damage code list', 'cat', 'excel', 'Murat Kaya', 10],
      ['Statutory inspection list (cranes, pressure vessels)', 'tl', 'excel', 'Petra Lang', 14],
    ].map(([item, related_id, format, from, due]) => ({ item, related_id, format, from_stakeholder: who(from), due_date: day(due), status: 'open' })))

    await ins('discovery_parking', [
      { text: 'Mobile app for technicians — at go-live or later?', context_id: 'users', status: 'parked' },
      { text: 'Energy monitoring of the furnaces', context_id: 'mp', status: 'parked' },
    ])
    await ins('discovery_todos', [
      { object_id: 'org', text: 'Clarify central vs. per-plant planning with the Head of Maintenance', owner: 'Consultant', due_date: day(5) },
      { object_id: 'eq', text: 'Confirm with Controlling whether equipment is linked to fixed assets', owner: 'Thomas Brandt', due_date: day(7) },
      { object_id: 'tl', text: 'Check the calibration process with QA', owner: 'Consultant', due_date: day(10) },
    ])
    await ins('discovery_interfaces', [
      { name: 'Purchase requisitions to SAP ECC', partner_system: 'SAP ECC 6.0', direction: 'out', related_id: 'purch', data_text: 'Requisitions for parts and contractor services', frequency: 'Daily', technology: 'manual', exists_today: 'yes', owner_stakeholder: who('Jonas Weber') },
      { name: 'Run-hour readings from compressor PLCs', partner_system: 'PLC / SCADA', direction: 'in', related_id: 'mp', data_text: 'Run hours of 25 compressors', frequency: 'Daily', technology: 'unknown', exists_today: 'planned' },
      { name: 'Personnel list from SAP HCM', partner_system: 'SAP HCM', direction: 'in', related_id: 'wc', data_text: 'Technicians and shifts', frequency: 'Monthly', technology: 'file', exists_today: 'no' },
    ])
    await ins('discovery_forms_reports', [
      { name: 'Work order job card (A4)', kind: 'form', related_id: 'order', used_by: 'Technicians', frequency: 'Daily', today_in: 'Firework', request_id: requests.find(r => r.related_id === 'order')?.id || null },
      { name: 'Monthly downtime and PM compliance report', kind: 'report', related_id: 'kpi', used_by: 'Head of Maintenance', frequency: 'Monthly', today_in: 'Excel' },
      { name: 'Spare part bin labels', kind: 'label', related_id: 'mat', used_by: 'Storekeepers', frequency: 'On demand', today_in: 'Firework' },
    ])
    await ins('discovery_raid', [
      { kind: 'risk', text: 'The Firework asset hierarchy is built differently in the two plants.', related_id: 'fl', probability: 'medium', impact: 'high', mitigation: 'Data cleansing workshop with both planners before migration.', owner_stakeholder: who('Sabine Roth') },
      { kind: 'assumption', text: 'Finance and purchasing move to S/4HANA in the same release.', related_id: 'purch', probability: 'medium', impact: 'high' },
      { kind: 'dependency', text: 'HSE provides permit types and approvers.', related_id: 'safety', probability: 'low', impact: 'medium' },
    ])
  } catch (e) {
    await supabase.from('discovery_workshops').delete().eq('id', wid)
    throw e
  }
  return w
}
