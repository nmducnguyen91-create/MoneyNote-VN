# MoneyNote VN

Sổ quản lý thu chi cá nhân — PWA chạy trên điện thoại và trình duyệt máy tính.

- `moneynote.html` — bản điện thoại (mở mặc định từ `index.html`)
- `moneynote-desktop.html` + `moneynote-desktop.js` — bản màn hình lớn
- `sw.js` — chạy offline, mở tức thì. **Mỗi lần cập nhật code nhớ tăng `CACHE` trong sw.js.**
- `moneynote-capture.js` — tự ghi giao dịch từ thông báo ngân hàng trên iPhone (phím tắt iOS 27 gửi vào hộp `inbox/` trên Firestore)
- `moneynote-story.js` — chat đọc cả đoạn văn: tách khoản, trả góp, khoản vay, định kỳ; hỏi lại chỗ chưa rõ rồi mới cho ghi
- `api/ghi.js` — hàm Vercel nhận tin từ phím tắt rồi bỏ vào hộp `inbox/` (chỉ chạy trên bản Vercel)
- `firestore.rules` — dán vào Firebase Console › Firestore › Rules › Publish

## Đăng lên GitHub Pages
1. Tạo repo mới, upload toàn bộ file trong thư mục này (giữ thư mục `splash/`).
2. Settings › Pages › Source: *Deploy from a branch* › `main` / `(root)`.
3. Firebase Console › Authentication › Settings › Authorized domains: thêm `<tên-bạn>.github.io`.
4. Mở `https://<tên-bạn>.github.io/<tên-repo>/` trên điện thoại › Chia sẻ › Thêm vào MH chính.

Bản cài Android (APK): xem [android-app/README.md](android-app/README.md).

Dữ liệu đồng bộ qua Firebase, dùng chung với FinTrack khi đăng nhập cùng tài khoản.
