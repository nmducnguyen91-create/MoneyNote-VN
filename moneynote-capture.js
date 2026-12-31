/* ═══ TỰ GHI TỪ THÔNG BÁO IPHONE ═══
 * Phím tắt iOS 27 (Tự động hoá → Thông báo) gửi thông báo ngân hàng tới /api/ghi (api/ghi.js trên Vercel), từ đó vào hộp nhận tin
 *   inbox/{mã bí mật}/items/{id} · { noiDung: "App\nTiêu đề\nNội dung" }   (chỉ cho tạo, không ai đọc được ngoài chủ tài khoản)
 * App mở lên thì lấy tin về, lọc OTP/quảng cáo, chống trùng, tự ghi vào sổ rồi xoá tin khỏi hộp.
 * Tin chưa chắc chắn (chưa biết tài khoản, có thể trùng, có thể tự chuyển khoản…) nằm ở danh sách "Chờ xem lại".
 * Trạng thái: db._cap = {on, tok, map:{khoá nguồn: id tài khoản}, seen:[…], learn:{nơi bán: [mô tả, danh mục]}, me:{name, tk:{id tài khoản: số cuối}},
 *   bal:{id tài khoản: số dư ngân hàng báo}} · db._capPend = [{id, raw, app, at, it, key, why}]
 * Nhật ký 20 tin gần nhất chỉ nằm trên máy (localStorage ftCapLog), không đồng bộ.
 */
(function(){
'use strict';
const PROJ='projects/fintrack-vn/databases/(default)/documents/';
const base=()=>window.__capBase||'https://firestore.googleapis.com/v1/';
const DAY=864e5;
/* bản máy tính chỉ chỉnh mô tả các khoản đã ghi; việc nhận tin do điện thoại làm */
const DESK=!!window.mnCapDesk;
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
/* số dư ngân hàng báo trong tin, chỉ dùng để phân biệt hai giao dịch giống nhau */
function balance(raw){
  const m=new RegExp('(?<!(?:bien dong|thay doi|thong bao) )(?:so du|\\bsd(?:c|kd)?\\b)(?:\\s*(?:cuoi|kha dung|hien tai|moi|la|sau gd|sau giao dich|tai khoan|tk))*\\s*[:=]?\\s*([+\\-−]?)\\s?('+NUM+'|0(?=\\s?(?:vnd|d\\b)))(?!\\d)').exec(nz(raw));
  return m?(/[-−]/.test(m[1])?-1:1)*m[2].replace(/[.,]/g,''):null}
/* nơi bán quen → danh mục (chỉ khoản chi). Món ăn xét trước vì ShopeeFood, GrabFood cũng chứa Shopee, Grab.
   “be”, “xanh” là chữ thường gặp nên chỉ nhận khi đứng đúng kiểu tên hãng. ShopeePay là ví, không tính là mua sắm. */
const SHOPS=[
  ['Ăn uống',/shopee\s?food|grab\s?food|\bbe\s?food|baemin|loship|highlands|starbucks|phuc long|the coffee house|katinat|\bkfc\b|lotteria|jollibee|mcdonald|pizza|\ban (?:trua|sang|toi)\b/],
  ['Mua sắm',/shopee(?!\s?pay)|lazada|\btiki\b|tik\s?tok\s?shop|\bsendo\b|grab\s?mart|dien may xanh|the\s?gioi\s?di\s?dong/],
  ['Di chuyển',/\bgrab(?!\s?pay)|xanh\s?sm|green\s?sm|\bgsm\b|di chuyen xanh|\bbe\s?(?:group|bike|car|taxi|delivery)\b|gojek|vinasun|mai linh|\btaxi\b|\bvetc\b|\bepass\b|petrolimex|pvoil|\bdo xang\b/]];
function shopCat(body,desc){
  const n=nz(body),d=nz(desc).trim();
  for(const [c,re] of SHOPS)if(re.test(n))return c;
  return /^(?:be|xanh)$/.test(d)||/\btai (?:be|xanh)\s*(?:$|[.,;|*]|luc\b|ngay\b)/.test(n)?'Di chuyển':''}
/* tên hãng quen */
const BRANDS=[[/shopee\s?food/,'ShopeeFood'],[/grab\s?food/,'GrabFood'],[/\bbe\s?food/,'BeFood'],[/grab\s?mart/,'GrabMart'],[/shopee\s?pay/,'ShopeePay'],[/shopee/,'Shopee'],[/\bgrab/,'Grab'],
  [/xanh\s?sm|green\s?sm|di chuyen xanh|\bgsm\b|^xanh$/,'Green SM'],[/\bbe\s?(?:group|bike|car|taxi|delivery)\b|^be$/,'Be'],[/tik\s?tok\s?shop/,'TikTok Shop'],[/lazada/,'Lazada'],[/dien may xanh/,'Điện máy Xanh'],[/the\s?gioi\s?di\s?dong/,'Thế giới di động']];
/* bản dài (tối đa 36 ký tự): không lưu vào sổ, chỉ làm khoá để nhớ cách bạn sửa và nhận ra tin trùng */
function longer(d){
  const n=nz(d).trim();if(/di chuyen xanh va thong minh/.test(n))return 'Green SM';if(n.split(/\s+/).length<=8)for(const [re,b] of BRANDS)if(re.test(n)&&(b!=='Be'&&b!=='Grab'&&b!=='Shopee'||n.length<=24))return b;
  let t=String(d).replace(/\.?\s*CT\s+tu\s+\d[\s\S]*$/i,'').replace(/\bMBVCB\b|[A-Za-z]*\d{5,}[A-Za-z0-9]*/gi,' ').replace(/(\S)\s+(?:chuyen tien|chuyển tiền|chuyen khoan|chuyển khoản|ck)\s*\.?\s*$/i,'$1').replace(/^\s*(?:ctcp|c[oô]ng ty|cty|cong ty)\s+(?:(?:tnhh|cp|cổ phần|co phan|mtv|một thành viên)\s+)*/i,'').replace(/\s+/g,' ').replace(/^[\s,.;:|*–-]+|[\s,.;:|*–-]+$/g,'');
  if(!t)return String(d).slice(0,36);
  if(!/\p{Ll}/u.test(t))t=t.split(' ').map(w=>/[AEIOUY]/.test(nz(w).toUpperCase())?w.charAt(0)+w.slice(1).toLowerCase():w).join(' ');
  if(t.length>36){t=t.slice(0,36);const i=t.lastIndexOf(' ');t=(i>18?t.slice(0,i):t)+'…'}
  return t.charAt(0).toUpperCase()+t.slice(1)}
/* Mô tả lưu vào sổ theo một nguyên tắc: chỉ trả lời “ở đâu” hoặc “cho ai, việc gì”, tối đa 4 từ và 24 ký tự.
   1. Hãng quen → đúng tên hãng.  2. Chuyển tiền có người nhận → tên người nhận.
   3. Còn lại: bỏ chữ thủ tục (thanh toán, giao dịch, công ty…), mã số, ngày giờ, tên thành phố ở cuối, tên của chính bạn.
   4. Không còn gì → “Chuyển tiền”, “Nhận tiền” hoặc tên danh mục. */
const MORE=[[/highlands/,'Highlands'],[/starbucks/,'Starbucks'],[/phuc long/,'Phúc Long'],[/the coffee house/,'The Coffee House'],[/katinat/,'Katinat'],[/trung nguyen/,'Trung Nguyên','Ăn uống'],[/\bkfc\b/,'KFC'],[/lotteria/,'Lotteria'],[/jollibee/,'Jollibee'],[/mcdonald/,"McDonald's"],[/pizza hut/,'Pizza Hut'],[/domino/,"Domino's",'Ăn uống'],[/haidilao/,'Haidilao','Ăn uống'],[/kichi\s?kichi/,'Kichi Kichi','Ăn uống'],[/golden gate/,'Golden Gate','Ăn uống'],
  [/circle\s?k\b/,'Circle K','Ăn uống'],[/family\s?mart/,'FamilyMart','Ăn uống'],[/\bgs\s?25/,'GS25','Ăn uống'],[/7[\s-]?eleven/,'7-Eleven','Ăn uống'],[/mini\s?stop/,'Ministop','Ăn uống'],[/win\s?mart|vinmart/,'WinMart','Ăn uống'],[/bach hoa xanh/,'Bách Hoá Xanh','Ăn uống'],[/\bco\.?\s?op\s?(?:mart|food|xtra)/,'Co.op','Ăn uống'],[/lotte\s?mart/,'Lotte Mart','Mua sắm'],[/\baeon\b/,'Aeon','Mua sắm'],[/mega market/,'Mega Market','Mua sắm'],
  [/long chau/,'Long Châu','Y tế'],[/pharmacity/,'Pharmacity','Y tế'],[/nha thuoc an khang/,'An Khang','Y tế'],[/vnvc/,'Tiêm chủng VNVC','Y tế'],[/con cung/,'Con Cưng','Gia đình'],[/bibo\s?mart/,'Bibo Mart','Gia đình'],[/kids\s?plaza/,'KidsPlaza','Gia đình'],
  [/\btiki\b/,'Tiki'],[/uniqlo/,'Uniqlo','Mua sắm'],[/hasaki/,'Hasaki','Chăm sóc cá nhân'],[/\bguardian\b/,'Guardian','Chăm sóc cá nhân'],[/cellphones/,'CellphoneS','Mua sắm'],[/fpt shop/,'FPT Shop','Mua sắm'],[/hoang ha mobile/,'Hoàng Hà Mobile','Mua sắm'],[/nguyen kim/,'Nguyễn Kim','Mua sắm'],[/dien may cho lon/,'Điện máy Chợ Lớn','Mua sắm'],[/phong vu/,'Phong Vũ','Mua sắm'],[/fahasa/,'Fahasa','Giáo dục'],
  [/petrolimex/,'Petrolimex','Di chuyển'],[/pv\s?oil/,'PVOIL','Di chuyển'],[/\bvetc\b/,'VETC'],[/\bepass\b/,'ePass'],[/vinasun/,'Vinasun'],[/mai linh/,'Mai Linh'],[/phuong trang|futa\b/,'Phương Trang','Di chuyển'],[/vietjet/,'Vietjet','Di chuyển'],[/vietnam airlines/,'Vietnam Airlines','Di chuyển'],[/bamboo airways/,'Bamboo Airways','Di chuyển'],
  [/agoda/,'Agoda','Lưu trú'],[/booking\.com/,'Booking.com','Lưu trú'],[/airbnb/,'Airbnb','Lưu trú'],[/traveloka/,'Traveloka','Lưu trú'],
  [/\bcgv\b/,'CGV','Giải trí'],[/galaxy cinema/,'Galaxy Cinema','Giải trí'],[/netflix/,'Netflix','Giải trí'],[/spotify/,'Spotify','Giải trí'],[/youtube/,'YouTube','Giải trí'],[/icloud|apple\.com|apple services/,'Apple'],[/garena/,'Garena','Giải trí'],
  [/chatgpt|openai/,'ChatGPT'],[/\bclaude\b|anthropic/,'Claude'],[/\bcanva\b/,'Canva'],[/(?:facebook|facebk|meta)\b.*\bads?\b|facebk/,'Quảng cáo Facebook'],[/google\b.*\bads?\b/,'Quảng cáo Google'],
  [/prudential|\bpru\b/,'Bảo hiểm Prudential','Bảo hiểm'],[/manulife/,'Bảo hiểm Manulife','Bảo hiểm'],[/\baia\b/,'Bảo hiểm AIA','Bảo hiểm'],[/dai[\s-]?ichi/,'Bảo hiểm Dai-ichi','Bảo hiểm'],[/generali/,'Bảo hiểm Generali','Bảo hiểm'],[/\bbao viet\b/,'Bảo hiểm Bảo Việt','Bảo hiểm']];
/* Tình huống thường ngày: [mẫu không dấu, mô tả, danh mục, 1 = giữ tên nơi chi nếu tin có nêu]. Xét từ trên xuống, dòng cụ thể đứng trước.
   Danh mục trống = chỉ đổi mô tả. */
const OUT=[
  /* phí ngân hàng, vay nợ, rút nạp */
  [/phi (?:dv |dich vu )?(?:sms|tin nhan)|sms banking/,'Phí SMS','Khác'],[/phi thuong nien/,'Phí thường niên','Khác'],[/phi (?:quan ly|duy tri) (?:tk|tai khoan|the)/,'Phí tài khoản','Khác'],[/phi (?:chuyen doi )?tra gop/,'Phí trả góp','Khác'],
  [/phi (?:tre han|cham|phat)|phat cham|lai cham|lai qua han/,'Phí trễ hạn','Khác'],[/phi (?:chuyen (?:tien|khoan)|ck|gd|giao dich)\b/,'Phí chuyển tiền','Khác'],[/phi rut tien/,'Phí rút tiền','Khác'],[/phi (?:ngoai te|chuyen doi ngoai)/,'Phí ngoại tệ','Khác'],
  [/tra gop/,'Trả góp',''],[/tien lai|lai vay|tra lai (?:vay|ngan hang)/,'Lãi vay','Lãi vay'],[/tra no|tat toan (?:khoan )?vay|tra tien (?:vay|muon)/,'Trả nợ',''],[/cho (?:vay|muon)|muon tien/,'Cho mượn',''],[/\bhui\b/,'Tiền hụi',''],
  [/(?:gui|mo|nop) (?:tien )?(?:tiet kiem|tk tiet kiem)/,'Gửi tiết kiệm',''],[/chung khoan/,'Chứng khoán',''],[/rut tien/,'Rút tiền ATM',''],[/nap (?:tien )?(?:vao )?(?:vi )?momo/,'Nạp ví MoMo',''],[/nap (?:tien )?(?:vao )?(?:vi )?zalopay/,'Nạp ví ZaloPay',''],[/nap (?:tien )?(?:vao )?(?:vi )?shopee\s?pay/,'Nạp ShopeePay',''],
  /* hoá đơn nhà */
  [/(?:nap|mua) (?:tien |the )?(?:cho )?(?:dien thoai|dt|sdt|thue bao|di dong)|the cao|nap (?:data|4g|5g)|goi (?:data|4g|5g)/,'Nạp điện thoại','Điện thoại'],[/cuoc (?:dien thoai|dt|di dong|tra sau)|tien dien thoai/,'Cước điện thoại','Điện thoại'],
  [/(?:tien|hoa don|hd|cuoc) dien(?! (?:thoai|tu|may|lanh))|dien luc|evn[a-z]*/,'Tiền điện','Điện'],[/(?:tien|hoa don|hd) nuoc(?! (?:uong|ngot|mam|hoa))|cap nuoc|sawaco|nuoc sach/,'Tiền nước','Nước'],[/internet|\bwifi\b|cap quang|fpt telecom/,'Internet','Internet'],[/truyen hinh|\bvtvcab\b|\bmytv\b/,'Truyền hình','Truyền hình'],
  [/(?:tien|thue|coc) (?:nha|phong|tro)(?! (?:hang|nghi|thuoc|khoa|sach|kham))|nha tro/,'Tiền nhà','Thuê nhà'],[/phi (?:quan ly|chung cu|dich vu chung cu|dv chung cu)|\bpql\b/,'Phí chung cư','Thuê nhà'],[/(?:tien|doi|binh|mua) gas\b/,'Tiền gas','Gia đình'],[/(?:tien|phi|gom) rac\b|phi ve sinh/,'Tiền rác','Gia đình'],[/giup viec/,'Giúp việc','Gia đình'],[/(?:ve sinh|sua|bom ga) may lanh/,'Máy lạnh','Gia đình'],[/sua (?:nha|ong nuoc|dien nuoc|mai)|chong dot|chong tham/,'Sửa nhà','Gia đình'],[/giat (?:ui|say|la|do)/,'Giặt ủi','Gia đình'],
  /* con cái, học hành */
  [/hoc them/,'Học thêm','Giáo dục'],[/hoc phi|tien (?:hoc|truong|ban tru)|dong hoc/,'Học phí','Giáo dục'],[/truong (?:mam non|mau giao|tieu hoc|thcs|thpt)|mam non|mau giao/,'Trường học','Giáo dục',1],[/anh ngu|tieng anh|anh van|ielts|toeic/,'Học tiếng Anh','Giáo dục',1],[/hoc (?:boi|ve|dan|vo|mua)\b/,'Lớp năng khiếu','Giáo dục'],[/khoa hoc|lop hoc|hoi thao/,'Khoá học','Giáo dục',1],[/sach (?:vo|giao khoa)|\bsgk\b|do dung hoc tap|dong phuc/,'Đồ dùng học tập','Giáo dục'],[/nha sach|mua sach/,'Mua sách','Giáo dục',1],
  [/(?<!bim )bim(?! bim)|\bta (?:giay|quan|dan)\b|mua ta\b/,'Tã bỉm','Gia đình'],[/sua (?:bot|cho (?:be|con))\b/,'Sữa cho bé','Gia đình'],[/do choi/,'Đồ chơi','Gia đình'],[/(?:quan ao|do|giay|dep) (?:cho )?(?:be|con|tre em|so sinh)\b/,'Đồ cho bé','Gia đình'],[/khu vui choi|nha banh|cong vien/,'Khu vui chơi','Giải trí',1],
  /* sức khoẻ, bảo hiểm */
  [/tiem (?:chung|ngua|phong)|vac\s?xin|vaccine/,'Tiêm chủng','Y tế'],[/nha khoa|nho rang|tram rang|nieng rang/,'Nha khoa','Y tế',1],[/xet nghiem/,'Xét nghiệm','Y tế'],[/vien phi/,'Viện phí','Y tế'],[/benh vien|phong kham/,'Khám bệnh','Y tế',1],[/kham (?:benh|thai|suc khoe|mat|rang)/,'Khám bệnh','Y tế'],[/nha thuoc|pharmacy|hieu thuoc|thuoc tay|mua thuoc(?! la)/,'Mua thuốc','Y tế',1],[/mat kinh|kinh can/,'Mắt kính','Y tế',1],
  [/\bbhyt\b|bao hiem y te/,'BHYT','Bảo hiểm'],[/\bbhxh\b|bao hiem xa hoi/,'BHXH','Bảo hiểm'],[/bao hiem (?:xe|o to|oto|tnds)/,'Bảo hiểm xe','Bảo hiểm'],[/bao hiem|\bbhnt\b/,'Bảo hiểm','Bảo hiểm'],
  /* đi lại */
  [/(?:do|tien|mua) xang|xang dau|cay xang|tram xang/,'Đổ xăng','Di chuyển'],[/(?:gui|giu|trong|dau) xe|bai xe|parking/,'Gửi xe','Di chuyển'],[/rua xe/,'Rửa xe','Di chuyển'],[/sua xe|thay (?:nhot|dau)|bao duong|va xe|(?:thay|mua) (?:lop|vo) xe|phu tung/,'Sửa xe','Di chuyển'],[/dang kiem/,'Đăng kiểm','Di chuyển'],[/phat (?:nguoi|giao thong|vi pham|vphc)/,'Phạt giao thông','Di chuyển'],[/phi (?:duong bo|cau duong)|thu phi|\bbot\b/,'Phí cầu đường','Di chuyển'],
  [/ve may bay|airlines|airways/,'Vé máy bay','Di chuyển'],[/ve xe|xe khach|limousine/,'Vé xe','Di chuyển'],[/ve tau|duong sat|\bmetro\b/,'Vé tàu','Di chuyển'],[/khach san|\bhotel\b|resort|homestay|nha nghi/,'Khách sạn','Lưu trú',1],[/du lich|\btour\b/,'Du lịch','Giải trí',1],
  /* hiếu hỉ, biếu tặng, lễ Tết */
  [/an cuoi|(?:mung|dam|tien|thiep|tiec) cuoi|cuoi hoi/,'Mừng cưới','Hiếu hỉ'],[/phung (?:dieu|vieng)|dam (?:tang|ma)|chia buon|vong hoa/,'Phúng điếu','Hiếu hỉ'],[/dam gio|cung (?:gio|kieng|ram|ong|to tien|dat)|do cung|(?:trai cay|hoa) cung|nhang den/,'Cúng giỗ','Hiếu hỉ'],[/thoi noi|day thang/,'Thôi nôi','Hiếu hỉ'],[/tan gia/,'Tân gia','Hiếu hỉ'],[/sinh nhat/,'Sinh nhật','Hiếu hỉ'],
  [/li xi|mung tuoi/,'Lì xì','Biếu tặng / Từ thiện'],[/tu thien|cong duc|cung duong|quyen gop|ung ho|mat tran to quoc|\bmttq\b/,'Từ thiện','Biếu tặng / Từ thiện'],[/qua (?:tang|tet|bieu)|tang qua|mua qua/,'Quà tặng','Biếu tặng / Từ thiện'],[/(?:sam|do|hoa|cho) tet|banh chung|banh tet|mut tet/,'Sắm Tết','Gia đình'],
  [/(?:bieu|gui) (?:tien )?(?:cho )?(?:ba me|bo me|cha me|me|bo|ong ba|ba ngoai|ba noi)\b/,'Biếu ba mẹ','Gia đình'],[/sinh hoat(?: phi)?|chi tieu gia dinh/,'Sinh hoạt phí','Gia đình'],
  /* ăn uống */
  [/an sang/,'Ăn sáng','Ăn uống'],[/an trua|com trua/,'Ăn trưa','Ăn uống'],[/an toi|com toi/,'Ăn tối','Ăn uống'],[/an vat/,'Ăn vặt','Ăn uống'],[/tien (?:an|com)\b/,'Tiền ăn','Ăn uống'],[/tra sua/,'Trà sữa','Ăn uống',1],[/ca phe|\bcafe\b|\bcoffee\b|\bcf\b/,'Cà phê','Ăn uống',1],[/banh kem/,'Bánh kem','Ăn uống',1],[/\bdi cho\b/,'Đi chợ','Ăn uống'],[/tap hoa/,'Tạp hoá','Ăn uống',1],[/trai cay/,'Trái cây','Ăn uống',1],[/quan nhau|di nhau|\bbeer\b|bia hoi/,'Quán nhậu','Ăn uống',1],
  [/nha hang|restaurant|quan an|\bbuffet\b|(?:quan|tiem|com|bun|pho|hu tieu|banh mi|mi quang|lau|chao|xoi) (?:com|bo|ga|tam|cha|rieu|heo|vit|hai san|oc|nieu|ha noi|dau|nam|vang)\b|\bbun bo\b|hu tieu|banh mi|mua do an/,'Ăn uống','Ăn uống',1],
  /* bản thân, giải trí, mua sắm */
  [/(?:cat|hot|uon|nhuom|lam) toc|goi dau|barber|hair salon/,'Cắt tóc','Chăm sóc cá nhân'],[/\bgym\b|\byoga\b|the hinh|fitness/,'Tập gym','Chăm sóc cá nhân',1],[/\bspa\b|massage|lam nail/,'Spa','Chăm sóc cá nhân',1],[/my pham/,'Mỹ phẩm','Chăm sóc cá nhân',1],
  [/pickleball|cau long|tennis|san bong|da bong/,'Thể thao','Giải trí',1],[/xem phim|rap phim|cinema/,'Xem phim','Giải trí',1],[/karaoke/,'Karaoke','Giải trí',1],[/nap game|\bsteam\b/,'Nạp game','Giải trí'],
  [/(?:phi|tien) (?:ship|giao hang)|\bghtk\b|\bghn\b|viettel post|j&t/,'Phí giao hàng','Mua sắm'],[/quan ao|giay dep|thoi trang/,'Quần áo','Mua sắm',1],[/dien may|do gia dung|noi that/,'Đồ gia dụng','Mua sắm',1],
  /* giấy tờ, công việc */
  [/khac dau/,'Khắc dấu','Khác'],[/cong chung|chung thuc|sao y/,'Công chứng','Khác'],[/truoc ba/,'Lệ phí trước bạ','Khác'],[/(?:nop|dong|tien) thue|thue (?:tncn|dat|mon bai|gtgt)/,'Nộp thuế','Khác'],[/an phi|le phi/,'Lệ phí','Khác'],[/photo(?:copy)?\b|in an\b/,'Photo, in ấn','Khác'],[/ten mien|hosting|\bdomain\b/,'Tên miền, hosting','Khác'],[/cong tac phi|tam ung/,'Công tác phí','Khác'],[/dat coc|tien coc/,'Đặt cọc','Khác']];
const IN=[
  [/hoan thue/,'Hoàn thuế','Khác'],[/hoan ung|cong tac phi/,'Hoàn ứng','Khác'],[/tam ung/,'Tạm ứng','Khác'],
  [/luong thang 13|tien thuong|thuong (?:tet|thang|kpi|quy|nam|le|cuoi nam)\b/,'Thưởng','Thưởng'],[/tang ca|lam them|lam ngoai gio/,'Tăng ca','Thu nhập tăng ca'],[/(?:tra|tien|chi|tt) luong|\bluong (?:thang|t\s?\d|ky|nv|nhan vien|\d)|^luong$|salary/,'Lương','Lương'],
  [/co tuc/,'Cổ tức','Lợi nhuận đầu tư'],[/lai (?:tien gui|nhap goc|tiet kiem|khong ky han|tk|tai khoan|suat)|tra lai (?:tien gui|tk|tai khoan|tiet kiem)|^lai$|interest/,'Lãi tiền gửi','Lợi nhuận đầu tư'],[/tat toan (?:so )?tiet kiem/,'Rút tiết kiệm',''],
  [/phi tu van|thu lao|nhuan but|phi dich vu|dich vu phap ly|soan thao/,'Phí tư vấn','Dịch vụ'],[/li xi|mung tuoi/,'Lì xì','Được tặng / cho'],[/(?:tien|tra) no|tra tien (?:muon|vay)/,'Thu nợ',''],[/thanh ly|ban (?:do|xe|dien thoai|laptop)\b/,'Bán đồ','Bán đồ / thanh lý'],[/(?:tien|thue) nha\b/,'Tiền cho thuê','Khác'],[/\bhui\b/,'Tiền hụi',''],[/(?:tien|hoan) coc/,'Hoàn cọc','Khác']];
/* mẫu phải khớp trọn từ: “cong chung hop dong” không phải “ung ho” */
[OUT,IN].forEach(L=>L.forEach(x=>{x[0]=new RegExp('(?<![a-z0-9])(?:'+x[0].source+')(?![a-z])')}));
/* chữ không dấu hay gặp → có dấu. Chỉ đổi cụm chắc nghĩa, không đoán tên người, tên quán */
const ACC=Object.fromEntries('nhà hàng,quán cơm tấm,quán cơm,cơm tấm,cơm niêu,cơm gà,bún bò,bún chả,bún đậu,bún riêu,hủ tiếu,bánh mì,bánh cuốn,bánh canh,bánh xèo,bánh kem,mì quảng,mì cay,phở bò,phở gà,quán ăn,quán nhậu,quán ốc,hải sản,trà sữa,cà phê,trái cây,tạp hoá,siêu thị,nhà thuốc,bệnh viện,phòng khám,nha khoa,nhà sách,mắt kính,khách sạn,nhà nghỉ,trường mầm non,trường tiểu học,mầm non,anh ngữ,khoá học,du lịch,khu vui chơi,thời trang,mỹ phẩm,nội thất,điện máy,thực phẩm,nước uống,văn phòng phẩm,vật liệu xây dựng,sửa chữa,quần áo,mua đồ,mua hàng,mua sách,mua thuốc,đồ ăn,đặt cọc,gia đình,văn phòng,tiền mua,tiền công,tiền hàng,hoá đơn,dịch vụ,tiền gửi'.split(',').map(x=>[nz(x),x]));
const RE_ACC=new RegExp('(?<![\\p{L}\\d])('+Object.keys(ACC).sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\d])','giu');
const accent=t=>/[^\x00-\x7f]/.test(t)?t:t.replace(RE_ACC,m=>ACC[m.toLowerCase()]).replace(/^tien (?=\p{Ll})/iu,'tiền ');
const hasCat=(c,flow)=>!!c&&((DOMAIN_CATS.personal[flow]||[]).some(x=>x[0]===c));
const refund=n=>/hoan tien|hoan tra|\brefund|cash\s?back/.test(n);
/* → [mẫu, mô tả, danh mục, giữ tên] của hãng hoặc tình huống khớp, null nếu không có */
const shopOf=n=>/di chuyen xanh va thong minh/.test(n)?[0,'Green SM','Di chuyển']:n.split(' ').length<=14&&[...BRANDS,...MORE].find(x=>x[0].test(n))||null;
const lifeOf=(n,flow)=>(flow==='in'?IN:OUT).find(x=>x[0].test(n))||null;
/* phí và nạp rút nói rõ việc hơn tên hãng: “phí thường niên”, “nạp ví ShopeePay” */
const FIRST=OUT.filter(x=>/^(?:Phí |Nạp |Rút )/.test(x[1])&&x[1]!=='Phí giao hàng'&&x[1]!=='Phí chung cư');
function catOf(d,flow){
  const n=nz(d).replace(/\s+/g,' ').trim();const nc=window.mnNewCat?mnNewCat(d,flow):'';if(hasCat(nc,flow))return nc;if(flow==='in'&&refund(n))return '';
  const x=flow==='out'&&(FIRST.find(y=>y[0].test(n))||shopOf(n))||lifeOf(n,flow),c=x&&x[2];return hasCat(c,flow)?c:''}
const PHR=['thanh toan','giao dich','chuyen tien','chuyen khoan','noi dung','the tin dung','ma qr','vnpay qr','qr code','qr pay','vietqr','chuyen nhanh','napas 247','so tien','don hang','cua hang','chi nhanh','cong ty','trach nhiem huu han','co phan','mot thanh vien','tai khoan','ngan hang'].map(x=>x.split(' ')).sort((a,b)=>b.length-a.length);
const DROP=/^(?:ck|qr|nd|gd|ft|ibft|napas|vietqr|pos|ecom|online|payment|purchase|ref|trace|ctcp|cty|tnhh|mtv|jsc|ltd|payoo|onepay|vnpay|momo|zalopay|luc|ngay|vnd)$/;
const LEAD=/^(?:tai|qua|tu|den|toi|cho|so|cp|dv|tm|tmdv|ve|va|cua|voi|o|to|at|ch|cn|[&+,|:-]+)$/,TAIL=/^(?:tai|qua|tu|den|toi|cho|va|cua|voi|so|[&+,|:-]+)$/;
const CITY=[['ho','chi','minh'],['viet','nam'],['ha','noi'],['tp','hcm'],['sai','gon']];
const titled=t=>/\p{Ll}/u.test(t)?t:t.split(' ').map(w=>/[AEIOUY]/.test(nz(w).toUpperCase())?w.charAt(0)+w.slice(1).toLowerCase():w).join(' ');
/* tin chỉ nêu thẻ hoặc mã chuyển khoản của ngân hàng → “Thẻ tín dụng VIB”, “Chuyển khoản MB” */
const BANKS={mb:'MB',mbbank:'MB',vib:'VIB',vp:'VP',vpbank:'VP',vcb:'VCB',vietcombank:'VCB',tcb:'TCB',techcombank:'TCB',acb:'ACB',bidv:'BIDV',vietinbank:'VietinBank',tpbank:'TPBank',agribank:'Agribank',sacombank:'Sacombank',lpbank:'LPBank',hdbank:'HDBank',shb:'SHB',ocb:'OCB',msb:'MSB'};
const BK='('+Object.keys(BANKS).sort((a,b)=>b.length-a.length).join('|')+')';
const RE_CT=new RegExp('^'+BK+'[\\s.-]?ct\\b'),RE_CARD=new RegExp('^(?:so )?the (?:tin dung|td)\\b(?:\\s*(?:quoc te|cua|ngan hang))*\\s*'+BK+'?(?![a-z])'),RE_PAY=new RegExp('^(?:thanh toan|tra)(?: no| du no)? the(?: tin dung| td)?\\s*'+BK+'(?![a-z])');
function plain(n){
  let m=RE_CT.exec(n);if(m)return 'Chuyển khoản '+BANKS[m[1]];
  if(m=RE_PAY.exec(n))return 'Trả thẻ '+BANKS[m[1]];
  if(m=RE_CARD.exec(n))return 'Thẻ tín dụng'+(m[1]?' '+BANKS[m[1]]:'');
  return ''}
const NONE=/^(?:Chuyển tiền|Nhận tiền|Chi tiêu)$/;
function brief(d,flow,cat){
  d=String(d||'').normalize('NFC').replace(/\s+/g,' ').trim();
  const n=nz(d).trim(),own=nz((cfg().me||{}).name||'').replace(/\s+/g,' ').trim();
  const shop=shopOf(n);
  if(flow==='in'&&refund(n))return shop&&shop[1].length<=13?'Hoàn tiền '+shop[1]:'Hoàn tiền';
  const life=lifeOf(n,flow);
  if(flow!=='in'){const f=FIRST.find(x=>x[0].test(n));if(f)return f[1]}
  if(shop&&!RE_CT.test(n))return shop[1];
  if(RE_PAY.test(n))return plain(n);
  if(life&&!life[3])return life[1];
  if(RE_CT.test(n)||!life&&plain(n))return plain(n);
  const moved=/chuyen (?:tien|khoan)|\bck\b/.test(n);
  const cut=(W,max)=>{   // W: các từ gốc → tối đa max từ, 24 ký tự
    const o=[];let k=0;for(const w of W){const real=/[\p{L}\d]/u.test(w);if(real&&k>=max||(o.join(' ')+' '+w).trim().length>24&&o.length)break;o.push(w);if(real)k++}
    while(o.length&&TAIL.test(nz(o[o.length-1])))o.pop();return o.join(' ')};
  /* người nhận: tên viết hoa đứng sau “đến, tới, cho, người nhận” */
  if(flow!=='in'&&moved){const m=/(?:^|\s)(?:đến|tới|cho|den|toi|DEN|TOI|CHO|[Nn]gười nhận|[Nn]guoi nhan)\s*:?\s+((?:\p{Lu}+\s?){2,5})(?=$|[\s.,;:|-])/u.exec(d);
    if(m&&!(own&&nz(m[1]).trim()===own)){
      /* có nội dung sau tên thì nội dung nói rõ hơn tên */
      const rest=d.slice(m.index+m[0].length).replace(/^[\s.,;:|-]+/,'');if(rest.split(' ').length>=2){const b=brief(rest,flow);if(b.split(' ').length>=2&&!NONE.test(b))return b}
      return titled(cut(m[1].trim().split(' ').filter(w=>!/\d/.test(w)),4))}}
  /* “TÊN chuyen tien NỘI DUNG” → nội dung */
  const cm=/^(?:\S+ ){2,5}?(?:chuyen (?:tien|khoan)|chuyển (?:tiền|khoản)|ck)\s+(?!cho\s|den\s|toi\s|đến\s|tới\s)(\S+ .+)$/i.exec(d);
  if(cm&&!life){const b=brief(cm[1],flow);if(b.split(' ').length>=2&&!NONE.test(b))return b}
  let W=d.replace(/[*_/|;:()\[\]"]+/g,' ').replace(/[.,]+(?=\s|$)/g,' ').replace(/(^|\s)[.,]+/g,' ').split(/\s+/).filter(Boolean);
  const N=()=>W.map(w=>nz(w));
  const strike=P=>{for(let i=0;i+P.length<=W.length;){const M=N();if(P.every((x,k)=>M[i+k]===x))W.splice(i,P.length);else i++}};
  if(own)strike(own.split(' '));
  PHR.forEach(strike);
  const firm=/(?:^|\s)(?:ctcp|cty|cong ty|tnhh|mtv)(?:\s|$)/.test(n);if(firm)[['thuong','mai'],['dich','vu'],['san','xuat'],['dau','tu'],['xuat','nhap','khau'],['tm'],['dv'],['tmdv'],['sx'],['cp'],['mot','thanh','vien']].forEach(P=>{if(W.length>P.length+1)strike(P)});
  W=W.filter(w=>!DROP.test(nz(w))&&!/\d.*\d.*\d.*\d/.test(w)&&!/^\d{1,2}[h:]\d{2}|^\d{1,2}[-.]\d{1,2}(?:[-.]\d{2,4})?$/.test(w)&&!(/\d.*\d.*\d/.test(w)&&/\p{L}/u.test(w)));
  while(W.length&&LEAD.test(nz(W[0])))W.shift();
  for(let go=true;go&&W.length;){go=false;const M=N();
    if(W.length>1&&/^(?:vn|vnm|hcm|tphcm|tp\.?hcm|hcmc|hn|sg|hanoi|q\.?\d+)$/.test(M[M.length-1])){W.pop();go=true;continue}
    for(const c of CITY)if(W.length>=c.length+2&&c.every((x,k)=>M[M.length-c.length+k]===x)){W.splice(-c.length);go=true;break}}
  const words=W.filter(w=>/\p{L}/u.test(w)).length;
  if(life&&words<=Math.max(2,nz(life[1]).split(' ').length))return life[1];
  const t=accent(titled(cut(W,4)));
  if(t.length>1&&/\p{L}/u.test(t))return t.charAt(0).toUpperCase()+t.slice(1);
  return moved?(flow==='in'?'Nhận tiền':'Chuyển tiền'):cat&&cat!=='Khác'?cat:flow==='in'?'Nhận tiền':'Chi tiêu'}
/* ghi chú lưu vào sổ: “Tự ghi - VP”, “Tự ghi - Max” */
const SHORT=[[/^max\b/,'Max'],[/^vp\s?bank|^vp$/,'VP'],[/^my\s?vib|^vib/,'VIB'],[/^mb\b/,'MB'],[/^vcb|^vietcombank/,'VCB'],[/^techcombank/,'TCB'],[/^acb/,'ACB'],[/^vietinbank/,'VietinBank'],[/^(?:bidv|smartbanking)/,'BIDV'],[/^tpbank/,'TPBank'],[/^agribank/,'Agribank'],[/^sacombank/,'Sacombank']];
const src=app=>{const a=String(app||'').trim(),m=SHORT.find(([re])=>re.test(nz(a)));return !a?'Tự ghi':('Tự ghi - '+(m?m[1]:a.replace(/\s+(?:neo|digibank|digi|mobile|plus|ipay|pay|one)$/i,''))).slice(0,26)};
/* → null nếu không phải tin giao dịch · {it, why:[lý do cần xem lại], key} */
/* ô chữ trong phím tắt không xuống dòng được thì App, Tiêu đề, Nội dung dính liền một dòng: tách lại theo tên app */
const APPS=/^\s*(techcombank|acb one|agribank plus|cake bank|eximbank edigi|mb ?bank|hdbank|lpbank plus|msb digibank|open banking|sacombank pay|shb saha|vcb digibank|vpbank neo|vietinbank ipay|tpbank mobile|timo|(?:bidv )?smartbanking|seamobile|scb mobile|momo|myvib|max(?: by vib)?|shopeepay|viettel money|vnpt money|vnpay|zalopay)\s*/i;
function unglue(raw){
  if(raw.trim().includes('\n'))return raw;
  const m=APPS.exec(raw);if(!m)return raw;
  const body=raw.slice(m[0].length).replace(/(\p{Ll})(\p{Lu})/gu,'$1 $2');
  return body?m[1]+'\n'+body:raw}
/* tin cho thấy tiền đi giữa các tài khoản của chính mình → {other: id tài khoản kia nếu biết}.
   Nội dung chuyển cho người khác thường tự kèm tên mình, nên khoản chi chỉ xét tên khi đứng sau “đến, tới, cho, người nhận”. */
function mine(n,desc,flow,account,own){
  const me=cfg().me||{},T=me.tk||{};
  const toks=(n.match(/(?:\b(?:tk|stk|tai khoan|so tk|the)\s*:?\s*)[\dx*]{4,}|[\dx*]{6,}/g)||[]).map(s=>s.replace(/^.*[^\dx*]/,''));
  const hit=(db.accounts||[]).filter(a=>a.id!==account&&/^\d{4,}$/.test(T[a.id]||'')&&!(own&&T[a.id].endsWith(own))&&toks.some(t=>t.endsWith(T[a.id])));
  if(hit.length)return {other:hit.length===1?hit[0].id:''};
  const nm=nz(me.name).replace(/\s+/g,' ').trim();if(nm.length<5)return null;
  const i=n.search(/\bnd\b|noi dung|\btu\b/),t=(i<0?nz(desc):n.slice(i)).replace(/\s+/g,' ');
  return flow==='in'?(t.includes(nm)?{other:''}:null):(new RegExp('\\b(?:den|toi|cho|nguoi nhan|nguoi huong|thu huong)\\b[^.;|]{0,30}'+nm.replace(/[^a-z0-9 ]/g,'.')).test(n)?{other:''}:null)}
/* dấu hiệu riêng của một giao dịch nằm trong tin: [mã giao dịch, số dư hoặc hạn mức sau giao dịch, giờ phút] */
function prints(raw){
  const n=nz(raw),r=/\bft\d{8,}|\b(?:ma gd|ma giao dich|so gd|ref|trace)\s*[:.]?\s*([a-z0-9]{6,})/.exec(n),t=/(?<!\d)([01]?\d|2[0-3])[:h]([0-5]\d)(?!\d)/.exec(n);
  const l=new RegExp('(?:han muc|\\bhm)(?:\\s*(?:con lai|kha dung|hien tai|the|con|kd))*\\s*[:=]?\\s*('+NUM+')(?!\\d)').exec(n),b=balance(raw);
  return [r?r[1]||r[0]:'',b!=null?b:l?+l[1].replace(/[.,]/g,''):'',t?+t[1]*60+ +t[2]:'']}
/* 1 = chắc chắn cùng giao dịch · -1 = chắc chắn khác · 0 = tin không đủ dấu hiệu */
function samePrint(a,b){
  let z=0;
  (a||[]).forEach(x=>(b||[]).forEach(y=>{if(z===1)return;
    const i=[0,1,2].find(k=>x[k]!==''&&y[k]!==''&&x[k]!=null&&y[k]!=null);if(i==null)return;
    z=x[i]===y[i]?1:-1}));
  return z}
const SOON=30*6e4,HALF=12*36e5,keyOf=t=>t.ca?t.ca[0]:t.flow+'|'+nz(t.desc||'').trim();
/* tin này đã có trong sổ hoặc đang chờ xem lại chưa → 'dup' (bỏ qua) | 'ask' (hỏi lại) | '' */
function twice(p,at){
  const {it}=p,dir=it.flow;let ans='';
  const seen1=(o,when,acc)=>{
    if(o.amount!==it.amount||Math.abs(when-at)>30*DAY)return;
    const z=samePrint(o.fp,it.fp),same=!acc||!it.account||acc===it.account,d=Math.abs(when-at);
    if(z===-1)return;
    if(z===1&&same&&d<3*DAY){ans='dup';return}
    if(d>HALF||ans)return;
    const k=o.flow==='xfer'||keyOf(o)===it.ca[0];
    if(d<=SOON&&same&&k)ans='dup';else if(same?(k||d<=SOON):k&&d<=SOON)ans='ask'};
  (db.transactions||[]).filter(t=>t.src==='cap').forEach(t=>{
    if(t.flow==='xfer'){const a=dir==='in'?t.to:t.from;if(a&&a===it.account)seen1(t,+t.id,a)}
    else if(t.flow===dir)seen1(t,+t.id,t.account)});
  pend().forEach(q=>{if((q.dir||q.it.flow)===dir)seen1({...q.it,flow:dir},q.at,q.it.account)});
  return ans}
let skipWhy='';
function parse(raw,at){
  raw=unglue(raw);
  const lines=raw.split('\n').map(s=>s.trim()).filter(Boolean);
  const app=lines[0]||'',n=nz(raw);
  skipWhy='';if(OTP.test(n)){skipWhy='Có mã xác thực hoặc mật khẩu';return null}
  const am=amounts(raw);if(!am.length){skipWhy='Không thấy số tiền';return null}
  const signed=!!am[0].sign;
  if(!signed){skipWhy=PROMO.test(n)?'Tin quảng cáo':DUE.test(n)?'Tin nhắc nợ, sao kê':!BANKWORD.test(n)?'Không phải tin giao dịch':'';if(skipWhy)return null}
  const why=[];
  if(am.length>1)why.push('Có nhiều số tiền');
  if(/\b(?:usd|eur|jpy|sgd|thb)\b|\$|€/.test(n))why.push('Có thể là ngoại tệ');
  if(signed&&PROMO.test(n))why.push('Có thể là tin quảng cáo');
  let flow,self=false;
  if(signed)flow=am[0].sign==='+'?'in':'out';
  else{
    const i=/nhan tien|nhan duoc|da nhan|ghi co|hoan tien|hoan tra|cong tien/.test(n),o=/thanh toan|ghi no|chuyen tien|da chuyen|chi tieu|tru tien|\bmua\b/.test(n);
    flow=i&&!o?'in':'out';if(i===o)why.push('Chưa rõ thu hay chi')}
  if(/tra no the|thanh toan (?:the tin dung|du no|sao ke)|nap tien(?! dien thoai)|rut tien|nop tien|tiet kiem|noi bo|tu chuyen|cung chu|giua (?:cac|hai) tai khoan/.test(n)){why.push('Có thể là tự chuyển');self=true}
  /* mô tả, danh mục, ngày: dùng lại bộ đọc tin của ô Nhập nhanh */
  let g=null;try{const body=lines.slice(1).join(' ');g=(window.ftParseQuick(body+(/so du|\bsd\b|giao dich|vnd/.test(nz(body))?'':' giao dịch VND'))||[])[0]}catch(e){}
  const d0=iso(new Date(at));let date=g&&g.date||d0;const gap=(dayN(date)-dayN(d0))/DAY;if(!(gap>=-5&&gap<=1))date=d0;
  let category=g&&g.category||'Khác',desc=g&&g.desc||'';
  let redo=!!g&&g.flow!==flow;
  if(!desc||g.src!=='sms'||desc===category||/^(?:bạn|quý khách) đã/i.test(desc)){
    const last=lines[lines.length-1],m=/(?:^|\s)(?:cho|tại|tới|đến|từ)\s+(\S.*?)[.\s]*$/i.exec(last);desc=(m?m[1]:last).slice(0,80);redo=true}
  if(redo){try{const g2=window.ftParseQuick((flow==='in'?'+':'-')+am[0].v+' VND giao dịch. ND: '+desc)[0];if(g2)category=g2.category}catch(e){}}
  category=(flow==='out'&&window.mnNewCat&&hasCat(mnNewCat(desc,flow),flow)?mnNewCat(desc,flow):'')||flow==='out'&&shopCat(lines.slice(1).join(' '),desc)||catOf(desc,flow)||category;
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
    if(hit.length===1)account=hit[0].id;else why.push('Chưa rõ tài khoản')}
  if(card&&flow==='in')why.push('Hoàn tiền hay trả thẻ?');
  const m=mine(n,desc,flow,account,tm&&tm[1]);if(m&&!self){self=true;why.push('Có thể là tự chuyển')}
  /* cách bạn đã sửa trước đây thắng mọi danh mục đoán sẵn; ca = bản app tự điền, để biết khi nào bạn sửa */
  let d=brief(desc,flow,category);const k=flow+'|'+nz(longer(desc)),L=(cfg().learn||{})[k];if(L){d=L[0];category=L[1]}
  return {it:{amount:am[0].v,flow,desc:d,category,account,date,ca:[k,d,category],fp:[prints(raw)]},why,key,app,self,other:m?m.other:''}}
/* bạn sửa mô tả hoặc danh mục của khoản tự ghi → nhớ cho lần sau. Trả về mô tả vừa nhớ */
function learn(){
  let got='';
  (db.transactions||[]).forEach(t=>{
    if(!t.ca||t.src!=='cap'||!t.ca[0].startsWith(t.flow+'|')||t.group!=='personal'||(t.desc===t.ca[1]&&t.category===t.ca[2]))return;
    const L={...(cfg().learn||{})};delete L[t.ca[0]];L[t.ca[0]]=[t.desc,t.category];
    db._cap={...cfg(),learn:Object.fromEntries(Object.entries(L).slice(-200))};t.ca=[t.ca[0],t.desc,t.category];got=t.desc+' · '+t.category});
  return got}
/* nhật ký 20 tin */
const logs=()=>{try{return JSON.parse(localStorage.getItem('ftCapLog'))||[]}catch(e){return[]}};
function log(raw,at,r,why){try{localStorage.setItem('ftCapLog',JSON.stringify([{at,r,why,t:OTP.test(nz(raw))?'(đã ẩn nội dung)':raw.slice(0,400)},...logs()].slice(0,20)))}catch(e){}}
/* so với sổ hiện có */
function check(p){
  const {it}=p,near=t=>t.amount===it.amount&&Math.abs(dayN(t.date)-dayN(it.date))<=DAY;
  const T=db.transactions||[];
  if(T.some(t=>near(t)&&t.src!=='cap'&&(t.flow===it.flow||t.flow==='xfer')))p.why.push('Có thể đã ghi rồi');
  else if(T.some(t=>near(t)&&t.src==='cap'&&t.flow==='xfer'&&it.account&&(it.flow==='in'?t.to:t.from)===it.account))p.why.push('Có thể đã ghi rồi');
  const op=T.find(t=>near(t)&&t.src==='cap'&&t.flow!=='xfer'&&t.flow!==it.flow&&t.account!==it.account);
  /* trả đúng số tiền sao kê của thẻ → là trả thẻ, không phải khoản chi mới */
  const cc=it.flow==='out'&&(db.accounts||[]).find(a=>{if(a.type!=='credit'||a.id===it.account)return false;try{return cardStmtClosed(a).stmt===it.amount}catch(e){return false}});
  if(cc){p.card=cc.id;p.why.push('Có thể là trả thẻ '+cc.name)}
  if(op){p.pair=op.id;p.why.push('Có thể là tự chuyển, khớp “'+op.desc+'”')}
  return p}
let fresh=[];   // id các khoản vừa tự ghi, để hiện bảng “Vừa ghi”
function push(it,at,h,app){
  const id=at+h%997;if((db.transactions||[]).some(t=>t.id===id))return;
  db.transactions.push({id,amount:it.amount,desc:it.desc,category:it.category,group:'personal',flow:it.flow,date:it.date,note:src(app),account:it.account,src:'cap',...(it.ca?{ca:it.ca}:{}),...(it.fp?{fp:it.fp}:{})})}
/* tự chuyển giữa hai tài khoản của mình không phải thu hay chi: tin trừ và tin cộng cùng số tiền, khác tài khoản,
   cách nhau tối đa 10 phút → gộp thành một khoản chuyển. Có hơn một khoản khớp hoặc còn nghi vấn khác thì để người dùng chọn. */
const name=id=>((db.accounts||[]).find(a=>a.id===id)||{}).name||'';
const xferDesc=to=>{const a=(db.accounts||[]).find(x=>x.id===to);return a&&a.type==='credit'?'Trả thẻ '+a.name:'Chuyển khoản'};
function pairUp(p,at){
  const {it}=p,ok=/^(?:Có thể là (?:tự chuyển|trả thẻ)|Hoàn tiền hay trả thẻ)/;
  if(!it.account||p.why.some(w=>!ok.test(w)))return 0;
  const fit=(o,t)=>o.amount===it.amount&&o.account&&o.account!==it.account&&o.flow!==it.flow&&Math.abs(t-at)<=6e5;
  const T=(db.transactions||[]).filter(t=>t.src==='cap'&&/^(?:in|out)$/.test(t.flow)&&fit(t,+t.id));
  const P=pend().filter(q=>fit({...q.it,flow:q.dir},q.at)&&q.why.every(w=>ok.test(w)));
  if(T.length+P.length!==1)return 0;
  const o=T[0]||P[0].it,id=T[0]?T[0].id:P[0].at+P[0].h%997,to=it.flow==='in'?it.account:o.account;
  const x={id,amount:it.amount,desc:xferDesc(to),category:'Chuyển khoản',group:'personal',flow:'xfer',date:o.date,note:'Tự ghi',from:it.flow==='in'?o.account:it.account,to,src:'cap',fp:[...(o.fp||[]),...(it.fp||[])]};
  db.transactions=(db.transactions||[]).filter(t=>t.id!==id).concat(x);
  if(P[0])db._capPend=pend().filter(q=>q!==P[0]);
  fresh=[id,...fresh.filter(i=>i!==id)];return id}
let touched=false;   // tin trùng vẫn phải lưu dấu, để lần lặp sau còn nhận ra
/* trả về 'saved' | 'pending' | 'skip' */
function take(raw,at){
  raw=String(raw||'').trim().slice(0,2000);if(!raw)return'skip';
  learn();
  const h=hash(raw),h2=hash(nz(raw).replace(/[^a-z0-9+−-]/g,'')),sure=prints(raw).some(x=>x!=='');db._cap=cfg();
  /* app ngân hàng hay phát lại cùng một tin trong vài phút; xoá hộp lỗi thì tin cũ cũng quay lại đúng giờ cũ */
  const seen=(db._cap.seen||[]).filter(x=>Date.now()-x[1]<30*DAY);
  const old=seen.find(x=>(x[0]===h2&&Math.abs(x[1]-at)<=(sure?3*DAY:SOON))||(x[0]===h&&Math.abs(x[1]-at)<6e5));
  if(old){old[1]=Math.max(old[1],at);db._cap={...db._cap,seen};touched=true;log(raw,at,'dup','Tin lặp lại');return'skip'}
  const p=parse(raw,at);if(!p){log(raw,at,'skip',skipWhy);return'skip'}
  seen.push([h2,at]);db._cap={...db._cap,seen:seen.slice(-300)};delete db._cap.bal;
  const tw=twice(p,at);if(tw==='dup'){touched=true;log(raw,at,'dup','Trùng với khoản đã ghi');return'skip'}
  check(p);if(tw&&!p.why.includes('Có thể đã ghi rồi'))p.why.push('Có thể đã ghi rồi');
  if(pairUp(p,at)){log(raw,at,'saved','Chuyển khoản giữa hai tài khoản');return'saved'}
  if(!p.why.length){push(p.it,at,h,p.app);fresh.unshift(at+h%997);log(raw,at,'saved',p.it.category+' · '+name(p.it.account));return'saved'}
  const dir=p.it.flow;
  /* đã rõ là tự chuyển thì điền sẵn loại, chỉ còn chọn tài khoản kia; rút tiền mặt thì về ví tiền mặt */
  if(p.card)p.it={...p.it,flow:'xfer',other:p.card};
  else if(p.self&&!p.pair){const c=(db.accounts||[]).filter(a=>a.type==='cash');p.it={...p.it,flow:'xfer',other:p.other||(/rut tien/.test(nz(raw))&&c.length===1?c[0].id:'')}}
  db._capPend=[...pend(),{id:at+'-'+h,raw,at,h,app:p.app,it:p.it,key:p.key,why:p.why,pair:p.pair,dir}];log(raw,at,'pending',p.why.join(' · '));return'pending'}

/* ── Hộp nhận tin trên Firebase ── */
let busy=false,lastMsg='';
async function api(path,opt){
  const u=typeof fbAuth!=='undefined'&&fbAuth&&fbAuth.currentUser;if(!u)throw new Error('Chưa đăng nhập đồng bộ');
  const r=await fetch(base()+path,{cache:'no-store',...opt,headers:{Authorization:'Bearer '+await u.getIdToken(),'Content-Type':'application/json'}});
  if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e}
  return r.json()}
const box=t=>PROJ+'inbox/'+t;
async function drain(){
  if(DESK)return;
  const tok=cfg().tok;if(busy||!cfg().on||!tok||!window._origSave||navigator.onLine===false)return;
  busy=true;const c={saved:0,pending:0,skip:0};
  try{
    let page='';const docs=[];
    do{const r=await api(box(tok)+'/items?pageSize=100'+(page?'&pageToken='+encodeURIComponent(page):''));docs.push(...(r.documents||[]));page=r.nextPageToken||''}while(page&&docs.length<500);
    docs.sort((a,b)=>a.createTime<b.createTime?-1:1);
    docs.forEach(d=>{const f=(d.fields||{}).noiDung;let k='skip';try{k=take(f&&f.stringValue,new Date(d.createTime).getTime())}catch(e){console.warn('capture',e);k='err'}c[k]=(c[k]||0)+1;d._k=k});
    if(c.saved||c.pending){save();try{renderAll()}catch(e){}}else if(touched)save();
    touched=false;
    for(const d of docs)if(d._k!=='err')await api(d.name,{method:'DELETE'}).catch(()=>{});
    lastMsg='';
    if(docs.length)localStorage.setItem('ftCapAt',String(Date.now()));
    if(!c.saved&&c.pending)toast(c.pending+' khoản chờ xem lại');
  }catch(e){lastMsg=e.status===403?'Firebase chưa cho phép: hãy thêm quy tắc hộp nhận tin.':'Chưa lấy được tin ('+e.message+')'}
  finally{busy=false;render()}}

/* ── Giao diện ── */
const esc=s=>escH(s);
const btn=(t,fn,main)=>'<button type="button" class="btn'+(main?' btn-primary':'')+'" style="min-height:44px;font-size:15px" onclick="'+fn+'">'+t+'</button>';
/* Theo thang của app (#type-lock): 20 số chính · 17 tiêu đề cửa sổ · 16 tên khoản · 15 nội dung, nút · 13 nhãn; nút cao 52, dòng cao 60 */
const css=document.createElement('style');css.textContent=
'#cap-banner{position:fixed;left:14px;right:14px;margin:0 auto;max-width:340px;text-align:center;bottom:calc(122px + env(safe-area-inset-bottom));z-index:90;min-height:52px;border:none;border-radius:26px;padding:8px 18px;background:var(--navy);color:#fff;font-family:inherit;font-size:16px;font-weight:600;letter-spacing:-.3px;box-shadow:0 6px 20px rgba(10,20,32,.28);cursor:pointer}'
+'body.dark #cap-banner{color:var(--bg)}'
+'#cap-fresh{position:fixed;left:10px;right:10px;max-width:430px;margin:0 auto;bottom:calc(108px + env(safe-area-inset-bottom));z-index:95;background:var(--card);color:var(--text);border:1px solid var(--bdr);border-radius:20px;padding:14px 16px 16px;box-shadow:0 14px 44px rgba(10,20,32,.32)}'
+'body:has(#cap-fresh) #qa-bubble{visibility:hidden!important}'
+'#cap-fresh h3{margin:0 0 8px;font-size:17px;font-weight:600;letter-spacing:-.3px}'
+'#cap-fresh .cf-l{max-height:42vh;overflow:auto;-webkit-overflow-scrolling:touch}'
+'#cap-fresh .cf-r{display:flex;align-items:center;gap:11px;width:100%;min-height:60px;padding:8px 0;border:0;border-top:1px solid var(--bdr);background:none;color:inherit;font-family:inherit;text-align:left;cursor:pointer}'
+'.cap-n{font-size:16px;font-weight:600;letter-spacing:-.3px;line-height:1.3}.cap-s{font-size:15px;color:var(--muted);line-height:1.3;margin-top:1px}'
+'.cap-a{font-size:20px;font-weight:700;letter-spacing:-.5px;white-space:nowrap}'
+'#cap-fresh .cf-t{flex:1;min-width:0}#cap-fresh .cf-t>div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#cap-fresh .cf-e{font-size:20px;color:var(--muted)}'
+'#cap-fresh .cf-b{display:flex;gap:10px;margin-top:12px}#cap-fresh .cf-b .btn{min-height:52px;font-size:15px!important;border-radius:14px}'
+'#cap-modal .cap-c{border:1px solid var(--bdr);border-radius:15px;padding:14px;margin-bottom:12px}'
+'#cap-modal .cap-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px}'
+'#cap-modal .cap-w{font-size:15px;color:#b86a00;margin-top:4px}body.dark #cap-modal .cap-w{color:#f0a94a}'
+'#cap-modal .cap-i{border-top:1px solid var(--bdr);padding:12px 0}#cap-modal .cap-i:first-of-type{border-top:0}#cap-modal .cap-p{font-size:15px;line-height:1.5;color:var(--muted);margin-bottom:12px;overflow-wrap:anywhere}'
+'.cap-k{font-size:15px;font-weight:600}.cap-k.saved{color:var(--green)}.cap-k.pending{color:#b86a00}body.dark .cap-k.pending{color:#f0a94a}.cap-k.skip,.cap-k.dup{color:var(--muted)}'
+'#cap-modal .form-group{margin:8px 0 0!important}#cap-modal select.form-input{width:100%}'
+'#cap-modal summary{min-height:44px;display:flex;align-items:center;font-size:15px;color:var(--muted)}#cap-modal details>div{font-size:15px;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere}'
+'#cap-modal summary::before{content:"▸";margin-right:8px}#cap-modal details[open] summary::before{content:"▾"}';
document.head.appendChild(css);
/* bảng “Vừa ghi”: ở lại tới khi bấm Đóng; chạm một dòng để sửa khoản đó */
function renderFresh(){
  let el=document.getElementById('cap-fresh');const T=fresh.map(id=>(db.transactions||[]).find(t=>t.id===id)).filter(Boolean),n=pend().length;
  if(!T.length){if(el)el.remove();return}
  if(!el){el=document.createElement('div');el.id='cap-fresh';document.body.appendChild(el)}
  el.innerHTML='<h3>Đã tự ghi '+T.length+' giao dịch</h3><div class="cf-l">'+T.map(t=>'<button type="button" class="cf-r" onclick="openEditTx('+t.id+')"><div class="cf-t"><div class="cap-n">'+esc(t.desc)+'</div><div class="cap-s">'+esc(t.flow==='xfer'?name(t.from)+' → '+name(t.to):t.category+' · '+name(t.account))+'</div></div><div class="cap-a" style="color:var(--'+(t.flow==='in'?'green':t.flow==='out'?'red':'text')+')">'+(t.flow==='in'?'+':t.flow==='out'?'−':'')+fm(t.amount)+'</div><span class="cf-e" aria-label="Sửa">›</span></button>').join('')+'</div>'
    +'<div class="cf-b">'+btn(T.length>1?'Hoàn tác cả '+T.length:'Hoàn tác','capUndo()')+btn('Đóng','capSeen()',!n)+(n?btn('Xem '+n+' chờ','capSeen();capReview()',1):'')+'</div>'}
window.capSeen=()=>{fresh=[];render()};
/* hoàn tác: rút khỏi sổ, đưa về “Chờ xem lại” để sửa rồi ghi lại hoặc bỏ */
window.capUndo=function(){
  const T=fresh.map(id=>(db.transactions||[]).find(t=>t.id===id)).filter(Boolean);
  db.transactions=(db.transactions||[]).filter(t=>!T.includes(t));
  db._capPend=[...pend(),...T.map(t=>{const x=t.flow==='xfer';return {id:t.id+'-0',raw:'',at:t.id,h:0,app:String(t.note||'').replace(/^Tự ghi(?: [·-] )?/,''),
    it:{amount:t.amount,desc:t.desc,category:x?'Khác':t.category,flow:t.flow,date:t.date,account:x?t.from:t.account,...(x?{other:t.to}:{}),...(t.ca?{ca:t.ca}:{}),...(t.fp?{fp:t.fp}:{})},key:'',why:['Bạn vừa hoàn tác'],dir:x?'out':t.flow}})];
  fresh=[];save();try{renderAll()}catch(e){}render();toast('Đã đưa '+T.length+' khoản về Chờ xem lại')};
function render(){
  learn();if(DESK)return;
  renderFresh();
  let bn=document.getElementById('cap-banner');const n=pend().length;
  if(!n||document.getElementById('cap-fresh')){if(bn)bn.remove()}
  else{if(!bn){bn=document.createElement('button');bn.id='cap-banner';bn.type='button';document.body.appendChild(bn)}
    bn.onclick=()=>capReview();bn.textContent=n+' giao dịch chờ xem lại'}
  const el=document.getElementById('cap-box');if(!el)return;const on=!!cfg().on,at=+localStorage.getItem('ftCapAt')||0;
  const st=lastMsg?'<span style="color:var(--red)">'+esc(lastMsg)+'</span>':on?(at?'Nhận tin gần nhất '+new Date(at).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):'Đang chờ tin đầu tiên'):'Phím tắt gửi thông báo ngân hàng, app tự ghi vào sổ';
  el.innerHTML='<div style="display:flex;align-items:center;gap:12px;min-height:52px"><div style="flex:1;min-width:0"><div style="font-size:16px;font-weight:600">'+(on?'Đang bật':'Đang tắt')+'</div><div style="font-size:15px;color:var(--muted);margin-top:2px">'+st+'</div></div>'
    +'<label class="switch"><input type="checkbox" aria-label="Tự ghi từ thông báo" '+(on?'checked':'')+' onchange="capToggle()"><span class="slider"></span></label></div>'
    +(on?'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">'+btn('Tài khoản của tôi','capMe()')+btn('Cách ghi đã nhớ','capLearned()')+wide(btn('Nhật ký tin','capLog()'))+((cfg().was||[]).length?wide(btn('Xem các khoản đã chỉnh lại','capFixed()')):oldOnes().length?wide(btn('Chỉnh lại khoản đã ghi','capFix()')):'')+'</div>':'')
    +(on?step(1,'Bấm <b>Chép link và mở phím tắt</b>. Phím tắt “'+SC+'” mở ra để sửa.')
      +step(2,'Xoá khối của app khác (dấu ✕) nếu phím tắt gốc vẫn đang chạy. Ở ô <b>Search</b> gõ URL, chọn <b>Get Contents of URL</b> (Lấy nội dung của URL), rồi dán link.')
      +step(3,'Mở rộng khối: <b>Method</b> chọn <b>POST</b>, <b>Request Body</b> chọn <b>JSON</b>, <b>Add new field</b> → <b>Text</b>. Ô Key gõ <b>tin</b>, ô Text chèn <b>App</b>, <b>Title</b>, <b>Notification</b>, mỗi biến một dòng.')
      +step(4,'Bật <b>Automation</b> (Tự động hoá) ở đầu phím tắt.')
      +'<div style="display:flex;gap:8px;margin-top:14px">'+btn('Chép link và mở phím tắt','capAdd()',1)+btn('Kiểm tra','capTest()')+'</div>'
      +'<div style="display:flex;margin-top:8px">'+btn('Chép lại link','capCopy()')+'</div>'
      +'<div style="font-size:15px;color:var(--muted);line-height:1.5;margin-top:10px">Nếu iPhone đặt Hiển thị bản xem trước thông báo là "Không bao giờ" thì phím tắt có thể không đọc được số tiền.</div>'
      +(n?'<div style="display:flex;margin-top:8px">'+btn('Xem '+n+' khoản chờ','capReview()')+'</div>':'')
      +'<div style="font-size:15px;color:var(--muted);line-height:1.5;margin-top:10px">Giữ kín link này: ai có link đều gửi được tin vào hộp của bạn (nhưng không đọc được gì). <a onclick="capRegen()" style="cursor:pointer;color:var(--navy);font-weight:700">Tạo link mới</a> nếu lỡ lộ.</div>':'')}
const wide=b=>'<div style="grid-column:1/-1;display:flex">'+b+'</div>';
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
  if(cfg().on){try{await api(box(cfg().tok),{method:'DELETE'})}catch(e){}db._cap={...cfg(),on:0};lastMsg='';localStorage.removeItem('ftCapLog');save();render();toast('Đã tắt tự ghi');return}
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
function modal(){
  let o=document.getElementById('cap-modal');
  if(!o){o=document.createElement('div');o.id='cap-modal';o.className='modal-overlay';o.onclick=e=>{if(e.target===o)capClose()};document.body.appendChild(o)}
  return o}
const sheet=(title,html,b)=>{const o=modal();o.innerHTML='<div class="modal"><div class="modal-title">'+title+'</div>'+html+'<div class="btn-row">'+btn('Đóng','capClose()')+(b||'')+'</div></div>';o.classList.add('open')};
const clock=at=>new Date(at).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'});
window.capLog=function(){
  const K={saved:'Đã ghi',pending:'Chờ xem lại',skip:'Bỏ qua',dup:'Bỏ qua'},L=logs();
  sheet('Nhật ký tin','<div class="cap-p">20 tin gần nhất, chỉ lưu trên máy này. Tin có mã OTP bị chặn trước khi vào app nên không có ở đây.</div>'+(L.length?L.map((x,i)=>'<div class="cap-i"><div class="cap-h"><span class="cap-k '+x.r+'">'+K[x.r]+'</span><span class="cap-s">'+clock(x.at)+'</span></div><div class="cap-s">'+esc(x.why||'')+'</div><details><summary>Tin gốc</summary><div>'+esc(x.t)+'</div>'+(x.r==='dup'?btn('Vẫn ghi khoản này','capForce('+i+')'):'')+'</details></div>').join(''):'<div class="cap-p">Chưa có tin nào.</div>'))};
/* tin bị coi là trùng nhưng thật ra là khoản khác → đưa vào Chờ xem lại */
window.capForce=function(i){
  const L=logs(),x=L[i];if(!x||x.r!=='dup')return;const p=parse(x.t,x.at);if(!p)return;
  const h=hash(x.t);
  if(!pend().some(q=>q.id===x.at+'-'+h))db._capPend=[...pend(),{id:x.at+'-'+h,raw:x.t,at:x.at,h,app:p.app,it:p.it,key:p.key,why:['Bạn chọn vẫn ghi',...p.why],dir:p.it.flow}];
  x.r='pending';x.why='Bạn chọn vẫn ghi';try{localStorage.setItem('ftCapLog',JSON.stringify(L))}catch(e){}
  save();render();capReview()};
window.capMe=function(){
  const me=cfg().me||{},T=me.tk||{};
  const inp=(id,lb,v,x)=>'<div class="form-group"><label class="form-label" for="'+id+'">'+lb+'</label><input class="form-input" id="'+id+'" value="'+esc(v||'')+'" autocomplete="off" '+x+'></div>';
  sheet('Tài khoản của tôi','<div class="cap-p">Dùng để nhận ra khi bạn tự chuyển tiền cho mình. Khoản đó vào Chờ xem lại với loại Chuyển, không tính thu hay chi.</div>'
    +inp('cap-me-n','Họ tên trên tài khoản',me.name,'placeholder="Ví dụ: Nguyễn Văn A"')
    +(db.accounts||[]).filter(a=>a.type!=='cash').map(a=>inp('cap-tk-'+esc(a.id),'Số cuối '+(a.type==='credit'?'thẻ ':'tài khoản ')+esc(a.name),T[a.id],'data-tk="'+esc(a.id)+'" inputmode="numeric" maxlength="6" placeholder="4 đến 6 số cuối"')).join(''),btn('Lưu','capMeSave()',1))};
window.capMeSave=function(){
  const tk={};let bad=0;document.querySelectorAll('#cap-modal [data-tk]').forEach(i=>{const v=i.value.replace(/\D/g,'');if(v.length>=4)tk[i.dataset.tk]=v;else if(v)bad=1});
  if(bad){toast('Nhập ít nhất 4 số cuối');return}
  db._cap={...cfg(),me:{name:document.getElementById('cap-me-n').value.trim(),tk}};save();capClose();toast('Đã lưu ✓')};
window.capLearned=function(){
  const L=Object.entries(cfg().learn||{}).reverse();
  sheet('Cách ghi đã nhớ','<div class="cap-p">Khi bạn sửa mô tả hoặc danh mục của một khoản tự ghi, lần sau cùng nơi đó app ghi đúng như vậy.</div>'+(L.length?L.map(([k,v],i)=>'<div class="cap-i" style="display:flex;align-items:center;gap:10px"><div style="flex:1;min-width:0"><div class="cap-n">'+esc(v[0])+'</div><div class="cap-s">'+esc(v[1])+'</div></div><button type="button" class="btn" style="min-height:44px;font-size:15px;flex:none;width:auto;padding:0 16px" onclick="capForget('+i+')">Quên</button></div>').join(''):'<div class="cap-p">Chưa có gì.</div>'))};
/* Các khoản đã tự ghi theo cách cũ: tính mô tả ngắn và ghi chú mới. Khoản bạn đã tự sửa mô tả thì giữ nguyên mô tả.
   Số tiền, ngày, tài khoản không đổi. */
/* khoản cũ không tự chuyển sang nhóm mới */
const oldCat=(d,f)=>{const c=catOf(d,f);return window.mnNewCats&&mnNewCats.has(c)?'':c};
function oldOnes(){
  const L=cfg().learn||{},W=Object.fromEntries((cfg().was||[]).map(w=>[w.id,w]));
  return (db.transactions||[]).filter(t=>t.src==='cap').map(t=>{
    const first=/^Tự ghi từ thông báo\s*([\s\S]*)$/.exec(t.note||''),dot=/^Tự ghi · (.+)$/.exec(t.note||'');
    const rest=first?first[1]:dot?dot[1]:'',m=APPS.exec(rest),app=first?(m?m[1]:rest.length<=24?rest:''):rest;
    const note=first||dot?src(app):t.note;
    if(t.flow==='xfer')return {t,n:{desc:first||plain(nz(t.desc||'').trim())?xferDesc(t.to):t.desc,category:t.category,note}};
    let desc=t.desc||'',category=t.category;
    /* câu chữ của ngân hàng còn nguyên trong mô tả thì là app ghi, dù bạn đã đổi danh mục của khoản đó */
    const bank=plain(nz(desc).trim());if(bank&&bank!==desc)return {t,n:{desc:brief(desc,t.flow,category),category,note,...(t.ca?{ca:[t.ca[0],brief(desc,t.flow,category),category]}:{})}};
    const raw=t.ca?t.ca[0].slice(t.flow.length+1):nz((W[t.id]||{}).desc||''),made=raw&&desc.length>24&&nz(desc.replace(/…$/,'')).split(/\s+/).every(w=>raw.includes(w));
    if(made){const d=brief(desc.replace(/…$/,''),t.flow,category);return {t,n:{desc:d,category,note,...(t.ca?{ca:[t.ca[0],d,category]}:{})}}}
    const yours=t.ca?!!L[t.ca[0]]||desc!==t.ca[1]:!first&&/[^\x00-\x7f]/.test(desc);
    /* lần rút gọn trước có thể đã cắt mất chữ đầu: xem lại nội dung gốc còn giữ trong khoá */
    const from=t.ca?t.ca[0].slice(t.flow.length+1):nz((W[t.id]||{}).desc||desc).trim(),hit=plain(from)||shopOf(from)||lifeOf(from,t.flow)||t.flow==='in'&&refund(from),pl=hit&&!(lifeOf(from,t.flow)||[])[3]&&brief(from,t.flow,category);
    if(!yours&&(first||category==='Khác'))category=t.flow==='out'&&shopCat(from,from)||oldCat(from,t.flow)||category;
    if(pl&&!(t.ca&&yours)&&(!yours||t.desc===(W[t.id]||t).desc))return {t,n:{desc:pl,category,note,...(t.ca?{ca:[t.ca[0],pl,category]}:{})}};
    if(yours)return {t,n:{desc,category,note}};
    if(first){
      /* mô tả lỡ chứa cả tin ngân hàng thì đọc lại từ đầu */
      if(desc.length>40&&amounts(desc).length){try{const p=parse((app||'Ngân hàng')+'\n'+desc,+t.id);if(p&&p.it.amount===t.amount)desc=p.it.desc}catch(e){}}
      if(t.flow==='out')category=shopCat(desc,desc)||shopCat(t.desc||'',desc)||category}
    desc=brief(desc.replace(/…$/,''),t.flow,category);
    return {t,n:{desc,category,note,...(t.ca?{ca:[t.ca[0],desc,category]}:{})}}}).filter(({t,n})=>['desc','category','note'].some(k=>(t[k]||'')!==(n[k]||'')))}
const redraw=()=>{save();try{renderAll()}catch(e){}render()};
window.capFix=function(){
  const L=oldOnes();if(!L.length)return;
  const was=L.map(({t})=>({id:t.id,desc:t.desc,category:t.category,note:t.note,...(t.ca?{ca:t.ca}:{})}));
  /* lần sau gặp lại cùng nơi thì dùng mô tả gọn, vẫn giữ danh mục bạn đã chọn */
  const M={...(cfg().learn||{})};L.forEach(({t,n})=>{const k=t.ca&&t.ca[0];if(k&&M[k]&&M[k][0]===t.desc)M[k]=[n.desc,M[k][1]]});
  L.forEach(({t,n})=>Object.assign(t,n));db._cap={...cfg(),learn:M,fixed:5,was};redraw();
  if(document.querySelector('.modal-overlay.open:not(#cap-modal)'))toastUndo('Đã chỉnh '+L.length+' khoản tự ghi',capFixUndo);else capFixed()};
window.capFixed=function(){
  const L=(cfg().was||[]).map(w=>({w,t:(db.transactions||[]).find(x=>x.id===w.id)})).filter(x=>x.t);
  sheet('Đã chỉnh lại '+L.length+' khoản','<div class="cap-p">Mô tả gọn lại và xếp theo danh mục. Số tiền, ngày và tài khoản giữ nguyên.</div>'+L.map(({w,t})=>
    '<div class="cap-i"><div class="cap-h"><div class="cap-n">'+esc(t.desc)+'</div><div class="cap-a" style="font-size:16px">'+fm(t.amount)+'</div></div><div class="cap-s">'+(w.category!==t.category?esc(w.category)+' → <b>'+esc(t.category)+'</b>':esc(t.category))+' · '+t.date.split('-').reverse().slice(0,2).join('/')+'</div>'+(w.desc!==t.desc?'<div class="cap-s" style="overflow-wrap:anywhere">Cũ: '+esc(w.desc)+'</div>':'')+'</div>').join(''),btn('Hoàn tác','capFixUndo()'))};
window.capFixUndo=function(){
  (cfg().was||[]).forEach(w=>{const t=(db.transactions||[]).find(x=>x.id===w.id);if(t)Object.assign(t,w)});
  const {was,...c}=cfg();db._cap=c;redraw();capClose();toast('Đã trả lại nội dung cũ')};
/* chỉnh một lần, sau khi đồng bộ xong để sửa đúng bản mới nhất */
const fixOnce=()=>{if(window._origSave&&(cfg().fixed||0)<5)capFix()};
window.capForget=function(i){const L={...(cfg().learn||{})},k=Object.keys(L).reverse()[i];delete L[k];db._cap={...cfg(),learn:L};save();capLearned()};
/* đủ thông tin và không nghi trùng → ghi một lượt được */
const ready=p=>!!p.it.account&&!p.pair&&!p.why.some(w=>/^(?:Có thể đã ghi|Có nhiều số tiền|Có thể là (?:ngoại tệ|tin quảng cáo)|Chưa rõ thu|Hoàn tiền hay)/.test(w))&&(p.it.flow!=='xfer'||p.it.other&&p.it.other!==p.it.account);
window.capReview=function(){
  const o=modal();
  const L=pend();if(!L.length){capClose();return}
  const grp=(lb,p,k,opts)=>'<div class="form-group"><label class="form-label">'+lb+'</label><select class="form-input" aria-label="'+lb+'" onchange="capSet(\''+p.id+'\',\''+k+'\',this.value)">'+opts+'</select></div>';
  const opt=(v,t,on)=>'<option value="'+esc(v)+'"'+(on?' selected':'')+'>'+esc(t)+'</option>';
  const acSel=(p,k,lb)=>grp(lb,p,k,opt('','Chọn',0)+(db.accounts||[]).map(a=>opt(a.id,a.name+(a.type==='credit'?' (thẻ)':''),a.id===p.it[k])).join(''));
  o.innerHTML='<div class="modal"><div class="modal-title">Chờ xem lại · '+L.length+'</div>'+(L.filter(ready).length>1?'<div class="btn-row" style="margin:0 0 12px">'+btn('Ghi tất cả '+L.filter(ready).length+' khoản đủ thông tin','capAll()',1)+'</div>':'')+L.map(p=>{
    const cats=[...new Set([p.it.category,...((DOMAIN_CATS.personal[p.it.flow]||[]).map(c=>c[0]))])],f=p.it.flow;
    return '<div class="cap-c"><div class="cap-h"><div class="cap-a" style="color:var(--'+(f==='in'?'green':'red')+')">'+(f==='in'?'+':'−')+fm(p.it.amount)+'</div><div class="cap-s">'+esc(p.app||'Tự ghi')+' · '+p.it.date.split('-').reverse().slice(0,2).join('/')+'</div></div>'
    +'<div class="cap-n" style="margin-top:4px">'+esc(p.it.desc)+'</div><div class="cap-w">'+p.why.map(esc).join(' · ')+'</div>'
    +(p.raw?'<details><summary>Tin gốc</summary><div>'+esc(p.raw)+'</div></details>':'')
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 8px">'+grp('Loại',p,'flow',opt('out','Chi',f==='out')+opt('in','Thu',f==='in')+opt('xfer','Chuyển / trả thẻ',f==='xfer'))
    +(f==='xfer'?acSel(p,'other',p.dir==='in'?'Từ tài khoản':'Đến tài khoản'):grp('Danh mục',p,'category',cats.map(c=>opt(c,c,c===p.it.category)).join('')))+'</div>'
    +acSel(p,'account','Tài khoản')
    +'<div class="btn-row">'+btn('Bỏ qua','capDrop(\''+p.id+'\')')+(p.pair?btn('Chuyển khoản','capPair(\''+p.id+'\')'):'')+btn('Ghi','capSave(\''+p.id+'\')',1)+'</div></div>'}).join('')
    +'<div class="btn-row">'+btn('Đóng','capClose()')+'</div></div>';
  o.classList.add('open')};
window.capClose=function(){const o=document.getElementById('cap-modal');if(o)o.classList.remove('open')};
const find=id=>pend().find(p=>p.id===id);
const done=id=>{db._capPend=pend().filter(p=>p.id!==id);learn();save();try{renderAll()}catch(e){}render();capReview()};
window.capSet=function(id,k,v){const p=find(id);if(!p)return;p.it[k]=v;if(k==='flow'){if(v!=='xfer')p.dir=v;p.it.category='Khác';save();capReview()}else{save();if(k!=='category')capReview()}};
window.capDrop=function(id){if(find(id))done(id)};
window.capSave=function(id){
  const p=find(id);if(!p)return;if(!p.it.account){toast('Chọn tài khoản trước');return}
  if(p.it.flow==='xfer'&&(!p.it.other||p.it.other===p.it.account)){toast('Chọn tài khoản còn lại của khoản chuyển');return}
  commit(p);done(id);toast('Đã ghi ✓')};
function commit(p){
  const a=p.it.account;
  if(p.key)db._cap={...cfg(),map:{...(cfg().map||{}),[p.key]:a}};   // lần sau cùng nguồn này thì tự ghi
  if(p.it.flow==='xfer'){const inn=p.dir==='in';db.transactions.push({id:p.at+p.h%997,amount:p.it.amount,desc:xferDesc(inn?a:p.it.other),category:'Chuyển khoản',group:'personal',flow:'xfer',date:p.it.date,note:src(p.app),from:inn?p.it.other:a,to:inn?a:p.it.other,src:'cap',fp:p.it.fp||[]})}
  else push(p.it,p.at,p.h,p.app)}
window.capAll=function(){
  const L=pend().filter(ready);if(!L.length)return;
  L.forEach(commit);db._capPend=pend().filter(p=>!L.includes(p));learn();save();try{renderAll()}catch(e){}render();capReview();toast('Đã ghi '+L.length+' khoản ✓')};
/* hai đầu của một lần tự chuyển khoản → gộp thành 1 khoản chuyển, không tính thu/chi */
window.capPair=function(id){
  const p=find(id);if(!p)return;if(!p.it.account){toast('Chọn tài khoản trước');return}
  const i=db.transactions.findIndex(t=>t.id===p.pair);if(i<0){toast('Không còn khoản kia trong sổ');return}
  const o=db.transactions[i],inn=p.dir==='in';
  db.transactions.splice(i,1,{id:o.id,amount:o.amount,desc:xferDesc(inn?p.it.account:o.account),category:'Chuyển khoản',group:'personal',flow:'xfer',date:o.date,note:o.note||'',from:inn?o.account:p.it.account,to:inn?p.it.account:o.account,src:'cap',fp:[...(o.fp||[]),...(p.it.fp||[])]});
  if(p.key)db._cap={...cfg(),map:{...(cfg().map||{}),[p.key]:p.it.account}};
  done(id);toast('Đã gộp thành chuyển khoản ✓')};

/* sửa hoặc xoá một khoản từ bảng “Vừa ghi” xong thì bảng cập nhật theo */
const cm=window.closeModal;if(cm)window.closeModal=function(){const r=cm.apply(this,arguments);const g=learn();if(g)save();if(g||fresh.length)setTimeout(()=>{render();if(g)toast('Đã nhớ cho lần sau: '+g)},50);return r};

window.mnCapture={shopCat,catOf,brief,src,parse,take,drain,render,tick:()=>tick()};
const tick=()=>{if(document.visibilityState==='visible'){fixOnce();drain()}};
document.addEventListener('visibilitychange',()=>setTimeout(tick,800));
window.addEventListener('online',()=>setTimeout(tick,1500));
setInterval(tick,60000);
/* chờ đồng bộ đám mây xong mới lấy tin, để không ghi đè dữ liệu mới từ máy khác */
let tries=0;(function wait(){render();if(window._origSave){tick();return}if(++tries<60)setTimeout(wait,1000)})();
})();
