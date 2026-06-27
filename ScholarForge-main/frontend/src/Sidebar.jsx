import { useEffect, useState } from 'react'
import { getChatHistory } from './api'
import { useTheme } from './App'

function groupByDate(chats) {
  const now = new Date()
  const today = [], week = [], older = []
  chats.forEach((c) => {
    const d = new Date(c.created_at || c.updated_at || Date.now())
    const diff = (now - d) / 86400000
    if (diff < 1) today.push(c)
    else if (diff < 7) week.push(c)
    else older.push(c)
  })
  return { today, week, older }
}

// SVG icons — no emojis
const IconChat = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
)
const IconSearch = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
)
const IconAnalysis = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
  </svg>
)
const IconBookmark = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
  </svg>
)
const IconMessage = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
)
const IconLogout = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
  </svg>
)
// Sun icon (light mode)
const IconSun = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="5"/>
    <line x1="12" y1="1" x2="12" y2="3"/>
    <line x1="12" y1="21" x2="12" y2="23"/>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
    <line x1="1" y1="12" x2="3" y2="12"/>
    <line x1="21" y1="12" x2="23" y2="12"/>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
  </svg>
)
// Moon icon (dark mode)
const IconMoon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
  </svg>
)

export default function Sidebar({ user, activeView, onView, activeChatId, onSelectChat, onNewChat, onLogout }) {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError]   = useState('')
  const { theme, toggleTheme } = useTheme()

  useEffect(() => {
    if (user?.id) {
      setLoading(true)
      setError('')
      getChatHistory(user.id)
        .then((r) => { setHistory(r.data?.chats || []); setError('') })
        .catch((err) => { setError('Failed to load chat history'); console.error(err) })
        .finally(() => setLoading(false))
    }
  }, [user, activeChatId])

  const { today, week, older } = groupByDate(history)
  const initials = (user?.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

  const HistorySection = ({ label, items }) => {
    if (!items.length) return null
    return (
      <>
        <div className="section-label">{label}</div>
        {items.map((c) => (
          <div
            key={c.id}
            className={`history-item ${activeChatId === c.id ? 'active-chat' : ''}`}
            onClick={() => onSelectChat(c.id)}
            title={c.title || 'Untitled chat'}
          >
            <span style={{ color: 'var(--text-3)', display: 'flex', alignItems: 'center' }}><IconMessage /></span>
            <span>{c.title || 'Untitled chat'}</span>
          </div>
        ))}
      </>
    )
  }

  return (
    <div className="sidebar">
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon" style={{ fontSize: 13, fontWeight: 700, letterSpacing: '-0.5px' }}>SF</div>
        <div className="sidebar-logo-text">ScholarForge</div>
      </div>

      <div className="sidebar-nav">
        <button className={`nav-item ${activeView === 'chat' ? 'active' : ''}`} onClick={() => onView('chat')}>
          <span className="icon"><IconChat /></span> AI Chat
        </button>
        <button className={`nav-item ${activeView === 'search' ? 'active' : ''}`} onClick={() => onView('search')}>
          <span className="icon"><IconSearch /></span> Search Papers
        </button>
        <button className={`nav-item ${activeView === 'analysis' ? 'active' : ''}`} onClick={() => onView('analysis')}>
          <span className="icon"><IconAnalysis /></span> AI Analysis
        </button>
      </div>

      {/* Saved Papers */}
      <div style={{ padding: '0 8px 4px' }}>
        <div className="section-label">Library</div>
        <div
          className={`history-item ${activeView === 'saved' ? 'active-chat' : ''}`}
          onClick={() => onView('saved')}
        >
          <span style={{ color: 'var(--text-3)', display: 'flex', alignItems: 'center' }}><IconBookmark /></span>
          <span>Saved Papers</span>
        </div>
      </div>

      {/* Chat history */}
      {activeView === 'chat' && (
        <>
          <button className="new-chat-btn" onClick={onNewChat}>
            <span>+</span> New Chat
          </button>
          {error && (
            <div style={{ padding: '8px 16px', fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>
              {error}
            </div>
          )}
          {loading && (
            <div style={{ padding: '8px 16px', fontSize: 12, color: 'var(--text-3)' }}>
              Loading chats...
            </div>
          )}
          <div className="sidebar-section">
            <HistorySection label="Today" items={today} />
            <HistorySection label="Last 7 Days" items={week} />
            <HistorySection label="Older" items={older} />
            {!loading && history.length === 0 && (
              <div style={{ padding: '12px 10px', fontSize: 12, color: 'var(--text-3)' }}>
                No chats yet. Start one above.
              </div>
            )}
          </div>
        </>
      )}

      {activeView !== 'chat' && <div style={{ flex: 1 }} />}

      <div className="sidebar-bottom">
        {/* Theme toggle */}
        <button className="bottom-item theme-toggle-btn" onClick={toggleTheme} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
          <span style={{ display: 'flex', alignItems: 'center' }}>
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </span>
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>

        <div className="bottom-item">
          <div className="user-avatar">{initials}</div>
          <span style={{ fontSize: 13 }}>{user?.name || user?.email || 'Account'}</span>
        </div>
        <button className="bottom-item danger" onClick={onLogout}>
          <span style={{ display: 'flex', alignItems: 'center' }}><IconLogout /></span> Logout
        </button>
      </div>
    </div>
  )
}
