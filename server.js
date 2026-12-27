const path = require('path');
const { createApp } = require('./src/app');

const PORT = process.env.PORT || 3000;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl && process.env.RENDER) {
  console.warn('CẢNH BÁO: chưa có DATABASE_URL. Tài khoản và tin nhắn sẽ mất mỗi khi Render khởi động lại.');
}
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');

createApp({ databaseUrl, dataDir }).then(({ server }) => {
  server.listen(PORT, () => console.log('Đang chạy tại http://localhost:' + PORT));
}).catch((e) => { console.error('Không khởi động được:', e); process.exit(1); });
