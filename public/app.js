
let box=document.querySelector('#box'),msg=document.querySelector('#msg'),state,key='',rows=[],ans=[],idx=0,filter=''
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

function show(s){box.innerHTML=s;msg.textContent='';scrollTo(0,0)}
async function api(op,data,cb){msg.textContent='正在处理…';try{let res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...data})}),r=await res.json();msg.textContent=r.error||'';if(!r.error)cb(r)}catch{msg.textContent='网络异常，请重试'}}

let samples={}
function home(){
  key=''; rows=[]; state=null; ans=[]
  show('<p>正在读取赛事信息…</p>')
  api('status',{},s=>{
    samples=s.samples
    show(`<div class="hero">
  <strong>来 说 杯</strong>
  <h1>古诗词大赛</h1>
      <p>小学一年级至高三 · 看上句，接下句</p>
  </div>
      <div class="card">
        <div class="row">
  <b>${s.signup?'报名开放中':'报名已关闭'}</b>
          <small>${s.exam?'海选进行中':'海选暂未开放'}</small></div>
        <p>按报名年级出题，每轮随机抽取 10 首，每题 10 分。晋级后凭原参赛码参加复试，两轮诗目不重复。</p>
        ${s.signup?'<button class="primary wide" onclick="join()">立即报名 →</button>':''}
        <button class="wide" onclick="lookup()">凭参赛码答题 / 查成绩</button>
      </div>`)
  })
}

function join(){
  show(`<form class="card" onsubmit="event.preventDefault();this.querySelector('button').disabled=true;api('join',Object.fromEntries(new FormData(this)),result).finally(()=>this.querySelector('button').disabled=false)"><h2>海选报名</h2>
  <label>选手姓名或昵称<input required name="name" maxlength="16" placeholder="请填写便于老师识别的名字">
  </label>
  <label>所在年级<select name="grade" required onchange="showSamples(this.value)">
    <option value="" disabled selected>请选择所在年级</option>
    ${Object.keys(samples).map(g=>'<option>'+esc(g)+'</option>').join('')}
  </select>
  <small>两轮都按所选年级出题，报名后无法自行更改。</small>
  <small id="samples" aria-live="polite"></small>
  </label>
  <label>
  <input type="checkbox" name="consent" value="yes" required> 家长已同意主办方为本次比赛保存姓名或昵称、年级和成绩。可联系主办方申请删除。</label>
  <button class="primary wide">领取参赛码</button>
  <small>已报名请用原参赛码查询，请勿重复报名。</small>
  </form>`)}

function showSamples(grade){
  box.querySelector('#samples').textContent=' '+grade+'诗目示例：'+samples[grade].map(t=>'《'+t+'》').join('、')
}

const pinKey='laishuo.savedPins.v1'
function savedPins(){
  try{
    const list=JSON.parse(localStorage.getItem(pinKey)||'[]')
    return list.filter(p=>p && typeof p.code==='string' && /^[A-F0-9]{16}$/.test(p.code) && typeof p.name==='string' && typeof p.grade==='string')
  }catch{return []}
}
function updatePin(r,remove=false){
  try{
    const list=savedPins().filter(p=>p.code!==r.code)
    if(!remove) list.unshift({code:r.code,name:r.name,grade:r.grade})
    if(list.length) localStorage.setItem(pinKey,JSON.stringify(list))
    else localStorage.removeItem(pinKey)
    return true
  }catch{return false}
}
function lookup(){
  const pins=savedPins()
  show(`<form class="card" onsubmit="event.preventDefault();lookupPin(this,event.submitter)"><h2>我的比赛</h2>
  ${pins.length?`<label>本机已保存的参赛码
    <select name="saved" onchange="choosePin(this.form)">
      <option value="">选择选手，自动填入参赛码</option>
      ${pins.map(p=>'<option value="'+p.code+'">'+esc(p.name)+' · '+esc(p.grade)+' · 尾号 '+p.code.slice(-4)+'</option>').join('')}
    </select></label>
    <button hidden type="button" class="link" name="forget" onclick="forgetPin(this.form)">从本机删除所选参赛码</button>`:''}
  <input name="pin" required autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="参赛码" placeholder="输入 16 位参赛码">
  <button class="primary wide" type="submit">查询参赛状态</button>
  <button class="wide" type="submit" value="save">保存到本机并查询</button>
  <small>仅保存在当前浏览器。使用这台设备的人也能凭码答题，请勿在公用设备上保存。</small>
  </form>`)
}
function choosePin(form){
  const {pin,saved,forget}=form.elements
  pin.value=saved.value
  forget.hidden=!saved.value
}
function forgetPin(form){
  const code=form.elements.saved.value
  if(!code||!confirm('从本机删除尾号 '+code.slice(-4)+' 的参赛码？报名和成绩不受影响。'))return
  if(updatePin({code},true))lookup()
  else msg.textContent='无法删除，请检查浏览器存储权限。'
}
function lookupPin(form,button){
  const code=form.elements.pin.value.replace(/\s/g,'').toUpperCase()
  const save=button?.value==='save'
  api('get',{code},r=>{
    if(!form.isConnected)return
    result(r)
    if(save)savePin(r)
  })
}
function savePin(r){
  if(updatePin(r)){
    const button=box.querySelector('.save-pin')
    button.textContent='已保存到本机'
    button.disabled=true
  }else msg.textContent='浏览器无法保存，请截图保留参赛码。'
}

function result(r){state=r;const saved=savedPins().some(p=>p.code===r.code);show(`<div class="card">
  <small>${r.grade} · ${esc(r.name)}</small>
  <h2>${r.s1===null?'报名成功':r.s2!==null?'复试完成':r.pass?'恭喜晋级复试':'海选已交卷'}</h2>${r.s1===null?'':'<p>海选 '+r.s1+' 分'+(r.s2!==null?' · 复试 '+r.s2+' 分':'')+'</p>'}<div class="code">${r.code}</div><button class="wide save-pin" onclick="savePin(state)" ${saved?'disabled':''}>${saved?'已保存到本机':'保存参赛码到本机'}</button><p>下次在同一浏览器选择选手即可填入。请勿在公用设备上保存，建议另存截图备份。</p>${r.qs.length?'<small>本轮 10 题，每个参赛码限交一次。退出后需要从第一题重新作答。</small><button class="wide primary" onclick="ans=[];idx=0;quiz()">开始'+(r.pass?'复试':'海选')+' →</button>':r.s1===null?'海选还未开放，请留意通知，届时从同一链接进入。':r.s2===null?'暂未获得复试资格，请关注主办方通知。':'感谢参与！'}<button class="wide" onclick="api('get',{code:state.code},result)">刷新状态</button></div>`)}

function quiz(){
  let card=box.querySelector('.quiz')
  const starting=!card
  if(starting){
    box.innerHTML=`<div class="card quiz">
      <div class="row"><b>${esc(state.grade)} · ${state.pass?'复试':'海选'} · 选出下一句</b><span class="count"></span></div>
      <progress max="10" aria-label="答题进度"></progress>
      <div class="verse" aria-live="polite"><small></small><div></div></div>
      <div class="choices">${[0,1,2].map(i=>'<button class="wide" onclick="choose('+i+')"></button>').join('')}</div>
      <div class="row actions"><button onclick="idx--;quiz()">上一题</button><button class="primary" onclick="next()"></button></div>
    </div>`
    card=box.querySelector('.quiz')
  }
  msg.textContent=''
  const q=state.qs[idx]
  card.querySelector('.count').textContent=(idx+1)+' / 10'
  card.querySelector('progress').value=idx+1
  card.querySelector('.verse small').textContent='《'+q.title+'》'
  card.querySelector('.verse div').textContent=q.line+'，'
  card.querySelectorAll('.choices button').forEach((button,i)=>{
    button.textContent='ABC'[i]+'　'+q.options[i]
  })
  card.querySelector('.actions button').disabled=idx===0
  card.querySelector('.primary').textContent=idx===9?'确认交卷':'下一题 →'
  updateSelection()
  if(starting) card.scrollIntoView({block:'nearest'})
}

function choose(i){
  ans[idx]=i
  updateSelection()
}

function updateSelection(){
  box.querySelectorAll('.choices button').forEach((button,i)=>{
    const selected=ans[idx]===i
    button.classList.toggle('active',selected)
    button.setAttribute('aria-pressed',String(selected))
  })
  box.querySelector('.primary').disabled=ans[idx]==null
}

function next(){if(idx<9){idx++;quiz()}else if(confirm('交卷后不能修改，确定提交吗？'))api('submit',{code:state.code,round:state.pass?2:1,answers:ans},result)}

function admin(){
  show(`<form class="card" onsubmit="event.preventDefault();key=this.elements.pw.value;refresh()">
  <h2>赛事管理</h2>
  <input required name="pw" type="password" placeholder="管理密码">
  <button class="wide primary">进入后台</button>
  </form>`)}
let poems={}, flags={}

function refresh(){api('list',{key},r=>{flags={signup:!!r.signup,exam:!!r.exam};rows=r.rows.sort((a,b)=>(b.s1??-1)-(a.s1??-1));poems=r.poems;panel()})}

function poemList(){
  const groups=Object.entries(poems).filter(([grade])=>!Object.hasOwn(poems,filter)||grade===filter)
  return groups.map(([grade,titles])=>`<details><summary>${esc(grade)}诗库 · ${titles.length} 首</summary>${titles.map(esc).join(' / ')}</details>`).join('')
}

function panel(){
  show(`<div class="card">
  <div class="row">
  <b>报名 ${rows.length} · 晋级 ${rows.filter(x=>x.pass).length}</b>
  <button onclick="refresh()">刷新</button>
  </div>
  <div class="item">
  <label>
  <input type="checkbox" ${flags.signup?'checked':''} onchange="toggleStage('signup',this)"> 接受新报名</label><label>
  <input type="checkbox" ${flags.exam?'checked':''} onchange="toggleStage('exam',this)"> 开放海选答题与交卷</label><small>关闭海选后，尚未交卷的选手也无法提交。已晋级选手可继续复试。</small>
</div>
<select onchange="filter=this.value;panel()">${['全部年级',...Object.keys(poems),'已晋级'].map(v=>'<option '+(v===filter?'selected':'')+'>'+v+'</option>').join('')}</select><small>按海选成绩排序。勾选后立即开放复试，复试交卷后锁定。</small>${rows.map((x,i)=>filter&&filter!=='全部年级'&&filter!==x.grade&&!(filter==='已晋级'&&x.pass)?'':`<div class="row item"><div>
  <b>${esc(x.name)}</b> · ${x.grade}<small>海选 ${x.s1??'未交'}　复试 ${x.s2??'未交'}</small>
  <details style="margin-top:6px">
    <summary style="cursor:pointer;font-size:14px">查看完整参赛码 · 尾号 ${x.id.slice(-4)}</summary>
    <code style="user-select:all;font-size:15px;overflow-wrap:anywhere">${esc(x.id)}</code>
    <button type="button" class="link" onclick="copyEntryCode(this)">复制</button>
  </details></div>
  <label>
  <input type="checkbox" ${x.pass?'checked':''} ${x.s1===null||x.s2!==null?'disabled':''} onchange="changePass(${i},this)">晋级</label></div>`).join('')||'<p>暂无符合条件的选手</p>'}${poemList()}</div>`)}

async function copyEntryCode(button) {
  const code = button.previousElementSibling
  try {
    await navigator.clipboard.writeText(code.textContent)
    button.textContent = '已复制'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(code)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    button.textContent = '请手动复制'
  }
  setTimeout(() => { button.textContent = '复制' }, 2500)
}

function toggleStage(field,el) {
  const value=el.checked
  el.checked=!value
  if(confirm('确认'+(value?'开放':'关闭')+(field==='signup'?'报名':'海选')+'？')){
    api('settings',{key,...flags,[field]:value},refresh)
  }
}

function changePass(i,el){let pass=el.checked;el.checked=!pass;if(confirm((pass?'确认晋级':'撤销晋级')+' · '+rows[i].name+'？'))api('pass',{key,code:rows[i].id,pass},refresh)}
home()
