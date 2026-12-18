"""Prozess-Tool: Backend (FastAPI + SQLite).

Start ohne Docker:  python app.py
Umgebungsvariablen: PORT (Standard 8000), DATA_DIR (Standard ./data)
"""
import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE = Path(__file__).parent
DATA_DIR = Path(os.environ.get("DATA_DIR", BASE / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "prozess.db"

app = FastAPI(title="Prozess-Tool")


@contextmanager
def db():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    try:
        yield con
        con.commit()
    finally:
        con.close()


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def init_db() -> None:
    with db() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS current (
                   id INTEGER PRIMARY KEY CHECK (id = 1),
                   data TEXT NOT NULL,
                   updated TEXT NOT NULL)"""
        )
        con.execute(
            """CREATE TABLE IF NOT EXISTS versions (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   label TEXT NOT NULL,
                   data TEXT NOT NULL,
                   created TEXT NOT NULL)"""
        )
        if not con.execute("SELECT 1 FROM current WHERE id = 1").fetchone():
            con.execute(
                "INSERT INTO current VALUES (1, ?, ?)",
                (json.dumps({"nodes": [], "edges": []}), now()),
            )


init_db()


class Doc(BaseModel):
    nodes: list[dict]
    edges: list[dict]


class VersionIn(BaseModel):
    label: str = ""


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/doc")
def get_doc():
    with db() as con:
        row = con.execute("SELECT data FROM current WHERE id = 1").fetchone()
    return json.loads(row["data"])


@app.put("/api/doc")
def put_doc(doc: Doc):
    with db() as con:
        con.execute(
            "UPDATE current SET data = ?, updated = ? WHERE id = 1",
            (doc.model_dump_json(), now()),
        )
    return {"ok": True}


@app.get("/api/versions")
def list_versions():
    with db() as con:
        rows = con.execute(
            "SELECT id, label, created FROM versions ORDER BY id DESC"
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/versions")
def create_version(v: VersionIn):
    with db() as con:
        cur = con.execute("SELECT data FROM current WHERE id = 1").fetchone()
        con.execute(
            "INSERT INTO versions (label, data, created) VALUES (?, ?, ?)",
            (v.label.strip()[:200] or "Ohne Titel", cur["data"], now()),
        )
    return {"ok": True}


@app.post("/api/versions/{vid}/restore")
def restore_version(vid: int):
    with db() as con:
        row = con.execute("SELECT data FROM versions WHERE id = ?", (vid,)).fetchone()
        if not row:
            raise HTTPException(404, "Version nicht gefunden")
        # aktuellen Stand vorher automatisch sichern
        cur = con.execute("SELECT data FROM current WHERE id = 1").fetchone()
        con.execute(
            "INSERT INTO versions (label, data, created) VALUES (?, ?, ?)",
            ("Automatisch vor Wiederherstellung", cur["data"], now()),
        )
        con.execute(
            "UPDATE current SET data = ?, updated = ? WHERE id = 1",
            (row["data"], now()),
        )
    return json.loads(row["data"])


@app.delete("/api/versions/{vid}")
def delete_version(vid: int):
    with db() as con:
        con.execute("DELETE FROM versions WHERE id = ?", (vid,))
    return {"ok": True}


class NoCacheStatic(StaticFiles):
    """Damit nach einem Update immer die neue JS/CSS-Datei geladen wird."""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


app.mount("/static", NoCacheStatic(directory=BASE / "static"), name="static")


@app.get("/")
def index():
    return FileResponse(
        BASE / "static" / "index.html", headers={"Cache-Control": "no-cache"}
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
