const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const load = require("./helpers/load-ts.cjs");
const root = path.resolve(__dirname,"..");
const mod = new WebAssembly.Module(fs.readFileSync(path.join(root,"newtab/blood-map.wasm")));
const moduleFile = name => path.join(root,"newtab/src/plugins/widgets/bookmarkMap",name+".ts");
const {createBloodSearch} = load(moduleFile("bloodBatch"), {WebAssembly});
const {inventory} = require("../sync/engine/blood-inventory.cjs");
const {compareTrees,visitInventory} = require("../sync/engine/tree.cjs");
test("Blood UTF-16 index matches includes, query refinements and reset", () => {
  const data = ["é a", "abc def", "東京 漫画", "💖 music", "x\ud800y", "emoji 💖", "a\t b", "abc", "", "a a b"];
  const rows = Array.from({length:5000},(_,i)=>data[i%data.length]+(i%5 ? " "+i : ""));
  const index = createBloodSearch(mod, rows);
  for (const query of ["a","ab","abc","abc d","abc def","b","💖","\ud83d","\ud800","東京","東京 漫","é","a b","a  b","-missing-", "a", "2", "2 3", "abc", "abc"]) {
    const expected = rows.flatMap((s,i)=>query.split(/\s+/).every(t=>s.includes(t))?[i]:[]);
    assert.deepEqual(Array.from(index.filter(query)),expected,query);
  }
  assert.throws(()=>index.filter("x".repeat(4097)),/length/);
  assert.throws(()=>createBloodSearch(mod, Array(100001).fill("x")),/large/);
});
test("Blood geometry batches preserve regular/irregular rows, wires, identity and retained controls",()=>{
  const api=load(moduleFile("mapLayout"),{WebAssembly,console});
  const link=(id)=>({id:String(id), title:String(id),url:"https://test.invalid/"+id});
  const roots=Array.from({length:8},(_,i)=>({id:"f"+i,title:"folder",children:Array.from({length:137+i},(_,j)=>link(i*1000+j))}));
  const scene=api.mapLayout({id:"root",title:"root",children:roots},{width:1000,height:800,centerY:400.25},100,()=>80,new Set(roots.map(r=>r.id)));
  const wires=scene.wires;
  const retained=new Set([wires[1].children[100],wires[3].children[10]]);
  for(let i=0;i<130;i++){
    const low=i%3===0?wires[1].children[i].y:i*39-500;
    const high=low+500;
    for(const subset of [wires,wires.slice(1,2),[...wires,{children:[...wires[1].children]}]]){
      api.installBloodMapGeometry(mod,"columns");
      const expected=api.columnWindows(subset,low,high,retained);
      api.installBloodMapGeometry(mod,"batch");
      const actual=api.columnWindows(subset,low,high,retained);
      assert.deepEqual(actual,expected);
      actual.forEach((col,j)=>col.forEach((point,k)=>assert.equal(point,expected[j][k])));
    }
  }
});
test("Blood inventory matches canonical tree comparison, including duplicate and nested keys",()=>{
  const leaf=(i)=>({kind:"bookmark",title:i%2?"A/B":"東京",url:"https://test.invalid/"+i%13});
  const folder=(title,children)=>({kind:"folder",title,children});
  for(const n of [0,1,100,1000,10000]){
    const left=folder("",[folder("a/b",Array.from({length:n},(_,i)=>leaf(i))),folder("a", [folder("b",[leaf(1)])])]);
    const right=folder("",[folder("a/b",Array.from({length:Math.ceil(n*.75)},(_,i)=>leaf(i+7))),folder("a", [folder("b",[leaf(2)])])]);
    const expected=compareTrees(left,right);
    assert.deepEqual(inventory(mod,left,right,visitInventory),expected);
    assert.deepEqual(compareTrees(left,right,mod),expected);
    assert.deepEqual(compareTrees(left,right,{}),expected);
  }
});
