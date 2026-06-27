# ScholarForge AI

An AI-powered academic research assistant with paper search, chat, and PDF Q&A (RAG).

**Stack:** FastAPI · MySQL · FAISS · Sentence-Transformers · React · Vite · Groq LLM

---

## Quick Start

### Step 1 — Prerequisites

| Tool | Minimum version |
|------|----------------|
| Python | 3.11 |
| Node.js | 18 |
| MySQL | 8.0 |
| npm | 9 |

---

### Step 2 — Database

> ⚠️ This **must** run before starting the backend. The connection pool is created at startup and crashes if the database doesn't exist.

```bash
mysql -u root -p < database/schema.sql
```

This creates the `scholarforge` database with all required tables.

---

### Step 3 — Backend

```bash
cd backend

# 1. Create a fresh virtual environment
python -m venv venv

# 2. Activate it
source venv/bin/activate          # Linux / macOS
# venv\Scripts\activate           # Windows

# 3. Install dependencies
pip install -r requirements.txt
# Note: sentence-transformers + faiss-cpu are large (~500 MB).
# The all-MiniLM-L6-v2 embedding model (~90 MB) downloads on first run.

# 4. Configure environment variables
nano .env   # or open in any editor
```

Edit `backend/.env`:

```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password_here
DB_NAME=scholarforge

JWT_SECRET=change-this-to-a-long-random-string

# Option A — Groq (recommended, free tier available at console.groq.com)
GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxxxxxx
GROQ_MODEL=llama3-8b-8192

# Option B — HuggingFace (uncomment to use instead of Groq)
# HF_API_KEY=hf_xxxxxxxxxxxxxxxxxxxx
# HF_MODEL=mistralai/Mixtral-8x7B-Instruct-v0.1

EMBED_MODEL=all-MiniLM-L6-v2
CHUNK_SIZE=500
CHUNK_OVERLAP=50
TOP_K=5
```

```bash
# 5. Start the backend
uvicorn main:app --reload --port 8000
```

You should see:
```
✅ Database initialized.
INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
```

**API docs:** http://localhost:8000/docs

---

### Step 4 — Frontend

```bash
cd frontend

# 1. Install dependencies
npm install

# 2. The .env is already set — verify it points to your backend
cat .env
# VITE_API_URL=http://localhost:8000

# 3. Start the dev server
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Project Structure

```
ScholarForge_ai/
├── backend/
│   ├── main.py          — FastAPI app entry point, CORS, router setup
│   ├── auth.py          — JWT auth: signup, login, token helpers
│   ├── chat.py          — Chat session & message CRUD
│   ├── papers.py        — Paper search (OpenAlex, Semantic Scholar, arXiv)
│   ├── rag.py           — PDF upload, FAISS indexing, RAG query
│   ├── database.py      — MySQL connection pool, table initialisation
│   ├── models.py        — Shared Pydantic response models
│   ├── requirements.txt
│   └── .env             — ← edit this (never commit to git)
├── frontend/
│   ├── src/
│   │   ├── App.jsx      — State-based routing (login/chat/search/analysis)
│   │   ├── Chat.jsx     — AI chat interface
│   │   ├── Search.jsx   — Paper search + saved library
│   │   ├── Analysis.jsx — PDF upload + RAG Q&A
│   │   ├── Sidebar.jsx
│   │   ├── Login.jsx / Signup.jsx
│   │   └── api.js       — Axios instance, all API calls
│   ├── .env             — VITE_API_URL=http://localhost:8000
│   └── package.json
├── database/
│   └── schema.sql       — Run this first to create the DB
├── .gitignore
└── README.md
```

---

## API Endpoints

### Auth
| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/signup` | Register (name, email, password ≥8 chars) |
| POST | `/auth/login` | Login → returns JWT |

### Chat
| Method | Path | Description |
|--------|------|-------------|
| POST | `/chat/create` | Create a new chat session |
| POST | `/chat/message` | Save a user message |
| GET | `/chat/{chat_id}` | Get chat + all messages |
| GET | `/chat/history/{user_id}` | List all chats for a user |

### Papers
| Method | Path | Description |
|--------|------|-------------|
| GET | `/papers/search?q=...` | Search OpenAlex + Semantic Scholar + arXiv |
| POST | `/papers/save` | Save a paper to library |
| GET | `/papers/saved/{user_id}` | Get saved papers |
| DELETE | `/papers/saved/{paper_id}` | Remove a saved paper |

### RAG
| Method | Path | Description |
|--------|------|-------------|
| POST | `/upload/pdf` | Upload PDF → chunk → embed → FAISS index |
| POST | `/rag/query` | Query a PDF with a natural language question |
| GET | `/uploads` | List current user's uploaded PDFs |

---

## Fixes Applied

| # | File | Issue | Fix |
|---|------|-------|-----|
| 1 | `main.py` | `allow_origins=["*"]` + `allow_credentials=True` is invalid CORS — browsers reject everything | Use explicit origin `["http://localhost:5173"]` |
| 2 | `database.py` | Pool created at import; crashes if DB doesn't exist yet | Added clear error message + early exit with instructions |
| 3 | `auth.py` | `datetime.utcnow()` deprecated in Python 3.12 | Replaced with `datetime.now(timezone.utc)` |
| 4 | `auth.py` | No password strength validation | Added `field_validator` — minimum 8 characters required |
| 5 | `chat.py` | Client could pass `role="assistant"` to inject fake AI messages | `role` removed from request model; always hardcoded to `"user"` |
| 6 | `papers.py` | arXiv URL used plain `http://` | Changed to `https://` |
| 7 | `rag.py` | No file size limit — large PDFs crash server | 20 MB limit enforced before any processing |
| 8 | `rag.py` | No MIME validation — non-PDFs accepted via filename | Magic bytes check (`%PDF` header) added |
| 9 | `rag.py` | `chunks_path` derived via fragile `.replace(".faiss", ".pkl")` | Stored explicitly as `faiss_chunks_path` in DB |
| 10 | `rag.py` | FAISS index re-read from disk on every query | In-memory LRU dict cache added |
| 11 | `rag.py` | Single user message to Groq — poor instruction following | Split into `system` + `user` roles for better responses |
| 12 | `schema.sql` | `faiss_chunks_path` column missing | Added to `uploads` table |
| 13 | — | No `.gitignore` — secrets and venv would be committed | Added comprehensive `.gitignore` |

---

## Common Issues

**Backend won't start — "DATABASE CONNECTION FAILED"**
→ Run `mysql -u root -p < database/schema.sql` first, then check `DB_PASSWORD` in `.env`.

**Frontend shows blank / network errors**
→ Confirm backend is running on port 8000. Check `VITE_API_URL` in `frontend/.env`.

**PDF upload fails with "Could not extract text"**
→ Your PDF is a scanned image. Use a PDF with a text layer, or run OCR on it first (e.g. Adobe Acrobat, `ocrmypdf`).

**RAG answers are vague / wrong**
→ Try smaller `CHUNK_SIZE` (e.g. 300) and larger `TOP_K` (e.g. 8) in `backend/.env`.

**Groq 429 error**
→ You've hit the free-tier rate limit. Wait ~1 minute or upgrade your Groq plan.
