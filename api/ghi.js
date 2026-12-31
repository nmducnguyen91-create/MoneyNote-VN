// Cửa nhận tin cho phím tắt iPhone: POST /api/ghi?k={mã hộp} với JSON/biểu mẫu bất kỳ, gộp mọi chữ nhận được thành một tin
// rồi bỏ vào hộp inbox/{mã}/items trên Firestore (quy tắc Firestore quyết định có được ghi hay không). Không lưu, không ghi log nội dung.
const KEY = 'AIzaSyAwpp6UWe7yMLqhQlOmGc2lWHOVUqQFkYQ';
const BASE = 'https://firestore.googleapis.com/v1/projects/fintrack-vn/databases/(default)/documents/inbox/';
const bare = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const texts = v => v == null ? [] : typeof v === 'object' ? Object.values(v).flatMap(texts) : [String(v).trim()];

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  const say = (code, msg) => res.status(code).json({ ket_qua: msg });
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return say(405, 'Phương thức phải là POST');
  const tok = String(req.query.k || '');
  if (!/^[0-9a-f]{48}$/.test(tok)) return say(400, 'Link chưa đúng, hãy chép lại trong MoneyNote');
  let body;
  try { body = req.body; } catch (e) { return say(400, 'Nội dung gửi lên không đọc được'); }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  const noiDung = texts(body).filter(Boolean).join('\n').slice(0, 3900);
  if (!noiDung) return say(400, 'Chưa có nội dung thông báo');
  if (/\botp\b|ma xac (thuc|nhan)/.test(bare(noiDung))) return say(200, 'Bỏ qua tin OTP');
  try {
    const r = await fetch(BASE + tok + '/items?key=' + KEY, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { noiDung: { stringValue: noiDung } } })
    });
    if (r.ok) return say(200, 'Đã gửi vào MoneyNote');
    return say(r.status === 403 ? 403 : 502, r.status === 403 ? 'Hộp nhận tin đang tắt hoặc link đã đổi' : 'Firebase đang lỗi, thử lại sau');
  } catch (e) { return say(502, 'Không kết nối được Firebase'); }
};
