///|
fn App::library(self : App, name : String) -> Unit {
  let label = if self.page == Memories {
    "MEMORY ARCHIVE"
  } else {
    "SOURCE LIBRARY"
  }
  let plus = icon("plus")
  let body =
    $|<div class="heading"><div><p class="eyebrow"><span></span>\{label}</p><h1>\{name}</h1></div>
    $|<button class="secondary" data-add>\{plus}投递资料</button></div>
    $|<div class="row"><input class="filter" id="filter" aria-label="搜索档案" placeholder="搜索\{name}…"></div>
    $|<div id="entries"></div>
  html("library", body)
  set_value("filter", self.query)
  self.entries()
}

///|
fn access_label(source : Source) -> String {
  if source.access == "local" {
    "仅本地"
  } else {
    "允许云模型"
  }
}

///|
fn card(
  label : String,
  title : String,
  detail : String,
  key : String,
  id : String,
  action : String,
) -> String {
  let body =
    $|<article class="entry"><small>\{escape(label)}</small><h3>\{escape(title)}</h3>
    $|<p class="note">\{escape(detail)}</p><div class="cardActions">
    $|<button data-\{key}="\{escape(id)}">\{action}</button></div></article>
  body
}

///|
fn App::entries(self : App) -> Unit {
  let rows : Array[String] = []
  let term = self.query.to_lower()
  let mut count = 0
  let mut summary = ""
  if self.page == Memories {
    let sources : Map[String, Source] = Map([])
    for source in self.state.sources {
      sources[source.id] = source
    }
    self.state.memories.rev_each(fn(m) {
      guard sources.get(m.source) is Some(source) else { return }
      if term != "" &&
        !(m.claim + source.title + source.url).to_lower().contains(term) {
        return
      }
      count += 1
      if count > self.limit {
        return
      }
      let status = match m.status {
        "active" => "已记住"
        "pending" => "待确认"
        _ => "已撤回"
      }
      rows.push(
        card(
          status + " · " + m.kind,
          preview(m.claim, 220),
          source.title,
          "memory",
          m.id,
          "查看与修订",
        ),
      )
    })
    summary = "\{count} 条记忆"
  } else {
    let answers : Map[String, Bool] = Map([])
    let mut posts = 0
    self.state.sources.rev_each(fn(source) {
      if term != "" &&
        !(source.title + source.text + source.url).to_lower().contains(term) {
        return
      }
      count += 1
      let id = answer_id(source.url)
      if id != "" {
        answers[id] = true
      }
      if source.id.has_prefix("zhihu-post-") {
        posts += 1
      }
      if count <= self.limit {
        rows.push(
          card(
            access_label(source),
            source.title,
            preview(source.text, 170),
            "source",
            source.id,
            "查看原文",
          ),
        )
      }
    })
    summary = "\{count} 份来源"
    if answers.length() > 0 {
      summary += " · \{answers.length()} 篇知乎回答"
    }
    if posts > 0 {
      summary += " · \{posts} 篇文章"
    }
  }
  if count == 0 {
    rows.push("<p class=\"note\">没有匹配的记录。</p>")
  }
  if count > self.limit {
    rows.push(
      "<button class=\"secondary\" data-more>继续显示 · \{self.limit} / \{count}</button>",
    )
  }
  html("entries", "<p class=\"note\">\{summary}</p>" + rows.join(""))
}

///|
fn App::source_detail(self : App, id : String) -> Unit {
  for source in self.state.sources {
    if source.id != id {
      continue
    }
    let url = if source.is_link() { source.text } else { source.url }
    let link = if clean_url(url) {
      "<p><a class=\"link\" target=\"_blank\" rel=\"noreferrer\" href=\"\{escape(url)}\">打开原始链接 ↗</a></p>"
    } else {
      ""
    }
    let body =
      $|<p class="note">\{access_label(source)} · \{escape(preview(source.stamp,10))}</p>
      $|<p class="quote">\{escape(source.text)}</p>\{link}
    self.ui.dialog(source.title, body)
    return
  }
  self.ui.toast("该来源在当前档案中不可用")
}

///|
fn App::memory_detail(self : App, id : String) -> Unit {
  for item in self.state.memories {
    if item.id != id {
      continue
    }
    self.editing = Some(item)
    let mut title = ""
    for source in self.state.sources {
      if source.id == item.source {
        title = source.title
        break
      }
    }
    let retract = if item.status == "retracted" {
      ""
    } else {
      "<button type=\"button\" class=\"secondary\" data-retract>撤回记忆</button>"
    }
    let submit = match item.status {
      "pending" => "确认记忆"
      "retracted" => "恢复记忆"
      _ => "保存修订"
    }
    let link = icon("link")
    let body =
      $|<form id="correction"><label for="claim">当前表述</label><textarea rows="4" id="claim" required></textarea>
      $|<label>原文依据</label><p class="quote">\{escape(item.quote)}</p>
      $|<button type="button" class="refBtn" data-source="\{escape(item.source)}">\{link}\{escape(title)}</button>
      $|<div class="actions">\{retract}<button class="primary">\{submit}</button></div></form>
    self.ui.dialog("记忆详情", body)
    set_value("claim", item.claim)
    return
  }
  self.ui.toast("该记忆在当前档案中不可用")
}

///|
fn App::settings(self : App) -> Unit {
  self.ui.menu(false)
  self.ui.dialog("模型与档案", template("settingsForm"))
  content(
    "connection",
    if self.state.connected {
      "已配置 " + self.state.model
    } else {
      "当前使用本地原文检索。连接 DeepSeek 后可进行生成式对话。"
    },
  )
  set_value("modelName", self.state.model)
}

///|
fn App::intake(self : App, text : String, title : String) -> Unit {
  self.material = uuid()
  self.ui.dialog("投递资料", template("intakeForm"))
  set_value("title", title)
  set_value("sourceText", text)
}

///|
fn App::save_material(self : App) -> Unit {
  let id = self.material
  let text = value("sourceText").trim().to_owned()
  let input = value("title").trim().to_owned()
  let title = if input == "" { preview(text, 28) } else { input }
  let payload : Json = {
    "id": id,
    "title": title,
    "text": text,
    "url": value("sourceUrl").trim().to_owned(),
    "type": value("who"),
    "access": value("access"),
  }
  self.request("sources", payload.stringify(), fn(_) {
    close_modal()
    self.stop()
    self.page = Memories
    self.query = ""
    self.limit = 50
    self.refresh(fn() {
      let mut n = 0
      for m in self.state.memories {
        if m.source == id && m.status == "active" {
          n += 1
        }
      }
      self.ui.toast("已保存原文，记住 \{n} 段内容")
    })
  })
}

///|
fn App::revise(self : App, status : String) -> Unit {
  guard self.editing is Some(m) else { return }
  let payload : Json = {
    "id": m.id,
    "version": m.version,
    "claim": value("claim"),
    "status": status,
  }
  self.request("memory", payload.stringify(), fn(_) {
    close_modal()
    self.editing = None
    self.refresh(fn() {
      self.ui.toast(
        if status == "active" {
          "记忆已更新"
        } else {
          "记忆已撤回"
        },
      )
    })
  })
}
