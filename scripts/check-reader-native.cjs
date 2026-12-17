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
      await checkFootnotes(page);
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
async function checkFootnotes(page) {
  const source = 'Primeira[^a], segunda[^b] e repetida[^b].\n\n' +
    'Linha de leitura.\n\n'.repeat(18) + 'Última[^c].\n\n' +
    '[^a]: Nota curta.\n\n[^b]: **Detalhe** ' + 'texto longo '.repeat(60) + '\n\n[^c]: Fim.';
  await page.setContent('<style>*{box-sizing:border-box}article{font:20px/1.6 serif}</style>' +
    '<dialog open class="gh-library" data-reading="true"><div class="gh-reader" data-theme="sepia">' +
    '<div class="gh-paper" style="width:300px;max-height:320px"><div class="gh-page" tabindex="0">' +
    '<article>' + renderer.renderChapter(source) + '</article></div></div></div></dialog>');
  await page.addStyleTag({path:path.join(root,'GitHubLibrary.css')});
  await page.addScriptTag({content:'window.exports={};'+compile('reading.ts')+compile('footnotePreview.ts')});
  await page.evaluate(() => {
    const view=document.querySelector('.gh-page'), article=view.firstElementChild;
    window.chapter=new AbortController();
    window.exports.wheelReading(view, article, 'line');
    window.exports.footnotePreviews(view, article, chapter.signal);
  });
  const refs=page.locator('.footnote-ref a'), tip=page.getByRole('tooltip');
  const view=page.locator('.gh-page'), position=()=>view.evaluate(el=>[el.scrollTop,el.scrollHeight]);
  const before=await position();
  await refs.nth(1).hover();
  await tip.waitFor();
  assert.equal(await tip.locator('strong').innerText(),'Detalhe');
  assert.equal(await tip.locator('a,[id]').count(),0);
  const box=await tip.boundingBox(), bounds=await view.boundingBox();
  assert.ok(box.x>=bounds.x && box.x+box.width<=bounds.x+bounds.width && box.y+box.height<=bounds.y+bounds.height);
  await tip.hover();
  await page.mouse.wheel(0,120);
  await page.waitForFunction(()=>document.querySelector('[role=tooltip]')?.scrollTop>0);
  await page.waitForTimeout(250);
  assert.ok(await tip.isVisible());
  assert.deepEqual(await position(),before);
  await page.mouse.move(1,1);
  await tip.waitFor({state:'hidden'});
  await refs.nth(2).hover();
  await tip.waitFor();
  assert.equal(await tip.locator('strong').innerText(),'Detalhe');
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  assert.deepEqual(await position(),before);
  await view.focus();
  await page.keyboard.press('Tab');
  await tip.waitFor();
  assert.equal((await tip.innerText()).trim(),'Nota curta.');
  await view.evaluate(el=>el.scrollTop+=50);
  await tip.waitFor({state:'hidden'});
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await tip.waitFor();
  assert.equal((await tip.innerText()).trim(),'Fim.');
  await page.evaluate(()=>chapter.abort());
  assert.equal(await tip.count(),0);
  console.log('PASS footnote previews, formatting, repeated references, isolated scrolling, keyboard and cleanup');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
