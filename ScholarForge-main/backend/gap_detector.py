"""
gap_detector.py — Identify research gaps in one or more uploaded papers using RAG + Groq.

Endpoints:
  POST /gaps/detect   — detect research gaps in 1–4 uploaded PDFs
"""

import os
import pickle
import httpx
import numpy as np
import faiss
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import List, Optional
from sentence_transformers import SentenceTransformer
from database import get_conn
from auth import get_current_user

router = APIRouter(prefix="/gaps", tags=["gap_detector"])

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
LLM_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
EMBED_MODEL = os.getenv("EMBED_MODEL", "all-MiniLM-L6-v2")
TOP_K_PER_DOC = int(os.getenv("GAP_TOP_K", "5"))

embedder = SentenceTransformer(EMBED_MODEL)

# Gap-detection seed queries — these guide which chunks are surfaced for analysis
_GAP_SEED_QUERIES = [
    "limitations and future work",
    "research gaps and open problems",
    "what the study did not address",
    "assumptions and constraints",
    "potential improvements and extensions",
]


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

def _load_index(index_path: str, chunks_path: str):
    index = faiss.read_index(index_path)
    with open(chunks_path, "rb") as f:
        chunks = pickle.load(f)
    return index, chunks


def _retrieve_gap_chunks(index, chunks, k: int) -> List[str]:
    """
    Retrieve chunks relevant to research gaps using multiple seed queries.
    Deduplicates by chunk index so the same passage isn't sent twice.
    """
    vecs = embedder.encode(_GAP_SEED_QUERIES, show_progress_bar=False).astype(np.float32)
    k = min(k, len(chunks))
    seen: set[int] = set()
    result: List[str] = []
    for vec in vecs:
        _, indices = index.search(vec.reshape(1, -1), k)
        for idx in indices[0]:
            if idx < len(chunks) and idx not in seen:
                seen.add(idx)
                result.append(chunks[idx])
    return result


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

class GapDetectRequest(BaseModel):
    upload_ids: List[int]           # 1–4 upload IDs belonging to the current user
    domain: Optional[str] = ""     # optional research domain for more targeted output


# --------------------------------------------------------------------------- #
# Endpoint
# --------------------------------------------------------------------------- #

@router.post("/detect")
async def detect_gaps(body: GapDetectRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])

    if len(body.upload_ids) < 1:
        raise HTTPException(status_code=400, detail="Provide at least 1 upload ID")
    if len(body.upload_ids) > 4:
        raise HTTPException(status_code=400, detail="Maximum 4 papers at once")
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

    # ── Retrieve gap-relevant chunks per document ───────────────────────────
    doc_contexts = []
    for u in ordered:
        idx_path = u["faiss_index_path"]
        pkl_path = u.get("faiss_chunks_path") or idx_path.replace(".faiss", ".pkl")
        index, chunks = _load_index(idx_path, pkl_path)
        gap_chunks = _retrieve_gap_chunks(index, chunks, TOP_K_PER_DOC)
        doc_contexts.append({
            "upload_id": u["id"],
            "filename": u["filename"],
            "chunks": gap_chunks,
        })

    # ── Build prompt ────────────────────────────────────────────────────────
    domain_hint = (
        f" The research domain is: {body.domain.strip()}." if body.domain and body.domain.strip() else ""
    )

    docs_text = ""
    for i, doc in enumerate(doc_contexts, 1):
        joined = "\n".join(f"  [{i}.{j+1}] {c}" for j, c in enumerate(doc["chunks"]))
        docs_text += f"\n### Paper {i}: {doc['filename']}\n{joined}\n"

    system_prompt = (
        "You are ScholarForge, an expert academic research assistant specialising in "
        "research gap analysis. Identify genuine, actionable gaps — not trivial observations. "
        "Base your analysis strictly on the excerpts provided. Be concise and precise."
    )

    user_prompt = (
        f"Analyse the following paper excerpt(s) and identify research gaps.{domain_hint}\n\n"
        f"{docs_text}\n"
        "Produce your analysis in this exact structure:\n\n"
        "## Overview\n"
        "<2-3 sentence summary of what these papers cover>\n\n"
        "## Identified Research Gaps\n"
        "<numbered list — each gap should include: what is missing, why it matters, "
        "and which paper(s) it applies to>\n\n"
        "## Suggested Future Research Directions\n"
        "<numbered list of concrete directions that address the gaps above>\n\n"
        "## Confidence Note\n"
        "<brief note on how confident you are in these findings given the excerpts provided>"
    )

    answer = await _call_groq(system_prompt, user_prompt)

    return {
        "upload_ids": body.upload_ids,
        "filenames": [d["filename"] for d in doc_contexts],
        "domain": body.domain or "",
        "gaps": answer,
    }
