import { useEffect, useRef, useState } from 'react'
import './SectionNav.css'

// One navigation for all Wani sections. Desktop: tabs in the page's top bar.
// Phone: a fixed bottom bar with icon + label (section pages) or a "Sections" menu (chat).

const svg = d => ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
export const IconSecChat = svg(<path d="M4 5h16v11H9l-5 4z" />)
export const IconSecCode = svg(<><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></>)
export const IconSecChanges = svg(<><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>)
export const IconSecFindings = svg(<><path d="M4 7a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4z" /><path d="M10 9.5h4M10 14.5h4" /></>)
export const IconSecImpl = svg(<><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>)

export const SECTIONS = [
  { key: 'chat', href: '/', label: 'Chat', hint: 'Ask Wani anything about SAP', Icon: IconSecChat },
  { key: 'code', href: '/code', label: 'Code', hint: 'Analyse programs, ask about them', Icon: IconSecCode },
  { key: 'changes', href: '/changes', label: 'Changes', hint: 'Requirement → FS → code check → tests', Icon: IconSecChanges },
  { key: 'findings', href: '/findings', label: 'Findings', hint: 'Solved tickets, numbered', Icon: IconSecFindings },
  { key: 'implementation', href: '/implementation', label: 'Implementation', short: 'Projects', hint: 'Discovery workshops and project phases', Icon: IconSecImpl },
]

export function currentSection(path = typeof window !== 'undefined' ? window.location.pathname : '/') {
  if (path.startsWith('/discovery') || path.startsWith('/explore')) return 'implementation'
  const hit = SECTIONS.find(s => s.href !== '/' && path.startsWith(s.href))
  return hit ? hit.key : 'chat'
}

// Tabs for the desktop top bar; on phones the bottom bar takes over.
export function SectionTabs({ current = currentSection() }) {
  return (
    <nav className="sn-tabs" aria-label="Wani sections">
      {SECTIONS.map(({ key, href, label, Icon }) => (
        <a key={key} href={href} aria-current={current === key ? 'page' : undefined}><Icon size={15} />{label}</a>
      ))}
    </nav>
  )
}

export function SectionBar({ current = currentSection() }) {
  return (
    <nav className="sn-bar" aria-label="Wani sections">
      {SECTIONS.map(({ key, href, label, short, Icon }) => (
        <a key={key} href={href} aria-current={current === key ? 'page' : undefined}><Icon size={20} /><span>{short || label}</span></a>
      ))}
    </nav>
  )
}

// Both: tabs on desktop, bottom bar on phones (CSS decides which shows).
export default function SectionNav({ current }) {
  return <><SectionTabs current={current} /><SectionBar current={current} /></>
}

// Chat header on phones: one labelled button instead of a row of unexplained icons.
export function SectionMenu({ dark = true }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = e => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className={'sn-menu' + (dark ? '' : ' sn-light')} ref={box}>
      <button className="sn-menu-btn" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(o => !o)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" /><rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" /></svg>
        <span className="sn-menu-t">Sections</span>
      </button>
      {open && (
        <div className="sn-menu-pop" role="menu">
          {SECTIONS.filter(s => s.key !== 'chat').map(({ key, href, label, hint, Icon }) => (
            <a key={key} href={href} role="menuitem"><Icon size={20} /><span><strong>{label}</strong><small>{hint}</small></span></a>
          ))}
        </div>
      )}
    </div>
  )
}
