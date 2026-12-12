import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom'
import {
  askTutor,
  findSimilarQuestions,
  fetchChatSessions,
  createChatSession,
  sendSessionMessage,
  deleteChatSession,
} from './services/api'
import { isQuestionSearchRequest } from './services/intent'
import type { ChatSession, Message } from './types/api'
import { Mark } from './components/Mark'
import { ChatMessage } from './components/ChatMessage'
import { TopicAnalytics } from './components/TopicAnalytics'
import { PracticeGenerator } from './components/PracticeGenerator'
import { AdminDocuments } from './components/AdminDocuments'
import { LandingPage } from './components/LandingPage'
import { AuthPage } from './components/AuthPage'
import { ProfileSetup } from './components/ProfileSetup'
import { useAuth } from './context/AuthContext'
import './App.css'

const STORAGE_KEY_PREFIX = 'paperwise_chat_sessions_v1'
const SIDEBAR_MIN_WIDTH = 240
const SIDEBAR_MAX_WIDTH = 440
const SIDEBAR_DEFAULT_WIDTH = 300
const SIDEBAR_WIDTH_KEY = 'paperwise_sidebar_width_v1'
const INITIAL_HISTORY_COUNT = 30
const HISTORY_PAGE_SIZE = 10

function getInitialSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    const parsed = raw ? parseInt(raw, 10) : NaN
    if (!Number.isNaN(parsed)) {
      return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, parsed))
    }
  } catch {
    // ignore
  }
  return SIDEBAR_DEFAULT_WIDTH
}

function createEmptySession(): ChatSession {
  return {
    id: `session_${Date.now()}`,
    title: 'New chat',
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

function getStorageKey(userId?: string): string {
  return userId ? `${STORAGE_KEY_PREFIX}_${userId}` : `${STORAGE_KEY_PREFIX}_guest`
}

function getActiveSessionKey(userId?: string): string {
  return userId ? `paperwise_active_session_v1_${userId}` : 'paperwise_active_session_v1_guest'
}

function getSessionsForKey(storageKey: string): ChatSession[] {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) {
      const parsed = JSON.parse(raw) as ChatSession[]
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
      }
    }
  } catch {
    // Fallback on error
  }
  const defaultId = `session_${Date.now()}`
  return [
    {
      id: defaultId,
      title: 'New chat',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ]
}

function App() {
  const { user, isAuthenticated, isLoading: authIsLoading, needsOnboarding, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const storageKey = getStorageKey(user?.id)
  const activeSessionKey = getActiveSessionKey(user?.id)
  const loadedStorageKeyRef = useRef<string>(storageKey)

  const [practiceTopic, setPracticeTopic] = useState<string>('')
  const [practiceGrade, setPracticeGrade] = useState<number | undefined>(undefined)
  const [sessions, setSessions] = useState<ChatSession[]>(() => getSessionsForKey(storageKey))
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initial = getSessionsForKey(storageKey)
    try {
      const savedId = localStorage.getItem(activeSessionKey)
      if (savedId && initial.some((s) => s.id === savedId)) {
        return savedId
      }
    } catch {
      // ignore
    }
    return initial[0]?.id || `session_${Date.now()}`
  })
  const [question, setQuestion] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState<number>(getInitialSidebarWidth)
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(INITIAL_HISTORY_COUNT)
  const [historyOffset, setHistoryOffset] = useState(0)
  const [hasMoreServerHistory, setHasMoreServerHistory] = useState(false)
  const [isServerHistoryReady, setIsServerHistoryReady] = useState<boolean | null>(null)
  const [isLoadingMoreHistory, setIsLoadingMoreHistory] = useState(false)
  const [historyLoadError, setHistoryLoadError] = useState('')
  const isResizingRef = useRef(false)
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement | null>(null)

  const messageRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const conversationEndRef = useRef<HTMLDivElement | null>(null)

  // Reload user-scoped chat sessions from localStorage + PostgreSQL when user changes
  useEffect(() => {
    let cancelled = false

    if (loadedStorageKeyRef.current !== storageKey) {
      const nextSessions = getSessionsForKey(storageKey)
      loadedStorageKeyRef.current = storageKey
      setVisibleHistoryCount(INITIAL_HISTORY_COUNT)
      setHistoryOffset(0)
      setHasMoreServerHistory(false)
      setIsServerHistoryReady(null)
      setIsLoadingMoreHistory(false)
      setHistoryLoadError('')
      let savedId: string | null = null
      try {
        savedId = localStorage.getItem(activeSessionKey)
      } catch {
        // ignore
      }

      if (savedId && nextSessions.some((s) => s.id === savedId)) {
        setSessions(nextSessions)
        setActiveSessionId(savedId)
      } else {
        const existingEmpty = nextSessions.find((s) => s.messages.length === 0)
        if (existingEmpty) {
          setSessions(nextSessions)
          setActiveSessionId(existingEmpty.id)
        } else {
          const fresh = createEmptySession()
          setSessions([fresh, ...nextSessions])
          setActiveSessionId(fresh.id)
        }
      }
      setError('')
    }

    if (isAuthenticated && user && !user.is_admin) {
      setIsServerHistoryReady(null)
      void fetchChatSessions(INITIAL_HISTORY_COUNT, 0)
        .then((dbSessions) => {
          if (cancelled) return
          setHistoryOffset(dbSessions.length)
          setHasMoreServerHistory(dbSessions.length === INITIAL_HISTORY_COUNT)
          setIsServerHistoryReady(dbSessions.length > 0)
          if (dbSessions.length === 0) return
          let savedId: string | null = null
          try {
            savedId = localStorage.getItem(activeSessionKey)
          } catch {
            // ignore
          }
          if (savedId && dbSessions.some((s) => s.id === savedId)) {
            setSessions(dbSessions)
            setActiveSessionId(savedId)
          } else if (savedId && getSessionsForKey(storageKey).some((s) => s.id === savedId)) {
            const cachedActiveSession = getSessionsForKey(storageKey).find((s) => s.id === savedId)
            if (cachedActiveSession) {
              setSessions([...dbSessions, cachedActiveSession])
              setActiveSessionId(savedId)
            }
          } else {
            const fresh = createEmptySession()
            setSessions([fresh, ...dbSessions])
            setActiveSessionId(fresh.id)
          }
        })
        .catch(() => {
          // Keep cached localStorage sessions if backend is temporarily unreachable
          if (!cancelled) setIsServerHistoryReady(false)
        })
    }

    return () => {
      cancelled = true
    }
  }, [storageKey, isAuthenticated, user])

  // Persist sessions and activeSessionId to the active user's localStorage keys
  useEffect(() => {
    if (loadedStorageKeyRef.current !== storageKey) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(sessions))
    } catch {
      // Storage quota or privacy mode
    }
  }, [sessions, storageKey])

  useEffect(() => {
    if (loadedStorageKeyRef.current !== storageKey) return
    try {
      localStorage.setItem(activeSessionKey, activeSessionId)
    } catch {
      // Storage quota or privacy mode
    }
  }, [activeSessionId, activeSessionKey, storageKey])

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth))
    } catch {
      // ignore
    }
  }, [sidebarWidth])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return
      const clamped = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, e.clientX))
      setSidebarWidth(clamped)
    }
    const handleMouseUp = () => {
      if (!isResizingRef.current) return
      isResizingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault()
    isResizingRef.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  // Close profile menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setIsProfileMenuOpen(false)
      }
    }
    if (isProfileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isProfileMenuOpen])

  // Get active session and its messages
  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0]
  const messages = activeSession?.messages ?? []

  // Auto-scroll on new messages or loading state
  const isChatTab = !user?.is_admin && (location.pathname === '/chat' || (location.pathname === '/' && isAuthenticated && !needsOnboarding))
  useEffect(() => {
    if (isChatTab) {
      conversationEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages.length, isLoading, isChatTab])

  const startNewChat = () => {
    navigate('/chat')
    if (activeSession && activeSession.messages.length === 0) {
      composerRef.current?.focus()
      return
    }

    const newId = `session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const newSession: ChatSession = {
      id: newId,
      title: 'New chat',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    setSessions((prev) => [newSession, ...prev])
    setActiveSessionId(newId)
    setError('')
    setQuestion('')
    composerRef.current?.focus()
  }

  const selectSession = (sessionId: string) => {
    navigate('/chat')
    setActiveSessionId(sessionId)
    setError('')
    setQuestion('')
    if (window.innerWidth < 768) {
      setIsSidebarOpen(false)
    }
  }

  const handlePracticeTopic = (topicName: string, grade?: number) => {
    setPracticeTopic(topicName)
    setPracticeGrade(grade)
    navigate('/practice')
  }

  const deleteSession = (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (isAuthenticated && !sessionId.startsWith('session_')) {
      void deleteChatSession(sessionId).catch(() => {})
    }
    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== sessionId)
      if (filtered.length === 0) {
        const fallback: ChatSession = {
          id: `session_${Date.now()}`,
          title: 'New chat',
          messages: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        }
        setActiveSessionId(fallback.id)
        return [fallback]
      }
      if (activeSessionId === sessionId) {
        setActiveSessionId(filtered[0].id)
      }
      return filtered
    })
  }

  const loadMoreHistory = async () => {
    if (isLoadingMoreHistory) return

    setHistoryLoadError('')
    if (isServerHistoryReady !== true || !isAuthenticated || !user || user.is_admin) {
      setVisibleHistoryCount((count) => count + HISTORY_PAGE_SIZE)
      return
    }

    setIsLoadingMoreHistory(true)
    try {
      const nextSessions = await fetchChatSessions(HISTORY_PAGE_SIZE, historyOffset)
      setSessions((previousSessions) => {
        const existingIds = new Set(previousSessions.map((session) => session.id))
        return [
          ...previousSessions,
          ...nextSessions.filter((session) => !existingIds.has(session.id)),
        ]
      })
      setHistoryOffset((offset) => offset + nextSessions.length)
      setHasMoreServerHistory(nextSessions.length === HISTORY_PAGE_SIZE)
      setVisibleHistoryCount((count) => count + HISTORY_PAGE_SIZE)
    } catch {
      setHistoryLoadError('Could not load more chats. Please try again.')
    } finally {
      setIsLoadingMoreHistory(false)
    }
  }

  const focusComposer = () => {
    composerRef.current?.focus()
  }

  const askQuestion = async (event?: FormEvent) => {
    event?.preventDefault()
    const value = question.trim()
    if (!value || isLoading) return

    const userMsgId = Date.now()
    const userMessage: Message = {
      id: userMsgId,
      role: 'user',
      content: value,
      createdAt: Date.now(),
    }

    setQuestion('')
    setError('')
    setIsLoading(true)

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== activeSessionId) return s
        const isFirst = s.messages.length === 0
        const newTitle = isFirst ? (value.length > 28 ? value.slice(0, 28) + '...' : value) : s.title
        return {
          ...s,
          title: newTitle,
          messages: [...s.messages, userMessage],
          updatedAt: Date.now(),
        }
      }),
    )

    if (isQuestionSearchRequest(value)) {
      try {
        const results = await findSimilarQuestions(value)
        const assistantMsg: Message = {
          id: Date.now() + 1,
          role: 'assistant',
          content:
            results.length > 0
              ? `I found **${results.length}** past paper question${results.length > 1 ? 's' : ''} related to this topic:`
              : 'I searched the past paper database, but could not find any questions specifically related to that topic. Try searching for topics like "polymers", "photosynthesis", "nitrogen cycle", "urinary system", or "forces".',
          similarQuestions: results,
          createdAt: Date.now(),
        }

        setSessions((prev) =>
          prev.map((s) =>
            s.id === activeSessionId
              ? { ...s, messages: [...s.messages, assistantMsg], updatedAt: Date.now() }
              : s,
          ),
        )
      } catch {
        setError('The tutor could not find similar questions. Check that the backend is running and try again.')
      } finally {
        setIsLoading(false)
      }
      return
    }

    try {
      let targetSessionId = activeSessionId
      let answer = ''
      let resolvedTitle: string | undefined

      if (isAuthenticated) {
        if (targetSessionId.startsWith('session_')) {
          const created = await createChatSession(
            value.length > 40 ? `${value.slice(0, 40)}...` : value,
          )
          targetSessionId = created.id
          setSessions((prev) =>
            prev.map((s) => (s.id === activeSessionId ? { ...s, id: created.id } : s)),
          )
          setActiveSessionId(created.id)
        }
        const res = await sendSessionMessage(targetSessionId, value)
        answer = res.answer
        resolvedTitle = res.title
      } else {
        answer = await askTutor(value)
      }

      const assistantMsg: Message = {
        id: Date.now() + 1,
        role: 'assistant',
        content: answer,
        createdAt: Date.now(),
      }

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                title: resolvedTitle || s.title,
                messages: [...s.messages, assistantMsg],
                updatedAt: Date.now(),
              }
            : s,
        ),
      )
    } catch {
      setError('The tutor could not answer. Check that the backend is running and VITE_API_URL points to the correct port.')
    } finally {
      setIsLoading(false)
    }
  }

  // Filter only sessions that have at least one message or the current empty session
  const historySessions = sessions.filter((s) => s.messages.length > 0 || s.id === activeSessionId)
  const visibleHistorySessions = historySessions.slice(0, visibleHistoryCount)
  const canLoadMoreHistory = isAuthenticated && user && !user.is_admin
    ? isServerHistoryReady === true
      ? hasMoreServerHistory
      : isServerHistoryReady === false && historySessions.length > visibleHistoryCount
    : historySessions.length > visibleHistoryCount

  // Loading spinner while auth is initializing
  if (authIsLoading) {
    return (
      <div className="auth-card-layout" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <div className="auth-logo-mark" style={{ width: 36, height: 36, borderRadius: 8 }}><Mark /></div>
          <div className="auth-spinner" style={{ width: 22, height: 22 }} />
        </div>
      </div>
    )
  }

  // Helper render for the authenticated main workspace (Chat, Analytics, Practice, Admin Documents)
  const renderAuthenticatedWorkspace = (tab: 'chat' | 'analytics' | 'practice' | 'admin-documents') => (
    <main
      className={`page ${messages.length > 0 && tab === 'chat' ? 'chat-mode' : ''} ${messages.length === 0 && tab === 'chat' ? 'chat-empty-mode' : ''} ${tab === 'analytics' || tab === 'admin-documents' ? 'analytics-mode' : ''
        } ${tab === 'practice' ? 'practice-mode' : ''} ${isSidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}
      style={{ '--sidebar-width': `${sidebarWidth}px` } as React.CSSProperties}
    >
      {tab === 'chat' && (
        <>
          <section className="hero">
            <h1>What can I help you understand?</h1>
            <p className="intro">Ask questions about your past papers and get clear, exam-focused answers.</p>
          </section>

          <section className="workspace" aria-label="Past paper tutor">
            <div className="conversation" aria-live="polite">
              {messages.map((message) => (
                <ChatMessage
                  key={message.id}
                  message={message}
                  ref={(element) => {
                    messageRefs.current[message.id] = element
                  }}
                />
              ))}

              {isLoading && (
                <div className="message assistant">
                  <div className="avatar"><Mark /></div>
                  <div className="message-body">
                    <span className="message-name">Paperwise</span>
                    <p className="typing"><i /><i /><i /></p>
                  </div>
                </div>
              )}

              <div ref={conversationEndRef} style={{ height: 1 }} />
            </div>

            {error && <p className="error">{error}</p>}

            <form className="composer" onSubmit={askQuestion}>
              <textarea
                ref={composerRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void askQuestion()
                  }
                }}
                placeholder="Ask about a past paper..."
                aria-label="Ask about a past paper"
                rows={1}
              />
              <button type="submit" disabled={!question.trim() || isLoading} aria-label="Send question">
                ↑
              </button>
            </form>
            <p className="composer-footnote">Answers are generated from verified past papers in the syllabus database</p>
          </section>
        </>
      )}

      {tab === 'analytics' && (
        <TopicAnalytics onPracticeTopic={handlePracticeTopic} />
      )}

      {tab === 'practice' && (
        <PracticeGenerator
          initialTopic={practiceTopic}
          initialGrade={practiceGrade}
          onBackToAnalytics={() => navigate('/analytics')}
        />
      )}

      {tab === 'admin-documents' && (
        <AdminDocuments />
      )}

      {!isSidebarOpen && (
        <nav className="sidebar-rail" aria-label="Quick actions">
          <button
            type="button"
            className="rail-logo"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Open sidebar"
            title="Open sidebar"
          >
            <Mark size={22} />
          </button>
          {user?.is_admin ? (
            <button
              type="button"
              className={tab === 'admin-documents' ? 'active-rail-btn' : ''}
              onClick={() => navigate('/admin/documents')}
              aria-label="Document Management"
              title="Admin Document Management"
            >
              <SidebarGlyph kind="documents" />
            </button>
          ) : (
            <>
              <button type="button" onClick={startNewChat} aria-label="Start a new chat" title="New chat">
                <SidebarGlyph kind="plus" />
              </button>
              <button
                type="button"
                onClick={() => {
                  navigate('/chat')
                  focusComposer()
                }}
                aria-label="Search"
                title="Search"
              >
                <SidebarGlyph kind="search" />
              </button>
              <button
                type="button"
                className={tab === 'analytics' ? 'active-rail-btn' : ''}
                onClick={() => navigate('/analytics')}
                aria-label="Topic Analytics"
                title="Topic Analytics"
              >
                <SidebarGlyph kind="analytics" />
              </button>
              <button
                type="button"
                className={tab === 'practice' ? 'active-rail-btn' : ''}
                onClick={() => navigate('/practice')}
                aria-label="Practice Questions"
                title="Practice & Quizzes"
              >
                <SidebarGlyph kind="practice" />
              </button>
              <button type="button" onClick={() => setIsSidebarOpen(true)} aria-label="Show conversation history" title="History">
                <SidebarGlyph kind="history" />
              </button>
            </>
          )}

          {/* Rail profile button with dropdown */}
          <div style={{ marginTop: 'auto', position: 'relative' }} ref={profileMenuRef}>
            {isProfileMenuOpen && (
              <div className="user-profile-dropdown rail-dropdown" role="menu">
                {user?.is_admin ? (
                  <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--app-border)', marginBottom: 4 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--app-text)' }}>{user.full_name || 'Administrator'}</div>
                    <div style={{ fontSize: 11, color: 'var(--app-primary)' }}>⚡ Admin Console</div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="profile-dropdown-btn"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileMenuOpen(false)
                        navigate('/settings')
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                      </svg>
                      <span>Settings</span>
                    </button>
                    <div className="profile-dropdown-divider" />
                  </>
                )}
                <button
                  type="button"
                  className="profile-dropdown-btn danger"
                  role="menuitem"
                  onClick={async () => {
                    setIsProfileMenuOpen(false)
                    try {
                      localStorage.removeItem(activeSessionKey)
                    } catch {
                      // ignore
                    }
                    await logout()
                    navigate('/')
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>Log out</span>
                </button>
              </div>
            )}
            <button
              type="button"
              className="user-avatar-circle rail-user-avatar"
              onClick={() => setIsProfileMenuOpen((o) => !o)}
              aria-haspopup="true"
              aria-expanded={isProfileMenuOpen}
              title={`${user?.full_name || user?.email || 'User Profile'} · Click to open menu`}
            >
              {(user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
            </button>
          </div>
        </nav>
      )}

      {isSidebarOpen && (
        <aside
          className="conversation-sidebar"
          id="conversation-sidebar"
          aria-label="Previous conversations"
          style={{ width: sidebarWidth }}
        >
          <div
            className="sidebar-resize-handle"
            onMouseDown={startSidebarResize}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            title="Drag to resize sidebar"
          />
          <div className="sidebar-brand">
            <span className="sidebar-brand-mark"><Mark /></span>
            <span style={{ cursor: 'pointer' }} onClick={() => navigate(user?.is_admin ? '/admin/documents' : '/chat')}>
              paperwise
            </span>
            {user?.is_admin && (
              <span className="nav-pill-badge" style={{ background: 'rgba(0, 223, 130, 0.15)', color: 'var(--app-primary)', marginLeft: 8 }}>
                Admin
              </span>
            )}
            <button className="sidebar-close" type="button" onClick={() => setIsSidebarOpen(false)} aria-label="Close sidebar">
              ×
            </button>
          </div>

          <nav className="sidebar-navigation" aria-label="Sidebar navigation">
            {user?.is_admin ? (
              <button
                type="button"
                className={`nav-practice-btn ${tab === 'admin-documents' ? 'active' : ''}`}
                onClick={() => navigate('/admin/documents')}
              >
                <SidebarGlyph kind="documents" />
                <span>Documents</span>
              </button>
            ) : (
              <>
                <button type="button" className="new-chat-btn" onClick={startNewChat}>
                  <SidebarGlyph kind="plus" />
                  <span>New chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate('/chat')
                    focusComposer()
                  }}
                >
                  <SidebarGlyph kind="search" />
                  <span>Search</span>
                </button>
                <button
                  type="button"
                  className={`nav-analytics-btn ${tab === 'analytics' ? 'active' : ''}`}
                  onClick={() => navigate('/analytics')}
                >
                  <SidebarGlyph kind="analytics" />
                  <span>Analytics</span>
                  <span className="nav-pill-badge">Trends</span>
                </button>
                <button
                  type="button"
                  className={`nav-practice-btn ${tab === 'practice' ? 'active' : ''}`}
                  onClick={() => navigate('/practice')}
                >
                  <SidebarGlyph kind="practice" />
                  <span>Practice</span>
                  <span className="nav-pill-badge practice-badge">Quizzes</span>
                </button>
              </>
            )}
          </nav>

          {!user?.is_admin && (
            <>
              <div className="sidebar-history-heading">History</div>

              <div className="sidebar-history">
                {historySessions.length === 0 || (historySessions.length === 1 && historySessions[0].messages.length === 0) ? (
                  <p className="sidebar-empty">Your previous chats will appear here.</p>
                ) : (
                  <>
                    <nav className="conversation-list" aria-label="Conversation history">
                      {visibleHistorySessions.map((s) => {
                        const isActive = tab === 'chat' && s.id === activeSessionId
                        return (
                          <div
                            key={s.id}
                            className={`conversation-item-wrap ${isActive ? 'active' : ''}`}
                          >
                            <button
                              className="conversation-item"
                              type="button"
                              onClick={() => selectSession(s.id)}
                            >
                              <span className="conversation-title">{s.title || 'Untitled chat'}</span>
                            </button>
                            {historySessions.length > 1 && (
                              <button
                                className="conversation-delete"
                                type="button"
                                title="Delete chat"
                                aria-label="Delete chat"
                                onClick={(e) => deleteSession(s.id, e)}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </nav>
                    {canLoadMoreHistory && (
                      <>
                        <button
                          className="sidebar-see-more"
                          type="button"
                          disabled={isLoadingMoreHistory}
                          onClick={() => void loadMoreHistory()}
                        >
                          {isLoadingMoreHistory ? 'Loading...' : 'See more'}
                        </button>
                        {historyLoadError && <p className="sidebar-history-error" role="alert">{historyLoadError}</p>}
                      </>
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {/* User Profile / Settings Footer */}
          <div className="user-profile-footer" ref={profileMenuRef}>
            {isProfileMenuOpen && (
              <div className="user-profile-dropdown" role="menu">
                {user?.is_admin ? (
                  <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--app-border)', marginBottom: 4 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--app-text)' }}>{user.full_name || 'Administrator'}</div>
                    <div style={{ fontSize: 11, color: 'var(--app-primary)' }}>⚡ Admin Console</div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="profile-dropdown-btn"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileMenuOpen(false)
                        navigate('/settings')
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                      </svg>
                      <span>Settings</span>
                    </button>
                    <div className="profile-dropdown-divider" />
                  </>
                )}

                <button
                  type="button"
                  className="profile-dropdown-btn danger"
                  role="menuitem"
                  onClick={async () => {
                    setIsProfileMenuOpen(false)
                    try {
                      localStorage.removeItem(activeSessionKey)
                    } catch {
                      // ignore
                    }
                    await logout()
                    navigate('/')
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>Log out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              className="user-profile-badge"
              onClick={() => setIsProfileMenuOpen((o) => !o)}
              aria-haspopup="true"
              aria-expanded={isProfileMenuOpen}
              title={`${user?.full_name || user?.email || 'User'} — Click to open menu`}
            >
              <div className="user-avatar-circle">
                {(user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
              </div>
              <div className="user-badge-info">
                <span className="user-badge-name">{user?.full_name || user?.email}</span>
                <span className="user-badge-role">
                  {user?.is_admin ? '⚡ Administrator' : `Grade ${user?.grade || 11} Student`}
                </span>
              </div>
              <span className={`user-badge-chevron ${isProfileMenuOpen ? 'open' : ''}`}>▲</span>
            </button>
          </div>
        </aside>
      )}
    </main>
  )

  return (
    <Routes>
      {/* 1. Landing / Root Route */}
      <Route
        path="/"
        element={
          !isAuthenticated ? (
            <LandingPage
              onGetStarted={() => navigate('/register')}
              onLogin={() => navigate('/login')}
            />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : needsOnboarding ? (
            <Navigate to="/onboarding" replace />
          ) : (
            renderAuthenticatedWorkspace('chat')
          )
        }
      />

      {/* 2. Login Route */}
      <Route
        path="/login"
        element={
          isAuthenticated ? (
            <Navigate to={user?.is_admin ? '/admin/documents' : needsOnboarding ? '/onboarding' : '/chat'} replace />
          ) : (
            <AuthPage
              initialTab="login"
              onModeChange={(mode) => navigate(mode === 'register' ? '/register' : '/login')}
              onComplete={(u) => {
                if (u?.is_admin) {
                  navigate('/admin/documents')
                  return
                }
                const needs = u ? !u.onboarding_completed : needsOnboarding
                navigate(needs ? '/onboarding' : '/chat')
              }}
            />
          )
        }
      />

      {/* 3. Register / Signup Routes */}
      <Route
        path="/register"
        element={
          isAuthenticated ? (
            <Navigate to={user?.is_admin ? '/admin/documents' : needsOnboarding ? '/onboarding' : '/chat'} replace />
          ) : (
            <AuthPage
              initialTab="register"
              onModeChange={(mode) => navigate(mode === 'register' ? '/register' : '/login')}
              onComplete={(u) => {
                if (u?.is_admin) {
                  navigate('/admin/documents')
                  return
                }
                const needs = u ? !u.onboarding_completed : needsOnboarding
                navigate(needs ? '/onboarding' : '/chat')
              }}
            />
          )
        }
      />
      <Route path="/signup" element={<Navigate to="/register" replace />} />

      {/* 4. Onboarding / Profile Setup Route */}
      <Route
        path="/onboarding"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : (
            <ProfileSetup onComplete={() => navigate('/chat')} />
          )
        }
      />
      {/* 4b. Settings (students only, admin goes to /admin/documents) */}
      <Route
        path="/settings"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : (
            <ProfileSetup onComplete={() => navigate('/chat')} isEditMode />
          )
        }
      />
      <Route path="/profile-setup" element={<Navigate to="/onboarding" replace />} />
      <Route path="/setup-profile" element={<Navigate to="/onboarding" replace />} />

      {/* 5. Chat Tutor Workspace Route */}
      <Route
        path="/chat"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : needsOnboarding ? (
            <Navigate to="/onboarding" replace />
          ) : (
            renderAuthenticatedWorkspace('chat')
          )
        }
      />

      {/* 6. Topic Analytics & Trends Route */}
      <Route
        path="/analytics"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : needsOnboarding ? (
            <Navigate to="/onboarding" replace />
          ) : (
            renderAuthenticatedWorkspace('analytics')
          )
        }
      />

      {/* 7. Practice Questions & Quiz Generator Route */}
      <Route
        path="/practice"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : user?.is_admin ? (
            <Navigate to="/admin/documents" replace />
          ) : needsOnboarding ? (
            <Navigate to="/onboarding" replace />
          ) : (
            renderAuthenticatedWorkspace('practice')
          )
        }
      />

      {/* 7b. Admin Document Management Route */}
      <Route
        path="/admin/documents"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : !user?.is_admin ? (
            <Navigate to="/chat" replace />
          ) : (
            renderAuthenticatedWorkspace('admin-documents')
          )
        }
      />
      <Route path="/admin" element={<Navigate to="/admin/documents" replace />} />

      {/* 8. Fallback / Catch-All */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

type SidebarGlyphProps = {
  kind: 'plus' | 'search' | 'history' | 'chat' | 'analytics' | 'practice' | 'login' | 'documents'
}

function SidebarGlyph({ kind }: SidebarGlyphProps) {
  if (kind === 'chat') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      </svg>
    )
  }

  if (kind === 'analytics') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 20V10M12 20V4M6 20v-6" />
      </svg>
    )
  }

  if (kind === 'practice') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
      </svg>
    )
  }

  if (kind === 'documents') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
    )
  }

  if (kind === 'login') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <polyline points="10 17 15 12 10 7" />
        <line x1="15" y1="12" x2="3" y2="12" />
      </svg>
    )
  }

  const path =
    kind === 'plus'
      ? 'M12 5v14M5 12h14'
      : kind === 'search'
        ? 'm20 20-4.5-4.5m2-5.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z'
        : 'M4 6.5h16M4 12h16M4 17.5h16'

  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

export default App
