# Shared Pydantic response models (optional, used for documentation clarity)
from pydantic import BaseModel
from typing import Optional, List


class UserOut(BaseModel):
    user_id: int
    name: str
    email: str
    token: str


class PaperOut(BaseModel):
    title: str
    authors: List[str]
    abstract: Optional[str]
    year: Optional[int]
    url: Optional[str]
    source: str


class MessageOut(BaseModel):
    message_id: int
    chat_id: int
    role: str
    content: str


class ChatOut(BaseModel):
    chat_id: int
    title: str
    user_id: int


class RAGResult(BaseModel):
    question: str
    answer: str
    sources: List[str]
    chunks_used: int
