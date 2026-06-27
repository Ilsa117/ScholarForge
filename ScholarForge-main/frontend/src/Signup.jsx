import { useState } from 'react'
import { signup } from './api'

export default function Signup({ onAuth, onSwitch }) {
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handle = (e) => setForm({ ...form, [e.target.name]: e.target.value })

  const submit = async () => {
    setError('')
    if (!form.name || !form.email || !form.password) { setError('All fields required.'); return }
    if (form.password.length < 8) { setError('Password must be at least 8 characters.'); return }
    if (form.password.length > 72) { setError('Password cannot exceed 72 characters.'); return }
    setLoading(true)
    try {
      // Backend returns { token, user_id, name, email } directly from signup
      const res = await signup(form)
      const { token, user_id, name, email } = res.data
      // Store as `id` so user.id works everywhere in the app
      const user = { id: user_id, name, email }
      localStorage.setItem('sf_token', token)
      localStorage.setItem('sf_user', JSON.stringify(user))
      onAuth(user)
    } catch (err) {
      setError(err.response?.data?.detail || 'Signup failed. Try another email.')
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
        <h2>Create account</h2>
        <p>Start your AI-powered research journey</p>
        {error && <div className="error-msg">{error}</div>}
        <div className="field">
          <label>Full Name</label>
          <input name="name" type="text" placeholder="Dr. Jane Smith"
            value={form.name} onChange={handle} onKeyDown={onKey} />
        </div>
        <div className="field">
          <label>Email</label>
          <input name="email" type="email" placeholder="you@university.edu"
            value={form.email} onChange={handle} onKeyDown={onKey} />
        </div>
        <div className="field">
          <label>Password</label>
          <input name="password" type="password" placeholder="Min 8 characters"
            maxLength={72}
            value={form.password} onChange={handle} onKeyDown={onKey} />
        </div>
        <button className="btn-primary" onClick={submit} disabled={loading}>
          {loading ? 'Creating account…' : 'Create Account'}
        </button>
        <div className="auth-switch">
          Already have an account?{' '}
          <button onClick={onSwitch}>Sign in</button>
        </div>
      </div>
    </div>
  )
}
