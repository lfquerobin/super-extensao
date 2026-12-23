const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const layout = path.resolve(__dirname, '../newtab/src/plugins/widgets/bookmarkMap/mapLayout.ts');
const load = () => require('./helpers/load-ts.cjs')(layout, {WebAssembly, console});
const modulePath = path.resolve(__dirname,'../newtab/blood-map.wasm');
const wasm = new WebAssembly.Module(fs.readFileSync(modulePath));
let seed = 314159;
const rand = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
test('Blood WASM is freestanding and matches camera and pointer corridors', () => {
  assert.equal(WebAssembly.Module.imports(wasm).length, 0);
  const js = load(), blood = load();
  blood.installBloodMapGeometry(wasm);
  let maxDelta = 0;
  for(let i=0;i<20000;i++){
    const extent = i%10===0 ? i%4 : 3+rand()*4000;
    const origin = (rand()-.2)*extent*1.4, pos = (rand()-.2)*extent*1.4;
    const ref = js.pointerCameraOffset(pos,extent,origin), actual = blood.pointerCameraOffset(pos,extent,origin);
    maxDelta = Math.max(maxDelta,Math.abs(ref-actual));
    assert.ok(Math.abs(ref-actual)<=1e-11*Math.max(1,Math.abs(ref)));
    const from={x:rand()*1000,y:rand()*800};
    const direction=i%2?1:-1, offset=rand()*100, span=rand()*200;
    const target={nearX:from.x+direction*offset,farX:from.x+direction*(offset+span),top:from.y-80,bottom:from.y+120};
    const ptr={x:from.x+direction*rand()*(offset+span+20),y:from.y+(rand()-.5)*300};
    const margin=rand()*20;
    if(i%5===0) {
      const progress=Math.min(1,Math.abs(ptr.x-from.x)/Math.abs(target.nearX-from.x));
      ptr.y=from.y+(target.top-from.y)*progress-margin; // boundary
    }
    assert.equal(blood.isInPointerCorridor(from,ptr,target,margin),js.isInPointerCorridor(from,ptr,target,margin));
  }
  // Degenerate input, IEEE signed zero and nonfinite values retain JS behavior.
  for(const args of [[0,0,0],[5,NaN,1],[Infinity,200,100],[100,200,100],[-0,200,0]]){
    assert.equal(blood.pointerCameraOffset(...args),js.pointerCameraOffset(...args));
  }
  blood.resetBloodMapGeometry();
  assert.equal(blood.pointerCameraOffset(3,100,50),js.pointerCameraOffset(3,100,50));
  console.log('Maximum absolute camera difference:',maxDelta);
});
test('Blood columns preserve inclusive clipping, retained interactive rows and object identity',()=>{
  const api=load();
  for(const count of [49,100,1000,10000]){
    const root={id:'r',title:'root',children:Array.from({length:count},(_,i)=>({id:String(i),title:String(i),url:'https://example.invalid/'+i}))};
    const rows=api.mapLayout(root,{width:1920,height:1080,centerY:530.65},100,()=>100,new Set()).wires[0].children;
    for(let i=0;i<250;i++){
      const min=i%5===0?rows[Math.floor(rand()*count)].y:rand()*count*38-900;
      const max=min+rand()*5000;
      const retained=new Set([rows[Math.floor(rand()*count)],rows[Math.floor(rand()*count)],{y:rows[0].y}]);
      api.resetBloodMapGeometry();
      const expected=api.columnWindow(rows,min,max,retained);
      api.installBloodMapGeometry(wasm);
      const actual=api.columnWindow(rows,min,max,retained);
      assert.equal(actual.length,expected.length);
      actual.forEach((p,j)=>assert.equal(p,expected[j]));
    }
    api.resetBloodMapGeometry();
  }
  assert.throws(()=>api.installBloodMapGeometry(new WebAssembly.Module(Uint8Array.of(0,97,115,109,1,0,0,0))),/Missing WASM export/);
});
