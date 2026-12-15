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
const repository = {};
require('node:vm').runInNewContext(compile('githubRepository.ts'), {
  exports:repository,require:require('node:module').createRequire(path.join(root,'githubRepository.ts'))
});
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const page=await browser.newPage();
    const source=['**Título** e *subtítulo*','**Origem**','**Data**','**Tradução**'].join('\\\n')+
      '\n\n'+'Palavras de um parágrafo longo. '.repeat(10)+'\n\tNovo diálogo.\n\nFinal.\n\n'+'Mais texto.\n\n'.repeat(15);
    await page.setContent('<style>section{height:210px;width:420px}article{font:19px/1.65 serif}p{margin:24px 0}</style>'+
      '<section class="gh-paper"><main class="gh-page"><article>'+repository.renderChapter(source)+'</article></main></section>');
    await page.addStyleTag({path:path.join(root,'GitHubLibrary.css')});
    const inset=await page.evaluate(()=>document.querySelector('main').getBoundingClientRect().top-
      document.querySelector('section').getBoundingClientRect().top);
    assert.ok(inset>=14 && inset<=25,'fixed top inset: '+inset);
    await page.addScriptTag({content:'window.exports={};'+compile('reading.ts')});
    await page.evaluate(()=>{
      const view=document.querySelector('main'),article=view.firstElementChild;
      window.mode=step=>{
        window.stopWheel?.();
        window.stopWheel=window.exports.wheelReading(view,article,step);
      };
      window.dest=(index,line=0)=>{
        const range=document.createRange();
        range.selectNodeContents(article.children[index]);
        const rect=Array.from(range.getClientRects()).filter(r=>r.width>0)[line];
        return rect.top-view.getBoundingClientRect().top-view.clientTop+view.scrollTop;
      };
      window.mode('line');
    });
    await page.mouse.move(80,80);
    async function step(expected, direction=1){
      await page.mouse.wheel(0,direction*100);
      await page.waitForFunction(target=>Math.abs(document.querySelector('main').scrollTop-target)<1,
        expected,{timeout:3000});
      await page.waitForTimeout(110);
      const actual=await page.locator('main').evaluate(el=>el.scrollTop);
      const gap=await page.evaluate(target=>{
        const view=document.querySelector('main');
        return view.getBoundingClientRect().top-view.parentElement.getBoundingClientRect().top+target-view.scrollTop;
      },expected);
      assert.ok(Math.abs(gap-inset)<1,'top inset after wheel: '+gap);
      assert.ok(Math.abs(actual-expected)<1,JSON.stringify({expected,actual}));
    }
    const header=await page.evaluate(()=>[...document.querySelectorAll('strong')].map(el=>{
      const r=document.createRange();r.selectNodeContents(el);
      const view=document.querySelector('main');
      return r.getBoundingClientRect().top-view.getBoundingClientRect().top-view.clientTop;
    }));
    for(const top of header.slice(1))await step(top);
    await step(await page.evaluate(()=>dest(1)));
    await step(await page.evaluate(()=>dest(1,1)));
    await step(await page.evaluate(()=>dest(1)),-1);
    await page.evaluate(()=>{document.querySelector('section').style.width='540px';document.querySelector('article').style.fontSize='23px';});
    await page.waitForTimeout(100);
    await page.evaluate(()=>{document.querySelector('main').scrollTop=0;mode('paragraph');});
    await step(await page.evaluate(()=>dest(1)));
    await step(await page.evaluate(()=>dest(2)));
    await step(await page.evaluate(()=>dest(3)));
    await step(await page.evaluate(()=>dest(2)),-1);
    console.log('PASS real wheel, inline styles, hard breaks, wrapping, blank lines, tabs and reverse',browser.version());
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
