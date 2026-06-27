from dotenv import load_dotenv

# Load .env BEFORE importing other modules
load_dotenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from database import init_db

import auth
import chat
import papers
import rag
import comparison
import gap_detector


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="ScholarForge AI",
    description="FYP Demo — AI Research Assistant Backend",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(papers.router)
app.include_router(rag.router)
app.include_router(comparison.router)
app.include_router(gap_detector.router)


@app.get("/")
def root():
    return {
        "message": "ScholarForge AI backend is running 🚀",
        "docs": "/docs"
    }


@app.get("/health")
def health():
    return {"status": "ok"}