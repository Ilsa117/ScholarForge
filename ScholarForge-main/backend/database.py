import os
import mysql.connector
from mysql.connector import pooling
from dotenv import load_dotenv

load_dotenv()

DB_CONFIG = {
    "host": os.getenv("DB_HOST", "localhost"),
    "user": os.getenv("DB_USER", "root"),
    "password": os.getenv("DB_PASSWORD", ""),
    "database": os.getenv("DB_NAME", "scholarforge"),
    "autocommit": True,
}

# FIX: Wrap pool creation in a try/except with a clear error message.
# Previously the app crashed silently if MySQL wasn't running or the DB didn't exist yet.
try:
    pool = pooling.MySQLConnectionPool(pool_name="sfpool", pool_size=5, **DB_CONFIG)
except mysql.connector.Error as e:
    print("=" * 60)
    print("❌ DATABASE CONNECTION FAILED")
    print(f"   Error: {e}")
    print("")
    print("   Make sure you have:")
    print("   1. MySQL running")
    print("   2. Created the database:  mysql -u root -p < database/schema.sql")
    print("   3. Set correct credentials in backend/.env")
    print("=" * 60)
    raise SystemExit(1)


def get_conn():
    return pool.get_connection()


def init_db():
    """
    Ensures all tables exist. Safe to call on every startup.
    FIX: Added 'chunks_path' column to uploads so we never derive it via fragile
    string replacement — both paths are stored and retrieved explicitly.
    """
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(150) UNIQUE NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS chats (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            title VARCHAR(255) DEFAULT 'New Chat',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            chat_id INT NOT NULL,
            role ENUM('user','assistant') NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS saved_papers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            title TEXT,
            authors TEXT,
            abstract TEXT,
            year INT,
            url TEXT,
            source VARCHAR(50),
            saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS uploads (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            filename VARCHAR(255),
            filepath VARCHAR(500),
            faiss_index_path VARCHAR(500),
            faiss_chunks_path VARCHAR(500),
            chunk_count INT DEFAULT 0,
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)
    # FIX: ALTER existing tables to add faiss_chunks_path if the column is missing
    # (handles the case where the DB was created before this fix)
    try:
        cur.execute("""
            ALTER TABLE uploads ADD COLUMN faiss_chunks_path VARCHAR(500)
            AFTER faiss_index_path
        """)
    except mysql.connector.Error:
        pass  # Column already exists — ignore
    cur.execute("""
        CREATE TABLE IF NOT EXISTS paper_chunks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            upload_id INT NOT NULL,
            chunk_index INT NOT NULL,
            chunk_text TEXT NOT NULL,
            FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE CASCADE
        )
    """)
    cur.close()
    conn.close()
    print("✅ Database initialized.")
