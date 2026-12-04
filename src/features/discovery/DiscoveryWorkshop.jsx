import { SectionTabs, SectionBar } from '../../components/SectionNav.jsx'
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { discoveryCatalog, discoveryCounts, activeModule, activeModuleKey, moduleKeyFor, MODULE_STORAGE_KEY, DISCOVERY_MODULES, scopeIncludes, decisionsEnabled, withoutDecisions } from './catalog.js'
import { loadWorkshops,createWorkshop,updateWorkshop,removeWorkshop,loadEntries,loadTodos,createTodo,updateTodo,removeTodo,entryKey,createEntryQueue,saveEntry,saveMinutes,loadMinutes,loadSourceSystems,addSourceSystem,changeSourceSystem,deleteSourceSystem,loadObjectSources,saveObjectSources,loadLegacyFields,createLegacyField,updateLegacyField,deleteLegacyField,loadProcessEntries,createProcessQueue,loadHints,reviewHint,updateHint } from './data.js'
import './DiscoveryWorkshop.css'
import {SourceSystemList,ObjectSourcePicker} from './SourceSystems.jsx'
import LegacyFieldsGrid from './LegacyFieldsGrid.jsx'
import ProcessJobs from './ProcessJobs.jsx'
import {LegacyImportPanel,LegacyHintsPanel} from './LegacyImport.jsx'
import {processCatalog} from './processCatalog.js'
import {exportCSV,exportJSON,exportMarkdown,exportXLSX,printReport,exportScopePack} from './exports.js'
import {coverageByArea,downloadStatusReport} from './statusReport.js'
import {downloadBlueprint} from './blueprintWord.js'
const AnonymiseDialog=lazy(()=>import('../explore/AnonymiseDialog.jsx'))
import {SIZING_METRICS} from './firstCallData.js'
import FirstCall,{FIRST_CALL_SECTIONS} from './FirstCall.jsx'
import {loadFirstCall,addFirstCall,removeFirstCall,createFirstCallQueue,SIZING_LINKS} from './firstCallData.js'
import FitGap from './FitGap.jsx'
import {loadScopingP1,addGap,editGap,deleteGap,ignoreCandidate,unignoreCandidate,loadScopingInventories,addInventory,editInventory,deleteInventory} from './scopingData.js'
import ScopingInventory from './ScopingInventory.jsx'
import {createNextSession,loadEngagementSessions,loadPreviousEntries} from './seriesData.js'
import {CarryoverReview,EngagementTimeline} from './Series.jsx'
import {loadTemplates,saveTemplate,editTemplate,deleteTemplate,templateItems} from './templateData.js'
import {TemplateLibrary,TemplateSuggestions} from './Templates.jsx'
import {localizeObject,getAreaTitle,germanHoverText,germanCatalogStatus} from './i18n.js'
import Transcripts,{describeValue} from './Transcripts.jsx'
import Correction from './Correction.jsx'
import {loadTranscripts,loadTranscriptSuggestions,updateTranscriptSuggestion,uploadTranscript} from './transcriptData.js'
const REPORT_CORRECTION_TITLE='Corrections from status report'
import Finder from './Finder.jsx'
import {buildContentRows} from './contentSearch.js'
import {WaniLogo} from '../../pages/Login.jsx'
import ExploreMap from '../explore/ExploreMap.jsx'
import {mapNodes} from '../explore/exploreMap.js'

const today=()=>new Date().toLocaleDateString('en-CA')
const emptyForm=()=>({client_name:'',title:activeModule.label+' Discovery Workshop',project_name:'',consultant_name:'',call_date:today(),start_time:'',end_time:'',participants:'',legacy_system:'',scope_areas:discoveryCatalog.areas.map(a=>a.id)})
const inputTypes={yesno:['Yes','No','Unsure']}
const markCycle=['','needed','not_needed','clarify']
const statuses=['not_started','in_progress','done','out_of_scope']
const labels={needed:'Needed',not_needed:'Not needed',clarify:'Clarify',not_started:'Not started',in_progress:'In progress',done:'Done',out_of_scope:'Out of scope'}
const eKey=(o,t,id)=>entryKey(o,t,id)
// Drawn icons (not font characters) so every mark sits exactly in the centre of its light.
function StatusGlyph({mark}){
 const common={width:11,height:11,viewBox:'0 0 12 12',fill:'none',stroke:'currentColor',strokeWidth:2.2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,style:{display:'block'}}
 if(mark==='needed')return <svg {...common}><polyline points="2.5 6.4 5 8.8 9.6 3.4"/></svg>
 if(mark==='not_needed')return <svg {...common}><line x1="3.2" y1="3.2" x2="8.8" y2="8.8"/><line x1="8.8" y1="3.2" x2="3.2" y2="8.8"/></svg>
 if(mark==='clarify')return <svg {...common} strokeWidth={2}><path d="M4.1 4.3a2 2 0 1 1 2.9 1.8c-.6.3-1 .8-1 1.4v.4"/><circle cx="6" cy="10" r=".4" fill="currentColor"/></svg>
 return <svg {...common} stroke="none"><circle cx="6" cy="6" r="1.4" fill="currentColor"/></svg>
}
function Section({title,count,children,open=true,id,summary}){const ref=useRef(null);useEffect(()=>{if(open&&ref.current)ref.current.open=true},[]);return <details ref={ref} id={id} className="dw-section"><summary>{title}{summary&&<span className="dw-section-progress">{summary}</span>}<span className="dw-count">{count}</span></summary><div className="dw-section-body">{children}</div></details>}

function CompactField({field, value={}, onChange, presenter}) {
 const [editing,setEditing]=useState(false)
 const noteRef=useRef(null)
 const cycle=()=>onChange({...value,mark:markCycle[(markCycle.indexOf(value.mark||'')+1)%markCycle.length]})
 useEffect(()=>{if(editing)noteRef.current?.focus()},[editing])
 return <div id={field.id?'dw-i-'+field.id:undefined} className={`dw-compact-field ${value.mark?'dw-compact-'+value.mark:''}`}>
  <div className="dw-compact-row">
   <button type="button" className={`dw-compact-status dw-compact-status-${value.mark||'none'}`}
     title={`${value.mark?labels[value.mark]:'Unmarked'} — click to change status`}
     aria-label={`${field.label}: ${value.mark?labels[value.mark]:'Unmarked'}. Click to change status`} onClick={cycle}>
     <span className={`dw-status-light dw-status-light-${value.mark||'none'}`} aria-hidden="true"><StatusGlyph mark={value.mark}/></span>
    </button>
   <div className="dw-compact-name"><span>{field.label}</span>{value.note?.trim()&&<small className="dw-compact-preview" title={value.note}>{value.note}</small>}</div>
   <span className="dw-compact-tier">{field.tier==='optional'?'Optional':''}</span>
   {!presenter&&<button type="button" className={`dw-compact-note-toggle ${value.note?.trim()?'dw-note-saved':''}`} onClick={()=>setEditing(x=>!x)} aria-expanded={editing} aria-label={`${editing?'Close':'Edit'} note for ${field.label}`} title="Field note">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4 10.5-10.5Z"/></svg>
   </button>}
  </div>
  {editing&&!presenter&&<div className="dw-compact-editor"><label>Note for {field.label}</label><textarea ref={noteRef} rows="2" value={value.note||''} placeholder="Add a short note…" onChange={e=>onChange({...value,note:e.target.value})}/><button type="button" onClick={()=>setEditing(false)}>Done</button></div>}
 </div>
}

function MoreMenu({items}){
 const [open,setOpen]=useState(false)
 const ref=useRef(null)
 useEffect(()=>{if(!open)return;const close=e=>{if(!ref.current?.contains(e.target))setOpen(false)};const esc=e=>{if(e.key==='Escape')setOpen(false)};document.addEventListener('mousedown',close);document.addEventListener('keydown',esc);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',esc)}},[open])
 return <div className="dw-more" ref={ref}><button type="button" className="dw-button dw-icon-button" aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(o=>!o)} title="More actions">More<span aria-hidden="true">▾</span></button>
  {open&&<div className="dw-more-menu" role="menu">{items.map(([label,hint,fn,desktopOnly])=><button key={label} role="menuitem" type="button" className={desktopOnly?'dw-desktop-only':undefined} onClick={()=>{setOpen(false);fn()}}><strong>{label}</strong><small>{hint}</small></button>)}</div>}</div>
}
// Shows a transcript finding right at the field/question/decision it concerns, with Apply / Reject.
function TxHint({items,onApply,onReject,busy,session,onCorrected}){
 const [correcting,setCorrecting]=useState(null)
 if(!items?.length)return null
 return <div className="dw-tx-hints">{items.map(s=>correcting===s.id?<div key={s.id} className="dw-tx-hint dw-tx-correcting"><Correction s={s} session={session} onCancel={()=>setCorrecting(null)} onSaved={async(u,applyNow)=>{setCorrecting(null);await onCorrected(u,applyNow)}}/></div>:<div key={s.id} className={`dw-tx-hint dw-tx-${s.confidence}`}>
  <div className="dw-tx-hint-text"><span className="dw-tx-label">From transcript · {s.confidence} confidence</span><strong>{describeValue(s.kind,s.payload,{metric:new Map()})}</strong><em>“{s.quote}”</em></div>
  <div className="dw-tx-hint-actions"><button type="button" className="dw-button dw-primary" disabled={busy===s.id} onClick={()=>onApply(s)}>Apply</button><button type="button" className="dw-button" disabled={busy===s.id} onClick={()=>setCorrecting(s.id)}>Correct</button><button type="button" className="dw-button dw-button-quiet" disabled={busy===s.id} onClick={()=>onReject(s)}>Reject</button></div>
 </div>)}</div>
}
const STATUS_DOT={not_started:'none',in_progress:'progress',done:'done',out_of_scope:'out'}
function NoteInput({label,value,onChange,internal,onInternal,placeholder='Add notes here…'}) {
 return <div className="dw-note"><label>{label}</label>{onInternal&&<label className="dw-internal"><input type="checkbox" checked={!!internal} onChange={e=>onInternal(e.target.checked)}/> Internal only</label>}
 <textarea rows="2" value={value||''} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></div>
}
function QuestionEditor({item,display=item,value={},onChange,linkedSizing=null}) {
 const v=value.answer??(item.type==='multi'?[]:'')
 const set=answer=>onChange({...value,answer})
 const options=item.type==='yesno'?inputTypes.yesno:item.options||[]
 return <div className="dw-item"><div className="dw-item-title" title={display.text!==item.text?item.text:undefined}>{display.text}{linkedSizing!==null&&linkedSizing!==undefined&&linkedSizing!==''&&<span className="dw-count" title="Linked to Sizing & volumes"> ↔ Sizing: {linkedSizing}</span>}</div>
 {['yesno','single'].includes(item.type)&&<div className="dw-choice">{[...options,'Other…'].map(opt=><button key={opt} type="button" className={v===opt?'selected':''} onClick={()=>set(opt)}>{display.options?.[options.indexOf(opt)]||opt}</button>)}</div>}
 {item.type==='multi'&&<div className="dw-choice">{[...options,'Other…'].map(opt=><button key={opt} className={Array.isArray(v)&&v.includes(opt)?'selected':''} onClick={()=>set(Array.isArray(v)?v.includes(opt)?v.filter(x=>x!==opt):[...v,opt]:[opt])}>{display.options?.[options.indexOf(opt)]||opt}</button>)}</div>}
 {((Array.isArray(v)&&v.includes('Other…'))||v==='Other…')&&<input className="dw-input" aria-label="Other answer" placeholder="Please specify" value={value.other||''} onChange={e=>onChange({...value,other:e.target.value})}/>}
 {item.type==='number'&&<div className="dw-inline"><input className="dw-input" aria-label={item.text} type="number" value={v} onChange={e=>set(e.target.value===''?'':Number(e.target.value))}/><label><input type="checkbox" checked={!!value.approx} onChange={e=>onChange({...value,approx:e.target.checked})}/> Approx.</label></div>}
 {item.type==='text'&&<textarea rows="2" aria-label={item.text} value={v} onChange={e=>set(e.target.value)} placeholder="Record customer's answer…"/>}
 <details className="dw-mini-note"><summary>+ Note</summary><textarea rows="2" value={value.note||''} onChange={e=>onChange({...value,note:e.target.value})} placeholder="Additional context…"/></details></div>
}
function DecisionEditor({item,display=item,value={},onChange,stakeholders=[]}) {
 return <div className="dw-item" id={'dw-i-'+item.id}><div className="dw-item-title" title={display.text!==item.text?item.text:undefined}>{display.text}</div><div className="dw-choice">{[...item.options,'Other…'].map(opt=><button key={opt} className={value.choice===opt?'selected':''} onClick={()=>onChange({...value,choice:opt,status:'decided',decided_at:value.decided_at||new Date().toLocaleDateString('en-CA')})}>{display.options?.[item.options.indexOf(opt)]||opt}</button>)}</div>
 {value.choice==='Other…'&&<input className="dw-input" placeholder="Custom decision" value={value.other||''} onChange={e=>onChange({...value,other:e.target.value})}/>}
 <div className="dw-inline"><label>Decision status <select value={value.status||'open'} onChange={e=>onChange({...value,status:e.target.value,decided_at:e.target.value==='decided'?(value.decided_at||new Date().toLocaleDateString('en-CA')):value.decided_at})}><option value="open">Open</option><option value="decided">Decided</option></select></label><label>Decided by <select value={value.decided_by||''} onChange={e=>onChange({...value,decided_by:e.target.value||null})}><option value="">Not recorded</option>{stakeholders.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label><label>Decision date <input type="date" value={value.decided_at||''} onChange={e=>onChange({...value,decided_at:e.target.value||null})}/></label></div><textarea rows="2" placeholder="Rationale / decision notes…" value={value.rationale||''} onChange={e=>onChange({...value,rationale:e.target.value})}/></div>
}
export default function DiscoveryWorkshop({session}) {
 const [workshops,setWorkshops]=useState([])
 const [templates,setTemplates]=useState([])
 const [selectedTemplate,setSelectedTemplate]=useState(null)
 const [templateOpen,setTemplateOpen]=useState(false)
 const [workshop,setWorkshop]=useState(null)
 const [engagementSessions,setEngagementSessions]=useState([])
 const [previousEntries,setPreviousEntries]=useState([])
 const [carryoverOpen,setCarryoverOpen]=useState(false)
 const [onlyCarried,setOnlyCarried]=useState(false)
 const [nextDate,setNextDate]=useState('')
 const [nextOpen,setNextOpen]=useState(false)
 const [sourceSystems,setSourceSystems]=useState([])
 const [objectSources,setObjectSources]=useState({})
 const [legacyFields,setLegacyFields]=useState([])
 const [legacyHints,setLegacyHints]=useState([])
 const [firstCall,setFirstCall]=useState({stakeholders:[],drivers:[],sizing:[],requests:[],parking:[]})
 const [firstTab,setFirstTab]=useState(null)
 const [scopingTab,setScopingTab]=useState(null)
 const [emailOpen,setEmailOpen]=useState(false)
 const [gaps,setGaps]=useState([])
 const [inventories,setInventories]=useState({interfaces:[],forms_reports:[],raid:[]})
 const [transcripts,setTranscripts]=useState([])
 const [transcriptSuggestions,setTranscriptSuggestions]=useState([])
 const [ignoredGaps,setIgnoredGaps]=useState([])
 const [firstPending,setFirstPending]=useState(0)
 const [parkOpen,setParkOpen]=useState(false)
 const [parkText,setParkText]=useState('')
 const [processEntries,setProcessEntries]=useState({})
 const [showProcesses,setShowProcesses]=useState(false)
 const [processPending,setProcessPending]=useState(0)
 const [form,setForm]=useState(emptyForm())
 const [mode,setMode]=useState('list')
 const [entries,setEntries]=useState({})
 const [todos,setTodos]=useState([])
 const [selectedId,setSelectedId]=useState(discoveryCatalog.objects[0].id)
 const [presenter,setPresenter]=useState(false)
 const [showOptional,setShowOptional]=useState(false)
 const [mobileNav,setMobileNav]=useState(false)
 const [scope,setScope]=useState('all')
 const [search,setSearch]=useState('')
 const [error,setError]=useState('')
 const [loading,setLoading]=useState(true)
 const [pending,setPending]=useState(0)
 const [savingMeta,setSavingMeta]=useState(false)
 const [newTodo,setNewTodo]=useState('')
 const [audience,setAudience]=useState('client')
 const [reportBusy,setReportBusy]=useState(false)
 const [bpBusy,setBpBusy]=useState(false)
 const [wbBusy,setWbBusy]=useState(false)
 const [anonOpen,setAnonOpen]=useState(false)
 const [exampleBusy,setExampleBusy]=useState(false)
 async function makeExample(){
  setExampleBusy(true);setError('')
  try{const {createAnkExample}=await import('../examples/ankPrepare.js');const w=await createAnkExample(userId,session?.user?.user_metadata?.full_name||'');location.href='/discovery?module=pm&workshop='+encodeURIComponent(w.id)}
  catch(e){setError('The example project could not be created: '+e.message);setExampleBusy(false)}
 }
 const [corrBusy,setCorrBusy]=useState(false)
 const [corrections,setCorrections]=useState(null)
 const [corrPicked,setCorrPicked]=useState({})
 const [autoAnalyseId,setAutoAnalyseId]=useState(null)
 const stampVia=useRef('transcript')
 const corrInput=useRef(null)
 const [reportLang,setReportLang]=useState(null)
 const [showSummary,setShowSummary]=useState(false)
 const [summaryFilter,setSummaryFilter]=useState('all')
 const [customLabel,setCustomLabel]=useState('')
 const [customQuestion,setCustomQuestion]=useState('')
 const [quickText,setQuickText]=useState('')
 const [quickOpen,setQuickOpen]=useState(false)
 const [aiBusy,setAiBusy]=useState('')
 const [aiQuestion,setAiQuestion]=useState('')
 const [aiAnswer,setAiAnswer]=useState('')
 const [followups,setFollowups]=useState([])
 const [minutes,setMinutes]=useState('')
 const [minutesAudience,setMinutesAudience]=useState('client')
 const [finderOpen,setFinderOpen]=useState(false)
 const [jump,setJump]=useState(null)
 // The map (PM only: its stages are the PM lifecycle) is the start of the objects area.
 const usesMap=activeModuleKey==='pm'
 const [showMap,setShowMap]=useState(false)
 const [mapAt,setMapAt]=useState(null)
 const setupRef=useRef(null)
 const queue=useRef(null)
 const processQueue=useRef(null)
 const firstQueue=useRef(null)
 const userId=session?.user?.id
 const moduleWorkshops=useMemo(()=>workshops.filter(w=>moduleKeyFor(w.catalog_id)===activeModuleKey),[workshops])
 const decisionsOn=useMemo(()=>decisionsEnabled(entries),[entries])
 const scoped=useMemo(()=>discoveryCatalog.objects.filter(o=>scopeIncludes(workshop?.scope_areas,o.area)).map(o=>decisionsOn?o:withoutDecisions(o)),[workshop,decisionsOn])
 const objects=useMemo(()=>scoped.filter(o=>(!onlyCarried||Object.values(entries).some(r=>r.object_id===o.id&&r.carried_from))&&(scope==='all'||o.area===scope)&&(o.title.toLowerCase().includes(search.toLowerCase())||o.plain.toLowerCase().includes(search.toLowerCase())||o.tcodes.some(t=>t.toLowerCase().includes(search.toLowerCase())))),[scoped,scope,search,onlyCarried,entries])
 const selected=objects.find(o=>o.id===selectedId)||objects[0]
 const selectedIndex=objects.findIndex(o=>o.id===selected?.id)
 const area=discoveryCatalog.areas.find(a=>a.id===selected?.area)
 const displaySelected=localizeObject(selected,presenter?workshop?.client_language||'en':'en')
 const entry=(o,t,id)=>entries[eKey(o,t,id)]||null
 const val=(o,t,id)=>entry(o,t,id)?.value||{}
 const counts=useMemo(()=>{
  let fields=0,questions=0,decisions=0,clarify=0
  for(const o of scoped){if(entries[eKey(o.id,'object_status','main')]?.value?.status==='out_of_scope')continue
   for(const f of o.fields){const m=entries[eKey(o.id,'field',f.id)]?.value?.mark;if(m)fields++;if(m==='clarify')clarify++}
   for(const q of o.questions){const a=entries[eKey(o.id,'question',q.id)]?.value?.answer;if(a!==undefined&&a!==''&&(!Array.isArray(a)||a.length))questions++}
   for(const d of o.decisions){if(entries[eKey(o.id,'decision',d.id)]?.value?.status==='decided')decisions++}
  }
  return{fields,questions,decisions,clarify}
 },[scoped,entries])
 const refresh=useCallback(async()=>{if(!userId)return [];setLoading(true);try{const rows=await loadWorkshops(userId);setWorkshops(rows);setError('');return rows}catch(e){setError(e.message);return []}finally{setLoading(false)}},[userId])
 // Deep links from the Implementation page: ?workshop=<id> opens it, ?new=1 starts the create form.
 const deepLinked=useRef(false)
 useEffect(()=>{try{sessionStorage.setItem(MODULE_STORAGE_KEY,activeModuleKey)}catch{}},[])
 useEffect(()=>{refresh().then(rows=>{
  if(deepLinked.current)return;deepLinked.current=true
  const params=new URLSearchParams(window.location.search)
  const id=params.get('workshop')
  if(id){const w=rows.find(x=>x.id===id);if(w)openWorkshop(w)}
  else if(params.get('new')==='1'){setForm(emptyForm());setMode('create')}
  if(id||params.get('new')||params.get('module'))window.history.replaceState(null,'',window.location.pathname)
 })},[refresh])
 const refreshTemplateLibrary=useCallback(async()=>{if(!userId)return;try{setTemplates(await loadTemplates(userId))}catch(e){setError('Template library unavailable: '+e.message)}},[userId])
 useEffect(()=>{refreshTemplateLibrary()},[refreshTemplateLibrary])
 useEffect(()=>()=>{queue.current?.close();processQueue.current?.close();firstQueue.current?.close()},[])
 async function openWorkshop(w) {
  const wKey=moduleKeyFor(w.catalog_id)
  if(wKey!==activeModuleKey){try{sessionStorage.setItem(MODULE_STORAGE_KEY,wKey)}catch{};window.location.assign('/discovery?module='+wKey+'&workshop='+encodeURIComponent(w.id));return}
  queue.current?.close();queue.current=null;processQueue.current?.close();processQueue.current=null;firstQueue.current?.close();firstQueue.current=null;setLoading(true);setError('')
  try {
   const [rows,taskRows,sources,objectRows,extraRows,procRows,hintRows,firstRows,scopeRows,inventoryRows,seriesRows,prevRows,transcriptRows,suggestionRows]=await Promise.all([loadEntries(w.id),loadTodos(w.id),loadSourceSystems(w.id),loadObjectSources(w.id),loadLegacyFields(w.id),loadProcessEntries(w.id),loadHints(w.id),loadFirstCall(w.id),loadScopingP1(w.id),loadScopingInventories(w.id),loadEngagementSessions(w.engagement_id),loadPreviousEntries(w.previous_workshop_id),loadTranscripts(w.id),loadTranscriptSuggestions(w.id)])
   const q=createEntryQueue(w.id,userId,setPending)
   const map={};for(const row of rows)map[eKey(row.object_id,row.item_type,row.item_id)]=row
   for(const row of q.pending.values())map[eKey(row.object_id,row.item_type,row.item_id)]=row
   setEntries(map);setTodos(taskRows);setSourceSystems(sources);setObjectSources(Object.fromEntries(objectRows.map(r=>[r.object_id,r])));setLegacyFields(extraRows);setLegacyHints(hintRows);setFirstCall(firstRows);const fq=createFirstCallQueue(w.id,userId,setFirstPending);firstQueue.current=fq;for(const edit of fq.pending.values())firstRows[edit.kind]=firstRows[edit.kind].map(row=>(row.id||row.metric_id)===edit.id?{...row,...edit.values}:row);setFirstCall({...firstRows});setGaps(scopeRows.gaps);setIgnoredGaps(scopeRows.ignored);setInventories(inventoryRows);setTranscripts(transcriptRows);setTranscriptSuggestions(suggestionRows);setEngagementSessions(seriesRows);setPreviousEntries(prevRows);setCarryoverOpen(!!w.previous_workshop_id);setOnlyCarried(false);fq.start();const pq=createProcessQueue(w.id,userId,setProcessPending);const procMap=Object.fromEntries(procRows.map(r=>[r.process_id,r]));for(const row of pq.pending.values())procMap[row.process_id]=row;setProcessEntries(procMap);processQueue.current=pq;pq.start();queue.current=q;q.start();setWorkshop(w);setShowMap(usesMap);setMapAt(null);setSelectedId(discoveryCatalog.objects.find(o=>!w.scope_areas?.length||w.scope_areas.includes(o.area))?.id||discoveryCatalog.objects[0].id)
   setMode('workshop');setNextOpen(false);setEmailOpen(false);setFirstTab(null);setScopingTab(null);setShowProcesses(false);setShowSummary(false);setScope('all');setSearch('');setAiAnswer('');setFollowups([]);setMinutes('');setAiQuestion('')
  }catch(e){setError(e.message)}finally{setLoading(false)}
 }
 async function create(e) {
  e.preventDefault();setError('')
  if(!form.client_name.trim()||!form.call_date){setError('Customer and meeting date are required.');return}
  setLoading(true)
  try {const w=await createWorkshop({...form,owner_id:userId,catalog_id:discoveryCatalog.catalogId,catalog_version:discoveryCatalog.version, start_time:form.start_time||null,end_time:form.end_time||null});
   if(selectedTemplate){const items=templateItems(selectedTemplate.content||{});await saveEntry({workshop_id:w.id,object_id:'workshop',item_type:'note',item_id:'template_suggestions',value:{template_id:selectedTemplate.id,template_name:selectedTemplate.name,items,accepted:[]},is_internal:true})}
   setSelectedTemplate(null);await refresh();await openWorkshop(w)}
  catch(e){setError(e.message);setLoading(false)}
 }
 async function changeWorkshop(field,value) {
  const updated={...workshop,[field]:value};setWorkshop(updated);setSavingMeta(true)
  try {setWorkshop(await updateWorkshop(workshop.id,{[field]:value}))}catch(e){setError('Workshop details could not be saved: '+e.message)}finally{setSavingMeta(false)}
 }
 function writeEntry(o,t,id,value,extra={}) {
  if(!workshop)return
  const k=eKey(o,t,id);const old=entries[k]||{}
  const row={workshop_id:workshop.id,object_id:o,item_type:t,item_id:id,value,note:old.note||null,is_internal:old.is_internal||false,...extra}
  setEntries(prev=>({...prev,[k]:row}));queue.current?.enqueue(row)
  if(discoveryCatalog.objects.some(obj=>obj.id===o)&&t!=='area_note'&&t!=='workshop_note'&&t!=='object_status'&&val(o,'object_status','main').status!=='out_of_scope'&&!val(o,'object_status','main').status) {
   const status={workshop_id:workshop.id,object_id:o,item_type:'object_status',item_id:'main',value:{status:'in_progress'},is_internal:false,note:null}
   setEntries(prev=>({...prev,[k]:row,[eKey(o,'object_status','main')]:status}));queue.current?.enqueue(status)
  }
 }
 function writeNote(o,t,id,text,internal) {
  const old=entry(o,t,id)
  writeEntry(o,t,id,{text}, {is_internal:internal===undefined?!!old?.is_internal:internal})
 }
 async function createSource(values){
  try{const row=await addSourceSystem({...values,workshop_id:workshop.id});setSourceSystems(prev=>[...prev,row])}catch(e){setError('Source system could not be saved: '+e.message)}
 }
 async function editSource(id,values){
  try{const row=await changeSourceSystem(id,values);setSourceSystems(prev=>prev.map(x=>x.id===id?row:x))}catch(e){setError('Source system could not be updated: '+e.message)}
 }
 async function removeSource(id){
  try{await deleteSourceSystem(id);setSourceSystems(prev=>prev.filter(x=>x.id!==id));const toFix=Object.values(objectSources).filter(v=>(v.source_system_ids||[]).includes(id));for(const row of toFix){const fixed={...row,source_system_ids:row.source_system_ids.filter(x=>x!==id)};await saveObjectSources(fixed);setObjectSources(prev=>({...prev,[row.object_id]:fixed}))}}catch(e){setError('Source deletion or mapping cleanup failed: '+e.message)}
 }
 async function updateObjectSources(row){
  const old=objectSources[row.object_id]
  setObjectSources(prev=>({...prev,[row.object_id]:row}))
  try{const saved=await saveObjectSources(row);setObjectSources(prev=>({...prev,[row.object_id]:saved}))}
  catch(e){setObjectSources(prev=>({...prev,[row.object_id]:old}));setError('Source mapping save failed: '+e.message)}
 }
 async function addExtraField(row) {
  try {const {id:_id,updated_at:_updated, ...values}=row;const saved=await createLegacyField({...values,workshop_id:workshop.id});setLegacyFields(old=>[...old,saved])}
  catch(e){setError('Extra field could not be saved: '+e.message)}
 }
 async function editExtraField(id,changes){
  const old=legacyFields.find(x=>x.id===id)
  setLegacyFields(rows=>rows.map(r=>r.id===id?{...r,...changes}:r))
  try{const saved=await updateLegacyField(id,changes);setLegacyFields(rows=>rows.map(r=>r.id===id?saved:r))}
  catch(e){setLegacyFields(rows=>rows.map(r=>r.id===id?old:r));setError('Extra field update failed: '+e.message)}
 }
 async function removeExtraField(id) {
  try{await deleteLegacyField(id);setLegacyFields(rows=>rows.filter(r=>r.id!==id))}catch(e){setError('Extra field deletion failed: '+e.message)}
 }
 async function pasteExtraFields(rows){
  for(const row of rows)await addExtraField({...row,object_id:selected.id,workshop_id:workshop.id})
 }
 function changeProcess(id,row){
  const p={...row,workshop_id:workshop.id,process_id:id}
  setProcessEntries(old=>({...old,[id]:p}))
  processQueue.current?.enqueue(p)
 }
 async function createProcessTask(process,text){
  try{const row=await createTodo({workshop_id:workshop.id,object_id:null,text:'['+process.id+'] '+text,owner:'',done:false});setTodos(old=>[...old,row])}
  catch(e){setError(e.message)}
 }
 async function refreshLegacyHints(){
  try{setLegacyHints(await loadHints(workshop.id))}catch(e){setError('Legacy hints could not be loaded: '+e.message)}
 }
 async function reviewLegacyHint(id,accepted){
  try{await reviewHint(id,accepted);setLegacyHints(rows=>rows.map(h=>h.id===id?{...h,accepted}:h))}
  catch(e){setError('Hint review could not be saved: '+e.message)}
 }
 async function addFirst(kind,values){
  const id=kind==='sizing'?values.metric_id:crypto.randomUUID()
  const row={...values,workshop_id:workshop.id,...(kind==='sizing'?{}:{id})}
  setFirstCall(prev=>({...prev,[kind]:[...(prev[kind]||[]),row]}))
  try{const stored=await addFirstCall(kind,row);setFirstCall(prev=>({...prev,[kind]:prev[kind].map(x=>(x.id||x.metric_id)===id?stored:x)}));return stored}
  catch(e){setFirstCall(prev=>({...prev,[kind]:prev[kind].filter(x=>(x.id||x.metric_id)!==id)}));setError('Could not create '+kind+': '+e.message);return null}
 }
 function editFirst(kind,row,patch){
  const id=row.id||row.metric_id
  if(kind==='sizing'&&Object.prototype.hasOwnProperty.call(patch,'value')){
   for(const [questionId,metric] of Object.entries(SIZING_LINKS))if(metric===id){
    const object=discoveryCatalog.objects.find(o=>o.questions.some(q=>q.id===questionId))
    if(object)writeEntry(object.id,'question',questionId,{...val(object.id,'question',questionId),answer:patch.value??''})
   }
  }
  const updated={...row,...patch}
  setFirstCall(prev=>({...prev,[kind]:(prev[kind]||[]).some(x=>(x.id||x.metric_id)===id)?prev[kind].map(x=>(x.id||x.metric_id)===id?updated:x):[...prev[kind],updated]}))
  firstQueue.current?.enqueue(kind,id,updated)
 }
 async function deleteFirst(kind,id){
  try{await removeFirstCall(kind,id,workshop.id);setFirstCall(prev=>({...prev,[kind]:prev[kind].filter(x=>(x.id||x.metric_id)!==id)}))}
  catch(e){setError('Could not delete '+kind+': '+e.message)}
 }
 async function moveParkToTodo(row){
  try{const todo=await createTodo({workshop_id:workshop.id,object_id:row.context_id||null,text:row.text,owner:'',done:false});setTodos(prev=>[...prev,todo]);editFirst('parking',row,{status:'moved',todo_id:todo.id})}
  catch(e){setError('Could not move parked point: '+e.message)}
 }
 function openFirst(section){setScopingTab(null);setFirstTab(section);setShowProcesses(false);setShowSummary(false);setMobileNav(false)}
 async function quickPark(){if(!parkText.trim())return;await addFirst('parking',{text:parkText.trim(),context_id:firstTab||showProcesses?null:selected?.id,status:'parked'});setParkText('');setParkOpen(false)}
 useEffect(()=>{
  if(mode!=='workshop')return
  const key=e=>{const target=e.target;if(target instanceof HTMLElement&&(target.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target.tagName)))return;if(e.shiftKey&&e.key.toLowerCase()==='p'){e.preventDefault();setParkOpen(true)}}
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
 },[mode])
 async function createGap(values){
  try{const g=await addGap(workshop.id,values);setGaps(rows=>[...rows,g]);return g}catch(e){setError('Gap could not be created: '+e.message);return null}
 }
 async function changeGap(row,changes){
  setGaps(rows=>rows.map(g=>g.id===row.id?{...g,...changes}:g))
  try{const saved=await editGap(row.id,changes);setGaps(rows=>rows.map(g=>g.id===row.id?saved:g))}
  catch(e){setError('Gap update failed: '+e.message)}
 }
 async function removeGap(id){
  try{await deleteGap(id);setGaps(rows=>rows.filter(g=>g.id!==id))}catch(e){setError(e.message)}
 }
 async function ignoreGapCandidate(c){
  try{await ignoreCandidate({workshop_id:workshop.id,origin:c.origin,origin_ref:c.origin_ref});setIgnoredGaps(rows=>[...rows,{workshop_id:workshop.id,origin:c.origin,origin_ref:c.origin_ref}])}catch(e){setError(e.message)}
 }
 async function unignoreGapCandidate(c){
  try{await unignoreCandidate(workshop.id,c.origin,c.origin_ref);setIgnoredGaps(rows=>rows.filter(x=>x.origin!==c.origin||x.origin_ref!==c.origin_ref))}catch(e){setError(e.message)}
 }
 function openScoping(tab){setScopingTab(tab);setFirstTab(null);setShowProcesses(false);setShowSummary(false);setMobileNav(false)}
 async function newInventory(kind,values){
  try{const row=await addInventory(kind,{...values,workshop_id:workshop.id});setInventories(v=>({...v,[kind]:[...v[kind],row]}));return row}
  catch(e){setError('Could not create '+kind+': '+e.message);return null}
 }
 async function changeInventory(kind,row,patch){
  setInventories(v=>({...v,[kind]:v[kind].map(x=>x.id===row.id?{...x,...patch}:x)}))
  try{const saved=await editInventory(kind,row.id,patch,workshop.id);setInventories(v=>({...v,[kind]:v[kind].map(x=>x.id===row.id?saved:x)}))}
  catch(e){setError('Could not update '+kind+': '+e.message)}
 }
 async function removeInventory(kind,id){
  try{await deleteInventory(kind,id,workshop.id);setInventories(v=>({...v,[kind]:v[kind].filter(x=>x.id!==id)}))}
  catch(e){setError('Could not delete '+kind+': '+e.message)}
 }
 function inventoryToGap(kind,row){
  createGap({title:row.name,origin:kind==='interfaces'?'interface':'form_report',origin_ref:row.id,related_id:row.related_id,
    description:kind==='interfaces'?row.data_text||row.partner_system||'':row.today_in||'',gap_type:'development',ricefw:kind==='interfaces'?'interface':row.kind==='form'?'form':'report'})
 }
 async function mergeGapGroup(group){
  const groupRows=group.gap_ids.map(id=>gaps.find(g=>g.id===id)).filter(Boolean)
  if(groupRows.length<2)return
  if(!window.confirm('Merge '+groupRows.length+' gaps into G-'+String(groupRows[0].seq).padStart(3,'0')+'? Other gaps are marked Rejected with a reference to the kept gap, not deleted.'))return
  const target=groupRows[0]
  for(const other of groupRows.slice(1)){
   await changeGap(other,{status:'rejected',note:(other.note||'')+'\\nGrouped with G-'+String(target.seq).padStart(3,'0')})
  }
  await changeGap(target,{note:(target.note||'')+'\\nPossible duplicates reviewed: '+groupRows.slice(1).map(x=>'G-'+String(x.seq).padStart(3,'0')).join(', ')})
 }
 async function nextSession(){
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(nextDate)){setError('Choose a valid next-session meeting date.');return}
  setLoading(true);setError('')
  try{
   const id=await createNextSession(workshop.id,nextDate)
   const {data,error}=await supabase.from('discovery_workshops').select('*').eq('id',id).single()
   if(error)throw error
   await refresh();await openWorkshop(data);setNextOpen(false)
  }catch(e){setError('Next session could not be created: '+e.message)}finally{setLoading(false)}
 }
 async function makeStatusReport(){
  setReportBusy(true);setError('')
  try{
   const extras={sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories}
   const language=reportLang||workshop.client_language||'en'
   const coverage=coverageByArea(workshop,entries,todos,audience,extras,language)
   const sessions=(engagementSessions.length?engagementSessions:[workshop]).map(w=>({date:w.call_date,title:w.title}))
   const labels=Object.fromEntries(discoveryCatalog.objects.flatMap(o=>[
    [o.id,{title:o.title,area:o.area,tcodes:o.tcodes}],
    ...o.fields.map(x=>[x.id,x.label]),...o.questions.map(x=>[x.id,x.text]),...o.decisions.map(x=>[x.id,x.text])
   ]))
   const res=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({workshopId:workshop.id,action:'status_report',payload:{decisionsOn,reportType:workshop.status==='done'?'final':'wip',audience,language,catalogLookup:labels,processLookup:Object.fromEntries(processCatalog.processes.map(p=>[p.id,p.title])),sessions,coverage}})})
   const data=await res.json();if(!res.ok)throw new Error(data.error||'Status report failed')
   // Keep the generated original privately, so an edited upload can be compared with it.
   const reportId=crypto.randomUUID()
   const stored=await supabase.storage.from('discovery-transcripts').upload(session.user.id+'/'+workshop.id+'/reports/'+reportId+'.txt',new Blob([JSON.stringify({report:data.report,language,audience,generatedAt:new Date().toISOString()})],{type:'text/plain'}),{upsert:false,contentType:'text/plain'})
   await downloadStatusReport({workshop,report:data.report,coverage,todos,sessions,audience,language,reportId:stored.error?null:reportId})
  }catch(e){setError('Status report could not be created: '+e.message)}finally{setReportBusy(false)}
 }

 // Business Blueprint (.docx): Wani writes the narrative and analysis from everything captured;
 // the registers (stakeholders, gaps, interfaces, forms, risks, actions) are printed as captured.
 async function makeBlueprint(){
  if(!workshop)return
  setBpBusy(true);setError('')
  try{
   const language=reportLang||workshop.client_language||'en'
   const sessions=(engagementSessions.length?engagementSessions:[workshop]).map(w=>({date:w.call_date,title:w.title}))
   const labels=Object.fromEntries(discoveryCatalog.objects.flatMap(o=>[
    [o.id,{title:o.title,area:o.area,tcodes:o.tcodes}],
    ...o.fields.map(x=>[x.id,x.label]),...o.questions.map(x=>[x.id,x.text]),...o.decisions.map(x=>[x.id,x.text])
   ]))
   const res=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({workshopId:workshop.id,action:'blueprint',payload:{audience,language,catalogLookup:labels,areaLookup:Object.fromEntries(discoveryCatalog.areas.map(x=>[x.id,getAreaTitle(x,language)])),processLookup:Object.fromEntries(processCatalog.processes.map(p=>[p.id,p.title])),sessions}})})
   const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||'Blueprint failed')
   const deNames={pm:'Instandhaltung',pp:'Produktionsplanung',mm:'Materialwirtschaft'}
   const moduleLabel=language==='de'?(deNames[activeModuleKey]||activeModule.name):activeModule.name
   await downloadBlueprint({workshop,blueprint:data.blueprint,tables:data.tables,moduleLabel,language,audience,sizingLabels:Object.fromEntries(SIZING_METRICS.map(([id,label])=>[id,label]))})
  }catch(e){setError('Business Blueprint could not be created: '+e.message)}finally{setBpBusy(false)}
 }
 // Structured Excel workbook: Wani groups everything captured into business topics per
 // object, one consolidated open-points list, processes, systems, legacy fields.
 async function makeWorkbook(){
  if(!workshop)return
  setWbBusy(true);setError('')
  try{
   const language=reportLang||workshop.client_language||'en'
   const sessions=(engagementSessions.length?engagementSessions:[workshop]).map(w=>({date:w.call_date,title:w.title}))
   const labels=Object.fromEntries(discoveryCatalog.objects.flatMap(o=>[
    [o.id,{title:o.title,area:o.area,tcodes:o.tcodes}],
    ...o.fields.map(x=>[x.id,x.label]),...o.questions.map(x=>[x.id,x.text]),...o.decisions.map(x=>[x.id,x.text])
   ]))
   const areaLookup=Object.fromEntries(discoveryCatalog.areas.map(x=>[x.id,getAreaTitle(x,language)]))
   const processLookup=Object.fromEntries([...processCatalog.processes.map(p=>[p.id,p.title]),...Object.values(processEntries).filter(x=>x.custom).map(x=>[x.process_id,x.custom.title||x.process_id])])
   const res=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({workshopId:workshop.id,action:'workbook',payload:{audience,language,catalogLookup:labels,areaLookup,processLookup,sessions}})})
   const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||'Excel failed')
   const deNames={pm:'Instandhaltung',pp:'Produktionsplanung',mm:'Materialwirtschaft'}
   const moduleLabel=language==='de'?(deNames[activeModuleKey]||activeModule.name):activeModule.name
   const lookup=id=>{const o=discoveryCatalog.objects.find(x=>x.id===id);if(o)return{title:o.title,area:areaLookup[o.area]||o.area};if(processLookup[id])return{title:processLookup[id],area:language==='de'?'Prozesse & Jobs':'Processes & jobs'};return{title:'',area:''}}
   const {downloadWorkbook}=await import('./workbookExcel.js')
   await downloadWorkbook({workshop,workbook:data.workbook,tables:data.tables,moduleLabel,language,audience,lookup,sessions})
  }catch(e){setError('Excel could not be created: '+e.message)}finally{setWbBusy(false)}
 }
 async function readCorrectedReport(file){
  if(!file)return
  if(!/\.docx$/i.test(file.name)){setError('Upload the edited report as a Word (.docx) file.');return}
  setCorrBusy(true);setError('');setCorrections(null)
  try{
   const buf=new Uint8Array(await file.arrayBuffer());let bin='';for(let i=0;i<buf.length;i+=0x8000)bin+=String.fromCharCode(...buf.subarray(i,i+0x8000))
   const res=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({workshopId:workshop.id,action:'report_corrections',payload:{docxBase64:btoa(bin)}})})
   const data=await res.json();if(!res.ok)throw new Error(data.error||'The report could not be compared')
   setCorrections({...data,fileName:file.name});setCorrPicked(Object.fromEntries(data.changes.map((_,i)=>[i,true])))
  }catch(e){setError('Corrected report: '+e.message)}finally{setCorrBusy(false)}
 }
 async function applyCorrections(){
  const picked=corrections.changes.filter((_,i)=>corrPicked[i])
  if(!picked.length)return
  setCorrBusy(true);setError('')
  try{
   const today=new Date().toISOString().slice(0,10)
   const text='Corrections the consultant made in the discovery status report ('+corrections.fileName+'). Each line is a confirmed, correct statement about the customer and replaces earlier information on the same point.\n\n'+picked.map(c=>'- '+c.correction).join('\n')
   const saved=await uploadTranscript(workshop,session.user,new File([text],'report-corrections-'+Date.now()+'.txt',{type:'text/plain'}),null,'Consultant corrections from an edited status report (no recording)',{title:REPORT_CORRECTION_TITLE+' – '+new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}),date:today,participants:''})
   await refreshTranscriptData()
   setCorrections(null);setAutoAnalyseId(saved.id);openScoping('transcripts')
  }catch(e){setError('Corrections could not be applied: '+e.message)}finally{setCorrBusy(false)}
 }
 async function setDiscoveryDone(done){
  if(done&&!window.confirm('Mark this discovery as completed? Reports will then be final reports ('+(decisionsOn?'with decisions, ':'with ')+'open points and risks). You can reopen it any time.'))return
  try{setWorkshop(await updateWorkshop(workshop.id,{status:done?'done':'active'}))}catch(e){setError('Status could not be changed: '+e.message)}
 }
 async function createPersonalTemplate(values){
  const created=await saveTemplate({...values,owner_id:userId});setTemplates(v=>[created,...v])
 }
 async function renamePersonalTemplate(id,values){try{const saved=await editTemplate(id,values);setTemplates(v=>v.map(x=>x.id===id?saved:x))}catch(e){setError(e.message)}}
 async function removePersonalTemplate(id){try{await deleteTemplate(id);setTemplates(v=>v.filter(x=>x.id!==id))}catch(e){setError(e.message)}}
 async function acceptTemplateBatch(items){
  const stage=val('workshop','note','template_suggestions')
  if(!stage?.items?.length)return
  const accepted=new Set(stage.accepted||[])
  for(const item of items.filter(x=>!accepted.has(x.key))){
   const x=item.data
   if(item.kind==='entry')writeEntry(x.object_id,x.item_type,x.item_id,x.value)
   if(item.kind==='process')changeProcess(x.process_id,{workshop_id:workshop.id,process_id:x.process_id,status:x.status,frequency:x.frequency,custom:x.custom,answers:{}})
   if(item.kind==='request')await addFirst('requests',{...x,status:'open'})
   if(item.kind==='gap')await createGap({title:x.title,description:x.description,gap_type:x.gap_type,ricefw:x.ricefw,related_id:x.related_id,solution_idea:x.solution_idea,origin:'manual'})
   if(item.kind==='raid')await newInventory('raid',{kind:x.kind,text:x.text,related_id:x.related_id,mitigation:x.mitigation,status:'open'})
   accepted.add(item.key)
  }
  writeEntry('workshop','note','template_suggestions',{...stage,accepted:[...accepted]})
 }
 async function refreshTranscriptData(){
  if(!workshop)return
  try{const [ts,ss]=await Promise.all([loadTranscripts(workshop.id),loadTranscriptSuggestions(workshop.id)]);setTranscripts(ts);setTranscriptSuggestions(ss);return {transcripts:ts,suggestions:ss}}
  catch(e){setError('Transcript refresh failed: '+e.message);return null}
 }
 // Transcript findings indexed by catalog item and by object, for inline hints and the coloured object list.
 const catalogItemObject=useMemo(()=>{const m=new Map();for(const o of discoveryCatalog.objects){for(const x of [...o.fields,...o.questions,...o.decisions])m.set(x.id,o.id)}return m},[])
 const txPendingByItem=useMemo(()=>{const m={};for(const x of transcriptSuggestions){if((x.status==='pending'||x.status==='edited')&&x.target_ref)(m[x.target_ref]??=[]).push(x)}return m},[transcriptSuggestions])
 const txByObject=useMemo(()=>{const m={};for(const x of transcriptSuggestions){const oid=catalogItemObject.get(x.target_ref)||x.payload?.related_id||x.payload?.object_id;if(!oid)continue;const e=(m[oid]??={waiting:0,applied:0,total:0});e.total++;if(x.status==='accepted')e.applied++;else if(x.status==='pending'||x.status==='edited')e.waiting++}return m},[transcriptSuggestions,catalogItemObject])
 // Map: the ring is the status of an object's fields, questions and decisions — green answered,
 // blue a transcript finding Wani suggested is waiting for you, red nothing yet. Done = all green; out of scope = dashed, no colour.
 const mapLang=presenter?(workshop?.client_language||'en'):'en'
 const mapTree=useMemo(()=>usesMap?mapNodes(scoped.map(o=>({id:o.id,title:localizeObject(o,mapLang).title})),mapLang):[],[scoped,mapLang])
 const statusOf=id=>entries[eKey(id,'object_status','main')]?.value?.status||'not_started'
 const prepStat=id=>{const o=scoped.find(x=>x.id===id);if(!o)return{n:0,d:0,s:0,att:0}
  const st=statusOf(id),out=st==='out_of_scope'
  if(out)return{n:0,d:0,s:0,att:0,dashed:true,sub:'Out of scope'}
  const n=o.fields.length+o.questions.length+o.decisions.length
  const ans=o.fields.filter(f=>entries[eKey(id,'field',f.id)]?.value?.mark).length+o.questions.filter(q=>{const a=entries[eKey(id,'question',q.id)]?.value?.answer;return a!==undefined&&a!==''&&(!Array.isArray(a)||a.length)}).length+o.decisions.filter(x=>entries[eKey(id,'decision',x.id)]?.value?.status==='decided').length
  const d=st==='done'?n:ans,wait=txByObject[id]?.waiting||0,sg=Math.min(wait,n-d)
  return{n,d,s:sg,att:0,dashed:false,empty:!n,sub:(st==='done'?'Done':ans?`${ans} of ${n} answered`:'Not started')+(wait?` · ${wait} suggested from transcripts`:'')}}
 const prepSummary=ids=>{const live=ids.filter(id=>statusOf(id)!=='out_of_scope'),done=live.filter(id=>statusOf(id)==='done').length
  const t=live.map(prepStat).reduce((a,x)=>({n:a.n+x.n,d:a.d+x.d,s:a.s+x.s}),{n:0,d:0,s:0})
  return{...t,att:0,sub:live.length?`${done} of ${live.length} objects done`:'Out of scope'}}
 const [txBusy,setTxBusy]=useState(null)
 async function applyTx(s){
  const e=existingTranscriptValue(s),p=s.payload||{}
  const differs=e&&((s.kind==='field_mark'&&e.mark&&e.mark!==p.mark)||(s.kind==='answer'&&e.answer!==undefined&&e.answer!==''&&JSON.stringify(e.answer)!==JSON.stringify(p.answer))||(s.kind==='decision'&&e.choice&&e.choice!==p.choice))
  if(differs&&!window.confirm('This replaces a value already saved here. Apply anyway?'))return
  setTxBusy(s.id)
  try{await acceptTranscriptSuggestion(s);await updateTranscriptSuggestion(s.id,{status:'accepted'});await refreshTranscriptData()}
  catch(e){setError('Could not apply: '+e.message)}finally{setTxBusy(null)}
 }
 async function rejectTx(s){setTxBusy(s.id);try{await updateTranscriptSuggestion(s.id,{status:'rejected'});await refreshTranscriptData()}catch(e){setError('Could not reject: '+e.message)}finally{setTxBusy(null)}}
 const txHint=id=>presenter?null:<TxHint items={txPendingByItem[id]} onApply={applyTx} onReject={rejectTx} busy={txBusy} session={session} onCorrected={async(u,applyNow)=>{if(applyNow)await applyTx(u);else await refreshTranscriptData()}}/>
 function existingTranscriptValue(s){
  const p=s.payload||{},id=s.target_ref
  if(s.kind==='field_mark'){
   const o=discoveryCatalog.objects.find(o=>o.fields.some(f=>f.id===id))
   const existing=o&&val(o.id,'field',id).mark
   return existing?{object_id:o.id,field_id:id,mark:existing}:undefined
  }
  if(s.kind==='answer'){
   const o=discoveryCatalog.objects.find(o=>o.questions.some(q=>q.id===id))
   const existing=o&&val(o.id,'question',id).answer
   return existing!==undefined?{object_id:o.id,question_id:id,answer:existing}:undefined
  }
  if(s.kind==='decision'){
   const o=discoveryCatalog.objects.find(o=>o.decisions.some(d=>d.id===id))
   const value=o&&val(o.id,'decision',id)
   return value?.choice?{object_id:o.id,decision_id:id,choice:value.choice,status:value.status}:undefined
  }
  if(s.kind==='process'){
   const row=processEntries[id]
   return row?.status?{process_id:id,status:row.status,frequency:row.frequency}:undefined
  }
  return undefined
 }
 // Every value written from a transcript carries a dated note, so the workshop shows where it came from.
 function transcriptStamp(extra){
  const date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
  return 'Updated '+date+' via '+stampVia.current+(extra?.trim()?': '+extra.trim():'')
 }
 const withStamp=(old,extra)=>[old?.trim(),transcriptStamp(extra)].filter(Boolean).join('\n')
 async function acceptTranscriptSuggestion(s){
  stampVia.current=transcripts.find(x=>x.id===s.transcript_id)?.meeting_title?.startsWith(REPORT_CORRECTION_TITLE)?'report correction':'transcript'
  const p=s.payload||{},id=s.target_ref
  const source={via:'transcript',transcript_id:s.transcript_id,suggestion_id:s.id,at:new Date().toISOString(),...(p._correction?{corrected:p._correction}:{})}
  if(s.kind==='custom_field'){
   if(!discoveryCatalog.objects.some(o=>o.id===p.object_id)||!String(p.label||'').trim())throw Error('Invalid new field')
   writeEntry(p.object_id,'custom_field',crypto.randomUUID(),{label:String(p.label).trim(),mark:['needed','not_needed','clarify'].includes(p.mark)?p.mark:'needed',note:withStamp('',p.note),source});return
  }
  if(s.kind==='field_mark'){
   const o=discoveryCatalog.objects.find(o=>o.fields.some(f=>f.id===id))
   if(!o||!['needed','not_needed','clarify'].includes(p.mark))throw Error('Invalid SAP field suggestion')
   const cur=val(o.id,'field',id);writeEntry(o.id,'field',id,{...cur,mark:p.mark,note:withStamp(cur.note,p.note),source});return
  }
  if(s.kind==='answer'){
   const o=discoveryCatalog.objects.find(o=>o.questions.some(q=>q.id===id))
   if(!o||p.answer===undefined)throw Error('Invalid question suggestion')
   const cur=val(o.id,'question',id);writeEntry(o.id,'question',id,{...cur,answer:p.answer,note:withStamp(cur.note,p.note),source});return
  }
  if(s.kind==='decision'){
   const o=discoveryCatalog.objects.find(o=>o.decisions.some(d=>d.id===id))
   if(!o||!p.choice)throw Error('Invalid decision suggestion')
   const cur=val(o.id,'decision',id);writeEntry(o.id,'decision',id,{...cur,choice:p.choice,status:['open','decided'].includes(p.status)?p.status:'open',rationale:withStamp(cur.rationale,p.rationale),source});return
  }
  if(s.kind==='process'){
   if(!processCatalog.processes.some(x=>x.id===id)||!['valid','not_valid','later','clarify'].includes(p.status))throw Error('Invalid process suggestion')
   changeProcess(id,{...processEntries[id],status:p.status,frequency:processCatalog.frequencies.includes(p.frequency)?p.frequency:null,note:withStamp(processEntries[id]?.note,p.note)});return
  }
  if(s.kind==='stakeholder'){
   if(!p.name?.trim())throw Error('Missing stakeholder name')
   if(!await addFirst('stakeholders',{name:p.name.trim(),organisation:['client','consultant','partner','vendor'].includes(p.organisation)?p.organisation:'client',function_role:p.function_role||'',project_role:'other',present:false}))throw Error('Stakeholder save failed');return
  }
  if(s.kind==='driver'){
   if(!p.text?.trim()||!['pain','goal'].includes(p.kind))throw Error('Invalid pain point or goal')
   if(!await addFirst('drivers',{kind:p.kind,text:p.text.trim(),priority:['must','should','could'].includes(p.priority)?p.priority:'should'}))throw Error('Driver save failed');return
  }
  if(s.kind==='sizing'){
   if(!p.metric_id||p.value===undefined||!Number.isFinite(Number(p.value)))throw Error('Invalid sizing suggestion')
   editFirst('sizing',{metric_id:p.metric_id},{metric_id:p.metric_id,value:Number(p.value),approx:!!p.approx,source:'client'});return
  }
  if(s.kind==='request'){
   if(!p.item?.trim())throw Error('Missing request text')
   if(!await addFirst('requests',{item:p.item.trim(),related_id:p.related_id||null,status:'open'}))throw Error('Request save failed');return
  }
  if(s.kind==='todo'){
   if(!p.text?.trim())throw Error('Missing action-item text')
   const task=await createTodo({workshop_id:workshop.id,object_id:p.object_id||null,text:p.text.trim(),owner:p.owner||'',done:false});setTodos(v=>[...v,task]);return
  }
  if(s.kind==='risk'){
   if(!p.text?.trim())throw Error('Missing risk text')
   if(!await newInventory('raid',{kind:'risk',text:p.text.trim(),related_id:p.related_id||null,probability:['low','medium','high'].includes(p.probability)?p.probability:null,impact:['low','medium','high'].includes(p.impact)?p.impact:null,status:'open'}))throw Error('Risk save failed');return
  }
  if(s.kind==='gap'){
   if(!p.title?.trim())throw Error('Missing gap title')
   if(!await createGap({title:p.title.trim(),description:p.description||'',related_id:p.related_id||null,origin:'ai',gap_type:null,status:'open'}))throw Error('Gap save failed');return
  }
  throw Error('Unsupported transcript proposal kind')
 }
 async function addTodo() {
  if(!newTodo.trim())return
  try {const task=await createTodo({workshop_id:workshop.id,object_id:selected.id,text:newTodo.trim(),owner:'',done:false});setTodos(x=>[...x,task]);setNewTodo('')}catch(e){setError(e.message)}
 }
 async function editTodo(id,values){setTodos(x=>x.map(t=>t.id===id?{...t,...values}:t));try{await updateTodo(id,values)}catch(e){setError(e.message)}}
 async function deleteTodo(id){try{await removeTodo(id);setTodos(x=>x.filter(t=>t.id!==id))}catch(e){setError(e.message)}}
 async function deleteWorkshop(w){
  if(!window.confirm('Permanently delete this workshop, its notes, AI hints and uploaded manuals?'))return
  try {
   // Storage objects do not cascade with database rows. Remove private uploads first.
   const folder=userId+'/'+w.id
   for(const bucket of ['discovery-legacy','discovery-transcripts']){
    const paths=[];let offset=0
    for(;;){
     const {data,error}=await supabase.storage.from(bucket).list(folder,{limit:100,offset})
     if(error)throw error
     paths.push(...(data||[]).filter(x=>x.id&&x.name).map(x=>folder+'/'+x.name))
     if(!data||data.length<100)break
     offset+=data.length
    }
    for(let i=0;i<paths.length;i+=100){
     const {error}=await supabase.storage.from(bucket).remove(paths.slice(i,i+100))
     if(error)throw error
    }
   }
   await removeWorkshop(w.id)
   await refresh()
  }catch(e){setError('Workshop deletion could not complete: '+e.message)}
 }
 function openMap(){setShowMap(true);setScopingTab(null);setFirstTab(null);setShowProcesses(false);setShowSummary(false);setMobileNav(false);window.scrollTo({top:0})}
 function selectObject(id){setShowMap(false);setScopingTab(null);setFirstTab(null);setSelectedId(id);setShowProcesses(false);setShowSummary(false);setShowOptional(false);setMobileNav(false);setCustomLabel('');setCustomQuestion('');setFollowups([]);setAiAnswer('')}
 function addCustom(type,label) {
  if(!label.trim()||!selected)return
  const id=crypto.randomUUID()
  writeEntry(selected.id,type,id,type==='custom_field'?{label:label.trim(),mark:''}:{text:label.trim(),answer:''})
  if(type==='custom_field')setCustomLabel('');else setCustomQuestion('')
 }
 function quickCapture(){
  if(!quickText.trim()||!selected)return
  if(quickText.toLowerCase().startsWith('todo:')){setNewTodo(quickText.slice(5).trim());setQuickOpen(false);setQuickText('');return}
  const old=val(selected.id,'note','main').text||''
  writeNote(selected.id,'note','main',old+(old?'\\n':'')+quickText.trim())
  setQuickText('');setQuickOpen(false)
 }
 useEffect(()=>{
  if(mode!=='workshop'||presenter||showSummary)return
  const onKey=e=>{
   const el=e.target;const typing=el instanceof HTMLElement&&(el.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(el.tagName))
   if(e.key.toLowerCase()==='k'&&(e.ctrlKey||e.metaKey)){e.preventDefault();setFinderOpen(true);return}
   if(e.key==='/'&&!typing){e.preventDefault();setQuickOpen(true);return}
   if(typing||e.ctrlKey||e.metaKey||e.altKey)return
   if(e.key==='j'){e.preventDefault();if(selectedIndex<objects.length-1)selectObject(objects[selectedIndex+1].id)}
   if(e.key==='k'){e.preventDefault();if(selectedIndex>0)selectObject(objects[selectedIndex-1].id)}
   if(e.key==='p'){e.preventDefault();setPresenter(v=>!v)}
  };window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)
 },[mode,presenter,showSummary,objects,selectedIndex])
 // Search & fix across everything written in this workshop (Find box). Built only while the box is open.
 async function patchWorkshop(changes){
  setWorkshop(w=>({...w,...changes}));setSavingMeta(true)
  try{setWorkshop(await updateWorkshop(workshop.id,changes))}catch(e){setError('Workshop details could not be saved: '+e.message)}finally{setSavingMeta(false)}
 }
 async function patchHint(h,changes){
  setLegacyHints(rows=>rows.map(x=>x.id===h.id?{...x,...changes}:x))
  try{await updateHint(h.id,changes)}catch(e){setError('Legacy hint could not be updated: '+e.message)}
 }
 const contentRows=finderOpen&&workshop?buildContentRows({workshop,entries,todos,firstCall,gaps,inventories,legacyFields,sourceSystems,processEntries,legacyHints,scoped,api:{
  workshop:patchWorkshop,
  entry:(e,c)=>writeEntry(e.object_id,e.item_type,e.item_id,{...(entries[eKey(e.object_id,e.item_type,e.item_id)]?.value||e.value),...c}),
  todo:(t,c)=>editTodo(t.id,c),
  first:(kind,r,c)=>editFirst(kind,r,c),
  gap:(g,c)=>changeGap(g,c),
  inventory:(kind,r,c)=>changeInventory(kind,r,c),
  legacyField:(f,c)=>editExtraField(f.id,c),
  source:(x,c)=>editSource(x.id,c),
  process:(id,p,c)=>changeProcess(id,{...p,...c}),
  hint:patchHint,
 }}):[]
 function goTo(row){
  setMobileNav(false)
  if(row.type==='section'){
   const id=row.id
   if(['stakeholders','drivers','sizing','requests','parking'].includes(id))return openFirst(id)
   if(['transcripts','gaps','interfaces','forms_reports','raid'].includes(id))return openScoping(id)
   if(id==='processes'){setShowProcesses(true);setScopingTab(null);setFirstTab(null);setShowSummary(false);return}
   if(id==='summary'){setShowSummary(true);setCarryoverOpen(false);setShowProcesses(false);setFirstTab(null);setScopingTab(null);return}
   if(id==='details'){if(setupRef.current){setupRef.current.open=true;setupRef.current.scrollIntoView({behavior:'smooth',block:'start'})}return}
   if(id==='presenter')return setPresenter(true)
   return
  }
  if(row.type==='anchor'){setScope('all');setSearch('');setOnlyCarried(false);selectObject(row.objectId);setJump({id:row.anchor,raw:true,at:Date.now()});return}
  if(row.type==='process'){setShowProcesses(true);setScopingTab(null);setFirstTab(null);setShowSummary(false);setJump({id:row.id,at:Date.now()});return}
  const objectId=row.objectId||row.id
  setScope('all');setSearch('');setOnlyCarried(false)
  selectObject(objectId)
  if(row.type==='field'&&row.optional)setShowOptional(true)
  if(row.type!=='object')setJump({id:row.id,at:Date.now()})
 }
 useEffect(()=>{
  if(!jump)return
  const t=setTimeout(()=>{
   const el=document.getElementById(jump.raw?jump.id:'dw-i-'+jump.id)
   if(!el)return
   for(let p=el;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true
   el.scrollIntoView({behavior:'smooth',block:'center'})
   el.classList.add('dw-flash');setTimeout(()=>el.classList.remove('dw-flash'),1800)
  },120)
  return()=>clearTimeout(t)
 },[jump,selectedId,showProcesses])
 async function askAI(action,extra={}) {
  if(!workshop||aiBusy)return
  setAiBusy(action);setError('')
  try {
   const labels=Object.fromEntries(discoveryCatalog.objects.flatMap(o=>[
    [o.id,{title:o.title,area:o.area,tcodes:o.tcodes}],
    ...o.fields.map(x=>[x.id,x.label]),...o.questions.map(x=>[x.id,x.text]),...o.decisions.map(x=>[x.id,x.text])
   ]))
   const res=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
    body:JSON.stringify({workshopId:workshop.id,action,payload:{audience:minutesAudience,language:workshop.client_language||'en',objectId:selected?.id,objectTitle:selected?.title,tcodes:selected?.tcodes,question:aiQuestion,catalogLookup:labels,processLookup:Object.fromEntries(processCatalog.processes.map(p=>[p.id,p.title])),...extra}})})
   const data=await res.json();if(!res.ok)throw new Error(data.error||'AI request failed')
   if(action==='minutes'){setMinutes(data.content_md||'');setMinutesAudience(extra.audience||minutesAudience)}
   if(action==='followups')setFollowups(data.questions||[])
   if(action==='ask')setAiAnswer(data.reply||'')
  }catch(e){setError(e.message)}finally{setAiBusy('')}
 }
 async function translateMinutes(){
  if(!minutes.trim())return
  setAiBusy('translate');setError('')
  try{
   const response=await fetch('/api/discovery-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'translate_de',workshopId:workshop.id,payload:{format:'minutes',text:minutes}})})
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Translation failed')
   setMinutes(data.text||minutes)
  }catch(e){setError(e.message)}finally{setAiBusy('')}
 }
 async function storeMinutes(){
  if(!minutes.trim())return
  try{await saveMinutes({workshop_id:workshop.id,content_md:minutes,audience:minutesAudience,model:'claude-sonnet-5-5'});setError('');alert('Minutes saved.')}catch(e){setError(e.message)}
 }
 function goBack(){firstQueue.current?.flush();firstQueue.current?.close();firstQueue.current=null;queue.current?.flush();queue.current?.close();queue.current=null;processQueue.current?.flush();processQueue.current?.close();processQueue.current=null;setWorkshop(null);setMode('list');setShowSummary(false);refresh()}
 const covered={objects:scoped.length,fields:scoped.reduce((n,o)=>n+o.fields.length,0),questions:scoped.reduce((n,o)=>n+o.questions.length,0),decisions:scoped.reduce((n,o)=>n+o.decisions.length,0)}
 const totalItems=covered.fields+covered.questions+covered.decisions
 const doneItems=counts.fields+counts.questions+counts.decisions
 const pct=totalItems?Math.round(doneItems*100/totalItems):0
 const syncing=pending+processPending+firstPending
 return <main className={`dw ${presenter?'dw-presenter':''} ${mode!=='workshop'?'has-sn':''}`}>
  {mode!=='workshop'&&<SectionBar current="implementation"/>}
  <header className="dw-header">
   <div className="dw-brand">
    <a className="dw-logo-link" href="/" title="Wani chat" aria-label="Wani chat"><WaniLogo size={22} dark/></a>
    <nav className="dw-crumbs" aria-label="Breadcrumb">
     <a href="/implementation">Implementation</a><span aria-hidden="true">›</span>
     {mode==='workshop'&&workshop?<><button type="button" onClick={goBack}>Discovery · {activeModule.label.replace('SAP ','')}</button><span aria-hidden="true">›</span><span className="dw-crumb-current" aria-current="page">{workshop.client_name}</span></>:<span className="dw-crumb-current" aria-current="page">Discovery · {activeModule.label}</span>}
    </nav>
   </div>
   {mode!=='workshop'&&<SectionTabs current="implementation"/>}
   {mode==='workshop'&&workshop&&<div className="dw-header-actions">
    <span className={`dw-save ${syncing?'dw-save-busy':''}`} aria-live="polite">{syncing?syncing+' syncing…':savingMeta?'Saving…':'Saved'}</span>
    <button type="button" className="dw-findbtn" onClick={()=>setFinderOpen(true)} title="Find anything or ask Wani (Ctrl+K)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Search & fix…</span><kbd>Ctrl K</kbd></button>
    {!presenter&&<button type="button" className="dw-button" onClick={()=>setParkOpen(x=>!x)} title="Add a topic to the parking lot (Shift+P)">Parking<span className="dw-hide-sm"> lot</span>{firstCall.parking.filter(x=>x.status==='parked').length?<span className="dw-badge">{firstCall.parking.filter(x=>x.status==='parked').length}</span>:null}</button>}
    <button type="button" className={`dw-button ${showSummary?'':'dw-primary'}`} onClick={()=>{setShowSummary(v=>!v);setCarryoverOpen(false);setShowProcesses(false);setFirstTab(null);setScopingTab(null)}}>{showSummary?<>Back<span className="dw-hide-sm"> to workshop</span></>:<>Summary<span className="dw-hide-sm"> & export</span></>}</button>
    {presenter?<button type="button" className="dw-button" onClick={()=>setPresenter(false)}>Exit presenter</button>:<MoreMenu items={[
     ['Presenter mode','Clean view for screen sharing',()=>setPresenter(true),true],
     ['Workshop details','Customer, sources, general notes',()=>goTo({type:'section',id:'details'})],
    ]}/>}
   </div>}
  </header>
  {mode==='workshop'&&workshop&&<Finder open={finderOpen} onClose={()=>setFinderOpen(false)} onGo={goTo} session={session} workshopId={workshop.id} currentObject={selected?.title} contentRows={contentRows} decisionsOn={decisionsOn}/>}
  <div className="dw-container">
  {error&&<div role="alert" className="dw-alert">{error}<button className="dw-close" onClick={()=>setError('')}>×</button></div>}
  {mode==='list'&&<><div className="dw-list-heading"><div><div className="dw-kicker">Discover · {activeModule.label} — {activeModule.name}{discoveryCatalog.draft&&<span className="dw-draft-pill" title="First version of this catalog — review objects, questions and apps with your project">Draft catalog</span>}</div><div className="dw-module-tabs" role="tablist" aria-label="SAP module">{Object.values(DISCOVERY_MODULES).map(m=><a key={m.key} role="tab" aria-selected={m.key===activeModuleKey} className={m.key===activeModuleKey?'is-active':''} href={'/discovery?module='+m.key}>{m.label.replace('SAP ','')}{m.catalog.draft?<small> draft</small>:null}</a>)}</div><h1>Customer workshops</h1><p>Confidential to your account. Open a workshop to continue, or start a new one.</p></div><div className="dw-actions"><button className="dw-button" onClick={()=>setMode('templates')}>My templates ({templates.length})</button>{activeModuleKey==='pm'&&<button className="dw-button" disabled={exampleBusy} title="Fictional customer Ank GmbH replacing its Firework CMMS — a complete Prepare phase to try reports and Explore" onClick={makeExample}>{exampleBusy?'Creating example…':'Example project'}</button>}<button className="dw-button dw-primary" onClick={()=>{setForm(emptyForm());setMode('create')}}>+ New workshop</button></div></div>
   {loading&&<p>Loading workshops…</p>}{!loading&&!moduleWorkshops.length&&<div className="dw-card"><h2>No workshops yet</h2><p>Create a workshop to begin capturing SAP PM requirements.</p></div>}
   <div className="dw-workshop-list">{moduleWorkshops.map(w=><article className="dw-list-card" key={w.id}><div><div className="dw-kicker">{w.call_date} · {w.status}</div><h2>{w.client_name}</h2><p>{w.title} · {w.project_name||'SAP PM'}</p></div><div className="dw-actions"><button className="dw-button dw-primary" onClick={()=>openWorkshop(w)}>Open</button><button className="dw-button" onClick={()=>deleteWorkshop(w)}>Delete</button></div></article>)}</div></>}
  {mode==='templates'&&<><button className="dw-inline-button" onClick={()=>setMode('list')}>← All workshops</button><TemplateLibrary templates={templates} onRename={renamePersonalTemplate} onDelete={removePersonalTemplate} onUse={template=>{setSelectedTemplate(template);setForm(emptyForm());setMode('create')}}/></>}
  {mode==='create'&&<div className="dw-card dw-form-card"><button className="dw-inline-button" onClick={()=>setMode('list')}>← All workshops</button><h1>New {activeModule.label} discovery workshop</h1>{selectedTemplate&&<p className="dw-caption">Starting from template: {selectedTemplate.name}. All content remains suggestions until accepted.</p>}<form onSubmit={create}><div className="dw-form-grid">
   {[['client_name','Customer / company *','text'],['call_date','Meeting date *','date'],['title','Workshop title','text'],['project_name','Project','text'],['consultant_name','Consultant','text'],['participants','Participants','text'],['legacy_system','Legacy system','text'],['start_time','Start time','time'],['end_time','End time','time']].map(([key,label,type])=><label key={key}>{label}<input required={key==='client_name'||key==='call_date'} type={type} value={form[key]} onChange={e=>setForm(x=>({...x,[key]:e.target.value}))}/></label>)}
   </div><fieldset className="dw-scope-fields"><legend>SAP process areas in scope</legend>{discoveryCatalog.areas.map(a=><label key={a.id}><input type="checkbox" checked={form.scope_areas.includes(a.id)} onChange={e=>setForm(x=>({...x,scope_areas:e.target.checked?[...x.scope_areas,a.id]:x.scope_areas.filter(k=>k!==a.id)}))}/>{a.title}</label>)}</fieldset>
   <p className="dw-caption">Customer information and workshop notes are confidential and are not included in Wani's shared knowledge base.</p><button type="submit" disabled={loading||!form.scope_areas.length} className="dw-button dw-primary">Create workshop</button></form></div>}
  {mode==='workshop'&&workshop&&<>
   {parkOpen&&<div className="dw-quick dw-inline"><input autoFocus placeholder="Add to parking lot…" value={parkText} onChange={e=>setParkText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')quickPark();if(e.key==='Escape')setParkOpen(false)}}/><button className="dw-button" onClick={quickPark}>Save</button><button className="dw-button" onClick={()=>setParkOpen(false)}>Cancel</button></div>}
   <section className="dw-intro dw-intro-compact">
    <div className="dw-ws-head">
     <div className="dw-ws-title"><h1>{workshop.client_name}</h1><p>{[workshop.project_name||workshop.title,workshop.call_date,workshop.legacy_system&&('from '+workshop.legacy_system)].filter(Boolean).join(' · ')}</p></div>
     <div className="dw-progress" title={`${counts.fields}/${covered.fields} fields marked · ${counts.questions}/${covered.questions} questions answered · ${counts.decisions}/${covered.decisions} decisions made`}>
      <div className="dw-progress-top"><strong>{pct}% captured</strong><span>{counts.clarify?counts.clarify+' to clarify · ':''}{todos.filter(t=>!t.done).length} open tasks</span></div>
      <div className="dw-progress-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{width:pct+'%'}}/></div>
      <div className="dw-progress-legend"><span>Fields {counts.fields}/{covered.fields}</span><span>Questions {counts.questions}/{covered.questions}</span>{decisionsOn&&<span>Decisions {counts.decisions}/{covered.decisions}</span>}</div>
     </div>
    </div>
    <details className="dw-workshop-setup" key={workshop.id} ref={setupRef}>
      <summary><span className="dw-setup-title">Workshop details, sources & general notes</span><span className="dw-setup-caption">{sourceSystems.length} source{sourceSystems.length===1?'':'s'} · {workshop.consultant_name||'Consultant not set'} · {val('workshop','workshop_note','main').text?.trim()?'Notes saved':'Notes available'}</span></summary>
      <div className="dw-setup-body">
      {workshop.engagement_id&&<div className="dw-stats"><span>Engagement · Session {workshop.session_no||1}</span>{workshop.previous_workshop_id&&<button className="dw-button" onClick={()=>{setCarryoverOpen(v=>!v);setShowSummary(false)}}>{carryoverOpen?'Hide carry-over':'Open from last session'}</button>}</div>}
    <div className="dw-metadata">{[['Customer',workshop.client_name],['Meeting date',workshop.call_date],['Consultant',workshop.consultant_name||'—'],['Catalog coverage',`${covered.objects} objects · ${covered.fields} fields · ${covered.questions} questions`+(decisionsOn?` · ${covered.decisions} decisions`:'')]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
    {workshop.client_language==='de'&&(!germanCatalogStatus.objects||!germanCatalogStatus.processes)&&<p className="dw-caption" role="status">German catalog text is awaiting terminology review; unapproved sections display English until reviewed German overlays are installed.</p>}
    {!presenter&&<label className="dw-mini-field">Client language<select value={workshop.client_language||'en'} onChange={e=>changeWorkshop('client_language',e.target.value)}><option value="en">English</option><option value="de">German</option></select></label>}
    {!presenter&&<details className="dw-meta-edit"><summary>Edit workshop details</summary><div className="dw-form-grid">{[['client_name','Customer'],['call_date','Meeting date'],['title','Title'],['project_name','Project'],['consultant_name','Consultant'],['participants','Participants'],['legacy_system','Legacy system'],['start_time','Start time'],['end_time','End time']].map(([k,l])=><label key={k}>{l}<input type={k==='call_date'?'date':k.endsWith('_time')?'time':'text'} defaultValue={workshop[k]||''} onBlur={e=>{if(e.target.value!==(workshop[k]||''))changeWorkshop(k,e.target.value||((k.endsWith('_time'))?null:''))}}/></label>)}</div></details>}
    {!presenter&&<label className="dw-mini-checkbox dw-decisions-toggle" title="Decisions are usually made later in the project (Explore / Realize). Turn on when this project is ready to record them."><input type="checkbox" checked={decisionsOn} onChange={e=>writeEntry('workshop','note','settings',{...val('workshop','note','settings'),decisions:e.target.checked},{is_internal:true})}/>Record decisions in this project <small>(off during discovery — decisions come later)</small></label>}
    {!presenter&&<SourceSystemList workshop={workshop} systems={sourceSystems} onAdd={createSource} onUpdate={editSource} onDelete={removeSource}/>}
    {!presenter&&<LegacyImportPanel workshop={workshop} session={session} onImported={refreshLegacyHints}/>}
    <NoteInput label="General workshop notes" value={val('workshop','workshop_note','main').text} onChange={v=>writeNote('workshop','workshop_note','main',v)} internal={entry('workshop','workshop_note','main')?.is_internal} onInternal={v=>writeNote('workshop','workshop_note','main',val('workshop','workshop_note','main').text||'',v)}/>
   
      </div>
     </details>
   {quickOpen&&!presenter&&<div className="dw-inline dw-quick"><input autoFocus className="dw-input" value={quickText} onChange={e=>setQuickText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){quickCapture()}if(e.key==='Escape')setQuickOpen(false)}} placeholder="Quick capture note; todo: for an action item"/><button className="dw-button" onClick={quickCapture}>Save note</button><button className="dw-button" onClick={()=>setQuickOpen(false)}>Cancel</button></div>}
    </section>
   {val('workshop','note','template_suggestions').items?.length>0&&<TemplateSuggestions template={val('workshop','note','template_suggestions').template_name} items={val('workshop','note','template_suggestions').items} accepted={val('workshop','note','template_suggestions').accepted||[]} onAccept={item=>acceptTemplateBatch([item])} onAcceptAll={acceptTemplateBatch} onDismiss={()=>writeEntry('workshop','note','template_suggestions',{items:[],accepted:[]})}/>}
   {carryoverOpen?<CarryoverReview workshop={workshop} entries={entries} previousEntries={previousEntries} todos={todos} requests={firstCall.requests} parking={firstCall.parking} onJump={id=>{selectObject(id);setCarryoverOpen(false)}} onTodo={t=>editTodo(t.id,{done:true})} onRequest={r=>editFirst('requests',r,{status:'received'})} onParking={p=>editFirst('parking',p,{status:'dropped'})}/>:showSummary?<div className="dw-card"><h2>Workshop summary</h2><EngagementTimeline workshops={engagementSessions} current={workshop}/><p className="dw-caption">All catalog items, including unanswered items, are part of the export dataset. Documents are only generated on request.</p><p>{counts.fields} fields marked · {counts.questions} questions answered · {counts.decisions} decisions made · {todos.filter(t=>!t.done).length} open to-dos</p><label>Export audience <select value={audience} onChange={e=>setAudience(e.target.value)}><option value="client">Client — hide internal notes</option><option value="internal">Internal — include all notes</option></select></label><div className="dw-ai-box">
 </div>
 <div className="dw-report-box"><div><strong>{workshop.status==='done'?'Final report (Word)':'Status report — work in progress (Word)'}<span className={`dw-phase ${workshop.status==='done'?'dw-phase-done':''}`}>{workshop.status==='done'?'Discovery completed':'In progress'}</span></strong><span className="dw-caption">{workshop.status==='done'?(decisionsOn?'Summary, progress, what was discussed, key points, decisions, remaining open points, risks and what the next phase picks up.':'Summary, progress, what was discussed, key points, remaining open points, risks and what the next phase picks up.'):'Summary, progress by area, what has been discussed, key points and what is still to be covered — no open points or risks yet.'}</span><button type="button" className="dw-link-button" onClick={()=>setDiscoveryDone(workshop.status!=='done')}>{workshop.status==='done'?'Reopen discovery (back to work in progress)':'Mark discovery as completed → final report'}</button></div><label className="dw-report-lang">Language<select value={reportLang||workshop.client_language||'en'} onChange={e=>setReportLang(e.target.value)}><option value="en">English</option><option value="de">Deutsch (German)</option></select></label><button className="dw-button dw-primary" disabled={reportBusy} onClick={makeStatusReport}>{reportBusy?'Writing report…':workshop.status==='done'?'Download final report (.docx)':'Download WIP report (.docx)'}</button>
 <button type="button" className="dw-button" disabled={corrBusy} title="Upload a report you corrected in Word — Wani finds your changes and updates the workshop" onClick={()=>corrInput.current?.click()}>{corrBusy?'Comparing… (up to a minute)':'Upload corrected report'}</button>
 <input ref={corrInput} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';readCorrectedReport(f)}}/></div>
 <div className="dw-report-box"><div><strong>Workshop results (Excel)</strong><span className="dw-caption">Wani structures everything captured into a readable workbook: overview and management summary, findings per object grouped into topics (today / requirement / to clarify), one list of all open points, processes, systems and interfaces, legacy fields and stakeholders. Uses the language and customer/internal choice of the report above.</span></div><button className="dw-button dw-primary" disabled={wbBusy} onClick={makeWorkbook}>{wbBusy?'Structuring workbook… (1–2 minutes)':'Download Excel (.xlsx)'}</button></div>
 <div className="dw-report-box"><div><strong>Anonymise project data</strong><span className="dw-caption">Replace the customer's name, people, sites and contacts with generic terms — in this workshop, all its sessions, the Explore project built on it and its changes. Screens and everything sent to the AI then only see the generic terms.</span></div><button className="dw-button" onClick={()=>setAnonOpen(true)}>Anonymise…</button></div>
 {anonOpen&&<Suspense fallback={null}><AnonymiseDialog session={session} workshopId={workshop.id} onClose={()=>setAnonOpen(false)}/></Suspense>}
 <div className="dw-report-box"><div><strong>Business Blueprint (Word)</strong><span className="dw-caption">Preliminary blueprint from the Prepare phase: management summary, current situation, then per SAP area and object everything captured in Wani — how it works today, what is used and not used, requirements, legacy data, related gaps, open points. No solution; that follows in the later phases. Uses the language and customer/internal choice of the report above.</span></div><button className="dw-button dw-primary" disabled={bpBusy} onClick={makeBlueprint}>{bpBusy?'Writing blueprint… (1–2 minutes)':'Download Business Blueprint (.docx)'}</button></div>
 {corrections&&<div className="dw-corrections" role="region" aria-label="Changes found in the corrected report">
  <div className="dw-corrections-head"><div><strong>{corrections.changes.length?`${corrections.changes.length} change${corrections.changes.length===1?'':'s'} found in ${corrections.fileName}`:`No factual changes found in ${corrections.fileName}`}</strong><span className="dw-caption">{corrections.comparedWith==='original'?'Compared with the report Wani generated.':'Original not found — compared with the captured workshop data.'}{corrections.styleOnly?` ${corrections.styleOnly} wording-only edit${corrections.styleOnly===1?'':'s'} ignored.`:''} Selected changes go through transcript analysis: clear ones update the fields directly, the rest wait for your review — each marked "via report correction".</span></div><button className="dw-button" onClick={()=>setCorrections(null)}>Close</button></div>
  {corrections.changes.map((c,i)=><label key={i} className="dw-correction"><input type="checkbox" checked={!!corrPicked[i]} onChange={e=>setCorrPicked(p=>({...p,[i]:e.target.checked}))}/><div><span className="dw-corr-meta">{c.section} · {c.kind==='added'?'Added':c.kind==='removed'?'Removed':'Changed'}</span>{c.before&&<p className="dw-corr-before">{c.before}</p>}{c.after&&<p className="dw-corr-after">{c.after}</p>}<p className="dw-corr-fix">→ {c.correction}</p></div></label>)}
  {corrections.changes.length>0&&<div className="dw-row"><button className="dw-button dw-primary" disabled={corrBusy||!Object.values(corrPicked).some(Boolean)} onClick={applyCorrections}>{corrBusy?'Applying…':`Apply ${Object.values(corrPicked).filter(Boolean).length} selected to the workshop`}</button></div>}
 </div>}
 <div className="dw-export-actions"><button className="dw-button" onClick={()=>exportScopePack(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>Scope pack (.md)</button><button className="dw-button" title="Every captured row in plain tables, unstructured" onClick={()=>exportXLSX(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>Raw data (.xlsx)</button><button className="dw-button" onClick={()=>printReport(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>Print / Save PDF</button><button className="dw-button" onClick={()=>exportCSV(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>CSV ZIP</button><button className="dw-button" onClick={()=>exportMarkdown(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>Markdown</button><button className="dw-button" onClick={()=>exportJSON(workshop,entries,todos,audience,{sourceSystems,objectSources,legacyFields,processEntries,legacyHints,firstCall,gaps,inventories})}>JSON</button></div>
 <div className="dw-summary-extra">
 <h3>Interfaces / Forms / RAID</h3><p>{inventories.interfaces.length} interfaces · {inventories.forms_reports.length} forms/reports · {inventories.raid.length} risks/assumptions/dependencies</p><h3>Fit-gap</h3><p>{gaps.length} gaps · {gaps.filter(g=>g.status==='open').length} open · {gaps.reduce((a,g)=>a+({S:1,M:3,L:8,XL:13}[g.size]||0),0)} estimated points</p><h3>Workshop essentials</h3><p>{firstCall.stakeholders.length} stakeholders · {firstCall.drivers.length} pain points/goals · {firstCall.sizing.length} sizing values · {firstCall.requests.filter(x=>x.status==='open').length} open requests · {firstCall.parking.filter(x=>x.status==='parked').length} parked topics</p><h3>Legacy manual mapping hints</h3><p>{legacyHints.length} suggestions · {legacyHints.filter(x=>x.accepted===true).length} accepted · {legacyHints.filter(x=>x.accepted==null).length} awaiting review</p><h3>Source systems</h3><p>{sourceSystems.length} sources registered</p>
 {sourceSystems.map(x=><p key={x.id}><strong>{x.name}</strong> · {x.system_type} · {x.version||'Version not specified'} · {x.owner||'Owner not assigned'}</p>)}
 <h3>Extra fields from source</h3><p>{legacyFields.length} extra source fields · {legacyFields.filter(x=>!x.sap_handling||x.sap_handling==='clarify').length} still open</p>
 {legacyFields.map(f=><p key={f.id}><strong>{discoveryCatalog.objects.find(o=>o.id===f.object_id)?.title||f.object_id}: {f.source_field}</strong> · {f.sap_handling||'Not mapped'} · {f.sap_target||'Target open'}</p>)}
 <h3>Processes & jobs</h3><p>{processCatalog.processes.length} catalog processes in {processCatalog.categories.length} categories, plus {Object.values(processEntries).filter(x=>x.custom).length} custom</p>
 <div className="dw-stats">{processCatalog.statuses.map(status=><span key={status}>{status}: {Object.values(processEntries).filter(x=>x.status===status).length}</span>)}<span>Unanswered: {processCatalog.processes.filter(p=>!processEntries[p.id]?.status).length}</span></div>
 {processCatalog.processes.filter(p=>['valid','clarify','later'].includes(processEntries[p.id]?.status)).map(p=><p key={p.id}><strong>{p.title}</strong> · {processEntries[p.id]?.status} · {processEntries[p.id]?.frequency||'Frequency open'}</p>)}
 </div>
 <div className="dw-stats"><strong>Completeness check</strong><span>{covered.fields-counts.fields} unmarked fields</span><span>{covered.questions-counts.questions} unanswered questions</span>{decisionsOn&&<span>{covered.decisions-counts.decisions} undecided decisions</span>}<span>{counts.clarify} clarifications</span></div>
 <div className="dw-inline"><label>Show <select value={summaryFilter} onChange={e=>setSummaryFilter(e.target.value)}><option value="all">All objects</option><option value="open">With unresolved points</option>{decisionsOn&&<option value="decisions">With decisions</option>}<option value="todos">With action items</option></select></label></div>
 {scoped.filter(o=>summaryFilter==='all'||summaryFilter==='open'&&(o.fields.some(f=>!val(o.id,'field',f.id).mark||val(o.id,'field',f.id).mark==='clarify')||o.questions.some(q=>val(o.id,'question',q.id).answer===undefined)||o.decisions.some(d=>val(o.id,'decision',d.id).status!=='decided'))||summaryFilter==='decisions'&&o.decisions.some(d=>val(o.id,'decision',d.id).status==='decided')||summaryFilter==='todos'&&todos.some(t=>t.object_id===o.id)).map(o=><div key={o.id} className="dw-summary-object"><h3>{o.title}</h3><p>Fields marked: {o.fields.filter(f=>val(o.id,'field',f.id).mark).length}/{o.fields.length} · Answers: {o.questions.filter(q=>val(o.id,'question',q.id).answer!==undefined).length}/{o.questions.length}{decisionsOn&&<> · Decisions: {o.decisions.filter(d=>val(o.id,'decision',d.id).status==='decided').length}/{o.decisions.length}</>}</p><button className="dw-inline-button" onClick={()=>{selectObject(o.id);setShowSummary(false)}}>Review object →</button></div>)}</div>:
   <div className="dw-workspace"><aside className={`dw-sidebar ${mobileNav?'dw-open':''}`} aria-label="Workshop sections">
    <div className="dw-nav-group"><div className="dw-nav-heading">Capture</div>
     <button className={`dw-nav-item ${scopingTab==='transcripts'?'dw-active':''}`} onClick={()=>openScoping('transcripts')}><span className="dw-nav-label">Transcript analysis<em className="dw-ai-tag">AI</em></span>{transcriptSuggestions.some(x=>x.status==='pending'||x.status==='edited')?<span className="dw-nav-count dw-nav-count-hot">{transcriptSuggestions.filter(x=>x.status==='pending'||x.status==='edited').length} to review</span>:null}</button>
    </div>
    <div className="dw-nav-group"><div className="dw-nav-heading">Customer context</div>
     {FIRST_CALL_SECTIONS.map(([id,title])=><button key={id} className={`dw-nav-item ${firstTab===id?'dw-active':''}`} onClick={()=>openFirst(id)}><span className="dw-nav-label">{title}</span><span className="dw-nav-count">{(firstCall[id]||[]).length||''}</span></button>)}
    </div>
    <div className="dw-nav-group dw-nav-catalog">
     <div className="dw-nav-heading dw-nav-heading-row"><span>{activeModule.label} objects</span><span>{scoped.filter(o=>val(o.id,'object_status','main').status==='done').length}/{scoped.length} done</span></div>
     {usesMap&&<button className={`dw-nav-item dw-nav-map ${showMap&&!firstTab&&!scopingTab&&!showProcesses&&!showSummary?'dw-active':''}`} onClick={openMap}><span className="dw-nav-label">Map</span><span className="dw-nav-count">Master data → Processes → Settlement</span></button>}
     <input className="dw-search" placeholder="Filter objects or T-codes" aria-label="Filter objects" value={search} onChange={e=>setSearch(e.target.value)}/>
     {workshop.previous_workshop_id&&<label className="dw-mini-checkbox"><input type="checkbox" checked={onlyCarried} onChange={e=>setOnlyCarried(e.target.checked)}/>Only carried-over items</label>}
     {discoveryCatalog.areas.map(a=>{const children=objects.filter(o=>o.area===a.id);if(!children.length)return null;const done=children.filter(o=>val(o.id,'object_status','main').status==='done').length;return <details key={a.id} className="dw-area" open={children.some(o=>o.id===selected?.id)||!!search||children.length<=4}>
      <summary><span>{getAreaTitle(a,presenter?workshop.client_language:'en')}</span><span className="dw-nav-count">{done}/{children.length}</span></summary>
      {children.map(o=>{const st=val(o.id,'object_status','main').status||'not_started';return <button className={`dw-nav-item dw-nav-object ${o.id===selected?.id&&!showMap&&!firstTab&&!scopingTab&&!showProcesses&&!showSummary?'dw-active':''}`} key={o.id} onClick={()=>selectObject(o.id)} title={(labels[st]||'Not started')+(germanHoverText(o.id,'object')?' · '+germanHoverText(o.id,'object'):'')}><span className={`dw-dot dw-dot-${STATUS_DOT[st]||'none'}`} aria-label={labels[st]||'Not started'}/><span className={`dw-nav-label ${txByObject[o.id]?.applied?'dw-nav-tx-applied':''}`}>{localizeObject(o,presenter?workshop.client_language:'en').title}</span>{txByObject[o.id]?.waiting?<span className="dw-nav-tx dw-nav-tx-wait" title={txByObject[o.id].waiting+' transcript findings waiting for your approval'}>{txByObject[o.id].waiting}</span>:txByObject[o.id]?.applied?<span className="dw-nav-tx dw-nav-tx-ok" title={txByObject[o.id].applied+' updates applied from transcripts'}>✓</span>:null}</button>})}
     </details>})}
     {!objects.length&&<p className="dw-no-results">No objects match “{search}”. Try Find or ask (Ctrl K).</p>}
    </div>
    <div className="dw-nav-group"><div className="dw-nav-heading">Processes</div>
     <button className={`dw-nav-item ${showProcesses?'dw-active':''}`} onClick={()=>{setShowProcesses(true);setScopingTab(null);setFirstTab(null);setShowSummary(false);setMobileNav(false)}}><span className="dw-nav-label">Processes & jobs</span><span className="dw-nav-count">{Object.values(processEntries).filter(x=>x.status).length}/{processCatalog.processes.length}</span></button>
    </div>
    <div className="dw-nav-group"><div className="dw-nav-heading">Scope & gaps</div>
     <button className={`dw-nav-item ${scopingTab==='gaps'?'dw-active':''}`} onClick={()=>openScoping('gaps')}><span className="dw-nav-label">Fit-gap</span><span className="dw-nav-count">{gaps.length||''}</span></button>
     {[['interfaces','Interfaces'],['forms_reports','Forms & reports'],['raid','Risks & assumptions']].map(([id,title])=><button key={id} className={`dw-nav-item ${scopingTab===id?'dw-active':''}`} onClick={()=>openScoping(id)}><span className="dw-nav-label">{title}</span><span className="dw-nav-count">{inventories[id].length||''}</span></button>)}
    </div>
   </aside>
   <div className="dw-main">
    <div className="dw-mobile-pickers">
     <label><span>Section</span><select value={scopingTab?'s:'+scopingTab:firstTab?'f:'+firstTab:showProcesses?'processes':showSummary?'summary':showMap&&usesMap?'map':'objects'} onChange={e=>{const v=e.target.value;if(v==='map')return openMap();if(v==='objects'){selectObject(selected?.id||objects[0]?.id);return}if(v==='processes'||v==='summary')return goTo({type:'section',id:v});goTo({type:'section',id:v.slice(2)})}}>
      <option value="s:transcripts">Transcript analysis{transcriptSuggestions.some(x=>x.status==='pending'||x.status==='edited')?` (${transcriptSuggestions.filter(x=>x.status==='pending'||x.status==='edited').length} to review)`:''}</option>
      {usesMap&&<option value="map">Map</option>}
      <option value="objects">{activeModule.label} objects</option>
      <optgroup label="Customer context">{FIRST_CALL_SECTIONS.map(([id,title])=><option key={id} value={'f:'+id}>{title}</option>)}</optgroup>
      <option value="processes">Processes & jobs</option>
      <optgroup label="Scope & gaps"><option value="s:gaps">Fit-gap</option><option value="s:interfaces">Interfaces</option><option value="s:forms_reports">Forms & reports</option><option value="s:raid">Risks & assumptions</option></optgroup>
      <option value="summary">Summary & export</option>
     </select></label>
     {!(showMap&&usesMap)&&!firstTab&&!scopingTab&&!showProcesses&&!showSummary&&<label><span>Object</span><select value={selected?.id||''} onChange={e=>selectObject(e.target.value)}>
      {discoveryCatalog.areas.map(a=>{const children=discoveryCatalog.objects.filter(o=>o.area===a.id);if(!children.length)return null;return <optgroup key={a.id} label={getAreaTitle(a,'en')}>{children.map(o=>{const st=val(o.id,'object_status','main').status||'not_started';const tx=txByObject[o.id];return <option key={o.id} value={o.id}>{st==='done'?'● ':st==='in_progress'?'◐ ':'○ '}{o.title}{tx?.waiting?` · ${tx.waiting} to review`:tx?.applied?' · updated from transcript':''}</option>})}</optgroup>})}
     </select></label>}
    </div>{scopingTab==='transcripts'?<Transcripts autoAnalyseId={autoAnalyseId} onAutoAnalysed={()=>setAutoAnalyseId(null)} onOpenObject={id=>{selectObject(id)}} workshop={workshop} session={session} transcripts={transcripts} suggestions={transcriptSuggestions} onRefresh={refreshTranscriptData} onAccept={acceptTranscriptSuggestion} onExisting={existingTranscriptValue} presenter={presenter}/>:['interfaces','forms_reports','raid'].includes(scopingTab)?<ScopingInventory key={scopingTab} kind={scopingTab} rows={inventories[scopingTab]} stakeholders={firstCall.stakeholders} requests={firstCall.requests} onAdd={newInventory} onEdit={changeInventory} onDelete={removeInventory} onGap={inventoryToGap} presenter={presenter}/>:scopingTab==='gaps'?<FitGap entries={entries} legacyFields={legacyFields} processEntries={processEntries} legacyHints={legacyHints} gaps={gaps} ignored={ignoredGaps} stakeholders={firstCall.stakeholders} onAdd={createGap} onEdit={changeGap} onDelete={removeGap} onIgnore={ignoreGapCandidate} onUnignore={unignoreGapCandidate} presenter={presenter} session={session} workshopId={workshop.id} onMerge={mergeGapGroup}/>:firstTab?<FirstCall key={firstTab} section={firstTab} rows={firstCall} workshopId={workshop.id} add={addFirst} edit={editFirst} remove={deleteFirst} onTodo={moveParkToTodo} objectId={selected?.id} presenter={presenter}/>:showProcesses?<ProcessJobs workshopId={workshop.id} entries={processEntries} onChange={changeProcess} presenter={presenter} language={workshop.client_language||'en'} onJump={selectObject} onTask={createProcessTask} categoryNotes={Object.fromEntries(processCatalog.categories.map(cat=>[cat.id,{text:val('process:'+cat.id,'area_note','main').text||'',internal:!!entry('process:'+cat.id,'area_note','main')?.is_internal}]))} onCategoryNote={(id,text,internal)=>writeNote('process:'+id,'area_note','main',text,internal)}/>:showMap&&usesMap?<div className="dw-map"><ExploreMap nodes={mapTree} stat={prepStat} summary={prepSummary} focus={mapAt} onFocus={setMapAt} onOpen={n=>{setMapAt(n.parent);selectObject(n.objectId);window.scrollTo({top:0})}} legend={[['g','Answered'],['b','Wani suggested (from transcripts)'],['r','Nothing yet'],['dash','Out of scope']]}/></div>:selected&&<div className="dw-card">{usesMap&&<button type="button" className="dw-tomap" onClick={openMap}>← Map</button>}<div className="dw-object-heading"><div><div className="dw-kicker">{area?.title} · {selectedIndex+1} / {objects.length}</div><h2 title={germanHoverText(selected.id,'object')}>{displaySelected.title}</h2></div><select aria-label="Object status" value={val(selected.id,'object_status','main').status||'not_started'} onChange={e=>writeEntry(selected.id,'object_status','main',{status:e.target.value})}>{statuses.map(x=><option key={x} value={x}>{labels[x]}</option>)}</select></div>
    <div className="dw-tcodes">{selected.tcodes.map(c=><code key={c}>{c}</code>)}</div>
    {selected.apps?.length>0&&<div className="dw-apps" aria-label="SAP Fiori apps for this object"><span className="dw-apps-label">Fiori apps</span>{selected.apps.map(a=>a.id?<a key={a.id+a.name} className="dw-app" href={'https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/#/detail/Apps(\''+a.id+'\')'} target="_blank" rel="noopener noreferrer" title={(a.note?a.note+' — ':'')+'Open in the SAP Fiori apps library'}><code>{a.id}</code>{a.name}</a>:<span key={a.name} className="dw-app dw-app-noid" title={a.note||'App ID not confirmed — check the Fiori apps library'}>{a.name}</span>)}</div>}
    <div className="dw-context-chips" aria-label="Linked information">
     {[
      ['Owners',firstCall.stakeholders.filter(x=>(x.responsible_for||[]).includes(selected.id)).map(x=>x.name).join(', ')||'—',()=>openFirst('stakeholders')],
      ['Pain points / goals',firstCall.drivers.filter(x=>x.kind==='pain'&&(x.affected||[]).includes(selected.id)).length+' / '+firstCall.drivers.filter(x=>x.kind==='goal'&&(x.affected||[]).includes(selected.id)).length,()=>openFirst('drivers')],
      ['Open requests',firstCall.requests.filter(x=>x.related_id===selected.id&&x.status==='open').length,()=>openFirst('requests')],
      ['Gaps',gaps.filter(g=>g.related_id===selected.id).length,()=>openScoping('gaps')],
      ['Processes valid',processCatalog.processes.filter(p=>p.relatedObjects?.split(',').includes(selected.id)&&processEntries[p.id]?.status==='valid').length,()=>setShowProcesses(true)],
      ['Source fields open',legacyFields.filter(x=>x.object_id===selected.id&&(!x.sap_handling||x.sap_handling==='clarify')).length+' / '+legacyFields.filter(x=>x.object_id===selected.id).length,()=>{const el=document.getElementById('dw-legacy');if(el){el.open=true;el.scrollIntoView({behavior:'smooth',block:'start'})}}],
     ].map(([k,v,fn])=><button type="button" key={k} className="dw-chip" onClick={fn}><span>{k}</span><strong>{v}</strong></button>)}
    </div>
<p className="dw-description">{displaySelected.plain}</p>
    {val(selected.id,'object_status','main').status!=='out_of_scope'&&<>
    <Section title="Legacy data & source mapping" count={legacyFields.filter(x=>x.object_id===selected.id).length+' fields'} open={false} id="dw-legacy"><p className="dw-caption">Source systems, uploaded legacy fields and AI mapping hints.</p>
    <ObjectSourcePicker workshopId={workshop.id} objectId={selected.id} systems={sourceSystems} value={objectSources[selected.id]} onSave={updateObjectSources} presenter={presenter}/>
    <LegacyHintsPanel objectId={selected.id} hints={legacyHints} onReview={reviewLegacyHint} presenter={presenter}/>
    <LegacyFieldsGrid workshopId={workshop.id} object={selected} systems={sourceSystems} fields={legacyFields} onAdd={addExtraField} onEdit={editExtraField} onDelete={removeExtraField} onPaste={pasteExtraFields} presenter={presenter} session={session}/>

    </Section>

    <nav className="dw-workflow-nav" aria-label="Discovery workflow sections">
      {[
        {id:'dw-fields',title:'Fields',progress:`${selected.fields.filter(f=>!!val(selected.id,'field',f.id).mark).length}/${selected.fields.length}`},
        {id:'dw-questions',title:'Questions',progress:`${selected.questions.filter(q=>{const a=val(selected.id,'question',q.id).answer;return a!==undefined&&a!==''&&(!Array.isArray(a)||a.length)}).length}/${selected.questions.length}`},
        decisionsOn&&{id:'dw-decisions',title:'Decisions',progress:`${selected.decisions.filter(d=>val(selected.id,'decision',d.id).status==='decided').length}/${selected.decisions.length}`},
        {id:'dw-actions',title:'Notes & actions',progress:String(todos.filter(t=>t.object_id===selected.id&&!t.done).length)+' open'}
      ].filter(Boolean).map(x=><button key={x.id} type="button" onClick={()=>{const el=document.getElementById(x.id);if(el){el.open=true;el.scrollIntoView({behavior:'smooth',block:'start'})}}}>{x.title}<strong>{x.progress}</strong></button>)}
    </nav>
    {!presenter&&<Section id="dw-legacy-today" title="Current legacy process" count="Notes" open={false}><NoteInput label="How the customer works today" value={val(selected.id,'legacy_today','main').text} onChange={v=>writeNote(selected.id,'legacy_today','main',v)}/></Section>}
    <Section id="dw-fields" title="Key fields" count={selected.fields.length} summary={`${selected.fields.filter(f=>!!val(selected.id,'field',f.id).mark).length} marked`}>
     <div className="dw-field-toolbar"><div className="dw-field-legend" aria-label="Field status colours">
      {[['needed','Needed'],['not_needed','Not needed'],['clarify','Clarify'],['none','Unmarked']].map(([mark,title])=><span className="dw-field-legend-item" key={mark}><span className={`dw-status-light dw-status-light-${mark}`} aria-hidden="true"><StatusGlyph mark={mark}/></span>{title}</span>)}
     </div><small className="dw-field-help">Click a light to change status · pencil to add a note</small></div>
     <div className="dw-compact-list">{displaySelected.fields.filter(f=>showOptional||f.tier==='core').map(f=><Fragment key={selected.id+':'+f.id}><CompactField field={f} presenter={presenter} value={val(selected.id,'field',f.id)} onChange={v=>writeEntry(selected.id,'field',f.id,v)}/>{txHint(f.id)}</Fragment>)}
     {Object.values(entries).filter(x=>x.object_id===selected.id&&x.item_type==='custom_field').map(x=><CompactField key={selected.id+':custom:'+x.item_id} field={{label:x.value?.label||'Custom field',tier:'optional'}} presenter={presenter} value={x.value||{}} onChange={v=>writeEntry(selected.id,'custom_field',x.item_id,v)}/>)}</div>
     <div className="dw-compact-footer">
      {selected.fields.some(f=>f.tier==='optional')&&<button className="dw-inline-button" onClick={()=>setShowOptional(x=>!x)}>{showOptional?'Hide optional fields':`Show optional fields (${selected.fields.filter(f=>f.tier==='optional').length})`}</button>}
      {!presenter&&<div className="dw-inline"><input className="dw-input" aria-label="New custom field" placeholder="Add another field" value={customLabel} onChange={e=>setCustomLabel(e.target.value)}/><button className="dw-button" onClick={()=>addCustom('custom_field',customLabel)}>+ Add</button></div>}
     </div>
    </Section>
    <Section id="dw-questions" title="Process questions" count={selected.questions.length} open={false} summary={`${selected.questions.filter(q=>{const a=val(selected.id,'question',q.id).answer;return a!==undefined&&a!==''&&(!Array.isArray(a)||a.length)}).length} answered`}>{selected.questions.map((q,i)=><Fragment key={q.id}><details id={'dw-i-'+q.id} className="dw-section" style={{marginBottom:6,borderRadius:9}}><summary style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',cursor:'pointer'}}><span aria-hidden="true" style={{color:(()=>{const a=val(selected.id,'question',q.id).answer;return a!==undefined&&a!==''&&(!Array.isArray(a)||a.length)?'#16a34a':'#94a3b8'})(),fontWeight:700}}>●</span><span style={{flex:1,minWidth:0}}>{displaySelected.questions[i]?.text||q.text}</span><small style={{maxWidth:'35%',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',color:'#16a34a'}}>{(()=>{const a=val(selected.id,'question',q.id).answer;return Array.isArray(a)?a.join(', '):typeof a==='string'||typeof a==='number'?String(a):''})()}</small></summary><div className="dw-section-body"><QuestionEditor item={q} display={displaySelected.questions[i]} value={val(selected.id,'question',q.id)} linkedSizing={SIZING_LINKS[q.id]?firstCall.sizing.find(x=>x.metric_id===SIZING_LINKS[q.id])?.value:null} onChange={v=>{writeEntry(selected.id,'question',q.id,v);if(SIZING_LINKS[q.id])editFirst('sizing',{metric_id:SIZING_LINKS[q.id]},{metric_id:SIZING_LINKS[q.id],value:v.answer===''?null:v.answer,source:'client'})}}/></div></details>{txHint(q.id)}</Fragment>)}
 {Object.values(entries).filter(x=>x.object_id===selected.id&&x.item_type==='custom_question').map(x=><QuestionEditor key={x.item_id} item={{text:x.value?.text,type:'text'}} value={{answer:x.value?.answer||''}} onChange={v=>writeEntry(selected.id,'custom_question',x.item_id,{...x.value,answer:v.answer})}/>)}
 <div className="dw-inline"><input className="dw-input" placeholder="Add custom question" aria-label="New custom question" value={customQuestion} onChange={e=>setCustomQuestion(e.target.value)}/><button className="dw-button" onClick={()=>addCustom('custom_question',customQuestion)}>+ Question</button></div></Section>
    {decisionsOn&&<Section id="dw-decisions" title="Decisions" count={selected.decisions.length} open={false} summary={`${selected.decisions.filter(d=>val(selected.id,'decision',d.id).status==='decided').length} decided`}>{selected.decisions.map((d,i)=><Fragment key={d.id}><DecisionEditor item={d} display={displaySelected.decisions[i]} stakeholders={firstCall.stakeholders} value={val(selected.id,'decision',d.id)} onChange={v=>writeEntry(selected.id,'decision',d.id,v)}/>{txHint(d.id)}</Fragment>)}</Section>}
    {!presenter&&<Section title="Ask Wani & follow-ups" count="AI" open={false}><div className="dw-ai-box"><p className="dw-caption">Suggestions only. Nothing is added to your notes unless you select Save.</p><div className="dw-inline"><button className="dw-button" disabled={!!aiBusy||!!pending||!!processPending} onClick={()=>askAI('followups')}>{aiBusy==='followups'?'Thinking…':'Suggest follow-ups'}</button></div>{followups.map((q,i)=><div className="dw-item" key={i}><strong>{q.question}</strong><p className="dw-caption">{q.why}</p><button className="dw-inline-button" onClick={()=>addCustom('custom_question',q.question)}>Add as custom question</button></div>)}<textarea rows="2" placeholder="Ask about the current SAP PM object…" value={aiQuestion} onChange={e=>setAiQuestion(e.target.value)}/><button className="dw-button" disabled={!!aiBusy||!aiQuestion.trim()} onClick={()=>askAI('ask')}>{aiBusy==='ask'?'Asking…':'Ask Wani'}</button>{aiAnswer&&<div className="dw-ai-answer"><p>{aiAnswer}</p><button className="dw-inline-button" onClick={()=>{writeNote(selected.id,'note','main',(val(selected.id,'note','main').text||'')+'\\n'+aiAnswer,true)}}>Save to internal notes</button></div>}</div></Section>}
    {!presenter&&area&&<Section id="dw-area-notes" title={'Area notes · '+getAreaTitle(area,'en')} count={val(area.id,'area_note','main').text?.trim()?'Saved':'Empty'} open={false}><NoteInput label={'Notes for all '+getAreaTitle(area,'en')+' objects'} value={val(area.id,'area_note','main').text} onChange={v=>writeNote(area.id,'area_note','main',v)} internal={entry(area.id,'area_note','main')?.is_internal} onInternal={v=>writeNote(area.id,'area_note','main',val(area.id,'area_note','main').text||'',v)}/></Section>}
    <Section id="dw-actions" title="Notes & action items" count={todos.filter(t=>t.object_id===selected.id).length} open={false}><NoteInput label="Object notes" value={val(selected.id,'note','main').text} onChange={v=>writeNote(selected.id,'note','main',v)} internal={entry(selected.id,'note','main')?.is_internal} onInternal={v=>writeNote(selected.id,'note','main',val(selected.id,'note','main').text||'',v)}/>
    {!presenter&&<><div className="dw-inline"><input className="dw-input" aria-label="New action item" value={newTodo} onChange={e=>setNewTodo(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addTodo()}}} placeholder="Add follow-up / action item…"/><button className="dw-button" onClick={addTodo}>Add</button></div>{todos.filter(t=>t.object_id===selected.id).map(t=><div key={t.id} className="dw-task"><label><input type="checkbox" checked={t.done} onChange={e=>editTodo(t.id,{done:e.target.checked})}/>{t.text}</label><input aria-label="Owner" placeholder="Owner" defaultValue={t.owner||''} onBlur={e=>editTodo(t.id,{owner:e.target.value})}/><input aria-label="Due date" type="date" defaultValue={t.due_date||''} onChange={e=>editTodo(t.id,{due_date:e.target.value||null})}/><button className="dw-button" onClick={()=>deleteTodo(t.id)}>Remove</button></div>)}</>}</Section>
    </>}
    <div className="dw-pagination"><button className="dw-button" disabled={selectedIndex<=0} onClick={()=>selectObject(objects[selectedIndex-1].id)}>← Previous</button><span>{selectedIndex+1}/{objects.length}</span><button className="dw-button dw-primary" disabled={selectedIndex>=objects.length-1} onClick={()=>selectObject(objects[selectedIndex+1].id)}>Next →</button></div>
    </div>}</div></div>}
   </>}
  </div>
 </main>
}
