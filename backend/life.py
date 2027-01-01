"""Portable, append-only memory ledger for a personal life archive."""
import hashlib
import io
import json
import os
import re
import sqlite3
import time
import uuid
import zipfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

DATA = Path(os.environ.get("LIFE_DATA_DIR", "~/.local/share/echo-life")).expanduser()
BRANCH = "main"
LIFE = "yorkie"


def uid():
    return uuid.uuid4().hex


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


@contextmanager
def db():
    conn = sqlite3.connect(DATA / "life.sqlite3", timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def event(c, kind, payload):
    c.execute("INSERT INTO events(id,branch,kind,stamp,payload) VALUES(?,?,?,?,?)",
              (uid(), BRANCH, kind, now(), dump(payload)))


def add_source(c, key, text, title, access, source_type, url=""):
    existing = c.execute("SELECT args FROM receipts WHERE id=?", (key,)).fetchone()
    args = dump([text, title, access, source_type, url])
    if existing:
        if existing[0] != args:
            raise ValueError("投递编号冲突，请重新投递")
        return
    event(c, "source.added", dict(id=key, text=text, title=title, access=access, type=source_type, url=url))
    for paragraph in re.split(r'\n\s*\n', text):
        if paragraph.strip():
            claim = paragraph.splitlines()[0] if source_type == "activity" else paragraph.strip()
            event(c, "memory.created", dict(id=uid(), source=key, quote=paragraph.strip(),
                                             claim=claim, status="active",
                                             kind="近期事项" if source_type == "activity" else "原文"))
    c.execute("INSERT INTO receipts VALUES(?,?)", (key, args))
    if access == "cloud" and source_type not in ("link", "activity"):
        c.execute("INSERT INTO jobs(source) VALUES(?)", (key,))


def init():
    DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
    with db() as c:
        c.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,branch TEXT,kind TEXT,stamp TEXT,payload TEXT);
        CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY,args TEXT);
        CREATE TABLE IF NOT EXISTS jobs(source TEXT PRIMARY KEY,after REAL DEFAULT 0,attempt INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS agent_profile(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,title TEXT,stamp TEXT,branch TEXT);
        CREATE TABLE IF NOT EXISTS turns(seq INTEGER PRIMARY KEY,request TEXT UNIQUE,session TEXT,question TEXT,answer TEXT,refs TEXT,model TEXT,stamp TEXT);
        """)


def view(c):
    sources, memories = {}, {}
    for row in c.execute("SELECT * FROM events WHERE branch=? ORDER BY seq", (BRANCH,)):
        p = json.loads(row["payload"])
        if row["kind"] == "source.added":
            sources[p["id"]] = dict(p, stamp=row["stamp"])
        elif row["kind"] == "memory.created":
            memories[p["id"]] = dict(p, version=row["seq"])
        else:
            memories[p["id"]].update(p, version=row["seq"])
    return sources, memories


def revise(c, data):
    _, memories = view(c)
    old = memories.get(data["id"])
    if not old or old["version"] != data["version"]:
        raise ValueError("记忆版本已变化，请刷新后再试")
    status = data.get("status", "active")
    claim = data.get("claim", old["claim"])
    if status not in ("active", "retracted") or not isinstance(claim, str) or not claim.strip():
        raise ValueError("无效的记忆修订")
    event(c, "memory.updated", dict(id=old["id"], claim=claim.strip(), status=status))


def tokens(text):
    result = set(re.findall(r'[a-z0-9]+', text.lower()))
    # Bigrams retain Chinese terms while avoiding matches on conversational filler.
    for run in re.findall(r'[\u3400-\u9fff]+', text):
        if len(run) == 1:
            result.add(run)
        result.update(a + b for a, b in zip(run, run[1:]))
    return result - {"怎么", "如何", "什么", "你们", "你会", "你能", "最近", "一下", "你的", "一个", "哪些"}


def retrieve(c, question, cloud):
    sources, memories = view(c)
    links = re.findall(r'https?://www\.zhihu\.com/question/\d+/answer/\d+', question)
    linked_sources = {s["id"] for s in sources.values() if s.get("url", "").rstrip("/") in links}
    search = tokens(re.sub(r'https?://\S+', '', question))
    ranked = []
    for m in memories.values():
        s = sources[m["source"]]
        if m["status"] != "active" or (cloud and s["access"] != "cloud"):
            continue
        if linked_sources and m["source"] not in linked_sources:
            continue
        score = 2 * len(search & tokens(m["claim"])) + len(search & tokens(s["title"]))
        order = m["version"]
        if linked_sources:
            score += 1 + int(len(m["claim"]) > 45 and bool(re.search(r'[\u3400-\u9fff]', m["claim"])))
            order = -order
        ranked.append((score, order, dict(id=m["id"], claim=m["claim"][:1400],
                                                 source=s["title"], type=s["type"])))
    ranked.sort(key=lambda item: item[:2], reverse=True)
    matches = [m for score, _, m in ranked if score]
    if matches:
        return matches[:6]
    if "记忆" in question:
        return [m for _, _, m in ranked[:5]]
    return []


def archive(c):
    c.execute("BEGIN")
    sources, memories = view(c)
    files = {"sources/" + k + ".txt": s["text"].encode() for k, s in sources.items()}
    events = [dict(seq=r["seq"], event_id=r["id"], branch_id=r["branch"], recorded_at=r["stamp"],
                   type=r["kind"], payload=json.loads(r["payload"])) for r in c.execute("SELECT * FROM events ORDER BY seq")]
    from backend import agent
    files.update({"agent/"+name:body.encode() for name,body in agent.documents(c).items()})
    files["agent/profile.json"] = dump(agent.get_cache(c)).encode()
    files["pending.json"] = dump([r[0] for r in c.execute("SELECT source FROM jobs")]).encode()
    files["events.jsonl"] = "\n".join(map(dump, events)).encode()
    files["profile.md"] = ("# Yorkie\n\n" + "\n\n".join(m["claim"] for m in memories.values() if m["status"] == "active")).encode()
    manifest = dict(schema_version=1, life_id=LIFE, branch_id=BRANCH,
                    files={k: hashlib.sha256(v).hexdigest() for k, v in files.items()})
    files["manifest.json"] = dump(manifest).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, content in files.items():
            z.writestr(name, content)
    return out.getvalue()


def restore(c, raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sum(i.file_size for i in z.infolist()) > 64_000_000:
            raise ValueError("档案超过大小限制")
        manifest = json.loads(z.read("manifest.json"))
        if (manifest["schema_version"], manifest["life_id"], manifest["branch_id"]) != (1, LIFE, BRANCH):
            raise ValueError("不兼容的生命档案")
        files = {}
        for name, checksum in manifest["files"].items():
            data = z.read(name)
            if hashlib.sha256(data).hexdigest() != checksum:
                raise ValueError("档案校验失败")
            files[name] = data
        rows = [json.loads(line) for line in files["events.jsonl"].splitlines()]
    if not rows:
        if c.execute("SELECT 1 FROM events LIMIT 1").fetchone():
            raise ValueError("不能用空档案覆盖已有记忆")
        return 0
    sources, memories, ids = {}, set(), set()
    for seq, row in enumerate(rows, 1):
        p, k = row["payload"], row["type"]
        if not isinstance(p["id"], str) or not re.fullmatch(r'[\w-]{1,80}', p["id"]):
            raise ValueError("无效的记录编号")
        if k == "memory.updated" and set(p) != {"id", "claim", "status"}:
            raise ValueError("修订字段无效")
        if k == "memory.created" and not all(isinstance(p.get(key),str) for key in ("id","source","claim","quote","kind")):
            raise ValueError("记忆字段无效")
        if k == "source.added" and not all(isinstance(p.get(key),str) for key in ("id","text","title","access","type")):
            raise ValueError("来源字段无效")
        if row["seq"] != seq or row["branch_id"] != BRANCH or row["event_id"] in ids:
            raise ValueError("事件顺序错误")
        ids.add(row["event_id"])
        if k == "source.added":
            if p["id"] in sources or p["access"] not in ("local", "cloud") or files["sources/"+p["id"]+".txt"].decode() != p["text"]:
                raise ValueError("原文不一致")
            sources[p["id"]] = p
        elif k == "memory.created":
            if p["id"] in memories or p["quote"] not in sources[p["source"]]["text"] or not p["claim"].strip():
                raise ValueError("记忆引用无效")
            memories.add(p["id"])
        elif k != "memory.updated" or p["id"] not in memories or not p["claim"].strip():
            raise ValueError("无效的记忆事件")
        if k.startswith("memory.") and p["status"] not in ("active", "pending", "retracted"):
            raise ValueError("无效的记忆状态")
    current = list(c.execute("SELECT * FROM events ORDER BY seq"))
    if len(current) == 5 and all(r["kind"] in ("source.added", "memory.created") and json.loads(r["payload"]).get("source", json.loads(r["payload"])["id"]) in ("zhihu", "project") for r in current) and not c.execute("SELECT 1 FROM turns LIMIT 1").fetchone():
        c.execute("DELETE FROM events")
        c.execute("DELETE FROM jobs")
        c.execute("DELETE FROM receipts")
        current = []
    for row, old in zip(rows, current):
        if (row["event_id"], row["type"], row["payload"], row["recorded_at"]) != (old["id"], old["kind"], json.loads(old["payload"]), old["stamp"]):
            raise ValueError("当前档案与导入历史冲突，请使用新的 LIFE_DATA_DIR 恢复")
    for r in rows[len(current):]:
        p = r["payload"]
        c.execute("INSERT INTO events VALUES(?,?,?,?,?,?)", (r["seq"], r["event_id"], BRANCH, r["type"], r["recorded_at"], dump(p)))
        if r["type"] == "source.added":
            c.execute("INSERT INTO receipts VALUES(?,?)", (p["id"], dump([p["text"],p["title"],p["access"],p["type"],p.get("url","")])))
    for key in json.loads(files.get("pending.json", b"[]")):
        if key not in sources or sources[key]["access"] != "cloud":
            raise ValueError("无效的整理任务")
        if not current or len(rows) > len(current) and any(r["type"]=="source.added" and r["payload"]["id"]==key for r in rows[len(current):]):
            c.execute("INSERT OR IGNORE INTO jobs(source) VALUES(?)", (key,))
    cache = json.loads(files.get("agent/profile.json", b"{}"))
    if cache and len(current) <= len(rows):
        from backend import agent
        if cache.get("digest") == agent.signature(agent.inputs(c, True)):
            cards = cache.get("cards")
            if not isinstance(cards,list) or not all(isinstance(card,dict) and card.get("file") in agent.CHAPTERS
                    and isinstance(card.get("line"),str) and isinstance(card.get("basis"),dict)
                    and card["basis"] for card in cards):
                raise ValueError("人格条目无效")
            c.execute("INSERT OR REPLACE INTO agent_profile VALUES(1,?)", (dump(cache),))
    return len(rows)
