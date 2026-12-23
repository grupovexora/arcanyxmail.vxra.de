const {createHmac,timingSafeEqual}=require('node:crypto')
const domain='@arcanyx.vxra.de'
const email=/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
function extract(value){
 const str=String(value||'').trim()
 return (str.match(/^[^<>]*<([^<>]+)>$/)?.[1]||str).trim()
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const fail=(n,error)=>res.status(n).json({error})
 if(req.method!=='POST'||req.headers['x-arcanyx']!=='1')return fail(400,'Solicitud incorrecta.')
 const key=process.env.RESEND_API_KEY?.trim(), secret=process.env.ARCANYX_OWNER_KEY?.trim()
 if(!key||!secret||secret.length<32||secret===key)return fail(503,'Configura RESEND_API_KEY y ARCANYX_OWNER_KEY (mínimo 32 caracteres) en Vercel.')
 const {action,token,password,alias,id,folder,to,subject,text,nonce}=req.body||{}
 const sign=s=>createHmac('sha256',secret).update('arcanyx/v1.1/'+s).digest('hex')
 const equal=(x,y)=>timingSafeEqual(Buffer.from(sign('compare/'+x)),Buffer.from(sign('compare/'+y)))
 const valid=s=>/^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/.test(s)&&!s.includes('..')&&!s.includes('--')&&!/^[a-f0-9]{14}$/.test(s)
 if(action==='login'){
  if(typeof password!=='string'||!equal(password,secret))return fail(403,'Clave de propietario incorrecta.')
  const name=String(alias||'').trim().toLowerCase().replace(/@arcanyx\.vxra\.de$/,'')
  if(!valid(name))return fail(400,'Usa 1–32 letras, números o . _ - interiores. Se reservan los formatos automáticos de VeXora.')
  const expires=Date.now()+3600000, payload=name+'|'+expires
  return res.json({address:name+domain,expires,token:payload+'|'+sign(payload)})
 }
 const [name,end,mac]=String(token||'').split('|')
 if(!valid(name)||!(Number(end)>Date.now())||!equal(mac,sign(name+'|'+end)))return fail(401,'Sesión vencida. Vuelve a abrir tu alias.')
 const address=name+domain,sent=folder==='sent'
 const detail=action==='read',sending=action==='send'
 if(!['read','list','send'].includes(action)||detail&&!uuid.test(String(id)))return fail(400,'Operación inválida.')
 const headers={Authorization:'Bearer '+key,'User-Agent':'ArcanyxMail/1.1'}
 const options={headers,cache:'no-store'}
 if(sending){
  if(typeof to!=='string'||to.length>254||!email.test(to)||typeof subject!=='string'||!subject.trim()||subject.length>180||/[\x00-\x1f\x7f]/.test(subject)||typeof text!=='string'||!text.trim()||text.length>30000||typeof nonce!=='string'||!uuid.test(nonce))return fail(400,'Revisa destinatario, asunto y mensaje.')
  headers['Content-Type']='application/json'
  headers['Idempotency-Key']='arc11/'+name+'/'+nonce
  options.method='POST'
  options.body=JSON.stringify({from:'ARCANYX <'+address+'>',reply_to:address,to:[to],subject:subject.trim(),text})
 }
 const call=async path=>fetch('https://api.resend.com/emails'+path,{...options,signal:AbortSignal.timeout(10000)})
 const matches=m=>sent?extract(m.from).toLowerCase()===address:[m.to].flat().some(v=>extract(v).toLowerCase()===address)
 const meta=m=>({id:m.id,subject:m.subject||'(Sin asunto)',peer:sent?[m.to].flat().join(', '):m.from,date:m.created_at,status:sent?m.last_event:null})
 try{
  const path=sending?'':(sent?'':'/receiving')+(detail?'/'+id:'?'+new URLSearchParams(sent?{limit:50}:{limit:50,to:address}))
  let r=await call(path)
  if(!r.ok){
   const code=r.status
   const reason=code===429?'Límite de Resend. Espera un minuto.':code===409?'Conflicto de envío. Comprueba Enviados antes de repetir.':code===403||code===401?'Revisa los permisos de la clave y la verificación del dominio en Resend.':code===422?'Resend rechazó los datos. Revisa el destinatario y el dominio.':'Revisa los registros de Resend.'
   return fail(502,'Resend HTTP '+code+' · '+reason)
  }
  const data=await r.json()
  if(sending)return data.id?res.json({id:data.id}):fail(502,'Sin confirmación. Revisa Enviados.')
  if(detail){
   if(!matches(data))return fail(404,'Mensaje no disponible en este alias.')
   const body=data.text?.trim()||data.html?.slice(0,200000).replace(/<[^>]{0,2000}>/g,' ').replace(/\s+/g,' ')||'Sin texto disponible.'
   return res.json({...meta(data),body:body.slice(0,60000),reply:extract(data.from)})
  }
  let list=data.data.filter(matches)
  if(!sent&&!list.length){
   await new Promise(resolve=>setTimeout(resolve,600))
   r=await call('/receiving?limit=50')
   if(!r.ok)return fail(502,'Consulta secundaria fallida. HTTP '+r.status)
   list=(await r.json()).data.filter(matches)
  }
  return res.json(list.map(meta))
 }catch{return fail(502,sending?'Envío sin confirmar. Comprueba Enviados antes de reintentar.':'No se pudo consultar Resend.')}
}
