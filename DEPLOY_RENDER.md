# Hướng dẫn Deploy miễn phí SwiftMsg (Render.com + MongoDB Atlas)

Mô hình gộp **1 Web Service duy nhất trên Render** (Express phục vụ cả API, Socket.IO và giao diện React build `client/dist`) giúp tránh hoàn toàn lỗi CORS, lỗi cookie đăng nhập cross-domain và dễ thiết lập nhất.

---

## Bước 1: Tạo Database miễn phí trên MongoDB Atlas
1. Đăng nhập https://www.mongodb.com/cloud/atlas → tạo Cluster **M0 Free** (chọn Region gần nhất như **Singapore – `ap-southeast-1`**).
2. Vào **Database Access** → tạo user/password (quyền `Read and write to any database`).
3. Vào **Network Access** → **Add IP Address** → chọn **Allow Access from Anywhere (`0.0.0.0/0`)** (vì Render free dùng IP động).
4. Vào **Database → Connect → Drivers (Node.js)** → sao chép chuỗi kết nối và thêm tên database `chatweb` trước dấu `?`:
   ```text
   mongodb+srv://<user>:<password>@<cluster>.mongodb.net/chatweb?retryWrites=true&w=majority
   ```

---

## Bước 2: Deploy lên Render.com (Tự động qua `render.yaml`)
1. Push nhánh mới nhất lên GitHub.
2. Đăng nhập https://render.com bằng tài khoản GitHub.
3. Chọn **New + → Blueprint** (hoặc **New + → Web Service** nếu muốn điền tay):
   - Chọn repository `CSDL_PhiQuanHe` và đúng nhánh muốn deploy.
   - Render sẽ tự đọc file [render.yaml](render.yaml) với:
     - **Build Command:** `npm run build:render`
     - **Start Command:** `npm start`
     - **Health Check Path:** `/api/health`
     - **Region:** `Singapore`
4. Điền các biến môi trường bắt buộc trong phần **Environment**:

| Biến môi trường | Bắt buộc | Giá trị mẫu |
|---|---|---|
| `MONGODB_URI` | Có | Chuỗi `mongodb+srv://...` từ Bước 1 |
| `JWT_SECRET` | Có | Chuỗi ngẫu nhiên >= 32 ký tự *(Render tự sinh nếu dùng Blueprint)* |
| `SMTP_HOST` / `SMTP_PORT` | Có (để gửi OTP) | `smtp.gmail.com` / `587` |
| `SMTP_USER` / `SMTP_PASSWORD` / `MAIL_FROM` | Có (để gửi OTP) | Email Gmail & App Password 16 ký tự |
| `GEMINI_API_KEY` | Khuyên dùng | API key Gemini (cho AI nhóm & Vector RAG) |
| `GEMINI_MODEL` | Tùy chọn | `gemini-3.5-flash-lite` |
| `GOOGLE_CLIENT_ID` & `VITE_GOOGLE_CLIENT_ID` | Tùy chọn | Google OAuth Client ID *(nhớ thêm domain `https://<ten-app>.onrender.com` vào **Authorized JavaScript origins** trên Google Cloud Console)* |
| `STORAGE_DRIVER` | Tùy chọn | Mặc định `local` (nhanh nhất để demo). Nếu muốn tệp/ảnh **bền vững không mất khi server restart**, đổi thành `r2` và thêm `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`. |
| `METERED_TURN_URL` *(hoặc `TURN_URLS` + `TURN_USERNAME` + `TURN_CREDENTIAL`)* | **Bắt buộc cho Call qua 4G/Wi-Fi khác mạng** | Đăng ký miễn phí tại https://www.metered.ca/tools/openrelay/ rồi dán URL API dạng `https://<app>.metered.live/api/v1/turn/credentials?apiKey=...` để WebRTC gọi video/âm thanh/chia sẻ màn hình xuyên NAT/Firewall. |

5. Nhấn **Apply / Create Web Service** và đợi khoảng 2–4 phút build xong.

---

## Bước 3: Kiểm tra sau khi Deploy
1. Mở `https://<ten-app>.onrender.com/api/health` → thấy `{"database":"connected", ...}` là thành công.
2. Mở `https://<ten-app>.onrender.com` → giao diện SwiftMsg sẽ hiển thị, đăng ký/đăng nhập, chat realtime, gọi thoại/video (HTTPS sẵn nên trình duyệt cấp quyền Micro/Camera ngay), tạo bình chọn, hẹn giờ và Trợ lý AI hoạt động đầy đủ.

---

## Bước 4: Mẹo giữ server luôn thức (không bị ngủ sau 15 phút)
Gói Free của Render sẽ tạm ngủ khi không có truy cập sau 15 phút. Trước buổi thuyết trình/demo:
1. Tạo tài khoản miễn phí tại https://uptimerobot.com.
2. Tạo **HTTP(s) Monitor** trỏ tới `https://<ten-app>.onrender.com/api/health`, chu kỳ **10 phút**.
3. Server sẽ luôn thức và phản hồi tức thì suốt thời gian demo.
