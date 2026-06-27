import { useState, useRef, useEffect } from 'react'
import { createChat, sendMessage, getChat, uploadPDF, ragQuery } from './api'
import { cleanMarkdown } from './markdownUtils'

const MODES = [
  { id: 'general', label: 'General' },
  { id: 'paper',   label: 'Paper Q&A' },
  { id: 'pdf',     label: 'PDF Chat' },
]

const SUGGESTIONS = [
  'Explain transformer architecture',
  'Summarize recent NLP papers',
  'What is federated learning?',
  'Compare CNN vs ViT for vision',
]

// Renders AI output as clean professional HTML — zero raw markdown visible
function MessageContent({ content, role }) {
  if (role !== 'assistant') {
    return <span style={{ whiteSpace: 'pre-wrap' }}>{content || <span style={{ color: 'var(--text-3)' }}>...</span>}</span>
  }
  if (!content) return <span style={{ color: 'var(--text-3)' }}>...</span>

  return (
    <div
      className="md-body"
      dangerouslySetInnerHTML={{ __html: cleanMarkdown(content) }}
    />
  )
}

function TypingIndicator() {
  return (
    <div className="message-row assistant">
      <div className="msg-avatar assistant" style={{ fontSize: 11, fontWeight: 700 }}>SF</div>
      <div className="message-bubble" style={{ padding: '14px 16px' }}>
        <div className="typing-indicator">
          <div className="typing-dot" />
          <div className="typing-dot" />
          <div className="typing-dot" />
        </div>
      </div>
    </div>
  )
}

export default function Chat({ user, activeChatId, onChatCreated }) {
  const [mode, setMode]       = useState('general')
  const [messages, setMessages] = useState([])
  const [input, setInput]     = useState('')
  const [loading, setLoading] = useState(false)
  const [chatId, setChatId]   = useState(activeChatId || null)
  const [pdfFile, setPdfFile] = useState(null)
  const [uploadId, setUploadId] = useState(null)
  const [uploading, setUploading] = useState(false)
  const bottomRef = useRef(null)
  const fileRef   = useRef(null)
  const textRef   = useRef(null)

  useEffect(() => {
    if (activeChatId && activeChatId !== chatId) {
      setChatId(activeChatId)
      getChat(activeChatId)
        .then((r) => {
          const msgs = r.data?.messages || []
          const sorted = msgs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
          setMessages(sorted.map((m) => ({ role: m.role, content: m.content })))
        })
        .catch(() => {})
    }
    // eslint-disable-next-line
  }, [activeChatId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const autoResize = (el) => {
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 140) + 'px'
  }

  const handlePDF = async (file) => {
    if (!file || file.type !== 'application/pdf') return
    setPdfFile(file)
    setMode('pdf')
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await uploadPDF(fd)
      setUploadId(res.data?.upload_id || res.data?.id || null)
    } catch (err) {
      setPdfFile(null)
      alert('Failed to upload PDF: ' + (err.response?.data?.detail || 'Unknown error'))
    } finally {
      setUploading(false)
    }
  }

  const removePDF = () => {
    setPdfFile(null)
    setUploadId(null)
    setMode('general')
    if (fileRef.current) fileRef.current.value = ''
  }

  const simulateStream = (fullText, callback) => {
    let i = 0
    const chunk = Math.ceil(fullText.length / 30)
    const interval = setInterval(() => {
      i += chunk
      callback(fullText.slice(0, i))
      if (i >= fullText.length) clearInterval(interval)
    }, 30)
  }

  const sendMsg = async (text) => {
    const content = (text || input).trim()
    if (!content || loading) return
    setInput('')
    if (textRef.current) { textRef.current.style.height = 'auto' }

    const userMsg = { role: 'user', content }
    setMessages((prev) => [...prev, userMsg])
    setLoading(true)

    try {
      let currentChatId = chatId

      if (!currentChatId) {
        const res = await createChat({ title: content.slice(0, 50) })
        currentChatId = res.data?.id || res.data?.chat_id
        setChatId(currentChatId)
        onChatCreated?.(currentChatId)
      }

      let aiText = ''

      if (mode === 'pdf' && uploadId) {
        const res = await ragQuery({ question: content, upload_id: uploadId })
        aiText = res.data?.answer || 'No answer returned.'
      } else {
        const res = await sendMessage({ chat_id: currentChatId, content })
        aiText = res.data?.response || 'No response generated.'
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: '' }])
      simulateStream(aiText, (partial) => {
        setMessages((prev) => {
          const copy = [...prev]
          copy[copy.length - 1] = { role: 'assistant', content: partial }
          return copy
        })
      })
    } catch (err) {
      const errMsg = err.response?.data?.detail || 'Something went wrong. Try again.'
      setMessages((prev) => [...prev, { role: 'assistant', content: errMsg }])
    } finally {
      setLoading(false)
    }
  }

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMsg()
    }
  }

  const initials = (user?.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="chat-container">
      <div className="chat-header">
        <h2>AI Chat</h2>
        <div className="mode-tabs">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={`mode-tab ${mode === m.id ? 'active' : ''}`}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="chat-messages">
        {messages.length === 0 && !loading && (
          <div className="chat-welcome">
            <div className="welcome-icon" style={{ fontSize: 13, fontWeight: 700, letterSpacing: '-0.5px' }}>SF</div>
            <h3>ScholarForge AI</h3>
            <p>
              {mode === 'general' && 'Ask anything about research, papers, or AI concepts.'}
              {mode === 'paper'   && 'Ask questions about specific papers using RAG.'}
              {mode === 'pdf'     && 'Upload a PDF below, then ask questions about it.'}
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion-chip" onClick={() => sendMsg(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`message-row ${msg.role}`}>
            <div className={`msg-avatar ${msg.role}`} style={msg.role === 'assistant' ? { fontSize: 10, fontWeight: 700 } : {}}>
              {msg.role === 'assistant' ? 'SF' : initials}
            </div>
            <div className="message-bubble">
              <MessageContent content={msg.content} role={msg.role} />
            </div>
          </div>
        ))}

        {loading && <TypingIndicator />}
        <div ref={bottomRef} />
      </div>

      <div className="chat-input-area">
        <div className="chat-input-box">
          {pdfFile && (
            <div className="pdf-badge">
              <span style={{ fontSize: 12 }}>PDF</span>
              <span>{pdfFile.name}</span>
              {uploading && <span style={{ color: 'var(--text-3)', marginLeft: 8 }}>Uploading...</span>}
              <button onClick={removePDF}>x</button>
            </div>
          )}
          <div className="input-row">
            <textarea
              ref={textRef}
              rows={1}
              placeholder={
                mode === 'pdf'
                  ? (pdfFile ? 'Ask about the PDF...' : 'Upload a PDF first...')
                  : 'Ask anything...'
              }
              value={input}
              onChange={(e) => { setInput(e.target.value); autoResize(e.target) }}
              onKeyDown={onKey}
            />
            <div className="input-actions">
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => handlePDF(e.target.files?.[0])}
              />
              <button
                className="icon-btn"
                title="Upload PDF"
                onClick={() => fileRef.current?.click()}
                style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}
              >
                PDF
              </button>
              <button
                className="send-btn"
                onClick={() => sendMsg()}
                disabled={loading || !input.trim()}
                title="Send"
              >
                ↑
              </button>
            </div>
          </div>
        </div>
        <div className="input-hint">Shift+Enter for newline · Click PDF to upload for RAG chat</div>
      </div>
    </div>
  )
}
