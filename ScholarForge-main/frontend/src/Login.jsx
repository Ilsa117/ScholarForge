import { useState } from 'react'
import { login } from './api'

export default function Login({ onAuth, onSwitch }) {
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handle = (e) => setForm({ ...form, [e.target.name]: e.target.value })

  const submit = async () => {
    setError('')
    if (!form.email || !form.password) { setError('All fields required.'); return }
    setLoading(true)
    try {
      // Backend returns { token, user_id, name, email }
      const res = await login(form)
      const { token, user_id, name, email } = res.data
      // Store as `id` so user.id works everywhere in the app
      const user = { id: user_id, name, email }
      localStorage.setItem('sf_token', token)
      localStorage.setItem('sf_user', JSON.stringify(user))
      onAuth(user)
    } catch (err) {
      setError(err.response?.data?.detail || 'Login failed. Check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  const onKey = (e) => { if (e.key === 'Enter') submit() }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <div className="auth-logo-icon">⚗️</div>
          <div className="auth-logo-text">ScholarForge</div>
        </div>
        <h2>Welcome back</h2>
        <p>Sign in to continue your research</p>
        {error && <div className="error-msg">{error}</div>}
        <div className="field">
          <label>Email</label>
          <input name="email" type="email" placeholder="you@university.edu"
            value={form.email} onChange={handle} onKeyDown={onKey} />
        </div>
        <div className="field">
          <label>Password</label>
          <input name="password" type="password" placeholder="••••••••"
            maxLength={72}
            value={form.password} onChange={handle} onKeyDown={onKey} />
        </div>
        <button className="btn-primary" onClick={submit} disabled={loading}>
          {loading ? 'Signing in…' : 'Sign In'}
        </button>
        <div className="auth-switch">
          Don't have an account?{' '}
          <button onClick={onSwitch}>Create one</button>
        </div>
      </div>
    </div>
  )
}
