import { useState, useEffect } from 'react'
import { searchPapers, savePaper, getSaved } from './api'

const SOURCES = ['All', 'OpenAlex', 'SemanticScholar', 'arXiv']

function PaperCard({ paper, onSave, saved }) {
  const authors = Array.isArray(paper.authors)
    ? paper.authors.slice(0, 3).join(', ') + (paper.authors.length > 3 ? ' et al.' : '')
    : paper.authors || 'Unknown'

  return (
    <div className="paper-card">
      <div className="paper-card-top">
        <div className="paper-title">{paper.title || 'Untitled'}</div>
        {paper.source && (
          <div className="paper-source-badge">{paper.source}</div>
        )}
      </div>
      <div className="paper-meta">
        {authors} · {paper.year || paper.publication_year || '—'}
        {paper.citations != null && ` · ${paper.citations} citations`}
      </div>
      {paper.abstract && (
        <div className="paper-abstract">{paper.abstract}</div>
      )}
      <div className="paper-actions">
        {paper.url && (
          <a href={paper.url} target="_blank" rel="noopener noreferrer">
            <button className="btn-sm btn-outline">↗ Open</button>
          </a>
        )}
        <button
          className={`btn-sm btn-save ${saved ? 'saved' : ''}`}
          onClick={() => !saved && onSave(paper)}
        >
          {saved ? '✓ Saved' : '🔖 Save'}
        </button>
      </div>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '18px 20px', background: 'var(--bg-2)', borderRadius: 10, border: '1px solid var(--border)' }}>
      <div className="skeleton" style={{ height: 18, width: '75%' }} />
      <div className="skeleton" style={{ height: 12, width: '40%' }} />
      <div className="skeleton" style={{ height: 12, width: '100%' }} />
      <div className="skeleton" style={{ height: 12, width: '90%' }} />
    </div>
  )
}

export default function Search({ user, showSaved }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [source, setSource] = useState('All')
  const [savedIds, setSavedIds] = useState(new Set())
  const [savedPapers, setSavedPapers] = useState([])
  const [viewSaved, setViewSaved] = useState(showSaved || false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (user?.id) {
      getSaved(user.id)
        .then((r) => {
          const papers = r.data?.papers || []
          setSavedPapers(papers)
          setSavedIds(new Set(papers.map((p) => p.id || p.url || p.title)))
        })
        .catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (showSaved) setViewSaved(true)
  }, [showSaved])

  const search = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    setResults([])
    setViewSaved(false)
    try {
      const res = await searchPapers(query)
      let data = res.data?.papers || res.data?.results || res.data || []
      if (source !== 'All') {
        data = data.filter((p) => p.source === source)
      }
      setResults(data)
    } catch {
      setError('Search failed. Is the backend running?')
    } finally {
      setLoading(false)
    }
  }

  const onSave = async (paper) => {
    const key = paper.id || paper.url || paper.title
    if (savedIds.has(key)) return
    try {
      // Only send fields that match SavePaperRequest schema — no user_id (read from JWT)
      const payload = {
        title: paper.title || '',
        authors: Array.isArray(paper.authors) ? paper.authors : (paper.authors ? [paper.authors] : []),
        abstract: paper.abstract || '',
        year: paper.year || paper.publication_year || null,
        url: paper.url || '',
        source: paper.source || '',
      }
      const res = await savePaper(payload)
      setSavedIds((prev) => new Set([...prev, key]))
      // Add to savedPapers list immediately so it shows without a refresh
      const savedEntry = { ...payload, id: res.data?.saved_id }
      setSavedPapers((prev) => [savedEntry, ...prev])
    } catch {
      // silent
    }
  }

  const filtered = source === 'All' ? results : results.filter((p) => p.source === source)

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Search Papers</h2>
        <p>Search across OpenAlex, Semantic Scholar, and arXiv simultaneously</p>
      </div>

      <div className="search-bar">
        <div className="search-input-wrap">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="e.g. attention mechanism, federated learning, BERT…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
          />
        </div>
        <button className="btn-search" onClick={search} disabled={loading || !query.trim()}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </div>

      <div className="source-tabs">
        {SOURCES.map((s) => (
          <button
            key={s}
            className={`source-tab ${source === s ? 'active' : ''}`}
            onClick={() => setSource(s)}
          >
            {s}
          </button>
        ))}
        <button
          className={`source-tab ${viewSaved ? 'active' : ''}`}
          onClick={() => setViewSaved(!viewSaved)}
          style={{ marginLeft: 'auto' }}
        >
          🔖 Saved ({savedIds.size})
        </button>
      </div>

      {error && <div className="error-msg">{error}</div>}

      {viewSaved ? (
        <div className="papers-grid">
          {savedPapers.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">🔖</div>
              <p>No saved papers yet. Save papers from search results.</p>
            </div>
          ) : (
            savedPapers.map((p, i) => (
              <PaperCard key={p.id || i} paper={p} onSave={onSave} saved={true} />
            ))
          )}
        </div>
      ) : loading ? (
        <div className="loading-state">
          {[1, 2, 3].map((i) => <SkeletonCard key={i} />)}
        </div>
      ) : filtered.length > 0 ? (
        <div className="papers-grid">
          {filtered.map((p, i) => (
            <PaperCard
              key={i}
              paper={p}
              onSave={onSave}
              saved={savedIds.has(p.id || p.url || p.title)}
            />
          ))}
        </div>
      ) : results.length === 0 && !loading && query && (
        <div className="empty-state">
          <div className="empty-icon">🔎</div>
          <p>No papers found. Try a different query.</p>
        </div>
      )}

      {!query && !viewSaved && (
        <div className="empty-state">
          <div className="empty-icon">📚</div>
          <p>Enter a topic above to search academic papers</p>
        </div>
      )}
    </div>
  )
}
