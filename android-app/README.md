# MoneyNote VN – bản cài Android (APK)

Thư mục này đóng gói web app MoneyNote VN (ở thư mục gốc repo) thành ứng dụng Android bằng [Capacitor](https://capacitorjs.com).
Toàn bộ giao diện được nhúng sẵn trong APK, dữ liệu vẫn đồng bộ qua Firebase như bản web (đăng nhập cùng tài khoản).

## Lấy file APK

APK được GitHub Actions tự build (workflow **Build APK Android**):

- Mỗi lần cập nhật nhánh `main`: APK mới được đăng ở mục **Releases** của repo → mở bản mới nhất → tải `MoneyNote-VN.apk`.
- Muốn build ngay: tab **Actions** → *Build APK Android* → **Run workflow** → khi chạy xong, kéo xuống mục *Artifacts* để tải (file .zip, giải nén ra .apk).

## Cài lên điện thoại

1. Mở link tải APK bằng Chrome trên điện thoại (hoặc chép file .apk vào máy qua Zalo/Drive/cáp).
2. Bấm vào file vừa tải. Lần đầu Android sẽ hỏi quyền **"Cài ứng dụng không rõ nguồn gốc"** → *Cài đặt* → bật **Cho phép từ nguồn này** cho Chrome (hoặc ứng dụng Files/Zalo bạn dùng để mở file) → quay lại.
3. Bấm **Cài đặt**. Nếu Google Play Protect cảnh báo "ứng dụng chưa xác minh" → *Chi tiết khác* → **Vẫn cài đặt**.
4. Mở **MoneyNote VN** ngoài màn hình chính và đăng nhập như bản web.

Cập nhật: tải APK bản mới và cài đè lên, dữ liệu giữ nguyên. Nếu báo *"Ứng dụng chưa được cài đặt / xung đột gói"* thì bản cũ được ký bằng khoá khác (bản debug) → gỡ bản cũ rồi cài lại (dữ liệu đã đồng bộ Firebase không mất).

## Khoá ký (để cài đè cập nhật được)

Repo đang công khai nên khoá ký **không** lưu trong repo mà lưu ở *Settings → Secrets and variables → Actions*:

| Secret | Nội dung |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | file `.jks` mã hoá base64 (`base64 -w0 release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | mật khẩu keystore |
| `ANDROID_KEY_ALIAS` | alias của khoá |
| `ANDROID_KEY_PASSWORD` | mật khẩu khoá |

Có đủ secret → build bản release đã ký cố định. Chưa có → build bản debug (mỗi lần build khoá khác nhau). Giữ bản sao file `.jks` và mật khẩu ở nơi an toàn: mất khoá thì các bản sau phải gỡ app cũ mới cài được.

## Khác biệt so với bản web

- `scripts/apk-shim.js` được chèn vào các trang HTML trong APK: nút *Xuất CSV*, *Sao lưu JSON*, *Chia sẻ báo cáo* sẽ mở bảng chia sẻ của Android (lưu vào Drive, Tải xuống, gửi Zalo...) vì WebView không tải file trực tiếp được.
- Service worker được thay bằng bản rỗng (file đã nằm sẵn trong máy, không cần cache). Muốn cập nhật giao diện thì cài APK mới.

## Tính năng riêng của bản Android

Phần native nằm ở `android/app/src/main/java/vn/moneynote/app/`, phần giao diện ở `scripts/apk-native.js` (chỉ nạp trong APK, bản web/desktop không đổi). Bật/tắt ở **Cài đặt › Dữ liệu › Tính năng bản Android**.

| Tính năng | Cách hoạt động |
|---|---|
| Tự ghi giao dịch từ thông báo | `BankNotificationListener` đọc thông báo biến động số dư của app ngân hàng, ví điện tử, Gmail/Outlook (bỏ qua OTP, khuyến mãi, app chat). Giao dịch chờ trong máy; mở app sẽ hiện từng khoản trong ô chat để bấm **Lưu** (gợi ý danh mục, tài khoản, cảnh báo trùng). Cần cấp quyền *Truy cập thông báo*; Android 13+ với app cài ngoài CH Play phải bật *Cho phép cài đặt bị hạn chế* trong Thông tin ứng dụng trước. |
| Nhắc lịch | Hạn thẻ tín dụng, hạn trả nợ (tuỳ chọn cả khoản định kỳ), nhắc việc trong chat: nhắc 8:00 trước N ngày và đúng ngày. Dùng AlarmManager nên chạy cả khi app đóng, tự đặt lại sau khi khởi động máy. Cảnh báo ngân sách khi đạt 85% / 100%. |
| Widget | **Nhập nhanh**: bàn phím có máy tính (+ − × ÷ =), tab Khoản chi / Khoản thu / Vay-Nợ, 4 danh mục hay dùng, chọn tài khoản/thẻ, Lưu ngay trên màn hình chính (khoản được ghi vào sổ khi app mở). **Số dư**: số dư, chi hôm nay/tháng, hạn gần nhất. |
| Lối tắt | Nhấn giữ biểu tượng app: Thêm chi, Thêm thu, Chụp hoá đơn. |
| Chụp hoá đơn | Chụp/chọn ảnh → ML Kit đọc chữ ngay trên máy → điền số tiền (ưu tiên dòng "Tổng thanh toán"), tên cửa hàng, ngày → ảnh đính kèm giao dịch (lưu trong máy, tx có `receipt:1`). |
| Sao lưu | Tự lưu JSON mỗi ngày vào *Tải xuống/MoneyNote* (giữ 14 bản), nút gửi lên Google Drive qua bảng chia sẻ. |

## Build trên máy tính (tuỳ chọn)

Cần Node 24+, JDK 21, Android SDK (Android Studio).

```bash
cd android-app
npm ci
npm run sync                 # chép web app vào android/
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```
