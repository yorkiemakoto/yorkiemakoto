"""Import verified, expanded Zhihu answer records from JSON lines on stdin."""
import json
import os
import re
import sys
from urllib.parse import urlsplit

from backend import life


def import_publication(conn, record):
    url = urlsplit(record["url"])
    # Existing local archives can retain their original author binding.
    profile = os.environ.get("LIFE_ZHIHU_PROFILE", "").strip().rstrip("/")
    if not profile:
        row = conn.execute("SELECT args FROM receipts WHERE id = 'zhihu'").fetchone()
        if row:
            profile = json.loads(row[0])[0].rstrip("/")
    if not re.fullmatch(r"https://www\.zhihu\.com/people/[^/?#\s]+", profile):
        raise ValueError("请先设置 LIFE_ZHIHU_PROFILE 为作者的知乎主页地址")
    if record["author"].rstrip("/") != profile:
        raise ValueError("作品作者不匹配")
    answer = re.fullmatch(r"/question/(\d+)/answer/(\d+)/?", url.path)
    post = re.fullmatch(r"/p/(\d+)/?", url.path)
    if answer and url.hostname == "www.zhihu.com":
        key = "zhihu-answer-" + answer[2]
    elif post and url.hostname == "zhuanlan.zhihu.com":
        key = "zhihu-post-" + post[1]
    else:
        raise ValueError("作品链接无效")
    title, body = record["title"].strip(), record["text"].strip()
    if not title or not body:
        raise ValueError("需要标题和正文")
    canonical = "https://" + url.hostname + url.path.rstrip("/")
    life.add_source(conn, key, body, title, "cloud", "owner", canonical)
    return key


if __name__ == "__main__":
    life.init()
    with life.db() as conn:
        conn.execute("BEGIN IMMEDIATE")
        for line in sys.stdin:
            if line.strip():
                import_publication(conn, json.loads(line))
