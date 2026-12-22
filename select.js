'use strict';
const el=id=>document.getElementById(id);
const api='https://www.googleapis.com/drive/v3/files';
const scope='https://www.googleapis.com/auth/drive.file';
const list=document.querySelector('section');
let expires=0,token, days, saved, date, only=false, busy=false, dirty=false, selected=new Set();
const tell=(text,bad=false)=>{el('message').textContent=text;el('message').dataset.bad=bad?'yes':'no'};
async function request(url,options={}){
  const res=await fetch(url,{...options,cache:'no-store',headers:{Authorization:'Bearer '+token,...options.headers}});
  if(res.status===401){expires=0;el('auth').hidden=false;throw Error('授权已过期，请点「继续」后再提交。')}
  if(!res.ok)throw Error('云盘请求失败（'+res.status+'），请检查账号和网络。');
  return res.json();
}
async function read(role){
  const name='wisburg-'+role+'.json';
  const params=new URLSearchParams({q:"trashed = false and name = '"+name+"'",fields:'nextPageToken,files(id,shared,ownedByMe,appProperties,version)'});
  const found=await request(api+'?'+params),file=found.files[0];
  if(found.files.length!==1||found.nextPageToken||file.shared!==false||!file.ownedByMe||file.appProperties?.wisburgPicker!==role)
    throw Error('未找到唯一的私有选题文件，请使用正确的 Google 账号。');
  const doc=await request(api+'/'+file.id+'?alt=media');
  if(doc.format!=='wisburg-'+role+'-v1'||!doc.days||Array.isArray(doc.days))throw Error('文件格式异常，已停止操作。');
  return {doc,id:file.id,version:file.version};
}
function controls(){
  el('counter').textContent='已选 '+selected.size+' / '+days[date].length;
  el('state').textContent=busy?'正在同步…':dirty?'尚未提交':saved.doc.days[date]?'已同步至 Drive':'尚未选择';
  el('submit').disabled=busy||(!dirty&&!!saved.doc.days[date])||!days[date].length;
  for(const k of ['day','filter','choices','reload'])el(k).disabled=busy;
}
function draw(){
  list.replaceChildren();
  el('filter').textContent=only?'查看全部':'只看已选';
  el('summary').textContent='当天收录 · '+days[date].length+' 篇';
  for(const x of days[date]){
    if(only&&!selected.has(x.id))continue;
    const row=document.createElement('label'),box=document.createElement('input'),name=document.createElement('b'),line=document.createElement('span');
    box.type='checkbox';box.checked=selected.has(x.id);name.textContent=x.org;
    line.append(name,' - '+x.title);row.append(box,line);list.append(row);
    box.onchange=()=>{
      if(box.checked)selected.add(x.id);else selected.delete(x.id);
      dirty=true;draft(true);tell('');if(only)draw();else controls();
    };
  }
  if(!list.childElementCount){const p=document.createElement('p');p.textContent=only?'还没有选中材料':'当天没有新增材料';list.append(p)}
  controls();
}
function draft(write){
  try{
    const key='wisburg-draft:'+saved.id+':'+date;
    if(write){
      if(dirty)sessionStorage.setItem(key,JSON.stringify({ids:[...selected],base:saved.doc.days[date]?.submitted_at}));
      else sessionStorage.removeItem(key);
      return;
    }
    const d=JSON.parse(sessionStorage.getItem(key));
    if(!d)return;
    if(d.base!==saved.doc.days[date]?.submitted_at||!Array.isArray(d.ids)||!d.ids.every(id=>days[date].some(x=>x.id===id))){
      sessionStorage.removeItem(key);tell('云端记录有变化，已加载云端版本。');return;
    }
    selected=new Set(d.ids);dirty=true;tell('已恢复本页未提交的选择。');
  }catch{} // Storage may be disabled in private browsing.
}
function show(key){
  date=key;el('day').value=date;only=false;dirty=false;
  selected=new Set(saved.doc.days[date]?.ids||[]);
  draft(false);draw();window.scrollTo(0,0);
}
el('day').onchange=()=>{
  if(dirty&&!confirm('切换日期会丢弃未提交的选择，继续吗？')){el('day').value=date;return}
  if(dirty){dirty=false;draft(true)}
  tell('');show(el('day').value);
};
el('filter').onclick=()=>{only=!only;draw();window.scrollTo(0,0)};
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}};
function fail(e){tell(e.message||'请求失败，请重试。',true);el('state').textContent='未同步，请查看提示';el('message').scrollIntoView({block:'nearest'})}
async function connected(result){
  if(!result.access_token){fail(Error('未获得授权，点击「继续」可重试。'));return}
  token=result.access_token;
  if(result.expires_in)expires=Date.now()+Number(result.expires_in)*1000-30000;
  tell('正在读取云盘…');
  try{
    const [items,choices]=await Promise.all([read('candidates'),read('selection')]);
    if(dirty&&saved&&saved.id!==choices.id)throw Error('账号已变更，请切回原来的账号。');
    el('welcome').hidden=el('auth').hidden=true;tell('');
    if(dirty){
      if(!selected.size||[...selected].every(id=>items.doc.days[date]?.some(x=>x.id===id)))days[date]=items.doc.days[date]||days[date];
      draw();tell('已保留勾选，请确认后提交。');return;
    }
    const previous=date;

    days=items.doc.days;saved=choices;
    const keys=Object.keys(days).sort().reverse();
    const asked=new URLSearchParams(location.search).get('day');
    el('day').replaceChildren(...keys.map(k=>new Option(k,k)));
    show(keys.includes(previous)?previous:keys.includes(asked)?asked:keys[0]);
    if(asked&&!keys.includes(asked))tell('原日期不在当前列表，正在显示最近一次收录。');
    el('day').hidden=el('panel').hidden=el('bar').hidden=false;
  }catch(e){el('auth').hidden=false;fail(e)}
}
el('login').onclick=()=>authorize('');
el('switchAccount').onclick=()=>authorize('select_account');
el('reload').onclick=async()=>{
  if(busy)return;
  if(Date.now()>=expires)return authorize('');
  busy=true;controls();
  try{await connected({access_token:token})}finally{busy=false;controls()}
};
function authorize(prompt){
  if(!window.google?.accounts?.oauth2){tell('无法加载 Google 登录，请用 Safari 或 Chrome 打开并检查网络。',true);return}
  window.google.accounts.oauth2.initTokenClient({
    client_id:'696498361386-1vgjemji43akt2ti37fdb1as95q45opn.apps.googleusercontent.com',
    scope,prompt,include_granted_scopes:false,callback:connected,
    error_callback:()=>tell('登录未完成，请允许弹窗或用系统浏览器打开。',true)
  }).requestAccessToken();
};
el('submit').onclick=async()=>{
  if(busy||(!selected.size&&!confirm('确认当天不选任何材料？')))return;
  busy=true;controls();tell('');
  try{
    const latest=await read('selection');
    if(latest.id!==saved.id||JSON.stringify(latest.doc.days[date])!==JSON.stringify(saved.doc.days[date]))
      throw Error('另一台设备已提交，请刷新后重新勾选。未覆盖云端选择。');
    const entry={ids:[...selected],submitted_at:new Date().toISOString()};
    latest.doc.days[date]=entry;
    const check=await request(api+'/'+latest.id+'?fields=version,shared,trashed');
    if(check.version!==latest.version||check.shared!==false||check.trashed)throw Error('文件发生变化，请刷新后再试。');
    await request('https://www.googleapis.com/upload/drive/v3/files/'+latest.id+'?uploadType=media',{
      method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(latest.doc)
    });
    const verified=await read('selection');
    if(JSON.stringify(verified.doc.days[date])!==JSON.stringify(entry))throw Error('回读校验失败，请刷新核对。');
    saved=verified;dirty=false;draft(true);
  }catch(e){fail(e)}finally{busy=false;controls()}
};
