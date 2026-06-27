import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('sf_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('sf_token')
      localStorage.removeItem('sf_user')
      window.location.reload()
    }
    return Promise.reject(err)
  }
)

// AUTH
export const signup = (data) => api.post('/auth/signup', data)
export const login  = (data) => api.post('/auth/login', data)

// CHAT
export const createChat    = (data) => api.post('/chat/create', data)
export const sendMessage   = (data) => api.post('/chat/message', data)
export const getChat       = (chatId) => api.get(`/chat/${chatId}`)
export const getChatHistory = (userId) => api.get(`/chat/history/${userId}`)

// PAPERS
export const searchPapers = (q) => api.get(`/papers/search?q=${encodeURIComponent(q)}`)
export const savePaper    = (data) => api.post('/papers/save', data)
export const getSaved     = (userId) => api.get(`/papers/saved/${userId}`)

// RAG
export const uploadPDF  = (formData) => api.post('/upload/pdf', formData, {
  headers: { 'Content-Type': 'multipart/form-data' }
})
export const listUploads = () => api.get('/uploads')
export const ragQuery   = (data) => api.post('/rag/query', data)
export const analyzeText = (data) => api.post('/chat/message', data)

// ANALYSIS
export const comparePapers = (data) => api.post('/comparison/compare', data)
export const detectGaps    = (data) => api.post('/gaps/detect', data)

export default api
