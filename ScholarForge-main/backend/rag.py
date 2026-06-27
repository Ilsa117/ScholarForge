import os
import uuid
import pickle
import httpx
import numpy as np
import faiss
from fastapi import APIRouter, HTTPException, UploadFile, File, Depends
from pydantic import BaseModel
from typing import Optional
from sentence_transformers import SentenceTransformer
from pypdf import PdfReader
from database import get_conn
from auth import get_current_user

router = APIRouter(tags=["rag"])

UPLOAD_DIR = "uploads"
INDEX_DIR = "faiss_indexes"
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(INDEX_DIR, exist_ok=True)

MAX_PDF_BYTES = 20 * 1024 * 1024  # 20 MB

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
EMBED_MODEL = os.getenv("EMBED_MODEL", "all-MiniLM-L6-v2")
LLM_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "500"))
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "50"))
TOP_K = int(os.getenv("TOP_K", "5"))

# Load embedding model once at startup
# NOTE: Downloads ~90 MB on first run — expect a short delay
embedder = SentenceTransformer(EMBED_MODEL)

# In-memory FAISS cache — avoids re-reading the same index from disk on every query.
# FIX (L2): bounded to MAX_CACHE_SIZE entries; oldest entry evicted when full.
MAX_CACHE_SIZE = int(os.getenv("INDEX_CACHE_SIZE", "20"))
_index_cache: dict[int, tuple] = {}


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    words = text.split()
    chunks = []
    i = 0
    while i < len(words):
        chunk = " ".join(words[i: i + size])
        chunks.append(chunk)
        i += size - overlap
    return [c for c in chunks if c.strip()]


def build_faiss_index(embeddings: np.ndarray) -> faiss.IndexFlatL2:
    dim = embeddings.shape[1]
    index = faiss.IndexFlatL2(dim)
    index.add(embeddings)
    return index


def save_index(index, chunks, index_path, chunks_path):
    faiss.write_index(index, index_path)
    with open(chunks_path, "wb") as f:
        pickle.dump(chunks, f)


def load_index(index_path: str, chunks_path: str):
    index = faiss.read_index(index_path)
    with open(chunks_path, "rb") as f:
        chunks = pickle.load(f)
    return index, chunks


def _cache_put(upload_id: int, value: tuple) -> None:
    """Insert into cache; evict the oldest entry if the cap is reached."""
    if upload_id in _index_cache:
        # Refresh position by removing and re-inserting
        del _index_cache[upload_id]
    elif len(_index_cache) >= MAX_CACHE_SIZE:
        # dict preserves insertion order (Python 3.7+) — first key is oldest
        oldest = next(iter(_index_cache))
        del _index_cache[oldest]
    _index_cache[upload_id] = value


# --------------------------------------------------------------------------- #
# Groq LLM  (HuggingFace removed — project uses Groq only)
# --------------------------------------------------------------------------- #

async def call_groq(prompt: str) -> str:
    """Call Groq chat-completions API and return the assistant reply."""
    if not GROQ_API_KEY:
        raise HTTPException(status_code=500, detail="GROQ_API_KEY not set in .env")
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {GROQ_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": LLM_MODEL,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are ScholarForge, a helpful AI research assistant. "
                            "Answer questions using only the provided document context. "
                            "If the answer is not in the context, say so clearly. "
                            "Be concise, accurate, and cite which chunk your answer comes from when possible."
                        ),
                    },
                    {"role": "user", "content": prompt},
                ],
                "max_tokens": 1024,
                "temperature": 0.7,
            },
        )
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Groq API error: {r.text}")
    return r.json()["choices"][0]["message"]["content"]


# --------------------------------------------------------------------------- #
# PDF upload
# --------------------------------------------------------------------------- #

@router.post("/upload/pdf")
async def upload_pdf(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    user_id = int(user["sub"])

    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    content = await file.read()

    if len(content) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"PDF too large. Maximum allowed size is {MAX_PDF_BYTES // 1024 // 1024} MB",
        )

    if not content.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="File is not a valid PDF")

    uid = str(uuid.uuid4())
    pdf_path = os.path.join(UPLOAD_DIR, f"{uid}.pdf")
    index_path = os.path.join(INDEX_DIR, f"{uid}.faiss")
    chunks_path = os.path.join(INDEX_DIR, f"{uid}.pkl")

    # Write PDF to disk first
    with open(pdf_path, "wb") as f:
        f.write(content)

    # Extract text — clean up the file on failure so no orphan files are left
    try:
        reader = PdfReader(pdf_path)
        full_text = " ".join(page.extract_text() or "" for page in reader.pages)
        if not full_text.strip():
            raise HTTPException(
                status_code=422,
                detail="Could not extract text from PDF. Is it a scanned image?",
            )

        # Chunk → embed → index
        chunks = chunk_text(full_text)
        embeddings = embedder.encode(chunks, show_progress_bar=False).astype(np.float32)
        index = build_faiss_index(embeddings)
        save_index(index, chunks, index_path, chunks_path)
    except HTTPException:
        # FIX (L1): clean up orphaned PDF if text extraction fails before DB insert
        if os.path.exists(pdf_path):
            os.remove(pdf_path)
        raise

    # FIX (L1): DB insert is now inside try/finally so files are cleaned up if
    # the INSERT itself throws (e.g. DB down, constraint violation).
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """INSERT INTO uploads
               (user_id, filename, filepath, faiss_index_path, faiss_chunks_path, chunk_count)
               VALUES (%s,%s,%s,%s,%s,%s)""",
            (user_id, file.filename, pdf_path, index_path, chunks_path, len(chunks)),
        )
        upload_id = cur.lastrowid

        for i, chunk in enumerate(chunks):
            cur.execute(
                "INSERT INTO paper_chunks (upload_id, chunk_index, chunk_text) VALUES (%s,%s,%s)",
                (upload_id, i, chunk),
            )
    except Exception:
        # Clean up all three files if DB persistence fails
        for path in (pdf_path, index_path, chunks_path):
            if os.path.exists(path):
                os.remove(path)
        raise
    finally:
        cur.close()
        conn.close()

    return {
        "upload_id": upload_id,
        "filename": file.filename,
        "chunk_count": len(chunks),
        "message": "PDF processed and indexed successfully",
    }


# --------------------------------------------------------------------------- #
# RAG query
# --------------------------------------------------------------------------- #

class RAGQueryRequest(BaseModel):
    question: str
    upload_id: int
    top_k: Optional[int] = TOP_K


@router.post("/rag/query")
async def rag_query(body: RAGQueryRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])

    # FIX (L4): validate top_k before doing any work
    top_k = body.top_k if body.top_k is not None else TOP_K
    if top_k < 1:
        raise HTTPException(status_code=400, detail="top_k must be >= 1")

    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            "SELECT * FROM uploads WHERE id=%s AND user_id=%s",
            (body.upload_id, user_id),
        )
        upload = cur.fetchone()
    finally:
        cur.close()
        conn.close()

    if not upload:
        raise HTTPException(status_code=404, detail="Upload not found or access denied")

    index_path = upload["faiss_index_path"]
    chunks_path = upload.get("faiss_chunks_path") or index_path.replace(".faiss", ".pkl")

    if not os.path.exists(index_path) or not os.path.exists(chunks_path):
        raise HTTPException(
            status_code=404,
            detail="FAISS index not found on disk. Please re-upload the PDF.",
        )

    # FIX (L2): use bounded cache helper instead of unbounded dict assignment
    if body.upload_id not in _index_cache:
        _cache_put(body.upload_id, load_index(index_path, chunks_path))
    index, chunks = _index_cache[body.upload_id]

    query_vec = embedder.encode([body.question], show_progress_bar=False).astype(np.float32)
    k = min(top_k, len(chunks))
    distances, indices = index.search(query_vec, k)
    top_chunks = [chunks[i] for i in indices[0] if i < len(chunks)]

    context = "\n\n".join(f"[Source {j + 1}]: {c}" for j, c in enumerate(top_chunks))
    prompt = (
        f"Document context:\n{context}\n\n"
        f"Question: {body.question}\n\n"
        f"Answer based only on the context above. "
        f"Reference the source numbers (e.g. [Source 1]) when relevant."
    )

    answer = await call_groq(prompt)

    return {
        "question": body.question,
        "answer": answer,
        "sources": top_chunks,
        "chunks_used": len(top_chunks),
    }


# --------------------------------------------------------------------------- #
# List uploads
# --------------------------------------------------------------------------- #

@router.get("/uploads")
def list_uploads(user=Depends(get_current_user)):
    """List all PDFs uploaded by the current user."""
    user_id = int(user["sub"])
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            "SELECT id, filename, chunk_count, uploaded_at FROM uploads WHERE user_id=%s ORDER BY uploaded_at DESC",
            (user_id,),
        )
        uploads = cur.fetchall()
    finally:
        cur.close()
        conn.close()
    return {"uploads": uploads}
