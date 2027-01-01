///|
priv struct Source {
  id : String
  title : String
  text : String
  url : String
  stamp : String
  access : String
}

///|
priv struct Memory {
  id : String
  source : String
  version : Int32
  status : String
  claim : String
  kind : String
  quote : String
}

///|
priv struct Snapshot {
  sources : FixedArray[Source]
  memories : FixedArray[Memory]
  connected : Bool
  model : String
  tts : Bool
}

///|
#derive(Eq)
priv enum Page {
  Chat
  Memories
  Sources
}

///|
priv struct App {
  ui : Browser
  device : Device
  voice : Playback
  mut state : Snapshot
  mut refresh_id : Int32
  mut page : Page
  mut query : String
  mut limit : Int32
  mut material : String
  mut editing : Memory?
  mut enabled : Bool
  turn : Conversation
}

///|
fn App::request(
  self : App,
  path : String,
  body : String,
  done : (Response) -> Unit,
) -> Unit {
  self.ui.api(path, body, done, fn(msg) { self.ui.toast(msg) })
}

///|
fn App::refresh(self : App, done : () -> Unit) -> Unit {
  self.refresh_id += 1
  let id = self.refresh_id
  self.request("state", "", fn(result) {
    if id != self.refresh_id {
      return
    }
    self.state = result.snapshot()
    self.render()
    done()
  })
}

///|
fn App::render(self : App) -> Unit {
  if public_site() {
    content(
      "mode",
      if self.state.connected {
        "DeepSeek"
      } else {
        "预设问答"
      },
    )
    content(
      "notice",
      if self.state.connected {
        "对话由 DeepSeek 处理，请勿输入隐私信息"
      } else {
        "试试问我关于 Echo、粒子或 MoonBit 的问题"
      },
    )
    self.chat()
    return
  }
  let (key, name) = match self.page {
    Chat => ("chat", "对话")
    Memories => ("mem", "记忆档案")
    Sources => ("src", "资料来源")
  }
  let chat = self.page == Chat
  active_nav(key)
  content("crumb", name)
  hide("crumb", chat)
  let mut count = 0
  for memory in self.state.memories {
    if memory.status == "active" {
      count += 1
    }
  }
  content("navCount", count.to_string())
  hide("chatPage", !chat)
  hide("library", chat)
  content(
    "mode",
    if self.state.connected {
      self.state.model
    } else {
      "本地检索"
    },
  )
  if chat {
    self.chat()
  } else {
    self.library(name)
  }
}

///|
fn App::navigate(self : App, page : Page) -> Unit {
  if page != Chat {
    self.stop()
  }
  self.page = page
  self.query = ""
  self.limit = 50
  self.ui.menu(false)
  self.render()
  self.refresh(fn() { () })
}

///|
fn App::action(self : App, key : String, arg : String) -> Unit {
  if public_site() && key != "pause" && key != "replay" {
    return
  }
  let v = self.voice
  match key {
    "menu" => self.ui.menu(true)
    "closeNav" | "shade" => self.ui.menu(false)
    "page" =>
      self.navigate(
        match arg {
          "mem" => Memories
          "src" => Sources
          _ => Chat
        },
      )
    "pause" => (v.pause)()
    "voice" => {
      self.enabled = !self.enabled
      save_preference(self.enabled)
      (v.reset)(false)
      if self.enabled {
        (v.unlock)()
      }
      self.chat()
    }
    "replay" =>
      if self.turn.replayable {
        if !public_site() {
          self.enabled = true
          save_preference(true)
        }
        (v.replay)(self.turn.answer)
        self.chat()
      }
    "more" => {
      self.limit += 50
      self.entries()
    }
    "memory" => self.memory_detail(arg)
    "source" => self.source_detail(arg)
    "add" | "addMemory" => self.intake("", "")
    "pick" | "attach" => click("file")
    "retract" => self.revise("retracted")
    "settings" | "runtime" => self.settings()
    "dismiss" => close_modal()
    "importBtn" => click("zip")
    "persona" => {
      self.ui.menu(false)
      self.request("agent", "", fn(data) {
        let mut body = ""
        for name in ["SOUL.md", "VOICE.md", "LIFE.md"] {
          let doc = escape(data.field(name).replace(old="# ", new=""))
          body += "<section class=\"entry\"><small>\{name}</small><p>\{doc}</p></section>"
        }
        self.ui.dialog("我的人格", body)
      })
    }
    _ => ()
  }
}

///|
fn App::dispatch(
  self : App,
  event : String,
  key : String,
  arg : String,
) -> Unit {
  match event {
    "click" => self.action(key, arg)
    "input" =>
      match key {
        "message" => self.render_send()
        "filter" => {
          self.query = value("filter")
          self.limit = 50
          self.entries()
        }
        _ => ()
      }
    "submit" =>
      match key {
        "composer" => {
          let message = value("message").trim().to_owned()
          if !public_site() &&
            !self.turn.busy &&
            self.turn.question != "" &&
            (message == "记住这件事" || message == "记住这段") {
            self.intake(self.turn.question, "本人对话")
          } else {
            self.send(message)
          }
        }
        "intake" => self.save_material()
        "correction" => self.revise("active")
        "config" => {
          let payload : Json = {
            "model": value("modelName"),
            "key": value("apiKey"),
          }
          self.request("config", payload.stringify(), fn(_) {
            set_value("apiKey", "")
            close_modal()
            self.refresh(fn() { self.ui.toast("模型配置已应用") })
          })
        }
        _ => ()
      }
    "file" => self.intake(arg, key)
    "restored" => {
      close_modal()
      self.clear_turn()
      self.navigate(Memories)
      self.ui.toast("已校验 \{key} 个事件")
    }
    "escape" =>
      if !public_site() && visible("side") {
        self.ui.menu(false)
      } else if self.page == Chat && self.playing() {
        self.stop()
      }
    "hide" => self.clear_turn()
    _ => ()
  }
}

///|
#export_name("mount")
pub fn mount(ui : Browser, device : Device) -> Playback {
  let mut update : () -> Unit = fn() { () }
  let voice = player(device, fn(s) { ui.toast(s) }, fn() { update() }, fn(
    index,
    m,
  ) {
    ui.progress(index, [
      m.air,
      m.level * 0.7,
      m.open,
      m.level,
      m.open * 0.8,
      m.level * 0.56,
      m.air * 0.8,
    ])
  })
  let app : App = {
    ui,
    device,
    voice,
    state: {
      sources: [],
      memories: [],
      connected: false,
      tts: false,
      model: "deepseek-flash",
    },
    refresh_id: 0,
    page: Chat,
    query: "",
    limit: 50,
    material: "",
    editing: None,
    enabled: !public_site() && preference(),
    turn: conversation(),
  }
  update = fn() { app.chat() }
  ui.bind(fn(event, key, arg) { app.dispatch(event, key, arg) }, icon)
  app.refresh(fn() { () })
  voice
}
