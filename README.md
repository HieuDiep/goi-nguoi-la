# Gọi Người Lạ

App trò chuyện với người lạ kiểu Litmatch: ghép ẩn danh trong vài phút, cả hai cùng Tim thì thành bạn và liên lạc tiếp, không thì thôi.

## Có gì
- **Tâm sự ẩn danh** (nhắn tin 3 phút), **Gọi ẩn danh** (thoại 7 phút), **Gọi video** (7 phút). Trước khi tim nhau, máy chủ chỉ gửi cho người kia avatar, tuổi, giới tính, vùng miền, khoảng cách và sở thích chung.
- **Bộ lọc** tuổi, giới tính, miền, khoảng cách; chỉ ghép khi cả hai đều hợp bộ lọc của nhau.
- **Bạn bè**: nhắn tin lưu lại, gọi thoại, gọi video, xem liên lạc (Zalo, Facebook, SĐT).
- **Phòng nói chuyện** tối đa 8 người, chủ phòng mời ra được.
- **Bảng tin** chữ, có tim và bình luận.
- **Avatar** tự ghép dáng, màu, mặt, không cần ảnh thật.
- Báo cáo, chặn, xóa tài khoản, chỉ nhận người từ 18 tuổi theo ngày sinh tự khai.

## Chạy trên máy
```
npm install
npm start
```
Mở http://localhost:3000 ở hai trình duyệt khác nhau (hoặc một cửa sổ thường và một cửa sổ ẩn danh), tạo hai tài khoản rồi bấm cùng một kiểu ghép. Dữ liệu nằm trong thư mục `data/`. Chạy test: `npm test`.

## Biến môi trường
| Tên | Dùng để |
| --- | --- |
| `DATABASE_URL` | Postgres. Bỏ trống thì dùng Postgres nhúng (PGlite) trong `data/`. **Bắt buộc khi chạy trên Render**, vì ổ đĩa gói free bị xóa mỗi lần khởi động lại. |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Máy chủ TURN. Thiếu thì một số mạng 4G hoặc mạng công ty không gọi được. |

## Đưa lên Render
1. Tạo cơ sở dữ liệu Postgres miễn phí ở https://neon.com, chép chuỗi kết nối.
2. Vào https://dashboard.render.com, chọn New, Blueprint, chọn repo này, dán chuỗi đó vào `DATABASE_URL`.
3. Mở link `https://....onrender.com` trên điện thoại. Gói free ngủ sau 15 phút không ai dùng, lần mở đầu chờ khoảng 1 phút.

## Mã nguồn
- `src/db.js` bảng và kết nối; `src/users.js` tài khoản, bạn bè, chặn; `src/api.js` REST; `src/live.js` ghép, gọi, phòng (trong bộ nhớ, nên chỉ chạy một máy chủ).
- `public/js/stage.js` màn hình ghép, gọi, phòng; `public/js/main.js` các tab; `public/js/net.js` API và WebRTC; `public/js/ui.js` thành phần dùng chung.

## Còn thiếu trước khi mở cho người lạ hoặc lên chợ ứng dụng
- Báo cáo mới chỉ lưu vào bảng `reports`, chưa có trang quản trị để xem và khóa tài khoản.
- Chưa lọc nội dung xấu tự động, chưa có trang điều khoản, quyền riêng tư, tiêu chuẩn an toàn trẻ em và liên hệ hỗ trợ.
- Chưa có lấy lại mật khẩu, chưa có thông báo đẩy khi app đang đóng.
- Cuộc gọi nối thẳng giữa hai máy, nên người rành kỹ thuật có thể thấy địa chỉ IP của bên kia.
- App Store: mục 1.2 của [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) nói app dùng chủ yếu để chat ngẫu nhiên hoặc ẩn danh không thuộc về App Store.
- CH Play: phải theo [Child Safety Standards](https://support.google.com/googleplay/android-developer/answer/14747720).
