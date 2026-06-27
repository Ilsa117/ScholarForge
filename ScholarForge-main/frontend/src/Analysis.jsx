import { useState, useEffect } from 'react'
import { analyzeText, listUploads, comparePapers, detectGaps, uploadPDF, createChat } from './api'
import { cleanMarkdown } from './markdownUtils'

// Uses the shared cleanMarkdown utility — zero raw markdown in UI
function MarkdownResult({ text }) {
  if (!text) return null
  return (
    <div
      className="md-body"
      dangerouslySetInnerHTML={{ __html: cleanMarkdown(text) }}
    />
  )
}

const TOOLS = [
  { id: 'literature', label: 'Literature Review' },
  { id: 'gap', label: 'Research Gap Detection' },
  { id: 'compare', label: 'Paper Comparison' },
]

const modeButtonStyle = (active) => ({
  padding: '8px 12px',
  background: active ? 'var(--accent)' : 'var(--bg-2)',
  border: '1px solid var(--border)',
  borderRadius: 6,
  cursor: 'pointer',
  color: active ? '#fff' : 'var(--text)',
  fontSize: 13,
  fontWeight: 500,
})

function LiteratureReview({ user }) {
  const [topic, setTopic] = useState('')
  const [result, setResult] = useState('')
  const [loading, setLoading] = useState(false)

  const run = async () => {
    if (!topic.trim()) return
    setLoading(true)
    setResult('')
    try {
      const chatRes = await createChat({ title: `Literature Review: ${topic.slice(0, 30)}` })
      const chatId = chatRes.data?.chat_id || chatRes.data?.id
      if (!chatId) throw new Error('Failed to create chat')
      const res = await analyzeText({
        chat_id: chatId,
        content: `Generate a comprehensive literature review on the following topic. Structure it with: Overview, Key Themes, Major Works, Current Trends, and Future Directions.\n\nTopic: ${topic}`,
      })
      const text = res.data?.response || 'No result.'
      setResult(text)
    } catch (err) {
      setResult('Error: ' + (err.response?.data?.detail || 'Failed to generate. Check backend.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="tool-panel">
      <h3>Literature Review Generator</h3>
      <p className="desc">
        Generate a structured literature review on any research topic using AI.
      </p>
      <textarea
        className="textarea-field"
        placeholder="e.g. Transformer models for natural language understanding"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        rows={3}
      />
      <button className="btn-run" onClick={run} disabled={loading || !topic.trim()}>
        {loading ? 'Generating...' : 'Generate Review'}
      </button>
      {loading && (
        <div className="result-box loading">
          <div className="typing-indicator" style={{ padding: 0 }}>
            <div className="typing-dot" />
            <div className="typing-dot" />
            <div className="typing-dot" />
          </div>
          <span>Generating literature review...</span>
        </div>
      )}
      {result && !loading && (
        <div className="result-box">
          <MarkdownResult text={result} />
        </div>
      )}
    </div>
  )
}

function GapDetection({ user }) {
  const [mode, setMode] = useState('text')
  const [abstracts, setAbstracts] = useState('')
  const [uploads, setUploads] = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [domain, setDomain] = useState('')
  const [result, setResult] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    listUploads()
      .then((r) => setUploads(r.data?.uploads || []))
      .catch(() => {})
  }, [])

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file || file.type !== 'application/pdf') return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await uploadPDF(fd)
      const newUpload = {
        id: res.data?.upload_id || res.data?.id,
        filename: file.name,
        chunk_count: res.data?.chunk_count,
      }
      setUploads((prev) => [newUpload, ...prev])
      setSelectedIds((prev) => new Set([...prev, newUpload.id]))
    } catch (err) {
      alert('Failed to upload PDF: ' + (err.response?.data?.detail || 'Unknown error'))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const toggleUpload = (id) => {
    const newSet = new Set(selectedIds)
    if (newSet.has(id)) newSet.delete(id)
    else newSet.add(id)
    setSelectedIds(newSet)
  }

  const run = async () => {
    setLoading(true)
    setResult('')
    try {
      let res
      if (mode === 'pdf') {
        if (selectedIds.size === 0) {
          setResult('Please select at least one PDF.')
          setLoading(false)
          return
        }
        res = await detectGaps({ upload_ids: Array.from(selectedIds), domain: domain.trim() })
        setResult(res.data?.gaps || 'No result.')
      } else {
        if (!abstracts.trim()) {
          setResult('Please paste some abstracts.')
          setLoading(false)
          return
        }
        const chatRes = await createChat({ title: 'Gap Detection Analysis' })
        const chatId = chatRes.data?.chat_id || chatRes.data?.id
        if (!chatId) throw new Error('Failed to create chat')
        res = await analyzeText({
          chat_id: chatId,
          content: `Analyze the following research abstracts and identify research gaps, unexplored areas, contradictions, and opportunities for future work. Be specific and actionable.\n\nAbstracts:\n${abstracts}`,
        })
        setResult(res.data?.response || 'No result.')
      }
    } catch (err) {
      setResult('Error: ' + (err.response?.data?.detail || 'Failed. Check backend.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="tool-panel">
      <h3>Research Gap Detection</h3>
      <p className="desc">
        Detect unexplored research gaps, contradictions, and future opportunities in one or more papers.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button style={modeButtonStyle(mode === 'text')} onClick={() => setMode('text')}>
          Text-based
        </button>
        <button style={modeButtonStyle(mode === 'pdf')} onClick={() => setMode('pdf')}>
          PDF-based
        </button>
      </div>

      {mode === 'text' && (
        <textarea
          className="textarea-field"
          placeholder="Paste 1-5 paper abstracts here, separated by blank lines..."
          value={abstracts}
          onChange={(e) => setAbstracts(e.target.value)}
          rows={6}
        />
      )}

      {mode === 'pdf' && (
        <>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontSize: 12, fontWeight: 500 }}>
              Upload PDFs or Select from Uploads
            </label>
            <input
              type="file"
              accept=".pdf"
              onChange={handleFileUpload}
              disabled={uploading}
              style={{ display: 'block', marginBottom: 12 }}
            />
            {uploading && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Uploading...</span>}
          </div>

          {uploads.length > 0 && (
            <div style={{ marginBottom: 16, maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 8 }}>
              {uploads.map((u) => (
                <div
                  key={u.id}
                  onClick={() => toggleUpload(u.id)}
                  style={{
                    padding: '8px 10px',
                    marginBottom: 4,
                    background: selectedIds.has(u.id) ? 'var(--accent-dim)' : 'var(--bg-1)',
                    border: selectedIds.has(u.id) ? '1px solid var(--accent)' : '1px solid transparent',
                    borderRadius: 4,
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(u.id)}
                    onChange={() => {}}
                    style={{ marginRight: 8, cursor: 'pointer' }}
                  />
                  {u.filename} ({u.chunk_count} chunks)
                </div>
              ))}
            </div>
          )}

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 6, fontSize: 12 }}>
              Research domain (optional):
            </label>
            <input
              type="text"
              placeholder="e.g., Machine Learning, Neuroscience"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                background: 'var(--bg-1)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                fontSize: 13,
                color: 'var(--text)',
              }}
            />
          </div>
        </>
      )}

      <button className="btn-run" onClick={run} disabled={loading || uploading}>
        {loading ? 'Analyzing...' : 'Detect Gaps'}
      </button>
      {loading && (
        <div className="result-box loading">
          <div className="typing-indicator" style={{ padding: 0 }}>
            <div className="typing-dot" />
            <div className="typing-dot" />
            <div className="typing-dot" />
          </div>
          <span>Detecting research gaps...</span>
        </div>
      )}
      {result && !loading && (
        <div className="result-box">
          <MarkdownResult text={result} />
        </div>
      )}
    </div>
  )
}

function PaperComparison({ user }) {
  const [mode, setMode] = useState('text')
  const [paper1, setPaper1] = useState('')
  const [paper2, setPaper2] = useState('')
  const [uploads, setUploads] = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [focus, setFocus] = useState('')
  const [result, setResult] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    listUploads()
      .then((r) => setUploads(r.data?.uploads || []))
      .catch(() => {})
  }, [])

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file || file.type !== 'application/pdf') return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await uploadPDF(fd)
      const newUpload = {
        id: res.data?.upload_id || res.data?.id,
        filename: file.name,
        chunk_count: res.data?.chunk_count,
      }
      setUploads((prev) => [newUpload, ...prev])
      setSelectedIds((prev) => new Set([...prev, newUpload.id]))
    } catch (err) {
      alert('Failed to upload PDF: ' + (err.response?.data?.detail || 'Unknown error'))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const toggleUpload = (id) => {
    const newSet = new Set(selectedIds)
    if (newSet.has(id)) newSet.delete(id)
    else newSet.add(id)
    setSelectedIds(newSet)
  }

  const run = async () => {
    setLoading(true)
    setResult('')
    try {
      let res
      if (mode === 'pdf') {
        if (selectedIds.size < 2 || selectedIds.size > 4) {
          setResult('Select 2-4 PDFs to compare.')
          setLoading(false)
          return
        }
        res = await comparePapers({ upload_ids: Array.from(selectedIds), focus: focus.trim() })
        setResult(res.data?.comparison || 'No result.')
      } else {
        if (!paper1.trim() || !paper2.trim()) {
          setResult('Please paste both papers.')
          setLoading(false)
          return
        }
        const chatRes = await createChat({ title: 'Paper Comparison Analysis' })
        const chatId = chatRes.data?.chat_id || chatRes.data?.id
        if (!chatId) throw new Error('Failed to create chat')
        res = await analyzeText({
          chat_id: chatId,
          content: `Compare and contrast the following two research papers. Cover: Methodology, Contributions, Datasets used, Results/Metrics, Strengths & Weaknesses, and which is more suitable for which use case.\n\nPaper 1:\n${paper1}\n\nPaper 2:\n${paper2}`,
        })
        setResult(res.data?.response || 'No result.')
      }
    } catch (err) {
      setResult('Error: ' + (err.response?.data?.detail || 'Failed. Check backend.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="tool-panel">
      <h3>Paper Comparison</h3>
      <p className="desc">
        Compare 2-4 papers side-by-side to analyze methodology, contributions, datasets, and more.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button style={modeButtonStyle(mode === 'text')} onClick={() => setMode('text')}>
          Text-based
        </button>
        <button style={modeButtonStyle(mode === 'pdf')} onClick={() => setMode('pdf')}>
          PDF-based
        </button>
      </div>

      {mode === 'text' && (
        <div className="comparison-inputs">
          <div>
            <div className="section-label" style={{ marginBottom: 8 }}>Paper 1</div>
            <textarea
              className="textarea-field"
              placeholder="Paste abstract or summary of Paper 1..."
              value={paper1}
              onChange={(e) => setPaper1(e.target.value)}
              rows={5}
            />
          </div>
          <div>
            <div className="section-label" style={{ marginBottom: 8 }}>Paper 2</div>
            <textarea
              className="textarea-field"
              placeholder="Paste abstract or summary of Paper 2..."
              value={paper2}
              onChange={(e) => setPaper2(e.target.value)}
              rows={5}
            />
          </div>
        </div>
      )}

      {mode === 'pdf' && (
        <>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontSize: 12, fontWeight: 500 }}>
              Upload PDFs or Select from Uploads (2-4 papers)
            </label>
            <input
              type="file"
              accept=".pdf"
              onChange={handleFileUpload}
              disabled={uploading}
              style={{ display: 'block', marginBottom: 12 }}
            />
            {uploading && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Uploading...</span>}
          </div>

          {uploads.length > 0 && (
            <div style={{ marginBottom: 16, maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 8 }}>
              {uploads.map((u) => (
                <div
                  key={u.id}
                  onClick={() => toggleUpload(u.id)}
                  style={{
                    padding: '8px 10px',
                    marginBottom: 4,
                    background: selectedIds.has(u.id) ? 'var(--accent-dim)' : 'var(--bg-1)',
                    border: selectedIds.has(u.id) ? '1px solid var(--accent)' : '1px solid transparent',
                    borderRadius: 4,
                    cursor: 'pointer',
                    fontSize: 13,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(u.id)}
                    onChange={() => {}}
                    style={{ marginRight: 8, cursor: 'pointer' }}
                  />
                  {u.filename} ({u.chunk_count} chunks)
                </div>
              ))}
            </div>
          )}

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 6, fontSize: 12 }}>
              Comparison focus (optional):
            </label>
            <input
              type="text"
              placeholder="e.g., methodology, datasets, results"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                background: 'var(--bg-1)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                fontSize: 13,
                color: 'var(--text)',
              }}
            />
          </div>
        </>
      )}

      <button className="btn-run" onClick={run} disabled={loading || uploading}>
        {loading ? 'Comparing...' : 'Compare Papers'}
      </button>
      {loading && (
        <div className="result-box loading">
          <div className="typing-indicator" style={{ padding: 0 }}>
            <div className="typing-dot" />
            <div className="typing-dot" />
            <div className="typing-dot" />
          </div>
          <span>Comparing papers...</span>
        </div>
      )}
      {result && !loading && (
        <div className="result-box">
          <MarkdownResult text={result} />
        </div>
      )}
    </div>
  )
}

export default function Analysis({ user }) {
  const [tool, setTool] = useState('literature')

  return (
    <div className="analysis-container">
      <div className="page-header">
        <h2>AI Analysis</h2>
        <p>Research intelligence tools powered by your LLM backend</p>
      </div>

      <div className="tool-tabs">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool-tab ${tool === t.id ? 'active' : ''}`}
            onClick={() => setTool(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tool === 'literature' && <LiteratureReview user={user} />}
      {tool === 'gap' && <GapDetection user={user} />}
      {tool === 'compare' && <PaperComparison user={user} />}
    </div>
  )
}
