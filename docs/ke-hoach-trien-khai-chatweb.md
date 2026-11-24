# Kế hoạch triển khai ChatWeb

## Phạm vi

Ứng dụng web desktop chạy cục bộ từ đầu đến cuối bằng React/Vite, Express, Socket.IO và MongoDB. Hoàn thiện tài khoản, bạn bè, Người lạ, chat riêng, nhóm, tin nhắn, ảnh/tệp, tìm kiếm, chưa đọc và thông báo. Chưa triển khai AI, Cloudflare R2 hoặc deploy.

Không đưa tài khoản hay hội thoại giả vào sản phẩm. Dữ liệu được tạo từ thao tác đăng ký và sử dụng thật. Các bản HTML trong `docs/giaodien` là nguồn tham chiếu giao diện, không dùng JavaScript mô phỏng của chúng làm logic sản phẩm.

## Mốc 1 — Cơ sở dữ liệu và hợp đồng API

- Chạy MongoDB cục bộ bằng Docker Compose ở chế độ replica set một node để dùng transaction; thêm `.env.example` và hướng dẫn khởi động. Dùng MongoDB làm nguồn dữ liệu chính; Mongoose để khai báo schema, validation và indexes.
- Tạo Mongoose models và indexes cho `users`, `sessions`, `friendships`, `conversations`, `conversation_members`, `group_join_requests`, `messages`, `attachments`, `message_pins` theo ERD.
- Chốt endpoint, mã lỗi, payload và sự kiện Socket.IO trước khi nối frontend.
- Tạo indexes khi khởi động. Không seed dữ liệu giả; dùng tài khoản đăng ký thật để kiểm tra.
- Điều kiện xong: kết nối MongoDB thành công, tạo indexes không lỗi, API `/health` báo trạng thái.

## Mốc 2 — Nền backend và danh tính

- Tạo API bằng Node.js + Express; middleware lỗi, validation đầu vào và cấu hình CORS.
- Đăng ký/đăng nhập: băm và đối chiếu mật khẩu bằng `bcryptjs`; cấp JWT access token ngắn hạn bằng `jsonwebtoken`. Refresh token ngẫu nhiên được lưu hash trong `sessions` và gửi bằng cookie `HttpOnly`; endpoint refresh cấp access token mới, đăng xuất thu hồi phiên.
- Thay middleware hiện tại đang chấp nhận `x-user-id`, token giả và anonymous bằng middleware kiểm tra JWT thật. Socket.IO cũng xác thực bằng access token trước khi cho join room.
- API đăng ký (số điện thoại + email + mật khẩu), đăng nhập bằng số điện thoại + mật khẩu, đăng xuất, xem/sửa hồ sơ và tìm người. Dùng `multer` cho ảnh đại diện cục bộ theo cơ chế tệp ở mốc 4.
- Điều kiện xong: hai tài khoản thật đăng nhập độc lập; sai mật khẩu hoặc thiếu phiên bị từ chối; không trả mật khẩu/hash qua API.

## Mốc 3 — Quan hệ và hội thoại

- Bạn bè: Express REST API + Mongoose `friendships`; unique index cho cặp người dùng, kiểm tra quyền khi chấp nhận/từ chối.
- Hội thoại: Mongoose `conversations` + `conversation_members`; directKey có unique index để không tạo chat riêng trùng. API phân loại Chat chính/Người lạ bằng quan hệ bạn bè của người xem.
- Nhóm: Mongoose `group_join_requests`; REST API tạo nhóm, đổi tên/ảnh, xem/rời nhóm, chuyển trưởng nhóm, đề xuất và duyệt/từ chối thành viên. Dùng MongoDB transaction cho thao tác đổi owner/duyệt thành viên cập nhật nhiều collection.
- Điều kiện xong: một cặp chỉ có một chat riêng; trả lời tin không tự chuyển khỏi Người lạ; chỉ thành viên đã được duyệt mới đọc nhóm.

## Mốc 4 — Tin nhắn và tệp cục bộ

- Tin nhắn: Express REST API + Mongoose `messages`; tải lịch sử bằng cursor, `clientMessageId` và unique index để chống gửi trùng; kiểm tra membership trước mỗi thao tác.
- Realtime: Socket.IO xác thực JWT, room theo conversationId, sự kiện `message.created`, `message.updated`, `conversation.read`; khi nối lại gọi API lấy phần dữ liệu còn thiếu.
- Ảnh/tệp: `multer` nhận file, lưu tại `server/uploads`; Mongoose `attachments` lưu metadata; Express API kiểm tra quyền trước khi trả file bằng `res.sendFile`/stream. Giới hạn loại/kích thước và không public thư mục upload.
- Reply/forward/recall/pin: REST API + Mongoose `messages`, `message_pins`; Socket.IO phát thay đổi tới thành viên trong room.
- Tìm kiếm: MongoDB text index trên nội dung tin kèm bộ lọc conversationId và quyền truy cập. Chưa làm tìm gần đúng tiếng Việt.
- Chưa đọc: `lastReadSeq` trong `conversation_members`; MongoDB tính unreadCount; Socket.IO cập nhật badge và thứ tự chat.
- Điều kiện xong: hai trình duyệt thấy tin ngay; gửi lại không tạo bản sao; người ngoài hội thoại không tải tệp; thu hồi đồng bộ mọi tab.

## Mốc 5 — Frontend thật

- Chuyển hai thiết kế HTML hiện có thành React components trong Vite, dùng CSS và `lucide-react` cho icon; bỏ dữ liệu cố định, `setTimeout` mô phỏng và nút không có hành động.
- Làm màn đăng ký, đăng nhập, Chat, Danh bạ, Hồ sơ/Cài đặt theo giao diện web desktop đã chốt. React state quản lý trạng thái màn; Axios gọi API và xử lý refresh JWT. Giữ access token trong bộ nhớ ứng dụng, refresh token ở cookie `HttpOnly`.
- Nối `socket.io-client` cho danh sách hội thoại, Người lạ, nhóm, chat, ghim, thu hồi, chưa đọc và toast. Dùng Browser Notifications API khi người dùng cấp quyền; tùy chọn bật/tắt lưu trong `users`.
- Tải ảnh/tệp bằng FormData qua Axios; hiển thị tiến trình upload, ảnh preview và lỗi tải. Chỉ tải file qua API có kiểm tra quyền.
- Mỗi màn có loading, empty, error, retry, validation và trạng thái quyền phù hợp.
- Điều kiện xong: mọi dữ liệu hiển thị đến từ API/Socket thật; tải lại trang không làm mất dữ liệu.

## Thứ tự thực hiện và điểm nối

1. Database/models + hợp đồng API.
2. Backend nền và auth; frontend nền và form auth.
3. Friends/conversations/groups; frontend danh bạ và danh sách chat.
4. Messages/realtime/files; frontend khung chat và composer.
5. Hành động tin nhắn, tìm kiếm, unread, thông báo; frontend tương ứng.

Các interface cần chốt trước: `isFriend(userA,userB)`, `checkMembership(conversationId,userId)`, conversation service dùng khi tạo nhóm, `attachmentId` sau upload hoàn tất, payload `message.created`. Người sở hữu feature sửa model/service của feature đó; thay đổi hợp đồng được review trước khi merge.

## Ghi chú kỹ thuật

- Chạy MongoDB qua Compose thay cho Redis hiện có trong giai đoạn này. Redis chỉ cần khi làm AI/worker.
- File cục bộ là bước lưu trữ hiện tại. Tách logic lưu/tải khỏi route để chuyển sang R2 sau này mà không đổi API frontend.
- Các giao diện mới hiện có nhiều nút và trạng thái mô phỏng; chúng là bản thiết kế, chưa được xem là chức năng đã hoàn thành.
