"""Build and publish Echo's standalone public edition. Never opens the local archive."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile

from tools import build_web

WORKER = build_web.WEB.parent / "worker"
WRANGLER = WORKER / "node_modules/.bin/wrangler"
DATABASE = "yorkie-echo-public"


def wrangler(*args, capture=False):
    env = dict(os.environ, WRANGLER_SEND_METRICS="false", WRANGLER_HIDE_BANNER="true")
    result = subprocess.run([WRANGLER, *args], cwd=WORKER, check=True, env=env,
                            text=True, stdout=subprocess.PIPE if capture else None)
    if capture:
        return json.loads(result.stdout)


def configure():
    databases = wrangler("d1", "list", "--json", capture=True)
    db = next((row for row in databases if row["name"] == DATABASE), None)
    if not db:
        raise SystemExit(f"Create {DATABASE} with wrangler d1 create first")
    config = {
        "name": "yorkie-echo", "main": "index.mjs", "compatibility_date": "2026-09-01",
        "workers_dev": True, "preview_urls": False, "observability": {"enabled": False},
        "assets": {"directory": "./dist"},
        "d1_databases": [{"binding": "DB", "database_name": DATABASE, "database_id": db["uuid"]}],
    }
    (WORKER / "wrangler.jsonc").write_text(json.dumps(config, indent=2) + "\n")


def build():
    assets = build_web.build()
    subprocess.run([build_web.moon(), "build", "--target", "js", "--release"], cwd=WORKER, check=True)
    out = WORKER / "dist"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()
    for name, path in assets.items():
        if name != "index.html":
            shutil.copyfile(path, out / name)
    for name in ("index.html", "_headers"):
        shutil.copyfile(WORKER / name, out / name)


def reviewed_profile():
    path = WORKER / "public.json"
    if path.is_symlink():
        raise ValueError("Public profile must be a regular file")
    data = json.loads(path.read_text(encoding="utf8"))
    if set(data) != {"soul", "voice", "life", "facts"}:
        raise ValueError("Unexpected profile fields")
    facts = data["facts"]
    if not isinstance(facts, list) or not 1 <= len(facts) <= 100:
        raise ValueError("Expected 1–100 reviewed facts")
    fields = [data[k] for k in ("soul", "voice", "life")]
    for fact in facts:
        if set(fact) != {"tags", "text"}:
            raise ValueError("Unexpected fact fields")
        fields.extend(fact.values())
    for field in fields:
        if not isinstance(field, str) or not 1 <= len(field.strip()) <= 600 or len(field) > 600:
            raise ValueError("Expected short public text")
        if re.search(r"sk-[\w-]{12,}|-----BEGIN|@|/Users/|/home/|(?:ghp_|github_pat_)|"
                     r"\b1[3-9]\d{9}\b|api[_ -]?key\s*[:=]|bearer\s+\S+", field, re.I):
            raise ValueError("Possible private information in public profile")
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(body.encode()) > 64000:
        raise ValueError("Profile too large")
    return body


def publish(body):
    version = hashlib.sha256(body.encode()).hexdigest()[:16]
    stmt = ("INSERT INTO public_profile(id,version,body) VALUES(1,'" + version + "','"
            + body.replace("'", "''") + "') ON CONFLICT(id) DO UPDATE SET "
            "version=excluded.version, body=excluded.body;")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "public.sql"
        path.write_text(stmt, encoding="utf8")
        wrangler("d1", "execute", "DB", "--remote", "--file", str(path), "--yes")
    print("Published public profile", version)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["build", "deploy", "publish-profile", "configure"])
    parser.add_argument("--initialize", action="store_true", help="Generate the first visitor signing key")
    args = parser.parse_args()
    body = reviewed_profile()
    if args.command in ("build", "deploy"):
        build()
    if args.command == "build":
        return
    configure()
    if args.command == "configure":
        return
    if args.command == "deploy":
        wrangler("d1", "migrations", "apply", "DB", "--remote")
    publish(body)
    if args.command == "deploy":
        with tempfile.TemporaryDirectory() as tmp:
            extra = []
            if args.initialize:
                path = Path(tmp) / "secrets.json"
                path.write_text(json.dumps({"PRIVACY_KEY": secrets.token_hex(32)}))
                extra = ["--secrets-file", str(path)]
            wrangler("deploy", "--keep-vars", *extra)


if __name__ == "__main__":
    main()
