const $=id=>document.getElementById(id), put=(id,value)=>$(id).textContent=value
let session,folder='inbox',items=[],current,seq=0,sending=false,nonce
const fields=['to','subject','message']
function save(){
 try{sessionStorage.setItem('arc11-mail',JSON.stringify({session,nonce,values:fields.map(k=>$(k).value)}))}
 catch{put('status','El navegador no permite conservar esta sesión al recargar.')}
}
function logout(){
 if(sending)return
 session=null;current=null;seq++;items=[];folder='inbox'
 try{sessionStorage.removeItem('arc11-mail')}catch{}
 $('reader').close();$('writer').close();$('draft').reset();$('login').reset()
 for(const id of ['rows','status','success','address','peer','body','title','from','problem'])put(id,'')
 $('search').value='';$('panel').hidden=$('exit').hidden=true;$('access').hidden=false
}
async function api(action,extra={}){
 const start=session
 const r=await fetch('/api/mail',{method:'POST',headers:{'Content-Type':'application/json','X-Arcanyx':'1'},body:JSON.stringify({action,token:session?.token,...extra})})
 if(session!==start)throw Error('La sesión cambió.')
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('No se pudo acceder a la función de Vercel.')
 const data=await r.json()
 if(r.status===401){sending=false;logout();put('error',data.error)}
 if(!r.ok)throw Error(data.error)
 return data
}
function start(){
 $('access').hidden=true;$('panel').hidden=$('exit').hidden=false
 put('address',session.address);put('from','De ARCANYX <'+session.address+'>')
 save();tick();load('inbox')
}
$('login').onsubmit=async e=>{
 e.preventDefault();$('enter').disabled=true;put('error','')
 try{
 session=await api('login',{alias:$('alias').value,password:$('pass').value})
 nonce=crypto.randomUUID();start()
 }catch(err){put('error',err.message)}
 finally{$('pass').value='';$('enter').disabled=false}
}
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(session.address);put('success','Dirección copiada.')}catch{prompt('Copia la dirección',session.address)}}
$('exit').onclick=()=>{if(!fields.some(k=>$(k).value)||confirm('Se eliminará el borrador de esta pestaña. ¿Cerrar sesión?'))logout()}
function tick(){
 if(!session)return
 const seconds=Math.ceil((session.expires-Date.now())/1000)
 if(seconds<=0&&!sending){logout();put('error','La sesión venció. Abre tu alias otra vez.');return}
 put('expiry','Sesión · '+Math.max(0,Math.ceil(seconds/60))+' min')
}
function date(raw){
 const d=new Date(String(raw).replace(/^(\d{4}-\d\d-\d\d) /,'$1T').replace(/([+-]\d\d)$/,'$1:00'))
 return isNaN(d)?'':d.toLocaleString('es-GT',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
}
function render(){
 const q=$('search').value.toLowerCase().trim(),list=items.filter(m=>(m.subject+' '+m.peer).toLowerCase().includes(q))
 $('rows').replaceChildren()
 if(!list.length){
 const p=document.createElement('p');p.id='empty';p.textContent=q?'Sin coincidencias.':'No hay mensajes en la lista consultada.';$('rows').append(p)
 }
 for(const m of list){
 const b=document.createElement('button'),s=document.createElement('span'),peer=document.createElement('small'),time=document.createElement('time')
 b.className='row';s.textContent=m.subject;peer.textContent=m.peer;s.append(peer);time.textContent=date(m.date)
 if(m.status){
 const st=document.createElement('small');st.textContent=({delivered:'Entregado',sent:'Enviado',bounced:'Rebotado',failed:'Fallido',opened:'Abierto',queued:'En cola',delivery_delayed:'Retrasado'})[m.status]||m.status;time.append(st)
 }
 b.append(s,time);b.onclick=async()=>{
 const active=session,view=folder;b.disabled=true
 try{
 const data=await api('read',{folder:view,id:m.id})
 if(active!==session||view!==folder||$('writer').open)return
 current=data;put('direction',view==='sent'?'ENVIADO':'RECIBIDO');put('title',data.subject);put('peer',data.peer+' · '+date(data.date));put('body',data.body)
 $('reply').hidden=view==='sent';$('reader').showModal()
 }catch(e){put('status',e.message)}finally{b.disabled=false}
 }
 $('rows').append(b)
 }
}
async function load(view){
 if(!session)return
 const n=++seq
 if(view!==folder){items=[];put('rows','');$('search').value=''}
 folder=view;put('sync','Consultando…');put('status','')
 for(const f of ['sent','inbox'])$(f).setAttribute('aria-pressed',String(folder===f))
 try{
 const data=await api('list',{folder})
 if(n!==seq)return
 items=data;render();put('sync',items.length+' mensajes · '+new Date().toLocaleTimeString('es-GT'))
 }catch(e){if(n===seq){put('status',e.message);put('sync','No se pudo actualizar.')}}
}
$('search').oninput=render
for(const f of ['sent','inbox'])$(f).onclick=()=>load(f)
$('refresh').onclick=()=>load(folder)
$('back').onclick=()=>$('reader').close()
function edit(){nonce=crypto.randomUUID();save()}
$('draft').oninput=edit
$('compose').onclick=()=>{put('problem','');$('writer').showModal()}
$('reply').onclick=()=>{
 if(fields.some(k=>$(k).value)&&!confirm('¿Reemplazar el borrador actual?'))return
 $('draft').reset();$('to').value=current.reply;$('subject').value=('Re: '+current.subject.replace(/^Re:\s*/i,'')).slice(0,180)
 edit();$('reader').close();$('compose').click();$('message').focus()
}
$('close').onclick=()=>{save();$('writer').close()}
$('discard').onclick=()=>{if(confirm('¿Descartar el borrador?')){$('draft').reset();edit();$('writer').close()}}
$('writer').oncancel=e=>{if(sending)e.preventDefault()}
$('draft').onsubmit=async e=>{
 e.preventDefault();if(sending||!session)return
 const to=$('to').value.trim(),subject=$('subject').value.trim(),text=$('message').value
 if(!subject||!text.trim()){put('problem','Completa el asunto y el mensaje.');return}
 if(!confirm('¿Enviar de '+session.address+' a '+to+'?'))return
 sending=true;put('problem','');put('send','Enviando…')
 const controls=[...$('draft').elements];controls.forEach(el=>el.disabled=true)
 try{
 const data=await api('send',{to,subject,text,nonce})
 $('draft').reset();edit();$('writer').close();put('success','Resend aceptó el mensaje para '+to+'. Verifica el estado en Enviados.');$('search').value='';load('sent')
 }catch(err){put('problem',err.message+' Si hay dudas, revisa Enviados antes de repetir.')}
 finally{controls.forEach(el=>el.disabled=false);sending=false;put('send','Enviar →')}
}
try{
 const val=JSON.parse(sessionStorage.getItem('arc11-mail'))
 if(val?.session?.expires>Date.now()){session=val.session;nonce=val.nonce;fields.forEach((k,i)=>$(k).value=val.values[i]);start()}
 else sessionStorage.removeItem('arc11-mail')
}catch{}
setInterval(tick,1000)
setInterval(()=>{if(session&&!document.hidden&&!$('writer').open&&!$('reader').open)load(folder)},30000)
