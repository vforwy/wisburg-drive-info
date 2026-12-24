'use strict';
const el=id=>document.getElementById(id);
// The relay independently enforces the active mode before any selection is frozen.
const endpoint='https://wisburg-trigger.wuying9413.workers.dev/request';
const mode=new URLSearchParams(location.search).get('test')==='1'?'probe':'live';
let runId;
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
  return {doc,id:file.id,version:file.version,props:file.appProperties};
}
function controls(){
  reportControls();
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
      saved.props=choices.props;
      if(!selected.size||[...selected].every(id=>items.doc.days[date]?.some(x=>x.id===id)))days[date]=items.doc.days[date]||days[date];
      draw();tell('已保留勾选，请确认后提交。');return;
    }
    runId=items.doc.run_id;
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
el('submit').onclick=()=>persist(false);
async function persist(freeze){
  if(busy||(!selected.size&&!confirm('确认当天不选任何材料？')))return;
  busy=true;controls();tell('');
  try{
    const latest=await read('selection');
    if(latest.id!==saved.id||JSON.stringify(latest.doc.days[date])!==JSON.stringify(saved.doc.days[date]))
      throw Error('另一台设备已提交，请刷新后重新勾选。未覆盖云端选择。');
    const entry=dirty||!saved.doc.days[date]?{ids:[...selected],submitted_at:new Date().toISOString()}:saved.doc.days[date];
    if(freeze){
      latest.doc.requests??={};
      const prior=latest.doc.requests[date];
      if(prior&&JSON.stringify(prior.entry)!==JSON.stringify(entry))
        throw Error('该日期已有确认快照，不能覆盖。');
      latest.doc.requests[date]=prior||{entry,run_id:runId};
    }
    if(freeze&&latest.doc.requests?.[date]&&saved.doc.requests?.[date]){
      saved=latest;dirty=false;draft(true);return latest.doc.requests[date];
    }
    latest.doc.days[date]=entry;
    const check=await request(api+'/'+latest.id+'?fields=version,shared,trashed');
    if(check.version!==latest.version||check.shared!==false||check.trashed)throw Error('文件发生变化，请刷新后再试。');
    await request('https://www.googleapis.com/upload/drive/v3/files/'+latest.id+'?uploadType=media',{
      method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(latest.doc)
    });
    const verified=await read('selection');
    if(JSON.stringify(verified.doc.days[date])!==JSON.stringify(entry))throw Error('回读校验失败，请刷新核对。');
    if(freeze&&JSON.stringify(verified.doc.requests?.[date])!==JSON.stringify(latest.doc.requests[date]))
      throw Error('快照校验失败，尚未发送请求。');
    saved=verified;dirty=false;draft(true);
    return verified.doc.requests?.[date];
  }catch(e){fail(e)}finally{busy=false;controls()}
};

const states={accepted:'请求已接收，等待云端启动',pending:'请求已登记，请勿重复提交',
  checking:'正在核对云端材料',writing:'正在生成和校验报告',publishing:'正在发布飞书',
  done:'飞书已发布并回读',failed:'任务失败，请检查云端记录',stale:'云端数据库未就绪',
  ready:'联调通过，未生成报告',unknown:'请求结果待核实',rejected:'触发被拒绝，请检查例行任务',
  denied:'账号未授权',disabled:'暂未开放',conflict:'该日期已登记其他快照',invalid:'请求格式有误'};
function reportControls(){
  const active=endpoint.startsWith('https://')&&['probe','live'].includes(mode);
  el('generate').hidden=!active;
  el('generate').textContent=mode==='probe'?'仅测试连接':'确认生成报告';
  const frozen=mode==='live'&&saved?.doc?.requests?.[date];
  const changed=frozen&&(dirty||JSON.stringify(frozen.entry)!==JSON.stringify(saved.doc.days[date]));
  el('generate').disabled=busy||!selected.size||!Number.isSafeInteger(runId)||!!changed;
  const key='job_'+mode+'_'+date;
  const status=saved?.props?.[key];
  if(status)el('generate').disabled=true;
  if(changed&&!status){el('progress').hidden=false;el('progress').textContent='本日已有确认快照，修改不会覆盖已确认的报告。';return}
  el('progress').hidden=!active||!status;
  el('progress').textContent=states[status]||'';
}
async function fingerprint(day,snap){
  const bytes=new TextEncoder().encode(JSON.stringify([day,snap.run_id,snap.entry.submitted_at,snap.entry.ids]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
el('cancel').onclick=()=>el('confirmReport').close();
el('generate').onclick=()=>{
  if(!endpoint||busy||!selected.size||el('generate').disabled)return;
  if(!window.google?.accounts?.id){fail(Error('Google 登录组件未加载，请刷新重试。'));return}
  if(Date.now()>=expires){el('auth').hidden=false;fail(Error('授权已过期，请先点击「继续」重新登录。'));return}
  const day=date, dialog=el('confirmReport');
  el('details').textContent=day+' · '+selected.size+' 篇。'+(mode==='probe'?'仅检查连接，不写报告，不发飞书。':'点击下方 Google 按钮完成本人确认后，将锁定本次选题、生成综合日报并发布至个人飞书。每天仅生成一次。');
  const box=el('identity');box.replaceChildren();
  dialog.showModal();
  window.google.accounts.id.initialize({client_id:'696498361386-1vgjemji43akt2ti37fdb1as95q45opn.apps.googleusercontent.com',
    callback:async result=>{
      if(!dialog.open||day!==date||busy||!result.credential)return;
      dialog.close();
      busy=true;controls();
      try{
        const check=await fetch(endpoint+'?check=1',{method:'POST',redirect:'error',
          headers:{Authorization:'Bearer '+result.credential},signal:AbortSignal.timeout(15000)});
        const {status}=await check.json();
        if(!check.ok||status!==mode){
          tell((states[status]||'当前只开放连接测试')+'，尚未锁定选题。',true);
          el('message').scrollIntoView({block:'nearest'});return;
        }
      }catch{fail(Error('无法连接报告服务，尚未锁定选题。'));return}
      finally{busy=false;controls()}
      if(day!==date)return;
      const snap=mode==='probe'?{entry:{ids:[],submitted_at:day},run_id:0}:await persist(true);
      if(!snap)return;
      busy=true;controls();
      try{
        const digest=await fingerprint(day,snap);
        const res=await fetch(endpoint,{method:'POST',redirect:'error',headers:{
          Authorization:'Bearer '+result.credential,'Content-Type':'application/json'},
          body:JSON.stringify({day,digest,mode}),signal:AbortSignal.timeout(20000)});
        const {status}=await res.json();
        if(['accepted','pending','unknown'].includes(status)) saved.props['job_'+mode+'_'+day]=status;
        tell(states[status]||states.unknown,!res.ok);
        el('message').scrollIntoView({block:'nearest'});
      }catch{tell(states.unknown,true)}finally{busy=false;controls()}
    }});
  window.google.accounts.id.renderButton(box,{type:'standard',text:'continue_with',size:'large'});
};
