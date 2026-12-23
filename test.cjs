const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const fn=require('../api/mail.js')
process.env.RESEND_API_KEY='fake'
const password=process.env.ARCANYX_OWNER_KEY=randomUUID()
const id=randomUUID()
let posts=[]
global.fetch=async(url,options)=>{
 if(options.method==='POST'){
  assert.equal(url,'https://api.resend.com/emails')
  posts.push(options)
  return Response.json({id})
 }
 const incoming=url.includes('/receiving')
 const msg={id,subject:'Test',text:'Hello',created_at:new Date().toISOString(),from:incoming?'a@example.com':'ARCANYX <lex@arcanyx.vxra.de>',to:[incoming?'lex@arcanyx.vxra.de':'a@example.com'],last_event:'delivered'}
 if(url.endsWith(id))return Response.json(msg)
 return Response.json({data:[msg,{...msg,from:'other@example.com',to:['other@example.com'],subject:'Private'}]})
}
async function api(body,status=200){
 let out,code=200
 await fn({method:'POST',headers:{'x-arcanyx':'1'},body},{setHeader(){},status(n){code=n;return this},json(v){out=v}})
 assert.equal(code,status,JSON.stringify(out))
 return out
}
async function test(){
 const login={action:'login',alias:'LEX@arcanyx.vxra.de',password}
 await api({...login,password:'wrong'},403)
 for(const alias of ['a@else.net','a..a','a--abc','','test\nBcc:spam'])await api({...login,alias},400)
 assert.equal((await api({...login,alias:'lex'})).address,'lex@arcanyx.vxra.de')
 await api({...login,alias:'lex@other.vxra.de'},400)
 const {token,address}=await api(login)
 assert.equal(address,'lex@arcanyx.vxra.de')
 const other=await api({...login,alias:'other'})
 const payload={action:'send',to:'a@example.com',subject:'Hello',text:'Test',nonce:randomUUID(),token,from:'other@example.com'}
 await api({...payload,token:null},401)
 await api({...payload,token:token.replace('lex','other')},401)
 await api({...payload,to:'a@example.com,b@example.com'},400)
 await api({...payload,subject:'test\nBcc: a@test.org'},400)
 assert.equal(posts.length,0)
 await api(payload);await api(payload)
 assert.equal(posts[0].headers['Idempotency-Key'],posts[1].headers['Idempotency-Key'])
 const message=JSON.parse(posts[0].body)
 assert.equal(message.from,'ARCANYX <lex@arcanyx.vxra.de>')
 assert.equal(message.reply_to,address)
 for(const folder of ['inbox','sent']){
 const list=await api({action:'list',folder,token})
 assert.equal(list.length,1);assert.equal(list[0].subject,'Test')
 assert.equal((await api({action:'read',folder,id,token})).body,'Hello')
 await api({action:'read',folder,id,token:other.token},404)
 }
 console.log('OK · authentication, aliases, sender, routing, retries, isolation')
}
test().catch(e=>{console.error(e);process.exitCode=1})
