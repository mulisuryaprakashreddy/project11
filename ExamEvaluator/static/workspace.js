'use strict';
let classroom={}, tasks=[], activeTask=null, paused=false, queueEpoch=0, markingSubject='general';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function auth(path,body){
 const res=await fetch('/api/'+path,{method:body?'POST':'GET',
 headers:{'X-Exam':'local','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const result=await res.json();
 if(!res.ok)throw Error(result.detail);
 return result
}
function classStep(){
 $('login').hidden=$('home').hidden=$('work').hidden=true;
 $('nav').hidden=$('setup').hidden=false;
 $('saved').textContent='Teacher workspace';
 $('brand').disabled=true;
 $('institution').focus()
}
$('show').onclick=()=>{
 const input=$('password');
 input.type=input.type==='text'?'password':'text';
 $('show').textContent=input.type==='text'?'Hide':'Show'
};
$('loginForm').onsubmit=async e=>{
 e.preventDefault();
 try{
  await auth('login',{username:$('username').value.trim(),password:$('password').value});
  $('password').value='';classStep()
 }catch(err){$('loginError').textContent=err.message}
};
$('logout').onclick=async()=>{
 await pending;
 if(unsaved&&!confirm('Leave without saving your latest changes?'))return;
 resetQueue();await auth('logout',{});sessionStorage.removeItem('classroom');
 unsaved=false;history.replaceState(null,'','/');location.reload()
};
$('editClass').onclick=classStep;
function setClass(info){
 classroom=info;
 for(const [k,v] of Object.entries(info))$(k).value=v;
 $('classDisplay').textContent=info.institution+' · Class '+info.className+' · Section '+info.section;
 $('brand').disabled=false;$('setup').hidden=true;$('nav').hidden=false
}
$('classForm').onsubmit=e=>{
 e.preventDefault();
 const info={};
 for(const k of ['institution','className','section']){
  info[k]=$(k).value.trim();
  if(!info[k]){$(k).focus();error('Complete your class details.');return}
 }
 sessionStorage.setItem('classroom',JSON.stringify(info));setClass(info);home()
};
function resetQueue(){
 tasks=[];paused=false;queueEpoch++;
}
function fingerprint(obj,r){
 return JSON.stringify([r.label,r.maximum,obj.regions.filter(g=>g.row===r.id)])
}
function buildTask(id,obj,row,subject,result){
 const groups=obj.regions.filter(g=>g.row===row.id);
 const ok=row.maximum>0&&['q','k','s'].every(role=>groups.some(g=>g.role===role));
 return {id,rid:row.id,label:row.label,name:obj.name,subject,revision:obj.revision,
  key:fingerprint(obj,row),result,state:!ok?'missing':result?'done':'queued'}
}
function syncTasks(){
 const other=tasks.filter(t=>t.id!==job);
 tasks=d.rows.map(row=>{
  const old=tasks.find(t=>t.id===job&&t.rid===row.id);
  return old?.key===fingerprint(d,row)?old:buildTask(job,d,row,markingSubject)
 }).concat(other);
 pump(queueEpoch)
}
async function beginQueue(data,batch){
 const epoch=queueEpoch;
 $('batchLabel').hidden=!batch.length;
 $('batchSelect').replaceChildren(new Option(d.name,job));
 markingSubject=data.subject||'general';
 tasks=d.rows.map(r=>buildTask(job,d,r,markingSubject,data.suggestions?.[r.id]));
 for(const id of batch){
  try{
   const p=await api('/'+id);
   if(epoch!==queueEpoch)return;
   $('batchSelect').add(new Option(p.state.name,id));
   tasks.push(...p.state.rows.map(r=>buildTask(id,p.state,r,p.subject,p.suggestions?.[r.id])))
  }catch(e){error(e)}
 }
 pump(epoch)
}
$('batchSelect').onchange=async e=>{
 const picker=e.target,id=picker.value;
 picker.disabled=true;
 try{
  await pending;
  if(unsaved)throw Error('Save the current marks before switching.');
  const epoch=queueEpoch;
  const p=await api('/'+id);
  if(epoch!==queueEpoch)return;
  if(p.status!=='ready')throw Error('This student paper is unavailable.');
  session++;job=id;d=p.state;location.hash=id;filter='all';
  markingSubject=p.subject;$('subject').value=p.subject;
  $('name').textContent=d.name;
  render();window.scrollTo(0,0)
 }catch(err){picker.value=job;error(err)}
 finally{picker.disabled=false}
};
function showResult(r){
 const el=$('opinion');
 el.replaceChildren(make('strong',r.score===null?'Teacher review needed':'Suggested mark '+r.score+' / '+selectedRow.maximum));
 for(const [key,value] of [['Student reading',r.reading],['Key requirement',r.expected],['Reason',r.reason]]){
  if(value)el.append(make('small',key),make('div',value))
 }
}
function paintTasks(){
 const waiting=tasks.filter(t=>t.state==='queued').length;
 const done=tasks.filter(t=>t.state==='done').length;
 const failed=tasks.filter(t=>t.state==='failed').length;
 const missing=tasks.filter(t=>t.state==='missing').length;
 const live=tasks.includes(activeTask);
 $('queueText').textContent=['AI suggestions',done+' of '+tasks.length+' processed',
  live?'Reading '+activeTask.name+' / Q'+activeTask.label:'',paused?'Paused':'',
  failed?failed+' failed':'',missing?missing+' need crops or marks':''].filter(Boolean).join('  ·  ');
 $('retry').hidden=!failed;
 $('pause').hidden=!waiting&&!live;
 $('pause').textContent=paused?'Resume queue':'Pause queue';
 for(const t of tasks){
  if(t.id!==job)continue;
  const box=$('result-'+t.rid);if(!box)continue;
  box.replaceChildren();
  const label={queued:'Queued',missing:'Check inputs',running:'Reading',failed:'Retry',done:t.result?.score==null?'Teacher review':'AI  '+t.result.score};
  const badge=btn(label[t.state],()=>{
   if(t.state==='failed'){t.state='queued';pump(queueEpoch);return}
   const row=d.rows.find(r=>r.id===t.rid);
   advice(row,d.regions.filter(g=>g.row===t.rid))
  },'badge '+t.state);
  badge.disabled=['queued','running','missing'].includes(t.state);
  badge.title=t.error||t.result?.reason||label[t.state];
  box.append(badge)
  if(t.state==='done'&&t.result?.score!=null){
   const accept=btn('Use mark',()=>{
    const field=box.closest('td').querySelector('input');
    if(field.value!==''&&Number(field.value)!==t.result.score&&!confirm('Replace the awarded mark with this suggestion?'))return;
    field.value=t.result.score;field.dispatchEvent(new Event('change'))
   },'accept');
   box.append(accept)
  }
 }
}
async function pump(epoch){
 if(epoch!==queueEpoch||activeTask||paused)return;
 if(asking){setTimeout(()=>pump(epoch),500);return}
 const t=tasks.find(task=>task.state==='queued');
 if(!t){paintTasks();return}
 activeTask=t;t.state='running';paintTasks();
 try{
  await pending;
  if(epoch!==queueEpoch||!tasks.includes(t))return;
  if(unsaved)throw Error('Save edits before retrying.');
  t.result=await api('/'+t.id+'/suggest/'+t.rid,'POST',{
   revision:t.id===job?d.revision:t.revision,subject:t.subject,automatic:true});
  t.state='done';
  if(tasks.includes(t)&&selectedRow?.id===t.rid&&$('advice').open)showResult(t.result)
 }catch(e){
  if(e.status===409&&tasks.includes(t)&&epoch===queueEpoch&&(t.retries||0)<3){
    t.retries=(t.retries||0)+1;t.state='queued';await delay(1500)
  }else{t.state='failed';t.error=e.message}
 }finally{
  activeTask=null;
  if(job&&tasks.length){paintTasks();setTimeout(()=>pump(queueEpoch),80)}
 }
}
$('pause').onclick=()=>{paused=!paused;paintTasks();pump(queueEpoch)};
$('retry').onclick=()=>{for(const t of tasks)if(t.state==='failed'){t.state='queued';t.retries=0}paused=false;pump(queueEpoch)};
(async()=>{
 const status=await auth('session');
 if(!status.authenticated){$('login').hidden=false;$('username').focus();return}
 const saved=sessionStorage.getItem('classroom');
 if(!saved){classStep();return}
 setClass(JSON.parse(saved));
 if(/^#[a-f0-9]{16}$/.test(location.hash))openJob(location.hash.slice(1));else home()
})().catch(error);
