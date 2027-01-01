"""DeepSeek speech transport. Only dialogue rendered by the cloud model is spoken."""
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from backend import life


def synthesize(config, endpoint, text):
    if not config[0] or urlsplit(endpoint).netloc != "api.deepseek.com":
        raise ValueError("语音需要连接 DeepSeek 官方服务")
    body = life.dump(dict(text=text, voice_id="tide", format="pcm", filter_markdown=True)).encode()
    req = urllib.request.Request("https://api.deepseek.com/v1/tools/tts", data=body,
                                 headers={"Content-Type":"application/json","Authorization":"Bearer "+config[0]})
    try:
        with urllib.request.urlopen(req,timeout=45) as r:
            if "json" in r.headers.get("Content-Type",""):
                raise ValueError("语音服务未返回音频")
            audio = r.read()
    except urllib.error.HTTPError as e:
        raise ValueError(f"语音服务返回 HTTP {e.code}，可以重播") from None
    except OSError:
        raise ValueError("语音服务暂时不可用，可以重播") from None
    if not audio or len(audio)%2:
        raise ValueError("音频不完整，可以重播")
    return audio
