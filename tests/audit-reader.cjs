const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('vm'),fs=require('fs'),path=require('path'),ts=require('typescript');
const src=path.resolve(__dirname,'../newtab/src/plugins/widgets/bookmarkMap/githubRepository.ts');
function fixture(){
 let result=()=>Response.json({tree:[]}),gets=0,puts=0;const calls=[],cache=new Map(),api={};
 const c={exports:api, URL, require:id=>require('../newtab/node_modules/'+id),fetch:async(url,opt)=>{calls.push({url,opt});return result()},caches:{open:async()=>({keys:async()=>Array.from(cache.keys()),delete:async k=>cache.delete(k),put:async(k,v)=>{puts++;cache.set(k,v)},match:async k=>{gets++;return cache.get(k)?.clone()}})}};
 for (const file of [src,path.join(path.dirname(src),'renderChapter.ts')])
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{esModuleInterop:true,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,c,{filename:file});
 const run=(token='',sha='',signal=new AbortController().signal)=>api.github('example/book',token,sha,signal);
 return {api,run,calls,cache,set:fn=>result=fn,stats:()=>[gets,puts]};
}
test('Consulta privada não grava, nem relê cache público',async()=>{const f=fixture();await f.run('ficticio');f.set(()=>{throw Error('offline')});await assert.rejects(f.run('ficticio'));assert.deepEqual(f.stats(),[0,0]);assert.equal(f.calls[0].opt.redirect,'error');assert.equal(f.calls[0].opt.credentials,'omit');assert.equal(f.calls[0].opt.cache,'no-store')});
test('Consulta pública preserva leitura offline',async()=>{const f=fixture();await f.run();f.set(()=>{throw Error('offline')});assert.equal((await f.run()).offline,true);assert.deepEqual(f.stats(),[2,1])});
for(let status of [401,403,404,429,500,503])test('HTTP '+status+' não sobrescreve cache',async()=>{const f=fixture();await f.run();f.set(()=>new Response(null,{status}));await assert.rejects(f.run());assert.deepEqual(f.stats(),[2,1])});
test('Cancelamento prévio impede acesso',async()=>{const f=fixture();await assert.rejects(f.run('','',AbortSignal.abort()));assert.equal(f.calls.length,0)});
test('Revisão malformada é recusada antes de enviar',async()=>{const f=fixture();await assert.rejects(f.run('','abc'));assert.equal(f.calls.length,0)});
test('JSON incompleto não substitui última árvore válida offline',async()=>{const f=fixture();await f.run();f.set(()=>new Response('{'));await assert.rejects((await f.run()).response.json());f.set(()=>{throw Error('offline')});assert.deepEqual(await (await f.run()).response.json(),{tree:[]})});
test('Markdown trata HTML como texto, imagem só traz caminho e notas numeradas funcionam',()=>{const {api}=fixture();const html=api.renderChapter('<b>leitura</b>\n\n![arte](a.png)\n\nTexto[^1]\n\n[^1]: explicação');assert.match(html,/&lt;b&gt;/);assert.match(html,/data-file="a.png"/);assert.doesNotMatch(html,/ src=/);assert.match(html,/footnote-ref/)});
test('Ordem natural e contagens para 10000 capítulos',()=>{const {api}=fixture();let files=Array.from({length:10000},(_,i)=>({type:'blob',path:'Parte/'+(10000-i)+'.md'}));let t=performance.now();let list=api.chapters(files),s=api.repositoryTree('example/book',list);console.log('10000 capítulos ms',Math.round(performance.now()-t));assert.equal(list[1].path,'Parte/2.md');assert.equal(s.linkCounts.get('repo/Parte'),10000);assert.equal(s.nodes.size,10002)});
test('Origem externa não é confundida com arquivo interno',()=>{const {api}=fixture();assert.equal(api.relative('p/a.md','https://example.org/a.md'),'');assert.equal(api.relative('p/a.md','b%20c.md'),'p/b c.md')});
test('Consultas com Unicode, acentos e espaços nos 12 provedores',()=>{const {navigate,destinations}=require('./helpers/load-ts.cjs')('newtab/src/plugins/local/search.ts', {}, {tlds:require('../newtab/node_modules/tlds')});for(let [key,,endpoint] of destinations)for(let q of ['あ & 你好','café + ação','100% & #01']){let url=navigate(q,key);assert.equal(url,'https://'+endpoint+encodeURIComponent(q))}});

test('revalida árvore com ETag e reaproveita SHA público sem consultar a rede',async()=>{
  const f=fixture(), sha='1'.repeat(40);
  f.set(()=>Response.json({tree:[]},{headers:{ETag:'"v1"'}}));
  await f.run();
  f.set(()=>new Response(null,{status:304}));
  assert.deepEqual(await (await f.run()).response.json(),{tree:[]});
  assert.equal(f.calls.at(-1).opt.headers['If-None-Match'],'"v1"');
  f.set(()=>new Response('text'));
  await f.run('',sha);
  assert.equal(await (await f.run('',sha)).response.text(),'text');
  assert.equal(f.calls.length,3);
  await f.run('private',sha);
  assert.equal(f.calls.length,4);
});
test('cache público descarta arquivos grandes e elimina as entradas mais antigas',async()=>{
  const f=fixture();
  for(let i=0;i<96;i++)f.cache.set(String(i),new Response('old'));
  await f.run();
  assert.equal(f.cache.size,96);assert.equal(f.cache.has('0'),false);
  f.set(()=>new Response(new Uint8Array(2097153)));
  await f.run('','2'.repeat(40));
  assert.equal(f.stats()[1],1);
});
test('Tab inicia parágrafo na prosa, preservando quebras internas e código',()=>{
  const {api}=fixture();
  const html=api.renderChapter('Título\\\nAutor\n\nLinha\ncontinua\n\t**Nova** fala\n\nFim\n\n```\na\n\tb\n```');
  assert.equal((html.match(/<p>/g)||[]).length,4);
  assert.match(html,/<p>Título<br>\nAutor<\/p>/);
  assert.match(html,/<p>Linha\ncontinua<\/p>\s*<p><strong>Nova<\/strong> fala<\/p>/);
  assert.match(html,/<pre><code>a\n\tb/);
});
