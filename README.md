# ChatWeb — chạy cục bộ

Web desktop: React/Vite, Express REST API, Socket.IO, MongoDB/Mongoose. Không seed dữ liệu. Đăng ký tài khoản trong ứng dụng để bắt đầu. AI và lưu trữ R2 chưa triển khai.

## Khởi động

1. Cài Node.js 22 và MongoDB Server hoặc Docker Desktop.
2. Tại thư mục `Code`: `npm run install:all`.
3. Copy `server/.env.example` sang `server/.env`; điền JWT_SECRET ngẫu nhiên dài ít nhất 32 ký tự. Lệnh tạo giá trị: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Không commit file `.env`.
4. MongoDB trên Windows: `npm run db:start`. Nếu dùng Docker: `docker compose up -d`. Hai cách đều dùng cổng 27018; chỉ chọn một cách.
5. Khởi tạo replica set một lần: `npm run db:init`. Models và indexes được tạo khi server kết nối.
6. Terminal thứ nhất: `npm run dev:server`.
7. Terminal thứ hai: `npm run dev:client`.
8. Mở `http://localhost:5173`. API health: `http://localhost:5000/api/health`.

Trong phiên triển khai hiện tại đã tạo file `.env` cục bộ với JWT secret ngẫu nhiên và URI MongoDB cục bộ. Nếu máy có MongoDB cổng 27017, cấu hình này không sử dụng hoặc thay đổi instance đó.

## Chức năng và dữ liệu

- Đăng ký bằng số điện thoại/email, đăng nhập bằng số điện thoại/mật khẩu. Mật khẩu băm bcrypt; JWT access token trong bộ nhớ React; refresh token HttpOnly được lưu hash trong sessions và xoay khi refresh.
- Hồ sơ, ảnh đại diện, tìm người, lời mời và bạn bè.
- Chat chính/Người lạ theo friendship; trả lời không tự kết bạn.
- Hội thoại riêng, nhóm, trưởng nhóm theo từng membership, đề xuất và duyệt thành viên, chuyển quyền, rời nhóm.
- Tin nhắn và lịch sử, reply, forward, recall, pin/unpin, tìm kiếm text, mốc đọc và unread.
- Socket.IO xác thực JWT, đồng bộ tin qua phòng người dùng; kiểm tra quyền khi đọc/gửi và tham gia room.
- Upload tệp tối đa 20 MB, avatar JPG/PNG/WebP tối đa 5 MB. File nằm trong `server/uploads`, metadata trong MongoDB. Thư mục upload không public; mọi lần tải qua API xác thực và kiểm tra quyền.
- Thông báo trong trang và Browser Notifications khi người dùng cho phép.

Collections dùng tiếng Anh dạng số nhiều; thuộc tính camelCase, ID MongoDB `_id`/`ObjectId`; timestamps `createdAt`, `updatedAt`. Models và routes nằm trong `server/src/features` theo chức năng. Các điều kiện nghiệp vụ được kiểm tra ở API; MongoDB không tự thực thi khóa ngoại.

## Kiểm tra

`npm run build`: build frontend. `npm --prefix client run lint`: lint frontend.

`npm test`: kiểm tra REST API trên MongoDB replica set cổng 27018. Mỗi lần tạo database riêng `chatweb_test_<timestamp>` và xóa chính database test đó khi xong; không seed hoặc xóa database ChatWeb. Các luồng gồm đăng nhập JWT, quan hệ bạn bè/Người lạ, quyền đọc/gửi, chống trùng tin, thu hồi, duyệt nhóm và truy cập tệp.

## REST resources

| Resource | Methods |
|---|---|
| `/api/auth/registrations` | POST |
| `/api/auth/sessions` | POST |
| `/api/auth/tokens` | POST (refresh token) |
| `/api/auth/sessions/current` | DELETE |
| `/api/users/me` | GET, PATCH |
| `/api/users` | GET `?q=` |
| `/api/users/me/avatar` | POST multipart |
| `/api/conversations` | GET, POST |
| `/api/conversations/:id` | GET, PATCH |
| `/api/conversations/:id/messages` | GET `?before=`, `?around=`, `?q=`; POST |
| `/api/conversations/:id/read-position` | PUT |
| `/api/conversations/:id/pins` | GET |
| `/api/conversations/:id/members` | GET |
| `/api/conversations/:id/members/me` | DELETE |
| `/api/conversations/:id/owner` | PUT |
| `/api/conversations/:id/join-requests` | GET, POST |
| `/api/join-requests/:id` | PATCH |
| `/api/friendships` | GET, POST |
| `/api/friendships/:id` | PATCH |
| `/api/messages/:id` | GET, PATCH (recall) |
| `/api/messages/:id/pin` | PUT, DELETE |
| `/api/messages/:id/forwards` | POST |
| `/api/attachments` | POST multipart `?conversationId=` |
| `/api/attachments/:id/content` | GET |
| `/api/messages/:id/attachments` | GET |
| `/api/conversations/:id/attachments` | GET |
| `/api/conversations/:id/avatar` | GET, POST multipart |

API thành công trả JSON hoặc 204 khi không có nội dung; tạo resource trả 201. Lỗi trả `{message}` và status 401/403/404/409/422/500 phù hợp. Mọi resource dữ liệu cần Authorization Bearer JWT, trừ đăng ký/đăng nhập/refresh và health.

## Cập nhật UC01 đến UC14

Đăng ký mới bắt buộc xác minh email: nhập email → nhận OTP → xác nhận → nhập tên, số điện thoại, mật khẩu và xác nhận mật khẩu. Không tạo user hoạt động trước bước cuối. OTP có 6 chữ số, hạn 5 phút, tối đa 5 lần thử; gửi lại sau 60 giây, tối đa 5 lần/giờ/email và thêm giới hạn theo IP. Token đăng ký có hạn 15 phút, một lần dùng. SMTP lỗi hoặc chưa cấu hình sẽ báo lỗi, không trả mã OTP hoặc giả lập thành công.

Điền trong `server/.env` theo `server/.env.example`:

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`: SMTP gửi email thật. Cổng 465 dùng TLS, cổng khác yêu cầu STARTTLS.
- `OTP_SECRET`: secret HMAC độc lập tùy chọn; để trống thì dùng JWT_SECRET.
- `GOOGLE_CLIENT_ID`: OAuth Web Client ID. Cho phép JavaScript origin `http://localhost:5173` trong cấu hình Google. Không đưa SMTP password/JWT secret vào frontend.

Google dùng Google Identity Services và `google-auth-library` tại backend, kiểm tra token và nonce. Người mới hoàn tất tên/SĐT; email ngoài Gmail/Workspace cần OTP email thêm. Không tự hợp nhất tài khoản trùng email: đăng nhập tài khoản cũ rồi liên kết Google trong Hồ sơ → Tài khoản & Đăng xuất. Tài khoản có trước cập nhật không bị xóa.

Tên 2–50 ký tự. Avatar tối đa 5MB được Sharp giải mã và chuyển WebP; không nhận file chỉ đổi đuôi. Số điện thoại chuẩn hóa +84, email lowercase/trim. Mật khẩu tối thiểu 8 ký tự, có chữ hoa, thường, số, ký tự đặc biệt, không khoảng trắng, tối đa 72 byte UTF-8.

Không có trang Danh bạ riêng. Icon người kèm dấu cộng cạnh Tạo nhóm mở popup tra chính xác số điện thoại: tên, số điện thoại, avatar, Kết bạn/Nhắn tin. Tab Bạn bè, Đã nhận, Đã gửi nằm trong cùng popup. Các chuyển trạng thái lời mời được cập nhật nguyên tử.

Endpoint mới:

- `POST /api/auth/email-verifications`
- `POST /api/auth/email-verifications/:id/confirmations`
- `GET /api/auth/google-configuration`
- `POST /api/auth/google-sessions`
- `POST /api/auth/google-registrations`
- `POST /api/auth/google-identities` (cần đăng nhập)
- `GET /api/users/phone-lookup?phone=...` (cần đăng nhập)

Thêm `email_verifications` và `oauth_identities`, tổng 11 collections. `users.emailVerifiedAt` ghi nhận xác minh; `passwordHash` có thể rỗng với Google-only. Nhà cung cấp được tiêm thay thế chỉ trong test; production dùng SMTP và Google thật. `npm test` chạy kiểm tra UC01–UC14 và hồi quy chat/realtime trên database riêng rồi dọn dữ liệu test. Chưa xác nhận gửi email ngoài hoặc đăng nhập Google thực tế nếu chưa điền cấu hình.

## Cập nhật UC15 đến UC19

- **UC15 – Mở hội thoại riêng:** từ popup tìm số điện thoại hoặc danh sách bạn bè, bấm Nhắn tin. Mỗi cặp người dùng chỉ có một hội thoại riêng, kể cả khi cả hai mở cùng lúc; chỉ hai thành viên được truy cập. Không mở chat với chính mình.
- **UC16 – Danh sách hội thoại:** hiển thị avatar, tên, tin cuối (bao gồm tệp/tin đã thu hồi), thời gian và số chưa đọc. Hội thoại có tin mới được đưa lên trước; dòng chưa đọc có chữ đậm và nền nổi bật. Đồng bộ qua Socket.IO, tải lại sau khi kết nối trở lại.
- **UC17 – Người lạ:** hội thoại riêng với người chưa kết bạn luôn ở Người lạ dù đã trả lời. Chỉ sau khi chấp nhận kết bạn mới chuyển sang Chat chính ở cả hai tài khoản. Nhóm nằm trong Chat chính.
- **UC18 – Tìm hội thoại:** tìm theo tên người hoặc tên nhóm, không phân biệt hoa/thường và dấu tiếng Việt; kết hợp được với mục Người lạ/Chat chính và bộ lọc chưa đọc. Tối đa 100 ký tự, tìm chuỗi thông thường, không thực thi biểu thức chính quy.
- **UC19 – Chỉ chưa đọc:** chỉ hiển thị hội thoại còn tin từ người khác chưa đọc. Mở hội thoại khi trang đang hiển thị cập nhật mốc đọc theo tin đã tải; không đánh dấu trước những tin mới chưa tải. Mốc đọc chỉ tăng và được đồng bộ giữa các phiên của cùng tài khoản.

Hợp đồng API (đều cần JWT):

| Endpoint | Đầu vào và kết quả |
|---|---|
| `POST /api/conversations` | `{ "type": "direct", "userId": "<recipientId>" }`; 201 khi mới tạo, 200 khi đã có |
| `GET /api/conversations` | Query tùy chọn `folder=all\|main\|strangers` (mặc định all), `unreadOnly=true\|false` (mặc định false), `q=<tên>`; chỉ trả hội thoại đang tham gia |
| `GET /api/conversations/:id` | Chi tiết gồm thành viên, `otherUser`, `stranger`, `unreadCount`, `lastReadSeq`; người ngoài nhận 403 |
| `PUT /api/conversations/:id/read-position` | `{ "lastReadSeq": 12 }`; số nguyên từ 0 đến số thứ tự tin cuối, thành công 204 |

Giao diện tìm/lọc ngay trên danh sách đã được API kiểm tra quyền; API cũng hỗ trợ cùng bộ lọc cho client khác. `conversation.updated` đồng bộ hội thoại mới; `friendship.updated` chuyển phân loại; `conversation.read` cập nhật số chưa đọc.

Kiểm tra riêng: `npm --prefix server run test:conversations`. Bộ kiểm tra dùng database `chatweb_conversations_test_<timestamp>`, tự dọn sau khi chạy; kiểm tra mở chat đồng thời, quyền truy cập, tìm không dấu, bộ lọc kết hợp, kết bạn chuyển mục và mốc đọc không vượt tin đã tải. `npm test` chạy thêm UC01–UC14 và hồi quy chat/tệp/realtime. Không thêm dữ liệu mẫu vào database sử dụng thật.
