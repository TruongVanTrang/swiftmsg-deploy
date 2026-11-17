# Dự Án Hệ Thống Chat Realtime & Tác Vụ AI

Dự án môn học **Cơ sở dữ liệu phi quan hệ (NoSQL)**: Xây dựng ứng dụng trò chuyện thời gian thực, quản lý bạn bè/nhóm, lưu trữ tệp qua Cloudflare R2 và xử lý tác vụ AI nền qua Redis + BullMQ Worker.

---

## 📂 Cấu Trúc Thư Mục Chuẩn

```text
D:\Thu\CSDL_PhiQuanHe\Code\
├── client\                         # Giao diện web React + Vite + JavaScript
│   ├── public\                     # Tệp tĩnh, favicon, icons
│   ├── src\
│   │   ├── app\
│   │   │   ├── App.jsx             # Component gốc quản lý layout & state
│   │   │   └── router.jsx          # Điều hướng giữa các module màn hình
│   │   ├── features\
│   │   │   ├── auth\               # Đăng ký, đăng nhập
│   │   │   ├── users\              # Hồ sơ cá nhân, tìm kiếm người dùng
│   │   │   ├── friends\            # Quản lý bạn bè & lời mời kết bạn
│   │   │   ├── conversations\      # Danh sách hội thoại, mục Người lạ
│   │   │   ├── messages\           # Khung chat, gửi và thu hồi tin nhắn
│   │   │   ├── groups\             # Tạo nhóm, duyệt thành viên
│   │   │   ├── files\              # Tải ảnh và tệp lên Cloudflare R2
│   │   │   └── ai\                 # Ba chức năng AI của nhóm
│   │   ├── shared\
│   │   │   ├── api.js              # Gọi backend qua Axios interceptors
│   │   │   ├── socket.js           # Kết nối Socket.IO Client
│   │   │   └── components\         # Thành phần dùng chung (Navbar, Modal, Avatar...)
│   │   ├── main.jsx                # Điểm khởi động React Vite
│   │   └── index.css               # Phong cách giao diện ứng dụng
│   ├── .env.example
│   ├── index.html
│   └── package.json
│
├── server\                         # Backend API Express + Socket.IO (ES Modules)
│   ├── src\
│   │   ├── features\
│   │   │   ├── auth\               # API đăng ký, đăng nhập, JWT
│   │   │   ├── users\              # API quản lý hồ sơ và tìm kiếm
│   │   │   ├── friends\            # API kết bạn, chấp nhận/từ chối
│   │   │   ├── conversations\      # API hội thoại 1-1 và người lạ
│   │   │   ├── messages\           # API tin nhắn, thu hồi tin
│   │   │   ├── groups\             # API nhóm chat, phân quyền admin
│   │   │   ├── files\              # API tải tệp/ảnh lên Cloudflare R2
│   │   │   └── ai\                 # Queue & Controller 3 chức năng AI
│   │   ├── infrastructure\
│   │   │   ├── mongodb.js          # Kết nối MongoDB Atlas (Mongoose)
│   │   │   ├── redis.js            # Kết nối Redis (IORedis & BullMQ)
│   │   │   └── r2.js               # Kết nối Cloudflare R2 (S3 Client SDK)
│   │   ├── shared\
│   │   │   ├── middleware\         # Middleware xác thực, xử lý lỗi
│   │   │   └── errors\             # Lớp lỗi nghiệp vụ dùng chung (AppError)
│   │   ├── realtime\
│   │   │   └── index.js            # Khởi tạo Socket.IO & xử lý sự kiện realtime
│   │   ├── app.js                  # Cấu hình Express và gắn routes
│   │   ├── index.js                # Khởi chạy API HTTP Server + Socket.IO
│   │   └── worker.js               # Khởi chạy Worker BullMQ xử lý AI nền
│   ├── .env.example
│   └── package.json
│
├── docs\                           # Tài liệu tham chiếu dùng chung cho 2 thành viên
│   ├── system-architecture.md      # Sơ đồ kiến trúc toàn hệ thống
│   ├── api-specification.md        # Đặc tả chi tiết các endpoint API
│   ├── data-models.md              # Sơ đồ mô hình dữ liệu MongoDB
│   └── workflows.md                # 3 luồng xử lý chính (Chat, R2, BullMQ AI)
│
├── compose.yaml                    # Khởi chạy Redis cục bộ qua Docker
├── .gitignore                      # Danh sách tệp loại trừ đưa lên Git
└── README.md                       # Hướng dẫn cài đặt & vận hành dự án
```

---

## 🛠️ Công Nghệ Nòng Cốt

1. **Frontend**: React + Vite + JavaScript.
2. **Backend API**: Node.js + Express (ES Modules).
3. **Chat thời gian thực**: Socket.IO.
4. **Database**: MongoDB Atlas + Mongoose.
5. **Lưu trữ ảnh & tệp**: Cloudflare R2 (S3-compatible API).
6. **Xử lý tài liệu và tác vụ AI**: Redis + BullMQ (Node.js Worker).

---

## ⚡ Hướng Dẫn Chạy Nhanh

### 1. Khởi động Redis
```bash
docker compose up -d
```

### 2. Khởi động Backend API Server (Port 5000)
```bash
cd server
npm run dev
```

### 3. Khởi động Node.js Worker (Xử lý tác vụ AI)
```bash
cd server
npm run worker
```

### 4. Khởi động Frontend Client (Port 5173)
```bash
cd client
npm run dev
```
Truy cập tại: `http://localhost:5173`.
