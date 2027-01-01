import io
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile


class FakeModel(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if body.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type","text/event-stream")
            self.end_headers()
            for delta in [{"reasoning_content":"PRIVATE_REASONING"},{"content":"先试"},{"content":"一下。"}]:
                event=json.dumps({"choices":[{"delta":delta}]})
                self.wfile.write(("data: "+event+"\n\n").encode())
                self.wfile.flush()
            if body["messages"][-1]["content"] != "模拟断线":
                self.wfile.write(b"data: [DONE]\n\n")
            return
        if not body.get("response_format"):
            self.server.payloads.append(body["messages"])
            answer = "那我先试试，再决定。"
        else:
            payload = json.loads(body["messages"][-1]["content"])
            self.server.payloads.append(payload)
            if "材料" in payload:
                answer = dict(cards=[dict(file="SOUL.md",line="我会先试试。",ids=[1])])
            else:
                answer = dict(items=[dict(claim="测试候选",quote=payload["text"][:5],kind="观点"),
                                     dict(claim="虚构",quote="unseen-quote",kind="观点")])
        raw = json.dumps({"choices":[{"message":{"content":answer if isinstance(answer,str) else json.dumps(answer)}}]}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self,*args):
        pass


class LifeCycle(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.model = HTTPServer(("127.0.0.1",0),FakeModel)
        self.model.payloads = []
        threading.Thread(target=self.model.serve_forever,daemon=True).start()
        self.addCleanup(self.model.server_close)
        self.addCleanup(self.model.shutdown)
        self.process = None
        self.addCleanup(self.stop)
        self.start("main")

    def stop(self):
        if self.process:
            self.process.terminate()
            self.process.wait(timeout=4)
            self.process.stdout.close()
            self.process = None

    def start(self,directory):
        self.stop()
        env = dict(os.environ, LIFE_DATA_DIR=str(Path(self.temp.name)/directory),
                   DEEPSEEK_API_KEY="", LIFE_MODEL_URL=f"http://127.0.0.1:{self.model.server_port}/chat/completions")
        self.process = subprocess.Popen([sys.executable,"server.py","--port","0"],env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        self.url = self.process.stdout.readline().strip().split()[-1]
        self.assertIn("127.0.0.1:",self.url)

    def api(self,path,data=None):
        body = data if isinstance(data,bytes) else json.dumps(data).encode() if data is not None else None
        req = Request(self.url+"/api/"+path,data=body,headers={"Content-Type":"application/zip" if isinstance(data,bytes) else "application/json"})
        with urlopen(req,timeout=4) as r:
            return r.read() if path=="archive" else json.load(r)

    def add(self,key,text,access):
        self.api("sources",dict(id=key,text=text,title=key,access=access,type="owner"))

    def test_moonbit_client_assets(self):
        with urlopen(self.url + "/", timeout=4) as response:
            html = response.read().decode()
            self.assertIn('type="module"', html)
            self.assertIn('/boot.mjs', html)
        for asset in ("echo", "boot", "dom", "audio", "renderer", "gpu", "canvas", "shaders"):
            with urlopen(self.url + "/" + asset + ".mjs", timeout=4) as response:
                self.assertEqual(response.headers.get_content_type(), "text/javascript")
                self.assertIn(b"export" if asset != "boot" else b"mount", response.read())
        for path in ("src/chat.mbt", "backend/server.py", "web/moon.mod", "app.js", "voice.js"):
            with self.assertRaises(HTTPError) as error:
                urlopen(self.url + "/" + path, timeout=4)
            self.assertEqual(error.exception.code, 404)

    def test_fresh_checkout_has_no_personal_data(self):
        state = self.api("state")
        self.assertEqual((state["sources"],state["memories"],state["jobs"]), ([],[],0))
        empty = self.api("archive")
        self.api("restore",empty)
        self.add("example","今天散步了。","local")
        with self.assertRaises(HTTPError):
            self.api("restore",empty)
        self.assertEqual(len(self.api("state")["memories"]),1)

    def test_correction_restart_and_archive(self):
        self.add("travel","旅行我喜欢住酒店。","cloud")
        self.add("travel","旅行我喜欢住酒店。","cloud")
        state=self.api("state")
        m,=[m for m in state["memories"] if m["source"]=="travel"]
        self.api("memory",dict(id=m["id"],version=m["version"],claim="旅行我现在偏爱露营。",status="active"))
        with self.assertRaises(HTTPError):
            self.api("memory",dict(id=m["id"],version=m["version"],claim="过时",status="active"))
        self.start("main")
        message=dict(text="旅行")
        self.assertIn("露营",self.api("chat",message)["answer"])
        self.api("chat",message)
        with sqlite3.connect(Path(self.temp.name)/"main"/"life.sqlite3") as c:
            for table in ["turns","sessions"]:
                self.assertEqual(c.execute("SELECT count(*) FROM "+table).fetchone()[0],0)
        with self.assertRaises(HTTPError): self.api("turns/old")
        archive=self.api("archive")
        self.start("new")
        self.api("restore",archive)
        self.api("restore",archive)
        restored=[m for m in self.api("state")["memories"] if m["source"]=="travel"]
        self.assertEqual(len(restored),1)
        self.assertEqual(restored[0]["quote"],"旅行我喜欢住酒店。")
        self.assertIn("露营",restored[0]["claim"])
        broken=io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(archive)) as original, zipfile.ZipFile(broken,"w") as z:
            for name in original.namelist():
                z.writestr(name,b"tampered" if name=="profile.md" else original.read(name))
        with self.assertRaises(HTTPError):self.api("restore",broken.getvalue())
        self.assertEqual(restored,[m for m in self.api("state")["memories"] if m["source"]=="travel"])

    def test_answer_url_retrieval_ignores_unrelated_memories(self):
        url = "https://www.zhihu.com/question/123/answer/456"
        self.api("sources", dict(id="specific", title="作者旧文", url=url,
                                 text="这个项目起源于一次远程工作。", access="cloud", type="owner"))
        self.add("other", "https://www.zhihu.com/question/123/answer/987", "cloud")
        response = self.api("chat", dict(text=url))
        self.assertEqual(response["answer"], "这个项目起源于一次远程工作。")

    def test_incremental_chat_and_interruption(self):
        def stream(text):
            req=Request(self.url+"/api/chat/stream",data=json.dumps({"text":text}).encode(),
                        headers={"Content-Type":"application/json"})
            with urlopen(req, timeout=4) as res:
                return [json.loads(line) for line in res]
        self.assertNotIn({"cloud":True},stream("本地"))
        self.api("config",dict(key="mock",model="test-model"))
        events=stream("试试")
        self.assertEqual([e["delta"] for e in events if "delta" in e],["先试","一下。"])
        self.assertEqual(events[0],{"cloud":True})
        self.assertTrue(events[-1]["done"])
        self.assertIn("error",stream("模拟断线")[-1])
        with self.assertRaises(HTTPError): self.api("speech",{"text":"模拟模型的 key 不能发给其他服务"})

    def test_private_context_and_recoverable_extraction(self):
        self.add("private","旅行 PRIVATE_MARKER","local")
        self.add("public","旅行 PUBLIC_MARKER","cloud")
        self.api("chat",dict(text="旅行"))
        self.start("main")
        self.api("config",dict(key="mock",model="test-model"))
        answer=self.api("chat",dict(text="旅行"))
        self.assertEqual(answer["model"],"test-model")
        self.assertEqual(answer["answer"],"那我先试试，再决定。")
        previous = dict(answer,question="旅行")
        self.api("chat",dict(text="然后呢？",previous=previous))
        messages=[x for x in self.model.payloads if isinstance(x,list)][-1]
        self.assertEqual(messages[-2]["role"],"assistant")
        self.assertIn("SOUL.md",messages[1]["content"])
        self.assertIn("PRIVATE_MARKER",self.api("agent")["LIFE.md"])
        with zipfile.ZipFile(io.BytesIO(self.api("archive"))) as z:
            self.assertIn("agent/VOICE.md",z.namelist())
        for _ in range(60):
            if self.api("state")["jobs"]==0:break
            time.sleep(.1)
        state=self.api("state")
        self.assertEqual(state["jobs"],0)
        self.assertTrue(any(m["source"]=="public" and m["status"]=="pending" for m in state["memories"]))
        self.assertNotIn("PRIVATE_MARKER",json.dumps(self.model.payloads))
        self.assertFalse(any(m["quote"]=="unseen-quote" for m in state["memories"]))


class PersonaFiles(unittest.TestCase):
    def test_import_requires_matching_profile(self):
        from backend import life
        from tools.import_answers import import_publication
        from unittest.mock import patch
        profile = "https://www.zhihu.com/people/example"
        record = dict(author=profile,title="示例",text="样本文本",
                      url="https://www.zhihu.com/question/123/answer/456")
        with tempfile.TemporaryDirectory() as temp, patch.object(life,"DATA",Path(temp)), patch.dict(os.environ,LIFE_ZHIHU_PROFILE=""):
            life.init()
            with life.db() as c:
                with self.assertRaises(ValueError):
                    import_publication(c,record)
                with patch.dict(os.environ,LIFE_ZHIHU_PROFILE=profile):
                    with self.assertRaises(ValueError):
                        import_publication(c,dict(record,author=profile+"2"))
                    self.assertEqual(import_publication(c,record),"zhihu-answer-456")
                life.add_source(c,"zhihu",profile,"示例","cloud","link")
                self.assertEqual(import_publication(c,record),"zhihu-answer-456")

    def test_evidence_revision_visibility_and_restore(self):
        from backend import agent
        from backend import life
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as temp, patch.object(life,"DATA",Path(temp)/"original"):
            life.init()
            with life.db() as c:
                life.add_source(c,"choice","周末我喜欢走小路。","散步","cloud","owner")
                life.add_source(c,"private","我喜欢 PRIVATE_WALK。","私人","local","owner")
                life.add_source(c,"other","我喜欢 SOMEONE_ELSE。","引用","cloud","reference")

            def distill(config,system,user):
                text=json.dumps(user,ensure_ascii=False)
                self.assertNotIn("PRIVATE_WALK",text)
                self.assertNotIn("SOMEONE_ELSE",text)
                evidence=next(r for r in user["材料"] if r["title"]=="散步")
                return {"cards":[
                    {"file":"SOUL.md","line":"周末散步时，我愿意绕个弯。","ids":[evidence["id"]]},
                    {"file":"VOICE.md","line":"捏造的原话","ids":[evidence["id"]]}]}

            agent.compile_profile(distill,("mock","model"))
            agent.publish()
            with life.db() as c:
                cloud=agent.documents(c,True)
                self.assertIn("绕个弯",cloud["SOUL.md"])
                self.assertNotIn("捏造",cloud["VOICE.md"])
                self.assertNotIn("PRIVATE_WALK",str(cloud))
                self.assertIn("PRIVATE_WALK",(life.DATA/"agent/main/LIFE.md").read_text())
                archive=life.archive(c)
            with patch.object(life,"DATA",Path(temp)/"restored"):
                life.init()
                with life.db() as c:
                    life.restore(c,archive)
                    self.assertEqual(cloud,agent.documents(c,True))
                    _, memories=life.view(c)
                    old=next(r for r in memories.values() if r["source"]=="choice")
                    life.revise(c,dict(id=old["id"],version=old["version"],status="retracted"))
                    self.assertNotIn("绕个弯",agent.documents(c,True)["SOUL.md"])
