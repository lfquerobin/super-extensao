// A synthetic chapter exercises the same parser and wheel handler as the reader.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '../newtab/src/plugins/widgets/bookmarkMap');
const compile = file => ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'), {
  compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}
}).outputText;
const renderer = {};
require('node:vm').runInNewContext(compile('renderChapter.ts'), {
  exports:renderer,require:require('node:module').createRequire(path.join(root,'renderChapter.ts'))
});
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    for(const reducedMotion of ['no-preference','reduce']){
      const page=await browser.newPage({reducedMotion});
      await checkReader(page);
      await page.close();
      console.log('PASS fade, keyboard, range controls, real wheel, inline styles, hard breaks, wrapping, blank lines, tabs and reverse',reducedMotion,browser.version());
    }
  } finally {await browser.close();}
}
async function checkReader(page){
    const source=['**Título** e *subtítulo*','**Origem**','**Data**','**Tradução**'].join('\\\n')+
      '\n\n'+'Palavras de um parágrafo longo. '.repeat(10)+'\n\tNovo diálogo.\n\nFinal.\n\n'+'Mais texto.\n\n'.repeat(15);
    await page.setContent('<style>section{height:210px;width:420px}article{font:19px/1.65 serif}p{margin:24px 0}</style>'+
      '<dialog open style="margin:0;padding:0;border:0"><section class="gh-paper"><main class="gh-page" tabindex="0"><article>'+
      renderer.renderChapter(source)+'</article></main></section><button>Aa</button><input type="range"></dialog>');
    await page.addStyleTag({path:path.join(root,'GitHubLibrary.css')});
    const inset=await page.locator('main').evaluate(view=>parseFloat(getComputedStyle(view).paddingTop));
    assert.match(await page.locator('main').evaluate(view=>getComputedStyle(view).maskImage),/linear-gradient/);
    assert.ok(inset>=14 && inset<=25,'fixed top inset: '+inset);
    await page.addScriptTag({content:'window.exports={};'+compile('reading.ts')});
    await page.evaluate(()=>{
      const view=document.querySelector('main'),article=view.firstElementChild;
      window.mode=step=>{
        window.stopWheel?.();
        window.stopWheel=window.exports.wheelReading(view,article,step);
      };
      window.topEdge=()=>view.getBoundingClientRect().top+view.clientTop+parseFloat(getComputedStyle(view).paddingTop);
      window.dest=(index,line=0)=>{
        const range=document.createRange();
        range.selectNodeContents(article.children[index]);
        const rect=Array.from(range.getClientRects()).filter(r=>r.width>0)[line];
        return rect.top-topEdge()+view.scrollTop;
      };
      window.mode('line');
    });
    await page.mouse.move(80,80);
    async function step(expected, direction=1, keyboard=false){
      if(keyboard)await page.keyboard.press(direction>0?'ArrowDown':'ArrowUp');
      else await page.mouse.wheel(0,direction*100);
      await page.waitForFunction(target=>Math.abs(document.querySelector('main').scrollTop-target)<1,
        expected,{timeout:3000});
      await page.waitForTimeout(110);
      const actual=await page.locator('main').evaluate(el=>el.scrollTop);
      const gap=await page.evaluate(target=>{
        const view=document.querySelector('main');
        return topEdge()-view.getBoundingClientRect().top+target-view.scrollTop;
      },expected);
      assert.ok(Math.abs(gap-inset)<1,'top inset after wheel: '+gap);
      assert.ok(Math.abs(actual-expected)<1,JSON.stringify({expected,actual}));
    }
    const header=await page.evaluate(()=>[...document.querySelectorAll('strong')].map(el=>{
      const r=document.createRange();r.selectNodeContents(el);
      return r.getBoundingClientRect().top-topEdge();
    }));
    await page.locator('button').focus();
    await step(header[1],1,true);
    await step(0,-1,true);
    for(const top of header.slice(1))await step(top);
    await step(await page.evaluate(()=>dest(1)));
    await step(await page.evaluate(()=>dest(1,1)));
    await step(await page.evaluate(()=>dest(1)),-1);
    await page.evaluate(()=>{document.querySelector('section').style.width='540px';document.querySelector('article').style.fontSize='23px';});
    await page.waitForTimeout(100);
    await page.evaluate(()=>{document.querySelector('main').scrollTop=0;mode('paragraph');});
    await step(await page.evaluate(()=>dest(1)));
    await step(await page.evaluate(()=>dest(2)));
    await page.locator('main').focus();
    await step(await page.evaluate(()=>dest(3)),1,true);
    await step(await page.evaluate(()=>dest(2)),-1,true);
    await page.locator('input').focus();
    const before=await page.locator('main').evaluate(el=>el.scrollTop);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(320);
    assert.equal(await page.locator('input').inputValue(),'49');
    assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),before);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
