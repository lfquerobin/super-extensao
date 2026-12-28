// Native UI-only audit. Fictitious profiles, mocked extension APIs, no account access.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '..'), output = path.join(root,'work/ui-review');
fs.mkdirSync(output,{recursive:true});
let browser;
// file: documents have opaque origins. Embed masks and fonts so the normal
// browser resource policy remains enabled and the audit needs no network.
function localStyles(name) {
  const types = {svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',eot:'application/vnd.ms-fontobject'};
  return fs.readFileSync(path.join(root,name),'utf8')
    .replace('@import url("ui-components.css");', '')
    .replace(/url\(["']?\/((?:icons|sync\/js)\/[\w-]+\.(svg|woff2?|ttf|eot))(?:\?[^)]*)?["']?\)/g,
      (_,file,ext) => 'url("data:'+types[ext]+';base64,'+fs.readFileSync(path.join(root,file),'base64')+'")');
}
async function main() {
  // Helium can reload network tabs at startup, losing the in-memory mocks.
  const base = pathToFileURL(root + path.sep).href;
  const fixture = path.join(output, 'sync-audit.html');
  fs.writeFileSync(fixture,'<!doctype html><meta charset="utf-8"><body></body>');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true});
  const page=await browser.newPage({viewport:{width:600,height:700}}),errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error('PAGE',error.message);});
  page.on('console',message=>{if(message.type()==='error')console.error('CONSOLE',message.text());});
  await page.route(/^https?:/,route=>route.abort());
  await page.goto(pathToFileURL(fixture).href);
  // Hash routing must preserve the document that owns the mocked extension APIs.
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      const message = 'Unexpected document navigation during the sync audit';
      errors.push(message);
      console.error(message);
    }
  });
  await page.evaluate(base=>{
    const listeners=new Set(),event={addListener(fn){listeners.add(fn);},removeListener(fn){listeners.delete(fn);}};
    const local={theme:'dark','superSync:accounts':JSON.stringify({saved:{type:'git',label:'Perfil de teste',url:'https://example.test/dav/',username:'audit',password:'fictitious',localRoot:'1',rootPath:'/Favoritos',bookmark_file:'bookmarks.xbel',enabled:true,failsafe:true,strategy:'default',syncInterval:15}})};
    window.auditStorage=local;
    const area=(data,name)=>({
      get(keys,callback){let result=typeof keys==='string'?{[keys]:data[keys]}:Array.isArray(keys)?Object.fromEntries(keys.map(key=>[key,data[key]])):{...keys,...data};callback?.(result);return Promise.resolve(result);},
      set(values,callback){const changes={};for(const [key,value]of Object.entries(values)){changes[key]={oldValue:data[key],newValue:value};data[key]=value;}listeners.forEach(fn=>fn(changes,name));callback?.();return Promise.resolve();},
      remove(keys,callback){[].concat(keys).forEach(key=>delete data[key]);callback?.();return Promise.resolve();},
    });
    window.chrome={runtime:{id:'audit',getURL:p=>new URL(p,base).href,onMessage:event,sendMessage(data,cb){const value={channel:'super-sync',type:data.type+'Response',params:[true]};cb?.(value);return Promise.resolve(value);}},storage:{local:area(local,'local'),sync:area({'tabliss/config/locale':'en'},'sync'),onChanged:event},identity:{getRedirectURL:()=>base+'oauth'},permissions:{request(_value,cb){cb(true);}},i18n:{getUILanguage:()=> 'en'},tabs:{query(_value,cb){cb([]);}},bookmarks:{get(ids,cb){cb([].concat(ids).map(id=>({id,title:id==='0'?'':'Favorites',parentId:id==='0'?undefined:'0',children:[]})));},getTree(cb){cb([{id:'0',title:'Root',children:[{id:'1',title:'Favorites',children:[{id:'2',title:'A long nested folder name used to verify wrapping and selection',children:[]}]}]}]);}}};
    document.body.innerHTML='<div id="syncPanel"><div id="syncApp"></div></div>';
  },base);
  for (const sheet of ['ui-components.css','ui-theme.css','popup-panels.css'])
    await page.addStyleTag({content:localStyles(sheet)});
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  for(const file of ['preferences.js','sync/js/options.js']) await page.addScriptTag({url:base+file});
  await page.evaluate(()=>{window.SuperPreferences.bindTheme(document.documentElement);});
  await page.waitForFunction(()=>window.superSyncApp,null,{timeout:10000});
  await page.evaluate(async()=>{await window.superSyncApp.$router.push('/options/saved');});
  const label=page.locator('input[type="text"]').first();
  await label.fill('Automatic native profile');
  await page.waitForFunction(()=>JSON.parse(window.auditStorage['superSync:accounts']).saved.label==='Automatic native profile');
  assert.equal(await page.getByRole('button',{name:'Save',exact:true}).count(),0);
  const folder=page.locator('button.sync-folder-picker[aria-haspopup=dialog]');await folder.waitFor();await folder.click();
  await page.locator('dialog[open] .ui-folder-tree').waitFor();
  await page.locator('.ui-folder-tree summary').last().click();
  await page.screenshot({animations:"disabled",path:path.join(output,'sync-folders-dark.png')});
  await page.evaluate(()=>window.SuperPreferences.theme.set('light'));
  await page.screenshot({animations:"disabled",path:path.join(output,'sync-folders-light.png')});
  await page.setViewportSize({width:520,height:360});
  const box = await page.locator('dialog[open]').boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 520 && box.y + box.height <= 360);
  assert.equal(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.setViewportSize({width:600,height:700});
  await page.locator('.ui-folder-tree input').last().check();
  await page.waitForFunction(()=>JSON.parse(window.auditStorage['superSync:accounts']).saved.localRoot==='2');
  await page.keyboard.press('Escape');assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await folder.evaluate(el=>el===document.activeElement),true);
  await folder.click();await page.locator('dialog[open] .ui-folder-tree').waitFor();
  assert.equal(await page.locator('.ui-folder-tree input:checked').getAttribute('aria-label'),'A long nested folder name used to verify wrapping and selection');
  await page.keyboard.press('Escape');
  await page.evaluate(async()=>{await window.superSyncApp.$router.push('/new');});
  await page.locator('.ui-steps').waitFor();
  assert.equal(await page.locator('.sync-service').count(),2);
  const services=await page.locator('.sync-service').allTextContents();
  assert.ok(services[0].includes('Google Drive') && services[1].includes('Git'));
  await page.screenshot({animations:'disabled',path:path.join(output,'sync-providers-light.png')});
  const wizard=page.locator('.sync-wizard');
  const name=wizard.locator('input[type=text]');
  assert.equal(await wizard.locator('[aria-current=step]').count(),1);
  assert.equal(await name.count(),0);
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.ui-steps [aria-current=step]')?.textContent.includes('Name'));
  await name.waitFor();
  assert.equal(await wizard.locator('[aria-current=step]').count(),1);
  assert.equal(await wizard.locator('.sync-service').count(),0);
  assert.equal(await wizard.getByRole('heading',{name:'Profile name'}).count(),1);
  await name.press('Tab');
  assert.ok(await wizard.getByRole('button',{name:'Back',exact:true}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await name.evaluate(el=>el===document.activeElement));
  await page.screenshot({animations:"disabled",path:path.join(output,'sync-wizard-light.png')});
  await page.evaluate(()=>window.superSyncApp.$router.push('/importexport'));
  const backup = page.locator('.sync-backup');
  const picker = backup.locator('input[type=file]');
  const dialogs = [];
  page.on('dialog', async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  for (const [locale, theme, error] of [['pt-BR','dark','Arquivo inválido'], ['en','light','Invalid, unsupported']]) {
    await page.evaluate(async ([locale, theme]) => {
      await window.SuperPreferences.locale.set(locale);
      await window.SuperPreferences.theme.set(theme);
    }, [locale, theme]);
    const invalid = { name:'bad.json', mimeType:'application/json', buffer:Buffer.from('{bad') };
    for (let attempt = 0; attempt < 2; attempt++) {
      const chooser = page.waitForEvent('filechooser');
      await backup.locator('.ui-card-body').last().locator('button').first().press('Enter');
      await (await chooser).setFiles(invalid);
      await backup.locator('[tabindex="-1"]:focus').filter({hasText:error}).waitFor({timeout:4000});
      assert.equal(await picker.inputValue(),'');
    }
    await backup.locator('input[type=checkbox]').last().press('Space');
    const secret = backup.locator('input[type=password]');
    await page.keyboard.press('Tab');
    assert.ok(await secret.evaluate(input=>input===document.activeElement));
    await page.keyboard.type('unique-file-password');
    const download = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const bytes = fs.readFileSync(await (await download).path());
    assert.doesNotMatch(bytes.toString(),/fictitious|unique-file-password/);
    assert.equal(JSON.parse(bytes).version,1);
    await secret.waitFor({state:'detached'});
    await picker.setInputFiles({name:'encrypted.json',mimeType:'application/json',buffer:bytes});
    await secret.waitFor();
    await page.keyboard.type('unique-file-password');
    await page.keyboard.press('Enter');
    await secret.waitFor({state:"detached",timeout:5000});
    assert.equal(await backup.getByText(/Import complete|Importação concluída/).count(), 0);
    assert.equal(await backup.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  }
  assert.equal(dialogs.length,0);
  console.log('PASS keyboard backup, invalid file retry, protected round trip PT-BR/dark and EN/light');
  assert.deepEqual(errors,[]);
  console.log('PASS native folder hierarchy, exact selection, automatic saving, Escape and focus restoration');
  console.log('PASS native wizard progression, lazy panels, heading, keyboard focus and light/dark layouts');
  console.log('BROWSER',browser.version());
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await browser?.close();});
