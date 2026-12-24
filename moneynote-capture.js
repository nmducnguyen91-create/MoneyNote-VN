/* ═══ TỰ GHI TỪ THÔNG BÁO IPHONE ═══
 * Phím tắt iOS 27 (Tự động hoá → Thông báo) gửi thông báo ngân hàng tới /api/ghi (api/ghi.js trên Vercel), từ đó vào hộp nhận tin
 *   inbox/{mã bí mật}/items/{id} · { noiDung: "App\nTiêu đề\nNội dung" }   (chỉ cho tạo, không ai đọc được ngoài chủ tài khoản)
 * App mở lên thì lấy tin về, lọc OTP/quảng cáo, chống trùng, tự ghi vào sổ rồi xoá tin khỏi hộp.
 * Tin chưa chắc chắn (chưa biết tài khoản, có thể trùng, có thể tự chuyển khoản…) nằm ở danh sách "Chờ xem lại".
 * Trạng thái: db._cap = {on, tok, map:{khoá nguồn: id tài khoản}, seen:[…]} · db._capPend = [{id, raw, app, at, it, key, why}]
 */
(function(){
'use strict';
const PROJ='projects/fintrack-vn/databases/(default)/documents/';
const base=()=>window.__capBase||'https://firestore.googleapis.com/v1/';
const DAY=864e5;
const nz=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const dayN=s=>new Date(s+'T00:00:00').getTime();
const cfg=()=>db._cap||{};
const pend=()=>Array.isArray(db._capPend)?db._capPend:[];
const hash=s=>{let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return h>>>0};

/* ── Đọc nội dung thông báo ── */
const OTP=/\botp\b|ma xac (?:thuc|nhan)|mat khau|ma pin/;
const PROMO=/khuyen mai|uu dai|giam gia|voucher|qua tang|trung thuong|dang nhap|mo the ngay|vay ngay/;
/* nhắc nợ, báo sao kê: có số tiền nhưng chưa có giao dịch */
const DUE=/den han|han thanh toan|toi thieu|sao ke (?:ky|thang)/;
const BANKWORD=/so du|\bsd\b|bien dong|giao dich|\bgd\b|ghi no|ghi co|\bps\b|tai khoan|\btk\b|so tien|thanh toan|chuyen tien|nhan tien|da nhan|da chuyen|chuyen khoan|the tin dung|\bthe\b|vnd/;
const NUM='\\d{1,3}(?:[.,]\\d{3})+|\\d{4,}';
/* bỏ số dư, hạn mức, số tài khoản/thẻ, ngày, giờ (giữ nguyên độ dài chuỗi) */
function strip(n){
  const bl=(s,re)=>s.replace(re,m=>' '.repeat(m.length));
  n=bl(n,/\d{1,2}:\d{2}(?::\d{2})?/g);
  n=bl(n,/(?<!\d)\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?(?!\d)/g);
  n=bl(n,/(?:tk|stk|tai khoan|so the|the)\s*(?:[a-z]+\s+)?[:#]?\s*[x*.]*\d[\dx*]{2,}(?![.,]\d{3})|[x*]{2,}\d{3,}/g);
  /* “Biến động số dư” là tiêu đề, số đứng sau nó là tiền giao dịch */
  n=bl(n,/(?:(?<!(?:bien dong|thay doi|thong bao) )so du|sdc|sd|kha dung|han muc|hmcl|balance)(?:(?!thay doi|bien dong|tang|giam)[^\d+\-−\n]){0,25}[+\-−]?\s?\d[\d.,]*/g);
  return n}
function amounts(raw){
  const n=strip(nz(raw)),val=s=>+s.replace(/[.,]/g,'');
  const pick=re=>{const o=[];let m;while((m=re.exec(n)))o.push({v:val(m[2]),sign:m[1]||''});return o.filter((x,i)=>x.v>0&&o.findIndex(y=>y.v===x.v&&y.sign===x.sign)===i)};
  const sg=pick(new RegExp('(?<![\\w.,])([+\\-−])\\s?('+NUM+')(?![\\d])','g'));
  if(sg.length)return sg;
  return pick(new RegExp('(?<![\\w.,+\\-])()(\\d{1,3}(?:[.,]\\d{3})+|\\d{4,}(?=\\s?(?:vnd|d|dong)\\b))(?![\\d])','g'))}
/* → null nếu không phải tin giao dịch · {it, why:[lý do cần xem lại], key} */
/* ô chữ trong phím tắt không xuống dòng được thì App, Tiêu đề, Nội dung dính liền một dòng: tách lại theo tên app */
const APPS=/^\s*(techcombank|acb one|agribank plus|cake bank|eximbank edigi|mb ?bank|hdbank|lpbank plus|msb digibank|open banking|sacombank pay|shb saha|vcb digibank|vpbank neo|vietinbank ipay|tpbank mobile|timo|(?:bidv )?smartbanking|seamobile|scb mobile|momo|myvib|max(?: by vib)?|shopeepay|viettel money|vnpt money|vnpay|zalopay)\s*/i;
function unglue(raw){
  if(raw.trim().includes('\n'))return raw;
  const m=APPS.exec(raw);if(!m)return raw;
  const body=raw.slice(m[0].length).replace(/(\p{Ll})(\p{Lu})/gu,'$1 $2');
  return body?m[1]+'\n'+body:raw}
function parse(raw,at){
  raw=unglue(raw);
  const lines=raw.split('\n').map(s=>s.trim()).filter(Boolean);
  const app=lines[0]||'',n=nz(raw);
  if(OTP.test(n))return null;
  const am=amounts(raw);if(!am.length)return null;
  const signed=!!am[0].sign;
  if(!signed&&(PROMO.test(n)||DUE.test(n)||!BANKWORD.test(n)))return null;
  const why=[];
  if(am.length>1)why.push('Có nhiều số tiền trong tin');
  if(/\b(?:usd|eur|jpy|sgd|thb)\b|\$|€/.test(n))why.push('Có thể là ngoại tệ');
  if(signed&&PROMO.test(n))why.push('Có thể là tin quảng cáo');
  let flow;
  if(signed)flow=am[0].sign==='+'?'in':'out';
  else{
    const i=/nhan tien|nhan duoc|da nhan|ghi co|hoan tien|hoan tra|cong tien/.test(n),o=/thanh toan|ghi no|chuyen tien|da chuyen|chi tieu|tru tien|\bmua\b/.test(n);
    flow=i&&!o?'in':'out';if(i===o)why.push('Chưa rõ thu hay chi')}
  if(/tra no the|thanh toan (?:the tin dung|du no|sao ke)|nap tien|rut tien|nop tien/.test(n))why.push('Có thể là chuyển giữa các tài khoản');
  /* mô tả, danh mục, ngày: dùng lại bộ đọc tin của ô Nhập nhanh */
  let g=null;try{const body=lines.slice(1).join(' ');g=(window.ftParseQuick(body+(/so du|\bsd\b|giao dich|vnd/.test(nz(body))?'':' giao dịch VND'))||[])[0]}catch(e){}
  const d0=iso(new Date(at));let date=g&&g.date||d0;const gap=(dayN(date)-dayN(d0))/DAY;if(!(gap>=-5&&gap<=1))date=d0;
  let category=g&&g.category||'Khác',desc=g&&g.desc||'';
  let redo=!!g&&g.flow!==flow;
  if(!desc||g.src!=='sms'||desc===category||/^(?:bạn|quý khách) đã/i.test(desc)){
    const last=lines[lines.length-1],m=/(?:^|\s)(?:cho|tại|tới|đến|từ)\s+(\S.*?)[.\s]*$/i.exec(last);desc=(m?m[1]:last).slice(0,80);redo=true}
  if(redo){try{const g2=window.ftParseQuick((flow==='in'?'+':'-')+am[0].v+' VND giao dịch. ND: '+desc)[0];if(g2)category=g2.category}catch(e){}}
  /* tài khoản: đã học > khớp tên app với tên tài khoản cùng loại */
  /* app Max của VIB chỉ dành cho thẻ tín dụng */
  let card=/^max\b/.test(nz(app))||/the tin dung|credit|master ?card|\bvisa\b|\bjcb\b|han muc|\bthe\s+(?:vib|vp|vpbank|mb|so|[x*\d])/.test(n)&&!/(?:\btk|\btai khoan)\s*:?\s*[x*\d]/.test(n);
  const tm=/(?:[x*]{1,}|the\s|tk\s*:?\s*)[\dx*]*?(\d{3,4})(?!\d|[.,]\d{3})/.exec(n);
  const key=(nz(app).replace(/[^a-z0-9]/g,'')||'khac')+'|'+(card?'the':'tk')+'|'+(tm?tm[1]:'');
  const A=db.accounts||[];let account=(cfg().map||{})[key];
  if(!A.some(a=>a.id===account)){
    account=null;const head=nz(app).replace(/^max\b/,'max vib').split(/[^a-z0-9]+/);
    const find=cc=>A.filter(a=>(a.type==='credit')===cc&&a.type!=='cash'&&nz(a.name).split(/[^a-z0-9]+/).some(t=>t.length>=2&&!/^(?:bank|the|tai|khoan|tk|card|visa|master|tin|dung|ngan|hang|my)$/.test(t)&&head.some(h=>h.startsWith(t)||(t.length>=3&&h.includes(t))||(h.length>=2&&h!=='my'&&t.startsWith(h)))));
    let hit=find(card);
    /* ngân hàng chỉ có thẻ trong sổ và tin không nói rõ số tài khoản → ghi vào thẻ đó */
    if(!hit.length&&!card&&!/(?:\btk|\btai khoan)\s*:?\s*[x*\d]/.test(n)){hit=find(true);if(hit.length===1)card=true}
    if(hit.length===1)account=hit[0].id;else why.push('Chưa biết ghi vào tài khoản nào')}
  if(card&&flow==='in')why.push('Tiền vào thẻ: hoàn tiền hay trả nợ thẻ?');
  return {it:{amount:am[0].v,flow,desc:desc.charAt(0).toUpperCase()+desc.slice(1),category,account,date},why,key,app}}
/* so với sổ hiện có */
function check(p){
  const {it}=p,near=t=>t.amount===it.amount&&Math.abs(dayN(t.date)-dayN(it.date))<=DAY;
  const T=db.transactions||[];
  if(T.some(t=>near(t)&&t.src!=='cap'&&(t.flow===it.flow||t.flow==='xfer')))p.why.push('Trong sổ đã có khoản cùng số tiền');
  const op=T.find(t=>near(t)&&t.src==='cap'&&t.flow!=='xfer'&&t.flow!==it.flow&&t.account!==it.account);
  /* trả đúng số tiền sao kê của thẻ → là trả thẻ, không phải khoản chi mới */
  const cc=it.flow==='out'&&(db.accounts||[]).find(a=>{if(a.type!=='credit'||a.id===it.account)return false;try{return cardStmtClosed(a).stmt===it.amount}catch(e){return false}});
  if(cc){p.card=cc.id;p.why.push('Đúng bằng số phải trả của thẻ '+cc.name)}
  if(op){p.pair=op.id;p.why.push('Có thể là tự chuyển khoản, khớp với “'+op.desc+'”')}
  return p}
function push(it,at,h,app){
  const id=at+h%997;if((db.transactions||[]).some(t=>t.id===id))return;
  db.transactions.push({id,amount:it.amount,desc:it.desc,category:it.category,group:'personal',flow:it.flow,date:it.date,note:'Tự ghi từ thông báo '+app,account:it.account,src:'cap'})}
/* trả về 'saved' | 'pending' | 'skip' */
function take(raw,at){
  raw=String(raw||'').trim().slice(0,2000);if(!raw)return'skip';
  const h=hash(raw);db._cap=cfg();
  /* app ngân hàng hay phát lại cùng một tin trong vài phút; xoá hộp lỗi thì tin cũ cũng quay lại đúng giờ cũ */
  const seen=(db._cap.seen||[]).filter(x=>Date.now()-x[1]<30*DAY);
  if(seen.some(x=>x[0]===h&&Math.abs(x[1]-at)<6e5))return'skip';
  const p=parse(raw,at);if(!p)return'skip';
  seen.push([h,at]);db._cap={...db._cap,seen:seen.slice(-300)};
  check(p);
  if(!p.why.length){push(p.it,at,h,p.app);return'saved'}
  if(p.card)p.it={...p.it,flow:'xfer',other:p.card};
  db._capPend=[...pend(),{id:at+'-'+h,raw,at,h,app:p.app,it:p.it,key:p.key,why:p.why,pair:p.pair,dir:p.card?'out':p.it.flow}];return'pending'}

/* ── Hộp nhận tin trên Firebase ── */
let busy=false,lastMsg='';
async function api(path,opt){
  const u=typeof fbAuth!=='undefined'&&fbAuth&&fbAuth.currentUser;if(!u)throw new Error('Chưa đăng nhập đồng bộ');
  const r=await fetch(base()+path,{cache:'no-store',...opt,headers:{Authorization:'Bearer '+await u.getIdToken(),'Content-Type':'application/json'}});
  if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e}
  return r.json()}
const box=t=>PROJ+'inbox/'+t;
async function drain(){
  const tok=cfg().tok;if(busy||!cfg().on||!tok||!window._origSave||navigator.onLine===false)return;
  busy=true;const c={saved:0,pending:0,skip:0};
  try{
    let page='';const docs=[];
    do{const r=await api(box(tok)+'/items?pageSize=100'+(page?'&pageToken='+encodeURIComponent(page):''));docs.push(...(r.documents||[]));page=r.nextPageToken||''}while(page&&docs.length<500);
    docs.sort((a,b)=>a.createTime<b.createTime?-1:1);
    docs.forEach(d=>{const f=(d.fields||{}).noiDung;let k='skip';try{k=take(f&&f.stringValue,new Date(d.createTime).getTime())}catch(e){console.warn('capture',e);k='err'}c[k]=(c[k]||0)+1;d._k=k});
    if(c.saved||c.pending){save();try{renderAll()}catch(e){}}
    for(const d of docs)if(d._k!=='err')await api(d.name,{method:'DELETE'}).catch(()=>{});
    lastMsg='';
    if(docs.length)localStorage.setItem('ftCapAt',String(Date.now()));
    if(c.saved)toast('Đã tự ghi '+c.saved+' giao dịch'+(c.pending?' · '+c.pending+' khoản chờ xem lại':'')+' ✓');
    else if(c.pending)toast(c.pending+' khoản chờ xem lại');
  }catch(e){lastMsg=e.status===403?'Firebase chưa cho phép: hãy thêm quy tắc hộp nhận tin.':'Chưa lấy được tin ('+e.message+')'}
  finally{busy=false;render()}}

/* ── Giao diện ── */
const esc=s=>escH(s);
const btn=(t,fn,main)=>'<button type="button" class="btn'+(main?' btn-primary':'')+'" style="min-height:44px;font-size:15px" onclick="'+fn+'">'+t+'</button>';
function render(){
  let bn=document.getElementById('cap-banner');const n=pend().length;
  if(!n){if(bn)bn.remove()}
  else{if(!bn){bn=document.createElement('button');bn.id='cap-banner';bn.type='button';bn.onclick=()=>capReview();
      bn.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(92px + env(safe-area-inset-bottom));z-index:90;border:none;border-radius:22px;padding:11px 18px;background:var(--navy);color:#fff;font:600 15px inherit;font-family:inherit;box-shadow:0 6px 20px rgba(10,20,32,.28);white-space:nowrap;cursor:pointer';document.body.appendChild(bn)}
    bn.textContent=n+' giao dịch chờ xem lại'}
  const el=document.getElementById('cap-box');if(!el)return;const on=!!cfg().on,at=+localStorage.getItem('ftCapAt')||0;
  const st=lastMsg?'<span style="color:var(--red)">'+esc(lastMsg)+'</span>':on?(at?'Nhận tin gần nhất '+new Date(at).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):'Đang chờ tin đầu tiên'):'Phím tắt gửi thông báo ngân hàng, app tự ghi vào sổ';
  el.innerHTML='<div style="display:flex;align-items:center;gap:12px;min-height:52px"><div style="flex:1;min-width:0"><div style="font-size:16px;font-weight:600">'+(on?'Đang bật':'Đang tắt')+'</div><div style="font-size:15px;color:var(--muted);margin-top:2px">'+st+'</div></div>'
    +'<label class="switch"><input type="checkbox" aria-label="Tự ghi từ thông báo" '+(on?'checked':'')+' onchange="capToggle()"><span class="slider"></span></label></div>'
    +(on?step(1,'Bấm <b>Chép link và mở phím tắt</b>. Phím tắt “'+SC+'” mở ra để sửa.')
      +step(2,'Xoá khối của app khác (dấu ✕) nếu phím tắt gốc vẫn đang chạy. Ở ô <b>Search</b> gõ URL, chọn <b>Get Contents of URL</b> (Lấy nội dung của URL), rồi dán link.')
      +step(3,'Mở rộng khối: <b>Method</b> chọn <b>POST</b>, <b>Request Body</b> chọn <b>JSON</b>, <b>Add new field</b> → <b>Text</b>. Ô Key gõ <b>tin</b>, ô Text chèn <b>App</b>, <b>Title</b>, <b>Notification</b>, mỗi biến một dòng.')
      +step(4,'Bật <b>Automation</b> (Tự động hoá) ở đầu phím tắt.')
      +'<div style="display:flex;gap:8px;margin-top:14px">'+btn('Chép link và mở phím tắt','capAdd()',1)+btn('Kiểm tra','capTest()')+'</div>'
      +'<div style="display:flex;margin-top:8px">'+btn('Chép lại link','capCopy()')+'</div>'
      +'<div style="font-size:15px;color:var(--muted);line-height:1.5;margin-top:10px">Nếu iPhone đặt Hiển thị bản xem trước thông báo là "Không bao giờ" thì phím tắt có thể không đọc được số tiền.</div>'
      +(n?'<div style="display:flex;margin-top:8px">'+btn('Xem '+n+' khoản chờ','capReview()')+'</div>':'')
      +'<div style="font-size:15px;color:var(--muted);line-height:1.5;margin-top:10px">Giữ kín link này: ai có link đều gửi được tin vào hộp của bạn (nhưng không đọc được gì). <a onclick="capRegen()" style="cursor:pointer;color:var(--navy);font-weight:700">Tạo link mới</a> nếu lỡ lộ.</div>':'')}
const SC='MoneyNote - Ghi từ thông báo';
const step=(n,t)=>'<div style="display:flex;gap:10px;margin-top:12px"><span style="width:24px;height:24px;border-radius:50%;background:var(--navy);color:#fff;font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">'+n+'</span><div style="font-size:15px;line-height:1.5">'+t+'</div></div>';
const gate=()=>window.__capGate||'https://moneynote-mu.vercel.app/api/ghi';
const link=()=>gate()+'?k='+cfg().tok;
const newTok=()=>[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,'0')).join('');
/* phiếu chủ hộp: quy tắc Firestore dựa vào uid ở đây để biết ai được đọc/xoá tin */
const own=t=>api(box(t),{method:'PATCH',body:JSON.stringify({fields:{uid:{stringValue:AUTH_UID}}})});
async function open(tok){
  try{await own(tok);lastMsg=''}
  catch(e){toast(e.status===403?'Firebase chưa cho phép: thêm quy tắc hộp nhận tin rồi bật lại':'Chưa bật được: '+e.message);render();return false}
  db._cap={...cfg(),on:1,tok};save();render();return true}
window.capToggle=async function(){
  if(cfg().on){try{await api(box(cfg().tok),{method:'DELETE'})}catch(e){}db._cap={...cfg(),on:0};lastMsg='';save();render();toast('Đã tắt tự ghi');return}
  if(await open(cfg().tok||newTok())){toast('Đã bật ✓');drain()}};
window.capRegen=async function(){
  if(!confirm('Tạo link mới? Phím tắt đang dùng link cũ sẽ ngừng ghi cho tới khi dán link mới.'))return;
  await drain();const old=cfg().tok;if(await open(newTok())){try{await api(box(old),{method:'DELETE'})}catch(e){}capCopy()}};
window.capCopy=async function(){try{await navigator.clipboard.writeText(link());toast('Đã chép link ✓')}catch(e){prompt('Chép link:',link())}};
window.capAdd=async function(){await capCopy();setTimeout(()=>{location.href='shortcuts://open-shortcut?name='+encodeURIComponent(SC)},700)};
/* gửi thử đúng như phím tắt gửi, không kèm đăng nhập */
window.capTest=async function(){
  try{const r=await fetch(link(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tin:'Kiểm tra MoneyNote'})});
    if(!r.ok)throw new Error(((await r.json().catch(()=>({}))).ket_qua)||'HTTP '+r.status);await drain();toast(lastMsg||'Hộp nhận tin hoạt động ✓')}
  catch(e){toast('Chưa gửi được: '+e.message)}};

const fm=v=>Number(v).toLocaleString('vi-VN');
window.capReview=function(){
  let o=document.getElementById('cap-modal');
  if(!o){o=document.createElement('div');o.id='cap-modal';o.className='modal-overlay';o.onclick=e=>{if(e.target===o)capClose()};document.body.appendChild(o)}
  const L=pend();if(!L.length){capClose();return}
  const sel='width:100%;min-height:44px;border:1px solid var(--bdr);border-radius:10px;padding:0 10px;font:inherit;font-size:15px;background:var(--card,#fff);color:var(--text)';
  const acSel=(p,k,ph)=>'<select aria-label="'+ph+'" style="'+sel+'" onchange="capSet(\''+p.id+'\',\''+k+'\',this.value)"><option value="">'+ph+'</option>'+(db.accounts||[]).map(a=>'<option value="'+esc(a.id)+'"'+(a.id===p.it[k]?' selected':'')+'>'+esc(a.name)+(a.type==='credit'?' (thẻ)':'')+'</option>').join('')+'</select>';
  o.innerHTML='<div class="modal" style="max-height:86vh;overflow:auto"><div class="modal-title">Chờ xem lại · '+L.length+'</div>'+L.map(p=>{
    const cats=[...new Set([p.it.category,...((DOMAIN_CATS.personal[p.it.flow]||[]).map(c=>c[0]))])];
    return '<div style="border:1px solid var(--bdr);border-radius:14px;padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;justify-content:space-between;gap:10px"><b style="font-size:17px;color:var(--'+(p.it.flow==='in'?'green':'red')+')">'+(p.it.flow==='in'?'+':'−')+fm(p.it.amount)+'</b><span style="font-size:15px;color:var(--muted)">'+esc(p.app)+' · '+p.it.date.split('-').reverse().slice(0,2).join('/')+'</span></div>'
    +'<div style="font-size:15px;margin:6px 0">'+esc(p.it.desc)+'</div><div style="font-size:15px;color:#b86a00;margin-bottom:8px">'+p.why.map(esc).join(' · ')+'</div>'
    +'<details style="font-size:15px;color:var(--muted);margin-bottom:10px"><summary>Nội dung thông báo</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px">'+esc(p.raw)+'</div></details>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><select aria-label="Thu hay chi" style="'+sel+'" onchange="capSet(\''+p.id+'\',\'flow\',this.value)"><option value="out"'+(p.it.flow==='out'?' selected':'')+'>Chi</option><option value="in"'+(p.it.flow==='in'?' selected':'')+'>Thu</option><option value="xfer"'+(p.it.flow==='xfer'?' selected':'')+'>Chuyển khoản / trả thẻ</option></select>'
    +(p.it.flow==='xfer'?acSel(p,'other',p.dir==='in'?'Từ tài khoản nào':'Đến tài khoản nào'):'<select aria-label="Danh mục" style="'+sel+'" onchange="capSet(\''+p.id+'\',\'category\',this.value)">'+cats.map(c=>'<option'+(c===p.it.category?' selected':'')+'>'+esc(c)+'</option>').join('')+'</select>')+'</div>'
    +'<div style="margin-top:8px">'+acSel(p,'account','Tài khoản nhận thông báo')+'</div>'
    +'<div class="btn-row">'+btn('Bỏ qua','capDrop(\''+p.id+'\')')+(p.pair?btn('Là chuyển khoản','capPair(\''+p.id+'\')'):'')+btn('Ghi','capSave(\''+p.id+'\')',1)+'</div></div>'}).join('')
    +'<div class="btn-row">'+btn('Đóng','capClose()')+'</div></div>';
  o.classList.add('open')};
window.capClose=function(){const o=document.getElementById('cap-modal');if(o)o.classList.remove('open')};
const find=id=>pend().find(p=>p.id===id);
const done=id=>{db._capPend=pend().filter(p=>p.id!==id);save();try{renderAll()}catch(e){}render();capReview()};
window.capSet=function(id,k,v){const p=find(id);if(!p)return;p.it[k]=v;if(k==='flow'){if(v!=='xfer')p.dir=v;p.it.category='Khác';save();capReview()}else save()};
window.capDrop=function(id){if(find(id))done(id)};
window.capSave=function(id){
  const p=find(id);if(!p)return;if(!p.it.account){toast('Chọn tài khoản trước');return}
  const x=p.it.flow==='xfer';
  if(x&&(!p.it.other||p.it.other===p.it.account)){toast('Chọn tài khoản còn lại của khoản chuyển');return}
  db._cap={...cfg(),map:{...(cfg().map||{}),[p.key]:p.it.account}};   // lần sau cùng nguồn này thì tự ghi
  if(x){const inn=p.dir==='in';db.transactions.push({id:p.at+p.h%997,amount:p.it.amount,desc:p.it.desc,category:'Chuyển khoản',group:'personal',flow:'xfer',date:p.it.date,note:'Tự ghi từ thông báo '+p.app,from:inn?p.it.other:p.it.account,to:inn?p.it.account:p.it.other,src:'cap'})}
  else push(p.it,p.at,p.h,p.app);done(id);toast('Đã ghi ✓')};
/* hai đầu của một lần tự chuyển khoản → gộp thành 1 khoản chuyển, không tính thu/chi */
window.capPair=function(id){
  const p=find(id);if(!p)return;if(!p.it.account){toast('Chọn tài khoản trước');return}
  const i=db.transactions.findIndex(t=>t.id===p.pair);if(i<0){toast('Không còn khoản kia trong sổ');return}
  const o=db.transactions[i],inn=p.it.flow==='in';
  db.transactions.splice(i,1,{id:o.id,amount:o.amount,desc:'Chuyển khoản',category:'Chuyển khoản',group:'personal',flow:'xfer',date:o.date,note:o.note||'',from:inn?o.account:p.it.account,to:inn?p.it.account:o.account,src:'cap'});
  db._cap={...cfg(),map:{...(cfg().map||{}),[p.key]:p.it.account}};
  done(id);toast('Đã gộp thành chuyển khoản ✓')};

window.mnCapture={parse,take,drain,render};
const tick=()=>{if(document.visibilityState==='visible')drain()};
document.addEventListener('visibilitychange',()=>setTimeout(tick,800));
window.addEventListener('online',()=>setTimeout(tick,1500));
setInterval(tick,60000);
/* chờ đồng bộ đám mây xong mới lấy tin, để không ghi đè dữ liệu mới từ máy khác */
let tries=0;(function wait(){render();if(window._origSave){tick();return}if(++tries<60)setTimeout(wait,1000)})();
})();
