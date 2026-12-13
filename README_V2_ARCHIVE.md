# GrowRead V2 — Đọc sách & sách nói AI

## Nâng cấp V2 (13/12/2026)

- Giữ nguyên dữ liệu IndexedDB `growread-v1`, cache âm thanh và cách chia đoạn V1. Nâng cấp tại cùng origin sẽ tiếp tục sử dụng sách đã lưu; đổi domain hoặc thiết bị không tự chuyển dữ liệu.
- Tô sáng đoạn đang phát, tự cuộn theo đoạn nếu bật tùy chọn; bấm đoạn văn để chọn vị trí ghi chú/đánh dấu. Không căn thời gian từng từ.
- Đánh dấu đoạn, tạo/sửa/xóa ghi chú, mở lại đoạn đã lưu.
- Hẹn giờ 15/30/60 phút hoặc hết chương; thời điểm dừng có thể bị trễ khi hệ điều hành đình chỉ PWA.
- Thống kê đọc/nghe hôm nay, 7 ngày, 30 ngày (ước tính thời gian hoạt động; không tính đọc khi không tương tác quá 2 phút; hệ điều hành có thể giới hạn khi chạy nền).
- Xuất WAV hoặc MP3 chương; MP3 64 kbps xử lý trong Web Worker trên thiết bị, dùng lamejs 1.2.1, không gọi Gemini. Bộ mã hóa được đóng vào thư mục public/vendor lúc build. Mã nguồn thư viện: https://github.com/zhuker/lamejs/tree/1.2.1 (npm: https://www.npmjs.com/package/lamejs/v/1.2.1, LGPL-3.0).
- Tích hợp Media Session ở trình duyệt hỗ trợ; khả năng phát khi khóa màn hình tùy thiết bị và hệ điều hành.

### Cài đặt và triển khai V2

Giải nén, đưa nội dung bên trong thư mục GrowReadV2 lên root repository GitHub (giữ nguyên project Vercel nếu đã triển khai V1). Vercel dùng framework Other, Install Command `npm install`, Build Command `npm run build`, Output Directory `public` (đã cấu hình trong vercel.json). Chạy local: `npm install`, `npm run build`, `npm start`. Mở URL máy chủ, nhập API key trong Cài đặt hoặc dùng biến môi trường máy chủ như V1. API key không đưa vào GitHub. Không cần đổi database.

### Tình trạng kiểm thử

9 kiểm thử Node.js: chia đoạn, WAV, payload API, ánh xạ tô sáng, thống kê, hẹn giờ, PCM và luồng MP3 với encoder giả lập. Môi trường tạo mã không kết nối được npm registry và trình duyệt bị chặn điều hướng, nên chưa chạy thử encoder MP3 thật, giao diện toàn trình hay Gemini thật. Khi triển khai, kiểm tra bằng sách mẫu, tạo một đoạn, xuất WAV/MP3 và kiểm tra ghi chú/hẹn giờ trên điện thoại. Chưa có đồng bộ Drive, đọc song ngữ hoặc đồng bộ giữa thiết bị.

---

## Hướng dẫn nền tảng V1 (tham khảo, dùng thiết lập build V2 ở trên)
# GrowRead 1.0 — Đọc sách và sách nói Gemini

Ứng dụng web/PWA tiếng Việt, ưu tiên điện thoại. Không yêu cầu cài thư viện npm để chạy. Node.js 20+.

## 1. Chạy thử trên máy tính

```bash
npm start
```
Mở http://localhost:3000. Không mở index.html trực tiếp vì app cần máy chủ, HTTPS (hoặc localhost) và IndexedDB.

## 2. Đưa lên GitHub và Vercel

1. Giải nén ZIP, tạo repository GitHub mới (khuyến nghị private). Tải toàn bộ **nội dung bên trong thư mục GrowRead** lên thư mục gốc repo, gồm `public`, `api`, `package.json`, `vercel.json` và các tệp còn lại.
2. Vercel → Add New → Project → Import Git Repository → chọn repo vừa tạo. Framework Preset: Other; Root Directory: thư mục gốc repo; Output Directory: `public` (đã khai báo trong vercel.json); không cần build command.
3. Chọn Deploy. Sau khi có địa chỉ HTTPS, mở trên Chrome Android hoặc Safari iPhone. Menu → Thêm vào màn hình chính / Install app.
4. Trong ứng dụng, Cài đặt → nhập Gemini API key từ https://aistudio.google.com/api-keys → chọn mô hình và giọng → Nghe thử → Lưu. API key nhập trong ứng dụng không được ghi vào localStorage hoặc IndexedDB, phải nhập lại sau khi tải lại trang. Key được gửi qua HTTPS đến endpoint máy chủ và dùng để gọi Google; không nhúng key vào mã nguồn. Chỉ dùng trên trang triển khai mà bạn tin tưởng.

### Tùy chọn: dùng key máy chủ cho mục đích cá nhân

Vercel → Settings → Environment Variables → thêm cả `GEMINI_API_KEY` và `APP_PASSWORD` (mật khẩu dài, ngẫu nhiên). Redeploy. Người dùng nhập mật khẩu trong cài đặt thay vì key. Endpoint không dùng key máy chủ nếu thiếu mật khẩu. Không chia sẻ mật khẩu hoặc khóa. Bản 1.0 không có tài khoản, giới hạn tần suất riêng, hoặc quản trị nhiều người; không khuyến nghị dùng key chung trên ứng dụng công cộng. Đặt giới hạn chi phí/hạn mức ở Google.

## 3. Cách dùng

- Thêm sách DOCX, EPUB không DRM hoặc TXT. DOC cũ cần chuyển sang DOCX. Tối đa 80 MB/tệp. Trình đọc trích nội dung chữ, không tái tạo nguyên bố cục Word, hình ảnh, công thức, chú thích hay bảng biểu phức tạp. EPUB lấy thứ tự spine; Word tách theo Heading 1/2 và một số tiêu đề chương.
- Chọn sách → Đọc sách, chọn mục lục, cỡ chữ và chế độ tối. Tự lưu vị trí đọc và nghe trên thiết bị.
- Chọn Sách nói → Tạo sách nói chương hoặc Tạo toàn bộ sách. Chia văn bản thành đoạn tối đa 420 ký tự, tuần tự gọi Gemini. Giữ trang mở trong quá trình tạo. Có thể dừng sau đoạn hiện tại; khi tạo tiếp, đoạn đã lưu không bị gọi lại nếu cùng mô hình, giọng và phong cách.
- Chọn đoạn để nghe; nếu thiếu âm thanh sẽ hỏi trước khi tạo. Khi đã có âm thanh chương kế, trình phát thử tự chuyển tiếp; tùy chính sách autoplay của trình duyệt, có thể cần chạm Nghe. Tốc độ 0,75–2x, tua ±15s.
- Xuất WAV chương khi đã tạo đủ các đoạn; WAV khá lớn, bản này chưa nén MP3. Sách và audio lưu trên thiết bị, không đồng bộ Drive. Trình duyệt có thể xóa cache/dữ liệu khi thiếu dung lượng; nên xuất tệp WAV để giữ bản sao.
- Offline: sau khi app đã được mở và service worker cài đặt thành công, có thể đọc/nghe nội dung đã lưu mà không cần mạng; tạo mới cần Internet. Không đảm bảo phát hoặc xử lý liên tục khi khóa màn hình hoặc đóng app.

## 4. Gemini API

Mô hình: `gemini-3.8-flash-lite-tts` mặc định hoặc `gemini-3.8-flash-tts`. Dùng REST Interactions API `https://generativelanguage.googleapis.com/v1beta/interactions`, transcript riêng với metadata phong cách; yêu cầu `store:false`. Tham khảo https://ai.google.dev/gemini-api/docs/speech-generation. Mô hình và hạn mức phụ thuộc tài khoản. API có thể phát sinh chi phí; chia đoạn nhỏ có thể tạo nhiều yêu cầu. Chỉ chuyển đổi nội dung có quyền sử dụng; nội dung từng đoạn được gửi Google. Không gửi tài liệu mật nếu chưa được phép. Không có kiểm chứng tự động giọng đọc đã phát âm đủ 100% từng chữ.

## 5. Kiểm thử

`npm test` chạy 4 bài kiểm thử: chia đoạn đa ngôn ngữ không mất ký tự, ghép WAV PCM, cấu trúc payload API, trích WAV và lỗi thiếu âm thanh. `tests/browser_smoke.py` là kiểm thử giao diện tùy chọn cần Python Playwright và Chromium. Môi trường tạo bản này đã chặn truy cập localhost trên Chromium; chưa xác thực toàn bộ giao diện, Vercel production, hoặc gọi Gemini bằng API key thật.
