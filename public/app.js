import {ORDER,RINGS,HALF,bed,fits} from './rules.js';
import {look,warmUp,choose,flatten} from './spot.js';
const $=i=>document.getElementById(i),N=10,PX=800;
const IMPOSSIBLE=[163,166,169,172,173,175,176,178,179];
const el=(tag,text='',cls='')=>{const x=document.createElement(tag);x.textContent=text;x.className=cls;return x};

/* ---- dartboard ---- */
const pt=(r,a)=>{a=(a-90)*Math.PI/180;return(r*Math.cos(a)).toFixed(1)+' '+(r*Math.sin(a)).toFixed(1)};
const seg=(r1,r2,a)=>`M${pt(r1,a-9)}A${r1} ${r1} 0 0 1 ${pt(r1,a+9)}L${pt(r2,a+9)}A${r2} ${r2} 0 0 0 ${pt(r2,a-9)}Z`;
function board(route){
  let s='<circle r="205" fill="#0d0706"/><circle r="203" fill="none" stroke="#3b2a26" stroke-width="2"/>';
  ORDER.forEach((n,i)=>{const a=i*18,e=i%2===0,base=e?'#1d1513':'#ecd9b0',ring=e?'#d32b30':'#12754a';
    for(const [r1,r2,f,b] of [[16,92,base,''],[92,108,ring,'T'+n],[108,152,base,'S'+n],[152,170,ring,'D'+n]])
      s+=`<path d="${seg(r1,r2,a)}" fill="${route.includes(b)?'#ffe14a':f}" stroke="#a89a84" stroke-width=".9"/>`;
    const [x,y]=pt(187,a).split(' ');
    s+=`<text x="${x}" y="${y}" dy=".34em" text-anchor="middle" font-family="Passion One,Impact,sans-serif" font-size="27" fill="${route.some(b=>+b.slice(1)===n)?'#ffe14a':'#f7ead0'}">${n}</text>`});
  s+='<circle r="16" fill="#12754a" stroke="#a89a84"/><circle r="7" fill="#d32b30" stroke="#a89a84"/>';
  const by={};route.forEach((b,i)=>(by[b]??=[]).push(i+1));let k=0;
  for(const b in by){const [x,y]=pt({T:100,D:161,S:130}[b[0]],ORDER.indexOf(+b.slice(1))*18).split(' '),w=by[b].length*8+8;
    s+=`<g class="pin" style="animation-delay:${.1+.12*k++}s"><rect x="${x-w}" y="${y-16}" width="${2*w}" height="32" rx="16" fill="#170c0b" stroke="#ffe14a" stroke-width="3"/><text x="${x}" y="${y}" dy=".34em" text-anchor="middle" font-family="Passion One,Impact,sans-serif" font-size="25" fill="#ffe14a">${by[b].join('+')}</text></g>`}
  return `<svg viewBox="-206 -206 412 412" role="img" aria-label="Dartboard. ${route.length?'Aim for '+route.join(', '):''}">${s}</svg>`}
$('heroBoard').innerHTML=board([]);

/* ---- talking to the server, which owns the game ---- */
const mem={},store={get(k){try{return localStorage.getItem(k)??mem[k]}catch{return mem[k]}},set(k,v){mem[k]=v;try{localStorage.setItem(k,v)}catch{}}};
const KEY='daily-oche-key';
let S=null,editing=false,view='play',entry='',msg='',busy=false,at=0,booted=false; // at: when S arrived, for the countdowns
async function call(path,body){
  const h={},k=store.get(KEY);if(k)h.authorization='Bearer '+k;
  let r,d;
  try{r=await fetch('/api/'+path,body?{method:'POST',headers:{...h,'content-type':'application/json'},body:JSON.stringify(body)}:{headers:h});d=await r.json()}
  catch{throw Object.assign(new Error("Can't reach the game. Check your connection and try again."),{status:0})}
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong. Try again.'),{status:r.status});
  return d}
const take=d=>{S=d;at=Date.now()};
const left=k=>Math.max(0,S[k]-(Date.now()-at));
const cost=r=>r.length*3,spent=()=>S.visits*3,photographed=i=>!!S.photos?.includes(i);
const buzz=p=>{try{navigator.vibrate?.(p)}catch{}};

/* ---- small pieces of interface ---- */
let toastT;function toast(t,ms=2600){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>$('toast').hidden=true,ms)}
function ask(text,yes){$('askText').textContent=text;$('askYes').textContent=yes;$('ask').returnValue='';$('ask').showModal();
  return new Promise(ok=>$('ask').addEventListener('close',()=>ok($('ask').returnValue==='yes'),{once:true}))}
$('askYes').onclick=()=>$('ask').close('yes');$('askNo').onclick=()=>$('ask').close('');
async function share(text,url){ // the phone's own share sheet where there is one, otherwise copy
  if(navigator.share&&matchMedia('(pointer:coarse)').matches)try{await navigator.share({text:url?text+'\n'+url:text});return}catch(e){if(e.name==='AbortError')return}
  const all=url?text+'\n'+url:text;try{await navigator.clipboard.writeText(all);toast('Copied')}catch{toast(all,12000)}}
function cheer(n,darts){$('cheerN').textContent=n;$('cheerT').textContent=darts===3?'First time!':`in ${darts} darts`;$('cheer').hidden=false;buzz([40,60,90]);
  return new Promise(ok=>{const end=()=>{clearTimeout(t);$('cheer').hidden=true;ok()},t=setTimeout(end,1300);$('cheer').onclick=end})}

/* ---- drawing ---- */
function go(v){view=v;draw();scrollTo(0,0);if(v==='table')boards()}
$('nav').onclick=e=>{const b=e.target.closest('button');if(b)go(b.dataset.v)};
function draw(){
  const on=!!S&&!editing,fin=on&&S.done,p=on&&view==='play';
  document.body.dataset.view=on?view:'play';
  $('start').hidden=on||!booted;$('game').hidden=!p||fin;$('over').hidden=!p||!fin;$('table').hidden=!on||view!=='table';$('you').hidden=!on||view!=='you';$('nav').hidden=!on;
  for(const b of $('nav').children)b.dataset.v===view?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  if(!on)return;
  if(p&&!fin){
    const i=S.cleared,r=S.rounds[i]||[],t=S.targets[i];
    $('day').textContent='Day '+S.day;$('thrown').textContent=`${spent()} darts`;
    $('strip').innerHTML=Array.from({length:N},(_,k)=>`<li class="${k<i?(photographed(k)?'done':'loose'):k===i?'now':''}">${k<i?cost(S.rounds[k]):k+1}</li>`).join('');
    $('roundNo').textContent=`Round ${i+1} of ${N}`;$('target').textContent=t.sum;
    $('route').innerHTML=t.route.map(b=>`<li>${b[0]==='S'?b.slice(1):b}</li>`).join('');
    const key=S.date+i;if($('board').dataset.k!==key){$('board').dataset.k=key;$('board').innerHTML=board(t.route)}
    $('gotit').textContent=`I hit ${t.sum}`;
    $('msg').textContent=msg||(r.length?`${cost(r)} darts on this one so far.`:'Throw three, then key in your total.');
    $('entry').textContent=entry;pace()}
  if(p&&fin){
    const t=spent(),mx=Math.max(...S.rounds.map(cost)),key=S.date+t;
    if($('card').dataset.k!==key){$('card').dataset.k=key;
      $('overHead').textContent=`Day ${S.day}, all ten hit`;$('total').textContent=t;
      $('overSub').textContent=t===30?'darts. A perfect day.':`darts, ${(t/N).toFixed(1)} a round`;
      $('card').innerHTML=S.targets.map((x,k)=>`<div class="${photographed(k)?'':'loose'}"><b>${x.sum}</b><i style="width:${100*cost(S.rounds[k])/mx}%;animation-delay:${k*.04}s">${cost(S.rounds[k])}</i></div>`).join('');
      $('key').hidden=S.photos.length>=N;placing()}
    clock()}
  $('youName').textContent=S.name;const st=S.stats;
  $('stats').replaceChildren(...[['Played',st.played],['Best',st.best??'–'],['Average',st.average??'–'],['Streak',st.streak]].map(([a,b])=>{const d=el('div');d.append(el('p',b),el('span',a));return d}))}
const enterKey=()=>$('keys').querySelector('[data-k=Enter]');
function pace(){const ms=left('wait'),w=Math.ceil(ms/1000),k=enterKey();k.textContent=w||'Enter';k.classList.toggle('wait',!!w);k.style.setProperty('--p',1-ms/15000);$('gotit').disabled=!!w;$('undo').hidden=!left('undo')}
function clock(){const m=Math.ceil(left('next')/6e4);$('next').textContent=`Next ten in ${Math.floor(m/60)}h ${m%60}m`}
setInterval(()=>{if(S&&!editing&&view==='play')S.done?clock():pace()},250);
async function placing(){$('place').textContent='';try{const d=await call('board?date='+S.date),m=d.rows.find(x=>x.me);if(!m)return;const n=m.rank,th=n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th';$('place').textContent=d.players>1?`${n}${th} of ${d.players} so far today`:'First on the board today'}catch{}}

/* ---- play ---- */
async function refresh(){try{take(await call('state'+(S?'?date='+S.date:'')));return true}catch(e){
  if(e.status===410){try{take(await call('state'));return true}catch{}}
  return false}}
async function send(path,body,ok){
  if(busy)return false;busy=true;let good=false;
  try{take(await call(path,{...body,date:S.date,visits:S.visits}));entry='';msg=ok();good=true}
  catch(e){msg=e.message;if([409,410,429].includes(e.status))await refresh();if(e.status===400||e.status===410)entry=''}
  busy=false;return good}
function shake(){$('pad').classList.remove('miss');void $('pad').offsetWidth;$('pad').classList.add('miss');buzz(60)}
async function enter(){
  if(!S||S.done||busy)return;
  if(entry===''){msg='Key in your three-dart total first.';return draw()}
  const n=+entry,d=n-S.targets[S.cleared].sum,w=left('wait');
  if(n>180||IMPOSSIBLE.includes(n)){entry='';msg=`${n} can't be scored with three darts.`;draw();return shake()}
  if(w){msg='Collect your darts first.';return draw()}
  if(!d)return openShot(n);
  const good=await send('visit',{score:n},()=>`${n} is ${Math.abs(d)} ${d<0?'short':'over'}. Go again.`);draw();if(good)shake()}
async function hit(n,extra={}){const i=S.cleared,good=await send('visit',{score:n,...extra},()=>'');
  if(good){shut();await cheer(n,cost(S.rounds[i]))}
  draw();return good}
function press(k){if(k==='Enter')return enter();msg='';
  if(k==='Backspace')entry=entry.slice(0,-1);else if(entry.length<3)entry=entry==='0'?k:entry+k;
  draw()}
$('keys').innerHTML=['1','2','3','4','5','6','7','8','9','Backspace','0','Enter'].map(k=>`<button type="button" data-k="${k}" ${k==='Enter'?'class="go"':''} ${k==='Backspace'?'aria-label="Delete digit"':''}>${k==='Backspace'?'Del':k}</button>`).join('');
$('keys').onclick=e=>{const b=e.target.closest('button');if(b){buzz(8);press(b.dataset.k)}};
$('gotit').onclick=()=>{if(!busy)openShot(S.targets[S.cleared].sum)};
addEventListener('keydown',e=>{if(!S||editing||view!=='play'||S.done||!$('cheer').hidden||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input')||e.target.closest('button')&&e.key==='Enter')return;
  if(/^[0-9]$/.test(e.key)||e.key==='Backspace'||e.key==='Enter'){e.preventDefault();press(e.key)}});
$('undo').onclick=async()=>{await send('undo',{},()=>'Taken back. Key in the right total.');draw()};

/* ---- photo of a hit ---- */
let stream=null,claim=0,marks=[],zoom=null,scan=0,turn=0,auto=false,found=true;
$('guide').innerHTML=RINGS.slice(1).map(r=>`<circle class="w" r="${r}"/>`).join('')+ORDER.map((n,i)=>`<path d="M${pt(16,i*18+9)}L${pt(170,i*18+9)}"/><text x="${pt(189,i*18).split(' ')[0]}" y="${pt(189,i*18).split(' ')[1]}" dy=".34em">${n}</text>`).join('')+'<g></g>';
const dots=(m,k=1)=>m.map(([x,y])=>`<circle cx="${+x}" cy="${+y}" r="${10/k}" fill="none" stroke="#000" stroke-width="${6/k}"/><circle cx="${+x}" cy="${+y}" r="${10/k}" fill="none" stroke="#ffe14a" stroke-width="${3.2/k}"/><circle cx="${+x}" cy="${+y}" r="${1.7/k}" fill="#ffe14a"/>`).join('');
const pixels=c=>c.getContext('2d',{willReadFrequently:true});
const canvas=n=>pixels(Object.assign(document.createElement('canvas'),{width:n,height:n})),tiny=canvas(212),input=canvas(640);
function stop(){clearInterval(scan);stream?.getTracks().forEach(t=>t.stop());stream=null}
const shut=()=>{turn++;stop();if($('shot').open)$('shot').close()};
$('shot').addEventListener('close',()=>{turn++;stop()});
async function openShot(n){claim=n;$('shotHead').textContent=`${n}! Prove it`;$('shot').showModal();warmUp();await aim()}
async function aim(){
  const t=++turn;marks=[];auto=false;zoomTo(null);$('cam').hidden=false;$('still').hidden=true;$('sweep').hidden=true;$('aimBtns').hidden=false;$('markBtns').hidden=true;$('frame').className='frame';$('snap').disabled=true;paint();
  $('shotMsg').textContent='Opening the camera…';stop();
  try{if(!navigator.mediaDevices?.getUserMedia)throw 0;
    const st=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:1280}}});
    if(t!==turn||!$('shot').open){st.getTracks().forEach(x=>x.stop());return}
    stream=st;$('cam').srcObject=stream;await $('cam').play();$('snap').disabled=false;guide();scan=setInterval(guide,250)}
  catch{if(t===turn)$('shotMsg').textContent="The camera didn't open. Allow it in your browser's settings, or continue without a photo."}}
function grab(c,size){const v=$('cam'),q=Math.min(v.videoWidth,v.videoHeight);if(!q)return false;c.drawImage(v,(v.videoWidth-q)/2,(v.videoHeight-q)/2,q,q,0,0,size,size);return true}
function lined(){ // are black and cream beds, and the red rings, where the guide expects them?
  if(!grab(tiny,212))return false;const d=tiny.getImageData(0,0,212,212).data;
  const px=(r,a)=>{const g=(a-90)*Math.PI/180,k=4*(Math.round(106+r*Math.sin(g)/2)*212+Math.round(106+r*Math.cos(g)/2));return[d[k],d[k+1],d[k+2]]};
  const lum=(r,a)=>{const [x,y,z]=px(r,a);return .3*x+.6*y+.1*z},dark=[],light=[];let red=0;
  for(let i=0;i<20;i++){for(const r of [60,130])(i%2?light:dark).push(lum(r,i*18));
    if(i%2===0)for(const r of [103,166])if([-4,0,4].some(o=>{const [x,y]=px(r+o,i*18);return x-y>35}))red++}
  const mean=l=>l.reduce((a,b)=>a+b)/l.length,mid=(mean(dark)+mean(light))/2;
  return mean(light)-mean(dark)>30&&dark.filter(x=>x<mid).length>=16&&light.filter(x=>x>mid).length>=16&&red>=14}
let wasOk=false;
function guide(){const ok=lined();if(ok&&!wasOk)buzz(15);wasOk=ok;$('frame').classList.toggle('ok',ok);$('shotMsg').textContent=ok?'Lined up. Take it!':'Leave your darts in. Fit the board to the rings, with 20 at the top.'}
$('snap').onclick=async()=>{
  const x=pixels($('still'));if(!grab(x,PX))return;const t=turn;input.drawImage($('still'),0,0,640,640);stop();buzz(30);
  $('cam').hidden=true;$('still').hidden=false;$('aimBtns').hidden=true;$('frame').className='frame marking';$('sweep').hidden=false;$('shotMsg').textContent='Finding your darts…';
  found=false;let late;
  try{const r=await Promise.race([look(input.getImageData(0,0,640,640).data),new Promise((_,no)=>late=setTimeout(no,45000))]);
    if(t!==turn)return;
    if(r){const im=x.getImageData(0,0,PX,PX);im.data.set(flatten(im.data,PX,r.h));x.putImageData(im,0,0);found=true;
      marks=choose(r.darts,claim).map(d=>d.tip.map(v=>Math.round(v*10)/10));auto=marks.length>0}}
  catch{if(t!==turn)return}
  clearTimeout(late);$('sweep').hidden=true;$('markBtns').hidden=false;if(auto)buzz(20);paint()};
function zoomTo(p){zoom=p;$('lens').style.transformOrigin=p?`${50+50*p[0]/HALF}% ${50+50*p[1]/HALF}%`:'';$('lens').style.transform=p?'scale(3.5)':''}
function paint(){$('guide').querySelector('g').innerHTML=dots(marks,zoom?2:1);
  if($('markBtns').hidden)return;
  const ok=marks.length>0&&fits(marks,claim),names=marks.map(m=>bed(...m)[0]).join(', ');
  $('confirm').disabled=!ok||!!zoom;$('clear').textContent=zoom?'Zoom out':'Clear marks';$('clear').disabled=!zoom&&!marks.length;
  $('shotMsg').textContent=zoom?'Tap where the point goes in. Tap a ring to remove it.'
    :!marks.length?(found?"I couldn't pick out your darts. Tap near each one to mark it.":"I couldn't read the board. A retake will work better, or tap near each dart to mark it.")
    :ok?`${auto?'Found ':''}${names}. That's ${claim}.`
    :`${auto?'Found ':''}${names}, which isn't ${claim}. Tap the wrong one${marks.length<3?', or one I missed,':''} to fix it.`}
$('frame').onclick=e=>{if($('markBtns').hidden||busy)return;
  const b=$('lens').getBoundingClientRect(),p=[((e.clientX-b.left)/b.width*2-1)*HALF,((e.clientY-b.top)/b.height*2-1)*HALF].map(v=>Math.round(v*10)/10);
  if(!zoom)zoomTo(p);
  else{const far=m=>Math.hypot(m[0]-p[0],m[1]-p[1]),near=[...marks].sort((a,b)=>far(a)-far(b))[0];auto=false;
    if(near&&far(near)<3.5)marks=marks.filter(m=>m!==near); // tapping a ring removes it
    else{if(marks.length===3)marks=marks.filter(m=>m!==near);marks=[...marks,p];zoomTo(null)}} // a fourth mark replaces the nearest
  paint()};
$('clear').onclick=()=>{if(zoom)zoomTo(null);else{marks=[];auto=false;found=true}paint()};$('retake').onclick=aim;
$('confirm').onclick=async()=>{const n=claim;$('confirm').disabled=true;$('shotMsg').textContent='Saving…';
  let photo,q=.75;do{photo=$('still').toDataURL('image/jpeg',q).split(',')[1];q-=.12}while(photo.length>280000&&q>.2);
  const before=S.cleared;if(!await hit(n,{photo,marks,auto})){if(S.cleared!==before||S.done)return shut();$('confirm').disabled=false;$('shotMsg').textContent=msg}};
$('noPhoto').onclick=async()=>{const n=claim;shut();await hit(n)};
$('shotBack').onclick=()=>{shut();entry='';msg='';draw()};

/* ---- league mates' photos ---- */
async function openAlbum(id,name){
  const code=scope;$('albumHead').textContent=name;$('thumbs').replaceChildren();$('pic').hidden=true;$('picMarks').innerHTML='';$('albumMsg').textContent='Loading…';$('album').showModal();
  try{const d=await call(`proof?code=${code}&id=${id}`);
    if(!d.rounds.length){$('albumMsg').textContent=d.limit<N?"Nothing to see yet. A photo unlocks once you've finished that round yourself.":'No photos today.';return}
    const show=async(r,b)=>{for(const x of $('thumbs').children)x.setAttribute('aria-pressed',x===b);
      try{const q=await call(`proof?code=${code}&id=${id}&round=${r}`);if(b.getAttribute('aria-pressed')!=='true')return;$('pic').src='data:image/jpeg;base64,'+q.img;$('pic').hidden=false;$('picMarks').innerHTML=dots(q.marks);$('albumMsg').textContent=`Round ${r+1}, target ${q.target}: ${q.marks.map(m=>bed(...m)[0]).join(', ')}. ${q.auto?'Found automatically.':'Marked by hand.'}`}
      catch(e){$('albumMsg').textContent=e.message}};
    $('thumbs').replaceChildren(...d.rounds.map(r=>{const b=el('button',r+1);b.setAttribute('aria-label','Round '+(r+1));b.onclick=()=>show(r,b);return b}));
    show(d.rounds[0],$('thumbs').children[0])}
  catch(e){$('albumMsg').textContent=e.message}}
$('albumClose').onclick=()=>$('album').close();

/* ---- leaderboards and private leagues ---- */
let leagues=[],scope='',week=false,asked=0,only=store.get('daily-oche-only')==='1'; // scope '' is everyone, '+' is the add screen, otherwise a league code
function tabs(){
  $('tabs').replaceChildren(...[{code:'',name:'Everyone'},...leagues,{code:'+',name:'Add a league'}].map(l=>{const b=el('button',l.name);b.setAttribute('aria-pressed',scope===l.code);b.onclick=()=>{scope=l.code;tabs();$('rows').replaceChildren();$('note').textContent='';boards()};return b}));
  $('tabs').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'});
  $('only').hidden=scope==='+';$('only').setAttribute('aria-checked',only);$('add').hidden=scope!=='+';$('tools').hidden=$('view').hidden=!scope||scope==='+';if(scope==='+')$('boardHead').textContent='Private leagues'}
async function boards(){
  const mine=++asked,sc=scope;if(sc==='+'||!S)return;
  try{
    const d=await call((sc?'league?code='+encodeURIComponent(sc):'board?date='+S.date)+(only?'&confirmed=1':''));if(mine!==asked)return;
    const wk=sc&&week,rows=sc?d[wk?'week':'today']:d.rows;
    for(const b of $('view').children)b.setAttribute('aria-pressed',(b.dataset.w==='week')===week);
    $('boardHead').textContent=sc?d.name:'Today';
    $('rows').replaceChildren(...rows.map(x=>{const idle=!wk&&!x.cleared,li=el('li','',(x.bot?'bot ':'')+(x.me?'me ':'')+(!idle&&x.rank===1&&(!wk||x.points)?'first':'')),who=el('div','','who'),c=el('div','','sc');
      if(sc&&!wk&&x.photos){const b=el('button',x.name);b.setAttribute('aria-label',`${x.name}, see photos`);b.onclick=()=>openAlbum(x.id,x.name);who.append(b)}else who.append(x.name);
      if(x.bot)who.append(el('br'),el('small','Computer','tag'));
      else if(!wk&&x.cleared)who.append(x.photos>=x.cleared?el('small','Confirmed','yes'):el('small',x.photos?`Unconfirmed, ${x.cleared-x.photos} without a photo`:'Unconfirmed, no photos'));
      if(idle)c.append(el('small','Not started'));
      else c.append(el('span',wk?x.points:x.darts,'n'),el('small',wk?`${x.points===1?'point':'points'}, ${x.days} ${x.days===1?'day':'days'}`:x.cleared>=N?'darts':`darts, ${x.cleared} of ${N}`));
      if(d.owner&&!x.me&&!wk){const k=el('button','Remove','kick');k.setAttribute('aria-label','Remove '+x.name);k.onclick=async()=>{if(await ask(`Remove ${x.name} from ${d.name}?`,'Remove'))act('league/remove',{code:sc,id:x.id})};c.append(k)}
      li.append(el('span',idle?'–':x.bot?'':x.rank,'n'),who,c);return li}));
    $('points').textContent=sc?(wk?'Each day: 5 points for first, 3 for second, 2 for third, 1 for finishing. Monday to Sunday. ':'')+`League code: ${sc}`:'';
    $('note').textContent=only&&!rows.length?`No confirmed scores yet ${wk?'this week':'today'}. Photograph every hit to be the first.`:sc?(!only&&rows.length<2?"It's just you so far. Send your mates the invite.":''):d.players>100?`${d.players} players today. Showing the top 100.`:rows.some(x=>x.bot)?`${d.players} ${d.players===1?'player':'players'} today. Computer players are there to give you a score to beat. They don't take a place.`:rows.length?'':'Nobody is on the board yet. Finish a round and you will be.';
  }catch(e){if(mine!==asked)return;
    if(e.status===404&&sc){scope='';await loadLeagues();return boards()}
    if(e.status===410){await refresh();draw();return}
    $('note').textContent=e.message}}
async function loadLeagues(){if(S)try{leagues=(await call('leagues')).leagues}catch{}tabs()}
async function act(path,body){
  try{const d=await call(path,body);leagues=d.leagues;scope=d.code||(leagues.some(l=>l.code===scope)?scope:'');$('note').textContent='';tabs();await boards();return true}
  catch(e){toast(e.message,4000)}}
$('only').onclick=()=>{only=!only;store.set('daily-oche-only',only?'1':'0');$('only').setAttribute('aria-checked',only);boards()};
$('view').onclick=e=>{const w=e.target.dataset.w;if(w){week=w==='week';boards()}};
$('newForm').onsubmit=async e=>{e.preventDefault();if(await act('league/new',{name:$('lname').value}))$('lname').value=''};
$('joinForm').onsubmit=async e=>{e.preventDefault();if(await act('league/join',{code:$('lcode').value.trim()}))$('lcode').value=''};
$('leave').onclick=async()=>{const n=leagues.find(l=>l.code===scope)?.name;if(await ask(`Leave ${n}?`,'Leave'))act('league/remove',{code:scope})};
$('invite').onclick=()=>share(`Join my darts league, ${leagues.find(l=>l.code===scope)?.name}, on The Daily Oche`,location.origin+'/?join='+scope);
let invite=new URLSearchParams(location.search).get('join');
async function joinInvite(){if(!invite||!S)return;const c=invite;invite=null;history.replaceState(null,'','/');if(await act('league/join',{code:c}))toast(`You're in ${leagues.find(l=>l.code===c.toUpperCase())?.name}`)}

/* ---- name, devices, sharing ---- */
$('nameForm').onsubmit=async e=>{e.preventDefault();$('play').disabled=true;$('nameMsg').textContent='';
  try{const d=await call('player',{name:$('nick').value,...(S?{date:S.date}:{})});if(d.token)store.set(KEY,d.token);take(d);if(editing)toast('Name saved');editing=false;draw();scrollTo(0,0);setTimeout(warmUp,1500);await loadLeagues();await joinInvite();boards()}
  catch(x){$('nameMsg').textContent=x.message}
  $('play').disabled=false};
function naming(on){editing=on;$('nick').value=on?S.name:'';$('play').textContent=on?'Save name':"Play today's ten";$('pitch').hidden=on;$('nameBack').hidden=!on;$('nameMsg').textContent='';draw();scrollTo(0,0)}
$('rename').onclick=()=>{naming(true);$('nick').focus()};$('nameBack').onclick=()=>naming(false);
$('move').onclick=async()=>{if(await ask('Get a private link that signs your other device in as you? Anyone with the link can play as you.','Get link'))share(location.origin+'/#key='+store.get(KEY))};
$('share').onclick=()=>{const sq=r=>cost(r)<=9?'🟩':cost(r)<=18?'🟨':'🟥';share(`The Daily Oche, day ${S.day}: ${spent()} darts\n${S.rounds.map(sq).join('')}`,location.origin)};

/* ---- start up, keep fresh ---- */
async function wake(){
  if(document.hidden||busy||editing||!S||document.querySelector('dialog[open]')||!$('cheer').hidden)return;
  if(left('next')===0||Date.now()-at>6e4){const d=S.date;await refresh();if(S.date!==d){msg='';entry=''}draw()}
  if(view==='table')boards()}
setInterval(wake,20000);document.addEventListener('visibilitychange',wake);
{
  const k=/^#key=([0-9a-f]{48})$/.exec(location.hash);
  if(k){history.replaceState(null,'','/');if(!store.get(KEY)||await ask('Switch this device to the player in that link?','Switch'))store.set(KEY,k[1])}
  if(store.get(KEY))try{take(await call('state'));setTimeout(warmUp,2500)}catch(e){if(e.status!==401)$('nameMsg').textContent=e.message}
  if(invite&&!S){$('nickLabel').textContent='Pick a name to join the league';$('pitch').textContent="You've been invited to a private league. Everyone gets the same ten targets each day. Fewest darts wins."}
  booted=true;draw();await loadLeagues();await joinInvite();
}
