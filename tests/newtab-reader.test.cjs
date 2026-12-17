const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-ts.cjs');
const { JSDOM } = require('jsdom');
const file = 'newtab/src/plugins/widgets/bookmarkMap/reading.ts';
const { textCounts, readingPace, nextStop, readingPosition, restoreReadingPosition, updateReadingTail } = load(file);

test('count readable text with normalized spaces and Unicode characters', () => {
  const result = textCounts({innerText: ' Ação   e\n paz 🌱 ', textContent:'wrong'});
  assert.equal(result.words, 3);
  assert.equal(result.characters, 12);
  assert.equal(textCounts({textContent:''}).words,0);
});

test('reading estimate excludes restoration, idle time and hidden tabs, and ends at 100%', () => {
  const pace = readingPace();
  const sample = (y, time, visible = true) => pace(y,1000,300,time,visible);
  assert.equal(sample(300,0).remaining, undefined);
  assert.equal(sample(310,1000).remaining, undefined);
  assert.equal(sample(410,11000).remaining, 1);
  assert.equal(sample(425,80000).remaining, 1);
  assert.equal(sample(425,81000,false).percent, 42);
  assert.equal(sample(430,150000).remaining, 1);
  assert.equal(sample(1000,151000).percent, 100);
  assert.equal(sample(1000,152000).remaining, undefined);
  assert.equal(pace(0,0,300,160000).percent,100);
});

test('paragraph stops skip rounding noise and respect both ends', () => {
  const stops = [0,75,200,450];
  assert.equal(nextStop(stops,75.2,-1,370),0);
  assert.equal(nextStop(stops,74.9,1,370),200);
  assert.equal(nextStop(stops,370,-1,370),200);
  assert.equal(nextStop(stops,0,-1,370),0);
});

test('the scroll range ends at the last visual line, including short chapters and inline styles', () => {
  const dom = new JSDOM('<div style="padding-top:18px"><article><p>Text <b>ends</b></p>\n</article></div>');
  const w = dom.window, view = w.document.querySelector('div'), article = view.firstElementChild;
  let height = 400, wrapped = true;
  Object.defineProperty(view, 'clientHeight', {get:()=>height});
  article.getBoundingClientRect = () => ({bottom:142 - view.scrollTop});
  const line = top => ({top:top - view.scrollTop, width:55, height:22});
  w.Range.prototype.getClientRects = function() {
    return wrapped && this.startContainer.data === 'Text ' ? [line(54), line(90)] : [line(90)];
  };
  function tail() {
    updateReadingTail(view, article);
    return view.style.getPropertyValue('--reading-tail');
  }
  assert.equal(tail(), '330px');
  view.scrollTop = 72;
  height = 320;
  assert.equal(tail(), '250px');
  wrapped = false;
  assert.equal(tail(), '0px');
  article.replaceChildren();
  assert.equal(tail(), '0px');
  dom.window.close();
});

test('a wrapped line stays anchored across reflow, insertions, legacy offsets and reopening', () => {
  const dom = new JSDOM('<div><article><p><b>Word</b>abcdefghijklmno</p></article></div>');
  const w = dom.window, view = w.document.querySelector('div'), article = view.firstElementChild;
  Object.defineProperties(view, {clientHeight:{value:300},scrollHeight:{value:1200}});
  const block = article.firstElementChild;
  let perLine = 5, origin = 100;
  function line(i) {
    const top = origin + 30*i - view.scrollTop;
    return {top, bottom:top+20, width:50};
  }
  block.getBoundingClientRect = () => ({top:origin-view.scrollTop, bottom:origin+200-view.scrollTop});
  w.Range.prototype.getClientRects = function(){
    if (this.startContainer.data === 'Word') return [line(0)];
    const first = Math.floor(this.startOffset/perLine);
    const last = Math.floor((this.endOffset-1)/perLine);
    return Array.from({length:last-first+1},(_,n)=>line(1+first+n));
  };
  w.Range.prototype.getBoundingClientRect = function(){return this.getClientRects().at(-1)};
  view.scrollTop = 160;
  const position = readingPosition(view,article);
  assert.equal(position.character,9);
  assert.equal(JSON.stringify(position).includes('Word'),false);
  article.prepend(w.document.createElement('p'));
  origin = 150;
  perLine = 2;
  restoreReadingPosition(view,article,position);
  assert.equal(view.scrollTop,240);
  view.scrollTop = 0;
  restoreReadingPosition(view,article,JSON.parse(JSON.stringify(position)));
  assert.equal(view.scrollTop,240);
  restoreReadingPosition(view,article,{block:1,anchor:0,offset:33});
  assert.equal(view.scrollTop,183);
  restoreReadingPosition(view,article,{...position,edge:'end'});
  assert.equal(view.scrollTop,900);
  restoreReadingPosition(view,article,{...position,edge:'start'});
  assert.equal(view.scrollTop,0);
  dom.window.close();
});

test('smooth steps accumulate, change direction, preserve zoom and release listeners', () => {
  const dom = new JSDOM('<div><article><p>A</p><p>B</p><p>C</p></article></div>');
  const w = dom.window, view = w.document.querySelector('div'), article = view.firstElementChild;
  Object.defineProperties(view, {clientHeight:{value:300},scrollHeight:{value:1000}});
  const positions = [[24, 59.5, 95], [152], [352]];
  w.Range.prototype.getClientRects = function(){
    return positions[['A','B','C'].indexOf(this.startContainer.data)]
      .map(top=>({top:top-view.scrollTop,width:100,height:22}));
  };
  let id=0;
  const frames=new Map();
  const {wheelReading}=load(file,{
    requestAnimationFrame(fn){ frames.set(++id,fn);return id; },
    cancelAnimationFrame(key){frames.delete(key);},
    ResizeObserver:class{observe(){} disconnect(){}}
  });
  function frame(time){const queue=[...frames.values()];frames.clear();queue.forEach(fn=>fn(time))}
  function wheel(deltaY,options={}){
    const event=new w.WheelEvent('wheel',{cancelable:true,deltaY,...options});
    view.dispatchEvent(event);
    return event.defaultPrevented;
  }
  function arrow(key, options={}){
    const event=new w.KeyboardEvent('keydown',{key,cancelable:true,bubbles:true,...options});
    view.dispatchEvent(event);
    return event.defaultPrevented;
  }
  const stop=wheelReading(view,article,'line');
  assert.equal(arrow('ArrowDown',{shiftKey:true}),false);
  assert.equal(arrow('ArrowDown',{ctrlKey:true}),false);
  assert.equal(arrow('ArrowLeft'),false);
  assert.equal(arrow('ArrowDown'),true);
  assert.equal(arrow('ArrowDown',{repeat:true}),true);
  frame(0);frame(180);assert.equal(view.scrollTop,95);
  arrow('ArrowUp');arrow('ArrowUp');frame(200);frame(380);
  assert.equal(view.scrollTop,0);
  assert.equal(wheel(100,{ctrlKey:true}),false);
  assert.equal(wheel(3,{deltaMode:1}),true);
  frame(0);frame(45);
  assert.ok(view.scrollTop>0 && view.scrollTop<59.5);
  wheel(120);frame(60);frame(250);
  assert.equal(view.scrollTop,95);
  wheel(-120);frame(300);frame(480);
  assert.equal(view.scrollTop,59.5);
  stop();
  assert.equal(wheel(100),false);
  assert.equal(arrow('ArrowDown'),false);
  const release=wheelReading(view,article,'paragraph');
  wheel(120);frame(500);frame(600);
  assert.ok(view.scrollTop>59.5 && view.scrollTop<152);
  frame(800);assert.equal(view.scrollTop,152);
  wheel(120);frame(900);frame(1200);assert.equal(view.scrollTop,352);
  wheel(-120);frame(1400);frame(1800);assert.equal(view.scrollTop,152);
  wheel(100);release();assert.equal(frames.size,0);
  w.matchMedia = query => ({matches:query.includes('prefers-reduced-motion')});
  const stopReduced = wheelReading(view,article,'paragraph');
  arrow('ArrowDown');
  assert.equal(view.scrollTop,152);
  frame(2000);frame(2100);
  assert.ok(view.scrollTop>152 && view.scrollTop<352);
  frame(2300);assert.equal(view.scrollTop,352);
  wheel(-120);frame(2400);frame(2500);
  assert.ok(view.scrollTop>152 && view.scrollTop<352);
  frame(2700);assert.equal(view.scrollTop,152);
  assert.equal(frames.size,0);
  stopReduced();
  view.scrollTop=0;
  const stopFocus=wheelReading(view,article,'paragraph',true);
  assert.equal(view.style.getPropertyValue('--focus-depth'),'152px');
  view.scrollTop=59.5;
  view.dispatchEvent(new w.Event('scroll'));
  assert.equal(view.style.getPropertyValue('--focus-depth'),'292.5px');
  arrow('ArrowDown');frame(3000);frame(3300);assert.equal(view.scrollTop,152);
  stopFocus();
  assert.equal(view.style.getPropertyValue('--focus-depth'),'');
  dom.window.close();
});
