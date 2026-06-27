import { useState, useEffect, createContext, useContext } from 'react'
import Login from './Login'
import Signup from './Signup'
import Sidebar from './Sidebar'
import Chat from './Chat'
import Search from './Search'
import Analysis from './Analysis'

// ─── Theme Context ────────────────────────────────────────────────────────────
export const ThemeContext = createContext({ theme: 'dark', toggleTheme: () => {} })
export const useTheme = () => useContext(ThemeContext)

function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    // Initialise from storage on first render — no flash
    return localStorage.getItem('sf_theme') || 'dark'
  })

  useEffect(() => {
    // Apply theme to <html> so every CSS var resolves correctly
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('sf_theme', theme)
  }, [theme])

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────────
function AppInner() {
  const [user, setUser] = useState(null)
  const [authMode, setAuthMode] = useState('login')
  const [view, setView] = useState('chat')
  const [activeChatId, setActiveChatId] = useState(null)
  const [chatKey, setChatKey] = useState(0)

  useEffect(() => {
    const stored = localStorage.getItem('sf_user')
    const token  = localStorage.getItem('sf_token')
    if (stored && token) {
      try { setUser(JSON.parse(stored)) } catch { /* bad data */ }
    }
  }, [])

  const onAuth    = (u) => setUser(u)
  const onLogout  = () => {
    localStorage.removeItem('sf_token')
    localStorage.removeItem('sf_user')
    setUser(null)
    setAuthMode('login')
  }
  const onNewChat = () => {
    setActiveChatId(null)
    setChatKey((k) => k + 1)
    setView('chat')
  }
  const onSelectChat  = (id) => { setActiveChatId(id); setView('chat') }
  const onChatCreated = (id) => setActiveChatId(id)

  if (!user) {
    return authMode === 'login'
      ? <Login onAuth={onAuth} onSwitch={() => setAuthMode('signup')} />
      : <Signup onAuth={onAuth} onSwitch={() => setAuthMode('login')} />
  }

  return (
    <div className="layout">
      <Sidebar
        user={user}
        activeView={view}
        onView={(v) => setView(v)}
        activeChatId={activeChatId}
        onSelectChat={onSelectChat}
        onNewChat={onNewChat}
        onLogout={onLogout}
      />
      <div className="main">
        {view === 'chat'     && <Chat key={chatKey} user={user} activeChatId={activeChatId} onChatCreated={onChatCreated} />}
        {view === 'search'   && <Search user={user} showSaved={false} />}
        {view === 'saved'    && <Search user={user} showSaved={true} />}
        {view === 'analysis' && <Analysis user={user} />}
      </div>
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  )
}
