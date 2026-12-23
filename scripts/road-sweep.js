/* In the page of scripts/road-preview.js: `await (await fetch("/sweep.js")).text().then(eval)` looks through every page. */
// every page and view: broken words, horizontal overflow, clipped controls, untranslated English in German
(async()=>{
 const R=RLC.plugins.get('road-to-pro').ctx.road; const de=R.isDe(); const out=[]; const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
 const roots=()=>{const a=[];const w=(n)=>{for(const e of n.querySelectorAll('*'))if(e.shadowRoot){a.push(e.shadowRoot);w(e.shadowRoot);}};w(document);return a;};
 // names of cups, teams and formats stay as they are in every language
 const names=[...R.scene().events.map(e=>e.title),...R.board().tables.flatMap(t=>t.rows.map(x=>x.name)),...R.board().runs.map(x=>x.title),'Best of','1v1 Open','2v2 Open'];const bare=(x)=>names.reduce((a,n)=>n?a.split(n).join(''):a,x);
 const EN=/\b(the|you|your|with|and|until|played|points|today|open|won|lost|days|wins|losses|place|of|for|not|no|yet|is|are)\b/i;
 const check=(where)=>{const seen=new Set();for(const root of roots())for(const page of root.querySelectorAll('.rp-page,.rp-ov-b,.rlc-page-head')){
  const tw=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);let n;while(n=tw.nextNode()){const x=n.textContent.trim();if(!x)continue;
   if(/undefined|\bnull\b|NaN|\[object|Infinity|\$\{|\b\d{4}-\d{2}-\d{2}\b/.test(x)&&!seen.has(x)){seen.add(x);out.push(where+' BROKEN '+x.slice(0,90));}
   if(de&&x.length>6&&EN.test(bare(x))&&!seen.has(x)&&!n.parentElement.closest('.rp-quote')){seen.add(x);out.push(where+' EN '+x.slice(0,110));}}
  const pr=page.getBoundingClientRect();
  if(page.classList.contains('rp-page')&&page.scrollWidth>page.clientWidth+2)out.push(where+' WIDE '+page.scrollWidth+'>'+page.clientWidth);
  for(const e of page.querySelectorAll('.rp-card,.rp-mate,button,.rp-kv,.rp-tr,h2')){const b=e.getBoundingClientRect();if(!b.width)continue;if(b.right>pr.right+3&&!e.closest('.rp-path,.rp-offers,.rlc-page-head')&&!seen.has(e.className)){seen.add(e.className);out.push(where+' OUT '+e.className+' '+e.textContent.slice(0,40));}
   if(e.scrollWidth>e.clientWidth+3&&!e.matches('.rp-arc')&&getComputedStyle(e).overflow!=='hidden'&&!seen.has('s'+e.className)&&!e.matches('.rp-center,.rp-card')){seen.add('s'+e.className);out.push(where+' SPILL '+e.className+' '+e.textContent.slice(0,40));}}
  const host=root.querySelector('.rlc-host');if(host&&page.classList.contains('rp-page')&&innerWidth>=1300&&innerHeight>=1000&&host.scrollHeight>host.clientHeight+4)out.push(where+' TALL '+host.scrollHeight+'>'+host.clientHeight);
 }};
 const V={home:[null],discord:[null],sixmans:['play','table','series'],team:['team','market','former'],cups:['cups','rlcs','archive'],career:['standing','offers','money','story']};
 for(const [tab,views] of Object.entries(V))for(const v of views){if(v)R.pageView[tab]=v;RLC.ui.select(R.TAB[tab]);RLC.ui.refresh();await wait(200);check(tab+(v?'/'+v:''));}
 // every cup's page
 R.pageView.cups='cups';RLC.ui.select(R.TAB.cups);for(const e of R.scene().events.slice(0,30)){R.showCup(e.id,'cups');RLC.ui.refresh();await wait(40);check('cup '+e.title);}
 return innerWidth+'x'+innerHeight+(de?' de':' en')+' findings '+out.length+'\n'+[...new Set(out)].slice(0,60).join('\n');
})()
