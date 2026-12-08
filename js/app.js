Store.init().then(function(){
  var CFG=Store.config;
  if(Store.loadError)document.getElementById('lmsg').textContent='Could not load the data files. Open this site through a web server or GitHub Pages, not by double-clicking index.html.';
  var $=function(id){return document.getElementById(id)};
  function mk(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n}
  function opt(s,v,t){var o=mk('option',null,t);o.value=v;s.appendChild(o)}
  var heroSrc=document.querySelector('.hero img').src;
  var BOU_GIF='assets/images/bou-ride.gif';
  $('lbou').src=heroSrc;
  var C=CFG.contacts;
  $('chatBou').href='https://wa.me/'+C.chatWhatsApp;
  $('chatSupport').href='https://wa.me/'+C.supportWhatsApp+'?text='+encodeURIComponent(C.supportMessage);
  $('forgot').href='https://wa.me/'+C.supportWhatsApp+'?text='+encodeURIComponent('Hi, I forgot my PIN for TakeBouHome');
  var TAGS=CFG.taglines;
  function tagline(){return TAGS[Math.floor(Math.random()*TAGS.length)]}
  document.querySelector('.stitle .tag').textContent=tagline();
  function fitTitle(){
    var b=document.querySelector('.stitle .big');if(!b)return;
    b.style.fontSize='100px';
    var w=b.offsetWidth;if(!w)return;
    b.style.fontSize=Math.min(100*0.8*window.innerWidth/w,window.innerHeight*0.2)+'px';
  }
  fitTitle();window.addEventListener('resize',fitTitle);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTitle);
  var sp=$('splash');
  if(sp){
    var done=function(){if(sp.parentNode)sp.parentNode.removeChild(sp)};
    if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches){done()}
    else{$('rimg').src=BOU_GIF;setTimeout(function(){sp.classList.add('hold');$('proceed').classList.add('ready')},4000);$('proceed').onclick=function(){sp.classList.add('leave');setTimeout(done,450)}}
  }
  var LOCS=Store.locs;
  var db=Store.db,isOwner=false,me=null,res=[],blk=[],unsub2=null,unsub=null,fails=0,lockUntil=0;
  var today=new Date().toISOString().slice(0,10);
  var sel={s:null,e:null},vy=new Date().getFullYear(),vm=new Date().getMonth();

  function hex(b){return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,'0')}).join('')}
  function unhex(h){return new Uint8Array(h.match(/../g).map(function(x){return parseInt(x,16)}))}
  async function hashPin(pin,saltHex){
    var key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:unhex(saltHex),iterations:150000,hash:'SHA-256'},key,256));
  }
  function waNum(p){
    var d=p.replace(/\D/g,'');
    if(p.trim().charAt(0)==='+')return d;
    if(d.indexOf('00')===0)return d.slice(2);
    if(d.length===11&&d.charAt(0)==='0')return '91'+d.slice(1);
    if(d.length===10)return '91'+d;
    return d;
  }
  function identOf(v){
    v=v.trim();
    if(v.indexOf('@')>-1)return 'e:'+v.toLowerCase();
    if(/^\+?[\d\s\-()]{7,}$/.test(v)&&v.replace(/\D/g,'').length>=7)return 'p:'+waNum(v);
    return 'u:'+v.toLowerCase();
  }
  function fmt(d){var p=d.split('-');return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}
  function show(v){['vlogin','vbook','vadmin'].forEach(function(i){$(i).hidden=i!==v});window.scrollTo(0,0)}
  function setMsg(t){$('bmsg').textContent=t||''}
  async function pinOk(id,pin,mm){return (await hashPin(pin,mm.salt))===mm.pinHash}
  async function loadMember(id){var s=await db.collection('users').doc(id).get();if(!s.exists)return null;var v=s.data();return{name:v.name||'',nick:v.nick||'',salt:v.salt,pinHash:v.pinHash,enabled:v.enabled!==false,admin:!!v.isAdmin,location:v.location||''}}

  // ---- booking ----
  function active(){return res.filter(function(r){return r.status!=='cancelled'})}
  var DEF={minDays:1,maxDays:0,lead:0,win:0,per:0,cut:0,open:true,msg:''},cfg=Object.assign({},DEF),unsub3=null;
  function diff(a,b){return Math.round((Date.parse(b)-Date.parse(a))/86400000)}
  function addDays(t,n){var p=t.split('-'),d=new Date(+p[0],+p[1]-1,+p[2]+n);return ds(d.getFullYear(),d.getMonth(),d.getDate())}
  function limits(){var adm=me&&me.admin;return{min:addDays(today,adm?0:cfg.lead),max:(!adm&&cfg.win>0)?addDays(today,cfg.win):''}}
  function applyCfg(){
    var adm=me&&me.admin,r=[];
    if(!adm){
      r.push('Stay: '+cfg.minDays+(cfg.maxDays>0?'–'+cfg.maxDays:'+')+' days');
      if(cfg.lead>0)r.push('book at least '+cfg.lead+' day'+(cfg.lead>1?'s':'')+' ahead');
      if(cfg.win>0)r.push('up to '+cfg.win+' days ahead');
      if(cfg.per>0)r.push('max '+cfg.per+' upcoming');
      if(cfg.cut>0)r.push('cancel at least '+cfg.cut+' day'+(cfg.cut>1?'s':'')+' before');
    }
    $('rules').textContent=r.join(' · ');$('rules').hidden=!r.length;
    var paused=!cfg.open&&!adm;$('bnote').hidden=!paused;$('bnote').textContent=cfg.msg||'Bookings are paused right now.';
    drawCal();renderList();validate();
  }
  function colorOf(id){var h=5381;for(var i=0;i<id.length;i++)h=((h<<5)+h+id.charCodeAt(i))>>>0;var hue=(345+(h%7)*6)%360,l=34+((h>>>3)%3)*9;return 'hsl('+hue+',70%,'+l+'%)'}
  function lbl(r){return r.nick||r.name||r.userId}
  var FUN=CFG.celebrations;
  var popT=null;
  function celebrate(){
    var t=FUN[Math.floor(Math.random()*FUN.length)].replace('{n}',me.nick||me.name||me.id);
    $('popimg').src=heroSrc;$('poptxt').textContent=t;$('pop').hidden=false;
    clearTimeout(popT);popT=setTimeout(function(){$('pop').hidden=true},4500);
  }
  $('pop').onclick=function(){this.hidden=true};
  function showInfo(o){
    var i=$('dayinfo');i.hidden=false;
    i.textContent=o.userId?(o.name||o.userId)+(o.nick?' ('+o.nick+')':'')+' · '+o.location+' · '+fmt(o.start)+' → '+fmt(o.end)+(o.remark?' — '+o.remark:''):'Not available · '+fmt(o.start)+' → '+fmt(o.end)+(o.reason?' — '+o.reason:'');
    i.style.borderLeftColor=o.userId?colorOf(o.userId):'var(--muted)';
  }
  function owner(x){
    var r=active().filter(function(r){return x>=r.start&&x<=r.end})[0];
    return r||blk.filter(function(r){return x>=r.start&&x<=r.end})[0]||null;
  }
  function isBusy(x){return active().concat(blk).some(function(r){return x>=r.start&&x<=r.end})}
  function ds(y,m,d){return y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0')}
  function validate(){$('save').disabled=!(me&&sel.s&&sel.e&&(cfg.open||me.admin))}
  function updatePicked(){$('picked').textContent=!sel.s?'':!sel.e?'From '+fmt(sel.s)+' — now tap the last day.':fmt(sel.s)+' → '+fmt(sel.e)}
  function pick(x){
    setMsg('');$('dayinfo').hidden=true;
    if(!sel.s||sel.e){sel.s=x;sel.e=null}
    else if(x<sel.s){sel.s=x}
    else if(active().concat(blk).some(function(r){return sel.s<=r.end&&x>=r.start})){setMsg('That range includes days that aren’t available.');sel.s=x;sel.e=null}
    else{sel.e=x}
    updatePicked();drawCal();validate();
  }
  function drawCal(){
    var c=$('cal');c.textContent='';var lim=limits();
    var h=mk('div','cal-h');
    var pv=mk('button',null,'‹');pv.type='button';pv.onclick=function(){vm--;if(vm<0){vm=11;vy--}drawCal()};
    var nx=mk('button',null,'›');nx.type='button';nx.onclick=function(){vm++;if(vm>11){vm=0;vy++}drawCal()};
    h.appendChild(pv);h.appendChild(mk('span',null,new Date(vy,vm,1).toLocaleDateString(undefined,{month:'long',year:'numeric'})));h.appendChild(nx);
    c.appendChild(h);
    var g=mk('div','grid');
    ['S','M','T','W','T','F','S'].forEach(function(d){g.appendChild(mk('div','dow',d))});
    var first=new Date(vy,vm,1).getDay(),n=new Date(vy,vm+1,0).getDate();
    for(var i=0;i<first;i++)g.appendChild(mk('div'));
    for(var d=1;d<=n;d++){
      (function(d){
        var x=ds(vy,vm,d),b=mk('button',null,String(d));b.type='button';
        var o=owner(x);
        if(o){
          b.className=o.userId?'res':'busy';
          if(o.userId)b.style.setProperty('--c',colorOf(o.userId));
          b.title=o.userId?lbl(o):'Not available'+(o.reason?' — '+o.reason:'');
          b.onmouseenter=function(){showInfo(o)};b.onclick=function(){showInfo(o)};
        }
        else if(x<today||x<lim.min||(lim.max&&x>lim.max)){b.disabled=true}
        else{
          if(x===sel.s||x===sel.e)b.className='edge';
          else if(sel.s&&sel.e&&x>sel.s&&x<sel.e)b.className='in';
          b.onclick=function(){pick(x)};
        }
        g.appendChild(b);
      })(d);
    }
    c.appendChild(g);
  }
  function renderList(){
    var box=$('blist');box.textContent='';
    var up=active().filter(function(r){return r.end>=today}).sort(function(a,b){return a.start<b.start?-1:1});
    var ub=blk.filter(function(r){return r.end>=today}).sort(function(a,b){return a.start<b.start?-1:1});
    ub.forEach(function(r){var d=mk('div','item');d.appendChild(mk('b',null,fmt(r.start)+' → '+fmt(r.end)));d.appendChild(mk('div',null,'Not available'+(r.reason?' — '+r.reason:'')));box.appendChild(d)});
    if(!up.length&&!ub.length){box.appendChild(mk('p','empty','Nothing blocked yet.'));return}
    up.forEach(function(r){
      var d=mk('div','item');d.style.borderLeft='6px solid '+colorOf(r.userId);
      d.appendChild(mk('b',null,fmt(r.start)+' → '+fmt(r.end)));
      d.appendChild(mk('div',null,lbl(r)+' · '+r.location+(r.remark?' — '+r.remark:'')));
      if(me&&(me.admin||isOwner||(r.userId===me.id&&(cfg.cut===0||diff(today,r.start)>=cfg.cut)))){
        var x=mk('button','small danger','Remove');x.type='button';x.style.marginTop='8px';
        x.onclick=function(){db.collection('reservations').doc(r.id).update({status:'cancelled'}).catch(function(){setMsg('Could not remove.')})};
        d.appendChild(x);
      }
      box.appendChild(d);
    });
  }
  $('save').onclick=async function(){
    var s=sel.s,e=sel.e,loc=me.admin?$('bloc').value:me.location;
    if(!loc){setMsg(me.admin?'Pick a location.':'Your location is not set yet. Please ask Bou.');return}
    if(!me.admin){
      if(!cfg.open){setMsg(cfg.msg||'Bookings are paused right now.');return}
      var n=diff(s,e)+1,L=limits();
      if(s<L.min||(L.max&&e>L.max)){setMsg('Those dates are outside the allowed booking window.');return}
      if(n<cfg.minDays){setMsg('Please book at least '+cfg.minDays+' day'+(cfg.minDays>1?'s':'')+'.');return}
      if(cfg.maxDays>0&&n>cfg.maxDays){setMsg('You can book at most '+cfg.maxDays+' days at a time.');return}
      if(cfg.per>0&&active().filter(function(r){return r.userId===me.id&&r.end>=today}).length>=cfg.per){setMsg('You already have the maximum of '+cfg.per+' upcoming reservation'+(cfg.per>1?'s':'')+'.');return}
    }
    if(active().concat(blk).some(function(r){return s<=r.end&&e>=r.start})){setMsg('Those dates aren’t available.');return}
    $('save').disabled=true;setMsg('');
    try{
      var m=await loadMember(me.id);
      if(!m||m.enabled===false){setMsg('This account is switched off. Please contact Bou.');validate();return}
      await db.collection('reservations').doc('r'+Date.now()+Math.random().toString(36).slice(2,6)).set({userId:me.id,name:me.name||'',nick:me.nick||'',location:loc,start:s,end:e,remark:$('remark').value.trim(),status:'active',created:Date.now()});
      $('remark').value='';sel={s:null,e:null};updatePicked();drawCal();celebrate();
    }catch(err){setMsg('Could not save. Please try again.')}
    validate();
  };

  // ---- login ----
  function enter(id,m){
    me={id:id,admin:!!m.admin,location:m.location||'',name:m.name||'',nick:m.nick||''};
    $('who').textContent='';
    var ud=$('ud');ud.textContent='';
    ud.appendChild(mk('div','udn',(me.name||me.id)+(me.nick?' ('+me.nick+')':'')));
    ud.appendChild(mk('div','udm','User ID: '+id));
    var ch=mk('div');ch.appendChild(mk('span','chip',me.admin?'All locations':(me.location||'No location set')));ch.appendChild(mk('span','chip',me.admin?'Admin':'User'));
    ud.appendChild(ch);
    $('bloc').hidden=!me.admin;$('blabel').hidden=!me.admin;$('tab-admin').hidden=!me.admin;
    if(!unsub)unsub=db.collection('reservations').onSnapshot(function(snap){
      res=snap.docs.map(function(d){return Object.assign({id:d.id},d.data())});renderList();drawCal();
    },function(){setMsg('Could not load reservations.')});
    if(!unsub2)unsub2=db.collection('blackouts').onSnapshot(function(snap){blk=snap.docs.map(function(d){return d.data()});renderList();drawCal()},function(){});
    if(!unsub3)unsub3=db.collection('settings').doc('booking').onSnapshot(function(s){cfg=Object.assign({},DEF,s.exists?s.data():{});applyCfg()},function(){});
    applyCfg();updatePicked();show('vbook');
  }
  $('lgo').onclick=async function(){
    var m=$('lmsg');m.textContent='';
    var v=$('lid').value.trim(),pin=$('lpin').value.trim();
    if(!v||!/^\d{4,6}$/.test(pin)){m.textContent='Enter your email, user ID or phone, and your 4–6 digit PIN.';return}
    if(Date.now()<lockUntil){m.textContent='Too many tries. Please wait a little and try again.';return}
    $('lgo').disabled=true;
    try{
      var snap=await db.collection('users').get(),k=identOf(v),ok=false,id,mm;
      var hit=snap.docs.filter(function(d){var u=d.data();return k==='u:'+d.id||(u.email&&k==='e:'+String(u.email).toLowerCase())||(u.phone&&k==='p:'+waNum(u.phone))})[0];
      if(hit){id=hit.id;mm=await loadMember(id);ok=!!mm&&await pinOk(id,pin,mm)}
      if(!ok){fails++;if(fails>=5){lockUntil=Date.now()+30000;fails=0}m.textContent='Those details don’t match. Please try again.'}
      else if(mm.enabled===false){m.textContent='This account is switched off. Please contact Bou.'}
      else{fails=0;try{localStorage.setItem('tbh_me',id)}catch(e){}$('lpin').value='';enter(id,mm)}
    }catch(e){m.textContent='Something went wrong. Please try again.'}
    $('lgo').disabled=false;
  };
  $('lpin').addEventListener('input',function(){this.value=this.value.replace(/\D/g,'')});
  $('lpin').addEventListener('keydown',function(e){if(e.key==='Enter')$('lgo').click()});
  $('out').onclick=function(){me=null;$('pinCard').hidden=true;try{localStorage.removeItem('tbh_me')}catch(e){}$('lpin').value='';show('vlogin')};
  $('tab-admin').onclick=function(){show('vadmin');if(window.TBH_openAdmin)window.TBH_openAdmin()};
  $('chpin').onclick=function(){var c=$('pinCard');c.hidden=!c.hidden;$('pMsg').textContent='';if(!c.hidden)$('pOld').focus()};
  ['pOld','pNew','pNew2'].forEach(function(i){$(i).addEventListener('input',function(){this.value=this.value.replace(/\D/g,'')})});
  $('pSave').onclick=async function(){
    var m=$('pMsg');m.textContent='';
    var o=$('pOld').value,n=$('pNew').value,n2=$('pNew2').value;
    if(!/^\d{4,6}$/.test(n)){m.textContent='The new PIN must be 4–6 digits.';return}
    if(n!==n2){m.textContent='The new PINs don’t match.';return}
    if(n===o){m.textContent='Choose a PIN different from the current one.';return}
    $('pSave').disabled=true;
    try{
      var mm=await loadMember(me.id);
      if(!mm||!/^\d{4,6}$/.test(o)||!(await pinOk(me.id,o,mm))){m.textContent='The current PIN is not correct.';$('pSave').disabled=false;return}
      var salt=hex(crypto.getRandomValues(new Uint8Array(16)));
      await db.collection('users').doc(me.id).update({salt:salt,pinHash:await hashPin(n,salt)});
      ['pOld','pNew','pNew2'].forEach(function(i){$(i).value=''});
      m.textContent='PIN changed ✓';
    }catch(e){m.textContent='Could not change the PIN. Please try again.'}
    $('pSave').disabled=false;
  };
  $('lid').addEventListener('input',function(){
    var v=this.value.trim();
    $('forgot').href='https://wa.me/'+C.supportWhatsApp+'?text='+encodeURIComponent('Hi, I forgot my PIN for TakeBouHome.'+(v?' My login: '+v:''));
  });
  $('aback').onclick=function(){show(me?'vbook':'vlogin')};

  Store.db.collection('locations').onSnapshot(function(){
    var b=$('bloc'),cur=b.value;b.textContent='';
    opt(b,'','Select location…');LOCS.forEach(function(x){opt(b,x,x)});
    if(LOCS.indexOf(cur)>=0)b.value=cur;
  });
  drawCal();updatePicked();
  (async function(){
    var saved=null;try{saved=localStorage.getItem('tbh_me')}catch(e){}
    if(saved){
      try{var m=await loadMember(saved);if(m&&m.enabled!==false){enter(saved,m);return}}catch(e){}
      try{localStorage.removeItem('tbh_me')}catch(e){}
    }
    show('vlogin');
  })();
}).catch(function(e){console.error(e);var m=document.getElementById('lmsg');if(m)m.textContent='Could not load app data.';});
