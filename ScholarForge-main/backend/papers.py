import httpx
import xml.etree.ElementTree as ET
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List
from database import get_conn
from auth import get_current_user

router = APIRouter(prefix="/papers", tags=["papers"])

TIMEOUT = 10


def normalize(title="", authors=None, abstract="", year=None, url="", source=""):
    return {
        "title": title or "",
        "authors": authors or [],
        "abstract": abstract or "",
        "year": year,
        "url": url or "",
        "source": source,
    }


def _dedup(results: list) -> list:
    """
    Remove duplicate papers across sources.
    Dedup key: normalised title (lowercased, stripped). First occurrence wins.
    """
    seen = set()
    unique = []
    for paper in results:
        key = paper["title"].lower().strip()
        if key and key not in seen:
            seen.add(key)
            unique.append(paper)
    return unique


async def search_openalex(q: str, limit: int = 5):
    url = (
        f"https://api.openalex.org/works"
        f"?search={q}&per-page={limit}"
        f"&select=title,authorships,abstract_inverted_index,publication_year,doi"
    )
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        r = await client.get(url)
    results = []
    if r.status_code == 200:
        for w in r.json().get("results", []):
            authors = [
                a["author"]["display_name"]
                for a in w.get("authorships", [])
                if a.get("author")
            ]
            inv = w.get("abstract_inverted_index") or {}
            abstract = ""
            if inv:
                words = {pos: word for word, positions in inv.items() for pos in positions}
                abstract = " ".join(words[i] for i in sorted(words))
            doi = w.get("doi") or ""
            url_val = (
                f"https://doi.org/{doi.replace('https://doi.org/', '')}" if doi else ""
            )
            results.append(
                normalize(w.get("title"), authors, abstract, w.get("publication_year"), url_val, "openalex")
            )
    return results


async def search_semantic_scholar(q: str, limit: int = 5):
    url = (
        f"https://api.semanticscholar.org/graph/v1/paper/search"
        f"?query={q}&limit={limit}&fields=title,authors,abstract,year,externalIds,url"
    )
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        r = await client.get(url)
    results = []
    if r.status_code == 200:
        for p in r.json().get("data", []):
            authors = [a["name"] for a in p.get("authors", [])]
            ext = p.get("externalIds") or {}
            doi = ext.get("DOI", "")
            url_val = p.get("url") or (f"https://doi.org/{doi}" if doi else "")
            results.append(
                normalize(p.get("title"), authors, p.get("abstract"), p.get("year"), url_val, "semantic_scholar")
            )
    return results


async def search_arxiv(q: str, limit: int = 5):
    url = f"https://export.arxiv.org/api/query?search_query=all:{q}&max_results={limit}"
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        r = await client.get(url)
    results = []
    if r.status_code == 200:
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        root = ET.fromstring(r.text)
        for entry in root.findall("atom:entry", ns):
            title = entry.findtext("atom:title", "", ns).strip()
            abstract = entry.findtext("atom:summary", "", ns).strip()
            authors = [a.findtext("atom:name", "", ns) for a in entry.findall("atom:author", ns)]
            published = entry.findtext("atom:published", "", ns)
            year = int(published[:4]) if published else None
            link = entry.findtext("atom:id", "", ns)
            results.append(normalize(title, authors, abstract, year, link, "arxiv"))
    return results


@router.get("/search")
async def search_papers(
    q: str,
    sources: Optional[str] = "all",
    limit: int = 5,
    user=Depends(get_current_user),
):
    if not q.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty")

    results = []
    src = sources.lower()

    if src in ("all", "openalex"):
        results += await search_openalex(q, limit)
    if src in ("all", "semantic_scholar"):
        results += await search_semantic_scholar(q, limit)
    if src in ("all", "arxiv"):
        results += await search_arxiv(q, limit)

    # FIX (P2): deduplicate across sources before returning
    results = _dedup(results)

    return {"query": q, "count": len(results), "results": results}


class SavePaperRequest(BaseModel):
    title: str
    authors: List[str]
    abstract: Optional[str] = ""
    year: Optional[int] = None
    url: Optional[str] = ""
    source: Optional[str] = ""


@router.post("/save")
def save_paper(body: SavePaperRequest, user=Depends(get_current_user)):
    user_id = int(user["sub"])
    # FIX (P1): join list → string for DB storage
    authors_str = ", ".join(body.authors) if isinstance(body.authors, list) else body.authors
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "INSERT INTO saved_papers (user_id, title, authors, abstract, year, url, source) VALUES (%s,%s,%s,%s,%s,%s,%s)",
            (user_id, body.title, authors_str, body.abstract, body.year, body.url, body.source),
        )
        saved_id = cur.lastrowid
    finally:
        # FIX (P3): always close connection, even if the INSERT raises
        cur.close()
        conn.close()
    return {"saved_id": saved_id, "message": "Paper saved successfully"}


@router.get("/saved/{user_id}")
def get_saved(user_id: int, user=Depends(get_current_user)):
    if int(user["sub"]) != user_id:
        raise HTTPException(status_code=403, detail="Access denied")
    conn = get_conn()
    cur = conn.cursor(dictionary=True)
    cur.execute(
        "SELECT * FROM saved_papers WHERE user_id=%s ORDER BY saved_at DESC",
        (user_id,),
    )
    papers = cur.fetchall()
    cur.close()
    conn.close()
    # FIX (P1): authors is stored as a comma-separated string in DB;
    # split it back to a list so the response type matches the search endpoints.
    for paper in papers:
        raw = paper.get("authors") or ""
        paper["authors"] = [a.strip() for a in raw.split(",") if a.strip()] if raw else []
    return {"papers": papers}


@router.delete("/saved/{paper_id}")
def delete_saved(paper_id: int, user=Depends(get_current_user)):
    user_id = int(user["sub"])
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "DELETE FROM saved_papers WHERE id=%s AND user_id=%s",
        (paper_id, user_id),
    )
    affected = cur.rowcount
    cur.close()
    conn.close()
    if affected == 0:
        raise HTTPException(status_code=404, detail="Paper not found or access denied")
    return {"message": "Paper removed from saved list"}
