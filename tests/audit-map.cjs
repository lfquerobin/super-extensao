/* Node --test tests/audit-map.cjs. Simulação local dos favoritos do Chromium. */
const {test}=require('node:test'), assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.resolve(__dirname,'../newtab/src/plugins/widgets/bookmarkMap');
const code=new Map();
function load(file,mocks={},extra=''){
  const exports={};
  if(!code.has(file)) code.set(file,ts.transpileModule(fs.readFileSync(path.join(base,file),'utf8')+extra,
   {fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020}}).outputText);
  vm.runInNewContext(code.get(file),{exports,URL,navigator:{},console,require:id=>mocks[id]||{}});
  return exports;
}
const {mapLayout,wirePath,pointerCameraOffset,revealRange}=load('mapLayout.ts');
const folder=(id,children=[],title=id)=>({id,title,children});
const link=(id,title=id)=>({id,title,url:'https://map.invalid/'+id});
const ids=children=>Array.from(children,n=>n.id).join(',');
const prefix='superBookmarkMap/',order=prefix+'order/',privateKey=prefix+'private/',counter=prefix+'openCounts';
function fixture(children){
 const root=folder('0',[folder('1',children),folder('2')]);
 const map=new Map(),values={},actions=[],moves=[];
 function add(node,parent){if(parent) node.parentId=parent.id;map.set(node.id,node);for(const child of node.children||[]) add(child,node)}
 add(root);
 const local={get:async keys=>Object.fromEntries(keys.filter(k=>k in values).map(k=>[k,structuredClone(values[k])])),
   set:async v=>Object.assign(values,structuredClone(v)),remove:async k=>delete values[k]};
 const bookmarks={getTree:async()=>[structuredClone(root)],getChildren:async id=>structuredClone(map.get(id).children),
   move:async(id,{parentId,index})=>{
     const n=map.get(id),src=map.get(n.parentId).children,dst=map.get(parentId).children,old=src.indexOf(n);
     assert(old>=0);assert(index>=0&&index<=dst.length);
     if(src===dst&&index>old)index--;
     src.splice(old,1);dst.splice(index,0,n);n.parentId=parentId;moves.push(id);
   },update:async(id,patch)=>Object.assign(map.get(id),patch),
   create:async({parentId,index,title,url})=>{const p=map.get(parentId),n={id:'new',title,url};add(n,p);p.children.splice(index??p.children.length,0,n);return n}};
 const browser={bookmarks,storage:{local},tabs:{create:async o=>actions.push({tab:o})},windows:{create:async o=>actions.push({win:o})},extension:{isAllowedIncognitoAccess:async()=>true}};
 const app=load('browserBookmarks.ts',{'webextension-polyfill':{__esModule:true,default:browser}},'\nexport {readBookmarks,orderBookmarkView};');
 return {app,browser,values,local,actions,moves,map,bookmarks};
}
test('Mapa com 10 mil favoritos lê apenas metadados existentes enquanto aguarda a árvore',async()=>{
 const {app,local,values,bookmarks}=fixture([folder('a',Array.from({length:10000},(_,i)=>link('l'+i)))]);
 values[privateKey+'l9999']=true;
 values[order+'a']='recursive';
 values[counter]={l1:42};
 const get=local.get,tree=bookmarks.getTree,reads=[];
 local.getKeys=async()=>Object.keys(values);
 local.get=keys=>{reads.push([...keys]);return get(keys)};
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 bookmarks.getTree=()=>gate.then(tree);
 const pending=app.readBookmarks(true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads.length,1);
 release();
 const snapshot=await pending;
 assert.deepEqual(reads,[[privateKey+'l9999',order+'a']]);
 assert.equal(snapshot.linkCounts.get('a'),10000);
 assert.ok(snapshot.privateIds.has('l9999'));
 assert.equal(snapshot.orders.get('a'),'recursive');
 local.getKeys=async()=>{throw Error('unavailable')};
 assert.ok((await app.readBookmarks(true)).privateIds.has('l9999'));
});
const regular={...link('R'),isPrivate:false},privateLink={...link('P'),isPrivate:true};
test('Sem permissão para janela privada, o lote misto é interrompido antes de abrir abas',async()=>{
 const f=fixture([]);f.browser.extension.isAllowedIncognitoAccess=async()=>false;
 await assert.rejects(f.app.openBookmarkTabs([regular,privateLink]),e=>e instanceof f.app.PrivateAccessRequired);assert.equal(f.actions.length,0);
});
test('Falha na janela privada nunca abre o link em aba comum e só conta o sucesso',async()=>{
 const f=fixture([]);f.browser.windows.create=async()=>{throw Error('janela indisponível')};
 await assert.rejects(f.app.openBookmarkTabs([regular,privateLink]));assert.equal(f.actions.length,1);
 assert.equal(f.actions[0].tab.url,regular.url);assert.deepEqual(f.values[counter],{R:1});
});
test('Abertura privada não deixa histórico local de frequência',async()=>{
 const f=fixture([]);await f.app.openBookmark(privateLink.url,true,false,privateLink.id);
 assert.equal(f.actions[0].win.incognito,true);assert.equal(f.values[counter]?.P,undefined);
});
test('Lote privado não deixa contagem local de frequência',async()=>{
 const f=fixture([]);await f.app.openBookmarkTabs([regular,privateLink]);
 assert.equal(f.actions[1].win.incognito,true);assert.deepEqual(f.values[counter],{R:1});
});
test('Caminho da pasta privada atualiza após mover item para outra pasta e de volta',async()=>{
 const f=fixture([folder('a',[folder('c',[link('l')])]),folder('b')]);await f.app.setPrivate('a',true);
 for(const [to,expected] of [['a',true],['b',false],['a',true]]){
   await f.app.moveBookmark('c',{parentId:to});const data=await f.app.readBookmarks();
   assert.equal(f.app.pathTo(data,'l').some(id=>data.privateIds.has(id)),expected);
   assert.equal(data.linkCounts.get('0'),1);assert.equal(data.linkCounts.get(to),1);
 }
});
test('Destino circular, pasta permanente, item gerenciado e referência de outro nível são recusados',async()=>{
 const f=fixture([folder('a',[folder('b',[link('l')])]),{...link('m'),unmodifiable:'managed'},link('z')]);
 for(const [id,d] of [['a',{parentId:'b'}],['2',{parentId:'a'}],['m',{parentId:'b'}],['z',{parentId:'b',referenceId:'a'}]]) await f.app.moveBookmark(id,d);
 assert.equal(f.moves.length,0);
});
test('Arraste entre níveis desloca o mapa apenas na borda, acelerando até o limite',()=>{
 const {edgeSpeed}=load('useBookmarkDrag.ts');
 assert.equal(edgeSpeed(0,640),-680);
 assert.equal(edgeSpeed(640,640),680);
 assert.equal(edgeSpeed(320,640),0);
 assert.equal(edgeSpeed(640,640),-edgeSpeed(0,640));
 assert.equal(edgeSpeed(20,640),-edgeSpeed(620,640));
 assert.ok(edgeSpeed(5,640)<edgeSpeed(20,640));
 assert.equal(edgeSpeed(36,640),0);
 assert.equal(edgeSpeed(-1,640),0);
 assert.equal(edgeSpeed(641,640),0);
 assert.equal(edgeSpeed(2,48),0);
});
test('Mover para confere a origem e o destino novamente antes da escrita',async()=>{
 const f=fixture([folder('a',[link('l')]),folder('b')]);
 await assert.rejects(f.app.moveBookmark('l',{parentId:'b'},'other'),/destination changed/);
 await assert.rejects(f.app.moveBookmark('l',{parentId:'gone'},'a'),/destination changed/);
 assert.equal(f.moves.length,0);
 assert.equal(await f.app.moveBookmark('l',{parentId:'0'},'a'),true);
 assert.equal(f.map.get('l').parentId,'1');
 await assert.rejects(f.app.moveBookmark('l',{parentId:'b'},'a'),/destination changed/);
 assert.deepEqual(f.moves,['l']);
});
test('Arraste manual preserva ordem e quantidade em 112 combinações antes/depois',async()=>{
 for(let a=0;a<8;a++)for(let b=0;b<8;b++)if(a!==b)for(const side of ['before','after']){
   const list=Array.from('abcdefgh'),f=fixture(list.map(x=>link(x)));
   await f.app.moveBookmark(list[a],{parentId:'0',referenceId:list[b],side});
   const rest=list.filter(x=>x!==list[a]);rest.splice(rest.indexOf(list[b])+Number(side==='after'),0,list[a]);
   assert.equal(ids(f.map.get('1').children),rest.join(','));
 }
});
test('Ordem recursiva prioriza pastas, respeita herança e usa a posição correta ao inserir e renomear',async()=>{
 const f=fixture([folder('A',[link('z'),folder('group',[link('w'),link('a')]),link('b')])]);
 await f.app.setFolderOrder('A','recursive');assert.equal(ids(f.map.get('A').children),'group,b,z');
 assert.equal(ids(f.map.get('group').children),'a,w');await assert.rejects(f.app.setFolderOrder('group','manual'));
 await f.app.createBookmarkItem('group','f','https://map.invalid/new');assert.equal(ids(f.map.get('group').children),'a,new,w');
 await f.app.updateBookmark('w',{title:'b'});assert.equal(ids(f.map.get('group').children),'a,w,new');
});
test('Falha de persistência na ordenação recursiva restaura pai e filho',async()=>{
 const f=fixture([folder('A',[link('z'),folder('C',[link('g'),link('e')]),link('b')])]);
 f.local.set=async()=>{throw Error('quota')};await assert.rejects(f.app.setFolderOrder('A','recursive'),/quota/);
 assert.equal(ids(f.map.get('A').children),'z,C,b');assert.equal(ids(f.map.get('C').children),'g,e');
});
test('Falha de arraste para destino recursivo preserva ordem manual da origem',async()=>{
 const f=fixture([folder('source',[link('z'),link('a')]),folder('dest')]);
 f.values[order+'dest']='recursive';const move=f.bookmarks.move;
 f.bookmarks.move=async(id,d)=>{if(id==='source')throw Error('move denied');return move(id,d)};
 await assert.rejects(f.app.moveBookmark('source',{parentId:'dest'}),/move denied/);
 assert.equal(f.map.get('source').parentId,'1');assert.equal(ids(f.map.get('source').children),'z,a');
});
test('Falha de criação em destino automático preserva ordem nativa de itens anteriores',async()=>{
 const f=fixture([folder('dest',[link('z'),link('a')])]);f.values[order+'dest']='folder';
 f.bookmarks.create=async()=>{throw Error('no create')};await assert.rejects(f.app.createBookmarkItem('dest','b','https://map.invalid/b'),/no create/);
 assert.equal(ids(f.map.get('dest').children),'z,a');
});
test('Leitura incompleta por falha do armazenamento não autoriza movimentação',async()=>{
 const f=fixture([link('l'),folder('d')]);f.local.get=async()=>{throw Error('offline')};
 await assert.rejects(f.app.moveBookmark('l',{parentId:'d'}),/offline/);assert.equal(f.moves.length,0);
});
function searcher(counts={}){
 const {searchAddress}=fixture([]).app;
 const presentation=load('bookmarkPresentation.tsx',{'../../../locales/ui':{t:s=>s}});
 const search=load('BookmarkSearchPanel.tsx',{react:{useMemo:fn=>fn(),useEffect:fn=>fn(),useState:()=>[undefined,()=>{}]},'./browserBookmarks':{searchAddress,useOpenCounts:()=>counts},'./bookmarkPresentation':presentation});
 return search.useBookmarkSearchResults;
}
test('Domínio digitado abre por HTTPS e mantém a alternativa do Google',async()=>{
 const data=await fixture([link('a')]).app.readBookmarks();
 const search=searcher();
 const results=search(data,'rockstar.com',false);
 assert.equal(ids(results),'typed-address,google-search');
 assert.equal(results[0].address,'https://rockstar.com/');
 assert.equal(ids(search(data,'rockstar.com',true)),'google-search');
 assert.equal(ids(search(data,'map.invalid/a',false)),'a,google-search');
});
test('Busca interna normaliza acentos e usa múltiplos termos do título e da URL',async()=>{
 const data=await fixture([link('cascavel','Ação cultural'),link('xyz','Ação social')]).app.readBookmarks();
 const result=searcher()(data,'   ACAO   Cascavel ',false);assert.equal(ids(result),'cascavel,google-search');
});
test('Busca prioriza frequência, título exato e prefixo, sem duplicar a opção de pesquisa externa',async()=>{
 const data=await fixture([link('p','Rede pública'),link('q','Rede principal'),link('e','Rede'),link('f','Minha rede')]).app.readBookmarks();
 const search=searcher({f:100,q:2});assert.equal(ids(search(data,'rede',false)),'f,q,e,p,google-search');
 assert.equal(ids(search(data,'rede',true)),'google-search');assert.equal(search(data,'   ',false).length,0);
});
test('Geometria mantém cartões separados e finitos em 120 cenários variados',()=>{
 for(let i=0;i<120;i++){
   const folders=Array.from({length:1+i%11},(_,j)=>folder('f'+j,Array.from({length:(i*7+j*3)%65},(_,k)=>link(j+'-'+k))));
   const root=folder('r',folders),height=230+13*i;
   const scene=mapLayout(root,{width:320+17*i,height,centerY:height*.47},i*14,n=>n.id.length*30,new Set(folders.map(f=>f.id)),undefined,undefined,[folders[i%folders.length].id]);
   const groups=new Map();
   for(const p of scene.points){assert([p.x,p.y,p.width,p.height].every(Number.isFinite));if(!groups.has(p.x))groups.set(p.x,[]);groups.get(p.x).push(p)}
   for(const g of groups.values()){g.sort((a,b)=>a.y-b.y);for(let k=1;k<g.length;k++)assert(g[k].y-g[k-1].y>=29.999)}
   for(const wire of scene.wires)assert.doesNotMatch(wirePath(wire.parent,wire.children),/NaN|Infinity/);
 }
});
test('Câmera monotônica, centro neutro e cartões revelados sem saltos',()=>{
 for(const extent of [96,320,768,1920,3840]){const origin=extent*.38;let last=-Infinity;assert.equal(pointerCameraOffset(origin,extent,origin),0);
  for(let i=0;i<=extent;i++){const x=pointerCameraOffset(i,extent,origin);assert(x>=last);last=x}
  for(let i=-200;i<=200;i+=20){const p=revealRange(i,i+30,400,extent,40,10);assert(i>=p+16&&i+30<=p+extent-16);assert.equal(revealRange(i,i+30,p,extent,40,10),p)}
 }
});
test('Dez mil links preservam total, busca e pontos do mapa',async t=>{
 const f=fixture([folder('d',Array.from({length:10000},(_,i)=>link('b'+i,'Arquivo '+i)))]);
 const search=searcher();const t0=performance.now();const data=await f.app.readBookmarks();const t1=performance.now();
 const r=search(data,'arquivo',false);const t2=performance.now();
 const scene=mapLayout(data.nodes.get('d'),{width:1920,height:1080,centerY:540},100,()=>120,new Set());const t3=performance.now();
 assert.equal(r.length,10001);assert.equal(scene.points.length,10000);assert.equal(data.linkCounts.get('0'),10000);
 assert.equal(scene.pointsById.size,10000);
 for(const point of scene.points) assert.equal(scene.pointsById.get(point.node.id),point);
 t.diagnostic('10 mil em ms (amostra isolada), leitura '+(t1-t0).toFixed(1)+', índice e busca '+(t2-t1).toFixed(1)+', geometria '+(t3-t2).toFixed(1));
});
