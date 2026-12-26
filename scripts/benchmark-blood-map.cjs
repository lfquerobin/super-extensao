// Interleaved A/B timing using the real TypeScript dispatcher, identical inputs,
// deterministic data and a checksum. This is a CPU microbenchmark, not FPS.
const assert = require('node:assert/strict');
const path = require('node:path'),fs = require('node:fs');
const ts = require('typescript'), Module = require('node:module');
const source=path.resolve(__dirname,'../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts');
const compiled=ts.transpileModule(fs.readFileSync(source,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const m=new Module(source,module);m.filename=source;m._compile(compiled,source);const api=m.exports;
const moduleWasm=new WebAssembly.Module(fs.readFileSync(path.resolve(__dirname,'../newtab/blood-map.wasm')));
const root={id:'root',title:'root',children:Array.from({length:10000},(_,i)=>({id:String(i),url:'https://example.invalid/'+i,title:'Example '+i}))};
const wire=api.mapLayout(root,{width:1920,height:1080,centerY:540.25},100,()=>100,new Set()).wires[0];
const rows=wire.children;
const samples=Array.from({length:4096},(_,i)=>({
  pos:(i*79)%1920,extent:1920,origin:960.25,
  from:{x:510,y:200},pointer:{x:(i*73)%910,y:(i*29)%400},
  target:{nearX:580,farX:900,top:90,bottom:420},min:((i*157)%9990)*38+100,
}));
const retained=new Set([rows[12],rows[8888]]);
const empty=new Set();
const roundsByTask={camera:32,corridor:32,preview:1,scroll:8,column:8};
const tasks={
  camera:(p)=>api.pointerCameraOffset(p.pos,p.extent,p.origin),
  corridor:(p)=>Number(api.isInPointerCorridor(p.from,p.pointer,p.target,12)),
  preview:(p)=>Number(api.isInPreviewApproach(wire,p.from,p.pointer,12)),
  scroll:(p)=>api.columnWindow(rows,p.min,p.min+1000,empty).length,
  column:(p)=>{const r=api.columnWindow(rows,p.min,p.min+1000,retained);return r.length+r[0].y}
};
const median=values=>{
  const sorted=values.slice().sort((a,b)=>a-b);
  const mid=sorted.length>>1;
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
};
function run(mode,task,rounds){
  if(mode==='blood')api.installBloodMapGeometry(moduleWasm);else api.resetBloodMapGeometry();
  let sum=0;
  const start=performance.now();
  for(let k=0;k<rounds;k++)for(const p of samples)sum+=task(p);
  return {ms:performance.now()-start,sum};
}
const report={runtime:process.version,bytes:fs.statSync(path.resolve(__dirname,'../newtab/blood-map.wasm')).size,tasks:{}};
for(const [name,task] of Object.entries(tasks)){
  const rounds=roundsByTask[name];
  const expected=run('typescript',task,rounds).sum;
  assert.equal(run('blood',task,rounds).sum,expected);
  const time={typescript:[],blood:[]};
  for(let i=0;i<4;i++)for(const mode of ['typescript','blood','blood','typescript']){
    const r=run(mode,task,rounds); assert.equal(r.sum,expected);time[mode].push(r.ms);
  }
  report.tasks[name]=Object.fromEntries(Object.entries(time).map(([mode,values])=>[mode,+median(values).toFixed(3)]));
  report.tasks[name].callsPerSample=rounds*samples.length;
  report.tasks[name].samplesPerMode=time.blood.length;
  report.tasks[name].checksum=expected;
}
console.log(JSON.stringify(report,null,2));
