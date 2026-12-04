// The Explore map: the PM lifecycle as three stages the consultant walks through
// (Master data → Maintenance processes → Cost and time settlement). Leaves are the PM
// catalog objects, so a click opens the same object page as before. An object can sit in
// more than one place (a task list is master data and part of preventive maintenance);
// every place is its own node, so node ids are paths ("mp/prev/tl").
const T = (en, de) => ({ en, de })

export const MAP_TREE = [
  { id: 'md', title: T('Master data', 'Stammdaten'), kids: ['org', 'fl', 'eq', 'wc', 'tl', 'mplan', 'bom', 'mp', 'cat', 'legacy'] },
  { id: 'mp', title: T('Maintenance processes', 'Instandhaltungsprozesse'), kids: [
    { id: 'corr', title: T('Corrective', 'Korrektive Instandhaltung'), kids: ['notif', 'order', 'conf'] },
    { id: 'prev', title: T('Preventive', 'Vorbeugende Instandhaltung'), kids: ['tl', 'mplan', 'mp'] },
    'sched',
    { id: 'spares', title: T('Spare parts & refurbishment', 'Ersatzteile & Aufarbeitung'), kids: ['mat', 'purch', 'refurb'] },
    'safety', 'users', 'processes',
  ] },
  { id: 'cs', title: T('Cost and time settlement', 'Zeitrückmeldung & Kostenabrechnung'), kids: ['conf', 'cost', 'kpi'] },
]

// Flat node list for the map. Catalog objects missing from the tree (a newer catalog)
// land under Maintenance processes so nothing disappears; added objects go where the
// consultant put them.
export function mapNodes(objects, lang) {
  const byId = Object.fromEntries(objects.map(o => [o.id, o]))
  const out = [], placed = new Set()
  const walk = (n, parent) => {
    if (typeof n === 'string') {
      if (!byId[n]) return
      placed.add(n)
      out.push({ id: parent + '/' + n, parent, kind: 'obj', objectId: n, title: byId[n].title })
      return
    }
    const id = parent ? parent + '/' + n.id : n.id
    out.push({ id, parent, kind: parent ? 'group' : 'stage', title: n.title[lang] || n.title.en })
    n.kids.forEach(k => walk(k, id))
  }
  MAP_TREE.forEach(s => walk(s, null))
  const containers = new Set(out.filter(n => n.kind !== 'obj').map(n => n.id))
  for (const o of objects) {
    if (placed.has(o.id)) continue
    const parent = o.custom && containers.has(o.mapParent) ? o.mapParent : 'mp'
    out.push({ id: parent + '/' + o.id, parent, kind: 'obj', objectId: o.id, title: o.title, custom: !!o.custom })
  }
  // A stage or group with nothing under it (a Prepare workshop scoped to fewer areas) is left out.
  const hasObj = id => out.some(n => n.kind === 'obj' && n.id.startsWith(id + '/'))
  return out.filter(n => n.kind === 'obj' || hasObj(n.id))
}

export const pathOf = (nodes, id) => { const a = []; let n = nodes.find(x => x.id === id); while (n) { a.unshift(n); n = nodes.find(x => x.id === n.parent) } return a }
export const firstPlace = (nodes, objectId) => nodes.find(n => n.objectId === objectId)?.id || null
