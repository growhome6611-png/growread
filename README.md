# GrowRead V7.0.7 — Đọc và nghe sách

## Xuất một MP3 cho sách dài

Khi đã đủ âm thanh, vào đúng sách, nhà cung cấp và giọng đã dùng. Mở **Xuất file âm thanh** rồi chọn **Xuất một file MP3** hoặc **Xuất toàn bộ thành 1 MP3**. Số tệp WAV có thể ít hơn số đoạn văn vì một lượt tạo giọng có thể đọc nhiều đoạn. Bước xuất dùng âm thanh đã lưu trên máy, không gửi yêu cầu tạo giọng.

- Giữ ứng dụng ở phía trước. GrowRead sẽ yêu cầu giữ màn hình sáng nếu thiết bị cho phép. Để ngắt chủ động, chọn **Tạm dừng ghép** và đợi ứng dụng lưu xong tệp đang xử lý.
- Sau khi mở lại trên cùng máy và cùng trình duyệt, chọn **Tiếp tục xuất MP3**. Nếu ứng dụng bị đóng đột ngột, phần chưa kịp lưu sẽ được ghép lại từ WAV. Các bản ghép dở chỉ có trên máy đó. Không xóa dữ liệu trang web.
- Khi hoàn tất, GrowRead tải tệp xuống và lưu một bản trong **Sách nói** nếu đủ dung lượng. Có thể bấm **Tải lại MP3**. Với sách dài, cần chừa chỗ cho các phần tạm, bản MP3 hoàn chỉnh và tệp tải xuống.
- Âm thanh được xử lý trong trình duyệt bằng [LAME](https://lame.sourceforge.io/) qua [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) và dùng lamejs dự phòng. Ứng dụng đóng gói sẵn các thư viện khi build. Dữ liệu PCM được chuyển tối đa 4 giây mỗi lượt. Các phần MP3 64 kb/s được chốt ở ranh giới tệp WAV sau khoảng 3 phút âm thanh hoặc 32 tệp. Có thể có khoảng nghỉ rất ngắn giữa các phần. Khi lưu thành công, ứng dụng xóa phần tạm của bản ghép đó và giữ lại toàn bộ WAV gốc.
- Công cụ **Gộp audio** dành cho file chọn từ máy cũng dùng bộ mã hóa trên. Chức năng tiếp tục sau khi mở lại áp dụng cho sách đã lưu trong GrowRead. Với file ngoài cần giải mã toàn bộ, vẫn có giới hạn 100 MB và 256 MiB PCM cho từng file đầu vào.

Sau khi cài các gói và chạy `npm run build`, chạy `python tests/mp3_smoke.py` với Playwright, Chromium và ffprobe. Đặt `SECONDS_PER_SEGMENT=48` để thử 623 tệp nguồn tương ứng 663 đoạn, tổng cộng 8 giờ 50 phút 24 giây âm thanh mô phỏng. Không cần khóa API.

## Tăng tốc Google Cloud Text-to-Speech

Trong thẻ **Text-to-Speech**, chọn đúng giọng đã sử dụng. Chọn **Tiếp tục chuyển đổi** cho sách đang làm dở. Mỗi đoạn đã có WAV cùng giọng được dùng lại. Trước khi xác nhận, hãy xem số đoạn, ký tự còn lại và số lượt dự kiến.

- **Nhanh · 2 lượt song song** là chế độ mặc định. Ứng dụng ghép các đoạn liền nhau chưa có âm thanh trong cùng chương, tối đa 5.000 byte UTF-8 mỗi yêu cầu. Hai lượt có thể chạy đồng thời. Thời điểm gửi vẫn cách nhau ít nhất một giây.
- **Gom đoạn · tuần tự** dùng cùng cách chia và chỉ chạy một lượt mỗi lần. Có thể chọn khi mạng yếu hoặc thiết bị ít bộ nhớ.
- **Từng đoạn gốc** giữ cách gửi từng đoạn đọc cho phần chưa có âm thanh.

Chế độ được lưu cho thiết bị và áp dụng cả khi chuyển bằng hàng đợi. Khi tạm dừng hoặc chạm hạn mức, ứng dụng ngừng gửi lượt mới và chờ các lượt đang xử lý để lưu kết quả. Tệp WAV hoặc MP3 được ghép theo thứ tự văn bản. Nếu máy chủ yêu cầu chia nhỏ, số lượt thực tế có thể tăng. Các giới hạn của Gemini vẫn độc lập.

[Giới hạn Google Cloud Text-to-Speech](https://docs.cloud.google.com/text-to-speech/quotas)

## Tạo giọng Gemini cho tài liệu dài

1. Chọn **Mỗi file = một tệp audio** khi nhập Word, EPUB hoặc TXT. Sách đã có sẵn có thể dùng ngay.
2. Mở sách và chọn **Gemini**. Mục **Mỗi lượt Gemini** áp dụng cho cả thư viện trên thiết bị, kể cả các lượt tiếp tục và hàng đợi. Mặc định là 6.000 ký tự. Có thể chọn 4.000, 3.000 hoặc từng đoạn gốc.
3. Xem số lượt dự kiến, bấm **Tạo cả tệp** hoặc **Tạo toàn bộ sách** rồi giữ ứng dụng mở. Khi bị ngắt, chọn **Tiếp tục chuyển đổi**. Mở **Xuất file âm thanh** để tải một tệp MP3 hoặc WAV.
4. Âm thanh được lưu sau từng lượt. Hãy giữ nguyên trình duyệt, địa chỉ trang, mô hình, giọng và phong cách để dùng lại các phần đã có. Việc đổi độ dài lượt không xóa âm thanh. Các bản đọc dài được đánh dấu và phát theo nhóm đoạn.
5. Mỗi thao tác có thể gọi nhiều lượt Gemini. Số lượt hiển thị là ước tính theo văn bản còn thiếu. Hạn mức trên máy gồm cả lượt nghe thử và yêu cầu lỗi. Google áp dụng hạn mức thực tế của dự án. Nếu đã cấu hình riêng, kiểm tra hạn mức trong AI Studio trước khi thay đổi.

Khoảng chia gốc tiếp tục được dùng cho đánh dấu, bản dịch và Cloud TTS. Gemini ghép các đoạn liền nhau còn thiếu trong cùng một chương. Khóa WAV độc lập giữ số thứ tự cũ, khóa nhóm thêm hậu tố `|toN` với N là chỉ số kết thúc loại trừ. Ứng dụng đọc cả hai dạng và ghép đúng thứ tự khi xuất. Máy chủ truyền WAV dài theo luồng. Khi Gemini từ chối độ dài, ứng dụng chia nhỏ phần đó. Khi gặp lỗi 429 hoặc hết thời gian, ứng dụng dừng và giữ phần đã lưu.

Kiểm thử bằng `npm test` và `npm run build`. Chạy `python tests/longform_smoke.py` với Playwright và Chromium để kiểm thử DOCX, tiếp tục sau lỗi, hàng đợi và xuất MP3/WAV. Có thể đặt biến `CHROMIUM_PATH` nếu dùng trình duyệt đã cài sẵn. Các kiểm thử này sử dụng âm thanh giả lập.

## Hướng dẫn triển khai từ V6 và lịch sử cập nhật

Phiên bản 6.0.0 là bản nâng cấp trực tiếp V2. Giữ nguyên tên cơ sở dữ liệu IndexedDB và khóa cache âm thanh, nên cập nhật cùng origin sẽ giữ dữ liệu. Nếu đổi tên miền, dữ liệu cũ không tự chuyển; hãy đồng bộ từ bản có hỗ trợ Drive. V1/V2 chưa có Drive.

## 1. GitHub và Vercel

1. Tạo repository riêng `growread` (khuyến nghị Private) tại https://github.com/new. Không ghi vào repo eReader hoặc SiteCam.
2. Giải nén ZIP và tải toàn bộ **nội dung** thư mục, gồm `public`, `api`, `scripts`, `tests`, `package.json`, `vercel.json`, `.gitignore`, `.env.example`, `README.md`, lên nhánh `main`. Không tải tệp chứa khóa API.
3. Tại https://vercel.com/new chọn Import Git Repository, chọn `growread`. Framework Preset: Other; Root Directory: thư mục gốc; Install Command: `npm install`; Build Command: `npm run build`; Output Directory: `public` (đã ghi trong vercel.json). Deploy.
4. Mở URL Vercel trả về, kiểm tra sách mẫu, sau đó thêm vào màn hình chính (Chrome Android: menu > Cài đặt ứng dụng / Thêm vào màn hình chính; Safari iOS: Share > Add to Home Screen).
5. Mỗi lần cập nhật main, Vercel Git integration sẽ tạo deployment mới. Không đổi domain nếu muốn giữ IndexedDB trên thiết bị.

## 2. Gemini

Vào Cài đặt ứng dụng, nhập khóa Google AI Studio của bạn (https://aistudio.google.com/api-keys). Khóa chỉ nằm trong phiên trang, được gửi qua HTTPS tới server cùng đoạn văn bản cần xử lý rồi tới Google. Không lưu khóa vào Drive hoặc IndexedDB. Nếu dùng khóa máy chủ, đặt `GEMINI_API_KEY` và `APP_PASSWORD` trong Vercel > Settings > Environment Variables, rồi redeploy; ứng dụng yêu cầu mật khẩu trước khi dùng khóa chung. Không đưa bí mật vào GitHub. TTS giữ nguyên 2 mô hình V2. Phân tích/dịch mặc định `gemini-3.8-flash`, có thể thay model trong hộp Học ngoại ngữ. Tạo âm thanh và dịch có thể tính phí; kiểm tra hạn mức trong AI Studio. Đọc và nghe đoạn đã tải không gọi lại Gemini. Chỉ xử lý sách có quyền sử dụng.

## 3. Google Drive OAuth (V3/V4)

1. Google Cloud Console: tạo/chọn dự án, bật Google Drive API; cấu hình Google Auth Platform (consent screen), thêm email làm test user nếu ứng dụng ở Testing.
2. Tạo OAuth client loại **Web application**. Authorized JavaScript origins: nhập chính xác URL gốc của bản Vercel, ví dụ `https://<project>.vercel.app` (không có đường dẫn). Thêm origin khác nếu dùng domain riêng. Luồng token popup không cần redirect URI hay client secret.
3. Sao chép Client ID dạng `...apps.googleusercontent.com` vào GrowRead > Google Drive. Bấm Kết nối, cấp quyền dữ liệu ứng dụng `drive.appdata`. Client ID là định danh công khai; không nhập client secret. Token ngắn hạn chỉ giữ trong bộ nhớ, hết hạn thì kết nối lại.
4. Bấm Đồng bộ thư viện & âm thanh. Dữ liệu trong `appDataFolder`, không hiện như thư mục thông thường trên Drive. Chỉ cùng ứng dụng OAuth và cùng tài khoản mới khôi phục được. Thiết bị mới dùng cùng ID rồi đồng bộ.
5. V6 lưu văn bản đã trích xuất, mục lục, bản dịch, ghi chú, vị trí đọc/nghe, âm thanh WAV từng đoạn và Flashcard. Không sao lưu file Word/EPUB nguyên bản, thống kê hoặc cài đặt. Không chuyển đổi lại âm thanh đã có cùng khóa cache.

**Giới hạn đồng bộ:** thủ công, không phải realtime; mỗi sách chọn phiên bản có `updatedAt` mới hơn (thời gian thiết bị), có thể mất chỉnh sửa đồng thời trên hai máy. Hãy đồng bộ trước và sau khi đổi thiết bị, tránh chỉnh sửa cùng sách cùng lúc. Xóa sách cục bộ không xóa bản sao Drive; sách có thể xuất hiện lại khi đồng bộ. Flashcard xóa được đánh dấu tombstone để tránh phục hồi, nhưng sách/ghi chú chưa có tombstone. Không có mã hóa đầu cuối ngoài bảo mật của Drive. Đồng bộ âm thanh có thể tốn dung lượng và dữ liệu mạng; nếu token hết hạn hãy kết nối lại và tiếp tục. Không xóa bản gốc khỏi thiết bị chỉ vì đã bấm đồng bộ; kiểm tra phục hồi trước.

## 4. Song ngữ và Flashcard (V5/V6)

Mở sách, chọn chương, bấm Trung/EN → Việt để dịch các đoạn chưa dịch. Nút Song ngữ bật/tắt bản dịch. Dịch lưu theo đoạn TTS và không sửa văn bản gốc. Bản dịch AI có thể sai; kiểm tra câu quan trọng. Giọng đọc hiện đọc **nguyên văn**, không đọc bản dịch. Chọn từ/câu trong sách hoặc nhập trực tiếp ở Tra từ / phân tích. Kết quả tra từ, ngữ pháp và nghĩa có thể lưu vào Flashcard; ôn ở thư viện. Học lại sau 10 phút; đã nhớ theo các khoảng 1, 3, 7, 14, 30 ngày. Đồng bộ thẻ theo ID và timestamp.

## 5. Kiểm thử và phạm vi

`npm test` chạy kiểm thử Node; `npm install && npm run build` chuẩn bị thư viện MP3; `npm start` mở local tại http://localhost:3000. Bản này có 14 kiểm thử đơn vị/mô phỏng, không thay thế kiểm thử trên điện thoại, Gemini thật, Google OAuth thật hoặc Vercel. File Word cũ `.doc`, EPUB DRM, sách ảnh scan và bố cục phức tạp không hỗ trợ đầy đủ. Hẹn giờ khi khóa màn hình phụ thuộc hệ điều hành. Chỉ hỗ trợ xuất MP3/WAV theo chương khi đã tạo đầy đủ âm thanh.

Tài liệu OAuth: https://developers.google.com/identity/oauth2/web/guides/use-token-model
Tài liệu Drive: https://developers.google.com/workspace/drive/api/guides/appdata


## GrowRead V7.0

- Library collections group existing documents without altering book IDs or cached audio keys. Archive is reversible.
- Conversion queue is local to each device; jobs resume missing chunks, pause on API errors, and can export a chapter MP3 from cached WAVs without another Gemini request.
- In Drive settings reconnect the same account/client ID, then confirm one manual sync to bind the account. Optional automatic backup uploads finished chunks while the app is open, and reconciles library revisions when idle. Wi-Fi-only skips automatic transfers if the browser cannot identify the connection type. No background conversion or silent OAuth refresh is guaranteed.
- Optional visible exports use the additional `drive.file` scope. Originals imported before V7 cannot be reconstructed; reimport only if necessary. Visible originals/MP3 are independent files; private appDataFolder audio remains the source for cross-device playback. Archive preserves data and does not delete visible exports.
- Tests run before the Vercel build. Live OAuth and Gemini require testing by the account owner.


### V7.0.1: visible Drive folders
Connect with `drive.file` and the visible-file option enabled to create GrowRead / 01. Tài liệu gốc / 02. Sách nói / 03. Ghi chú / 04. Sao lưu. The stable root key from V7.0 is reused. Visible files are identified by app-owned keys and content SHA-256; changes update the existing file and move it into the selected section, rather than creating a new copy. Old duplicate files are not deleted. A library JSON and a notes TXT are updated on full sync; WAV chunks remain in private appDataFolder. Source files imported before V7.0 are not reconstructable. The folder link is shown after the current account is verified. Automatic source/MP3 uploads require both toggles, a bound account and allowed network. No OAuth tokens or API keys are exported.


### V7.0.2: quota-aware TTS
New imports choose 420 / 800 (default) / 1500 / 3000 UTF-16 characters per request; each chapter stores its immutable length, and nonlegacy WAV keys carry a length suffix. Existing books retain exact V1 chunk boundaries and cached audio, marks and positions. Long modes are experimental: server returns gzip WAV if raw output exceeds 4.3 MB; if too large or a server timeout occurs, a user-triggered resume splits that logical chunk into 800-character pieces, storing partial WAVs locally before joining. Per-model TTS request attempts are counted from V7.0.2 in the Pacific calendar day; free default matches user's displayed 3 RPM and 10 RPD, custom limits are user-entered. Browser Web Locks serialize reservations when supported. These are local estimates, not authoritative project quotas, and other devices/apps may use quota. 429 blocks until daily reset if detected, otherwise honors retry delay or conservative 60 seconds. No automatic retry, quota evasion, billing activation, or credentials change. Check live API behavior on the user's device.


### V7.0.3: Google Cloud Text-to-Speech
Optional Google Cloud TTS engine with separate local API key, live voice list for Vietnamese, English (US/UK), Mandarin, and separate cached profiles. Existing Gemini audio and jobs remain compatible; jobs never switch providers automatically. Cloud synthesis requests use the synchronous REST endpoint with an API key header, LINEAR16 WAV at 24 kHz, maximum 5,000 UTF-8 bytes. Long chunks split into locally cached subparts when necessary. Cloud voice/key acceptance must be verified using the user's own project; Google Cloud may require an authorized credential other than an API key for some methods or configurations. Enable Cloud Text-to-Speech API and billing, restrict key to that API, review pricing and quotas. No billing activation or paid requests performed during development. Cloud statistics are local estimates, not billing records. Gemini study features keep using Gemini credentials. Key is never in a book, queue, or Drive backup.


### V7.0.4: separate audiobook tabs
Reader now has Reading, Gemini, and Google Cloud Text-to-Speech tabs. Each provider selects its own profile, cached progress, conversion job, and listening position. The existing cache keys and legacy conversion property are preserved. Audiobook library and final MP3 list filter by provider; all saved cached voice profiles are discoverable. New exports include provider and voice in filenames; existing files are not renamed automatically. Settings changes explicitly save the chosen provider profile. No automatic provider switching during API requests. Long titles wrap on mobile.
