window.TBH_openAdmin=function(){
if(window.TBH_adminStarted)return;window.TBH_adminStarted=true;
(function(){
  var $=function(id){return document.getElementById(id)};
  var db=Store.db,rows=[],armed=null,filter='';
  var LOCS=Store.locs;
  function mk(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n}
    var curTab='users';
  function show(){
    [['users','users'],['reservations','res'],['locations','loc'],['settings','set'],['data','data']].forEach(function(t){$('v-'+t[1]).hidden=curTab!==t[0];$('tab-'+t[1]).className=curTab===t[0]?'on':''});
    showNote('');window.scrollTo(0,0);
  }
  $('tab-users').onclick=function(){curTab='users';show()};
  $('tab-res').onclick=function(){curTab='reservations';show()};
  $('tab-loc').onclick=function(){curTab='locations';show()};
  $('tab-set').onclick=function(){curTab='settings';show()};
  $('tab-data').onclick=function(){curTab='data';show();dataStat()};
  show();

  function hex(buf){return Array.from(new Uint8Array(buf)).map(function(b){return b.toString(16).padStart(2,'0')}).join('')}
  function unhex(h){return new Uint8Array(h.match(/../g).map(function(x){return parseInt(x,16)}))}
  async function hashPin(pin,saltHex){
    var key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:unhex(saltHex),iterations:150000,hash:'SHA-256'},key,256));
  }
  function randPin(){var a=new Uint32Array(1);crypto.getRandomValues(a);return String(a[0]%1000000).padStart(6,'0')}
  function newSalt(){return hex(crypto.getRandomValues(new Uint8Array(16)))}
  function setMsg(t){$('msg').textContent=t||''}
  function showNote(t){var n=$('note');n.textContent=t;n.hidden=!t}

  $('gen').onclick=function(){$('pin').value=randPin()};
  $('isadmin').addEventListener('change',function(){
    var l=$('loc'),all=l.querySelector('option[value=all]');
    if(this.checked){all.hidden=false;l.value='all';l.disabled=true}else{all.hidden=true;l.value='';l.disabled=false}
  });
  $('pin').addEventListener('input',function(){this.value=this.value.replace(/\D/g,'')});

  $('add').onclick=async function(){
    setMsg('');showNote('');
    var uid=$('uid').value.trim().toLowerCase(),email=$('email').value.trim().toLowerCase(),
        phone=$('phone').value.trim(),pin=$('pin').value.trim(),digits=phone.replace(/\D/g,'');
    var fname=$('fname').value.trim(),nick=$('nick').value.trim();
    if(fname.length<2||fname.length>60){setMsg('Enter the full name.');return}
    if(nick.length>30){setMsg('Nick name is too long (30 letters max).');return}
    if(!/^[a-z0-9_]{3,20}$/.test(uid)){setMsg('User ID must be 3–20 letters, numbers or _.');return}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setMsg('Enter a valid email.');return}
    if(!/^\+?[\d\s\-()]+$/.test(phone)||digits.length<7||digits.length>15){setMsg('Enter a valid phone number.');return}
    if(!/^\d{4,6}$/.test(pin)){setMsg('PIN must be 4–6 digits.');return}
    var admin=$('isadmin').checked,loc=admin?'all':$('loc').value;
    if(!loc){setMsg('Select a location.');return}
    if(rows.some(function(r){return r.id===uid})){setMsg('That user ID is already taken.');return}
    if(rows.some(function(r){return r.email===email})){setMsg('That email is already registered.');return}
    $('add').disabled=true;
    try{
      var salt=newSalt();
      await db.collection('users').doc(uid).set({name:fname,nick:nick,email:email,phone:phone,salt:salt,pinHash:await hashPin(pin,salt),isAdmin:admin,location:loc,enabled:true,created:Date.now()});
      ['fname','nick','uid','email','phone','pin'].forEach(function(i){$(i).value=''});$('isadmin').checked=false;$('isadmin').dispatchEvent(new Event('change'));
      setMsg('User created ✓');
    }catch(e){setMsg('Could not save. Please try again.')}
    $('add').disabled=false;
  };

  $('find').addEventListener('input',function(){filter=this.value.trim().toLowerCase();render()});

  function waNum(p){
    var d=p.replace(/\D/g,'');
    if(p.trim().charAt(0)==='+')return d;
    if(d.indexOf('00')===0)return d.slice(2);
    if(d.length===11&&d.charAt(0)==='0')return '91'+d.slice(1);
    if(d.length===10)return '91'+d;
    return d;
  }
  var editingU=null;
  function editCard(r){
    var d=mk('div','item'),f={};
    function fld(label,key,val,type){d.appendChild(mk('label',null,label));var i=document.createElement('input');if(type)i.type=type;i.value=val||'';i.autocomplete='off';f[key]=i;d.appendChild(i)}
    d.appendChild(mk('b',null,'Edit '+r.id));
    fld('Full name','name',r.name);fld('Nick name','nick',r.nick);fld('Email','email',r.email,'email');fld('Phone','phone',r.phone,'tel');
    var ls=null;
    if(!r.admin){d.appendChild(mk('label',null,'Location'));ls=document.createElement('select');[''].concat(LOCS).forEach(function(x){opt(ls,x,x||'Select location…')});ls.value=r.loc;d.appendChild(ls)}
    fld('New PIN (leave blank to keep the current one)','pin','');f.pin.inputMode='numeric';f.pin.maxLength=6;
    f.pin.addEventListener('input',function(){this.value=this.value.replace(/\D/g,'')});
    var em=mk('div','msg');d.appendChild(em);
    var a=mk('div','acts');
    var sv=mk('button','small','Save');sv.type='button';
    sv.onclick=async function(){
      var nm=f.name.value.trim(),nk=f.nick.value.trim(),mail=f.email.value.trim().toLowerCase(),ph=f.phone.value.trim(),pn=f.pin.value.trim(),dg=ph.replace(/\D/g,'');
      if(nm.length<2||nm.length>60){em.textContent='Enter the full name.';return}
      if(nk.length>30){em.textContent='Nick name is too long (30 letters max).';return}
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){em.textContent='Enter a valid email.';return}
      if(rows.some(function(x){return x.id!==r.id&&x.email===mail})){em.textContent='That email is already registered.';return}
      if(!/^\+?[\d\s\-()]+$/.test(ph)||dg.length<7||dg.length>15){em.textContent='Enter a valid phone number.';return}
      if(pn&&!/^\d{4,6}$/.test(pn)){em.textContent='PIN must be 4–6 digits.';return}
      if(ls&&!ls.value){em.textContent='Select a location.';return}
      sv.disabled=true;
      try{
        var data={name:nm,nick:nk,email:mail,phone:ph};
        if(ls)data.location=ls.value;
        if(pn){var salt=newSalt();data.salt=salt;data.pinHash=await hashPin(pn,salt)}
        await db.collection('users').doc(r.id).update(data);
        editingU=null;render();
      }catch(e){em.textContent='Could not save. Please try again.';sv.disabled=false}
    };
    var cl=mk('button','small','Cancel');cl.type='button';cl.onclick=function(){editingU=null;render()};
    a.appendChild(sv);a.appendChild(cl);d.appendChild(a);return d;
  }
  function render(){
    var box=$('list');box.textContent='';
    var list=rows.filter(function(r){return !filter||(r.id+' '+r.name+' '+r.nick+' '+r.email+' '+r.phone+' '+(r.admin?'all':r.loc)).toLowerCase().indexOf(filter)>-1})
      .sort(function(a,b){return a.id<b.id?-1:1});
    $('count').textContent='('+rows.length+')';
    if(!list.length){box.appendChild(mk('p','empty',rows.length?'No matches.':'No users yet.'));return}
    list.forEach(function(r){
      if(editingU===r.id){box.appendChild(editCard(r));return}
      var d=mk('div','item'+(r.enabled?'':' off'));
      d.appendChild(mk('b',null,r.id));if(r.admin){d.appendChild(mk('span','badge','ADMIN'))}
      if(!r.enabled){d.appendChild(mk('span','badge off','DISABLED'))}
      if(r.name||r.nick){d.appendChild(mk('div',null,(r.name||'')+(r.nick?' ('+r.nick+')':'')))}
      d.appendChild(mk('div',null,r.email));
      var pd=mk('div','ph',r.phone);d.appendChild(pd);
      var wn=waNum(r.phone);
      if(wn.length>=8&&wn.length<=15){
        var wa=mk('a','wa');wa.href='https://wa.me/'+wn;wa.target='_blank';wa.rel='noopener noreferrer';
        var wi=document.createElement('img');wi.src='assets/icons/whatsapp-green.svg';wi.width=26;wi.height=26;wi.alt='';wa.appendChild(wi);wa.title='Chat on WhatsApp';wa.setAttribute('aria-label','Chat on WhatsApp');
        pd.appendChild(wa);
      }
      if(r.admin){d.appendChild(mk('div',null,'All locations'))}
      else{
        var s=document.createElement('select');s.style.marginTop='6px';
        [''].concat(LOCS).forEach(function(x){var op=mk('option',null,x||'Select location…');op.value=x;s.appendChild(op)});
        s.value=r.loc;
        s.onchange=function(){db.collection('users').doc(r.id).update({location:s.value}).catch(function(){})};
        d.appendChild(s);
      }
      var sw=mk('label','sw'),cb=document.createElement('input');cb.type='checkbox';cb.checked=r.enabled;
      cb.onchange=function(){db.collection('users').doc(r.id).update({enabled:cb.checked}).catch(function(){cb.checked=!cb.checked})};
      sw.appendChild(cb);sw.appendChild(mk('span',null,'Can make reservations'));d.appendChild(sw);
      var a=mk('div','acts');
      (function(){var eb=mk('button','small','Edit');eb.type='button';eb.onclick=function(){editingU=r.id;armed=null;render()};a.appendChild(eb)})();
      [['adm',r.admin?'Remove admin':'Make admin'],['reset','Reset PIN'],['del','Delete']].forEach(function(p){
        var on=armed&&armed.id===r.id&&armed.act===p[0];
        var b=mk('button','small'+(p[0]==='del'?' danger':''),on?'Tap again to confirm':p[1]);b.type='button';
        b.onclick=async function(){
          if(p[0]!=='adm'&&!on){armed={id:r.id,act:p[0]};render();return}
          armed=null;showNote('');
          try{
            if(p[0]==='adm'){await db.collection('users').doc(r.id).update({isAdmin:!r.admin,location:r.admin?'':'all'})}
            else if(p[0]==='del'){await db.collection('users').doc(r.id).delete()}
            else{
              var pin=randPin(),salt=newSalt();
              await db.collection('users').doc(r.id).update({salt:salt,pinHash:await hashPin(pin,salt)});
              showNote('New PIN for '+r.id+': '+pin+' — shown once, so share it now.');
              window.scrollTo(0,0);
            }
          }catch(e){showNote('')}
          render();
        };
        a.appendChild(b);
      });
      d.appendChild(a);box.appendChild(d);
    });
  }

  var res=[],today=new Date().toISOString().slice(0,10),editing=null,rarm=null;
  function opt(s,v,t){var o=mk('option',null,t);o.value=v;s.appendChild(o)}
  function fmt(d){var p=d.split('-');return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}
  function hslOf(id){var h=5381;for(var i=0;i<id.length;i++)h=((h<<5)+h+id.charCodeAt(i))>>>0;var hue=(345+(h%7)*6)%360,l=34+((h>>>3)%3)*9;return 'hsl('+hue+',70%,'+l+'%)'}
  function uOf(id){return rows.filter(function(r){return r.id===id})[0]}
  function clash(s,e,skip){return res.some(function(r){return r.id!==skip&&r.status!=='cancelled'&&s<=r.end&&e>=r.start})}
  function upd(id,data){return db.collection('reservations').doc(id).update(data)}
  function fillSelects(){
    var fu=$('fu').value;
    $('fu').textContent='';
    opt($('fu'),'','All users');
    rows.slice().sort(function(a,b){return a.id<b.id?-1:1}).forEach(function(r){
      
      opt($('fu'),r.id,r.id);
    });
    $('fu').value=fu;
  }
  function fillLocSelects(){
    var l=$('loc'),f=$('fl'),lv=l.value,fv=f.value;
    l.textContent='';opt(l,'','Select location…');var all=mk('option',null,'All locations');all.value='all';all.hidden=!$('isadmin').checked;l.appendChild(all);
    f.textContent='';opt(f,'','All places');
    LOCS.forEach(function(x){opt(l,x,x);opt(f,x,x)});
    l.value=lv;f.value=fv;
  }

  // ---- locations tab: add / rename / delete ----
  var locDocs=[],larm=null,ledit=null;
  function locUse(name){
    return {users:rows.filter(function(r){return r.loc===name}).length,res:res.filter(function(r){return r.location===name}).length};
  }
  function renderLocs(){
    var box=$('llist');box.textContent='';
    if(!locDocs.length){box.appendChild(mk('p','empty','No locations yet.'));return}
    locDocs.forEach(function(L){
      var d=mk('div','item'),u=locUse(L.name);
      if(ledit===L.id){
        var inp=document.createElement('input');inp.value=L.name;inp.maxLength=40;d.appendChild(inp);
        var em=mk('div','msg');d.appendChild(em);
        var a=mk('div','acts'),sv=mk('button','small','Save'),cl=mk('button','small','Close');sv.type='button';cl.type='button';
        sv.onclick=async function(){
          var nn=inp.value.trim();
          if(!nn){em.textContent='Enter a name.';return}
          if(nn!==L.name&&locDocs.some(function(x){return x.name.toLowerCase()===nn.toLowerCase()})){em.textContent='That location already exists.';return}
          sv.disabled=true;
          try{await renameLoc(L,nn);ledit=null}catch(e){em.textContent='Could not save.';sv.disabled=false;return}
          renderLocs();
        };
        cl.onclick=function(){ledit=null;renderLocs()};
        a.appendChild(sv);a.appendChild(cl);d.appendChild(a);
      }else{
        d.appendChild(mk('b',null,L.name));
        d.appendChild(mk('div',null,u.users+' user'+(u.users===1?'':'s')+' · '+u.res+' reservation'+(u.res===1?'':'s')));
        var a2=mk('div','acts'),eb=mk('button','small','Rename');eb.type='button';
        eb.onclick=function(){ledit=L.id;larm=null;renderLocs()};a2.appendChild(eb);
        var on=larm===L.id,db2=mk('button','small danger',on?'Tap again to confirm':'Delete');db2.type='button';
        db2.onclick=async function(){
          var u2=locUse(L.name);
          if(u2.users||u2.res){showNote('Cannot delete '+L.name+': '+u2.users+' user(s) and '+u2.res+' reservation(s) use it. Rename it, or move/delete those first.');window.scrollTo(0,0);return}
          if(!on){larm=L.id;renderLocs();return}
          larm=null;try{await db.collection('locations').doc(L.id).delete()}catch(e){}renderLocs();
        };
        a2.appendChild(db2);d.appendChild(a2);
      }
      box.appendChild(d);
    });
  }
  async function renameLoc(L,nn){
    if(nn===L.name)return;
    var old=L.name;
    await db.collection('locations').doc(L.id).update({name:nn});
    // keep users and reservations pointing at the renamed location
    await Promise.all(rows.filter(function(r){return r.loc===old}).map(function(r){return db.collection('users').doc(r.id).update({location:nn})})
      .concat(res.filter(function(r){return r.location===old}).map(function(r){return upd(r.id,{location:nn})})));
  }
  $('ladd').onclick=async function(){
    var m=$('lmsg2'),nn=$('lname').value.trim();m.textContent='';
    if(!nn||nn.length>40){m.textContent='Enter a location name (40 letters max).';return}
    if(locDocs.some(function(x){return x.name.toLowerCase()===nn.toLowerCase()})){m.textContent='That location already exists.';return}
    $('ladd').disabled=true;
    try{await db.collection('locations').doc('l'+Date.now()+Math.random().toString(36).slice(2,5)).set({name:nn});$('lname').value='';m.textContent='Location added ✓'}
    catch(e){m.textContent='Could not save.'}
    $('ladd').disabled=false;
  };
  db.collection('locations').onSnapshot(function(snap){
    locDocs=snap.docs.map(function(d){return {id:d.id,name:d.data().name||''}});
    if(!locDocs.length&&LOCS.length)locDocs=LOCS.map(function(x,i){return {id:'cfg'+i,name:x}}); // config fallback is read-only
    larm=null;fillLocSelects();renderLocs();
  },function(){$('llist').textContent='Could not load locations.'});
  $('xs').min=today;$('xe').min=today;
  var sDirty=false;
  ['sMin','sMax','sLead','sWin','sPer','sCut','sOpen','sMsg'].forEach(function(i){$(i).addEventListener('input',function(){sDirty=true})});
  function fillSettings(v){
    var c=Object.assign({minDays:1,maxDays:0,lead:0,win:0,per:0,cut:0,open:true,msg:''},v||{});
    $('sMin').value=c.minDays;$('sLead').value=c.lead;$('sCut').value=c.cut;
    $('sMax').value=c.maxDays||'';$('sWin').value=c.win||'';$('sPer').value=c.per||'';
    $('sOpen').checked=c.open!==false;$('sMsg').value=c.msg||'';
  }
  db.collection('settings').doc('booking').onSnapshot(function(s){if(!sDirty)fillSettings(s.exists?s.data():null)},function(){});
  $('sSave').onclick=async function(){
    var m=$('sNote');m.textContent='';
    function num(id,def){var t=$(id).value.trim();if(t==='')return def;var n=Number(t);return Number.isInteger(n)&&n>=0&&n<=3650?n:NaN}
    var v={minDays:num('sMin',1),maxDays:num('sMax',0),lead:num('sLead',0),win:num('sWin',0),per:num('sPer',0),cut:num('sCut',0),open:$('sOpen').checked,msg:$('sMsg').value.trim().slice(0,200)};
    if(Object.keys(v).some(function(k){return typeof v[k]==='number'&&isNaN(v[k])})){m.textContent='Use whole numbers (0 or more).';return}
    if(v.minDays<1){m.textContent='Minimum stay must be at least 1 day.';return}
    if(v.maxDays&&v.maxDays<v.minDays){m.textContent='Maximum stay can’t be less than the minimum.';return}
    if(v.win&&v.win<v.lead){m.textContent='Booking window can’t be shorter than the lead time.';return}
    $('sSave').disabled=true;
    try{await db.collection('settings').doc('booking').set(v);sDirty=false;m.textContent='Settings saved ✓'}
    catch(e){m.textContent='Could not save. Please try again.'}
    $('sSave').disabled=false;
  };
  var blocks=[],xarm=null;
  $('xadd').onclick=async function(){
    var m=$('xmsg');m.textContent='';
    var s=$('xs').value,e=$('xe').value,why=$('xr').value.trim();
    if(!s||!e||e<s||e<today){m.textContent='Pick valid dates (end after start, not in the past).';return}
    if(blocks.some(function(b){return s<=b.end&&e>=b.start})){m.textContent='Those dates overlap an existing block.';return}
    $('xadd').disabled=true;
    try{
      await db.collection('blackouts').doc('x'+Date.now()+Math.random().toString(36).slice(2,6)).set({start:s,end:e,reason:why,created:Date.now()});
      var n=res.filter(function(r){return r.status!=='cancelled'&&s<=r.end&&e>=r.start}).length;
      $('xs').value='';$('xe').value='';$('xr').value='';
      m.textContent='Dates blocked ✓'+(n?' — '+n+' existing reservation'+(n>1?'s':'')+' overlap, manage them below.':'');
    }catch(x){m.textContent='Could not save.'}
    $('xadd').disabled=false;
  };
  function renderBlocks(){
    var box=$('xlist');box.textContent='';
    var list=blocks.filter(function(b){return b.end>=today}).sort(function(a,b){return a.start<b.start?-1:1});
    if(!list.length){box.appendChild(mk('p','empty','No blocked dates.'));return}
    list.forEach(function(b){
      var d=mk('div','item');
      d.appendChild(mk('b',null,fmt(b.start)+' → '+fmt(b.end)));
      if(b.reason)d.appendChild(mk('div',null,b.reason));
      var on=xarm===b.id,x=mk('button','small danger',on?'Tap again to confirm':'Unblock');x.type='button';x.style.marginTop='8px';
      x.onclick=async function(){
        if(!on){xarm=b.id;renderBlocks();return}
        xarm=null;try{await db.collection('blackouts').doc(b.id).delete()}catch(e){}renderBlocks();
      };
      d.appendChild(x);box.appendChild(d);
    });
  }
  db.collection('blackouts').onSnapshot(function(snap){
    blocks=snap.docs.map(function(d){return Object.assign({id:d.id},d.data())});xarm=null;renderBlocks();
  },function(){$('xlist').textContent='Could not load blocked dates.'});
  ['fu','fl','ff','ft','fw','fc'].forEach(function(i){$(i).addEventListener('change',renderRes)});
  function renderRes(){
    var box=$('rlist');box.textContent='';
    var fu=$('fu').value,fl=$('fl').value,ff=$('ff').value,ft=$('ft').value,fw=$('fw').value,fc=$('fc').checked;
    var list=res.filter(function(r){
      if(!fc&&r.status==='cancelled')return false;
      if(fu&&r.userId!==fu)return false;
      if(fl&&r.location!==fl)return false;
      if(ff&&r.end<ff)return false;
      if(ft&&r.start>ft)return false;
      if(fw==='cur'&&r.end<today)return false;
      if(fw==='past'&&r.end>=today)return false;
      return true;
    }).sort(function(a,b){var c=a.start<b.start?-1:1;return fw==='cur'?c:-c});
    $('rcount').textContent='('+list.length+')';
    if(!list.length){box.appendChild(mk('p','empty','No reservations match.'));return}
    list.forEach(function(r){
      var u=uOf(r.userId),cancelled=r.status==='cancelled',past=r.end<today;
      var d=mk('div','item'+(cancelled||past?' off':''));d.style.borderLeft='6px solid '+hslOf(r.userId);
      d.appendChild(mk('b',null,fmt(r.start)+' → '+fmt(r.end)));
      if(cancelled)d.appendChild(mk('span','badge off','CANCELLED'));
      else if(past)d.appendChild(mk('span','badge off','PAST'));
      else if(r.start<=today)d.appendChild(mk('span','badge','ONGOING'));
      d.appendChild(mk('div',null,(r.name||r.userId)+(r.nick?' ('+r.nick+')':'')+' · '+r.userId+' · '+r.location));
      if(r.remark)d.appendChild(mk('div',null,r.remark));
      if(!past&&editing===r.id){
        var f=mk('div'),es=document.createElement('input'),ee=document.createElement('input'),er=document.createElement('input'),el=null;
        es.type='date';ee.type='date';es.value=r.start;ee.value=r.end;er.value=r.remark||'';
        var fld=function(t,n){f.appendChild(mk('label',null,t));f.appendChild(n)};
        fld('Start date',es);fld('End date',ee);
        if(u&&u.admin){el=document.createElement('select');LOCS.forEach(function(x){opt(el,x,x)});el.value=r.location;fld('Location',el)}
        fld('Remark',er);
        var em=mk('div','msg');f.appendChild(em);
        var a=mk('div','acts');
        var sv=mk('button','small','Save');sv.type='button';
        sv.onclick=async function(){
          var s=es.value,e=ee.value;
          if(!s||!e||e<s){em.textContent='Pick valid dates.';return}
          if(clash(s,e,r.id)){em.textContent='Those dates overlap with another reservation.';return}
          try{await upd(r.id,{start:s,end:e,remark:er.value.trim(),location:el?el.value:r.location});editing=null}
          catch(x){em.textContent='Could not save.';return}
          renderRes();
        };
        var cl=mk('button','small','Close');cl.type='button';cl.onclick=function(){editing=null;renderRes()};
        a.appendChild(sv);a.appendChild(cl);f.appendChild(a);d.appendChild(f);
      }else if(!past){
        var a2=mk('div','acts');
        var act=function(label,key,fn,danger){
          var on=rarm===r.id+key,b=mk('button','small'+(danger?' danger':''),on?'Tap again to confirm':label);b.type='button';
          b.onclick=async function(){
            if(!on){rarm=r.id+key;renderRes();return}
            rarm=null;try{await fn()}catch(x){}renderRes();
          };
          a2.appendChild(b);
        };
        if(cancelled){
          act('Restore','rs',function(){
            if(clash(r.start,r.end,r.id)){showNote('Cannot restore: those dates overlap with another reservation.');window.scrollTo(0,0);return}
            return upd(r.id,{status:'active'});
          });
          act('Delete','rd',function(){return db.collection('reservations').doc(r.id).delete()},true);
        }else{
          var eb=mk('button','small','Edit');eb.type='button';eb.onclick=function(){editing=r.id;rarm=null;renderRes()};a2.appendChild(eb);
          act('Cancel','rc',function(){return upd(r.id,{status:'cancelled'})},true);
          act('Delete','rd',function(){return db.collection('reservations').doc(r.id).delete()},true);
        }
        d.appendChild(a2);
      }
      box.appendChild(d);
    });
  }
  db.collection('reservations').onSnapshot(function(snap){
    res=snap.docs.map(function(d){return Object.assign({id:d.id},d.data())});renderRes();
  },function(){$('rlist').textContent='Could not load reservations.'});
  db.collection('users').onSnapshot(function(snap){
    rows=snap.docs.map(function(d){var v=d.data();return {id:d.id,email:v.email||'',phone:v.phone||'',admin:!!v.isAdmin,loc:v.location||'',enabled:v.enabled!==false,name:v.name||'',nick:v.nick||''}});
    armed=null;render();fillSelects();renderRes();
  },function(){$('list').textContent='Could not load users.'});

  // ---- data tab: export / import / publish ----
  function dataStat(){var d=Store.dirtyNames();$('dstat').textContent=d.length?'Changed in this browser: '+d.join(', ')+' (not yet published)':'No local changes. Showing the repository data.'}
  function dmsg(t){$('dmsg').textContent=t||''}
  $('dexp').onclick=function(){
    Store.names().forEach(function(n){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([Store.toJSON(n)],{type:'application/json'}));a.download=n+'.json';document.body.appendChild(a);a.click();a.remove()});
    dmsg('Downloaded. Commit these files into the data/ folder.');
  };
  $('dimp').onclick=function(){$('dfile').click()};
  $('dfile').onchange=async function(){
    var f=Array.from(this.files),ok=[];this.value='';
    try{
      for(var i=0;i<f.length;i++){var n=f[i].name.replace(/\.json$/i,'');if(Store.names().indexOf(n)<0)throw new Error(f[i].name+' is not a data file.');Store.replace(n,JSON.parse(await f[i].text()));ok.push(n)}
      dmsg('Imported: '+ok.join(', '));
    }catch(e){dmsg('Import failed: '+e.message)}
    dataStat();
  };
  $('ddrop').onclick=async function(){
    if(!Store.dirtyNames().length){dmsg('Nothing to discard.');return}
    if(!confirm('Discard changes made in this browser and reload the repository data?'))return;
    await Store.discardLocal();dmsg('Reloaded from the repository files.');dataStat();
  };
  try{$('ghRepo').value=localStorage.getItem('tbh_gh_repo')||'';$('ghBranch').value=localStorage.getItem('tbh_gh_branch')||'main';$('ghPath').value=localStorage.getItem('tbh_gh_path')||'data/';$('ghTok').value=sessionStorage.getItem('tbh_gh_tok')||''}catch(e){}
  (function(){ // on GitHub Pages, guess owner/repo from the URL so only the token is needed
    var mt=/^([\w-]+)\.github\.io$/i.exec(location.hostname),seg=location.pathname.split('/')[1];
    if(mt&&seg&&!$('ghRepo').value)$('ghRepo').value=mt[1]+'/'+seg;
  })();
  var ac=Store.autoSyncConfig();
  if(ac){$('ghRepo').value=ac.repo;$('ghBranch').value=ac.branch;$('ghPath').value=ac.path;$('ghTok').value=ac.token}
  $('ghAuto').checked=true;
  window.addEventListener('tbh-sync',function(e){
    var s=e.detail,t={pending:'Live save: waiting…',saving:'Live save: saving…',saved:'Live save: all changes saved ✓',error:'Live save failed: '+s.message,off:''}[s.status]||'';
    if(t)$('ghMsg').textContent=t;
  });
  $('ghPush').onclick=async function(){
    var m=$('ghMsg'),c={repo:$('ghRepo').value.trim(),branch:$('ghBranch').value.trim()||'main',path:$('ghPath').value.trim(),token:$('ghTok').value.trim()};
    if(!/^[\w.-]+\/[\w.-]+$/.test(c.repo)||!c.token){m.textContent='Enter the repository (owner/name) and a token.';return}
    if(c.path&&c.path.slice(-1)!=='/')c.path+='/';
    try{localStorage.setItem('tbh_gh_repo',c.repo);localStorage.setItem('tbh_gh_branch',c.branch);localStorage.setItem('tbh_gh_path',c.path);sessionStorage.setItem('tbh_gh_tok',c.token)}catch(e){}
    Store.setAutoSync($('ghAuto').checked?c:null);
    var d=Store.dirtyNames();if(!d.length){m.textContent=$('ghAuto').checked?'Live saving is on. Changes will commit automatically.':'Nothing to publish.';return}
    $('ghPush').disabled=true;m.textContent='Publishing…';
    try{await Store.pushToGitHub(c,d);m.textContent='Published '+d.join(', ')+' ✓ (the site updates after GitHub Pages redeploys)'}
    catch(e){m.textContent='Could not publish: '+e.message}
    $('ghPush').disabled=false;
  };
})();
};
