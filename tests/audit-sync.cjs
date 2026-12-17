'use strict';
// Offline only. Run from the project root with node --test tests/audit-sync.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { GoogleDriveClient } = require('../sync/engine/google-drive.cjs');
const { parseXbel, serializeXbel, compareTrees } = require('../sync/engine/tree.cjs');
const { guard, identify, merge, changes } = require('../sync/engine/model.cjs');
const { encode, decode } = require('../sync/engine/crypto.cjs');
const { nextOperation, apply } = require('../sync/engine/local.cjs');
const tree = n => ({kind:'folder',id:'r',title:'',children:Array.from({length:n},(_,i)=>({kind:'bookmark',id:String(i+1),title:'Música 日本語 🎶 & "A" '+i,url:'https://example.test/?a='+i+'&b=1'}))});
const xml = serializeXbel(tree(3),3);
const name = 'audit.xbel';
const meta = {id:'f1',name,size:String(Buffer.byteLength(xml)),version:'5',md5Checksum:createHash('md5').update(xml).digest('hex')};
function fixture(opts={}) {
  const calls = [];
  const client = new GoogleDriveClient({
    oauth:{googleClientId:'fake-client'},refreshToken:'fake-refresh',
    fetchImpl: async (url, init) => {
      const u=new URL(url);
      calls.push({url:u,method:init.method||'GET',credentials:init.credentials,redirect:init.redirect});
      if (u.hostname==='oauth2.googleapis.com') return opts.auth?.() ?? Response.json({access_token:'fake-access'});
      if (u.searchParams.get('alt')==='media') return new Response(opts.content ?? xml);
      if (u.pathname.endsWith('/files')) return opts.list?.(u) ?? Response.json({files:[meta]});
      return Response.json(opts.metadata ?? meta);
    },
  });
  return {client,calls};
}
test('Drive lê duas páginas sem repetir OAuth, sem cookies ou redirecionamento',async()=>{
  const f=fixture({list:u=>Response.json(u.searchParams.has('pageToken')?{files:[meta]}:{files:[],nextPageToken:'p2'})});
  assert.equal((await f.client.read(name)).content,xml);
  assert.deepEqual(f.calls.map(v=>v.method),['POST','GET','GET','GET','GET']);
  assert.ok(f.calls.every(c=>c.credentials==='omit'&&c.redirect==='error'));
});
test('Drive detecta arquivo duplicado entre páginas antes de buscar o conteúdo',async()=>{
  const f=fixture({list:u=>Response.json({files:[meta],nextPageToken:'p2'})});
  await assert.rejects(f.client.read(name),{code:'SyncAmbiguousDriveFile'});
  assert.equal(f.calls.length,3);
});
test('Drive limita paginação sem fim a dez páginas',async()=>{
  const f=fixture({list:()=>Response.json({files:[],nextPageToken:'p2'})});
  await assert.rejects(f.client.read(name),{code:'SyncGoogleRequestFailed'});
  assert.equal(f.calls.length,11);
});
for(const [status,code] of [[400,'SyncGoogleAuthorizationRequired'],[401,'SyncGoogleAuthorizationRequired'],[403,'SyncGoogleAccessDenied'],[429,'SyncGoogleRateLimited'],[500,'SyncGoogleRequestFailed'],[503,'SyncGoogleRequestFailed']]){
  test('Drive OAuth '+status+' restringe diagnóstico e interrompe a operação',async()=>{
    const f=fixture({auth:()=>new Response('fake-sensitive-body',{status})});
    await assert.rejects(f.client.read(name),e=>{
      assert.equal(e.code,code);
      assert.equal(e.status,status);
      assert.equal(e.requestStage,'oauth');
      assert.doesNotMatch(e.message+JSON.stringify(e),/fake-/);
      return true;
    });
    assert.equal(f.calls.length,1);
  });
}
test('Drive distingue limite temporário de falta de permissão ao listar arquivos',async()=>{
  for(const [headers,code] of [[{'Retry-After':'30'},'SyncGoogleRateLimited'],[{},'SyncGoogleAccessDenied']]){
    const f=fixture({list:()=>new Response('fake-sensitive-body',{status:403,headers})});
    await assert.rejects(f.client.read(name),{code,status:403,requestStage:'list'});
    assert.deepEqual(f.calls.map(c=>c.method),['POST','GET']);
  }
});
test('Drive recusa JSON interrompido sem expor o corpo',async()=>{
  const f=fixture({list:()=>new Response('{"fake-body":')});
  await assert.rejects(f.client.read(name),{code:'SyncInvalidResponse'});
});
test('Drive devolve erro de domínio para JSON nulo de listagem',async()=>{
  const f=fixture({list:()=>Response.json(null)});
  await assert.rejects(f.client.read(name),{code:'SyncInvalidResponse'});
});
test('Drive recusa divergência entre o conteúdo baixado e o MD5 anunciado mesmo com tamanho igual',async()=>{
  const changed=xml.replace('Música','Lúsica');
  assert.notEqual(changed,xml);
  assert.equal(Buffer.byteLength(changed),Number(meta.size));
  const f=fixture({content:changed});
  await assert.rejects(f.client.read(name),e=>/^Sync/.test(e.code));
});
test('Drive recusa metadados retornados para outro identificador',async()=>{
  const f=fixture({metadata:{...meta,id:'f2'}});
  await assert.rejects(f.client.read(name),e=>/^Sync/.test(e.code));
});
test('Drive não libera a trava de outra instância',async()=>{
  const f=fixture({metadata:{...meta,etag:'rev1',properties:[{key:'superSyncOwner',value:'other',visibility:'PRIVATE'}]}});
  f.client.headers={Authorization:'Bearer fake'};
  f.client.lease={id:meta.id,owner:'mine'};
  await f.client.releaseLease();
  assert.deepEqual(f.calls.map(c=>c.method),['GET']);
  assert.equal(f.client.lease,null);
});
test('AES-GCM recusa senha incorreta, dado truncado e alteração acidental',async()=>{
  const a=await encode(xml,'fake'), b=await encode(xml,'fake');
  assert.notEqual(a,b);
  assert.equal(await decode(a,'fake',name),xml);
  const data=JSON.parse(a), bytes=Buffer.from(data.ciphertext,'base64');
  bytes[20]^=1;
  data.ciphertext=bytes.toString('base64');
  for (const [content,password] of [[a,'wrong'],[a.slice(0,-1),'fake'],[JSON.stringify(data),'fake']])
    await assert.rejects(decode(content,password,name),{code:'SyncDecryptionFailed'});
});
test('XBEL preserva 500 ocorrências, incluindo títulos Unicode e duplicatas',()=>{
  const t=tree(500);
  for (let i=1;i<500;i+=2) t.children[i]={...t.children[i-1],id:String(i+1)};
  const after=parseXbel(serializeXbel(t,500));
  assert.equal(compareTrees(t,after).common,500);
  assert.equal(changes(t,after).total,0);
  assert.equal(new Set(Object.values(identify(t,after).mapping)).size,500);
});
test('Mesclagem de 100 pares de edições independentes é idempotente',()=>{
  for (let i=0;i<100;i++){
    const base=tree(16), left=structuredClone(base), right=structuredClone(base);
    left.children[i%16].title+=' local';
    right.children[(i*7)%16].url+='&remote=1';
    const result=merge(base,left,right);
    assert.equal(result.children[i%16].title,left.children[i%16].title);
    assert.equal(result.children[(i*7)%16].url,right.children[(i*7)%16].url);
    assert.equal(changes(result,merge(result,result,result)).total,0);
  }
});
test('Limites de exclusão em pastas de 1, 5, 6, 20, 30 e 100 favoritos',()=>{
  for(const n of [1,5,6,20,30,100]) for(let removed=0;removed<=n;removed++){
    const run=()=>guard(tree(n),tree(n-removed));
    if(removed===n||removed>Math.max(5,n*.2)) assert.throws(run,{code:'SyncDeletionGuard'});
    else assert.doesNotThrow(run);
  }
});
function changeset(){
  const current=tree(1),target=tree(1),calls=[];
  target.children[0].title='Revisado';
  const journal={root:'r',expectedLocal:structuredClone(current),target,mapping:{'1':'1'}};
  const bookmarks={getSubTree:async()=>[structuredClone(current)],update:async(id,details)=>{calls.push(id);Object.assign(current.children[0],details)}};
  return {journal,bookmarks,calls,current,save:async()=>{}};
}
test('Falha ao persistir a intenção impede gravação no navegador',async()=>{
  const args=changeset();
  await assert.rejects(apply({...args,save:async()=>{throw Error('disk full')}}),/disk full/);
  assert.equal(args.calls.length,0);
});
test('Gravação realizada seguida de resposta perdida é retomada sem repetição',async()=>{
  const args=changeset(), update=args.bookmarks.update;
  args.bookmarks.update=async(...data)=>{await update(...data);throw Error('resposta perdida')};
  await assert.rejects(apply(args),{code:'SyncLocalWriteFailed'});
  args.bookmarks.update=update;
  await apply(args);
  assert.deepEqual(args.calls,['1']);
  assert.equal(args.journal.pending,null);
});
test('Cancelamento no início impede mutação local',async()=>{
  const args=changeset();
  await assert.rejects(apply({...args,signal:AbortSignal.abort()}),{code:'SyncCancelled'});
  assert.equal(args.calls.length,0);
});
test('Cancelamento durante validação assíncrona impede a próxima mutação',async()=>{
  const args=changeset(),controller=new AbortController();
  await assert.rejects(apply({...args,signal:controller.signal,validate:async()=>{await Promise.resolve();controller.abort()}}),{code:'SyncCancelled'});
  assert.equal(args.calls.length,0);
});
test('Custo de uma verificação local sem diferenças, raiz plana, mediana de 3',t=>{
  for(const n of [500,1000,2000,4000]){
    const current=tree(n),journal={target:current,mapping:Object.fromEntries(current.children.map(v=>[v.id,v.id]))};
    const times=[];
    for(let i=0;i<3;i++){
      const start=performance.now();
      assert.equal(nextOperation(journal,current),undefined);
      times.push(performance.now()-start);
    }
    t.diagnostic(n+' itens = '+times.sort((a,b)=>a-b)[1].toFixed(1)+' ms');
  }
});
test('Edição do mesmo título entre persistência do plano e alteração local não deve sumir',async()=>{
  const args=changeset();
  let changed=false;
  try {
    await apply({...args,save:async journal=>{
      if(!changed && journal.pending?.type==='update'){
        changed=true;
        args.current.children[0].title='Alteração feita no navegador';
      }
    }});
  } catch(e) { assert.ok(['SyncLocalTreeChanged','SyncRecoveryConflict'].includes(e.code)); }
  assert.equal(args.current.children[0].title,'Alteração feita no navegador');
});
test('Alteração em outro favorito durante o plano é detectada e preservada',async()=>{
  const args=changeset();
  await assert.rejects(apply({...args,save:async journal=>{
    if(journal.pending?.type==='update') args.current.children.push(tree(2).children[1]);
  }}),{code:'SyncRecoveryConflict'});
  assert.equal(args.current.children.length,2);
});
test('Preferências de abertura privada e ordem sobrevivem à exportação do mapa',()=>{
  const settings=require('../sync/engine/map-settings.cjs');
  const root=tree(2);
  root.orderMode='recursive';
  root.children[1].openPrivately=true;
  const after=settings.parse(settings.append(serializeXbel(root,2),root),parseXbel);
  assert.equal(after.orderMode,'recursive');
  assert.equal(after.children[1].openPrivately,true);
  assert.equal(after.children[0].openPrivately,undefined);
});
test('Configurações inconsistentes do mapa não substituem as preferências do usuário',()=>{
  const settings=require('../sync/engine/map-settings.cjs');
  for(const entries of [[['1',true,null],['1',false,null]],[['1',true,'recursive']],[['8',true,null]],[['1','true',null]],[['$root',false,'other']]])
    assert.throws(()=>settings.parse(xml+'\n<!-- SuperExtensao bookmark-map v1 '+JSON.stringify(entries)+' -->\n',parseXbel),{code:'SyncInvalidFile'});
});
test('Guias privadas, guia de reserva e fixadas ignoradas não entram no inventário',async()=>{
  const {createTabResource}=require('../sync/engine/tabs.cjs');
  const spare='chrome-extension://synthetic/spare-tab.html';
  const list=[{incognito:true,windowId:2},{pendingUrl:spare+'?test=x'},{url:spare+'#init'}, {pinned:true},{}].map((tab,id)=>({
    id,index:id,windowId:1,groupId:-1,url:'https://example.test/'+id,...tab
  }));
  const api={runtime:{getURL:()=>spare},tabs:{query:async()=>list},tabGroups:{query:async()=>[]}};
  const drive=createTabResource(api,{ignorePinnedTabs:true});
  const [session]=await drive.getSubTree();
  assert.equal(session.children.length,1);
  assert.deepEqual(session.children[0].children.map(t=>t.id),['4']);
});
test('Drive recusa permissão ausente e respostas OAuth ambíguas antes de realizar a troca',async()=>{
  const {authorizeDrive}=require('../sync/engine/authorize.cjs');
  let calls=0,events=0;
  const redirect='https://isolated.chromiumapp.org/';
  for(const extra of [null,'&state=second','&code=other','&error=denied']){
    const api={permissions:{contains:(_,cb)=>cb(extra!==null)},storage:{local:{get:async()=>({'superSync:oauthClients':{googleClientId:'fake'}})}},
      identity:{getRedirectURL:()=>redirect,launchWebAuthFlow:({url},cb)=>{
        events++;
        const params=new URL(url).searchParams;
        assert.equal(params.get('scope'),'https://www.googleapis.com/auth/drive.file');
        cb(redirect+'?code=fake&state='+params.get('state')+extra);
      }}};
    await assert.rejects(authorizeDrive(api,async()=>{calls++;throw Error('request')}),/LabelLoginFlowError/);
  }
  assert.equal(calls,0);assert.equal(events,3);
});
test('Registros anonimizados removem rótulo, endereço remoto e detalhes da resposta',()=>{
  const {logger}=require('../sync/engine/logger.cjs');
  assert.deepEqual(logger.anonymizeLogs(['Super Sync conta-fictícia: SyncGoogleRequestFailed HTTP 503 https://example.test/','mensagem privada']),['SyncGoogleRequestFailed HTTP 503','[redacted]']);
});
