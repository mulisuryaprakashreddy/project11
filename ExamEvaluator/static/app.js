'use strict';
const $=s=>document.getElementById(s), roles={q:'Question',k:'Key',s:'Student'};
let d,job,filter='all',pending=Promise.resolve(),unsaved=false,session=0;
const uid=()=>crypto.randomUUID().replaceAll('-','').slice(0,12);
const make=(tag,text='',cls='')=>{const a=document.createElement(tag);a.textContent=text;a.className=cls;return a};
const btn=(text,action,cls='')=>{const a=make('button',text,cls);a.type='button';a.onclick=action;return a};
function error(e){
 const msg=e.message||String(e);
 if(document.querySelector('dialog[open]')){alert(msg);return}
 $('message').textContent=msg;$('message').hidden=false;
 clearTimeout(error.timer);error.timer=setTimeout(()=>$('message').hidden=true,8000)
}
async function api(url,method='GET',body){
 const headers={'X-Exam':'local'};
 if(body&&!(body instanceof FormData)) {headers['Content-Type']='application/json';body=JSON.stringify(body)}
 const res=await fetch('/api/jobs'+url,{method,headers,body});
 let json;try{json=await res.json()}catch{throw Error('Local server error. Check the launch window.')}
 if(res.status===401){location.reload();throw Error('Please sign in again.')}
 if(!res.ok)throw Object.assign(Error(json.detail||'Could not complete operation'),{status:res.status});return json
}
function persist(){
 const payload=structuredClone({regions:d.regions,rows:d.rows}),id=job;
 $('saved').textContent='Saving…';unsaved=true;
 pending=pending.then(async()=>{
   if(id!==job)return;
   const saved=await api('/'+id,'PUT',{...payload,revision:d.revision});
   d.revision=saved.revision;
   if(pending===thisSave){unsaved=false;$('saved').textContent='Saved locally'}
 }).catch(e=>{unsaved=true;$('saved').textContent='Not saved';error(e)});
 const thisSave=pending;return pending
}
window.onbeforeunload=e=>{if(unsaved){e.preventDefault();e.returnValue=''}};
async function home(){
 if(job&&tasks.some(t=>t.state==='queued'||t.state==='running')&&
    !confirm('Leave this queue? Completed suggestions are saved. Reopen a student paper to resume its remaining rows.'))return;
 await pending;
 if(unsaved&&!confirm('There are unsaved changes. Leave this evaluation?'))return;
 resetQueue();$('setup').hidden=true;unsaved=false;job=null;session++;location.hash='';$('work').hidden=$('back').hidden=true;
 $('home').hidden=false;$('progress').hidden=true;$('submit').disabled=false;$('saved').textContent='Local workspace';
 $('upload').reset();$('reuse').length=1;reuse();
 try{
 const list=await api('');$('history').replaceChildren();
 if(!list.length)$('history').append(make('p','Your marked papers will appear here.'));
 for(const item of list){
  const div=make('div','','record');
  div.append(make('strong',item.name),make('small',item.status),btn('Open',()=>openJob(item.id)));
  if(item.status==='ready'){
   const option=new Option(item.name,item.id);
   option.dataset.count=item.question_count??'';
   $('reuse').add(option);
   div.append(btn('Reuse exam',()=>{$('reuse').value=item.id;reuse();$('upload').scrollIntoView()}));
  }
  if(item.status!=='running')div.append(btn('Delete',async()=>{
   if(confirm('Delete this evaluation, marks and its copies of the PDFs?'))try{await api('/'+item.id,'DELETE');home()}catch(e){error(e)}
  }));
  $('history').append(div);
 }
 }catch(e){error(e)}
}
function reuse(){
 $('questionCount').value=$('reuse').selectedOptions[0]?.dataset.count??'';
 $('upload').elements.s.required=true;
 for(const k of ['q','k'])$('upload').elements[k].disabled=!!$('reuse').value}
$('reuse').onchange=reuse;
$('back').onclick=$('brand').onclick=home;
for(const k of ['q','k','s']){
 const select=$('upload').elements[k+'cols'];
 for(const [v,t] of [['auto','Automatic'],['one','One column'],['two','Two equal columns']])select.add(new Option(t,v))
}
$('upload').onsubmit=async e=>{
 e.preventDefault();$('submit').disabled=true;$('progress').hidden=false;$('progress').textContent='Opening the PDFs…';
 try{
   const form=e.target,files=Array.from(form.elements.s.files), ids=[];
   const base=new FormData(form);
   for(const [key,value] of Object.entries(classroom))base.set(key,value);
   for(const file of files){
     const student=files.length===1&&base.get('student').trim()||file.name.replace(/\.pdf$/i,'');
     base.set('student',student);
     base.set('name',(form.elements.name.value.trim()+' · '+student).slice(0,90));
     base.set('s',file);
     if(ids.length){base.set('reuse',ids[0]);base.delete('q');base.delete('k')}
     const {id}=await api('','POST',base);
     ids.push(id);
     if(files.length>1)while(true){
       const p=await api('/'+id);
       if(p.status==='ready')break;
       if(p.status==='failed')throw Error(p.error);
       $('progress').textContent='Processing student '+ids.length+' of '+files.length+' · '+(p.stage||'Reading PDFs');
       await delay(900)
     }
   }
   await openJob(ids[0],ids.slice(1))
 }
 catch(e){error(e);$('progress').hidden=true;$('submit').disabled=false}
};
async function openJob(id,batch=[]){
 resetQueue();
 const current=++session;job=id;location.hash=id;$('submit').disabled=true;
 $('progress').hidden=false;$('progress').textContent='Opening evaluation…';
 try{while(current===session){
 const p=await api('/'+id);
 if(current!==session)return;
 if(p.status==='ready'){
 d=p.state;$('home').hidden=true;$('work').hidden=$('back').hidden=false;filter='all';
 $('saved').textContent='Saved locally';$('name').textContent=d.name;
 $('mode').textContent=[p.classroom?.institution,p.classroom?.className,p.classroom?.section,d.mode].filter(Boolean).join(' · ');
 $('subject').value=p.subject;
 beginQueue(p,batch);
 render();window.scrollTo(0,0);return
 }
 if(p.status==='failed')throw Error(p.error);
 $('progress').textContent=[p.stage,roles[p.role],p.page?'page '+p.page+' of '+p.total:''].filter(Boolean).join(' · ');
 await new Promise(r=>setTimeout(r,1000))
 }}catch(e){await home();error(e)}
}
function cropUrl(g,full=false){
 return '/api/jobs/'+job+'/crop/'+g.role+'/'+g.page+'?rect='+g.rect.join(',')+'&full='+full+(g.edges?'&rid='+g.id:'')
}
function dirty(row){
 const r=d.rows.find(r=>r.id===row);
 if(r&&r.score!==null)r.recheck=true
}
function change(){persist();syncTasks();render()}
function tile(g,count){
 const box=make('div','','tile'),img=make('img');
 img.alt=roles[g.role]+' · page '+g.page;img.loading='lazy';img.src=cropUrl(g);
 img.onclick=()=>editor(g);img.title='Click to adjust the crop';
 const controls=make('div','','group');
 controls.append(btn('Edit · p'+g.page,()=>editor(g)),btn('Zoom',()=>window.open(cropUrl(g,true),'_blank','noopener')));
 if(count>1)controls.append(btn('↑',()=>{
  const i=d.regions.indexOf(g),prior=d.regions.slice(0,i).findLastIndex(a=>a.role===g.role&&a.row===g.row);
  if(prior>=0){d.regions.splice(i,1);d.regions.splice(prior,0,g);change()}
 }));
 if(g.instruction)box.append(make('small',g.instruction));
 box.append(img,controls);
 if(!g.checked&&g.review.length)box.append(make('div',g.review.join(' · '),'notice'));
 return box
}
function subtotal(){
 let score=0,cap=0,count=0,unknown=false;
 for(const r of d.rows){
 if(r.score!==null){score+=Math.round(r.score*100);count++}
 if(r.maximum!==null)cap+=Math.round(r.maximum*100);else unknown=true
 }
 if(!d.pages.s.length){
  const matched=new Set(d.regions.filter(g=>g.role==='k'&&g.row).map(g=>g.row));
  $('total').textContent=d.rows.length+' questions · '+matched.size+' with keys · '+(unknown?'Check maxima':cap/100+' marks');
  return
 }
 $('total').textContent=(count===d.rows.length?'Total ':'Subtotal ')+(score/100).toFixed(2)+' / '+(unknown?'?':(cap/100).toFixed(2))+' · '+count+' of '+d.rows.length+' marked'
}
function render(){
 const pair=!d.pages.s.length,columns=pair?['q','k']:['q','k','s'];
 for(const el of ['studentHead','markHead','export','scoreHelp'])$(el).hidden=pair;
 $('role').querySelector('option[value=s]').disabled=pair;
 $('guide').hidden=!pair;
 const check=d.count_check, summary=$('countSummary');
 summary.hidden=!check;
 if(check){
   const short=xs=>xs.slice(0,10).join(', ')+(xs.length>10?' ...':'');
   const messages=['Entered total '+check.total+'.'];
   if(!check.active)messages.push(check.note);
   else{
     if(check.missing.length)messages.push('Check these missing question numbers — '+short(check.missing)+'. Check the count and question labels.');
     if(check.outside.length)messages.push('Numbers outside the range — '+short(check.outside)+'. Check these rows manually.');
     if(!check.missing.length&&!check.outside.length)messages.push('Matched the expected range of 1 to '+check.total+' at upload.');
   }
   const changes=d.regions.filter(g=>g.role==='s'&&!g.checked&&g.review.some(v=>/^Verify (number change|range-based suggestion)/.test(v)));
   if(changes.length)messages.push('Check '+changes.length+' suggested number '+(changes.length===1?'change':'changes')+' in Needs review.');
   summary.textContent=messages.join(' ');
 }
 $('work').classList.toggle('pair',pair);
 const pool=d.regions.filter(g=>!g.row);
 $('loose').textContent='Unassigned ('+pool.length+')';
 for(const key of ['all','loose','review'])$(key).classList.toggle('selected',filter===key);
 $('rows').replaceChildren();$('pool').replaceChildren();$('warnings').replaceChildren();
 const notes=[];
 if(pool.length)notes.push(pool.length+' unassigned crop(s). Open Unassigned to link extra work or remove headers.');
 if(!d.rows.length)notes.push('No question rows found. Add a row, then draw or assign crops.');
 for(const [role,pages] of Object.entries(d.pages))for(const p of pages)for(const reason of p.notes)notes.push(roles[role]+' p'+p.page+' · '+reason);
 if(notes.length)$('warnings').textContent=notes.slice(0,5).join('   /   ')+(notes.length>5?' … Inspect pages for more.':'');
 if(filter==='loose')for(const g of pool){
  const card=make('div','','fragment');
  card.append(make('strong',roles[g.role]+' · '+(g.label||'No label')),tile(g,1),btn('Assign or adjust',()=>editor(g)));$('pool').append(card)
 }
 document.querySelector('.scroll').hidden=filter==='loose';
 let needs=0;
 for(const r of d.rows){
  const gs=d.regions.filter(g=>g.row===r.id);
  const problem=r.maximum===null||r.recheck||gs.some(g=>g.review.length&&!g.checked)||columns.some(k=>!gs.some(g=>g.role===k));
  if(problem)needs++;
  if(filter==='loose'||filter==='review'&&!problem)continue;
  const tr=make('tr'),first=make('td');
  first.append(btn(r.label,()=>rowEditor(r)),make('p','Edit row','muted'));
  if(problem)first.append(make('div','Check','notice'));
  if(r.comment)first.append(make('small',r.comment));
  tr.append(first);
  for(const role of columns){
   const td=make('td'),pieces=gs.filter(g=>g.role===role);
   for(const g of pieces)td.append(tile(g,pieces.length));
   if(!pieces.length)td.append(make('p','No match yet','muted'));
   td.append(btn('+ Crop',()=>editor(null,role,r.id,pieces.at(-1)?.page||1),'mini'));tr.append(td)
  }
  if(pair){
   first.append(make('small','Max '+(r.maximum??'—')));
   $('rows').append(tr);continue
  }
  const mark=make('td'),input=make('input');input.type='number';input.step='.01';input.min='0';
  input.max=r.maximum??100000;input.value=r.score??'';input.placeholder='—';input.setAttribute('aria-label','Marks for '+r.label);
  input.onkeydown=e=>{if(e.key==='Enter')input.blur()};
  input.onchange=()=>{
    if(!input.checkValidity()){error('Use a valid score within the maximum.');input.value=r.score??'';return}
    r.score=input.value===''?null:Number(input.value);r.recheck=false;subtotal();persist();
    mark.querySelector('.notice')?.remove()
  };
  mark.append(input,make('small','Out of '+(r.maximum??'—')));
  if(r.recheck){const b=btn('Recheck mark',()=>{r.recheck=false;change()},'notice');mark.append(b)}
  if(r.maximum>0&&columns.every(k=>gs.some(g=>g.role===k)))mark.append(btn('AI details',()=>advice(r,gs),'aiBtn'));
  mark.className='grade';
  const badge=make('div','','result');badge.id='result-'+r.id;mark.append(badge);
  tr.append(mark);$('rows').append(tr)
 }
 paintTasks();
 $('review').textContent='Needs review ('+needs+')';
 subtotal()
}
for(const key of ['all','loose','review'])$(key).onclick=()=>{filter=key;render()};
$('images').onclick=async()=>{await pending;if(!unsaved)location.href='/api/jobs/'+job+'/screenshots.zip'};
$('export').onclick=async()=>{await pending;if(!unsaved)location.href='/api/jobs/'+job+'/marks.csv'};
$('pages').onclick=()=>editor(null,d.pages.s.length?'s':'q',null,1);
$('new').onclick=()=>rowEditor(null);
$('cancel').onclick=()=>$('metadata').close();
function rowEditor(row){
 $('label').value=row?.label??'';$('cap').value=row?.maximum??'';$('comment').value=row?.comment??'';$('drop').hidden=!row;
 $('drop').onclick=()=>{
 if(!confirm('Remove the row and its mark? The screenshots will become unassigned.'))return;
 for(const g of d.regions)if(g.row===row.id)g.row=null;
 d.rows=d.rows.filter(r=>r!==row);$('metadata').close();change()
 };
 $('rowform').onsubmit=e=>{
 e.preventDefault();const label=$('label').value.trim(),maximum=$('cap').value===''?null:Number($('cap').value);
 if(!label||d.rows.some(r=>r!==row&&r.label===label)){error('Choose a unique question label.');return}
 if(row&&maximum!==null&&row.score>maximum){error('Clear or revise the existing mark first.');return}
 const r=row||{id:uid(),score:null,recheck:false};
 if(!row||r.label!==label){
   let key=label.toUpperCase().replace(/^Q\.?\s*(?=\d)/,'').replace(/[.(]/g,'/').replace(/[)]/g,'').replaceAll(' ','');
   const parts=key.split('/').filter(Boolean);
   if(/^\d+$/.test(parts[0]))parts.unshift('MAIN');
   if(parts.length===1)parts.unshift('MAIN');
   r.key=parts.shift()+'/'+parts.join('/').toLowerCase()
 }
 Object.assign(r,{label,maximum,comment:$('comment').value});
 if(!row)d.rows.push(r);
 $('metadata').close();filter='all';change()
 };
 $('metadata').showModal()
}
let current,rect,zoom,drag,before;
const canvas=$('overlay'),ctx=canvas.getContext('2d');
function visibleRegions(){
 return d.regions.filter(g=>g.role===$('role').value&&g.page===Number($('page').value))
}
function draw(){
 const w=canvas.width,h=canvas.height,scale=w/(canvas.clientWidth||700);
 ctx.clearRect(0,0,w,h);
 function paint(r,active,text){
 const [a,b,c,f]=r,x=a*w,y=b*h;
 ctx.lineWidth=2*scale;ctx.strokeStyle=active?'#00775b':'#c68110';ctx.fillStyle=active?'#00835c16':'#d6982412';
 ctx.fillRect(x,y,(c-a)*w,(f-b)*h);ctx.strokeRect(x,y,(c-a)*w,(f-b)*h);
 ctx.fillStyle=ctx.strokeStyle;
 if(active)for(const i of [a,c])for(const j of [b,f])ctx.fillRect(i*w-5*scale,j*h-5*scale,10*scale,10*scale);
 if(text){ctx.font='bold '+Math.round(scale*13)+'px sans-serif';ctx.fillText(text,x+2*scale,Math.max(14*scale,y-4*scale))}
 }
 if($('showall').checked)for(const g of visibleRegions())if(g!==current)paint(g.rect,false,d.rows.find(r=>r.id===g.row)?.label||'?');
 if(rect)paint(rect,true,'');
 if(current?.edges&&rect&&String(rect)===String(current.rect)){
  ctx.strokeStyle='#ad3e0c';ctx.lineWidth=2*scale;
  for(const pts of Object.values(current.edges)){
   ctx.beginPath();for(const [x,y] of pts)ctx.lineTo(x*w,y*h);ctx.stroke()
  }
 }
}
function syncPage(){
 const role=$('role').value,n=Number($('page').value),page=d.pages[role][n-1];
 $('prev').disabled=n<=1;$('next').disabled=n>=d.pages[role].length;
 $('source').onload=()=>{canvas.width=$('source').naturalWidth;canvas.height=$('source').naturalHeight;draw()};
 $('source').src='/api/jobs/'+job+'/page/'+role+'/'+n;
 $('copy').hidden=$('delete').hidden=!current;
 $('hint').textContent='Drag a new box or move a green corner. Drag inside to move. Save copy to share a diagram or split a crop.';
 if(current?.edges)$('hint').textContent='Orange line shows the automatic cut. Resize or redraw the box to switch to a rectangle. Check the whole answer before saving.';
 $('evidence').textContent=[...page.notes,...(current?.review||[]),current?.read?'Read as '+current.read:''].filter(Boolean).join(' · ');
 $('fragments').replaceChildren(make('small','Select an existing crop on this page'),make('br'));
 for(const g of visibleRegions())$('fragments').append(btn(d.rows.find(r=>r.id===g.row)?.label||'Unassigned',()=>editor(g)));
 draw()
}
function editor(g,role='s',row=null,page=1){
 current=g;rect=g?[...g.rect]:null;drag=null;
 $('role').value=g?.role??role;
 $('page').replaceChildren();
 for(const p of d.pages[$('role').value])$('page').add(new Option('Page '+p.page,p.page));
 $('page').value=g?.page??page;
 $('assign').replaceChildren(new Option('Unassigned',''));
 for(const r of d.rows)$('assign').add(new Option(r.label,r.id));
 $('assign').value=g?.row??row??'';
 if(!$('edit').open){$('edit').showModal();setZoom(100)}
 syncPage()
}
function setZoom(z){zoom=Math.min(350,Math.max(40,z));$('paper').style.width=zoom+'%';draw()}
$('fit').onclick=()=>setZoom(100);$('minus').onclick=()=>setZoom(zoom-25);$('plus').onclick=()=>setZoom(zoom+25);
$('role').onchange=()=>editor(null,$('role').value,$('assign').value,1);
$('page').onchange=()=>editor(null,$('role').value,$('assign').value,+$('page').value);
$('next').onclick=()=>{$('page').selectedIndex++;$('page').onchange()};
$('prev').onclick=()=>{$('page').selectedIndex--;$('page').onchange()};
$('showall').onchange=draw;$('close').onclick=()=>$('edit').close();
$('undo').onclick=()=>{rect=current?[...current.rect]:null;draw()};
$('full').onclick=()=>{rect=[0,0,1,1];draw()};
$('original').onclick=()=>window.open($('source').src+'?original=true','_blank','noopener');
function point(e){const a=canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-a.left)/a.width)),Math.max(0,Math.min(1,(e.clientY-a.top)/a.height))]}
canvas.onpointerdown=e=>{
 canvas.setPointerCapture(e.pointerId);const [x,y]=point(e);before=rect&&[...rect];drag={x,y};
 if(rect){
 const [a,b,c,f]=rect;
 for(const u of [a,c])for(const v of [b,f])if(Math.abs(x-u)*canvas.clientWidth<14&&Math.abs(y-v)*canvas.clientHeight<14){
  drag={x:u===a?c:a,y:v===b?f:b};return
 }
 if(x>a&&x<c&&y>b&&y<f&&!e.shiftKey)drag.move=true
 }
};
canvas.onpointermove=e=>{
 if(!drag)return;const [x,y]=point(e);
 if(drag.move){
 const [a,b,c,f]=before,dx=Math.max(-a,Math.min(1-c,x-drag.x)),dy=Math.max(-b,Math.min(1-f,y-drag.y));
 rect=[a+dx,b+dy,c+dx,f+dy]
 }else rect=[Math.min(drag.x,x),Math.min(drag.y,y),Math.max(drag.x,x),Math.max(drag.y,y)];
 draw()
};
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null};
function apply(copy){
 if(!rect||rect[2]-rect[0]<=.001||rect[3]-rect[1]<=.001){error('Draw a box on the page first.');return}
 const row=$('assign').value||null;
 if(current&&!copy)dirty(current.row);
 const entry=current&&!copy?current:{id:uid(),review:[],read:''};
 if(entry.edges&&(String(entry.rect)!==String(rect)||entry.role!==$('role').value||entry.page!==+$('page').value))delete entry.edges;
 Object.assign(entry,{role:$('role').value,page:+$('page').value,row,rect:[...rect],checked:true});
 if(!current||copy)d.regions.push(entry);
 dirty(row);$('edit').close();if(row)filter='all';change()
}
$('apply').onclick=()=>apply(false);$('copy').onclick=()=>apply(true);
$('delete').onclick=()=>{
 if(!current||!confirm('Remove this crop? The full PDF page will remain available.'))return;
 dirty(current.row);d.regions=d.regions.filter(g=>g!==current);$('edit').close();change()
};


let selectedRow=null,asking=false;
function advice(row,gs){
 selectedRow=row;
 $('adviceTitle').textContent='Question '+row.label+' · '+row.maximum+(row.maximum===1?' mark available':' marks available');
 $('comparison').replaceChildren();
 for(const kind of ['q','k','s']){
  const block=make('div');block.append(make('strong',roles[kind]));
  for(const g of gs.filter(g=>g.role===kind)){
   const img=make('img');img.src=cropUrl(g);img.alt=roles[kind]+' page '+g.page;
   if(g.instruction)block.append(make('p',g.instruction));
   block.append(img)
  }
  $('comparison').append(block)
 }
 const flags=gs.filter(g=>!g.checked).flatMap(g=>g.review);
 $('concerns').hidden=!flags.length;
 $('concerns').textContent='Check before requesting a mark · '+[...new Set(flags)].join(' · ');
 $('verified').value='';$('criteria').value='';$('opinion').replaceChildren();
 if(asking)$('opinion').textContent='Finishing a previous request. Please wait.';
 const task=tasks.find(t=>t.id===job&&t.rid===row.id);
 if(task?.result)showResult(task.result);
 $('advice').showModal()
}
$('adviceClose').onclick=()=>$('advice').close();
$('advice').onclose=()=>{selectedRow=null;rowRequest=null};
$('ask').onclick=async()=>{
 if(asking||!selectedRow)return;
 if(activeTask){$('opinion').textContent='Pause the queue and wait for the current row to finish.';return}
 const row=selectedRow,epoch=session,subject=$('subject').value,note=$('criteria').value,verified=$('verified').value.trim();
 const output=$('opinion');
 const stamp=Symbol();rowRequest=stamp;
 asking=true;
 for(const k of ['ask','subject','criteria','verified'])$(k).disabled=true;
 output.textContent='Reading the handwriting, then checking the key locally. This may take several minutes. Closing this window lets the current task finish in the background.';
 try{
  await pending;
  if(unsaved||epoch!==session)throw Error('Save the evaluation before requesting advice.');
  const response=await api('/'+job+'/suggest/'+row.id,'POST',{revision:d.revision,subject,note,verified});
  const task=tasks.find(t=>t.id===job&&t.rid===row.id);
  if(task&&epoch===session){task.result=response;task.state='done';paintTasks()}
  if(rowRequest!==stamp||row!==selectedRow||epoch!==session)return;
  output.replaceChildren(make('strong',response.score===null?'Teacher review needed':'Suggested mark  '+response.score+' / '+row.maximum));
  for(const [title,value] of [[verified?'Teacher transcription':'AI reading of handwriting',response.reading],['Key requirement',response.expected],['Reason',response.reason]]){
   if(value)output.append(make('small',title),make('div',value))
  }
  if(!verified&&response.reading&&response.reading.length<=1200)output.append(btn('Edit this reading',()=>{
    $('verified').value=response.reading;$('verified').focus();output.textContent='Correct the text and request a new suggestion.'
  }))
 }catch(e){if(selectedRow===row&&rowRequest===stamp)output.textContent=e.message}
 finally{if(selectedRow&&rowRequest!==stamp)output.textContent='Ready for a new request.';asking=false;for(const k of ['ask','subject','criteria','verified'])$(k).disabled=false}
};
let rowRequest=null;
for(const k of ['subject','criteria','verified'])$(k).oninput=()=>$('opinion').replaceChildren();


