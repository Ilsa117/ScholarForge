from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
import os
import httpx
from database import get_conn
from auth import get_current_user

router = APIRouter(prefix="/chat", tags=["chat"])

# FIX (C3): default page size for message pagination
DEFAULT_PAGE_SIZE = 50

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
LLM_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

async def call_groq(prompt: str, system: str | None = None, max_tokens: int = 2048) -> str:
    """Call Groq chat-completions API and return the assistant reply."""
    if not GROQ_API_KEY:
        raise HTTPException(status_code=500, detail="GROQ_API_KEY not set in .env")
    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            "https://api.groqcloud.com/openai/v1/chat/completions"
            if False else
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {GROQ_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": LLM_MODEL,
                "messages": messages,
                "max_tokens": max_tokens,
                "temperature": 0.7,
            },
        )
    if r.status_code != 200:
        raise HTTPException(status_code=500, detail=f"Groq API error: {r.text}")
    data = r.json()
    return data["choices"][0]["message"]["content"]


class CreateChatRequest(BaseModel):
    title: Optional[str] = "New Chat"


class MessageRequest(BaseModel):
    chat_id: int
    content: str
    # role field intentionally absent — role is always "user" (prevents assistant injection)


class AssistantMessageRequest(BaseModel):
    chat_id: int
    content: str


@router.post("/create")
def create_chat(body: CreateChatRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            "INSERT INTO chats (user_id, title) VALUES (%s, %s)",
            (user_id, body.title),
        )
        chat_id = cur.lastrowid
    finally:
        cur.close()
        conn.close()
    return {"chat_id": chat_id, "title": body.title, "user_id": user_id}


@router.post("/message")
async def send_message(body: MessageRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute("SELECT id FROM chats WHERE id=%s AND user_id=%s", (body.chat_id, user_id))
        if not cur.fetchone():
            raise HTTPException(status_code=403, detail="Chat not found or access denied")
        role = "user"
        cur.execute(
            "INSERT INTO messages (chat_id, role, content) VALUES (%s, %s, %s)",
            (body.chat_id, role, body.content),
        )
        msg_id = cur.lastrowid
    finally:
        cur.close()
        conn.close()
    
    # FIX (C4): Generate AI response using Groq LLM
    # Use a richer system prompt + higher token limit for analysis-style prompts
    _analysis_keywords = (
        "literature review", "research gap", "compare", "comparison",
        "analyze", "analyse", "overview", "key themes", "future directions"
    )
    is_analysis = any(kw in body.content.lower() for kw in _analysis_keywords)
    system_prompt = (
        "You are ScholarForge AI, an expert academic research assistant. "
        "Produce well-structured, scholarly responses using Markdown formatting. "
        "Use ## headings, bullet points, and bold text where appropriate. "
        "Be thorough, accurate, and cite relevant concepts clearly."
    ) if is_analysis else None
    token_limit = 3000 if is_analysis else 1024
    try:
        ai_response = await call_groq(body.content, system=system_prompt, max_tokens=token_limit)
    except Exception as e:
        ai_response = f"Error generating response: {str(e)}"
    
    # Save assistant message to DB
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            "INSERT INTO messages (chat_id, role, content) VALUES (%s, %s, %s)",
            (body.chat_id, "assistant", ai_response),
        )
    finally:
        cur.close()
        conn.close()
    
    return {
        "message_id": msg_id,
        "chat_id": body.chat_id,
        "role": role,
        "content": body.content,
        "response": ai_response,
    }


# FIX (C2): accepts a JSON body instead of query params so it can be called
# programmatically from rag.py (or any internal service) without query-string
# encoding issues. rag.py must POST {"chat_id": ..., "content": ...} to this endpoint.
@router.post("/assistant-message")
def save_assistant_message(body: AssistantMessageRequest, user=Depends(get_current_user)):
    """Save an assistant reply. Called server-side from rag.py after LLM responds."""
    user_id = int(user["sub"])
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute("SELECT id FROM chats WHERE id=%s AND user_id=%s", (body.chat_id, user_id))
        if not cur.fetchone():
            raise HTTPException(status_code=403, detail="Chat not found or access denied")
        cur.execute(
            "INSERT INTO messages (chat_id, role, content) VALUES (%s, %s, %s)",
            (body.chat_id, "assistant", body.content),
        )
        msg_id = cur.lastrowid
    finally:
        cur.close()
        conn.close()
    return {"message_id": msg_id, "chat_id": body.chat_id, "role": "assistant", "content": body.content}


# FIX (C1): /history/{user_id} MUST be registered before /{chat_id}.
# FastAPI matches routes in declaration order; putting /{chat_id} first causes
# GET /chat/history/123 to be captured as chat_id="history" → 422 error.
@router.get("/history/{user_id}")
def get_history(user_id: int, user=Depends(get_current_user)):
    if int(user["sub"]) != user_id:
        raise HTTPException(status_code=403, detail="Access denied")
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute(
            "SELECT id, title, created_at FROM chats WHERE user_id=%s ORDER BY created_at DESC",
            (user_id,),
        )
        chats = cur.fetchall()
    finally:
        cur.close()
        conn.close()
    return {"chats": chats}


@router.get("/{chat_id}")
def get_chat(
    chat_id: int,
    user=Depends(get_current_user),
    # FIX (C3): paginate messages — default 50 per page, page is 1-based
    page: int = 1,
    page_size: int = DEFAULT_PAGE_SIZE,
):
    user_id = int(user["sub"])
    if page < 1:
        raise HTTPException(status_code=400, detail="page must be >= 1")
    if not (1 <= page_size <= 200):
        raise HTTPException(status_code=400, detail="page_size must be between 1 and 200")

    offset = (page - 1) * page_size
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute("SELECT * FROM chats WHERE id=%s AND user_id=%s", (chat_id, user_id))
        chat = cur.fetchone()
        if not chat:
            raise HTTPException(status_code=404, detail="Chat not found")

        cur.execute(
            """SELECT id, role, content, created_at
               FROM messages
               WHERE chat_id=%s
               ORDER BY created_at ASC
               LIMIT %s OFFSET %s""",
            (chat_id, page_size, offset),
        )
        messages = cur.fetchall()

        cur.execute("SELECT COUNT(*) AS total FROM messages WHERE chat_id=%s", (chat_id,))
        total = cur.fetchone()["total"]
    finally:
        cur.close()
        conn.close()

    return {
        "chat": chat,
        "messages": messages,
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total": total,
            "total_pages": -(-total // page_size),  # ceiling division
        },
    }
