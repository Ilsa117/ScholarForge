"""
comparison.py — Compare two or more uploaded papers side-by-side using RAG + Groq.

Endpoints:
  POST /comparison/compare   — structured comparison of 2-4 uploaded PDFs
"""

import os
import pickle
import httpx
import numpy as np
import faiss
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import List
from sentence_transformers import SentenceTransformer
from database import get_conn
from auth import get_current_user

router = APIRouter(prefix="/comparison", tags=["comparison"])

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
LLM_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
EMBED_MODEL = os.getenv("EMBED_MODEL", "all-MiniLM-L6-v2")
TOP_K_PER_DOC = int(os.getenv("COMPARE_TOP_K", "4"))

embedder = SentenceTransformer(EMBED_MODEL)


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

def _load_index(index_path: str, chunks_path: str):
    index = faiss.read_index(index_path)
    with open(chunks_path, "rb") as f:
        chunks = pickle.load(f)
    return index, chunks


def _top_chunks_for_query(index, chunks, query_vec: np.ndarray, k: int) -> List[str]:
    k = min(k, len(chunks))
    _, indices = index.search(query_vec, k)
    return [chunks[i] for i in indices[0] if i < len(chunks)]


async def _call_groq(system: str, user: str) -> str:
    if not GROQ_API_KEY:
        raise HTTPException(status_code=500, detail="GROQ_API_KEY not set in .env")
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {GROQ_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": LLM_MODEL,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                "max_tokens": 2048,
                "temperature": 0.3,
            },
        )
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Groq API error: {r.text}")
    return r.json()["choices"][0]["message"]["content"]


# --------------------------------------------------------------------------- #
# Schema
# --------------------------------------------------------------------------- #

class CompareRequest(BaseModel):
    upload_ids: List[int]          # 2–4 upload IDs belonging to the current user
    focus: str = ""                # optional user-defined comparison angle


# --------------------------------------------------------------------------- #
# Endpoint
# --------------------------------------------------------------------------- #

@router.post("/compare")
async def compare_papers(body: CompareRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])

    if len(body.upload_ids) < 2:
        raise HTTPException(status_code=400, detail="Provide at least 2 upload IDs to compare")
    if len(body.upload_ids) > 4:
        raise HTTPException(status_code=400, detail="Maximum 4 papers can be compared at once")
    if len(set(body.upload_ids)) != len(body.upload_ids):
        raise HTTPException(status_code=400, detail="Duplicate upload IDs are not allowed")

    # ── Fetch upload records & verify ownership ─────────────────────────────
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        fmt = ",".join(["%s"] * len(body.upload_ids))
        cur.execute(
            f"SELECT * FROM uploads WHERE id IN ({fmt}) AND user_id=%s",
            (*body.upload_ids, user_id),
        )
        uploads = cur.fetchall()
    finally:
        cur.close()
        conn.close()

    if len(uploads) != len(body.upload_ids):
        raise HTTPException(
            status_code=404,
            detail="One or more uploads not found or access denied",
        )

    # Preserve the order requested by the client
    upload_map = {u["id"]: u for u in uploads}
    ordered = [upload_map[uid] for uid in body.upload_ids]

    # ── Verify all index files exist on disk ────────────────────────────────
    for u in ordered:
        idx = u["faiss_index_path"]
        pkl = u.get("faiss_chunks_path") or idx.replace(".faiss", ".pkl")
        if not os.path.exists(idx) or not os.path.exists(pkl):
            raise HTTPException(
                status_code=404,
                detail=f"FAISS index missing for '{u['filename']}'. Please re-upload it.",
            )

    # ── Build comparison query ──────────────────────────────────────────────
    focus = body.focus.strip() if body.focus else (
        "methodology, objectives, datasets used, key findings, and limitations"
    )
    query_vec = embedder.encode([focus], show_progress_bar=False).astype(np.float32)

    # ── Retrieve top chunks per document ───────────────────────────────────
    doc_contexts = []
    for u in ordered:
        idx_path = u["faiss_index_path"]
        pkl_path = u.get("faiss_chunks_path") or idx_path.replace(".faiss", ".pkl")
        index, chunks = _load_index(idx_path, pkl_path)
        top = _top_chunks_for_query(index, chunks, query_vec, TOP_K_PER_DOC)
        doc_contexts.append({
            "upload_id": u["id"],
            "filename": u["filename"],
            "chunks": top,
        })

    # ── Build prompt ────────────────────────────────────────────────────────
    docs_text = ""
    for i, doc in enumerate(doc_contexts, 1):
        joined = "\n".join(f"  [{i}.{j+1}] {c}" for j, c in enumerate(doc["chunks"]))
        docs_text += f"\n### Paper {i}: {doc['filename']}\n{joined}\n"

    system_prompt = (
        "You are ScholarForge, an expert academic research assistant. "
        "Your task is to produce a structured comparison of the provided papers. "
        "Be objective, precise, and academic in tone. "
        "Base your analysis strictly on the provided excerpts."
    )

    user_prompt = (
        f"Compare the following {len(ordered)} papers focusing on: {focus}.\n\n"
        f"{docs_text}\n"
        "Produce your comparison in this exact structure:\n\n"
        "## Summary\n"
        "<2-3 sentence overview of what is being compared>\n\n"
        "## Side-by-Side Comparison\n"
        "<markdown table with columns: Aspect | " +
        " | ".join(f"Paper {i+1}" for i in range(len(ordered))) + ">\n\n"
        "## Key Similarities\n"
        "<bullet list>\n\n"
        "## Key Differences\n"
        "<bullet list>\n\n"
        "## Conclusion\n"
        "<which paper is stronger in what context and why>"
    )

    answer = await _call_groq(system_prompt, user_prompt)

    return {
        "upload_ids": body.upload_ids,
        "filenames": [d["filename"] for d in doc_contexts],
        "focus": focus,
        "comparison": answer,
    }
