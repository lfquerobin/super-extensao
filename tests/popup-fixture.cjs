const fs=require('node:fs'),path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'..');
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
async function fixture(initial={},options={}) {
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const file=options.settings?'options.html':'popup.html';
  const dom=new JSDOM(fs.readFileSync(path.join(root,file),'utf8'),{url:'https://extension.test/'+file+(options.route||''),runScripts:'outside-only',virtualConsole:vc});
  const w=dom.window,local={excludedSites:['cookie.example'],...initial},sync={'tabliss/config/locale':'pt-BR',...options.sync},listeners=[];
  const area=(state,name)=>({
    async get(keys) {const result=Array.isArray(keys)?Object.fromEntries(keys.filter(k=>k in state).map(k=>[k,state[k]])):{...keys,...Object.fromEntries(Object.keys(keys||state).filter(k=>k in state).map(k=>[k,state[k]]))};await options.get?.(keys,name);return result;},
    async set(values) {await options.set?.(values,name);values=JSON.parse(JSON.stringify(values));const changes={};for(const [k,v] of Object.entries(values)){changes[k]={newValue:v,oldValue:state[k]};state[k]=v;}for(const fn of listeners)fn(changes,name);}
  });
  const requests=[];
  w.chrome={storage:{local:area(local,'local'),sync:area(sync,'sync'),onChanged:{addListener:fn=>listeners.push(fn),removeListener:fn=>{const i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1);}}},
    runtime:{sendMessage:async payload=>{
      requests.push(payload);
      if (payload.action==='setCleanupNotifications') await w.chrome.storage.local.set({cleanupNotifications:payload.value});
      return {ok:true,cleared:true};
    }},
    permissions:{request:async()=>true},bookmarks:{getTree:async()=>[{id:'0',title:'',children:[{id:'1',title:'Sites',children:[{url:'https://cookie.example/path'},{url:'https://new.example'}]}]}]}};
  options.configureChrome?.(w.chrome);
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.confirm=()=>true;
  w.eval(['ui.js','preferences.js','i18n.js','rules.js','ui/bookmark-preview.js','ui/domain-list.js','ui/async-state.js','ui/autosave.js','ui/modal.js','ui/confirmation.js','ui/domain-editor.js','ui/bookmark-importer.js','navigation-rules.js','popup.js','src/popup/tools-popup.js',...(options.settings?['options.js']:[])].map(file=>fs.readFileSync(path.join(root,file),'utf8')).join('\n;\n'));
  const style=w.document.createElement('style');style.textContent=fs.readFileSync(path.join(root,'popup.css'),'utf8').replace(/@import[^;]+;/g,'');w.document.head.append(style);
  await new Promise(resolve=>setImmediate(resolve));
  return {w,sync,d:w.document,local,requests,errors,close:()=>w.close()};
}
module.exports={fixture,tick};
