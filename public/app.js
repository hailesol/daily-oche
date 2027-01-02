import {ORDER,RINGS,HALF,bed,finish,fewest,fitsOut,isDouble} from './rules.js';
import {look,warmUp,choose,flatten} from './spot.js';
import {watch} from './watch.js';
import {call as shout,hush,calling,setCalling,revive} from './ref.js';
import {listener} from './listen.js';
import {localGames} from './local.js';
import {lobbies} from './lobby.js';
import {competitions} from './comps.js';
import {beCamera} from './camera.js';
import {fewest as canOut} from './rules.js';
const lensCode=new URLSearchParams(location.search).get('eye'); // this device is only the camera for a game elsewhere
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
  s+=`<circle r="16" fill="${route.includes('25')?'#ffe14a':'#12754a'}" stroke="#a89a84"/><circle r="7" fill="${route.includes('Bull')?'#ffe14a':'#d32b30'}" stroke="#a89a84"/>`;
  const by={};route.forEach((b,i)=>(by[b]??=[]).push(i+1));let k=0;
  for(const b of [...new Set(route)]){const [x,y]=(/^(25|Bull)$/.test(b)?[0,b==='25'?-34:0]:pt({T:100,D:161,S:130}[b[0]],ORDER.indexOf(+b.slice(1))*18).split(' ')).map(Number),w=by[b].length*8+8;
    s+=`<g class="pin" style="animation-delay:${.1+.12*k++}s"><rect x="${x-w}" y="${y-16}" width="${2*w}" height="32" rx="16" fill="#170c0b" stroke="#ffe14a" stroke-width="3"/><text x="${x}" y="${y}" dy=".34em" text-anchor="middle" font-family="Passion One,Impact,sans-serif" font-size="25" fill="#ffe14a">${by[b].join('+')}</text></g>`}
  return `<svg viewBox="-206 -206 412 412" role="img" aria-label="Dartboard. ${route.length?'Aim for '+route.join(', '):''}">${s}</svg>`}
$('heroBoard').innerHTML=$('bootBoard').innerHTML=board([]);

/* ---- talking to the server, which owns the game ---- */
/* the iPhone app adds the App Store, vibration and reminders; on the web these do nothing */
const bridge=window.webkit?.messageHandlers?.oche,SITE=bridge?'https://daily-oche.olih343.workers.dev':location.origin;
const native=(what,more={})=>bridge?bridge.postMessage({what,...more}):Promise.resolve(null);
const mem={},store={get(k){try{return localStorage.getItem(k)??mem[k]}catch{return mem[k]}},set(k,v){mem[k]=v;try{localStorage.setItem(k,v)}catch{}}};
const KEY='daily-oche-key';let camKey=null; // set when this device is only the camera for someone's game
let S=null,editing=false,view='home',today=null,entry='',msg='',busy=false,at=0,booted=false,lastErr=0; // at: when S arrived, for the countdowns
async function call(path,body){
  const h={},k=camKey||store.get(KEY);if(k)h.authorization='Bearer '+k;
  let r,d;
  try{r=await fetch('/api/'+path,body?{method:'POST',headers:{...h,'content-type':'application/json'},body:JSON.stringify(body)}:{headers:h});d=await r.json()}
  catch{throw Object.assign(new Error("Can't reach the game. Check your connection and try again."),{status:0})}
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong. Try again.'),{status:r.status});
  return d}
const take=d=>{S=d;at=Date.now();if(!d.past)today={S,at};store.set('oche-pro',d.pro?'1':'0');if(d.visits)plays[d.date]={date:d.date,darts:d.thrown,cleared:d.cleared,done:d.done,late:d.past};if(!camKey)store.set('daily-oche-been','1')};
const left=k=>Math.max(0,S[k]-(Date.now()-at));
const spent=()=>S.thrown,plain=b=>b[0]==='S'?b.slice(1):b,photographed=i=>!!S.photos?.includes(i);
const buzz=p=>{if(bridge)return void native('buzz',{hard:Array.isArray(p)?2:p>=30?1:0}).catch(()=>{});try{navigator.vibrate?.(p)}catch{}};
const dayName=(d,o={weekday:'short',day:'numeric',month:'short'})=>new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',...o}).format(new Date(d+'T12:00Z')).replace(',',''),shift=(d,n)=>new Date(Date.parse(d+'T12:00Z')+n*864e5).toISOString().slice(0,10);
const titled=()=>S.past?dayName(S.date,{weekday:'short',day:'numeric',month:'short',...(S.date.slice(0,4)===S.today.slice(0,4)?{}:{year:'numeric'})}):'Day '+S.day,nth=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');

/* ---- small pieces of interface ---- */
let toastT;function toast(t,ms=2600){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>$('toast').hidden=true,ms)}
function ask(text,yes,no='Cancel'){$('askText').textContent=text;$('askYes').textContent=yes;$('askNo').textContent=no;$('ask').returnValue='';$('ask').showModal();
  return new Promise(ok=>$('ask').addEventListener('close',()=>ok($('ask').returnValue==='yes'),{once:true}))}
$('askYes').onclick=()=>$('ask').close('yes');$('askNo').onclick=()=>$('ask').close('');
async function share(text,url){if(bridge)return void native('share',{text:url?text+'\n'+url:text}).catch(()=>{}); // the phone's own share sheet where there is one, otherwise copy
  if(navigator.share&&matchMedia('(pointer:coarse)').matches)try{await navigator.share({text:url?text+'\n'+url:text});return}catch(e){if(e.name==='AbortError')return}
  const all=url?text+'\n'+url:text;try{await navigator.clipboard.writeText(all);toast('Copied')}catch{toast(all,12000)}}
function cheer(n,darts){$('cheerN').textContent=n;$('cheerT').textContent=`checked out in ${darts} ${darts===1?'dart':'darts'}`;$('cheer').hidden=false;buzz([40,60,90]);
  return new Promise(ok=>{const end=()=>{clearTimeout(t);$('cheer').hidden=true;ok()},t=setTimeout(end,1300);$('cheer').onclick=end})}

/* ---- drawing ---- */
const DEPTH={home:0,games:0,table:0,you:0,setup:1,days:1,lobby:1,comps:1,comp:1.5,play:2,local:2},FREE=['games','setup','local','lobby','comps']; // FREE: open without an account
function slide(fn,from,to){ // deeper screens push in from the right, going back reverses it, and tabs cross-fade
  const a=DEPTH[from],b=DEPTH[to];if(from===to||!document.startViewTransition||matchMedia('(prefers-reduced-motion:reduce)').matches||document.hidden)return fn();
  document.documentElement.dataset.move=b>a?'in':b<a?'back':'tab';const t=document.startViewTransition(fn);t.ready.catch(()=>{});t.finished.catch(()=>{}).then(()=>delete document.documentElement.dataset.move)}
function go(v){
  if(v!=='play'&&S?.past&&today){({S,at}=today);linkedAt=0;msg=entry='';refresh().then(draw)} // a past challenge is only ever open on the play screen
  const from=view;slide(()=>{view=v;draw();$('main').scrollTo(0,0)},from,v);
  if(v!=='play'&&v!=='local')mic.stop();
  if(!S)return;if(v==='table'){if(from!=='table')day=null;boards()}if(v==='home')fillHome();if(v==='days')calendar();if(v==='comps'||v==='comp'||v==='games')comps.refresh().then(()=>{if(view==='games')draw()});if(v==='home')comps.refresh().then(comps.homeMatches);if(v==='play'&&!S.done)need()}
const need=()=>{if(S&&!S.done&&canOut(S.left))shout('r'+S.left)};
$('nav').onclick=e=>{const b=e.target.closest('button');if(b){buzz(8);if(view===b.dataset.v)$('main').scrollTo({top:0,behavior:'smooth'});else go(b.dataset.v)}};
function draw(){
  if(lensCode!==null)return;
  const on=!!S&&!editing,fin=on&&S.done,p=on&&view==='play';
  const free=!editing&&FREE.includes(view);$('boot').hidden=booted;$('games').hidden=view!=='games'||editing;$('setup').hidden=view!=='setup'||editing;$('local').hidden=view!=='local'||editing;$('lobby').hidden=view!=='lobby'||editing;$('comps').hidden=view!=='comps'||editing;$('comp').hidden=view!=='comp'||!on;
  document.body.dataset.view=free?view:on?(fin&&p?'over':view):'start';$('home').hidden=!on||view!=='home';$('days').hidden=!on||view!=='days';
  $('start').hidden=on||!booted||free;$('guest').hidden=editing;$('game').hidden=!p||fin;$('over').hidden=!p||!fin;$('table').hidden=!on||view!=='table';$('you').hidden=!on||view!=='you';$('nav').hidden=!on&&!['games','setup','lobby','comps'].includes(view)||editing||!!camKey||p&&!fin||view==='local';
  for(const b of $('nav').children)b.dataset.v===(view==='play'?S?.past?'games':'home':['days','setup','lobby','comps','comp'].includes(view)?'games':view)?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  if(view==='games'){local.hub();$('tile-lobby').querySelector('small').textContent=lobby.live()?'Your match is on. Tap to go back.':lobby.here()?'Your lobby is open.':'Your own lobby, your playlist, everyone on their own phone.';$('tile-lobby').classList.toggle('on',lobby.here());nowGames();const ci=comps.count(),ct=comps.todo();$('tile-comps').querySelector('small').textContent=ci?`${ci===1?'Someone wants':ci+' people want'} to play you.`:ct?`${ct} ${ct===1?'match':'matches'} for you to play.`:'Run your own 501 league or cup.';$('tile-comps').classList.toggle('on',!!ci);$('tile-comps').classList.toggle('locked',!proNow());$('tile-day').querySelector('small').textContent=S?S.done?`Done in ${S.thrown} darts`:S.visits?`Carry on, leg ${S.cleared+1} of ${N}`:'Same numbers for everyone. Fewest darts wins.':'Same numbers for everyone. Log in to play.';$('tile-past').querySelector('small').textContent=S?S.pro?'Play as many as you like.':`${S.free} of 3 free plays left today.`:'Every day you missed. Log in to play.'}
  if(view==='lobby')lobby.draw();if(view==='comps'||view==='comp'&&S)comps.draw();if(view==='setup')local.drawSetup();if(view==='local')local.draw();$('refOn').setAttribute('aria-checked',calling());
  if(!on)return;
  if(p&&!fin){
    const i=S.cleared,l=S.legs[i],n=S.left,way=finish(n);
    $('day').textContent=S.past?dayName(S.date,S.date.slice(0,4)===S.today.slice(0,4)?{weekday:'short',day:'numeric',month:'short'}:{day:'numeric',month:'short',year:'2-digit'}):titled();$('back').hidden=!!camKey;$('thrown').textContent=`${spent()} darts`;
    $('strip').innerHTML=Array.from({length:N},(_,k)=>`<li class="${k<i?(photographed(k)?'done':'loose'):k===i?'now':''}">${k<i?S.legs[k].darts:k+1}</li>`).join('');
    $('roundNo').textContent=n===l.start?`Leg ${i+1} of ${N}`:`Leg ${i+1} of ${N}, from ${l.start}`;$('target').textContent=n;
    $('route').innerHTML=way?way.map(b=>`<li>${plain(b)}</li>`).join(''):'<li>No finish from here</li>';
    const key=S.date+i+'/'+n;if($('board').dataset.k!==key){$('board').dataset.k=key;$('board').innerHTML=board(way||[])}
    $('gotit').textContent=way?`Checked out ${n}`:'Score first to leave a finish';$('gotit').disabled=!way;
    $('msg').textContent=msg||(l.darts?`${l.darts} darts in this leg so far.`:`Get ${n} down to zero, finishing on a double.`);
    $('entry').textContent=entry;pace()}
  if(p&&fin){
    $('overMore').textContent=S.past?'Play another':'Play a past challenge';const t=spent(),mx=Math.max(...S.legs.map(l=>l.darts)),key=S.date+t;
    if($('card').dataset.k!==key){$('card').dataset.k=key;
      $('overHead').textContent=`${titled()}, all ten checked out`;$('total').textContent=t;
      $('overSub').textContent=`darts, ${(t/N).toFixed(1)} a leg`;
      $('card').innerHTML=S.legs.map((l,k)=>`<div class="${photographed(k)?'':'loose'}"><b>${l.start}</b><i style="width:${100*l.darts/mx}%;animation-delay:${k*.04}s">${l.darts}</i></div>`).join('');
      $('key').hidden=S.photos.length>=N;placing()}
    clock()}
  if(view==='home')drawHome();
  $('proSay').textContent=S.pro?'You have Pro. Everything is open, with no limits.':'501 leagues, knockouts, playlists, Random ten and no limits.';$('proOpen').hidden=S.pro;
  $('secureMe').hidden=S.secure;$('youName').textContent=S.name;const st=S.stats;
  $('stats').replaceChildren(...[['Played',st.played],['Best',st.best??'–'],['Average',st.average??'–'],['Streak',st.streak]].map(([a,b])=>{const d=el('div');d.append(el('p',b),el('span',a));return d}))}
function pace(){$('undo').hidden=!left('undo')}
function clock(){if(S.past)return void($('next').textContent=S.pro?'':S.free?`${S.free} free past ${S.free===1?'challenge':'challenges'} left today`:'More free past challenges tomorrow');const m=Math.ceil(left('next')/6e4);$('next').textContent=`Next ten in ${Math.floor(m/60)}h ${m%60}m`}
setInterval(()=>{if(S&&!editing&&view==='play')S.done?clock():pace()},250);
async function placing(){$('place').textContent='';
  if(S.past){const w=S.would;if(w)$('place').textContent=w.live?`You came ${nth(w.rank)} of ${w.of} on the day`:`${nth(w.rank)} of ${w.of}, had you played on the day`;return}
  try{const d=await call('board?date='+S.date),m=d.rows.find(x=>x.me);if(m&&!S.past)$('place').textContent=d.players>1?`${nth(m.rank)} of ${d.players} so far today`:'First on the board today'}catch{}}

/* ---- play ---- */
const when=()=>'?date='+S.date+(S.past?'&past=1':'');
async function refresh(){const was=S?.date,mine=d=>{if(S&&S.date!==was)return true;take(d);return true}; // ignore an answer for a day that's no longer on screen
  try{return mine(await call('state'+(S?when():'')))}catch(e){if(e.status===410&&!S?.past){try{return mine(await call('state'))}catch{}}return false}}
async function send(path,body,ok){
  if(busy)return false;busy=true;let good=false;
  try{take(await call(path,{...body,date:S.date,...(S.past?{past:true}:{}),visits:S.visits}));entry='';msg=ok();good=true}
  catch(e){msg=e.message;lastErr=e.status;if([409,410,429].includes(e.status))await refresh();if(e.status===400||e.status===410)entry=''}
  busy=false;return good}
function shake(){$('pad').classList.remove('miss');void $('pad').offsetWidth;$('pad').classList.add('miss');buzz(60)}
async function enter(){
  if(!S||S.done||busy)return;
  if(entry===''){msg='Key in your three-dart total first.';return draw()}
  const n=+entry,was=S.left;
  if(n>180||IMPOSSIBLE.includes(n)){entry='';msg=`${n} can't be scored with three darts.`;draw();return shake()}
  if(n===was&&fewest(n))return openShot(n);
  const good=await send('visit',{score:n},()=>told(n,was));draw();if(good)scoreCall(n,was);if(good&&was-n<2)shake()}
const scoreCall=(n,was)=>shout(was-n<2?'bust':n,canOut(S.left)?'r'+S.left:null),legCall=i=>shout(S.done?'match':'leg'+(i+1),!S.done&&canOut(S.left)?'r'+S.left:null);
const told=(n,was)=>was-n<2?`Bust. Back to ${was}.`:n?`${n} scored, ${was-n} left.`:`Nothing scored, still ${was}.`;
async function checkout(n,darts,extra={}){const i=S.cleared,good=await send('visit',{score:n,out:true,darts,...extra},()=>'');
  if(good){shut();legCall(i);await cheer(n,S.legs[i].darts)}
  draw();return good}
function press(k){if(k==='Enter')return enter();msg='';
  if(k==='Backspace')entry=entry.slice(0,-1);else if(entry.length<3)entry=entry==='0'?k:entry+k;
  draw()}
$('keys').innerHTML=$('x-keys').innerHTML=['1','2','3','4','5','6','7','8','9','Backspace','0','Enter'].map(k=>`<button type="button" data-k="${k}" ${k==='Enter'?'class="go"':''} ${k==='Backspace'?'aria-label="Delete digit"':''}>${k==='Backspace'?'Del':k}</button>`).join('');
// scoring by voice, in today's ten and in every other game
const mic=listener({toast,heard:(w,t)=>view==='local'?local.voice(w,t):view==='play'?said(w):false,show(on,text){for(const k of ['locMic','micBtn'])$(k).setAttribute('aria-pressed',on);for(const k of ['locEar','gameEar']){$(k).hidden=!on;$(k).textContent=text?`“${text}”`:'Listening. Just say your score.'}}});
$('micBtn').onclick=()=>{buzz(8);mic.toggle()};
function said(w){if(!S||S.done||busy||document.querySelector('dialog[open]')||!$('cheer').hidden)return false;
  if(w.t==='undo'){if($('undo').hidden)return false;$('undo').click();return true}
  if(w.t==='out'){if(!fewest(S.left))return false;openShot(S.left);return true}
  if(w.t==='bust'){const n=S.left;send('visit',{score:n},()=>`Bust. Back to ${n}.`).then(ok=>{draw();if(ok){shout('bust',canOut(S.left)?'r'+S.left:null);shake()}});return true}
  if(w.t!=='score')return false;entry=String(w.n);enter();return true}
$('keys').onclick=e=>{const b=e.target.closest('button');if(b){buzz(8);press(b.dataset.k)}};
$('gotit').onclick=()=>{if(!busy&&fewest(S.left))openShot(S.left)};
addEventListener('keydown',e=>{if(view==='local'&&!document.querySelector('dialog[open]')&&!(e.target.closest('button')&&e.key==='Enter')&&(/^[0-9]$/.test(e.key)||e.key==='Backspace'||e.key==='Enter')&&!e.metaKey&&!e.ctrlKey&&local.press(e.key))return e.preventDefault();if(!S||editing||view!=='play'||S.done||!$('cheer').hidden||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input')||e.target.closest('button')&&e.key==='Enter')return;
  if(/^[0-9]$/.test(e.key)||e.key==='Backspace'||e.key==='Enter'){e.preventDefault();press(e.key)}});
$('undo').onclick=async()=>{hush();linkedAt=Date.now();await send('undo',{},()=>'Taken back. Key in the right total.');draw()};

/* ---- photo of a checkout ---- */
let used=0,fixing=null,stream=null,claim=0,marks=[],zoom=null,scan=0,turn=0,auto=false,found=true,proofFor=null; // proofFor: another game wants a checked finish back from the photo screen
$('guide').innerHTML=RINGS.slice(1).map(r=>`<circle class="w" r="${r}"/>`).join('')+ORDER.map((n,i)=>`<path d="M${pt(16,i*18+9)}L${pt(170,i*18+9)}"/><text x="${pt(189,i*18).split(' ')[0]}" y="${pt(189,i*18).split(' ')[1]}" dy=".34em">${n}</text>`).join('')+'<g></g>';
const dots=(m,k=1)=>m.map(([x,y])=>`<circle cx="${+x}" cy="${+y}" r="${10/k}" fill="none" stroke="#000" stroke-width="${6/k}"/><circle cx="${+x}" cy="${+y}" r="${10/k}" fill="none" stroke="#ffe14a" stroke-width="${3.2/k}"/><circle cx="${+x}" cy="${+y}" r="${1.7/k}" fill="#ffe14a"/>`).join('');
const pixels=c=>c.getContext('2d',{willReadFrequently:true});
const canvas=n=>pixels(Object.assign(document.createElement('canvas'),{width:n,height:n})),tiny=canvas(212),input=canvas(640);
function stop(){clearInterval(scan);stream?.getTracks().forEach(t=>t.stop());stream=null}
const shut=()=>{turn++;stop();fixing=null;if($('shot').open)$('shot').close()};
const answer=v=>{const f=proofFor;proofFor=null;shut();f?.(v)};
$('shot').addEventListener('close',()=>{turn++;stop();if(proofFor&&!$('shot').open)answer(null)});
const least=()=>Math.max(fewest(claim),marks.length);
function usedRow(){const lo=least();if(used&&used<lo)used=lo;if(lo===3)used=3;$('used').hidden=!!fixing;
  for(const b of $('used').querySelectorAll('button')){const v=+b.dataset.n;b.disabled=v<lo;b.setAttribute('aria-pressed',v===used)}}
$('used').onclick=e=>{const v=+e.target.dataset.n;if(v){used=v;paint()}};
const photo=n=>new Promise(ok=>{proofFor=ok;openShot(n)});
async function openShot(n){$('noPhoto').hidden=!!proofFor;claim=n;used=0;marks=[];$('shotHead').textContent=`${n} checkout!`;$('shot').showModal();warmUp();await aim()}
async function aim(){
  if(fixing)return;
  const t=++turn;marks=[];auto=false;zoomTo(null);$('cam').hidden=false;$('still').hidden=true;$('sweep').hidden=true;$('aimBtns').hidden=false;$('markBtns').hidden=true;$('frame').className='frame';$('snap').disabled=true;paint();
  $('shotMsg').textContent='Opening the camera…';stop();
  try{if(!navigator.mediaDevices?.getUserMedia)throw 0;
    const st=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:1280}}});
    if(t!==turn||!$('shot').open){st.getTracks().forEach(x=>x.stop());return}
    stream=st;$('cam').srcObject=stream;await $('cam').play();$('snap').disabled=false;guide();scan=setInterval(guide,250)}
  catch{if(t===turn)$('shotMsg').textContent=`The camera didn't open. Allow it in your browser's settings, ${proofFor?'':'or continue without a photo.'}`.replace(/, $/,'.')+(proofFor?' This match needs a photo of every checkout. You can also go back and link another phone with the camera button.':'')}}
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
      marks=choose(r.darts,claim,(m,c)=>m.length>=fewest(c)&&fitsOut(m,c)).map(d=>d.tip.map(v=>Math.round(v*10)/10));auto=marks.length>0;if(auto&&!used)used=least()}}
  catch{if(t!==turn)return}
  clearTimeout(late);$('sweep').hidden=true;$('markBtns').hidden=false;if(auto)buzz(20);paint()};
function zoomTo(p){zoom=p;$('lens').style.transformOrigin=p?`${50+50*p[0]/HALF}% ${50+50*p[1]/HALF}%`:'';$('lens').style.transform=p?'scale(3.5)':''}
function paint(){$('guide').querySelector('g').innerHTML=dots(marks,zoom?2:1);usedRow();
  if($('markBtns').hidden)return;
  const sum=marks.reduce((a,m)=>a+bed(...m)[1],0);
  const ok=fixing||marks.length>0&&fitsOut(marks,claim),names=marks.map(m=>bed(...m)[0]).join(', ');
  $('confirm').disabled=!ok||!!zoom||!fixing&&!used;$('clear').textContent=zoom?'Zoom out':'Clear marks';$('clear').disabled=!zoom&&!marks.length;$('confirm').textContent=fixing?`Use ${sum}`:'Confirm checkout';$('retake').hidden=!!fixing;
  $('shotMsg').textContent=fixing&&!zoom?(names?`${names}. That's ${sum}. Tap a wrong one to fix it, or near one I missed.`:'Tap near each dart to mark it.'):zoom?'Tap where the point goes in. Tap a ring to remove it.'
    :!marks.length?(found?"I couldn't pick out your darts. Tap near each one to mark it.":"I couldn't read the board. A retake will work better, or tap near each dart to mark it.")
    :ok?`${auto?'Found ':''}${names}. That's ${claim}${used?'.':', now say how many darts you used.'}`
    :`${auto?'Found ':''}${names}, which isn't ${sum===claim?'a finish on a double':claim}. Tap the wrong one${marks.length<3?', or one I missed,':''} to fix it.`}
$('frame').onclick=e=>{if($('markBtns').hidden||busy)return;
  const b=$('lens').getBoundingClientRect(),p=[((e.clientX-b.left)/b.width*2-1)*HALF,((e.clientY-b.top)/b.height*2-1)*HALF].map(v=>Math.round(v*10)/10);
  if(!zoom)zoomTo(p);
  else{const far=m=>Math.hypot(m[0]-p[0],m[1]-p[1]),near=[...marks].sort((a,b)=>far(a)-far(b))[0];auto=false;
    if(near&&far(near)<3.5)marks=marks.filter(m=>m!==near); // tapping a ring removes it
    else{if(marks.length===3)marks=marks.filter(m=>m!==near);marks=[...marks,p];zoomTo(null)}} // a fourth mark replaces the nearest
  paint()};
$('clear').onclick=()=>{if(zoom)zoomTo(null);else{marks=[];auto=false;found=true}paint()};$('retake').onclick=aim;
$('confirm').onclick=async()=>{if(fixing){const f=fixing,m=marks;shut();return f(m)}
  if(proofFor)return answer({marks,used,auto});const n=claim;$('confirm').disabled=true;$('shotMsg').textContent='Saving…';
  const before=S.cleared;if(!await checkout(n,used,{marks,auto})){if(S.cleared!==before||S.done)return shut();$('confirm').disabled=false;$('shotMsg').textContent=msg}};
$('noPhoto').onclick=async()=>{if(!used){$('shotMsg').textContent='First say how many darts you used.';$('used').classList.remove('nudge');void $('used').offsetWidth;$('used').classList.add('nudge');return}const n=claim,d=used;shut();await checkout(n,d)};
$('notDouble').onclick=async()=>{if(proofFor)return answer('bust');const n=claim;shut();await send('visit',{score:n},()=>`Bust, it has to finish on a double. Back to ${n}.`);draw();shout('bust',canOut(S.left)?'r'+S.left:null);shake()};
$('shotBack').onclick=()=>{if(fixing){const f=fixing;shut();return f(null)}if(proofFor)return answer(null);shut();entry='';msg='';draw()};

/* ---- auto-score: a camera that stays put and reads every visit ---- */
let eye=null,liveStream=null,lock=null,wakeT=0;
let inBoard=null,peak=null,scored=false,sending=false,off=0; // off: darts this visit that missed the board or fell out; what is in the board now, the fullest it has been this visit, and whether that visit is already in
const sumOf=d=>d.reduce((a,m)=>a+bed(...m)[1],0),beds=d=>d.map(m=>bed(...m)[0]);
const say=(...c)=>shout(...c),wants=()=>S.done||!canOut(S.left)?null:'r'+S.left;
const status=t=>$('liveMsg').textContent=t;
function drawLive(){const d=inBoard?beds(inBoard.darts):[],in_=inBoard&&!scored?sumOf(inBoard.darts):0,rest=S.left-in_,slots=[...d,...Array(off).fill('Miss')],way=rest>1&&slots.length<3&&!scored?finish(rest):rest>1?finish(rest):null;
  $('liveRound').textContent=S.done?'All ten checked out':`Leg ${S.cleared+1} of ${N}, ${spent()} darts`;$('liveTarget').textContent=S.done?spent():rest===0&&inBoard?.dbl?0:rest<2?'Bust':rest;
  $('liveRoute').textContent=S.done?'darts today':way?way.map(plain).join('  '):rest>1?'No finish from here':'';
  $('liveDarts').replaceChildren(...[0,1,2].map(k=>el('li',slots[k]??'',slots[k]?'in':'')));
  const back=!peak&&!off&&lastIn&&left('undo')>0;$('liveFix').textContent=scored||back?'Undo that score':'Fix it';$('liveFix').disabled=S.done||(scored||back?!left('undo'):!(inBoard||peak));$('liveMiss').disabled=scored||S.done||slots.length>=3||rest<2}
function cameraReady(){$('autoPick').hidden=false;$('autoPair').hidden=true;$('useOther').hidden=!!camKey;$('useThis').textContent=camKey?`Start scoring for ${S.name}`:"Use this device's camera";$('auto').showModal()}
$('autoBtn').onclick=cameraReady;$('autoClose').onclick=()=>$('auto').close();
async function startCam(id){
  liveStream?.getTracks().forEach(t=>t.stop());eye?.stop();
  liveStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(id?{deviceId:{exact:id}}:{facingMode:{ideal:'environment'}}),width:{ideal:1920},height:{ideal:1080}}});
  $('liveCam').srcObject=liveStream;await $('liveCam').play();
  const cams=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'),now=liveStream.getVideoTracks()[0].getSettings().deviceId;
  $('livePick').hidden=cams.length<2;$('livePick').replaceChildren(...cams.map((c,i)=>{const o=el('option',c.label||`Camera ${i+1}`);o.value=c.deviceId;o.selected=c.deviceId===now;return o}));
  $('liveView').classList.remove('ok');status('Looking for your board…');
  eye=watch($('liveCam'),{found(){$('liveView').classList.add('ok');if(!inBoard)status('Got your board. Throw when you like.')},lost(){$('liveView').classList.remove('ok');status("I can't see your board. Get the whole of it in view, with the 20 at the top and good light on it.")},
    trouble(){status('The dart spotter is still loading, or lost its connection. Trying again…')},board:seenBoard})}
$('livePick').onchange=e=>startCam(e.target.value).catch(()=>status("That camera didn't open. Pick another."));
async function awake(){try{lock=await navigator.wakeLock?.request('screen')}catch{}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('live').open)awake()});
$('useThis').onclick=async()=>{$('auto').close();inBoard=peak=null;scored=false;off=0;$('liveVoice').textContent=calling()?'Referee on':'Referee off';$('live').showModal();drawLive();status('Opening the camera…');awake();
  say('on',wants());
  try{if(!navigator.mediaDevices?.getUserMedia)throw 0;await startCam()}catch{status("The camera didn't open. Allow it in your browser's settings, then try again.")}};
$('liveStop').onclick=()=>$('live').close();
$('live').addEventListener('close',()=>{clearTimeout(ghostT);ghosts=[];lastIn=null;eye?.stop();eye=null;liveStream?.getTracks().forEach(t=>t.stop());liveStream=null;lock?.release?.();lock=null;hush();draw()});
$('liveVoice').onclick=()=>{setCalling(!calling());$('liveVoice').textContent=calling()?'Referee on':'Referee off';$('liveVoice').setAttribute('aria-pressed',calling())};
let ghosts=[],lastIn=null,done={darts:[],at:0},ghostT=0;
const near=(a,b,by)=>Math.hypot(a[0]-b[0],a[1]-b[1])<by;
async function seenBoard(b){
  clearTimeout(ghostT);if(S.done||sending)return;
  ghosts=ghosts.filter(g=>b.darts.some(d=>near(d,g,6)));b={...b,darts:b.darts.filter(d=>!ghosts.some(g=>near(d,g,6)))}; // marks on the board that were never darts
  if(!scored&&b.darts.length&&b.darts.length===done.darts.length&&Date.now()-done.at<9000&&b.darts.every(d=>done.darts.some(g=>near(d,g,4)))){scored=true;peak=b} // an arm was in the way: these are already in
  if(scored&&b.darts.length===1&&peak?.darts.length>1)ghostT=setTimeout(()=>{ghosts.push(...b.darts);eye?.again()},7000);
  const was=inBoard?.darts||[],had=was.length,n=b.darts.length,fresh=b.darts.filter(d=>!was.some(g=>near(d,g,8)));
  b.dbl=n===had+1&&fresh.length===1?isDouble(fresh[0]):n===had&&inBoard?.dbl!==undefined&&!fresh.length?inBoard.dbl:b.darts.some(isDouble); // the last dart in has to be the double
  inBoard=b;
  if(!n){ // darts are out: a visit not yet scored goes in now
    if(peak&&!scored)await score(peak);if(peak)off=0;peak=null;scored=false;inBoard=null;if(!S.done){status('Board clear. Throw when you like.');drawLive()}return}
  if(scored)return drawLive();
  if(!peak||n>=peak.darts.length)peak=b;
  drawLive();if(peak!==b)return;await judge(b,n===had&&b.change>2)}
async function judge(b,odd){const n=b.darts.length+off,s=sumOf(b.darts),rest=S.left-s,check="I'm not certain about this one. Check it before you pull your darts.";
  if(rest===0&&b.dbl&&fewest(s)){if(b.sure)return score(b);status(`${s} checkout? ${check}`);return say('check')}
  if(rest<2){status(b.sure?'Bust. Pull your darts.':`Bust? ${check}`);return say(b.sure?'bust':'check')}
  if(n>=3){status(`${s} scored, ${rest} left. ${b.sure?'Pull your darts to save it, or fix it first.':check}`);return say(b.sure?s:'check')}
  status(odd?"Something changed, but I still see the same darts. If I've missed one, fix it.":`${s} so far, ${rest} left.`)}
function photoOf(b){const c=canvas(PX),x=canvas(640);x.putImageData(new ImageData(new Uint8ClampedArray(b.pixels),640,640),0,0);c.drawImage(x.canvas,0,0,PX,PX);
  const im=c.getImageData(0,0,PX,PX);im.data.set(flatten(im.data,PX,b.h));c.putImageData(im,0,0);return c.canvas}
async function score(b,byHand=false){
  if(sending||scored)return;sending=true;const s=sumOf(b.darts),i=S.cleared,was=S.left,n=Math.min(3,b.darts.length+off),isHit=s===was&&b.dbl&&fewest(s)>0&&n>=fewest(s);scored=b.darts.length>0;done={darts:b.darts,at:Date.now()};
  status('Saving…');let proof=isHit?{marks:b.darts,auto:!byHand}:{},good;
  while(!(good=await send('visit',{score:s,...(isHit?{out:true,darts:n}:{}),...proof},()=>told(s,was)))){
    if(lastErr===400&&proof.marks){proof={};continue} // the score still counts, as unconfirmed
    if(!$('live').open||lastErr&&lastErr<500)break;
    status(`Couldn't save ${s}. Hold on, trying again…`);await new Promise(r=>setTimeout(r,3000))}
  sending=false;eye?.again(); // look afresh: the darts may have come out while that was saving
  if(!good){scored=false;drawLive();return status(msg)}
  lastIn={...b,off:b.darts.length?off:0};setTimeout(()=>{if($('live').open)drawLive()},20500);drawLive();$('liveInfo').classList.toggle('hit',isHit);
  if(isHit){const d=S.legs[i].darts;buzz([40,60,90]);status(S.done?`That's all ten, in ${spent()} darts.`:`${s} checked out in ${d} darts. Next, ${S.left}.`);legCall(i);setTimeout(()=>$('liveInfo').classList.remove('hit'),2500)}
  else{status(told(s,was));say(n>=3||was-s<2?null:s,wants())}}
$('liveMiss').onclick=async()=>{off++;const b=inBoard?.darts.length?inBoard:peak;
  if(b){drawLive();return judge(b)}
  if(off<3){drawLive();return status(`${off} off the board.`)}
  peak=inBoard=null;await score({darts:[],dbl:false});off=0;drawLive()};
async function openFix(b,done){ // tap the darts right, on the picture, or on a drawn board when the camera is another device
  marks=[...b.darts];auto=false;claim=0;zoomTo(null);const x=pixels($('still'));x.fillStyle='#170c0b';x.fillRect(0,0,PX,PX);
  if(b.pixels)x.drawImage(photoOf(b),0,0);else{const i=new Image(),w=PX*412/424;i.src='data:image/svg+xml,'+encodeURIComponent(board([]).replace('<svg ',`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" `));await i.decode().catch(()=>{});x.drawImage(i,(PX-w)/2,(PX-w)/2,w,w)}
  $('cam').hidden=true;$('still').hidden=false;$('sweep').hidden=true;$('aimBtns').hidden=true;$('markBtns').hidden=false;$('frame').className='frame marking';$('shotHead').textContent='Fix this visit';
  fixing=done;$('shot').showModal();paint()}
$('liveFix').onclick=async()=>{let b=inBoard?.darts.length?inBoard:peak||inBoard;const back=scored||!peak&&lastIn&&left('undo')>0;
  if(back){b=lastIn;if(sending)return;sending=true;const ok=await send('undo',{},()=>'');sending=false;if(!ok)return status(msg);scored=false;lastIn=null;off=b.off||0;$('liveInfo').classList.remove('hit');drawLive();if(!b.pixels){status('Taken back. Throw when you like.');return}}
  if(!b)return;const held=!!inBoard?.darts.length;
  openFix(b,async m=>{if(!m&&!back)return;off=Math.min(off,3-(m||b.darts).length);await score({...b,darts:m||b.darts,dbl:(m||b.darts).some(isDouble)},!!m);if(!held){scored=false;done={darts:[],at:0};peak=null;off=0;drawLive()}})};

/* a second device as the camera: this one shows a code, then follows along */
let linkedAt=0,pairT=0,pairUrl='';
$('useOther').onclick=async()=>{$('autoPick').hidden=true;$('autoPair').hidden=false;$('qr').replaceChildren();$('pairMsg').textContent='Getting a code…';clearInterval(pairT);
  try{const {code}=await call('pair',{});pairUrl=SITE+'/?cam='+code+(S.past?'&day='+S.date:'');
    if(!window.qrcode)await new Promise((ok,no)=>document.head.append(Object.assign(document.createElement('script'),{src:'vendor/qrcode-1.4.4.js',onload:ok,onerror:no})));
    const q=window.qrcode(0,'M');q.addData(pairUrl);q.make();$('qr').innerHTML=q.createSvgTag({scalable:true,margin:0});$('pairMsg').textContent='Waiting for the other phone. The code lasts ten minutes.';
    pairT=setInterval(async()=>{if(!$('auto').open)return clearInterval(pairT);try{if((await call('pair?code='+code)).linked){clearInterval(pairT);$('auto').close();linkedAt=Date.now();toast('Camera linked. Just throw.',4000);draw()}}catch{}},2500)}
  catch(e){$('pairMsg').textContent=e.message||"Couldn't make a code. Try again."}};
$('pairCopy').onclick=()=>share('Open this on the phone that will watch the board',pairUrl);
setInterval(async()=>{ // follow the linked camera, and give up after twenty quiet minutes
  const on=linkedAt&&Date.now()-linkedAt<12e5;$('autoBtn').classList.toggle('on',!!on);$('autoLabel').textContent=on?'Camera linked':'Auto-score';if(!on){linkedAt=0;return}
  if(document.hidden||busy||editing||!S||view!=='play'||document.querySelector('dialog[open]')||!$('cheer').hidden)return;
  const v=S.visits,c=S.cleared,d=S.date;await refresh();if(S.visits===v&&S.date===d)return;linkedAt=Date.now();
  if(S.cleared>c&&S.date===d){msg='';entry='';await cheer(S.legs[c].start,S.legs[c].darts)}
  else if(S.visits>v&&S.date===d){const x=S.legs[S.cleared].scores.at(-1);msg=x.bust?`Bust. Back to ${S.left}.`:`${x.s} scored, ${S.left} left.`}
  draw()},3000);

/* ---- leaderboards and private leagues ---- */
let leagues=[],scope='',week=false,asked=0,only=store.get('daily-oche-only')==='1',day=null,shownDay=null; // day: an earlier one being looked at, or null for today.
// scope '' is everyone, '+' is the add screen, otherwise a league code
function tabs(){
  $('tabs').replaceChildren(...[{code:'',name:'Everyone'},...leagues,{code:'+',name:'Add a league'}].map(l=>{const b=el('button',l.name);b.setAttribute('aria-pressed',scope===l.code);b.onclick=()=>{if(l.code==='+'&&!S.pro)return openPro('Private leagues come with Pro.');scope=l.code;tabs();$('rows').replaceChildren();$('note').textContent='';boards()};return b}));$('flick').hidden=scope==='+';if(scope==='+')$('dNow').hidden=true;
  $('tabs').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'});
  $('only').hidden=scope==='+';$('only').setAttribute('aria-checked',only);$('add').hidden=scope!=='+';$('tools').hidden=$('view').hidden=!scope||scope==='+';if(scope==='+')$('boardHead').textContent='Private leagues'}
const weekOf=d=>shift(d,-((new Date(d+'T12:00Z').getUTCDay()+6)%7));
function flick(d,wk){ // the day or week on show, and whether there's one either side
  const now=d.now,m=weekOf(d.date),short={day:'numeric',month:'short'},last=shift(now,-1);shownDay={...d,wk};
  $('dName').textContent=wk?m===weekOf(now)?'This week':m===shift(weekOf(now),-7)?'Last week':`${dayName(m,short)} to ${dayName(shift(m,6),short)}`:d.date===now?'Today':d.date===last?'Yesterday':dayName(d.date);
  $('dPrev').disabled=wk?m<=weekOf(d.first):d.date<=d.first;$('dNext').disabled=wk?m>=weekOf(now):d.date>=now;$('dNow').hidden=wk?m===weekOf(now):d.date===now;$('dNow').textContent=wk?'Back to this week':'Back to today'}
function step(n){const d=shownDay;if(!d||$(n<0?'dPrev':'dNext').disabled)return;let to=shift(d.date,n*(d.wk?7:1));if(to<d.first)to=d.first;if(to>=d.now)to=null;day=to;buzz(8);flick({...d,date:to||d.now},d.wk);boards()}
$('dPrev').onclick=()=>step(-1);$('dNext').onclick=()=>step(1);$('dNow').onclick=()=>{day=null;buzz(8);boards()};
{let x=0,y=0;$('rows').addEventListener('touchstart',e=>{x=e.touches[0].clientX;y=e.touches[0].clientY},{passive:true});$('rows').addEventListener('touchend',e=>{const t=e.changedTouches[0],dx=t.clientX-x,dy=t.clientY-y;if(x>28&&Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy))step(dx>0?-1:1)})} // swipe the list too, but leave the screen edge to the phone's own back swipe
async function boards(){
  const mine=++asked,sc=scope;if(sc==='+'||!S)return;
  try{
    const d=await call((sc?'league?code='+encodeURIComponent(sc):'board?')+(day?'&date='+day:'')+(only?'&confirmed=1':''));if(mine!==asked)return;
    const wk=sc&&week,rows=sc?d[wk?'week':'today']:d.rows;
    for(const b of $('view').children)b.setAttribute('aria-pressed',(b.dataset.w==='week')===week);
    $('boardHead').textContent=sc?d.name:'Daily ten';flick(d,!!wk);const old=d.date!==d.now,when=wk?weekOf(d.date)===weekOf(d.now)?'this week':'that week':old?'that day':'today';
    $('rows').replaceChildren(...rows.map(x=>{const idle=!wk&&!x.cleared,li=el('li','',(x.bot?'bot ':'')+(x.me?'me ':'')+(!idle&&x.rank===1&&(!wk||x.points)?'first':'')),who=el('div','','who'),c=el('div','','sc');
      const hid=hidden.includes(x.name);who.append(hid?'Hidden player':x.name);if(!x.me&&!x.bot&&!hid)who.onclick=()=>report(x.name);
      if(x.bot)who.append(el('br'),el('small','Computer','tag'));
      else if(!wk&&x.cleared)who.append(x.photos>=x.cleared?el('small','Confirmed','yes'):el('small',x.photos?`Unconfirmed, ${x.cleared-x.photos} without a photo`:'Unconfirmed, no photos'));
      if(idle)c.append(el('small',old?"Didn't play":'Not started'));
      else c.append(el('span',wk?x.points:x.darts,'n'),el('small',wk?`${x.points===1?'point':'points'}, ${x.days} ${x.days===1?'day':'days'}`:x.cleared>=N?'darts':`darts, ${x.cleared} of ${N}`));
      if(d.owner&&!x.me&&!wk){const k=el('button','Remove','kick');k.setAttribute('aria-label','Remove '+x.name);k.onclick=async()=>{if(await ask(`Remove ${x.name} from ${d.name}?`,'Remove'))act('league/remove',{code:sc,id:x.id})};c.append(k)}
      li.append(el('span',idle?'–':x.bot?'':x.rank,'n'),who,c);return li}));
    $('points').textContent=sc?(wk?'Each day: 5 points for first, 3 for second, 2 for third, 1 for finishing. Monday to Sunday. ':'')+`League code: ${sc}`:'';
    $('note').textContent=only&&!rows.length?when.startsWith('that')?`No confirmed scores ${when}.`:`No confirmed scores yet ${when}. Photograph every checkout to be the first.`:sc?(!only&&rows.length<2?"It's just you so far. Send your mates the invite.":''):d.players>100?`${d.players} players ${when}. Showing the top 100.`:rows.some(x=>x.bot)?`${d.players} ${d.players===1?'player':'players'} ${when}. Computer players are there to give you a score to beat. They don't take a place. Tap a name to report it.`:rows.length?'Tap a name to report it.':old?'Nobody played that day.':'Nobody is on the board yet. Check out a leg and you will be.';
  }catch(e){if(mine!==asked)return;
    if(e.status===400&&day){day=null;return boards()}
    if(e.status===404&&sc){scope='';await loadLeagues();return boards()}
    if(e.status===410){await refresh();draw();return}
    $('note').textContent=e.message}}
const hidden=JSON.parse(store.get('daily-oche-hidden')||'[]');
async function report(name){if(!await ask(`Report the name "${name}"? It's hidden from you straight away and checked by whoever runs the game.`,'Report'))return;
  try{await call('report',{name});hidden.push(name);store.set('daily-oche-hidden',JSON.stringify(hidden));toast('Reported');boards()}catch(e){toast(e.message,4000)}}
async function loadLeagues(){if(S)try{leagues=(await call('leagues')).leagues}catch{}tabs()}
async function act(path,body){
  try{const d=await call(path,body);leagues=d.leagues;scope=d.code||(leagues.some(l=>l.code===scope)?scope:'');$('note').textContent='';tabs();await boards();return true}
  catch(e){if(e.status===402)openPro(e.message);else toast(e.message,4000);return e.status}}
$('only').onclick=()=>{only=!only;store.set('daily-oche-only',only?'1':'0');$('only').setAttribute('aria-checked',only);boards()};
$('view').onclick=e=>{const w=e.target.dataset.w;if(w){week=w==='week';boards()}};
$('newForm').onsubmit=async e=>{e.preventDefault();if(await act('league/new',{name:$('lname').value})===true)$('lname').value=''};
$('joinForm').onsubmit=async e=>{e.preventDefault();if(await act('league/join',{code:$('lcode').value.trim()})===true)$('lcode').value=''};
$('leave').onclick=async()=>{const n=leagues.find(l=>l.code===scope)?.name;if(await ask(`Leave ${n}?`,'Leave'))act('league/remove',{code:scope})};
$('invite').onclick=()=>share(`Join my darts league, ${leagues.find(l=>l.code===scope)?.name}, on The Oche`,SITE+'/?join='+scope);
let invite=new URLSearchParams(location.search).get('join');
async function joinInvite(){if(!invite||!S)return;const c=invite;invite=null;history.replaceState(null,'','/');const r=await act('league/join',{code:c});if(r===402)invite=c;if(r===true)toast(`You're in ${leagues.find(l=>l.code===c.toUpperCase())?.name}`)}

/* ---- home ---- */
const still=matchMedia('(prefers-reduced-motion:reduce)');let leg=0,shownLeg='',homeBoard=null,plays={};
function darts(route){ // the suggested darts, seen from the oche
  const seen={};return route.map((b,i)=>{let [x,y]=(b==='Bull'||b==='25'?[0,b==='25'?-11:0]:pt({T:100,D:161,S:130}[b[0]],ORDER.indexOf(+b.slice(1))*18).split(' ')).map(Number);const k=seen[b]=(seen[b]??-1)+1;x+=k*13;y-=k*9;
    return `<g class="dart" style="animation-delay:${.35+.5*i}s"><g transform="translate(${x} ${y}) rotate(${(i*37+x)%50-25})"><path d="M-15-15L15 15M15-15L-15 15" stroke="#170c0b" stroke-width="11" stroke-linecap="round"/><path d="M-15-15L15 15M15-15L-15 15" stroke="#f7ead0" stroke-width="5.500" stroke-linecap="round"/><circle r="5" fill="#170c0b"/><circle r="2.500" fill="#ffe14a"/></g></g>`}).join('')}
function litBoard(route,thrown=true){return board(route).replace(/<g class="pin"[\s\S]*?<\/g>/g,'').replace('</svg>',(thrown?darts(route):'')+'</svg>')}
function showLeg(){const l=S.legs[S.done?leg%N:S.cleared],n=S.done?l.start:S.left,key=S.date+n+'/'+(S.done?leg%N:'');if(shownLeg===key)return;shownLeg=key;
  const way=finish(n);$('hBoard').innerHTML=litBoard(way||[]);
  $('hCap').textContent=S.done?`Leg ${leg%N+1}: ${n} in ${l.darts} ${l.darts===1?'dart':'darts'}`:way?`Try ${way.map(plain).join(', ')}`:'Score first to leave a finish'}
$('hBoard').onclick=()=>{if(S.done){leg++;showLeg()}else go('play')};
setInterval(()=>{if(S?.done&&view==='home'&&!document.hidden&&!still.matches&&!document.querySelector('dialog[open]')&&$('main').scrollTop<innerHeight){leg++;showLeg()}},4200);
function tick(){if(!S||view!=='home'||editing)return;const s=Math.ceil(left('next')/1000),z=n=>String(n).padStart(2,'0');$('hNext').textContent=`Next ten in ${z(s/3600|0)}:${z((s/60|0)%60)}:${z(s%60)}`}
setInterval(tick,1000);
function drawHome(){
  const begun=S.visits>0;$('hDay').textContent=`Day ${S.day}, ${dayName(S.date,{day:'numeric',month:'long'})}`;
  $('hTop').textContent=S.done?'Done in':begun?`Leg ${S.cleared+1} of ${N}`:'First up';$('hNum').textContent=S.done?S.thrown:S.left;$('hNum').className=(S.done?S.thrown:S.left)>99?'wide':'';
  const me=homeBoard?.rows.find(x=>x.me);$('hSub').textContent=S.done?`darts${me&&homeBoard.players>1?`, ${nth(me.rank)} of ${homeBoard.players}`:''}`:begun?`${S.thrown} darts so far`:'then nine more';
  $('hMain').textContent=S.done?'Play a past challenge':begun?'Carry on':"Play today's ten";$('hMore').hidden=!S.done;showLeg();tick();
  const by=Object.fromEntries(S.recent.map(x=>[x.date,x.darts])),n=S.stats.streak;
  $('streak').textContent=n>1?`${n} days in a row`:n===1?S.done?'Streak started':'Play today to keep your streak':'';
  $('week').replaceChildren(...[6,5,4,3,2,1,0].map(k=>{const d=shift(S.date,-k),li=el('li','',(by[d]?'in':'')+(k?'':' now'));li.append(el('b',by[d]??''),el('span',k?dayName(d,{weekday:'short'}):'Today'));return li}));
  if(homeBoard){const r=homeBoard.rows,top=r.slice(0,3),mine=r.find(x=>x.me);if(mine&&!top.includes(mine))top.push(mine);
    $('hRows').replaceChildren(...top.map(x=>{const li=el('li','',(x.me?'me':'')+(x.bot?' bot':'')),w=el('span',x.me?'You':hidden.includes(x.name)?'Hidden player':x.name);if(x.bot)w.append(' ',el('small','Computer','tag'));li.append(el('b',x.bot?'–':x.rank),w,el('b',x.darts),el('small',x.cleared>=N?'darts':`darts, ${x.cleared} of ${N}`));return li}))}
  $('hFree').textContent=freeText(S);
  const open=Array.from({length:14},(_,i)=>shift(S.date,-i-1)).filter(d=>!plays[d]?.done).slice(0,3);
  $('hPast').replaceChildren(...open.map(d=>{const b=el('button'),p=plays[d];b.append(el('b',d===shift(S.date,-1)?'Yesterday':dayName(d,{weekday:'short',day:'numeric'})),el('span',p?.cleared||p?.late?`${p.cleared} of ${N} done`:'Play'));b.onclick=()=>openPast(d);return b}));
  $('hLeagues').replaceChildren(...(S.pro?[...leagues.map(l=>{const b=el('button',l.name);b.onclick=()=>{scope=l.code;tabs();go('table')};return b}),(()=>{const b=el('button',leagues.length?'Add another':'Start or join a league',leagues.length?'quiet':'go');b.onclick=()=>{scope='+';tabs();go('table')};return b})()]
    :[el('p','Your mates, your own table, five points for winning the day. Comes with Pro.'),(()=>{const b=el('button','See Pro');b.onclick=()=>openPro();return b})()]))}
const freeText=x=>x.pro?'Play as many as you like.':x.free?`${x.free} of 3 free plays left today.`:"You've had today's three free plays. Three more tomorrow, or go Pro.";
async function fillHome(){
  const m=S.date.slice(0,7),months=[m,...(+S.date.slice(8)<15?[shift(m+'-01',-1).slice(0,7)]:[])];
  const [b,...ds]=await Promise.all([call('board?date='+S.date).catch(()=>null),...months.map(x=>call('days?month='+x).catch(()=>null))]);
  if(b)homeBoard=b;for(const d of ds)for(const x of d?.days||[])plays[x.date]=x;if(S&&!S.past&&view==='home'&&!editing)drawHome();reminders()}
$('hMain').onclick=()=>S.done?playPast():go('play');$('hResult').onclick=()=>go('play');$('hTable').onclick=()=>{scope='';day=null;tabs();go('table')};$('hAll').onclick=()=>go('days');$('back').onclick=()=>go(S.past?'days':'home');$('overMore').onclick=()=>S.past?playPast():go('days');

/* ---- past challenges ---- */
let month='',cal=null;
async function openPast(d){if(busy)return;busy=true;
  try{const x=await call('state?past=1&date='+d);msg=entry='';linkedAt=0;take(x);view='play';draw();$('main').scrollTo(0,0)}
  catch(e){if(e.status===402)openPro(e.message);else toast(e.message,4000)}busy=false}
function playPast(){const t=S.today,l=[];for(let i=1;i<400;i++){const d=shift(t,-i);if(cal&&d<cal.first||d<'2026-01-01')break;if(!plays[d]?.done)l.push(d)}
  if(!l.length)return toast("You've played every one. Come back tomorrow.");openPast(l[0])}
async function calendar(m=month||S.today.slice(0,7)){month=m;$('mName').textContent=dayName(m+'-01',{month:'long',year:'numeric'});let d;
  try{d=await call('days?month='+m)}catch(e){$('dFree').textContent=e.message;return}
  if(m!==month)return;cal=d;for(const x of d.days)plays[x.date]=x;$('dFree').textContent=freeText(d);$('mPrev').disabled=m<=d.first.slice(0,7);$('mNext').disabled=m>=d.today.slice(0,7);
  const one=new Date(m+'-01T12:00Z'),gap=(one.getUTCDay()+6)%7,size=new Date(Date.UTC(one.getUTCFullYear(),one.getUTCMonth()+1,0)).getUTCDate();
  $('cal').replaceChildren(...['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>el('li',x,'wd')),...Array.from({length:gap},()=>el('li')),...Array.from({length:size},(_,i)=>{
    const k=m+'-'+String(i+1).padStart(2,'0'),p=plays[k],li=el('li'),b=el('button','',p?.done?'in':p?.cleared||p?.late?'part':'');b.append(el('span',i+1));if(p?.done)b.append(el('b',p.darts));
    b.disabled=k>d.today||k<d.first;if(k===d.today)b.classList.add('now');b.setAttribute('aria-label',`${dayName(k)}${p?.done?`, done in ${p.darts} darts`:p?.cleared?`, ${p.cleared} of ${N} done`:k===d.today?', today':''}`);b.onclick=()=>k===d.today?go('play'):openPast(k);li.append(b);return li}));
  $('dNote').textContent=`Filled days show the darts you took. Past challenges don't change your leaderboard places, streak or stats.${m<=d.launch.slice(0,7)?` The game began on ${dayName(d.launch,{day:'numeric',month:'long',year:'numeric'})}. Days before that are extra challenges.`:''}`}
$('mPrev').onclick=()=>calendar(shift(month+'-01',-1).slice(0,7));$('mNext').onclick=()=>calendar(shift(month+'-28',5).slice(0,7));
$('lucky').onclick=()=>{const l=[];for(let d=month+'-01';d.startsWith(month)&&d<S.today;d=shift(d,1))if(!plays[d]?.done)l.push(d);if(!l.length)return toast("You've played all of this month. Try another.");openPast(l[Math.floor(Math.random()*l.length)])};

/* ---- Pro: bought once in the iPhone app, then it follows the account everywhere ---- */
function openPro(why=''){$('proWhy').textContent=why;$('proMsg').textContent='';$('proBuy').hidden=$('proRestore').hidden=!bridge;$('proBuy').disabled=true;
  $('proCost').textContent=bridge?'':'£2.99, paid once. Pro is on its way with the iPhone app, and will work here too when you log in.';if(!$('pro').open)$('pro').showModal();
  if(bridge)native('price').then(r=>{if(!r?.price)throw 0;$('proCost').textContent=`${r.price}, paid once. No subscription.`;$('proBuy').textContent=`Get Pro for ${r.price}`;$('proBuy').disabled=false}).catch(()=>$('proCost').textContent="The App Store isn't answering. Check your connection and try again.")}
$('proOpen').onclick=()=>openPro();$('proClose').onclick=()=>$('pro').close();
async function unlock(jws){store.set('daily-oche-owed','1');await call('pro',{jws});store.set('daily-oche-owed','0');await refresh();if($('pro').open)$('pro').close();buzz([40,60,90]);toast("You're Pro. Everything is open.",4500);draw();lobby.recheck();comps.resume();await joinInvite()}
async function shop(what,busyText){const b=[$('proBuy'),$('proRestore')];b.forEach(x=>x.disabled=true);$('proMsg').textContent=busyText;
  try{const r=await native(what);if(r?.jws)await unlock(r.jws);else $('proMsg').textContent=r?.pending?'Waiting for approval. Pro will open as soon as the purchase goes through.':what==='restore'?"There's no Pro purchase on this Apple Account.":''}
  catch(e){$('proMsg').textContent=e?.status!==undefined?`${e.message} If you've paid, tap Restore purchase. You won't be charged again.`:"The purchase didn't go through. You haven't been charged."}
  b.forEach(x=>x.disabled=false)}
$('proBuy').onclick=()=>shop('buy','Opening the App Store…');$('proRestore').onclick=()=>shop('restore','Checking with the App Store…');
window.ocheBought=jws=>{if(S&&!S.pro)unlock(jws).catch(()=>{})}; // approved later, for example by a parent
async function owed(){if(bridge&&S&&!S.pro&&store.get('daily-oche-owed')==='1')try{const r=await native('owned');if(r?.jws)await unlock(r.jws);else store.set('daily-oche-owed','0')}catch{}}

/* ---- daily reminder, in the app only ---- */
let remindKey='';
function reminders(force){if(!bridge||!S||S.past)return;const on=store.get('daily-oche-remind')==='1',t=store.get('daily-oche-remind-at')||'19:00';$('remind').hidden=false;$('remindOn').setAttribute('aria-checked',on);$('remindWhen').hidden=!on;$('remindAt').value=t;
  const k=[on,t,S.date,S.done].join();if(k===remindKey&&!force||!on&&!force)return Promise.resolve();remindKey=k;const [h,m]=t.split(':').map(Number);return native('remind',{on,hour:h,minute:m,skipToday:S.done})}
$('remindOn').onclick=async()=>{const on=store.get('daily-oche-remind')!=='1';store.set('daily-oche-remind',on?'1':'0');const r=await Promise.resolve(reminders(true)).catch(()=>null);if(on&&r&&!r.ok){store.set('daily-oche-remind','0');reminders(true);toast('Allow notifications for The Oche in Settings first.',5000)}};
$('remindAt').onchange=()=>{if($('remindAt').value){store.set('daily-oche-remind-at',$('remindAt').value);reminders(true)}};

/* ---- name, devices, sharing ---- */
/* The password is stretched here and never sent, so the server only ever sees a long key made from it. */
const hexOf=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''),newSalt=()=>hexOf(crypto.getRandomValues(new Uint8Array(16)));
async function stretch(pass,salt){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass.normalize('NFKC')),'PBKDF2',false,['deriveBits']);
  return hexOf(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode('daily-oche:'+salt),iterations:600000},k,256))}
let mode='join';
const MODES={join:{go:'Create account and play',pass:'Choose a password, 8 characters or more'},login:{go:'Log in',pass:'Password'},reset:{go:'Set new password',pass:'Choose a new password',hint:'Enter your nickname and the recovery code you saved when you signed up.'},rename:{go:'Save name'},secure:{go:'Set password',pass:'Choose a password, 8 characters or more'}};
function form(m){mode=m;const x=MODES[m],pw=m!=='rename';editing=m==='rename'||m==='secure';
  $('which').hidden=editing||m==='reset';for(const b of $('which').children)b.setAttribute('aria-pressed',b.dataset.m===m);
  $('nameRow').hidden=m==='secure';$('nick').required=m!=='secure';$('codeRow').hidden=m!=='reset';$('recover').required=m==='reset';$('passRow').hidden=!pw;$('agreeRow').hidden=m!=='join';$('agree').required=m==='join';$('pass').required=pw;$('pass').minLength=m==='login'?1:8;
  $('pass').autocomplete=m==='login'?'current-password':'new-password';$('pass').value='';$('passLabel').textContent=x.pass||'';$('play').textContent=x.go;$('formHint').hidden=!x.hint;$('formHint').textContent=x.hint||'';
  $('forgot').hidden=m!=='login';$('nameBack').hidden=!editing&&m!=='reset';$('pitch').hidden=m!=='join';$('nameMsg').textContent='';if(editing)$('nick').value=S.name;draw();if(editing)$('main').scrollTo(0,0)}
$('which').onclick=e=>{const m=e.target.dataset.m;if(m)form(m)};
$('forgot').onclick=()=>form('reset');$('rename').onclick=()=>form('rename');$('setPass').onclick=()=>form('secure');$('nameBack').onclick=()=>{form(S?'join':'login');editing=false;draw()};
$('peek').onclick=()=>{const on=$('pass').type==='password';$('pass').type=on?'text':'password';$('peek').textContent=on?'Hide':'Show';$('peek').setAttribute('aria-pressed',on)};
function keepCode(c){const t=c.match(/.{4}/g).join('-');$('savedCode').textContent=t;$('saved').showModal();return new Promise(ok=>$('saved').addEventListener('close',ok,{once:true}))}
$('savedOk').onclick=()=>$('saved').close();$('savedCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('savedCode').textContent);$('savedCopy').textContent='Copied'}catch{$('savedCopy').textContent='Take a screenshot'}};
$('nameForm').onsubmit=async e=>{e.preventDefault();if($('play').disabled)return;const m=mode,name=$('nick').value,pass=$('pass').value,say=t=>$('nameMsg').textContent=t;say('');
  if(m!=='rename'&&m!=='login'&&pass.trim().toLowerCase()===name.trim().toLowerCase())return say("Your password can't be the same as your nickname.");
  $('play').disabled=true;$('play').textContent='One moment…';
  try{let d;
    if(m==='rename')d=await call('player',{name,date:S.date});
    else{const salt=m==='login'?(await call('salt',{name})).salt:newSalt(),key=await stretch(pass,salt);
      d=await call({join:'join',login:'login',reset:'reset',secure:'password'}[m],{name,key,salt,...(m==='join'?{agree:$('agree').checked}:{}),...(m==='reset'?{recovery:$('recover').value}:{}),...(S?{date:S.date}:{})});
      try{localStorage.removeItem(KEY)}catch{}delete mem[KEY]}
    const code=d.recovery;delete d.recovery;take(d);editing=false;$('pass').value=$('recover').value='';if($('pass').type==='text')$('peek').click();if(m==='rename')toast('Name saved');
    if(code)await keepCode(code);msg='';entry='';if(m==='join'||m==='login'||m==='reset')view='home';draw();$('main').scrollTo(0,0);if(view==='home')fillHome();setTimeout(warmUp,1500);await loadLeagues();await joinInvite();boards();joinLobby()}
  catch(x){say(x.message);if(m==='join'&&/taken/.test(x.message)&&/log in/.test(x.message)){form('login');say('That name already has an account. If it is yours, enter your password.')}}
  $('play').disabled=false;$('play').textContent=MODES[mode].go};
$('erase').onclick=()=>{$('gonePass').hidden=!S.secure;$('gonePw').required=S.secure;$('gonePw').value='';$('goneMsg').textContent='';$('gone').showModal()};$('goneNo').onclick=()=>$('gone').close();
$('goneForm').onsubmit=async e=>{e.preventDefault();$('goneYes').disabled=true;$('goneMsg').textContent='';
  try{lobby.quit();await call('delete',S.secure?{key:await stretch($('gonePw').value,(await call('salt',{name:S.name})).salt)}:{});try{for(const k of [KEY,'daily-oche-been','daily-oche-only','daily-oche-voice'])localStorage.removeItem(k)}catch{}location.replace('/')}
  catch(x){$('goneMsg').textContent=x.message}$('goneYes').disabled=false};
$('logout').onclick=async()=>{if(!await ask(S.secure?'Log out on this device?':"This player has no password, so you won't be able to get back in. Log out anyway?",'Log out'))return;
  try{lobby.quit();await call('logout',{});store.set('oche-pro','0');try{localStorage.removeItem(KEY)}catch{}delete mem[KEY];location.replace('/')}catch(e){toast(e.message,4000)}};
$('tile-day').onclick=()=>go(S?'play':'home');$('tile-past').onclick=()=>go(S?'days':'home');$('hGames').onclick=()=>go('games');$('hLocal').onclick=e=>{const b=e.target.closest('button');if(b)$('tile-'+b.dataset.k).click()};$('guest').onclick=()=>go('games');$('tile-comps').onclick=$('hComps').onclick=()=>{buzz(8);go('comps')};$('tile-lobby').onclick=$('hLobby').onclick=()=>{buzz(8);go(lobby.live()?'local':'lobby')};$('setBack').onclick=$('daysBack').onclick=$('lobBack').onclick=()=>{buzz(8);go('games')};$('refOn').onclick=()=>{setCalling(!calling());draw()};
const shareIt=()=>{const sq=l=>l.darts<=6?'🟩':l.darts<=15?'🟨':'🟥';share(`The Oche, ${titled().replace('Day','day')}: ${spent()} darts\n${S.legs.map(sq).join('')}`,SITE)};$('share').onclick=$('hShare').onclick=shareIt;

const local=localGames({$,el,board,litBoard,buzz,ask,share,toast,go,store,myName:()=>S?.name,view:()=>view,isPro:()=>proNow(),openPro:w=>openPro(w),api:call,site:SITE,openFix,photo,mic});
const proNow=()=>S?!!S.pro:store.get('oche-pro')==='1'&&store.get('daily-oche-been')==='1'; // offline, go by what the server last said
const lobby=lobbies({$,el,call,go,ask,share,toast,buzz,site:SITE,view:()=>view,loggedIn:()=>!!S,local:()=>local,isPro:()=>proNow(),openPro:w=>openPro(w),toComp:c=>comps.open(c)});
const comps=competitions({$,el,call,go,ask,share,toast,buzz,site:SITE,view:()=>view,loggedIn:()=>!!S,isPro:()=>proNow(),openPro:w=>openPro(w),lobby:()=>lobby});
let compInvite=new URLSearchParams(location.search).get('comp');
let lobbyInvite=new URLSearchParams(location.search).get('lobby');
async function joinLobby(){if(!S)return;comps.refresh().then(()=>{if(view==='home')comps.homeMatches();if(view==='games')draw()});if(compInvite){const c=compInvite;compInvite=null;history.replaceState(null,'','/');return comps.join(c)}if(comps.resume())return;if(lobbyInvite){const c=lobbyInvite;lobbyInvite=null;history.replaceState(null,'','/');await lobby.join(c)}else if(!lobby.resume())await lobby.back()}
{ // swipe in from the left edge to go back, where there's no browser to do it
  let x=null,y=0;const alone=bridge||matchMedia('(display-mode:standalone)').matches;
  if(alone){addEventListener('touchstart',e=>{const t=e.touches[0];x=e.touches.length===1&&t.clientX<26?t.clientX:null;y=t.clientY},{passive:true});
    addEventListener('touchend',e=>{if(x===null)return;const t=e.changedTouches[0];if(t.clientX-x>80&&Math.abs(t.clientY-y)<70&&!document.querySelector('dialog[open]')){const b={play:'back',local:'locBack',setup:'setBack',days:'daysBack',lobby:'lobBack',comps:'cpBack',comp:'cBack'}[view];if(b&&!$(b).hidden)$(b).click()}x=null},{passive:true})}}

function nowGames(){ // offline games under way, kept with Pro
  const off=local.current().map(x=>({head:`${local.title(x.set)}: ${local.and(x.set.players)}`,sub:local.say(x),at:x.at,open:()=>local.resume(x),off:()=>local.forget(x.id)}));
  const l=off.sort((a,b)=>b.at-a.at);$('now').hidden=!l.length;
  $('nowList').replaceChildren(...l.map(x=>{const li=el('li'),b=el('button'),k=el('button','','off');b.append(el('b',x.head),el('small',x.sub));b.onclick=()=>{buzz(8);x.open()};k.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';k.setAttribute('aria-label','Remove '+x.head);k.onclick=async()=>{if(await ask('End this game for good?','End game')){x.off();draw()}};li.append(b,k);return li}))}

/* ---- start up, keep fresh ---- */
async function wake(){
  if(document.hidden||busy||editing||!S||document.querySelector('dialog[open]')||!$('cheer').hidden)return;
  if(!camKey&&view==='play'&&linkedAt)return;
  if(left('next')===0||Date.now()-at>6e4){const d=S.date;await refresh();if(S.date!==d){msg='';entry=''}draw()}
  if(view==='table')boards();if(view==='home')fillHome()}
setInterval(wake,20000);document.addEventListener('visibilitychange',wake);
if(lensCode!==null){history.replaceState(null,'','/cam');booted=true;for(const k of ['boot','nav','start'])$(k).hidden=true;document.body.dataset.view='lens';beCamera({$,call,site:SITE}).start(lensCode)}
else {
  const q=location.search,cam=new URLSearchParams(q).get('cam');
  if(cam){history.replaceState(null,'','/');try{camKey=(await call('pair/claim',{code:cam})).token;const day=new URLSearchParams(q).get('day');take(await call('state'+(day?'?past=1&date='+encodeURIComponent(day):'')));view='play';booted=true;draw();cameraReady();warmUp()}catch(e){camKey=null;toast(e.message,6000)}}
  if(camKey){}else try{take(await call('state'));setTimeout(warmUp,2500)}catch(e){if(e.status!==401)$('nameMsg').textContent=e.message;if(e.status===0){view='games';toast("You're offline. 501, Killer and Around the Clock still work.",5000);const t=setInterval(async()=>{if(S)return clearInterval(t);try{take(await call('state'));clearInterval(t);draw();fillHome();loadLeagues()}catch(x){if(x.status===401)clearInterval(t)}},15000)}}
  if(!S&&view!=='games'){form(store.get('daily-oche-been')?'login':'join')}
  if(compInvite&&!S)$('pitch').textContent="A mate has invited you to their 501 competition. Create an account or log in to join it.";else if(lobbyInvite&&!S)$('pitch').textContent="A mate has invited you to their darts lobby. Create an account or log in and you'll go straight in.";else if(invite&&!S){$('pitch').textContent="You've been invited to a private league. Create an account or log in to join it. Everyone gets the same ten checkouts each day. Fewest darts wins."}
  if(!S&&view==='games')form(store.get('daily-oche-been')?'login':'join');
  booted=true;draw();if(!camKey){if(S)fillHome();await loadLeagues();if(S&&view==='home')drawHome();await joinInvite();owed();reminders();if(!lobbyInvite&&!compInvite&&!invite&&view!=='table')local.recover();joinLobby()}
}
