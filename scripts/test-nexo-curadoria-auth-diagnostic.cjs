const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')
const source = fs.readFileSync('pocketbase/hooks/com_propostas_operacao.js', 'utf8')
const begin = "routerAdd('GET', '/backend/v1/nexo/curadoria/diagnostico-autenticacao',"
const origin = 'https://backend-isolado-pmais-43b9c--preview.goskip.app'
const ts = '1797240000'
const nonce = 'ab'.repeat(24)
const url = 'https://agents.pmaisservicos.com.br/preview/nexo-hermes'
const values = [url, 'test-key', 'test-transport', 'test-policy', 'nexo-curadoria-automatico']
const names = ['PREVIEW_GATEWAY_URL','AUTOMATIC_API_KEY','AUTOMATIC_HMAC_SECRET','AUTOMATIC_POLICY_SECRET','AUTOMATIC_AGENT_ID'].map(k=>'PMAIS_CURADORIA_'+k)
const hmac = (message, key) => crypto.createHmac('sha256',key).update(message).digest('hex')
const proof = hmac('pmais:nexo:curadoria:preview:config-match:v1.'+ts+'.'+nonce, JSON.stringify(values))
function run({auth='users', role='superadministrador', active=true, requestOrigin=origin, method='GET', now=Number(ts), timestamp=ts, tag=proof, secretValues=values}={}) {
 const idx=source.indexOf(begin)
 assert.notEqual(idx,-1,'a rota diagnóstica ainda não está registrada')
 const code=source.slice(idx, source.indexOf('\n  })',idx)+5)
 const gets=[]
 let handler
 const headers=new Map([['Origin',requestOrigin],['X-PMais-Probe-Timestamp',timestamp],['X-PMais-Probe-Nonce',nonce],['X-PMais-Probe-Proof',tag]])
 vm.runInNewContext(code,{routerAdd:(_m,_p,h)=>{handler=h},Date:{now:()=>now*1000},$security:{hs256:hmac,equal:(a,b)=>a===b},$secrets:{get:k=>{gets.push(k);return secretValues[names.indexOf(k)]}},$app:{findRecordById:(collection,id)=>collection==='users'?{id,getBool:()=>active,getString:()=> 'perfil-id'}:{getBool:()=>true,getString:()=>role}}})
 const response=handler({auth:auth?{id:'actor',collection:()=>({name:auth})}:null,request:{method,header:{get:k=>headers.get(k)||''}},response:{header:()=>({set:()=>{}})},json:(status,body)=>[status,JSON.parse(JSON.stringify(body))]})
 return {response,gets}
}
test('Preview executive can attest credential parity without revealing credentials',()=>{
 const r=run(); assert.deepEqual(r.response,[200,{ok:true,code:'PREVIEW_CONFIG_MATCH'}]);assert.deepEqual(r.gets,names)
})
test('auth, origin and freshness gates run before secret access',()=>{
 for(const c of [{auth:null},{auth:'other'},{role:'leitura-executiva'},{active:false},{requestOrigin:'https://comercial.pmaisservicos.com.br'},{timestamp:'1797239700'},{tag:'tampered'}]) {const r=run(c);assert.equal(r.response[1].ok,false);assert.deepEqual(r.gets,[])}
})
test('window closure and HEAD refuse before reading secrets',()=>{
 for(const c of [{method:'HEAD'},{now:1797336513,timestamp:'1797336513'}]) assert.deepEqual(run(c).gets,[])
})
test('transport whitespace mismatch is not normalized away',()=>{
 assert.equal(run({secretValues:values.map((x,i)=>i===2?x+' ':x)}).response[0],409)
 assert.equal(run({secretValues:values.map((x,i)=>i===0?x+'/':x)}).response[0],503)
})
test('unavailable and mismatched settings fail without exposing values',()=>{
 for(const v of [values.map((x,i)=>i===1?'':x),values.map((x,i)=>i===1?'other-value':x),values.map((x,i)=>i===0?'https://invalid.example':x)]) {const r=run({secretValues:v});assert.equal(r.response[1].ok,false);assert.deepEqual(Object.keys(r.response[1]).sort(),['code','ok'])}
})
