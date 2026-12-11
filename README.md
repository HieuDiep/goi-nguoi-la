# App hẹn hò: gọi điện với người lạ

Bản chạy thử: web app gọi thoại (tuỳ chọn video) với người lạ ngẫu nhiên, kèm nhắn tin trong cuộc gọi và nút ❤️ Tim. Nếu cả hai cùng tim thì hiện thông tin liên lạc của nhau.

## Chạy
```
npm install
npm start
```
Mở http://localhost:3000 ở 2 tab (hoặc 2 máy cùng mạng LAN), bấm "Bắt đầu gọi" ở cả hai.

## Ghi chú
- Trình duyệt chỉ cho dùng micro trên `localhost` hoặc `https`. Muốn thử bằng điện thoại thì cần deploy lên https (Render, Railway, Fly.io...) hoặc dùng ngrok.
- Mặc định chỉ dùng STUN của Google. Một số mạng 4G/công ty chặn kết nối trực tiếp, khi đó cần TURN: đặt biến môi trường `TURN_URLS` (cách nhau bởi dấu phẩy), `TURN_USERNAME`, `TURN_CREDENTIAL` (vd. lấy từ tài khoản free của Metered: https://www.metered.ca/tools/openrelay/).
- Ghép cặp đang lưu trong bộ nhớ server, chưa có tài khoản/CSDL.

## Bộ lọc ghép cặp
- Mỗi người nhập tuổi (18+), giới tính, vùng miền; có thể chia sẻ vị trí (làm tròn ~1 km, người khác chỉ thấy khoảng cách).
- Bộ lọc "Muốn gặp": giới tính, khoảng tuổi, miền, bán kính km. Để trống = không lọc.
- Chỉ ghép khi **cả hai** đều hợp bộ lọc của nhau. Lọc theo km chỉ áp dụng khi cả hai đã chia sẻ vị trí.
- Thông tin và bộ lọc được nhớ trong trình duyệt (localStorage).

## Deploy lên Render (miễn phí)
1. Vào https://dashboard.render.com → New → Blueprint → chọn repo này (đã có `render.yaml`).
2. Điền TURN_URLS / TURN_USERNAME / TURN_CREDENTIAL nếu có (để trống vẫn chạy).
3. Render cấp link `https://....onrender.com`, mở trên 2 điện thoại để gọi.
Gói free sẽ "ngủ" sau 15 phút không ai dùng, lần mở đầu tiên chờ khoảng 1 phút.
