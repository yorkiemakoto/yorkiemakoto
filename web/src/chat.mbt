// Keep one complete exchange for follow-up questions, never a chat log.

///|
priv struct Conversation {
  mut serial : Int32
  mut question : String
  mut answer : String
  mut previous : Json
  mut busy : Bool
  mut voiced : Int32
  mut speaking : Bool
  mut replayable : Bool
  mut pending : String
}

///|
fn conversation() -> Conversation {
  {
    serial: 0,
    question: "",
    answer: "",
    previous: @json.null,
    busy: false,
    voiced: 0,
    speaking: false,
    replayable: false,
    pending: "",
  }
}

///|
fn App::playing(self : App) -> Bool {
  self.turn.busy || (self.voice.phase)() != "idle"
}

///|
fn App::render_send(self : App) -> Unit {
  let stop = self.playing() && value("message").trim().is_empty()
  let label = if !stop {
    "发送消息"
  } else if self.turn.busy {
    "停止生成"
  } else {
    "停止朗读"
  }
  attr("send", "aria-label", label)
  attr("send", "aria-keyshortcuts", if stop { "Escape" } else { "Enter" })
  attr("send", "title", if stop { label + " (Esc)" } else { label })
  if stop != has_class("send", "stop") {
    toggle("send", "stop", stop)
    html(
      "send",
      if stop {
        "<span aria-hidden=\"true\"></span>"
      } else {
        icon("arrow")
      },
    )
  }
}

///|
fn App::chat(self : App) -> Unit {
  let t = self.turn
  let active = t.question != ""
  let changed = text_of("question") != t.question
  content("question", t.question)
  hide("asked", !active)
  let status = (self.voice.phase)()
  let caption = (self.voice.caption)()
  let synced = status != "idle"
  let answer = if synced { caption } else { t.answer }
  attr("stream", "aria-busy", (t.busy && !synced).to_string())
  let was = has_class("stream", "caption")
  if text_of("stream") != answer || was != synced {
    let follow = t.busy && !synced && !was && !changed && near_bottom("stream")
    self.ui.transition(
      !changed && synced && was && answer != "" && text_of("stream") != "",
    )
    toggle("stream", "caption", synced)
    if synced {
      self.ui.caption(units(answer))
    } else {
      content("stream", answer)
      toggle("stream", "short", answer.length() <= 60 && !answer.contains("\n"))
      self.ui.scroll(was, follow)
    }
  }
  toggle("chatPage", "inSession", active)
  hide("greeting", active)
  hide("stream", answer == "")
  let phase = if synced || !t.busy {
    status
  } else if answer == "" {
    "thinking"
  } else {
    "writing"
  }
  let label = match phase {
    "thinking" => if caption != "" { "准备下一句" } else { "正在思考" }
    "speaking" => "正在说话"
    "paused" => "已暂停"
    "writing" => "正在回应"
    _ => if active { "Yorkie · 在线" } else { "在线" }
  }
  content("presenceText", label)
  attr("hero", "data-state", phase)
  hide("voice", !self.state.tts)
  if get_attr("voice", "data-enabled") != self.enabled.to_string() {
    attr("voice", "data-enabled", self.enabled.to_string())
    attr("voice", "aria-pressed", self.enabled.to_string())
    attr(
      "voice",
      "title",
      if self.enabled {
        "关闭自动朗读"
      } else {
        "开启自动朗读"
      },
    )
    html(
      "voice",
      if self.enabled {
        icon("volume") + (if public_site() { "" } else { "朗读开" })
      } else {
        icon("muted") + (if public_site() { "" } else { "朗读关" })
      },
    )
  }
  let paused = phase == "paused"
  hide("pause", !paused && phase != "speaking")
  if visible("pause") && get_attr("pause", "data-phase") != phase {
    attr("pause", "data-phase", phase)
    let command = if paused { "继续" } else { "暂停" }
    attr("pause", "aria-label", command)
    attr("pause", "title", command)
    html(
      "pause",
      icon(if paused { "play" } else { "pause" }) +
      (if public_site() { "" } else { command }),
    )
  }
  hide("replay", t.busy || synced || !self.state.tts || !t.replayable)
  self.render_send()
}

///|
fn App::stop(self : App) -> Unit {
  let t = self.turn
  t.serial += 1
  self.ui.abort()
  if t.busy && t.answer == "" && value("message") == "" {
    set_value("message", t.question)
  }
  t.busy = false
  t.pending = ""
  (self.voice.reset)(false)
  self.chat()
}

///|
fn App::clear_turn(self : App) -> Unit {
  self.stop()
  self.turn.question = ""
  self.turn.answer = ""
  self.turn.previous = @json.null
  if public_site() {
    self.device.authorize("null")
  }
  self.turn.replayable = false
  set_value("message", "")
  (self.voice.reset)(true)
  self.ui.transition(false)
  self.chat()
}

///|
fn App::fail(self : App, message : String) -> Unit {
  self.stop()
  if value("message") == "" {
    set_value("message", self.turn.question)
  }
  self.ui.toast(message)
}

///|
fn App::packet(self : App, line : StringView) -> Unit {
  let t = self.turn
  let v = self.voice
  let packet = @json.parse(line) catch {
    _ => {
      self.fail("响应格式错误，请重试")
      return
    }
  }
  match packet {
    { "error": String(message), .. } => self.fail(message)
    { "cloud": true, .. } => {
      t.speaking = self.state.tts && self.enabled
      if t.speaking {
        (v.begin)()
      }
    }
    { "delta": String(delta), .. } => {
      t.answer += delta
      if (v.phase)() == "idle" {
        self.chat()
      }
      if t.speaking && !public_site() {
        (v.append)(delta, false)
      }
    }
    { "speech": String(signature), .. } =>
      if public_site() && t.speaking {
        let clip : Json = {
          "question": t.question,
          "answer": t.answer,
          "model": "speech",
          "revision": signature,
        }
        self.device.authorize(clip.stringify())
        (v.append)(t.answer[t.voiced:].to_owned(), false)
        t.voiced = t.answer.length()
      }
    { "done": true, "model": String(model), "revision": String(revision), .. } => {
      t.previous = {
        "question": t.question,
        "answer": t.answer,
        "model": model,
        "revision": revision,
      }
      if public_site() {
        self.device.authorize(t.previous.stringify())
      }
      t.replayable = model != "local"
      t.busy = false
      if t.speaking {
        let rest = if public_site() {
          t.answer[t.voiced:].to_owned()
        } else {
          ""
        }
        (v.append)(rest, true)
      }
      self.chat()
    }
    _ => ()
  }
}

///|
fn App::send(self : App, text : String) -> Unit {
  if text == "" {
    if self.playing() {
      self.stop()
    }
    return
  }
  let t = self.turn
  t.serial += 1
  let serial = t.serial
  (self.voice.reset)(true)
  if self.state.tts && self.enabled {
    (self.voice.unlock)()
  }
  self.ui.transition(false)
  t.question = text
  t.answer = ""
  t.voiced = 0
  t.pending = ""
  t.busy = true
  t.speaking = false
  t.replayable = false
  set_value("message", "")
  self.chat()
  top("question")
  top("stream")
  let request : Json = { "text": text, "previous": t.previous }
  self.ui.stream(
    request.stringify(),
    fn(chunk, eof) {
      if serial != t.serial {
        return true
      }
      t.feed(chunk, eof, fn(line) { self.packet(line) })
      if eof && t.busy {
        self.fail("连接中断，可以重新发送")
      }
      !t.busy
    },
    fn(message) { if serial == t.serial { self.fail(message) } },
  )
}

///|
/// The text decoder can return part of a row, multiple rows or a final
/// unterminated row. Stop parsing as soon as a terminal event is consumed.
fn Conversation::feed(
  self : Conversation,
  chunk : String,
  eof : Bool,
  consume : (StringView) -> Unit,
) -> Unit {
  self.pending += chunk
  let mut rest = self.pending[:]
  while self.busy && !rest.is_empty() {
    let end = rest.find("\n").unwrap_or(rest.length())
    if end == rest.length() && !eof {
      break
    }
    let line = rest[:end].trim()
    rest = if end < rest.length() { rest[end + 1:] } else { ""[:] }
    if !line.is_empty() {
      consume(line)
    }
  }
  self.pending = if self.busy { rest.to_owned() } else { "" }
}
