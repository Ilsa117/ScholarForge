import os
# FIX: replaced deprecated datetime.utcnow() with timezone-aware datetime.now(timezone.utc)
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr, field_validator
from passlib.context import CryptContext
import jwt
from database import get_conn

router = APIRouter(prefix="/auth", tags=["auth"])
bearer = HTTPBearer()
pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto", bcrypt__rounds=12)
SECRET = os.getenv("JWT_SECRET", "scholarforge-secret-key-change-in-production")
ALGO = "HS256"


class SignupRequest(BaseModel):
    name: str
    email: EmailStr
    password: str

    # FIX: Added password strength validation — min 8 chars required
    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters long")
        if len(v) > 72:
            raise ValueError("Password cannot exceed 72 characters")
        return v

    @field_validator("name")
    @classmethod
    def name_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Name cannot be empty")
        return v.strip()


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


def make_token(user_id: int, email: str) -> str:
    payload = {
        "sub": str(user_id),
        "email": email,
        # FIX: timezone-aware expiry — no deprecation warning, correct UTC handling
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
    }
    return jwt.encode(payload, SECRET, algorithm=ALGO)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET, algorithms=[ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    return decode_token(creds.credentials)


@router.post("/signup")
def signup(body: SignupRequest):
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT id FROM users WHERE email=%s", (body.email,))
    if cur.fetchone():
        cur.close(); conn.close()
        raise HTTPException(status_code=409, detail="Email already registered")
    hashed = pwd_ctx.hash(body.password)
    cur.execute(
        "INSERT INTO users (name, email, password_hash) VALUES (%s, %s, %s)",
        (body.name, body.email, hashed),
    )
    user_id = cur.lastrowid
    cur.close(); conn.close()
    token = make_token(user_id, body.email)
    return {"token": token, "user_id": user_id, "name": body.name, "email": body.email}


@router.post("/login")
def login(body: LoginRequest):
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM users WHERE email=%s", (body.email,))
    user = cur.fetchone()
    cur.close(); conn.close()
    if not user or not pwd_ctx.verify(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = make_token(user["id"], user["email"])
    return {"token": token, "user_id": user["id"], "name": user["name"], "email": user["email"]}
