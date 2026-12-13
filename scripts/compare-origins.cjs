const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { unzipSync, strFromU8 } = require('../vpn/node_modules/fflate');
const files = execFileSync('git', ['ls-files','-co','--exclude-standard'], {encoding:'utf8'}).trim().split(/\r?\n/);
const eligible = path => /\.(?:[cm]?[jt]sx?|vue|s[ac]ss|css|html|json)$/.test(path)
  && !/(^|\/)(tests?|__tests__|fixtures|node_modules|dist|coverage|vendor|scripts)\/|package(-lock)?\.json$|\.(spec|test|min)\./.test(path);
const generated = /^(newtab\/(main\.|polyfills)|sync\/js\/|vpn\/(js\/|interface\.js)|i18n\.js|popup-panels\.css)/;
const width = 48;
if (process.argv.length < 3) throw Error('Provide ZIP archives for source comparison');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const asset = name => /\.(svg|png|jpg|jpeg|gif|webp|woff2?|ttf)$/i.test(name);
const hashes = new Map();
function tokens(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/^\s*\/\/.*$/gm,' ').match(/[\p{L}\d_$]+|[^\s'"`;,]/gu) || [];
}
function phrases(source) {
  return source.match(/[^"'`<>\n]{16,}/g)?.map(s=>s.trim()).filter(s=>/^(?:[\p{L}’.,!?-]+\s+){3,}[\p{L}’.,!? -]+$/u.test(s)) || [];
}
const index = new Map(), strings = new Map();
let count = 0;
for(const file of files.filter(f=>fs.existsSync(f)&&!generated.test(f)&&(asset(f)||eligible(f)))) {
  const bytes = fs.readFileSync(file);
  hashes.set(digest(bytes),file);
  if(asset(file)) continue;
  const source = bytes.toString('utf8');
  count++;
  for(const s of phrases(source)) strings.set(s,file);
  const parts = tokens(source);
  for(let i=0;i<=parts.length-width;i++) {
    const key = parts.slice(i,i+width).join(' ');
    if(!index.has(key)) index.set(key,new Set());
    index.get(key).add(file);
  }
}
console.log(count,'local files');
for(const archive of process.argv.slice(2)) {
  const sources = unzipSync(fs.readFileSync(archive), {filter:f=>(eligible(f.name)||asset(f.name))&&f.originalSize<1000000});
  console.log(archive, Object.keys(sources).length,'reference files');
  const hits = new Map(), matches = new Set();
  for(const [name,bytes] of Object.entries(sources)) {
    const duplicate = hashes.get(digest(bytes));
    if(duplicate) console.log('IDENTICAL',duplicate,name);
    if(asset(name)) continue;
    const source = strFromU8(bytes);
    for(const s of phrases(source)) if(strings.has(s)) matches.add(strings.get(s)+' | '+s);
    if(name.endsWith('.json')) continue;
    const parts = tokens(source);
    for(let i=0;i<=parts.length-width;i++) {
      const key = parts.slice(i,i+width).join(' ');
      for(const file of index.get(key)||[]) {
        const id = file+' | '+name.split('/').slice(-2).join('/');
        if(!hits.has(id)) hits.set(id,{count:0,example:key.slice(0,115)});
        hits.get(id).count++;
      }
    }
  }
  for(const [id,v] of hits) console.log('CODE',id,v.count,v.example);
  for(const entry of matches) console.log('TEXT',entry);
}
