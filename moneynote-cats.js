/* Nhóm thu chi bổ sung (một tầng, chi tiết ghi trong mô tả) + bảng xem một nhóm theo mô tả.
   Dùng chung cho bản điện thoại và máy tính. Khoản đã ghi trước đây giữ nguyên nhóm cũ. */
(function(){
const nz=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
const OUT=[['Con cái','users'],['Nhà cửa','tool'],['Phí ngân hàng','bank'],['Thuế, giấy tờ','file'],['Việc online','mon']],
      IN=[['Kinh doanh online','cart'],['Hoàn tiền','undo']];
[[DOMAIN_CATS.personal.out,OUT],[DOMAIN_CATS.personal.in,IN]].forEach(([arr,L])=>L.forEach(([name,ic])=>{
  CAT_ICONS[name]=I[ic]||I.clip;
  if(arr.some(x=>x[0]===name))return;
  const k=arr.findIndex(x=>x[0]==='Khác');arr.splice(k<0?arr.length:k,0,[name,CAT_ICONS[name]])}));
/* tên nhóm rút gọn còn 2–3 từ. Đổi tên ở mọi nơi đang lưu tên nhóm (giao dịch, ngân sách, định kỳ, hoàn tiền thẻ, thói quen đã học);
   chạy lại mỗi lần vẽ màn hình vì máy khác hoặc bản sao lưu cũ có thể còn đưa tên cũ về */
const REN=new Map([['Thu nhập online','Tăng ca'],['Chăm sóc cá nhân', 'Bản thân'],['Biếu tặng / Từ thiện', 'Quà, từ thiện'],['Công việc online', 'Việc online'],['Thu nhập tăng ca', 'Tăng ca'],['Lợi nhuận đầu tư', 'Lãi đầu tư'],['Được tặng / cho', 'Được tặng'],['Bán đồ / thanh lý', 'Bán đồ']]);
function rename(o){
  let c=0;
  if(Array.isArray(o)){for(let i=0;i<o.length;i++){const v=o[i];if(typeof v==='string'){if(REN.has(v)){o[i]=REN.get(v);c++}}else if(v&&typeof v==='object')c+=rename(v)}return c}
  for(const k of Object.keys(o)){let v=o[k];
    if(typeof v==='string'){if(REN.has(v)){o[k]=v=REN.get(v);c++}}else if(v&&typeof v==='object')c+=rename(v);
    if(REN.has(k)){const n=REN.get(k);o[n]=typeof v==='number'&&typeof o[n]==='number'?o[n]+v:n in o?o[n]:v;delete o[k];c++}}
  return c}
let dirty=false;
const renameAll=window.mnRenameCats=()=>{try{if(db&&rename(db))dirty=true;
  /* chỉ lưu khi đã đồng bộ xong, để không đẩy dữ liệu cũ của máy này lên */
  if(dirty&&window._origSave){dirty=false;save()}}catch(e){console.warn('rename',e)}};
const ra=window.renderAll;if(typeof ra==='function')window.renderAll=function(){renameAll();return ra.apply(this,arguments)};
setTimeout(()=>{const had=dirty;renameAll();if(dirty&&!had)try{renderAll()}catch(e){}},0);
let tries=0;(function wait(){if(window._origSave){renameAll();return}if(++tries<60)setTimeout(wait,1000)})();
window.mnNewCats=new Set([...OUT,...IN].map(x=>x[0]));

/* mô tả → nhóm mới. Chỉ những cụm chắc nghĩa; không chắc thì trả về '' */
const B=(re,c)=>[new RegExp('(?<![a-z0-9])(?:'+re+')(?![a-z])'),c];
const R={out:[
  B('phi (?:dv |dich vu )?(?:sms|tin nhan)|sms banking|phi thuong nien|phi (?:quan ly|duy tri) (?:tk|tai khoan|the)|phi (?:chuyen doi )?tra gop|phi (?:tre han|cham|phat)|phat cham|lai cham|lai qua han|phi (?:chuyen (?:tien|khoan)|ck|gd|giao dich)|phi rut tien|phi (?:ngoai te|chuyen doi ngoai te?)|phi ngan hang','Phí ngân hàng'),
  B('(?<!bim )bim(?! bim)|ta (?:giay|quan|dan|bim)|mua ta|sua (?:bot|cho (?:be|con))|do choi|(?:quan ao|do|giay|dep) (?:cho )?(?:be|con|tre em|so sinh)|con cung|bibo\\s?mart|kids\\s?plaza','Con cái'),
  B('(?:tien|doi|binh|mua) gas|(?:tien|phi|gom|do) rac|phi ve sinh|(?:phi|tien) (?:quan ly )?chung cu|phi (?:quan ly|dich vu chung cu|dv chung cu)|pql|giup viec|(?:ve sinh|sua|bom ga) may lanh|sua (?:nha|ong nuoc|dien nuoc|mai)|chong dot|chong tham|giat (?:ui|say|la|do)','Nhà cửa'),
  B('khac dau|cong chung|chung thuc|sao y|truoc ba|(?:nop|dong|tien) thue(?! (?:nha|phong|tro|xe|mat bang|van phong|kho|may|do))|thue (?:tncn|dat|mon bai|gtgt)|an phi|le phi','Thuế, giấy tờ'),
  B('quang cao (?:facebook|fb|google|gg|tik\\s?tok|zalo|shopee)|(?:chay|tien) (?:ads?|quang cao)|(?:facebook|facebk|meta|google|tik\\s?tok)(?![a-z]).*(?<![a-z])ads?|facebk|ten mien|hosting|domain|chatgpt|openai|claude|anthropic|canva|capcut|google workspace|(?:tien|phi|mua) phan mem','Việc online')],
 in:[
  B('hoan tien|hoan tra|refund|cash\\s?back','Hoàn tiền'),
  B('ban hang(?: online)?|kinh doanh online|tien hang|tien don hang|doanh thu (?:shopee|tik\\s?tok|online)|affiliate|tiep thi lien ket|adsense|ban (?:ebook|khoa hoc|tai lieu)','Kinh doanh online')]};
window.mnNewCat=function(desc,flow){
  const s=String(desc||'').normalize('NFC').toLowerCase(),n=nz(s).replace(/\s+/g,' ').trim();if(!n)return '';
  const x=(R[flow]||[]).find(y=>y[0].test(n));if(!x)return '';
  if(x[1]==='Thuế, giấy tờ'&&/thuê/.test(s)&&!/thuế/.test(s))return '';
  return x[1]};

/* ── Bảng xem một nhóm: tổng theo mô tả, hoặc từng giao dịch theo ngày ── */
const es=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fk=v=>{try{return fmtK(v)}catch(e){return String(Math.round(v))}};
const dmy=d=>String(d).slice(8,10)+'/'+String(d).slice(5,7);
const css=document.createElement('style');css.textContent=
 '#ft-cat-sheet{position:fixed;inset:0;z-index:10050;background:rgba(10,20,32,.38);display:flex;align-items:flex-end;justify-content:center}'
+'#ft-cat-sheet .cs{background:var(--card,#fff);color:var(--text);width:100%;max-width:480px;max-height:82vh;border-radius:20px 20px 0 0;display:flex;flex-direction:column;padding-bottom:env(safe-area-inset-bottom)}'
+'@media(min-width:900px){#ft-cat-sheet{align-items:center}#ft-cat-sheet .cs{border-radius:20px}}'
+'#ft-cat-sheet .cs-x{width:44px;height:44px;border-radius:50%;border:none;background:var(--light);color:var(--text);font-size:20px;cursor:pointer;flex-shrink:0}'
+'#ft-cat-sheet .cs-seg{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:0 16px 8px;padding:4px;background:var(--light);border-radius:12px}'
+'#ft-cat-sheet .cs-seg button{border:none;background:none;min-height:44px;border-radius:9px;font:600 15px inherit;font-family:inherit;color:var(--muted);cursor:pointer}'
+'#ft-cat-sheet .cs-seg button[aria-pressed=true]{background:var(--card,#fff);color:var(--text);box-shadow:0 1px 3px rgba(10,20,32,.14)}'
+'#ft-cat-sheet .cs-body{overflow:auto;padding:0 16px 16px;-webkit-overflow-scrolling:touch}'
+'#ft-cat-sheet .cs-r{display:grid;grid-template-columns:minmax(0,1fr) auto 14px;gap:10px;align-items:center;width:100%;min-height:52px;padding:9px 0;border:none;border-top:1px solid var(--bdr);background:none;color:inherit;font-family:inherit;text-align:left;cursor:pointer}'
+'#ft-cat-sheet .cs-body>:first-child{border-top:none}'
+'#ft-cat-sheet .cs-n{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}'
+'#ft-cat-sheet .cs-s{font-size:13px;color:var(--muted);display:block;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'#ft-cat-sheet b{font-size:15px;font-variant-numeric:tabular-nums;white-space:nowrap}'
+'#ft-cat-sheet .cs-c{color:var(--muted);font-size:17px;transition:transform .15s}#ft-cat-sheet [aria-expanded=true] .cs-c{transform:rotate(90deg)}'
+'#ft-cat-sheet .cs-sub{padding-left:14px;border-left:3px solid var(--light);margin-bottom:8px}'
+'[data-mncat]{cursor:pointer}';
document.head.appendChild(css);
let view='desc';
/* c: {f: lọc giao dịch, ms: các tháng}; exclude: khi mở mục gộp "Khác" thì bỏ các nhóm đã có dòng riêng */
window.mnCatSheet=function(cat,c,exclude){
  const old=document.getElementById('ft-cat-sheet');if(old)old.remove();
  const list=(db.transactions||[]).filter(t=>c.f(t)&&(!c.ms||c.ms.includes(String(t.date).slice(0,7)))&&(exclude?!exclude.has(t.category):(t.category||'Khác')===cat)).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const tot=list.reduce((s,t)=>s+(+t.amount||0),0);
  const G={};list.forEach(t=>{const name=String(exclude?t.category||'Khác':t.desc||'').trim()||'Chưa có mô tả',k=nz(name).replace(/\s+/g,' ');const g=G[k]||(G[k]={name:name.charAt(0).toUpperCase()+name.slice(1),v:0,L:[]});g.v+=+t.amount||0;g.L.push(t)});
  const groups=Object.values(G).sort((a,b)=>b.v-a.v);
  const tx=t=>'<button type="button" class="cs-r" data-id="'+es(t.id)+'"><span style="min-width:0"><span class="cs-n" style="font-weight:500">'+es(t.desc||t.category)+'</span><span class="cs-s">'+dmy(t.date)+(exclude?' · '+es(t.category):'')+'</span></span><b>'+fk(t.amount)+'</b><span class="cs-c">›</span></button>';
  const o=document.createElement('div');o.id='ft-cat-sheet';
  const col=window.ftCatColor?ftCatColor(cat):'var(--navy)';
  o.innerHTML='<div class="cs" role="dialog" aria-label="'+es(cat)+'"><div style="display:flex;align-items:center;gap:10px;padding:14px 16px 10px"><span style="width:12px;height:12px;border-radius:4px;background:'+col+'"></span><div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:700">'+es(cat)+'</div><div style="font-size:13px;color:var(--muted);margin-top:2px">'+list.length+' giao dịch · '+fk(tot)+'</div></div><button type="button" class="cs-x" aria-label="Đóng">×</button></div>'
   +(list.length?'<div class="cs-seg"><button type="button" data-v="desc">'+(exclude?'Theo nhóm':'Theo mô tả')+'</button><button type="button" data-v="date">Theo ngày</button></div>':'')+'<div class="cs-body"></div></div>';
  document.body.appendChild(o);
  const body=o.querySelector('.cs-body');
  const draw=()=>{o.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===view));
    body.innerHTML=!list.length?'<div style="padding:20px 0;text-align:center;color:var(--muted);font-size:15px">Không có giao dịch</div>'
     :view==='date'?list.map(tx).join('')
     :groups.map((g,i)=>'<button type="button" class="cs-r" data-g="'+i+'" aria-expanded="false"><span style="min-width:0"><span class="cs-n">'+es(g.name)+'</span><span class="cs-s">'+g.L.length+' lần · '+(tot?Math.round(g.v/tot*100):0)+'%</span></span><b>'+fk(g.v)+'</b><span class="cs-c">›</span></button>').join('')};
  draw();
  const close=()=>o.remove();
  o.onclick=e=>{const q=s=>e.target.closest(s);let b;
    if(e.target===o||q('.cs-x'))return close();
    if(b=q('[data-v]')){view=b.dataset.v;draw();return}
    if(b=q('[data-id]')){close();try{const r=document.getElementById('mn-report-modal');if(r)r.classList.remove('open')}catch(x){}try{openEditTx(b.dataset.id)}catch(x){}return}
    if(b=q('[data-g]')){const on=b.getAttribute('aria-expanded')==='true';b.setAttribute('aria-expanded',!on);
      if(on)b.nextElementSibling.remove();else b.insertAdjacentHTML('afterend','<div class="cs-sub">'+groups[b.dataset.g].L.map(tx).join('')+'</div>')}};
};
/* dòng nhóm ở Thống kê, Báo cáo: data-mncat = tên nhóm, data-mnm = các tháng, data-mng = mảng (trống là tất cả) */
document.addEventListener('click',e=>{const r=e.target.closest&&e.target.closest('[data-mncat]');if(!r)return;const g=r.dataset.mng;
  mnCatSheet(r.dataset.mncat,{f:t=>t.flow==='out'&&(!g||t.group===g),ms:r.dataset.mnm.split(',')})});
})();
