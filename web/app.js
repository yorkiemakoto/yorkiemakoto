const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const names = {chat:'对话',mem:'记忆档案',src:'资料来源'};
let state, page='chat', lastTurn=null, visibleTurn=null, busy=false, timer, search='';
localStorage.removeItem('echo.session');
let material=null, entryLimit=50, streamRequest=null;
const captionDust=new CaptionDust($('#captionDust'));
const voice=new ReplyVoice(toast,renderChat,updateCaption);
const meter=[...document.querySelectorAll('.wave i')];
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');

let captionParts=[], currentPart=-1;

function showCaption(stream,text){
 currentPart=-1;
 const units=captionUnits(text);
 const words=new Set();
 if(wordBreaks)for(const word of wordBreaks.segment(text))words.add(word.index);
 // Let the browser balance whole clauses on small screens. Within a long
 // clause keep the characters of a Chinese word on the same line.
 const fragment=document.createDocumentFragment();
 let clause,word,offset=0;
 captionParts=units.map(part=>{
  if(!clause){
   clause=document.createElement('span');
   clause.className='clause';
   fragment.append(clause);
   word=null;
  }
  if(!word || !wordBreaks || words.has(offset)){
   word=document.createElement('span');
   word.className=part.text.length>14?'longWord':'word';
   clause.append(word);
  }
  const span=document.createElement('span');
  span.className='part';
  span.textContent=part.text;
  word.append(span);
  offset+=part.text.length;
  if(/[，、：；。！？,!?:;]\s*$/u.test(part.text))clause=null;
  return span;
 });
 stream.replaceChildren(fragment);
 stream.scrollTop=0;
}

function updateCaption(index){
 if(reducedMotion.matches)return;
 if(index!==currentPart){
  captionParts.forEach((span,i)=>{
   const name=i<index?'part spoken':i===index?'part current':'part';
   if(span.className!==name)span.className=name;
  });
  currentPart=index;
 }
 const {level,open,air}=voice.motion;
 const heights=[air,level*.7,open,level,open*.8,level*.56,air*.8];
 meter.forEach((bar,i)=>bar.style.setProperty('--amplitude',(heights[i]*13+2).toFixed(1)+'px'));
}
function toast(message){
 const parent=$('#modal').open?$('#modal'):document.body;parent.appendChild($('#toast'));
 $('#toast').textContent=message;$('#toast').hidden=false;
 clearTimeout(timer);timer=setTimeout(()=>$('#toast').hidden=true,4500);
}
async function api(path, data){
 const options=data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
 const res=await fetch('/api/'+path,options), obj=await res.json();
 if(!res.ok) throw Error(obj.error || '请求失败');
 return obj;
}
function dialog(title,html){
 $('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;
 if(!$('#modal').open)$('#modal').showModal();
}
function setMenu(open){
 const wasOpen=!$('#side').hidden;
 $('#side').hidden=!open;
 $('main').inert=open;
 document.body.classList.toggle('navOpen',open);
 $('#menu').setAttribute('aria-expanded',String(open));
 if(open)$('#closeNav').focus();else if(wasOpen)$('#menu').focus();
}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('#modal').open||e.isComposing)return;
 if(!$('#side').hidden)setMenu(false);
 else if(page==='chat' && (busy||voice.phase!=='idle'))stopReply();
});
function navigate(next){
 if(next!=='chat')stopReply();
 page=next;search='';entryLimit=50;setMenu(false);render();
}
async function refresh(){
 state=await api('state');
 render();
}
function render(){
 if(!state)return;
 $('#crumb').textContent=names[page];
 $('#crumb').hidden=page==='chat';
 for(const b of document.querySelectorAll('[data-page]'))b.classList.toggle('active',b.dataset.page===page);
 const count=state.memories.filter(m=>m.status==='active').length;
 $('#navCount').textContent=count;
 $('#chatPage').hidden=page!=='chat';$('#library').hidden=page==='chat';
 $('#mode').textContent=state.connected?state.model:'本地检索';
 if(page==='chat')renderChat();else renderLibrary();
}
function renderSend(){
 const stop=(busy||voice.phase!=='idle') && !$('#message').value.trim();
 const label=stop?(busy?'停止生成':'停止朗读'):'发送消息';
 const button=$('#send');
 button.setAttribute('aria-label',label);
 button.setAttribute('aria-keyshortcuts',stop?'Escape':'Enter');
 button.title=stop?label+' (Esc)':label;
 if(button.classList.contains('stop')!==stop){
  button.classList.toggle('stop',stop);
  button.innerHTML=stop?'<span aria-hidden="true"></span>':icon('arrow');
 }
}
function renderChat(){
 const active=Boolean(visibleTurn);
 const question=visibleTurn?.question || '';
 const newQuestion=$('#question').textContent!==question;
 if(newQuestion)$('#question').textContent=question;
 $('#asked').hidden=!active;
 const synced=voice.phase!=='idle';
 const answer=synced?voice.caption:visibleTurn?.answer || '';
 const stream=$('#stream');
 stream.setAttribute('aria-busy',String(busy&&!synced));
 if(stream.textContent!==answer || stream.classList.contains('caption')!==synced){
  const wasCaption=stream.classList.contains('caption');
  const follow=busy&&!synced&&!wasCaption&&!newQuestion&&stream.scrollHeight-stream.clientHeight-stream.scrollTop<8;
  if(!newQuestion && synced && wasCaption && stream.textContent && answer)captionDust.dissolve(stream);
  else captionDust.clear();
  stream.classList.toggle('caption',synced);
  if(synced)showCaption(stream,answer);
  else{
   captionParts=[];
   stream.textContent=answer;
   stream.classList.toggle('short',answer.length<=60 && !answer.includes('\n'));
   if(wasCaption){
    stream.scrollTop=0;
    if(answer&&!reducedMotion.matches)stream.animate([{opacity:.58},{opacity:1}],{duration:230,easing:'ease-out'});
   }else if(follow)stream.scrollTop=stream.scrollHeight;
  }
 }
 $('#chatPage').classList.toggle('inSession',active);
 $('#greeting').hidden=active;
 stream.hidden=!answer;
 const phase=synced?voice.phase:busy?(answer?'writing':'thinking'):'idle';
 const labels={thinking:voice.caption?'准备下一句':'正在思考',speaking:'正在说话',paused:'已暂停',writing:'正在回应',idle:active?'Yorkie · 在线':'在线'};
 if($('#hero').dataset.state!==phase || $('#presenceText').textContent!==labels[phase]){
  $('#presenceText').textContent=labels[phase];
  $('#hero').dataset.state=phase;
 }
 $('#voice').hidden=!state?.tts;
 const voiceButton=$('#voice');
 if(voiceButton.dataset.enabled!==String(voice.enabled)){
  voiceButton.dataset.enabled=String(voice.enabled);
  voiceButton.innerHTML=voice.enabled?icon('volume')+'朗读开':icon('muted')+'朗读关';
  voiceButton.setAttribute('aria-pressed',String(voice.enabled));
  voiceButton.title=voice.enabled?'关闭自动朗读':'开启自动朗读';
 }
 const pause=$('#pause');
 pause.hidden=phase!=='speaking'&&phase!=='paused';
 if(!pause.hidden && pause.dataset.phase!==phase){
  pause.dataset.phase=phase;
  pause.innerHTML=phase==='paused'?icon('play')+'继续':icon('pause')+'暂停';
 }
 $('#replay').hidden=busy||synced||!state?.tts||!lastTurn||lastTurn!==visibleTurn||lastTurn.model==='local';
 renderSend();
}
function renderLibrary(){
 const memories=page==='mem';
 $('#library').innerHTML='<div class="heading"><div><p class="eyebrow"><span></span>'+(memories?'MEMORY ARCHIVE':'SOURCE LIBRARY')+'</p><h1>'+names[page]+'</h1></div><button class="secondary" data-add>'+icon('plus')+'投递资料</button></div><div class="row"><input class="filter" id="filter" aria-label="搜索档案" placeholder="搜索'+names[page]+'…" value="'+esc(search)+'"></div><div id="entries"></div>';
 showEntries();
}
function showEntries(){
 const src=new Map(state.sources.map(s=>[s.id,s]));
 const term=search.toLowerCase();
 const records=page==='mem'
   ? state.memories.slice().reverse().filter(m=>(m.claim+src.get(m.source)?.title+(src.get(m.source)?.url||'')).toLowerCase().includes(term))
   : state.sources.slice().reverse().filter(s=>(s.title+s.text+(s.url||'')).toLowerCase().includes(term));
 const rows=records.slice(0,entryLimit);
 const matches=document.createElement('p');
 matches.className='note';
 matches.textContent=records.length+(page==='mem'?' 条记忆':' 份来源');
 if(page==='src'){
  const answers=new Set(records.map(s=>s.url?.match(/zhihu\.com\/question\/\d+\/answer\/(\d+)/)?.[1]).filter(Boolean));
  if(answers.size)matches.textContent+=' · '+answers.size+' 篇知乎回答';
  const posts=records.filter(s=>s.id.startsWith('zhihu-post-')).length;
  if(posts)matches.textContent+=' · '+posts+' 篇文章';
 }
 const list=page==='mem'?rows.map(m=>{
  const status={active:'已记住',pending:'待确认',retracted:'已撤回'}[m.status];
  return '<article class="entry"><small>'+status+' · '+esc(m.kind)+'</small><h3>'+esc(m.claim.slice(0,220))+'</h3><p class="note">'+esc(src.get(m.source)?.title)+'</p><div class="cardActions"><button data-memory="'+esc(m.id)+'">查看与修订</button></div></article>';
 }):rows.map(s=>'<article class="entry"><small>'+(s.access==='local'?'仅本地':'允许云模型')+'</small><h3>'+esc(s.title)+'</h3><p>'+esc(s.text.slice(0,170))+'</p><div class="cardActions"><button data-source="'+esc(s.id)+'">查看原文</button></div></article>');
 $('#entries').innerHTML=list.join('') || '<p class="note">没有匹配的记录。</p>';
 $('#entries').prepend(matches);
 if(records.length>entryLimit)$('#entries').insertAdjacentHTML('beforeend','<button class="secondary" data-more>继续显示 · '+rows.length+' / '+records.length+'</button>');
}
function newMaterial(text='',title=''){
 material={id:crypto.randomUUID()};
 dialog('投递资料','<form id="intake"><label for="title">来源名称</label><input id="title" maxlength="180" placeholder="例如：我的知乎回答" value="'+esc(title)+'"><label for="sourceUrl">原文链接（选填）</label><input type="url" id="sourceUrl" placeholder="https://"><label for="sourceText">原文</label><textarea id="sourceText" rows="7" required maxlength="120000" placeholder="写下一段经历，或粘贴原文…">'+esc(text)+'</textarea><div class="row"><div><label for="who">作者</label><select id="who"><option value="owner">本人自述</option><option value="reference">参考资料 / 他人</option></select></div><div><label for="access">处理范围</label><select id="access"><option value="cloud">允许云模型处理</option><option value="local">仅本地保存和检索</option></select></div></div><div class="actions"><button type="button" class="secondary" data-pick>'+icon('clip')+'导入 TXT / MD</button><button class="primary">记住这段</button></div></form>');
}
function sourceDetail(s){
 const url=s.url || (s.type==='link'?s.text:'');
 const link=/^https?:\/\//i.test(url)?'<p><a class="link" target="_blank" rel="noreferrer" href="'+esc(url)+'">打开原始链接 ↗</a></p>':'';
 dialog(s.title,'<p class="note">'+(s.access==='cloud'?'允许云模型处理':'仅本地')+' · '+esc(s.stamp.slice(0,10))+'</p><p class="quote">'+esc(s.text)+'</p>'+link);
}
function memoryDetail(id){
 const m=state.memories.find(x=>x.id===id);
 if(!m)return toast('该记忆在当前档案中不可用');
 const s=state.sources.find(x=>x.id===m.source);
 dialog('记忆详情','<form id="correction" data-id="'+esc(id)+'" data-version="'+m.version+'"><label for="claim">当前表述</label><textarea rows="4" id="claim" required>'+esc(m.claim)+'</textarea><label>原文依据</label><p class="quote">'+esc(m.quote)+'</p><button type="button" class="refBtn" data-source="'+esc(s.id)+'">'+icon('link')+esc(s.title)+'</button><div class="actions">'+(m.status==='retracted'?'':'<button type="button" class="secondary" data-retract>撤回记忆</button>')+'<button class="primary">'+(m.status==='pending'?'确认记忆':m.status==='retracted'?'恢复记忆':'保存修订')+'</button></div></form>');
}
function settings(){
 dialog('模型与档案','<p class="note">'+(state.connected?'已配置 '+esc(state.model):'当前使用本地原文检索。连接 DeepSeek 后可进行生成式对话。')+'</p><form id="config"><label for="modelName">DeepSeek 模型</label><input id="modelName" value="'+esc(state.model)+'" required><label for="apiKey">API key</label><input id="apiKey" type="password" autocomplete="off" placeholder="sk-…" required><p class="note">密钥仅保存在服务进程内。允许云处理的材料及聊天消息会发送给配置的模型。</p><div class="actions"><button class="primary">应用配置</button></div></form><hr><h3>生命档案</h3><p class="note">ZIP 包含人格文件、原文、记忆和修订历史。聊天内容仅在当前页面临时使用。</p><div class="cardActions"><a class="link" href="/api/archive" download>导出档案 ↓</a><button id="importBtn">导入 ZIP</button></div>');
}
async function revise(status){
 const form=$('#correction');
 await api('memory',{id:form.dataset.id,version:Number(form.dataset.version),claim:$('#claim').value,status});
 $('#modal').close();await refresh();toast(status==='active'?'记忆已更新':'记忆已撤回');
}
function stopReply(){
 streamRequest?.abort();
 streamRequest=null;
 if(busy && !visibleTurn?.answer && !$('#message').value)$('#message').value=visibleTurn.question;
 busy=false;
 voice.reset();
 renderChat();
}
async function send(){
 const text=$('#message').value.trim();
 if(!text){
  if(busy||voice.phase!=='idle')stopReply();
  return;
 }
 streamRequest?.abort();
 const controller=new AbortController();streamRequest=controller;
 voice.reset(true);if(state?.tts)voice.unlock();
 captionDust.clear();
 const turn={question:text,answer:''};
 visibleTurn=turn;busy=true;$('#message').value='';renderChat();
 $('#question').scrollTop=0;$('#stream').scrollTop=0;
 let cloud=false,done=false;
 try{
  const res=await fetch('/api/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({text,previous:lastTurn}),signal:controller.signal});
  if(!res.ok)throw Error((await res.json()).error || '连接失败，请重试');
  const reader=res.body.getReader(), decoder=new TextDecoder();
  let pending='';
  while(!done){
   const packet=await reader.read();
   if(controller.signal.aborted)return;
   pending+=decoder.decode(packet.value,{stream:!packet.done});
   const lines=pending.split('\n');pending=lines.pop();
   for(const line of lines){
    if(!line.trim())continue;
    const event=JSON.parse(line);
    if(event.error)throw Error(event.error);
    if(event.cloud){cloud=true;if(state?.tts)voice.begin()}
    if(event.delta){
     turn.answer+=event.delta;
     if(voice.phase==='idle')renderChat();
     if(cloud && state?.tts)voice.append(event.delta);
    }
    if(event.done){
     turn.model=event.model;turn.revision=event.revision;lastTurn=turn;
     if(cloud && state?.tts)voice.append('',true);
     done=true;
    }
   }
   if(packet.done&&!done)throw Error('连接中断，可以重新发送');
  }
 }catch(err){
  if(controller.signal.aborted)return;
  voice.reset();
  if(visibleTurn===turn&&!$('#message').value)$('#message').value=text;
  throw err;
 }finally{
  if(streamRequest===controller){busy=false;streamRequest=null;renderChat()}
 }
}
const guard=fn=>async e=>{try{await fn(e)}catch(err){toast(err.message)}};
document.addEventListener('click',guard(async e=>{
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(b.id==='pause')return voice.togglePause();
 if(b.id==='voice'){
  voice.enabled=!voice.enabled;localStorage.setItem('echo.voice',voice.enabled?'on':'off');
  voice.reset();if(voice.enabled)voice.unlock();renderChat();return;
 }
 if(b.id==='replay'&&!busy&&lastTurn&&lastTurn===visibleTurn&&lastTurn.model!=='local'){
  voice.enabled=true;localStorage.setItem('echo.voice','on');
  voice.replay(lastTurn.answer);renderChat();return;
 }
 if(d.more!==undefined){entryLimit+=50;showEntries();return}
 if(d.page){navigate(d.page);await refresh();return}
 if(d.memory)return memoryDetail(d.memory);
 if(d.source)return sourceDetail(state.sources.find(x=>x.id===d.source));
 if(d.add!==undefined || b.id==='addMemory')return newMaterial();
 if(d.pick!==undefined || b.id==='attach')return $('#file').click();
 if(d.retract!==undefined)return revise('retracted');
 if(b.id==='settings'||b.id==='runtime'){setMenu(false);return settings()}
 if(b.id==='dismiss')return $('#modal').close();
 if(b.id==='importBtn')return $('#zip').click();
 if(b.id==='persona'){
  setMenu(false);
  const docs=await api('agent');
  dialog('我的人格',Object.entries(docs).map(([name,body])=>'<section class="entry"><small>'+esc(name)+'</small><p>'+esc(body.replace(/^# /,''))+'</p></section>').join(''));
 }
 if(b.id==='menu')setMenu(true);
 if(b.id==='shade'||b.id==='closeNav')setMenu(false);
}));
document.addEventListener('submit',guard(async e=>{
 e.preventDefault();const f=e.target;
 if(f.id==='composer'){
  if(!busy && ['记住这件事','记住这段'].includes($('#message').value.trim()) && visibleTurn){
   newMaterial(visibleTurn.question,'本人对话');return;
  }
  return send();
 }
 if(f.id==='correction')return revise('active');
 if(f.id==='intake'){
  const text=$('#sourceText').value.trim();
  await api('sources',{id:material.id,title:$('#title').value.trim() || text.slice(0,28),text,url:$('#sourceUrl').value.trim(),type:$('#who').value,access:$('#access').value});
  $('#modal').close();await refresh();navigate('mem');
  const n=state.memories.filter(m=>m.source===material.id && m.status==='active').length;
  toast('已保存原文，记住 '+n+' 段内容');return;
 }
 if(f.id==='config'){
  await api('config',{model:$('#modelName').value,key:$('#apiKey').value});
  $('#apiKey').value='';$('#modal').close();await refresh();toast('模型配置已应用');
 }
}));
$('#message').addEventListener('keydown',guard(async e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing && e.keyCode!==229){e.preventDefault();$('#composer').requestSubmit()}}));
$('#message').addEventListener('input',renderSend);
$('#composer').addEventListener('pointermove',event=>{
 if(event.pointerType!=='mouse'||reducedMotion.matches)return;
 const form=event.currentTarget,box=form.getBoundingClientRect();
 form.style.setProperty('--light-x',Math.round(event.clientX-box.left)+'px');
 form.style.setProperty('--light-y',Math.round(event.clientY-box.top)+'px');
});
document.addEventListener('input',e=>{if(e.target.id==='filter'){search=e.target.value;entryLimit=50;showEntries()}});
$('#file').onchange=guard(async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(f.size>480000)throw Error('请投递 12 万字以内的文本');newMaterial(await f.text(),f.name)});
$('#zip').onchange=guard(async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
 const r=await fetch('/api/restore',{method:'POST',headers:{'Content-Type':'application/zip'},body:f}),obj=await r.json();if(!r.ok)throw Error(obj.error);
 $('#modal').close();await refresh();navigate('mem');toast('已校验 '+obj.count+' 个事件');
});
icons();drawCore(()=>voice.sampleMotion()).catch(err=>toast(err.message));
(async()=>{await refresh();})().catch(err=>toast(err.message));
window.addEventListener('pagehide',()=>{
 streamRequest?.abort();streamRequest=null;busy=false;voice.reset(true);
 lastTurn=null;visibleTurn=null;$('#message').value='';renderChat();captionDust.clear();
});
