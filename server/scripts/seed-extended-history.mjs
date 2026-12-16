import "dotenv/config";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import mongoose from "mongoose";
import { connectDatabase } from "../src/infrastructure/mongodb.js";
import { storage } from "../src/infrastructure/storage.service.js";
import { normalizeVietnamese } from "../src/shared/text.js";
import { indexGroupDocument } from "../src/features/ai/document-indexer.service.js";
import {
  User,
  Friendship,
  Conversation,
  ConversationMember,
  Message,
  Attachment,
  MessagePin,
  DocumentChunk,
} from "../src/models.js";

const uri =
  process.env.MONGODB_URI ||
  "mongodb://127.0.0.1:27018/chatweb?replicaSet=rs0&directConnection=true";

await connectDatabase(uri);

const now = Date.now();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(now - ms);

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function createAvatarBuffer(initials, bg1, bg2) {
  const svg = `<svg width="256" height="256" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="256" height="256" rx="128" fill="url(#g)"/>
    <circle cx="204" cy="52" r="46" fill="#ffffff" fill-opacity="0.14"/>
    <text x="128" y="148" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="88" font-weight="700" fill="#ffffff">${escapeXml(initials)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}

async function createCardPng({ title, subtitle, lines, accent, bg }) {
  const rows = lines
    .map(
      (line, idx) =>
        `<rect x="52" y="${195 + idx * 54}" width="696" height="40" rx="10" fill="#ffffff" fill-opacity="0.08"/>
         <circle cx="76" cy="${215 + idx * 54}" r="6" fill="${accent}"/>
         <text x="98" y="${221 + idx * 54}" font-family="Segoe UI, Arial, sans-serif" font-size="18" fill="#E2E8F0">${escapeXml(line)}</text>`,
    )
    .join("");
  const svg = `<svg width="800" height="480" viewBox="0 0 800 480" xmlns="http://www.w3.org/2000/svg">
    <rect width="800" height="480" rx="22" fill="${bg}"/>
    <circle cx="720" cy="70" r="140" fill="${accent}" fill-opacity="0.18"/>
    <text x="52" y="110" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">${escapeXml(title)}</text>
    <text x="52" y="148" font-family="Segoe UI, Arial, sans-serif" font-size="17" fill="#94A3B8">${escapeXml(subtitle)}</text>
    ${rows}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function getInitials(name) {
  const clean = name.replace(/\(.*?\)/g, "").replace(/—.*/g, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return (parts[0] || "U").slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const primaryUser =
  (await User.findOne({ email: "zore23092005@gmail.com" })) ||
  (await User.findOne({}).sort({ createdAt: 1 }));
const secondOwner = await User.findOne({ email: "vanthu@gmail.com" });
const passwordHash = await bcrypt.hash("SwiftMsg@2026", 10);

// 1. Thêm 16 người dùng Việt Nam thật mới
const EXTRA_PEOPLE = [
  { key: "phuc", name: "Nguyễn Hữu Phúc", phone: "+84913572468", email: "huuphuc.nguyen@gmail.com", colors: ["#0EA5E9", "#0369A1"], rel: "friend" },
  { key: "nhi", name: "Trần Yến Nhi", phone: "+84985124367", email: "yennhi.tran05@gmail.com", colors: ["#EC4899", "#9D174D"], rel: "friend" },
  { key: "loc", name: "Phạm Tấn Lộc", phone: "+84907341928", email: "tanloc.pham@gmail.com", colors: ["#10B981", "#047857"], rel: "friend" },
  { key: "thao", name: "Lê Phương Thảo", phone: "+84974618293", email: "phuongthao.le@gmail.com", colors: ["#8B5CF6", "#5B21B6"], rel: "friend" },
  { key: "duy", name: "Võ Khánh Duy", phone: "+84935827164", email: "khanhduy.vo@gmail.com", colors: ["#F59E0B", "#B45309"], rel: "friend" },
  { key: "my", name: "Đặng Trà My", phone: "+84963918274", email: "tramy.dang@gmail.com", colors: ["#F43F5E", "#BE123C"], rel: "friend" },
  { key: "son", name: "Huỳnh Thanh Sơn", phone: "+84942718365", email: "thanhson.huynh@gmail.com", colors: ["#3B82F6", "#1E40AF"], rel: "friend" },
  { key: "ngan", name: "Bùi Kim Ngân", phone: "+84917462835", email: "kimngan.bui@gmail.com", colors: ["#06B6D4", "#155E75"], rel: "friend" },
  { key: "cuong", name: "Đoàn Mạnh Cường", phone: "+84986234175", email: "manhcuong.doan@gmail.com", colors: ["#14B8A6", "#115E59"], rel: "friend" },
  { key: "chi", name: "Nguyễn Quỳnh Chi", phone: "+84905829147", email: "quynhchi.ng@gmail.com", colors: ["#D946EF", "#86198F"], rel: "friend" },
  { key: "mentor", name: "Thầy Lê Quang Minh (GVHD)", phone: "+84911223388", email: "quangminh.gv@university.edu.vn", colors: ["#1E3A8A", "#1E40AF"], rel: "friend" },
  // 2 lời mời kết bạn đã gửi (outgoing)
  { key: "hieu", name: "Trương Minh Hiếu", phone: "+84977345218", email: "minhhieu.truong@gmail.com", colors: ["#2563EB", "#1D4ED8"], rel: "outgoing" },
  { key: "truc", name: "Phan Thanh Trúc", phone: "+84932847195", email: "thanhtruc.phan@gmail.com", colors: ["#E11D48", "#9F1239"], rel: "outgoing" },
  // 3 người lạ mới
  { key: "shop", name: "Cửa Hàng Phụ Kiện Laptop GearVN", phone: "+84909451827", email: "cskh.phukien@gmail.com", colors: ["#DC2626", "#991B1B"], rel: "stranger" },
  { key: "in", name: "Tiệm In Ấn Đại Học — Cô Lan", phone: "+84969234815", email: "inan.colan@gmail.com", colors: ["#0891B2", "#164E63"], rel: "stranger" },
  { key: "mentor2", name: "Anh Trần Quốc Khánh (Tech Lead)", phone: "+84988561243", email: "quockhanh.lead@cloudvn.io", colors: ["#4F46E5", "#312E81"], rel: "stranger" },
];

const userByEmail = new Map();
for (const u of await User.find({})) {
  userByEmail.set(u.email, u);
}

const uMap = new Map();
uMap.set("me", primaryUser);
if (secondOwner) uMap.set("nga", secondOwner);
for (const [k, email] of [
  ["tuan", "minhtuan.nguyen@gmail.com"],
  ["ha", "thuha.tran24@gmail.com"],
  ["nam", "hoangnam.le@gmail.com"],
  ["linh", "khanhlinh.pham@gmail.com"],
  ["bao", "quocbao.do99@gmail.com"],
  ["anh", "ngocanh.vu@gmail.com"],
  ["huy", "giahuy.bui@gmail.com"],
  ["vy", "thaovy.dang@gmail.com"],
  ["manh", "ducmanh.hoang@gmail.com"],
  ["phuong", "phuonganh.ngo@gmail.com"],
  ["tung", "thanhtung.phan@gmail.com"],
  ["tram", "baotram.ly@gmail.com"],
  ["dat", "congdat.trinh@gmail.com"],
]) {
  if (userByEmail.has(email)) uMap.set(k, userByEmail.get(email));
}

for (const p of EXTRA_PEOPLE) {
  let u = await User.findOne({ $or: [{ email: p.email }, { phone: p.phone }] });
  if (!u) {
    u = await User.create({
      displayName: p.name,
      phone: p.phone,
      email: p.email,
      passwordHash,
      emailVerifiedAt: ago(25 * DAY),
    });
  }
  if (!u.avatarKey) {
    const buf = await createAvatarBuffer(getInitials(p.name), p.colors[0], p.colors[1]);
    const objectKey = randomUUID() + ".webp";
    await storage.putObject({ key: objectKey, body: buf, contentType: "image/webp" });
    const att = await Attachment.create({
      uploadedBy: u._id,
      purpose: "avatar",
      objectKey,
      originalName: "avatar.webp",
      mimeType: "image/webp",
      sizeBytes: buf.length,
      status: "ready",
    });
    u.avatarKey = String(att._id);
    await u.save();
  }
  uMap.set(p.key, u);

  if (p.rel === "friend") {
    const [low, high] = [String(primaryUser._id), String(u._id)].sort();
    await Friendship.findOneAndUpdate(
      { userLowId: low, userHighId: high },
      { $setOnInsert: { userLowId: low, userHighId: high, requestedBy: primaryUser._id, status: "accepted", requestedAt: ago(20 * DAY), respondedAt: ago(19 * DAY) } },
      { upsert: true },
    );
  } else if (p.rel === "outgoing") {
    const [low, high] = [String(primaryUser._id), String(u._id)].sort();
    await Friendship.findOneAndUpdate(
      { userLowId: low, userHighId: high },
      { $setOnInsert: { userLowId: low, userHighId: high, requestedBy: primaryUser._id, status: "pending", requestedAt: ago(1 * DAY) } },
      { upsert: true },
    );
  }
}

// Thêm Thúy Nga vào 2 nhóm chính để test realtime 2 tài khoản cùng lúc
if (secondOwner) {
  for (const gName of ["Đồ Án CSDL Phi Quan Hệ (K22)", "Team Phát Triển SwiftMsg"]) {
    const g = await Conversation.findOne({ type: "group", name: gName });
    if (g) {
      await ConversationMember.updateOne(
        { conversationId: g._id, userId: secondOwner._id },
        { $setOnInsert: { role: "member", status: "active", joinedAt: ago(9 * DAY), lastReadSeq: Math.max(0, (g.nextSeq || 0) - 4) } },
        { upsert: true },
      );
    }
  }
}

// 2. Helper chèn lịch sử sâu (prepend older messages safely by shifting existing seq!)
async function prependOlderHistory(conv, olderEntries) {
  if (!conv || !olderEntries.length) return 0;
  const existing = await Message.find({ conversationId: conv._id }).sort({ seq: 1 }).lean();
  if (existing.length >= 60) return 0; // Đã mở rộng rồi thì bỏ qua

  const shift = olderEntries.length;
  // Bước 1: đẩy tạm seq cũ lên +10000 để tránh trùng unique index (conversationId, seq)
  await Message.updateMany({ conversationId: conv._id }, { $inc: { seq: 10000 } });
  // Bước 2: đưa về đúng seq + shift
  await Message.updateMany({ conversationId: conv._id }, { $inc: { seq: shift - 10000 } });

  // Bước 3: chèn các tin cũ hơn ở seq 1..shift
  const docs = olderEntries.map((item, idx) => {
    const sender = uMap.get(item.from) || primaryUser;
    const createdAt = ago(item.agoMs);
    const reactions = (item.reactions || [])
      .map(([emoji, whoKey]) => {
        const who = uMap.get(whoKey);
        return who ? { emoji, userId: who._id } : null;
      })
      .filter(Boolean);
    return {
      conversationId: conv._id,
      senderId: sender._id,
      seq: idx + 1,
      clientMessageId: `hist-${conv._id}-${idx + 1}-${randomUUID().slice(0, 8)}`,
      type: "text",
      content: item.text,
      normalizedContent: normalizeVietnamese(item.text),
      reactions,
      createdAt,
      updatedAt: createdAt,
    };
  });
  await Message.insertMany(docs);

  await Conversation.updateOne({ _id: conv._id }, { $inc: { nextSeq: shift } });
  await ConversationMember.updateMany(
    { conversationId: conv._id },
    { $inc: { lastReadSeq: shift } },
  );
  return docs.length;
}

// Lịch sử thật 14 ngày cho Nhóm "Đồ Án CSDL Phi Quan Hệ (K22)" (+52 tin nhắn kỹ thuật tự nhiên)
const grpNoSql = await Conversation.findOne({ type: "group", name: "Đồ Án CSDL Phi Quan Hệ (K22)" });
const nosqlOlderScript = [
  ["me", "Chào mọi người, hôm nay nhóm mình chính thức khởi động đồ án môn Cơ sở dữ liệu Phi Quan Hệ nhé!"],
  ["tuan", "Chào Thư và cả nhóm! Mình đề xuất làm ứng dụng Chat Web realtime tích hợp trợ lý AI trong nhóm, dùng MongoDB làm CSDL chính."],
  ["ha", "Ý tưởng quá thực tế luôn! Mình thấy các nhóm sinh viên hay bị trôi tin nhắn và quên tài liệu đã gửi trong chat, làm AI tóm tắt tin chưa đọc sẽ rất hữu ích."],
  ["nam", "Mình ủng hộ 2 tay! Ngoài chat 1-1 và chat nhóm, chúng ta nên làm chuẩn phân loại Người lạ giống Zalo: trả lời không tự kết bạn, chỉ khi chấp nhận lời mời mới chuyển sang Chat chính."],
  ["linh", "Đúng rồi Nam, thầy Lê Quang Minh cũng rất thích những ràng buộc nghiệp vụ rõ ràng và có kiểm thử tự động chứng minh."],
  ["bao", "Về lưu trữ ảnh và tệp đính kèm, mình đề xuất thiết kế tầng Storage Abstraction để dev cục bộ chạy trên ổ cứng còn khi deploy production chỉ đổi biến môi trường sang Cloudflare R2."],
  ["anh", "Còn phần tìm kiếm tin nhắn thì sao mọi người? Text index mặc định của MongoDB không tìm tốt tiếng Việt không dấu như 'hop nhom' khớp 'Họp nhóm'."],
  ["me", "Hay lắm Ánh! Chúng ta sẽ lưu thêm trường normalizedContent chuẩn hóa bỏ dấu tiếng Việt (Unicode NFD + chuyển đ/Đ thành d) cho mọi tin nhắn và tên tệp."],
  ["tuan", "Chuẩn luôn! Thêm nữa là tên collection dùng tiếng Anh số nhiều snake_case như conversations, conversation_members, message_pins, còn field dùng camelCase cho đồng bộ Mongoose."],
  ["ha", "Mình vừa phác thảo xong danh sách 11 collections ban đầu cho phần lõi chat và xác thực: users, sessions, email_verifications, oauth_identities, friendships, conversations, conversation_members, group_join_requests, messages, attachments, message_pins."],
  ["me", "Rất đầy đủ Hà ơi! Lưu ý là vai trò trưởng nhóm phải nằm trong conversation_members theo từng nhóm, không đặt quyền admin toàn cục trên users nhé."],
  ["nam", "Một điểm cực quan trọng nữa: khi tạo nhóm mới phải kiểm tra tối thiểu 3 thành viên (người tạo + ít nhất 2 bạn bè đã kết bạn) và bọc trong MongoDB Transaction."],
  ["bao", "Vậy MongoDB cục bộ bắt buộc phải chạy chế độ Replica Set (rs0) ngay từ đầu để hỗ trợ transaction luôn."],
  ["tuan", "Mình sẽ viết sẵn script PowerShell khởi chạy mongod --replSet rs0 cổng 27018 và file compose.yaml kèm Redis 7 cho ai dùng Docker."],
  ["linh", "Để mình tổng hợp tài liệu Đặc tả chức năng và dữ liệu (file .docx) gửi thầy duyệt phạm vi tuần đầu nha."],
  ["me", "Thầy Minh vừa phản hồi duyệt đề tài rồi mọi người ơi! Thầy khen phần tách rõ nhóm thường và nhóm tích hợp AI, yêu cầu cô lập dữ liệu tuyệt đối giữa các nhóm."],
  ["anh", "Tuyệt vời! Vậy nhóm thường không được kích hoạt hàng đợi AI và trả 403 nếu ai gọi endpoint AI của nhóm đó."],
  ["ha", "Mình đã xong phần thiết kế đăng ký 2 bước qua Email OTP: gửi mã 6 số qua Nodemailer Gmail SMTP, hạn 5 phút, tối đa 5 lần thử và gửi lại sau 60 giây."],
  ["me", "Nhớ không lưu mã OTP dạng plain text nha Hà, dùng HMAC-SHA256 kèm secret riêng của backend và so sánh bằng timingSafeEqual chống timing attack."],
  ["ha", "Mình đã cài xong và viết thêm unique index + tiêu thụ registrationToken 1 lần duy nhất trong transaction luôn rồi."],
  ["tuan", "Phần đăng nhập Google mình tích hợp Google Identity Services kèm google-auth-library xác thực chữ ký, aud, iss và nonce cookie ở backend."],
  ["nam", "Mình vừa hoàn thành UC15 đến UC19: mở hội thoại 1-1 dùng directKey duy nhất (2 userId sắp thứ tự nối dấu hai chấm) nên 2 người bấm nhắn cùng lúc cũng không tạo 2 hội thoại trùng!"],
  ["linh", "Quá hay! Vậy còn unreadCount và mốc đã đọc thì tính thế nào Nam?"],
  ["nam", "Mỗi thành viên có lastReadSeq trong conversation_members, chỉ cập nhật tăng dần bằng $max, và đếm tin chưa đọc bằng MongoDB aggregation pipeline những tin có seq > lastReadSeq và senderId != mình."],
  ["bao", "Về Socket.IO, mình nghĩ mọi thao tác ghi tin vẫn đi qua REST API ghi MongoDB trước, thành công rồi mới emit realtime qua phòng user:<id> để đảm bảo một nguồn dữ liệu duy nhất."],
  ["me", "Chính xác Bảo! Kèm thêm clientMessageId duy nhất để lỡ mạng chập chờn client gửi lại thì MongoDB unique index chặn trùng hoàn toàn."],
  ["anh", "Mình đã hoàn thiện phần thu hồi tin nhắn 2 chế độ: thu hồi ở phía tôi (thêm userId vào deletedForUserIds) và thu hồi cho cả hai bên (xóa nội dung, đặt recalledAt, gỡ ghim và xóa luôn document_chunks AI)."],
  ["tuan", "Đỉnh quá Ánh! Nếu tin nhắn đính kèm bị thu hồi mà ai cố gọi API tải tệp thì backend trả mã 410 Gone ngay lập tức."],
  ["ha", "Mình vừa xem tài liệu chuẩn bảo mật JWT và Cookie HttpOnly trên MDN: https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies — refresh token mình đặt HttpOnly + SameSite Strict và xoay vòng mỗi lần refresh."],
  ["linh", "Phần giao diện tạo nhóm UC20 mình đã làm dialog tải toàn bộ bạn bè accepted, có tìm kiếm lọc trực tiếp, chọn nhiều bạn bè hiển thị chip và đếm số lượng."],
  ["me", "Nhớ khi chọn loại nhóm trong dialog cho chọn rõ giữa Nhóm thường và Nhóm tích hợp AI có mô tả cụ thể nhé Linh."],
  ["linh", "Mình đã làm 2 thẻ lựa chọn kèm icon Sparkles cho Nhóm AI rồi, nút Tạo nhóm tự bật khi đủ tên và tối thiểu 2 bạn bè."],
  ["bao", "Tuần này mình bắt đầu làm hạ tầng AI Worker bằng BullMQ trên Redis. Khi gửi file .txt, .md, .csv, .json hoặc .docx vào nhóm AI sẽ tự động đẩy job document.index."],
  ["tuan", "Chú ý vụ parse file .docx không cần cài thư viện nặng đâu Bảo, Node.js có sẵn zlib inflateRawSync đọc thẳng word/document.xml trong gói zip siêu nhẹ và sạch."],
  ["bao", "Chuẩn luôn! Mình viết xong trình giải nén zip và trích xuất văn bản .docx chỉ trong 60 dòng thuần Node.js, chạy cực nhanh."],
  ["me", "Còn trường hợp máy giáo viên hoặc thành viên chạy local chưa bật Docker Redis thì sao?"],
  ["tuan", "Mình đề xuất cơ chế kiểm tra sức khỏe Redis nhanh: nếu Redis sẵn sàng thì đưa vào BullMQ Worker, còn nếu chưa chạy Redis thì tự động fallback chạy lập chỉ mục nội bộ để app vẫn hoạt động trơn tru 100%."],
  ["ha", "Ý tưởng quá thiết thực! Như vậy hôm demo mở máy lên là chạy được ngay, lại vẫn giữ nguyên kiến trúc hàng đợi chuẩn production khi deploy Docker."],
  ["nam", "Mình đã hoàn thành thanh tìm kiếm tin nhắn trên header có bộ đếm kết quả (ví dụ 2/5), mũi tên Lên/Xuống nhảy mượt tới đúng bong bóng tin nhắn và bôi vàng chữ khớp không dấu."],
  ["anh", "Mình cũng thêm thanh tiến trình upload % khi gửi ảnh/tệp và nút Thử lại nếu đường truyền bị ngắt giữa chừng."],
  ["linh", "Phần 3 tính năng AI mình test thấy rất hay: Tóm tắt tin chưa đọc tính theo lastReadSeq riêng từng người, Tìm quyết định có trích dẫn tin gốc, Hỏi tài liệu nêu rõ tên file, trang và đoạn."],
  ["me", "Mình có bổ sung thêm phòng chống Prompt Injection trong systemPrompt của llm.service.js để tài liệu tải lên không thể đánh lừa mô hình AI."],
  ["bao", "Mình vừa đóng gói xong Dockerfile multi-stage cho client (Nginx reverse proxy API + WebSocket) và server, kèm compose.prod.yaml 6 service chạy 1 lệnh duy nhất."],
  ["tuan", "Mình kiểm tra thử docker compose config và nginx.conf proxy /api/ + /socket.io/ đều chuẩn chỉnh rồi nhé."],
  ["ha", "Mình đang tổng hợp tài liệu tham khảo chính thức cho phụ lục báo cáo: https://expressjs.com/ và https://socket.io/docs/v4/"],
  ["nam", "Thêm link kiến trúc Mongoose Transaction nữa nha Hà: https://mongoosejs.com/docs/transactions.html"],
  ["linh", "Cảm ơn hai bạn, mình đã đưa đầy đủ vào phần Tài liệu tham khảo của báo cáo rồi!"],
  ["anh", "Mọi người nhớ kiểm tra lại avatar nhóm và avatar người dùng đều phải đi qua API xác thực JWT, không mở thư mục uploads public nhé."],
  ["me", "Đã kiểm tra kỹ hết rồi Ánh! Không có file nào truy cập trực tiếp được nếu không thuộc hội thoại."],
  ["tuan", "Hôm nay nhóm chạy qua giai đoạn tinh chỉnh UI/UX và viết thêm test bao phủ các trường hợp biên như truy cập chéo nhóm, gửi trùng tin và hết hạn token."],
  ["ha", "Mình thấy tốc độ phát triển của nhóm tuần này rất tốt, đúng tiến độ hoàn thành trước ngày bảo vệ 1 tuần."],
  ["me", "Cảm ơn cả nhóm đã cố gắng hết mình! Bây giờ mình tập trung chốt các tài liệu cuối cùng và chạy tổng duyệt nhé!"],
];

const nosqlOlderEntries = nosqlOlderScript.map(([from, text], i) => ({
  from,
  text,
  agoMs: (13 * DAY) - i * (4.1 * HOUR),
  reactions: i % 7 === 0 ? [["👍", from === "me" ? "tuan" : "me"]] : i % 11 === 0 ? [["❤️", "ha"]] : [],
}));
let prependedTotal = 0;
prependedTotal += await prependOlderHistory(grpNoSql, nosqlOlderEntries);

// Lịch sử sâu cho "Team Phát Triển SwiftMsg" (+46 tin nhắn)
const grpSwiftDev = await Conversation.findOne({ type: "group", name: "Team Phát Triển SwiftMsg" });
const swiftOlderScript = [
  ["me", "Chào cả team, mở kênh riêng này để anh em trao đổi chi tiết về frontend, UI/UX và tối ưu hiệu năng cho SwiftMsg nhé."],
  ["phuong", "Mình đề xuất lấy cảm hứng trải nghiệm nhắn tin từ Zalo PC vì người dùng Việt Nam đã quá quen thuộc bố cục 4 cột trực quan này."],
  ["huy", "Đồng ý với Phương Anh! Đặc biệt là cụm tin nhắn cùng người gửi trong vòng 5 phút nên ẩn bớt avatar lặp và bo góc mềm theo vị trí đầu-giữa-cuối."],
  ["manh", "Nền khung chat nên dùng màu xanh xám dịu #EDF1F7 để bong bóng trắng của đối phương và bong bóng xanh da trời nhạt của mình nổi bật mà nhìn lâu không mỏi mắt."],
  ["tuan", "Phần màu chữ trong bong bóng của mình nếu dùng nền xanh nhạt chữ xanh navy đậm sẽ đọc cực rõ kể cả khi trích dẫn reply, highlight tìm kiếm vàng hay hiện link xanh."],
  ["nam", "Mình rất thích nút thả cảm xúc nhanh 6 biểu cảm nổi góc bong bóng giống Zalo, bấm chọn thả hoặc đổi cảm xúc siêu mượt."],
  ["me", "Để mình thêm trường reactions vào Message model và API PUT /api/messages/:id/reactions, cập nhật trực tiếp qua Socket.IO message.updated."],
  ["phuong", "Nhớ làm thêm thanh hành động nổi nằm ngang bên hông bong bóng (Trả lời, Chuyển tiếp, Ghim, Tải tệp, Thu hồi) bằng icon sắc nét thay vì dải chữ nằm trên đầu bong bóng che tin cũ nhé."],
  ["huy", "Quá hợp lý! Còn ô nhập tin nhắn mình sẽ tách thành component Composer.jsx riêng cho dễ bảo trì, tích hợp sẵn Emoji Picker 3 nhóm và nút Like nhanh khi ô nhập trống."],
  ["manh", "Trong nhóm chat có nên thêm tính năng gõ @ để hiện popup gợi ý nhắc tên thành viên bằng phím mũi tên lên/xuống và Enter không?"],
  ["me", "Bắt buộc có luôn Mạnh! Đặc tả mục 5.3 có nêu rõ tính năng nhắc tên thành viên trong nhóm."],
  ["tuan", "Mình vừa hoàn thiện Socket.IO Online Presence dùng Map đếm số tab đang kết nối của mỗi userId, nên mở nhiều tab đóng 1 tab vẫn giữ trạng thái trực tuyến chuẩn xác."],
  ["nam", "Tuyệt vời Tuấn! Thêm luôn typing.start và typing.stop có tự động hết hạn 5 giây để lỡ đối phương mất mạng đột ngột thì chữ 'đang soạn tin' cũng tự tắt."],
  ["phuong", "Còn Bảng thông tin hội thoại bên phải trước đây chỉ hiện cho Nhóm, giờ mình nâng cấp hiện cho CẢ Chat riêng 1-1 luôn nhé!"],
  ["huy", "Đúng rồi, chat 1-1 cũng cần 4 nút nhanh: Tắt thông báo, Ghim hội thoại, Kết bạn (nếu là người lạ), cộng thêm Lưới ảnh 3 cột, Kho tệp và Kho liên kết!"],
  ["manh", "Mình vừa viết API GET /api/conversations/:id/links để tự trích xuất các liên kết https đã gửi trong hội thoại, bỏ qua các tin đã thu hồi hoặc xóa ở phía tôi."],
  ["me", "Còn phần ảnh bảo vệ bằng JWT (ProtectedImage), mình thêm bộ nhớ đệm ObjectURL theo token+path để khi gửi tin nhắn mới các ảnh cũ trong khung chat không bị nhấp nháy tải lại."],
  ["phuong", "Chi tiết UX nhỏ nhưng cực kỳ đáng giá! Nhìn khung chat mượt như ứng dụng native luôn."],
  ["tuan", "Mình test thử Optimistic UI khi gửi tin nhắn: vừa bấm Enter tin hiện ngay lập tức với trạng thái 'Đang gửi…', có lỗi mạng sẽ hiện nút 'Thử lại' dùng lại đúng clientMessageId cũ."],
  ["nam", "Khi bên kia mở hội thoại đọc tin, server phát conversation.read cho cả người gửi nên dòng trạng thái tự nhảy từ 'Đã nhận' sang 'Đã xem' kèm mini-avatar người xem luôn!"],
  ["huy", "Mình cũng bổ sung thanh Ghim tin nhắn gọn 1 dòng trên header chat, có nhiều tin ghim thì hiện nút '+N ghim' bấm xổ dropdown xuống, không tốn diện tích khung chat."],
  ["manh", "Banner Người lạ cũng đã hiển thị rõ ngay dưới header khi mở chat với người chưa kết bạn, bấm 'Kết bạn' hoặc 'Chấp nhận kết bạn' ngay không cần mở popup khác."],
  ["me", "Phần Kéo thả tệp (Drag & Drop) mình làm lớp phủ viền nét đứt xanh da trời toàn khung chat, thả file vào hiện khung xem trước rồi bấm Gửi."],
  ["phuong", "Mình kiểm tra Lightbox xem ảnh phóng lớn có thêm nút Tải xuống ảnh ngay trên thanh trên cùng rất tiện."],
  ["tuan", "Tối ưu CSS bằng cách tách riêng file styles/zalo.css giúp mã nguồn sạch sẽ, dễ kiểm soát biến màu thương hiệu SwiftMsg."],
  ["nam", "Mình đã kiểm tra tốc độ tải trang bằng Chrome DevTools và Lighthouse, First Contentful Paint rất nhanh do không kéo thư viện UI cồng kềnh."],
  ["huy", "Để mình kiểm tra thêm khả năng hỗ trợ bàn phím (Escape đóng popup, Enter gửi, Shift+Enter xuống dòng, mũi tên chọn @mention)."],
  ["manh", "Đã bổ sung bộ kiểm thử tự động zalo-ux-features.mjs kiểm tra đầy đủ reactions, mentions, pin/mute, links, presence, typing và read receipts."],
  ["me", "Phần màn hình Đăng nhập mình sẽ áp dụng bố cục chia đôi 50/50 tinh tế: bên trái logo SwiftMsg và thẻ card trắng gọn, bên phải giới thiệu tính năng trên nền sóng xanh da trời."],
  ["phuong", "Bố cục đó nhìn sáng, chuyên nghiệp và giúp người dùng mới thấy ngay những điểm mạnh của SwiftMsg trước khi đăng nhập!"],
  ["tuan", "Nhớ cập nhật cả tính năng đăng nhập Google tự nhận tài khoản cũ trùng email để người dùng bấm 1 chạm là vào thẳng luôn nhé."],
  ["me", "Đã chốt và triển khai xong phần đó luôn rồi Tuấn ơi!"],
  ["nam", "Mình test chức năng Quên mật khẩu 3 bước OTP email cũng trơn tru, đổi mật khẩu xong phiên đăng nhập ở trình duyệt cũ tự bị đăng xuất ngay."],
  ["huy", "Mình vừa dọn sạch toàn bộ cảnh báo React Compiler từ oxlint, hiện đạt 0 warnings và 0 errors trên toàn bộ 20 file client."],
  ["manh", "Tài liệu tham khảo cấu hình Nginx WebSocket proxy cho production: https://nginx.org/en/docs/http/websocket.html"],
  ["phuong", "Anh em kiểm tra lại trên cả độ phân giải 1280x720 lẫn 1920x1080 xem bố cục 4 cột có bị tràn chữ chỗ nào không nhé."],
  ["me", "Mình đã đặt min-width hợp lý và overflow-wrap cho bong bóng dài, không hề bị vỡ layout."],
  ["tuan", "Đỉnh cao! Giờ chuẩn bị nạp bộ dữ liệu lớn chân thực vào để test trải nghiệm cuộn lịch sử và tìm kiếm thực tế."],
  ["nam", "Chuẩn luôn, có vài trăm tin nhắn trải dài nhiều ngày test tải tin cũ mới sướng tay."],
  ["huy", "Cả tìm kiếm tiếng Việt không dấu với AI tóm tắt lúc đó nhìn cũng cực kỳ ấn tượng."],
  ["phuong", "Ok anh em, mình sẵn sàng review lần cuối trước khi chốt bản phát hành!"],
  ["manh", "Mình cũng sẵn sàng, có bug nhỏ nào báo là xử lý ngay trong 5 phút."],
  ["me", "Cảm ơn cả team rất nhiều! Quá chuyên nghiệp!"],
];

const swiftOlderEntries = swiftOlderScript.map(([from, text], i) => ({
  from,
  text,
  agoMs: (11 * DAY) - i * (4.5 * HOUR),
  reactions: i % 6 === 0 ? [["👍", "phuong"]] : [],
}));
prependedTotal += await prependOlderHistory(grpSwiftDev, swiftOlderEntries);

// Lịch sử sâu cho hội thoại 1-1 với Nguyễn Minh Tuấn (+46 tin nhắn)
const pairTuan = [String(primaryUser._id), String(uMap.get("tuan")._id)].sort().join(":");
const convTuan = await Conversation.findOne({ type: "direct", directKey: pairTuan });
const tuanOlderScript = [
  ["tuan", "Thư ơi, tuần này môn CSDL Phi Quan Hệ thầy giao chọn đề tài rồi, ông có ý tưởng gì chưa?"],
  ["me", "Mình đang nghĩ làm ứng dụng Web Chat tích hợp AI nhóm trên MongoDB, thấy vừa sát thực tế vừa khai thác được thế mạnh NoSQL."],
  ["tuan", "Nghe cuốn quá! MongoDB lưu tin nhắn phân trang theo seq và metadata tệp là đúng bài luôn."],
  ["me", "Ừa, còn có thể làm thêm Replica Set để demo Multi-Document Transaction cho những luồng quan trọng như đăng ký OTP hay chuyển trưởng nhóm."],
  ["tuan", "Thế để mình rủ thêm Hà, Nam, Linh, Bảo với Ánh vào chung nhóm 7 người làm cho hoành tráng nhé."],
  ["me", "Quá ổn, mỗi bạn phụ trách 1–2 phân hệ theo kiến trúc package-by-feature là không bị xung đột code Git."],
  ["tuan", "Ông khởi tạo repo Git với nhánh dev trước đi, mình lo dựng compose.yaml và script chạy MongoDB Windows."],
  ["me", "Xong repo rồi nhé Tuấn, mình đã cấu hình xong Express 5 + Mongoose 9 + Vite 8."],
  ["tuan", "Mình vừa pull nhánh dev về chạy thử npm run db:start thấy lên cổng 27018 ngon lành, không đụng cổng 27017 mặc định của máy."],
  ["me", "Đỡ sợ ảnh hưởng dữ liệu môn khác đang chạy trên 27017."],
  ["tuan", "Chỗ mật khẩu mình thống nhất dùng bcrypt cost 12 và giới hạn tối đa 72 byte UTF-8 đúng chuẩn bcrypt nha."],
  ["me", "Chuẩn luôn, mình đã thêm hàm passwordValue kiểm tra đủ chữ hoa, thường, số, ký tự đặc biệt và không khoảng trắng ở cả frontend lẫn backend."],
  ["tuan", "Còn SĐT Việt Nam nhớ chuẩn hóa hết về đầu +84 và chỉ nhận các đầu số di động 3, 5, 7, 8, 9 nha."],
  ["me", "Mình viết regex chuẩn hóa sẵn trong validation.js rồi, gõ 09... hay +849... đều khớp một mối."],
  ["tuan", "Tối nay ông có rảnh không mình call Discord review qua sơ đồ quan hệ 11 collections trước?"],
  ["me", "20h30 mình rảnh nha Tuấn, có gì gọi thẳng mình luôn."],
  ["tuan", "Hôm qua review xong thấy sạch hẳn, nhất là chỗ tách document_chunks ra collection riêng thay vì nhúng vào attachments."],
  ["me", "Đúng rồi, file dài vài trăm trang mà nhúng chunk vào attachment dễ phình document và chậm query danh sách tệp."],
  ["tuan", "Mình vừa test gửi email OTP qua Gmail App Password, nhận thư chỉ mất tầm 2 giây!"],
  ["me", "Nhanh thế là lúc chấm đồ án mở Gmail ra đọc mã 6 số trực tiếp trước mặt hội đồng cực kỳ thuyết phục."],
  ["tuan", "Ông kiểm tra giúp mình PR #2 phần tìm kiếm tin nhắn tiếng Việt không dấu với nhé."],
  ["me", "Mình vừa đọc code PR #2 rồi, xử lý escapeRegex rất cẩn thận nên không bị lỗi ReDoS khi gõ ký tự đặc biệt như (.*)."],
  ["tuan", "Cảm ơn ông, mình merge vào dev luôn nha."],
  ["me", "À phần AI hỏi tài liệu, khi người hỏi đặt câu hỏi không liên quan đến tài liệu trong nhóm thì phải trả lời rõ là không tìm thấy, không được bịa nội dung."],
  ["tuan", "Mình đã thêm bộ lọc minDocHits và câu thông báo rõ ràng kèm test cross-group isolation trong ai-group-features.mjs rồi."],
  ["me", "Hay lắm! Thêm nữa là khi thu hồi tin nhắn chứa file tài liệu thì phải xóa sạch chunk tương ứng trong document_chunks ngay."],
  ["tuan", "Đã có luôn trong PATCH /messages/:id và test xác nhận countDocuments === 0 sau thu hồi."],
  ["me", "Tuần sau thứ mấy mình rảnh để đi in báo cáo với cả nhóm nhỉ?"],
  ["tuan", "Chiều Thứ 4 mình trống tiết từ 15h, mình với Ánh chạy qua tiệm in cô Lan gần cổng sau in luôn."],
  ["me", "Ok chốt vậy nhé. Tiện thể hỏi cô Lan giá đóng bìa cứng mạ chữ vàng cho 3 cuốn nộp hội đồng luôn."],
  ["tuan", "Hôm qua mình mới hỏi rồi, tầm 80k một cuốn in màu cả sơ đồ ERD luôn nên 3 cuốn hết 240k."],
  ["me", "Giá hợp lý quá! Mình đã gửi file ảnh sơ đồ kiến trúc độ phân giải cao vào nhóm để Linh chèn cho nét."],
  ["tuan", "Mà công nhận giao diện mới của SwiftMsg nhìn khác hẳn bản đầu tiên luôn, bong bóng tin nhắn với thanh cảm xúc nhìn xịn y chang app thương mại."],
  ["me", "Ừa, logo máy bay giấy kết hợp tia chớp màu xanh da trời cũng nổi bật nữa."],
  ["tuan", "Hôm nay rảnh ông test thêm kịch bản đăng nhập Google với tài khoản đã tồn tại chưa?"],
  ["me", "Vừa chỉnh xong luôn Tuấn ơi, giờ bấm Đăng nhập Google mà email đã có tài khoản là tự liên kết rồi vào thẳng luôn, không bắt đăng nhập lại nữa."],
  ["tuan", "Quá mượt! Mình vừa thử với Gmail cá nhân thấy vào thẳng 1 giây."],
  ["me", "Tối nay mình kiểm tra lại danh sách câu hỏi dự phòng hội đồng hay hỏi về NoSQL như CAP theorem, sharding, oplog và transaction."],
  ["tuan", "Mình tổng hợp sẵn 15 câu hỏi vấn đáp thường gặp rồi, lát mình gửi lên nhóm Đồ Án cho cả team cùng đọc."],
  ["me", "Cảm ơn Tuấn nhiều nha! Có đồng đội ăn ý làm đồ án nhẹ nhàng hẳn."],
  ["tuan", "Haha cùng cố gắng lấy điểm A+ môn này thôi ông ơi!"],
  ["me", "Quyết tâm A+! Sáng mai gặp ở quán cà phê gần trường ôn lại kịch bản demo nhé."],
  ["tuan", "Chốt kèo 9h sáng mai!"],
  ["me", "Ok ngủ sớm giữ sức nha Tuấn."],
  ["tuan", "Ok ông, chúc ngủ ngon!"],
  ["me", "Chào buổi sáng, mình đang chuẩn bị ra quán đây."],
];

const tuanOlderEntries = tuanOlderScript.map(([from, text], i) => ({
  from,
  text,
  agoMs: (12 * DAY) - i * (4.3 * HOUR),
  reactions: i % 8 === 0 ? [["👍", from === "me" ? "tuan" : "me"]] : [],
}));
prependedTotal += await prependOlderHistory(convTuan, tuanOlderEntries);

// 3. Tạo thêm 3 Nhóm mới (2 nhóm AI + 1 nhóm thường) & 10 hội thoại 1-1 mới + 3 Người lạ mới
const imgDevops = await createCardPng({
  title: "Pipeline CI/CD & Docker Compose Production",
  subtitle: "6 Container Services · Healthcheck tự động · Nginx SSL Ready",
  lines: [
    "mongodb + mongodb-init: Tự khởi tạo Replica Set rs0 khi container healthy",
    "redis: Append-only persistence cho BullMQ AI job queue",
    "server + worker: Chia sẻ chung volume uploads & biến môi trường",
    "client: Multi-stage Vite build phục vụ tĩnh qua Nginx gzip + WS proxy",
  ],
  accent: "#38BDF8",
  bg: "#0B1528",
});

const imgDalat = await createCardPng({
  title: "Kế hoạch Du Lịch Đà Lạt Sau Bảo Vệ Đồ Án",
  subtitle: "27/12 – 29/12/2026 (3 Ngày 2 Đêm) · Villa Thông Reo Phường 10",
  lines: [
    "Ngày 1: Di chuyển xe giường nằm đêm → Săn mây Cầu Đất → Lẩu gà lá é",
    "Ngày 2: Cafe Túi Mơ To → Đồi chè → Tiệc nướng BBQ sân vườn tại Villa",
    "Ngày 3: Chợ Đà Lạt mua đặc sản dâu tây, trà atiso → Về lại TP.HCM",
  ],
  accent: "#F43F5E",
  bg: "#26121C",
});

const docDevopsMd = Buffer.from(
`# Tài liệu Vận hành & Triển khai SwiftMsg bằng Docker
## 1. Quy trình khởi chạy Production
- Chạy lệnh: docker compose -f compose.prod.yaml up -d --build
- Cổng mặc định Nginx: 8080 (có thể đổi bằng biến WEB_PORT=80).
- Khi gắn tên miền HTTPS thật, thiết lập APP_NODE_ENV=production và CLIENT_ORIGIN=https://swiftmsg.vn để bật cờ Secure cho Refresh Token cookie.

## 2. Giám sát & Sao lưu cơ sở dữ liệu
- Endpoint kiểm tra sức khỏe hệ thống: GET /api/health trả về trạng thái database, redis và storage driver.
- Sao lưu định kỳ MongoDB hàng ngày lúc 02:00 sáng bằng mongodump --oplog để đảm bảo tính nhất quán theo điểm thời gian (point-in-time recovery).
- Giới hạn kích thước JSON payload API là 64KB và rate limit riêng cho luồng OTP (30 lần/giờ/IP) và đăng nhập (40 lần/15 phút/IP).
`,
  "utf8",
);

const docInternTxt = Buffer.from(
`TỔNG HỢP LỘ TRÌNH THỰC TẬP FULLSTACK DEVELOPER 2026
1. Tuần 1-2: Làm quen codebase React 19, Express, MongoDB, quy trình Git Flow và Code Review.
2. Tuần 3-4: Xây dựng các REST API chuẩn hóa validation, viết unit/integration test tự động đạt độ phủ tối thiểu 80%.
3. Tuần 5-8: Tối ưu hiệu năng truy vấn cơ sở dữ liệu, sử dụng Redis cache/queue và triển khai dịch vụ với Docker.
Mentor hướng dẫn kỹ thuật: Anh Trần Quốc Khánh (Tech Lead CloudVN).
Lịch họp Daily Standup: 09:15 sáng từ Thứ 2 đến Thứ 6 hàng tuần.
`,
  "utf8",
);

async function createAndFillGroup({ name, aiEnabled, ownerKey, memberKeys, avatarColors, avatarLabel, entries, unreadTail = 0 }) {
  if (await Conversation.exists({ type: "group", name })) return 0;
  const owner = uMap.get(ownerKey) || primaryUser;
  const conv = await Conversation.create({
    type: "group",
    name,
    aiEnabled,
    ...(aiEnabled ? { aiEnabledAt: ago(7 * DAY) } : {}),
    createdBy: owner._id,
    nextSeq: 0,
  });
  const buf = await createAvatarBuffer(avatarLabel, avatarColors[0], avatarColors[1]);
  const objectKey = randomUUID() + ".webp";
  await storage.putObject({ key: objectKey, body: buf, contentType: "image/webp" });
  const avAtt = await Attachment.create({
    uploadedBy: owner._id,
    conversationId: conv._id,
    purpose: "avatar",
    objectKey,
    originalName: "group-avatar.webp",
    mimeType: "image/webp",
    sizeBytes: buf.length,
    status: "ready",
  });
  conv.avatarKey = String(avAtt._id);
  await conv.save();

  const keys = [...new Set([ownerKey, ...memberKeys])].filter((k) => uMap.has(k));
  await ConversationMember.create(
    keys.map((k) => ({
      conversationId: conv._id,
      userId: uMap.get(k)._id,
      role: k === ownerKey ? "owner" : "member",
      status: "active",
      joinedAt: ago(7 * DAY),
    })),
  );

  let seq = 0;
  let lastMsg = null;
  for (const item of entries) {
    seq += 1;
    const sender = uMap.get(item.from) || primaryUser;
    const createdAt = ago(item.agoMs);
    let msg;
    if (item.file) {
      const fKey = randomUUID();
      await storage.putObject({ key: fKey, body: item.file.buffer, contentType: item.file.mimeType });
      msg = await Message.create({
        conversationId: conv._id,
        senderId: sender._id,
        seq,
        clientMessageId: `ext-${conv._id}-${seq}-${randomUUID().slice(0, 8)}`,
        type: "attachment",
        content: item.file.filename,
        normalizedContent: normalizeVietnamese(item.file.filename),
        createdAt,
        updatedAt: createdAt,
      });
      const att = await Attachment.create({
        uploadedBy: sender._id,
        conversationId: conv._id,
        messageId: msg._id,
        purpose: "message",
        objectKey: fKey,
        originalName: item.file.filename,
        mimeType: item.file.mimeType,
        sizeBytes: item.file.buffer.length,
        status: "attached",
        aiIndexStatus: aiEnabled ? "pending" : "none",
        createdAt,
        updatedAt: createdAt,
      });
      if (aiEnabled && item.indexForAi) {
        await indexGroupDocument({ groupId: conv._id, fileId: att._id, messageId: msg._id });
      }
    } else {
      msg = await Message.create({
        conversationId: conv._id,
        senderId: sender._id,
        seq,
        clientMessageId: `ext-${conv._id}-${seq}-${randomUUID().slice(0, 8)}`,
        type: "text",
        content: item.text,
        normalizedContent: normalizeVietnamese(item.text),
        createdAt,
        updatedAt: createdAt,
      });
    }
    if (item.pin) {
      await MessagePin.findOneAndUpdate(
        { messageId: msg._id },
        { $setOnInsert: { conversationId: conv._id, messageId: msg._id, pinnedBy: sender._id, pinnedAt: createdAt } },
        { upsert: true },
      );
    }
    lastMsg = msg;
  }
  await Conversation.updateOne({ _id: conv._id }, { $set: { nextSeq: seq, lastMessageId: lastMsg._id, lastMessageAt: lastMsg.createdAt } });
  await ConversationMember.updateOne({ conversationId: conv._id, userId: primaryUser._id }, { $set: { lastReadSeq: Math.max(0, seq - unreadTail), lastReadAt: lastMsg.createdAt } });
  await ConversationMember.updateMany({ conversationId: conv._id, userId: { $ne: primaryUser._id } }, { $set: { lastReadSeq: seq, lastReadAt: lastMsg.createdAt } });
  return seq;
}

let addedExtraMsgs = 0;

addedExtraMsgs += await createAndFillGroup({
  name: "Thiết Kế Hệ Thống & DevOps",
  aiEnabled: true,
  ownerKey: "phuc",
  memberKeys: ["me", "tuan", "loc", "duy", "son", "cuong"],
  avatarColors: ["#0284C7", "#0F172A"],
  avatarLabel: "DO",
  unreadTail: 3,
  entries: [
    { from: "phuc", text: "Gửi anh em tài liệu hướng dẫn vận hành Docker Compose Production & backup MongoDB oplog mới nhất nhé.", agoMs: 5 * DAY },
    { from: "phuc", file: { filename: "Huong_dan_Van_hanh_Docker_SwiftMsg.md", mimeType: "text/markdown", buffer: docDevopsMd }, indexForAi: true, pin: true, agoMs: 4 * DAY + 23 * HOUR },
    { from: "loc", file: { filename: "Pipeline_Docker_Production.png", mimeType: "image/png", buffer: imgDevops }, agoMs: 4 * DAY + 12 * HOUR },
    { from: "duy", text: "Chốt chạy backup mongodump --oplog định kỳ lúc 02:00 sáng hàng ngày để không ảnh hưởng giờ cao điểm nha anh em.", agoMs: 3 * DAY + 5 * HOUR, pin: true },
    { from: "son", text: "Mình vừa xem tài liệu tối ưu kết nối Docker Compose healthcheck: https://docs.docker.com/compose/", agoMs: 2 * DAY + 6 * HOUR },
    { from: "me", text: "Cảm ơn Sơn! Trong compose.prod.yaml mình cũng đặt depends_on condition service_healthy cho cả mongodb và redis rồi.", agoMs: 1 * DAY + 8 * HOUR },
    { from: "cuong", text: "Mình vừa benchmark Nginx reverse proxy phục vụ 500 kết nối Socket.IO đồng thời, RAM container chỉ tốn dưới 45MB!", agoMs: 5 * HOUR },
    { from: "phuc", text: "Quá tối ưu! Tuần sau mình thêm chứng chỉ Let's Encrypt HTTPS lên domain staging nữa là hoàn chỉnh.", agoMs: 2 * HOUR },
    { from: "loc", text: "Nhớ đặt APP_NODE_ENV=production khi lên HTTPS để Refresh Token cookie tự bật Secure nha mọi người.", agoMs: 50 * MIN },
  ],
});

addedExtraMsgs += await createAndFillGroup({
  name: "Thực Tập Fullstack 2026",
  aiEnabled: true,
  ownerKey: "me",
  memberKeys: ["nhi", "thao", "my", "ngan", "chi"],
  avatarColors: ["#6366F1", "#4338CA"],
  avatarLabel: "FS",
  unreadTail: 2,
  entries: [
    { from: "me", text: "Chào mọi người, mình lập nhóm để cùng chia sẻ tài liệu phỏng vấn và lộ trình thực tập Fullstack 2026 nhé!", agoMs: 4 * DAY },
    { from: "me", file: { filename: "Lo_trinh_Thuc_tap_Fullstack_2026.txt", mimeType: "text/plain", buffer: docInternTxt }, indexForAi: true, pin: true, agoMs: 3 * DAY + 23 * HOUR },
    { from: "nhi", text: "Cảm ơn Thư nhiều! Chỗ chuẩn bị câu hỏi về RESTful API và độ phủ test 80% rất sát đề phỏng vấn các công ty product luôn.", agoMs: 3 * DAY + 5 * HOUR },
    { from: "thao", text: "Mọi người nhớ tham khảo thêm tài liệu Node.js chính chủ bản 22 LTS: https://nodejs.org/en/docs", agoMs: 2 * DAY + 9 * HOUR },
    { from: "my", text: "Chốt tối Thứ 3 hàng tuần 20:30 cả nhóm mở phỏng vấn thử (mock interview) 45 phút cho quen tâm lý nhé!", agoMs: 1 * DAY + 11 * HOUR, pin: true },
    { from: "ngan", text: "Mình đăng ký làm ứng viên phỏng vấn thử đầu tiên tuần này nha, chủ đề thiết kế hệ thống Chat & MongoDB!", agoMs: 3 * HOUR },
    { from: "chi", text: "Ok Ngân, mình chuẩn bị sẵn bộ 10 câu hỏi tình huống thực tế về index và WebSocket cho buổi tối Thứ 3.", agoMs: 1 * HOUR + 5 * MIN },
  ],
});

addedExtraMsgs += await createAndFillGroup({
  name: "Du Lịch Đà Lạt Sau Bảo Vệ 🌲",
  aiEnabled: false,
  ownerKey: "nhi",
  memberKeys: ["me", "tuan", "ha", "linh", "vy", "thao", "duy"],
  avatarColors: ["#F43F5E", "#9F1239"],
  avatarLabel: "ĐL",
  unreadTail: 1,
  entries: [
    { from: "nhi", text: "Bảo vệ đồ án xong ngày 24/12 là cả nhóm lên xe đi Đà Lạt ăn mừng luôn nha mấy bạn ơi! 🌲✨", agoMs: 3 * DAY + 4 * HOUR },
    { from: "nhi", file: { filename: "Lich_trinh_Da_Lat_3N2D.png", mimeType: "image/png", buffer: imgDalat }, pin: true, agoMs: 3 * DAY + 3.8 * HOUR },
    { from: "vy", text: "Villa Thông Reo Phường 10 có sân BBQ rộng nhìn thẳng đồi thông đẹp xỉu luôn, cọc sớm kẻo cuối năm hết phòng!", agoMs: 2 * DAY + 10 * HOUR },
    { from: "me", text: "Chốt đi ngày 27/12 đến 29/12 nha, để mình đặt vé xe giường nằm khứ hồi cho cả 8 người luôn.", agoMs: 2 * DAY + 4 * HOUR },
    { from: "ha", text: "Mọi người nhớ mang áo khoác dày nhé, cuối tháng 12 Đà Lạt tối xuống tầm 12 độ đó!", agoMs: 1 * DAY + 5 * HOUR },
    { from: "duy", text: "Mình lo mang máy ảnh mirrorless chụp hình sống ảo miễn phí cho cả hội nha 📸", agoMs: 4 * HOUR },
  ],
});

// 4. Tạo thêm 10 hội thoại 1-1 mới + 3 Người lạ mới
const EXTRA_DIRECTS = [
  {
    key: "mentor",
    unreadTail: 1,
    msgs: [
      { from: "me", text: "Em chào thầy Minh ạ. Nhóm em đã hoàn tất hệ thống SwiftMsg (Chat Realtime + AI nhóm trên MongoDB Replica Set) kèm 10 bộ kiểm thử tự động ạ.", agoMs: 3 * DAY + 6 * HOUR },
      { from: "mentor", text: "Chào Thư, thầy đã xem qua kho mã nguồn và báo cáo tiến độ tuần 12 của nhóm. Phần kiến trúc phân tách module và transaction khá bài bản.", agoMs: 3 * DAY + 4 * HOUR },
      { from: "me", text: "Dạ em cảm ơn thầy ạ. Em có bổ sung thêm tính năng Quên mật khẩu qua OTP email và giao diện nhắn tin mới theo phản hồi buổi hướng dẫn trước ạ.", agoMs: 2 * DAY + 7 * HOUR },
      { from: "mentor", text: "Tốt lắm! Nhóm nhớ chuẩn bị kỹ phần giải thích chỉ mục (compound index, partial unique index, TTL index) và demo trực tiếp cả trường hợp lỗi mạng hoặc thu hồi tài liệu nhé.", agoMs: 1 * DAY + 5 * HOUR },
      { from: "me", text: "Dạ vâng, nhóm em đã lên kịch bản demo chi tiết 15 phút và chạy thử mượt mà hết rồi ạ.", agoMs: 1 * DAY + 4 * HOUR },
      { from: "mentor", text: "Hẹn gặp nhóm em lúc 08:30 sáng Thứ 5 ngày 24/12 tại phòng C302 nhé. Chúc cả nhóm bảo vệ đạt kết quả cao!", agoMs: 2 * HOUR + 20 * MIN },
    ],
  },
  {
    key: "phuc",
    unreadTail: 0,
    msgs: [
      { from: "phuc", text: "Thư ơi cấu hình Nginx trong dự án ông chạy ngon lắm, mình học được cách proxy Upgrade cho Socket.IO luôn.", agoMs: 2 * DAY + 3 * HOUR },
      { from: "me", text: "Có gì cần hỏi về compose.prod.yaml cứ nhắn mình nhé Phúc!", agoMs: 2 * DAY + 2 * HOUR },
    ],
  },
  {
    key: "nhi",
    unreadTail: 0,
    msgs: [
      { from: "nhi", text: "Thư ơi mình vừa chốt cọc Villa Đà Lạt 1.500.000đ rồi nhé, chia ra mỗi người có 350k tiền ở cho 2 đêm quá rẻ!", agoMs: 1 * DAY + 9 * HOUR },
      { from: "me", text: "Quá đỉnh Nhi ơi, để mình chuyển khoản phần mình liền nha!", agoMs: 1 * DAY + 8 * HOUR },
    ],
  },
  {
    key: "loc",
    unreadTail: 0,
    msgs: [
      { from: "loc", text: "Ông có tài liệu về Redis BullMQ retry backoff không gửi mình tham khảo với.", agoMs: 2 * DAY + 11 * HOUR },
      { from: "me", text: "Gửi Lộc link tài liệu mình hay đọc nè: https://docs.bullmq.io/guide/retrying-failing-jobs", agoMs: 2 * DAY + 10 * HOUR },
    ],
  },
  {
    key: "thao",
    unreadTail: 0,
    msgs: [
      { from: "thao", text: "Tối mai Thảo gửi bạn xem thử CV mới thiết kế lại giúp mình góp ý phần mô tả dự án nhé.", agoMs: 1 * DAY + 15 * HOUR },
      { from: "me", text: "Ok Thảo, cứ gửi file PDF thẳng qua đây mình đọc rồi góp ý chi tiết cho.", agoMs: 1 * DAY + 14 * HOUR },
    ],
  },
  {
    key: "duy",
    unreadTail: 0,
    msgs: [
      { from: "duy", text: "Hôm đi Đà Lạt nhớ dậy sớm 5h đi săn mây Cầu Đất nha ông, giờ đó chụp lên hình bao đẹp!", agoMs: 16 * HOUR },
      { from: "me", text: "Nhất trí Duy ơi, hẹn 5 cái báo thức luôn haha.", agoMs: 15 * HOUR },
    ],
  },
  {
    key: "my",
    unreadTail: 0,
    msgs: [
      { from: "my", text: "Cảm ơn Thư đã hướng dẫn cách xử lý lỗi CORS cookie HttpOnly hôm qua nhé, dự án mình chạy được rồi!", agoMs: 1 * DAY + 2 * HOUR },
      { from: "me", text: "Không có gì đâu My, nhớ bật withCredentials: true ở Axios và credentials: true ở CORS backend là chuẩn.", agoMs: 1 * DAY + 1 * HOUR },
    ],
  },
  {
    key: "son",
    unreadTail: 0,
    msgs: [
      { from: "son", text: "Cuối tuần rảnh làm ván cầu lông không Thư ơi?", agoMs: 11 * HOUR },
      { from: "me", text: "Chiều Chủ Nhật 17h sân quận 7 mình rảnh đó Sơn!", agoMs: 10 * HOUR },
    ],
  },
  {
    key: "ngan",
    unreadTail: 0,
    msgs: [
      { from: "ngan", text: "Tối Thứ 3 nhớ hỗ trợ mình buổi mock interview nhóm Thực Tập Fullstack nha Thư.", agoMs: 7 * HOUR },
      { from: "me", text: "Chắc chắn rồi Ngân, mình chuẩn bị sẵn câu hỏi về MongoDB và REST API luôn.", agoMs: 6 * HOUR + 30 * MIN },
    ],
  },
  {
    key: "chi",
    unreadTail: 0,
    msgs: [
      { from: "chi", text: "Bạn gửi giúp mình slide giới thiệu tổng quan nhóm hôm workshop thứ 7 nhé.", agoMs: 9 * HOUR },
      { from: "me", text: "Ok Chi, lát tổng hợp xong mình gửi thẳng lên nhóm CLB luôn.", agoMs: 8 * HOUR + 40 * MIN },
    ],
  },
  // 3 Người lạ mới
  {
    key: "shop",
    unreadTail: 1,
    msgs: [
      { from: "shop", text: "Chào bạn Văn Thư, đơn đặt bàn phím cơ không dây và cáp USB-C của bạn tại GearVN đã sẵn sàng tại chi nhánh Quận 7. Bạn có thể ghé nhận trong khung 09:00–21:00 hôm nay ạ.", agoMs: 2 * HOUR + 15 * MIN },
    ],
  },
  {
    key: "in",
    unreadTail: 1,
    msgs: [
      { from: "in", text: "Cô Lan tiệm in đây cháu ơi, 3 cuốn báo cáo đồ án bìa cứng mạ chữ vàng của nhóm cháu cô đã đóng xong đẹp lắm rồi, chiều nay qua lấy lúc nào cũng được nhé!", agoMs: 1 * HOUR + 20 * MIN },
    ],
  },
  {
    key: "mentor2",
    unreadTail: 1,
    msgs: [
      { from: "mentor2", text: "Chào Thư, anh Khánh Tech Lead bên CloudVN đây. Hôm trước thấy bài chia sẻ về hệ thống Chat + AI RAG trên MongoDB của em rất chất lượng. Cuối tháng này bên anh có buổi Tech Talk, nếu em quan tâm giao lưu thì nhắn anh nhé!", agoMs: 55 * MIN },
    ],
  },
];

for (const d of EXTRA_DIRECTS) {
  const other = uMap.get(d.key);
  if (!other) continue;
  const pair = [String(primaryUser._id), String(other._id)].sort();
  const directKey = pair.join(":");
  if (await Conversation.exists({ type: "direct", directKey })) continue;
  const conv = await Conversation.create({ type: "direct", directKey, createdBy: other._id, nextSeq: 0 });
  await ConversationMember.create([
    { conversationId: conv._id, userId: primaryUser._id, role: "member" },
    { conversationId: conv._id, userId: other._id, role: "member" },
  ]);
  let seq = 0;
  let lastMsg = null;
  for (const m of d.msgs) {
    seq += 1;
    const sender = uMap.get(m.from) || other;
    const createdAt = ago(m.agoMs);
    lastMsg = await Message.create({
      conversationId: conv._id,
      senderId: sender._id,
      seq,
      clientMessageId: `extd-${conv._id}-${seq}-${randomUUID().slice(0, 8)}`,
      type: "text",
      content: m.text,
      normalizedContent: normalizeVietnamese(m.text),
      createdAt,
      updatedAt: createdAt,
    });
    addedExtraMsgs++;
  }
  await Conversation.updateOne({ _id: conv._id }, { $set: { nextSeq: seq, lastMessageId: lastMsg._id, lastMessageAt: lastMsg.createdAt } });
  await ConversationMember.updateOne({ conversationId: conv._id, userId: primaryUser._id }, { $set: { lastReadSeq: Math.max(0, seq - d.unreadTail), lastReadAt: lastMsg.createdAt } });
  await ConversationMember.updateOne({ conversationId: conv._id, userId: other._id }, { $set: { lastReadSeq: seq, lastReadAt: lastMsg.createdAt } });
}

console.log("EXTENDED DATASET SUMMARY:");
console.log(
  JSON.stringify(
    {
      totalUsers: await User.countDocuments(),
      totalFriendships: await Friendship.countDocuments(),
      totalConversations: await Conversation.countDocuments(),
      totalMessages: await Message.countDocuments(),
      prependedHistoricalMessages: prependedTotal,
      addedNewConversationMessages: addedExtraMsgs,
      totalAttachments: await Attachment.countDocuments(),
      totalAiDocumentChunks: await DocumentChunk.countDocuments(),
      totalPins: await MessagePin.countDocuments(),
    },
    null,
    2,
  ),
);
await mongoose.disconnect();
