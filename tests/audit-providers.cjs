'use strict';
// Testes offline. Execute node --test tests/audit-providers.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {profileStore}=require('../sync/engine/profiles.cjs');
const {serialize,readFile,prepareImport,importBatch}=require('../sync/source/backups.cjs');
const {logger}=require('../sync/engine/logger.cjs');
const {synchronize,supportsOwnEngine}=require('../sync/engine/runner.cjs');
const {isSupportedProvider}=require('../sync/providers.cjs');
const {parseXbel}=require('../sync/engine/tree.cjs');
const {decode}=require('../sync/engine/crypto.cjs');
const {createHash}=require('node:crypto');
const {GoogleDriveClient}=require('../sync/engine/google-drive.cjs');
const clone=structuredClone;
const types=['git','google-drive','s3','webdav','dropbox','nextcloud-bookmarks','nextcloud-folders','linkwarden','karakeep'];
const active=types.slice(0,2),retired=types.slice(2);
const profiles=types.map(type=>({type,url:'https://test.invalid/repo.git',label:'Teste '+type,bookmark_file:'bookmarks.xbel',localRoot:'7',
  username:'secret-login',password:'secret-pass',passphrase:'secret-phrase',refreshToken:'secret-refresh',unknown:'secret-unknown',
  enabled:true,syncIntervalEnabled:true,syncOnStartupEnabled:true}));
const accounts='superSync:accounts', locked='superSync:accountsLocked',password='senha temporária fictícia';
function memory(initial={}){
  const data=clone(initial);
  const io={async get(key){return {[key]:clone(data[key])}},async set(patch){Object.assign(data,clone(patch))},
    async remove(keys){for(const key of keys)delete data[key]}};
  return {data,io,store:profileStore(io)};
}
for(const record of profiles){
  const {type}=record,allowed=active.includes(type);
  test(type+' • '+(allowed?'CRUD de perfil':'leitura e remoção local de legado, criação bloqueada'),async()=>{
    const f=memory({[accounts]:JSON.stringify(allowed?{}:{old:record}),external:'keep'});
    assert.equal(isSupportedProvider(type),allowed);
    assert.equal(supportsOwnEngine(record),allowed);
    let id='old';
    if(allowed) {
      id=await f.store.create(record);
      await f.store.patch(id,{label:'Nome atualizado'});
      assert.equal((await profileStore(f.io).read())[id].label,'Nome atualizado');
    }else{
      assert.throws(()=>f.store.create(record),/SyncProviderDisabled/);
      assert.deepEqual((await profileStore(f.io).read()).old,record);
      let reads=0;
      await assert.rejects(synchronize({profile:record,client:{async read(){reads++}}}),{code:'SyncUnsupportedProvider'});
      assert.equal(reads,0);
    }
    const keys=['cache','mappings','continuation'].map(k=>'superSync:bookmarks['+id+'].'+k).concat('superSync:engine['+id+']');
    for(const key of keys)f.data[key]={value:'simulado'};
    await f.store.remove(id);
    assert.deepEqual(await f.store.read(),{});
    assert.ok(keys.every(k=>!(k in f.data)));
    assert.equal(f.data.external,'keep');
  });
  test(type+' • exportação pública sem credenciais e controle da importação',async()=>{
    const bytes=await serialize([record]);
    assert.doesNotMatch(Buffer.from(bytes).toString(),/secret-/);
    const list=await readFile(new Blob([bytes]));
    const f=memory();
    const run=()=>importBatch(list,async d=>({id:await f.store.create(d)}),async()=>{});
    if(allowed){
      const result=await run();
      assert.equal(result.retry,null);
      const imported=(await f.store.read())[result.ids[0]];
      assert.equal(imported.type,type);
      assert.equal(imported.password,'');
      assert.equal(imported.localRoot,null);
      for(const flag of ['enabled','syncIntervalEnabled','syncOnStartupEnabled']) assert.equal(imported[flag],false);
    }else{
      await assert.rejects(run,/SyncProviderDisabled/);
      assert.deepEqual(await f.store.read(),{});
    }
  });
}
test('Envelope protegido dos nove perfis preserva somente segredos portáveis permitidos',async()=>{
  const file=await serialize(profiles,password),unlock=await readFile(new Blob([file]));
  assert.doesNotMatch(Buffer.from(file).toString(),/secret-/);
  const records=await unlock(password);
  assert.equal(records.length,9);
  for(const record of records){
    assert.equal(record.refreshToken,undefined);
    assert.equal(record.unknown,undefined);
    assert.equal(record.password,active.includes(record.type)?'secret-pass':undefined);
    assert.equal(record.username,record.type==='git'?'secret-login':undefined);
  }
  assert.throws(()=>prepareImport(records),/SyncProviderDisabled/);
  assert.equal(prepareImport(records.slice(0,2)).length,2);
});
test('Lote misto com legado ao final não grava perfis parcialmente',async()=>{
  let writes=0;
  for(const old of profiles.slice(2))await assert.rejects(importBatch([...profiles.slice(0,2),old],async()=>{writes++},async()=>{}),/SyncProviderDisabled/);
  assert.equal(writes,0);
});
test('Backup protegido rejeita alterações no IV, salt e conteúdo',async()=>{
  const data=JSON.parse(Buffer.from(await serialize(profiles.slice(0,2),password)));
  for(const field of ['iv','salt','ciphertext']){
    const bytes=Buffer.from(data[field],'base64');
    bytes[0]^=1;
    const unlock=await readFile(new Blob([JSON.stringify({...data,[field]:bytes.toString('base64')})]));
    await assert.rejects(unlock(password));
  }
});
test('Backup rejeita senhas curtas e arquivos grandes antes da importação',async()=>{
  for(const pass of ['',' '.repeat(16),'a'.repeat(11),'a'.repeat(257)])await assert.rejects(serialize(profiles,pass),/InvalidBackup/);
  let reads=0;
  await assert.rejects(readFile({size:1048577,text:()=>{reads++}}),/InvalidBackup/);
  assert.equal(reads,0);
});
test('Bloqueio de perfis impede criar, atualizar, remover ou importar',async()=>{
  const initial={[accounts]:JSON.stringify({old:profiles[0]}),[locked]:'locked'};
  const {store,data}=memory(initial);
  await assert.rejects(store.create(profiles[0]),/SyncProfilesLocked/);
  await assert.rejects(store.patch('old',{enabled:true}),/SyncProfilesLocked/);
  await assert.rejects(store.remove('old'),/SyncProfilesLocked/);
  const result=await importBatch(profiles.slice(0,2),async d=>({id:await store.create(d)}),async()=>{});
  assert.equal(result.ids.length,0);
  assert.deepEqual(initial,data);
});
test('Fila continua após falha e preserva 50 alterações concorrentes na mesma instância',async()=>{
  const f=memory();
  const id=await f.store.create(profiles[0]);
  const save=f.io.set;
  f.io.set=async p=>{f.io.set=save;throw Error('storage unavailable')};
  await assert.rejects(f.store.patch(id,{label:'falhou'}));
  await Promise.all(Array.from({length:50},(_,i)=>f.store.patch(id,{['field'+i]:i})));
  const data=(await f.store.read())[id];
  assert.equal(data.label,profiles[0].label);
  for(let i=0;i<50;i++)assert.equal(data['field'+i],i);
});
test('Falha na limpeza do perfil não deve deixar histórico local sem dono',async()=>{
  const f=memory(),id=await f.store.create(profiles[0]),engine='superSync:engine['+id+']';
  f.data[engine]={backups:[{local:'synthetic'}]};
  f.io.remove=async()=>{throw Error('storage unavailable')};
  await assert.rejects(f.store.remove(id));
  const records=await f.store.read();
  assert.ok(records[id]||!f.data[engine],'Perfil removido com histórico ainda armazenado');
});
test('Repetir a importação após confirmação perdida não deve duplicar perfil',async()=>{
  const f=memory();
  let lost=true;
  const result=await importBatch(profiles.slice(0,2),async d=>{
    const id=await f.store.create(d);
    if(lost){lost=false;throw Error('resposta perdida após persistir')}
    return {id};
  },async()=>{});
  const retried=await result.retry();
  assert.equal(retried.ids.length,2);
  assert.equal(Object.keys(await f.store.read()).length,2);
});
test('Histórico limita mil linhas, preserva ordem e retoma escrita após indisponibilidade',async()=>{
  const key='superSync:logs', f=memory({[key]:Array.from({length:999},(_,i)=>'line'+i)});
  const previous=global.chrome;
  try{
    global.chrome={storage:{local:f.io}};
    const save=f.io.set;
    f.io.set=async data=>{f.io.set=save;throw Error('storage unavailable')};
    await logger.log('discard');
    await Promise.all(Array.from({length:10},(_,i)=>logger.log('evt'+i)));
    const lines=await logger.getLogs();
    assert.equal(lines.length,1000);
    assert.equal(lines[0],'line9');
    for(let i=0;i<10;i++)assert.ok(lines[990+i].endsWith('evt'+i));
    assert.ok(logger.anonymizeLogs(lines).every(v=>v==='[redacted]'));
  }finally{global.chrome=previous}
});
// A rede é substituída na dependência do Git e no fetch do Drive.
// Duas instâncias do motor leem e alteram o mesmo arquivo simulado.
function gitServer(t,profile){
  const req=require('node:module').createRequire(require.resolve('../sync/engine/git.js'));
  const git=req('isomorphic-git'),{createGitClient}=req('./git.js');
  const objects=new Map();
  let head=null;
  const put=value=>{const id=String(objects.size+1).padStart(40,'0');objects.set(id,value);return id};
  const api={
    init:()=>{},addRemote:()=>{},listServerRefs:()=>head?[{ref:'refs/heads/main',oid:head}]:[],
    fetch:()=>({fetchHead:head}),readTree:({oid})=>({tree:objects.get(objects.get(oid).tree)}),
    readBlob:({oid})=>({blob:objects.get(oid)}),writeTree:({tree})=>put(tree),writeBlob:({blob})=>put(blob),
    commit:({tree,parent})=>put({tree,parent}),push:({ref,onPrePush})=>{
      onPrePush({remoteRef:{oid:head||'0'.repeat(40)}});head=ref;return {ok:true}
    }
  };
  for(const [key,fn] of Object.entries(api)) t.mock.method(git,key,async data=>fn(data));
  return ()=>createGitClient(profile,undefined,{permissions:{contains:async()=>true}},()=>({}));
}
function driveServer(profile){
  let file=null;
  const meta=()=>({id:'generated-id',name:'bookmarks.xbel',version:String(file.version),size:String(Buffer.byteLength(file.content)),
    md5Checksum:createHash('md5').update(file.content).digest('hex'),appProperties:file.props});
  const fetchImpl=async(url,init)=>{
    const method=init.method||'GET',etag='"v'+file?.version+'"';
    if(url.includes('oauth2.googleapis.com')) return Response.json({access_token:'fake-token'});
    if(url.includes('generateIds'))return Response.json({ids:['generated-id']});
    if(method==='POST'){
      if(file)return Response.json({}, {status:409});
      const boundary=init.headers['Content-Type'].split('boundary=')[1];
      const content=init.body.split('--'+boundary)[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/,'');
      file={version:1,content,props:{}};
      return Response.json(meta());
    }
    if(method==='PUT'||method==='PATCH'){
      if(init.headers['If-Match']!==etag)return Response.json({}, {status:412});
      if(method==='PUT')file.content=init.body;
      else file.props=Object.fromEntries(JSON.parse(init.body).properties.map(({key,value})=>[key,value]));
      file.version++;
      return Response.json(meta());
    }
    if(method!=='GET')throw Error('Unexpected method');
    if(url.includes('/drive/v2/files/'))return Response.json({...meta(),etag,fileSize:meta().size,
      properties:Object.entries(file.props).map(([key,value])=>({key,value,visibility:'PRIVATE'}))});
    if(url.includes('/files?'))return Response.json({files:file?[meta()]:[]});
    if(url.includes('alt=media'))return new Response(file.content);
    return Response.json(meta());
  };
  return ()=>new GoogleDriveClient({oauth:{googleClientId:'fake'},refreshToken:profile.refreshToken,fetchImpl});
}
for(const mode of ['git-xbel','git-html','google-drive-xbel','google-drive-xbel-criptografado']){
  test(mode+' • dois dispositivos criam, leem, alteram e removem favoritos sem excluir o arquivo',async t=>{
    const git=mode.startsWith('git'),html=mode.endsWith('html'),encrypted=mode.endsWith('criptografado');
    const profile={...profiles[git?0:1],password:git?'secret-pass':encrypted?'synthetic-encryption':'',branch:'main',
      bookmark_file:html?'bookmarks.html':'bookmarks.xbel',bookmark_file_type:html?'html':'xbel'};
    const server=git?gitServer(t,profile):driveServer(profile);
    const device=()=>{
      let state=null,id=100;
      const calls=[],list=[];
      const get=i=>list.find(v=>v.id===i);
      const bookmarks={
        getSubTree:async()=>[{id:'7',title:'Root',children:clone(list)}],
        create:async({index,title,url})=>{calls.push('create');const v={id:String(++id),title,url};list.splice(index,0,v);return clone(v)},
        update:async(i,details)=>{calls.push('update');Object.assign(get(i),details);return clone(get(i))},
        move:async(i,{index})=>{calls.push('move');list.splice(index,0,list.splice(list.indexOf(get(i)),1)[0]);return clone(get(i))},
        remove:async i=>{calls.push('remove');assert.ok(get(i));list.splice(list.indexOf(get(i)),1)}
      };
      const run=()=>synchronize({id:'p',profile,bookmarks,oauth:{googleClientId:'fake'},client:server(),
        storage:{load:async()=>clone(state),save:async(_,v)=>{state=clone(v)}}});
      return {run,list,calls,get state(){return state}};
    };
    const a=device(),b=device();
    a.list.push({id:'1',title:'Manter',url:'https://example.test/a'},{id:'2',title:'Livro',url:'https://example.test/b'});
    await a.run();await b.run();
    assert.deepEqual(b.list.map(v=>v.title),['Manter','Livro']);
    b.list[1].title='Atualizado';b.list[1].url='https://example.test/c';
    await b.run();await a.run();
    assert.equal(a.list[1].title,'Atualizado');assert.equal(a.list[1].url,'https://example.test/c');
    a.list.splice(1,1);await a.run();await b.run();
    assert.deepEqual(b.list.map(v=>v.title),['Manter']);
    assert.deepEqual(a.calls,['update']);assert.deepEqual(b.calls,['create','create','remove']);
    const client=server(),remote=await client.read(profile.bookmark_file);
    assert.equal(remote.exists,true);
    if(encrypted)assert.doesNotMatch(remote.content,/Manter|example\.test/);
    const plain=encrypted?await decode(remote.content,profile.password,profile.bookmark_file):remote.content;
    assert.deepEqual((client.parse||parseXbel)(plain).children.map(x=>x.title),['Manter']);
    assert.equal(a.state.backups.length,2);assert.equal(b.state.backups.length,2);
    assert.equal(a.state.journal,null);assert.equal(b.state.journal,null);
    assert.doesNotMatch(JSON.stringify([a.state,b.state]),/secret-refresh|secret-pass|synthetic-encryption/);
  });
}
