"""Check the public build without credentials or a paid model call."""
import json
import time
import urllib.error
import urllib.request

ORIGIN = "https://yorkie-echo.echo-public.workers.dev"


def fetch(path, data=None):
    headers = {"User-Agent": "EchoHealth/1.0 (+https://github.com/yorkiemakoto/yorkiemakoto)"}
    if data:
        headers.update({"Origin": ORIGIN, "Content-Type": "application/json"})
    req = urllib.request.Request(ORIGIN + path, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as res:
        return res.read()


def check():
    assert b"data-public" in fetch("/")
    assert len(fetch("/portrait.bin")) > 100000
    state = json.loads(fetch("/api/state"))
    assert state["sources"] == state["memories"] == []
    print("Public page and portrait available. Mode:", state["model"])
    try:
        fetch("/api/agent")
    except urllib.error.HTTPError as err:
        assert err.code == 404
    else:
        raise RuntimeError("Private API unexpectedly exposed")
    if not state["connected"]:
        response = fetch("/api/chat/stream", b'{"text":"MoonBit"}')
        packets = [json.loads(row) for row in response.splitlines()]
        assert "MoonBit" in packets[0]["delta"] and packets[-1]["done"]
        print("Public D1 answer received.")
    print("Public API checks passed.")


if __name__ == "__main__":
    for attempt in range(3):
        try:
            check()
            break
        except (urllib.error.URLError, TimeoutError) as err:
            if isinstance(err, urllib.error.HTTPError):
                print(err.code, err.headers.get("cf-ray"), err.read(120))
            if attempt == 2:
                raise
            time.sleep(5)
