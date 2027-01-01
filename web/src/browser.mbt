// Only the JS backend implements these DOM and Fetch bindings.

///|
#external
pub type Browser

///|
#external
priv type Response

///|
extern "js" fn Browser::api(
  self : Browser,
  path : String,
  body : String,
  done : (Response) -> Unit,
  fail : (String) -> Unit,
) -> Unit =
  #| (b,path,body,done,fail) => b.api(path,body,done,fail)

///|
extern "js" fn Browser::stream(
  self : Browser,
  body : String,
  packet : (String, Bool) -> Bool,
  fail : (String) -> Unit,
) -> Unit =
  #| (b,body,packet,fail) => b.stream(body,packet,fail)

///|
extern "js" fn Browser::abort(self : Browser) -> Unit =
  #| b => b.abort()

///|
extern "js" fn Browser::toast(self : Browser, text : String) -> Unit =
  #| (b,s) => b.toast(s)

///|
extern "js" fn Browser::menu(self : Browser, open : Bool) -> Unit =
  #| (b,open) => b.menu(open)

///|
extern "js" fn Browser::dialog(
  self : Browser,
  title : String,
  html : String,
) -> Unit =
  #| (b,t,h) => b.dialog(t,h)

///|
extern "js" fn Browser::bind(
  self : Browser,
  handler : (String, String, String) -> Unit,
  icon : (String) -> String,
) -> Unit =
  #| (b,h,i) => b.bind(h,i)

///|
extern "js" fn Browser::caption(
  self : Browser,
  words : FixedArray[Word],
) -> Unit =
  #| (b,w) => b.caption(w)

///|
extern "js" fn Browser::progress(
  self : Browser,
  index : Int32,
  heights : FixedArray[Double],
) -> Unit =
  #| (b,i,h) => b.progress(i,h)

///|
extern "js" fn Browser::transition(self : Browser, dissolve : Bool) -> Unit =
  #| (b,d) => b.transition(d)

///|
extern "js" fn Browser::scroll(
  self : Browser,
  reset : Bool,
  follow : Bool,
) -> Unit =
  #| (b,r,f) => b.scroll(r,f)

///|
extern "js" fn near_bottom(id : String) -> Bool =
  #| id => { const el=document.getElementById(id);return el.scrollHeight-el.clientHeight-el.scrollTop<8 }

///|
extern "js" fn top(id : String) -> Unit =
  #| id => { document.getElementById(id).scrollTop=0 }

///|
extern "js" fn visible(id : String) -> Bool =
  #| id => !document.getElementById(id).hidden

///|
extern "js" fn hide(id : String, hidden : Bool) -> Unit =
  #| (id,h) => {document.getElementById(id).hidden=h}

///|
extern "js" fn attr(id : String, key : String, text : String) -> Unit =
  #| (id,k,s) => {const el=document.getElementById(id); if(el.getAttribute(k)!==s)el.setAttribute(k,s)}

///|
extern "js" fn get_attr(id : String, key : String) -> String =
  #| (id,k) => document.getElementById(id).getAttribute(k) ?? ''

///|
extern "js" fn value(id : String) -> String =
  #| id => document.getElementById(id).value

///|
extern "js" fn set_value(id : String, text : String) -> Unit =
  #| (id,t) => {document.getElementById(id).value=t}

///|
extern "js" fn text_of(id : String) -> String =
  #| id => document.getElementById(id).textContent

///|
extern "js" fn content(id : String, text : String) -> Unit =
  #| (id,t) => {const el=document.getElementById(id); if(el.textContent!==t) el.textContent=t}

///|
extern "js" fn html(id : String, markup : String) -> Unit =
  #| (id,h) => {document.getElementById(id).innerHTML=h}

///|
extern "js" fn template(id : String) -> String =
  #| id => document.getElementById(id).innerHTML

///|
extern "js" fn toggle(id : String, key : String, enabled : Bool) -> Unit =
  #| (id,k,v) => {document.getElementById(id).classList.toggle(k,v)}

///|
extern "js" fn has_class(id : String, key : String) -> Bool =
  #| (id,k) => document.getElementById(id).classList.contains(k)

///|
extern "js" fn active_nav(page : String) -> Unit =
  #| page => document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page))

///|
extern "js" fn close_modal() -> Unit =
  #| () => document.getElementById('modal').close()

///|
extern "js" fn click(id : String) -> Unit =
  #| id => document.getElementById(id).click()

///|
extern "js" fn uuid() -> String =
  #| () => crypto.randomUUID()

///|
extern "js" fn preference() -> Bool =
  #| () => localStorage.getItem('echo.voice')!=='off'

///|
extern "js" fn save_preference(value : Bool) -> Unit =
  #| value => localStorage.setItem('echo.voice',value?'on':'off')

///|
extern "js" fn Response::snapshot(self : Response) -> Snapshot =
  #| o => o

///|
extern "js" fn Response::field(self : Response, key : String) -> String =
  #| (o,k) => o[k] || ''

///|
extern "js" fn Source::is_link(self : Source) -> Bool =
  #| o => o.type==='link'

///|
extern "js" fn answer_id(url : String) -> String =
  #| url => url?.match(/zhihu\.com\/question\/\d+\/answer\/(\d+)/)?.[1] || ''

///|
extern "js" fn clean_url(url : String) -> Bool =
  #| s => /^https?:\/\//i.test(s)

///|
extern "js" fn escape(text : String) -> String =
  #| text => String(text ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))

///|
extern "js" fn preview(text : String, count : Int32) -> String =
  #| (s,n) => s.slice(0,n)

///|
extern "js" fn public_site() -> Bool =
  #| () => document.documentElement.hasAttribute('data-public')

///|
extern "js" fn Device::authorize(self : Device, turn : String) -> Unit =
  #| (d,s) => { d.previous = JSON.parse(s) }
