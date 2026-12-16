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
  GroupJoinRequest,
  Message,
  Attachment,
  MessagePin,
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

// ---------- 1. Tạo ảnh WebP / PNG thật sắc nét bằng sharp ----------
function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function createAvatarBuffer(initials, bg1, bg2) {
  const svg = `<svg width="256" height="256" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="256" height="256" rx="128" fill="url(#g)"/>
    <circle cx="204" cy="52" r="46" fill="#ffffff" fill-opacity="0.14"/>
    <circle cx="48" cy="212" r="64" fill="#000000" fill-opacity="0.08"/>
    <text x="128" y="148" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="88" font-weight="700" fill="#ffffff">${escapeXml(initials)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}

async function createIllustrationPng({ title, subtitle, lines, accent = "#0284C7", bg = "#0F172A" }) {
  const rows = lines
    .map(
      (line, idx) =>
        `<rect x="52" y="${195 + idx * 54}" width="696" height="40" rx="10" fill="#ffffff" fill-opacity="0.08"/>
         <circle cx="76" cy="${215 + idx * 54}" r="6" fill="${accent}"/>
         <text x="98" y="${221 + idx * 54}" font-family="Segoe UI, Arial, sans-serif" font-size="18" fill="#E2E8F0">${escapeXml(line)}</text>`,
    )
    .join("");
  const svg = `<svg width="800" height="480" viewBox="0 0 800 480" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="cardBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="#1E293B"/>
      </linearGradient>
    </defs>
    <rect width="800" height="480" rx="22" fill="url(#cardBg)"/>
    <circle cx="720" cy="70" r="140" fill="${accent}" fill-opacity="0.18"/>
    <circle cx="110" cy="430" r="120" fill="${accent}" fill-opacity="0.12"/>
    <rect x="52" y="44" width="144" height="30" rx="15" fill="${accent}" fill-opacity="0.24"/>
    <text x="124" y="64" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#BAE6FD">SWIFTMSG</text>
    <text x="52" y="122" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF">${escapeXml(title)}</text>
    <text x="52" y="158" font-family="Segoe UI, Arial, sans-serif" font-size="17" fill="#94A3B8">${escapeXml(subtitle)}</text>
    ${rows}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---------- 2. Danh sách 24 người dùng Việt Nam tự nhiên ----------
const REAL_PEOPLE = [
  // Bạn bè thân thiết & đồng đội đồ án (18 người)
  { key: "tuan", name: "Nguyễn Minh Tuấn", phone: "+84912483901", email: "minhtuan.nguyen@gmail.com", colors: ["#0EA5E9", "#0369A1"], rel: "friend" },
  { key: "ha", name: "Trần Thu Hà", phone: "+84983741205", email: "thuha.tran24@gmail.com", colors: ["#EC4899", "#BE185D"], rel: "friend" },
  { key: "nam", name: "Lê Hoàng Nam", phone: "+84904512876", email: "hoangnam.le@gmail.com", colors: ["#10B981", "#047857"], rel: "friend" },
  { key: "linh", name: "Phạm Khánh Linh", phone: "+84976238410", email: "khanhlinh.pham@gmail.com", colors: ["#8B5CF6", "#6D28D9"], rel: "friend" },
  { key: "bao", name: "Đỗ Quốc Bảo", phone: "+84938194720", email: "quocbao.do99@gmail.com", colors: ["#F59E0B", "#B45309"], rel: "friend" },
  { key: "anh", name: "Vũ Ngọc Ánh", phone: "+84961827345", email: "ngocanh.vu@gmail.com", colors: ["#06B6D4", "#0E7490"], rel: "friend" },
  { key: "huy", name: "Bùi Gia Huy", phone: "+84945619283", email: "giahuy.bui@gmail.com", colors: ["#3B82F6", "#1D4ED8"], rel: "friend" },
  { key: "vy", name: "Đặng Thảo Vy", phone: "+84918372649", email: "thaovy.dang@gmail.com", colors: ["#F43F5E", "#BE123C"], rel: "friend" },
  { key: "manh", name: "Hoàng Đức Mạnh", phone: "+84987654129", email: "ducmanh.hoang@gmail.com", colors: ["#14B8A6", "#0F766E"], rel: "friend" },
  { key: "phuong", name: "Ngô Phương Anh", phone: "+84903284715", email: "phuonganh.ngo@gmail.com", colors: ["#6366F1", "#4338CA"], rel: "friend" },
  { key: "tung", name: "Phan Thanh Tùng", phone: "+84971928364", email: "thanhtung.phan@gmail.com", colors: ["#0284C7", "#075985"], rel: "friend" },
  { key: "tram", name: "Lý Bảo Trâm", phone: "+84934817265", email: "baotram.ly@gmail.com", colors: ["#D946EF", "#A21CAF"], rel: "friend" },
  { key: "dat", name: "Trịnh Công Đạt", phone: "+84965432817", email: "congdat.trinh@gmail.com", colors: ["#059669", "#065F46"], rel: "friend" },
  { key: "yen", name: "Dương Hải Yến", phone: "+84915628394", email: "haiyen.duong@gmail.com", colors: ["#EA580C", "#9A3412"], rel: "friend" },
  { key: "truong", name: "Mai Xuân Trường", phone: "+84982341567", email: "xuantruong.mai@gmail.com", colors: ["#2563EB", "#1E40AF"], rel: "friend" },
  { key: "khoi", name: "Võ Minh Khôi", phone: "+84908761234", email: "minhkhoi.vo@gmail.com", colors: ["#0891B2", "#155E75"], rel: "friend" },
  { key: "duyen", name: "Hồ Mỹ Duyên", phone: "+84979451238", email: "myduyen.ho@gmail.com", colors: ["#DB2777", "#9D174D"], rel: "friend" },
  { key: "vinh", name: "Chu Quang Vinh", phone: "+84936781249", email: "quangvinh.chu@gmail.com", colors: ["#4F46E5", "#3730A3"], rel: "friend" },
  // 3 lời mời kết bạn gửi tới tài khoản chính (incoming pending)
  { key: "quynh", name: "Tạ Như Quỳnh", phone: "+84919283746", email: "nhuquynh.ta@gmail.com", colors: ["#E11D48", "#9F1239"], rel: "incoming" },
  { key: "khang", name: "Lương Gia Khang", phone: "+84984512390", email: "giakhang.luong@gmail.com", colors: ["#0D9488", "#115E59"], rel: "incoming" },
  { key: "thinh", name: "Tô Quốc Thịnh", phone: "+84906723841", email: "quocthinh.to@gmail.com", colors: ["#7C3AED", "#5B21B6"], rel: "incoming" },
  // 4 người lạ nhắn tin thực tế (stranger)
  { key: "ship", name: "Nguyễn Văn Hùng (Giao Hàng Nhanh)", phone: "+84972348190", email: "vanhung.ghn@gmail.com", colors: ["#F97316", "#C2410C"], rel: "stranger" },
  { key: "hr", name: "Lê Thị Mai Chi (HR TechCorp)", phone: "+84939812745", email: "maichi.hr@techcorp.vn", colors: ["#0284C7", "#0369A1"], rel: "stranger" },
  { key: "sv", name: "Phạm Đức Thắng (K24 CNTT)", phone: "+84968123497", email: "ducthang.k24@gmail.com", colors: ["#16A34A", "#166534"], rel: "stranger" },
  { key: "tro", name: "Chú Hải — Quản Lý Nhà Trọ Quận 7", phone: "+84914728395", email: "chuhai.nhatroq7@gmail.com", colors: ["#64748B", "#334155"], rel: "stranger" },
];

function getInitials(name) {
  const clean = name.replace(/\(.*?\)/g, "").replace(/—.*/g, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return (parts[0] || "U").slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const passwordHash = await bcrypt.hash("SwiftMsg@2026", 10);

// Tìm tài khoản chính hiện tại của chủ máy
let primaryUser =
  (await User.findOne({ email: "zore23092005@gmail.com" })) ||
  (await User.findOne({}).sort({ createdAt: 1 }));

if (!primaryUser) {
  primaryUser = await User.create({
    displayName: "Văn Thư",
    phone: "+84931992872",
    email: "zore23092005@gmail.com",
    passwordHash,
    emailVerifiedAt: ago(30 * DAY),
  });
}

const secondOwner = await User.findOne({ email: "vanthu@gmail.com" });

// Đảm bảo user thật đã được tạo + có avatar sắc nét
const userMap = new Map();
userMap.set("me", primaryUser);
if (secondOwner) userMap.set("nga", secondOwner);

let createdUsersCount = 0;
for (const p of REAL_PEOPLE) {
  let u = await User.findOne({ $or: [{ email: p.email }, { phone: p.phone }] });
  if (!u) {
    u = await User.create({
      displayName: p.name,
      phone: p.phone,
      email: p.email,
      passwordHash,
      emailVerifiedAt: ago(20 * DAY),
    });
    createdUsersCount++;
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
  userMap.set(p.key, u);
}

// Helper tạo quan hệ bạn bè an toàn
async function ensureFriendship(userA, userB, status = "accepted", requester = userA) {
  const [userLowId, userHighId] = [String(userA._id), String(userB._id)].sort();
  await Friendship.findOneAndUpdate(
    { userLowId, userHighId },
    {
      $setOnInsert: {
        userLowId,
        userHighId,
        requestedBy: requester._id,
        status,
        requestedAt: ago(15 * DAY),
        ...(status === "accepted" ? { respondedAt: ago(14 * DAY) } : {}),
      },
    },
    { upsert: true },
  );
}

// Kết nối bạn bè giữa tài khoản chính (Văn Thư) & Thúy Nga + 18 người bạn
if (secondOwner) {
  await ensureFriendship(primaryUser, secondOwner, "accepted", primaryUser);
}
for (const p of REAL_PEOPLE) {
  const target = userMap.get(p.key);
  if (p.rel === "friend") {
    await ensureFriendship(primaryUser, target, "accepted", primaryUser);
    if (secondOwner) await ensureFriendship(secondOwner, target, "accepted", target);
  } else if (p.rel === "incoming") {
    await ensureFriendship(target, primaryUser, "pending", target);
  }
}
// Kết bạn chéo giữa một số thành viên trong nhóm để tạo mạng xã hội thực
for (const [k1, k2] of [
  ["tuan", "ha"], ["tuan", "nam"], ["tuan", "linh"], ["ha", "linh"],
  ["ha", "bao"], ["nam", "huy"], ["bao", "manh"], ["vy", "phuong"],
]) {
  await ensureFriendship(userMap.get(k1), userMap.get(k2), "accepted", userMap.get(k1));
}

// ---------- 3. Helpers tạo hội thoại & nạp tin nhắn, ảnh, tệp, phản ứng, ghim ----------
let totalMessagesAdded = 0;
let totalAttachmentsAdded = 0;
let totalConversationsCreated = 0;

async function ensureDirect(otherKey, { pinned = false, muted = false } = {}) {
  const other = userMap.get(otherKey);
  if (!other) return null;
  const pair = [String(primaryUser._id), String(other._id)].sort();
  const directKey = pair.join(":");
  let conv = await Conversation.findOne({ type: "direct", directKey });
  if (!conv) {
    conv = await Conversation.create({
      type: "direct",
      directKey,
      createdBy: primaryUser._id,
      nextSeq: 0,
    });
    await ConversationMember.create([
      {
        conversationId: conv._id,
        userId: primaryUser._id,
        role: "member",
        pinnedAt: pinned ? ago(2 * DAY) : undefined,
        muted,
      },
      {
        conversationId: conv._id,
        userId: other._id,
        role: "member",
      },
    ]);
    totalConversationsCreated++;
  }
  return conv;
}

async function ensureGroup({
  name,
  aiEnabled = false,
  ownerKey = "me",
  memberKeys = [],
  pinned = false,
  muted = false,
  avatarColors = ["#0EA5E9", "#0369A1"],
  avatarLabel = "GR",
}) {
  let conv = await Conversation.findOne({ type: "group", name });
  if (conv) return conv;
  const owner = userMap.get(ownerKey);
  conv = await Conversation.create({
    type: "group",
    name,
    aiEnabled,
    ...(aiEnabled ? { aiEnabledAt: ago(10 * DAY) } : {}),
    createdBy: owner._id,
    nextSeq: 0,
  });

  // Tạo avatar nhóm đẹp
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

  const uniqueKeys = [...new Set([ownerKey, ...memberKeys])];
  await ConversationMember.create(
    uniqueKeys.map((k) => {
      const u = userMap.get(k);
      return {
        conversationId: conv._id,
        userId: u._id,
        role: k === ownerKey ? "owner" : "member",
        status: "active",
        joinedAt: ago(10 * DAY),
        ...(k === "me" && pinned ? { pinnedAt: ago(1 * DAY) } : {}),
        ...(k === "me" && muted ? { muted: true } : {}),
      };
    }),
  );
  totalConversationsCreated++;
  return conv;
}

async function populateConversation(conv, entries, { unreadTail = 0, otherSeenAll = true } = {}) {
  if (!conv) return;
  const existingCount = await Message.countDocuments({ conversationId: conv._id });
  if (existingCount >= 10) return; // Tránh chèn trùng nếu chạy script nhiều lần

  let seq = conv.nextSeq || 0;
  const createdMsgs = [];
  let lastMsg = null;

  for (const item of entries) {
    seq += 1;
    const sender = userMap.get(item.from);
    const createdAt = ago(item.agoMs);
    const replyToId =
      typeof item.replyIndex === "number" && createdMsgs[item.replyIndex]
        ? createdMsgs[item.replyIndex]._id
        : undefined;
    const mentions = (item.mentions || [])
      .map((k) => userMap.get(k)?._id)
      .filter(Boolean);
    const reactions = (item.reactions || [])
      .map(([emoji, whoKey]) => {
        const who = userMap.get(whoKey);
        return who ? { emoji, userId: who._id } : null;
      })
      .filter(Boolean);

    let msg;
    if (item.file) {
      const { filename, mimeType, buffer } = item.file;
      const objectKey = randomUUID();
      await storage.putObject({ key: objectKey, body: buffer, contentType: mimeType });
      msg = await Message.create({
        conversationId: conv._id,
        senderId: sender._id,
        seq,
        clientMessageId: `seed-${conv._id}-${seq}-${randomUUID().slice(0, 8)}`,
        type: "attachment",
        content: filename,
        normalizedContent: normalizeVietnamese(filename),
        replyToId,
        reactions,
        createdAt,
        updatedAt: createdAt,
      });
      const att = await Attachment.create({
        uploadedBy: sender._id,
        conversationId: conv._id,
        messageId: msg._id,
        purpose: "message",
        objectKey,
        originalName: filename,
        mimeType,
        sizeBytes: buffer.length,
        status: "attached",
        aiIndexStatus: conv.type === "group" && conv.aiEnabled ? "pending" : "none",
        createdAt,
        updatedAt: createdAt,
      });
      totalAttachmentsAdded++;
      if (conv.type === "group" && conv.aiEnabled && item.indexForAi) {
        await indexGroupDocument({
          groupId: conv._id,
          fileId: att._id,
          messageId: msg._id,
        });
      }
    } else {
      msg = await Message.create({
        conversationId: conv._id,
        senderId: sender._id,
        seq,
        clientMessageId: `seed-${conv._id}-${seq}-${randomUUID().slice(0, 8)}`,
        type: item.type || "text",
        content: item.text,
        normalizedContent: normalizeVietnamese(item.text),
        replyToId,
        mentions,
        reactions,
        createdAt,
        updatedAt: createdAt,
      });
    }

    if (item.pin) {
      await MessagePin.findOneAndUpdate(
        { messageId: msg._id },
        {
          $setOnInsert: {
            conversationId: conv._id,
            messageId: msg._id,
            pinnedBy: sender._id,
            pinnedAt: createdAt,
          },
        },
        { upsert: true },
      );
    }

    createdMsgs.push(msg);
    lastMsg = msg;
    totalMessagesAdded++;
  }

  if (lastMsg) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextSeq: seq, lastMessageId: lastMsg._id, lastMessageAt: lastMsg.createdAt } },
    );
    const myReadSeq = Math.max(0, seq - unreadTail);
    await ConversationMember.updateOne(
      { conversationId: conv._id, userId: primaryUser._id },
      { $set: { lastReadSeq: myReadSeq, lastReadAt: lastMsg.createdAt } },
    );
    if (otherSeenAll) {
      await ConversationMember.updateMany(
        { conversationId: conv._id, userId: { $ne: primaryUser._id } },
        { $set: { lastReadSeq: seq, lastReadAt: lastMsg.createdAt } },
      );
    }
  }
}

// ---------- 4. Tạo các ảnh minh họa & tài liệu thật phong phú ----------
const imgArch = await createIllustrationPng({
  title: "Kiến trúc SwiftMsg Realtime & AI",
  subtitle: "React 19 · Express 5 · Socket.IO · MongoDB Replica Set · Redis BullMQ",
  lines: [
    "Gateway: Nginx Reverse Proxy + WebSocket Upgrade + JWT Bearer Auth",
    "Core Data: MongoDB 8 Replica Set (14 collections + Multi-doc Transaction)",
    "Storage: Cloudflare R2 S3 Presigned URL & Local Protected Stream",
    "AI Pipeline: BullMQ Worker + Document Chunker (.docx/.pdf/.md/.txt)",
  ],
  accent: "#0EA5E9",
  bg: "#0B192C",
});

const imgBench = await createIllustrationPng({
  title: "Báo cáo hiệu năng truy vấn tuần 12",
  subtitle: "Đo kiểm trên 50.000 tin nhắn & tìm kiếm tiếng Việt không dấu",
  lines: [
    "Gửi tin nhắn REST + Socket broadcast: trung bình 24ms (p95: 48ms)",
    "Tìm tin nhắn không dấu normalizedContent: 11ms với compound index",
    "Tải lịch sử 50 tin gần nhất theo cursor seq: 6ms",
    "AI Tóm tắt 30 tin chưa đọc + kiểm chứng nguồn: 1.2s",
  ],
  accent: "#10B981",
  bg: "#0B2420",
});

const imgUiZalo = await createIllustrationPng({
  title: "Thiết kế giao diện SwiftMsg v2.0",
  subtitle: "Bố cục 4 cột lấy cảm hứng Zalo PC + Tông màu Xanh da trời & Trắng",
  lines: [
    "Gom cụm bong bóng 5 phút, avatar trái, dải ngày và trạng thái Đã xem",
    "Thanh thả cảm xúc nhanh 6 biểu cảm + nhắc tên @mention trong nhóm",
    "Bảng thông tin hội thoại 1-1 & Nhóm: Lưới ảnh 3 cột, Tệp, Liên kết",
    "Trang Đăng nhập split-screen 50/50 kèm OTP Quên mật khẩu & Google",
  ],
  accent: "#38BDF8",
  bg: "#091E3A",
});

const imgWorkshop = await createIllustrationPng({
  title: "Workshop Thực chiến MongoDB & AI RAG",
  subtitle: "Thứ 7 ngày 19/12 · 08:30 – 11:30 · Hội trường B204",
  lines: [
    "Phần 1: Thiết kế Schema Phi Quan Hệ cho hệ thống Chat Realtime",
    "Phần 2: Tối ưu Compound Index, TTL và Transaction Replica Set",
    "Phần 3: Xây dựng Worker xử lý tài liệu & RAG trích dẫn tin gốc",
    "Quà tặng & Networking: Teabreak miễn phí cho thành viên CLB",
  ],
  accent: "#8B5CF6",
  bg: "#1E1238",
});

const imgCafe = await createIllustrationPng({
  title: "Hẹn Cà Phê Cuối Tuần — The Hidden Bean",
  subtitle: "Chủ Nhật 09:30 · 42 Nguyễn Đình Chiểu, Quận 3",
  lines: [
    "Không gian rộng, có ổ cắm & wifi mạnh để vừa tám vừa review slide",
    "Món gợi ý: Cold Brew Cam Sả, Matcha Latte đá ít ngọt, Bạc xỉu",
    "Gửi xe miễn phí ngay tầng hầm kế bên quán",
  ],
  accent: "#F59E0B",
  bg: "#2B1B0E",
});

const imgFootball = await createIllustrationPng({
  title: "Lịch Đá Bóng Tuần Này — Sân Chảo Lửa",
  subtitle: "Thứ 5 · 19:30 – 21:00 · Sân số 4 (Cỏ nhân tạo 7 người)",
  lines: [
    "Đội Áo Xanh: Văn Thư, Minh Tuấn, Hoàng Nam, Gia Huy, Xuân Trường",
    "Đội Áo Trắng: Đức Mạnh, Quốc Bảo, Thanh Tùng, Công Đạt, Minh Khôi",
    "Tiền sân 560.000đ chia đều 10 người (~56k/người) · Nước đá đã đặt sẵn",
  ],
  accent: "#22C55E",
  bg: "#0A2615",
});

// Tài liệu thực tế chuyên sâu cho các Nhóm AI (để hỏi đáp RAG cực chuẩn!)
const docArchMd = Buffer.from(
`# Đặc tả Kiến trúc Hệ thống SwiftMsg (Đồ án CSDL Phi Quan Hệ)

## 1. Quyết định công nghệ đã chốt
- Cơ sở dữ liệu chính: MongoDB 8 chạy chế độ Replica Set (rs0) trên cổng 27018 để hỗ trợ Multi-Document Transaction cho đăng ký OTP, tạo nhóm tối thiểu 3 thành viên và chuyển quyền trưởng nhóm.
- Backend API: Node.js 22, Express 5, Mongoose 9 và Socket.IO 4.8.
- Lưu trữ ảnh và tệp: Tầng storage abstraction hỗ trợ Local filesystem (mặc định khi dev) và Cloudflare R2 tương thích S3 API (khi triển khai production). Giới hạn tệp đính kèm tối đa 20 MB, ảnh đại diện tối đa 5 MB được Sharp chuyển đổi sang WebP.
- Hàng đợi xử lý AI: Redis 7 kết hợp BullMQ Worker; có cơ chế tự động fallback xử lý nội bộ (inline) khi môi trường phát triển không chạy Redis.

## 2. Quy tắc bảo mật và phân quyền
- Mật khẩu băm bằng bcrypt cost 12; không lưu mật khẩu thô trong bất kỳ collection nào.
- Access Token JWT ký bằng HS256 có thời hạn 15 phút lưu trong bộ nhớ ứng dụng; Refresh Token lưu SHA-256 hash trong collection sessions và gửi qua cookie HttpOnly SameSite Strict.
- Quên mật khẩu yêu cầu xác minh OTP 6 chữ số gửi qua Gmail SMTP (hạn 5 phút, tối đa 5 lần thử), sau khi đổi mật khẩu thành công sẽ tự động thu hồi toàn bộ phiên đăng nhập cũ.
- Dữ liệu nhóm AI được cô lập tuyệt đối theo conversationId và kiểm tra membership + cờ aiEnabled trước mọi thao tác truy xuất.

## 3. Lịch mốc triển khai và bảo vệ đồ án
- Hạn chót đóng băng mã nguồn (Code Freeze): 22:00 ngày 20/12/2026.
- Hạn nộp báo cáo Word và slide thuyết trình: 17:00 ngày 22/12/2026 trên hệ thống LMS.
- Lịch bảo vệ chính thức trước hội đồng: 08:30 sáng Thứ 5 ngày 24/12/2026 tại phòng C302.
- Người phụ trách demo trực tiếp: Văn Thư (luồng chat realtime & bảo mật) và Nguyễn Minh Tuấn (luồng AI nhóm & tối ưu MongoDB).
`,
  "utf8",
);

const docMeetingTxt = Buffer.from(
`BIÊN BẢN HỌP NHÓM TUẦN 12 — ĐỒ ÁN CSDL PHI QUAN HỆ
Thời gian: 20:00 ngày 14/12/2026 (Họp trực tuyến)
Thành phần tham dự: Văn Thư (Trưởng nhóm), Nguyễn Minh Tuấn, Trần Thu Hà, Lê Hoàng Nam, Phạm Khánh Linh, Đỗ Quốc Bảo.

1. Đánh giá tiến độ hiện tại:
- Đã hoàn thành toàn bộ 10 bộ kiểm thử tự động từ UC01 đến UC20, tìm kiếm tiếng Việt không dấu, lưu trữ R2, Quên mật khẩu và 3 tính năng AI nhóm.
- Giao diện nhắn tin đã nâng cấp theo phong cách Zalo PC kết hợp bộ nhận diện SwiftMsg màu xanh da trời và trắng.

2. Các quyết định đã thống nhất:
- Chốt sử dụng MongoDB Replica Set local cổng 27018 cho buổi demo hội đồng để tránh rủi ro mất mạng Wi-Fi giảng đường, đồng thời chuẩn bị thêm bản cấu hình Docker Compose Production để trình diễn khả năng đóng gói.
- Chốt phân công viết báo cáo:
  + Chương 1 & 2 (Phân tích yêu cầu, ERD 14 collections): Trần Thu Hà và Phạm Khánh Linh.
  + Chương 3 (Thiết kế API, Socket.IO, bảo mật OTP/JWT): Văn Thư và Lê Hoàng Nam.
  + Chương 4 (AI RAG, tìm kiếm tiếng Việt, đánh giá hiệu năng): Nguyễn Minh Tuấn và Đỗ Quốc Bảo.
- Ngân sách in ấn báo cáo màu (3 cuốn bìa cứng): dự kiến 240.000đ, trích từ quỹ nhóm.
`,
  "utf8",
);

const docTestCsv = Buffer.from(
`Ma_Test,Phan_He,Mo_Ta_Kich_Ban,Ket_Qua_Mong_Doi,Nguoi_Phu_Trach
TC01,Xac_Thuc,Dang ky tai khoan bang email OTP 6 chu so va mat khau manh,Tao user trong transaction va tieu thu token mot lan,Van Thu
TC02,Xac_Thuc,Quen mat khau bang so dien thoai nhan OTP email va doi mat khau moi,Thu hoi toan bo phien cu va dang nhap duoc bang mat khau moi,Van Thu
TC03,Ban_Be,Nhan tin voi nguoi la va tra loi tin nhan khi chua ket ban,Hoi thoai giu nguyen o muc Nguoi la chi chuyen Chat chinh khi chap nhan ket ban,Tran Thu Ha
TC04,Nhom_UC20,Tao nhom tich hop AI voi it nhat 3 thanh vien ban be,Tao nhom va memberships trong transaction gan owner cho nguoi tao,Le Hoang Nam
TC05,Tim_Kiem,Tim kiem tieng Viet khong dau hop nhom khop voi Hop nhom va highlight vang,Tra ve dung tin nhan va loai tru tin da thu hoi,Pham Khanh Linh
TC06,AI_Nhom,Tai len tai lieu .md .txt .docx .pdf va hoi dap trich dan nguon,Worker tach doan luu document_chunks va AI tra loi kem ten tep trang doan,Nguyen Minh Tuan
`,
  "utf8",
);

const docDeployJson = Buffer.from(
  JSON.stringify(
    {
      service: "SwiftMsg Production Stack",
      version: "2.0.0",
      ports: { webNginx: 8080, backendApi: 5000, mongodb: 27018, redis: 6379 },
      limits: { maxAttachmentMB: 20, maxAvatarMB: 5, otpExpiresSec: 300, jwtAccessMin: 15 },
      aiConfig: { defaultGeminiModel: "gemini-2.5-flash", chunkSize: 800, chunkOverlap: 120, fallback: "extractive" },
    },
    null,
    2,
  ),
  "utf8",
);

const docSwiftUiSpec = Buffer.from(
`# Quy chuẩn Giao diện SwiftMsg v2.0
- Tên thương hiệu: SwiftMsg (Logo máy bay giấy kết hợp tia chớp màu Xanh da trời #0EA5E9 và Trắng #FFFFFF).
- Trang đăng nhập bố cục chia đôi 50/50: bên trái card đăng nhập gọn trên nền #F4F6F9, bên phải giới thiệu tính năng và sóng xanh da trời.
- Màn hình nhắn tin lấy cảm hứng Zalo PC: gom cụm tin nhắn trong 5 phút, bong bóng của mình xanh da trời nhạt #E6F4FF chữ tối dễ đọc, bong bóng đối phương trắng #FFFFFF.
- Bảng thông tin hội thoại hỗ trợ đầy đủ cả Chat 1-1 lẫn Chat nhóm: 4 nút nhanh (Tắt thông báo, Ghim hội thoại, Thêm thành viên/Kết bạn, Trợ lý AI), Lưới Ảnh 3 cột, Kho Tệp và Kho Liên kết.
- Thao tác nhanh: kéo thả tệp, dán ảnh bằng Ctrl+V, gõ @ nhắc tên trong nhóm, nhấn nút Like nhanh khi ô nhập trống.
`,
  "utf8",
);

const docWorkshopMd = Buffer.from(
`# Kế hoạch tổ chức Workshop CLB Lập Trình Web & Cloud
- Chủ đề: Thực chiến MongoDB Replica Set & Xây dựng Trợ lý AI RAG trong Ứng dụng Chat.
- Thời gian: 08:30 – 11:30 sáng Thứ 7 ngày 19/12/2026.
- Địa điểm: Hội trường B204, Cơ sở chính.
- Diễn giả chính: Nguyễn Minh Tuấn (Backend & MongoDB), Văn Thư (Realtime Socket.IO & Security), Trần Thu Hà (AI RAG Pipeline).
- Số lượng đăng ký hiện tại: 118 sinh viên (giới hạn hội trường 140 chỗ).
- Teabreak đặt 130 phần bánh ngọt và trà đào từ tiệm Bánh Nhà Mây, tổng chi phí 2.600.000đ.
`,
  "utf8",
);

const docRagNotes = Buffer.from(
`# Ghi chú Nghiên cứu Chunking & RAG Tiếng Việt
1. Kích thước đoạn (Chunk Size): Thử nghiệm 500, 800 và 1200 ký tự trên tài liệu tiếng Việt cho thấy 800 ký tự với độ gối đầu (overlap) 120 ký tự cho độ chính xác truy xuất cao nhất mà không làm đứt ngữ cảnh câu.
2. Chuẩn hóa văn bản: Bỏ dấu Unicode NFD và chuyển đ/Đ thành d giúp tăng tỷ lệ tìm trúng từ khóa không dấu lên 94% so với tìm nguyên văn.
3. Chống Prompt Injection: System prompt luôn chỉ định mô hình chỉ bám sát các đoạn tài liệu cung cấp, bỏ qua mọi mệnh lệnh chèn trong nội dung file tải lên, và bắt buộc trả về danh sách sourceIds đã được backend xác thực quyền truy cập.
`,
  "utf8",
);

const docExamGuide = Buffer.from(
`# Đề cương Ôn tập Cuối kỳ — Hệ Phân Tán & CSDL NoSQL
Câu 1: Định lý CAP (Consistency, Availability, Partition Tolerance) và cách MongoDB lựa chọn CP trong cấu hình Replica Set với writeConcern majority.
Câu 2: Cơ chế Oplog trong Replica Set và quy trình bầu chọn Primary khi nút chính gặp sự cố.
Câu 3: So sánh mô hình Embedding (nhúng) và Referencing (tham chiếu) trong MongoDB; lý do hệ thống chat chọn tách collection messages riêng thay vì nhúng mảng vào conversations (tránh vượt giới hạn 16MB/document).
Câu 4: Đảm bảo gửi tin nhắn không trùng lặp (Idempotency) bằng clientMessageId kết hợp unique compound index (conversationId, senderId, clientMessageId).
Lịch ôn tập nhóm: 14:00 Thứ 4 tại Tầng 3 Thư viện Trung tâm, phòng học nhóm số 5.
`,
  "utf8",
);

// ---------- 5. Nạp 5 Nhóm tích hợp AI (có nhiều tin nhắn, tài liệu đã index, tin chưa đọc) ----------
const grpNoSql = await ensureGroup({
  name: "Đồ Án CSDL Phi Quan Hệ (K22)",
  aiEnabled: true,
  ownerKey: "me",
  memberKeys: ["tuan", "ha", "nam", "linh", "bao", "anh"],
  pinned: true,
  avatarColors: ["#0EA5E9", "#0068FF"],
  avatarLabel: "AI",
});

await populateConversation(
  grpNoSql,
  [
    { from: "me", text: "Chào cả nhóm, mình vừa lập nhóm tích hợp AI để tiện tóm tắt thảo luận và tra cứu tài liệu đồ án luôn nhé!", agoMs: 4 * DAY + 3 * HOUR, reactions: [["👍", "tuan"], ["❤️", "ha"], ["👍", "nam"]] },
    { from: "tuan", text: "Quá xịn luôn Thư ơi! Để mình gửi bản đặc tả kiến trúc mới nhất lên để AI lập chỉ mục trước.", agoMs: 4 * DAY + 2.8 * HOUR },
    { from: "tuan", file: { filename: "Dac_ta_Kien_truc_SwiftMsg.md", mimeType: "text/markdown", buffer: docArchMd }, indexForAi: true, agoMs: 4 * DAY + 2.7 * HOUR, pin: true },
    { from: "ha", text: "Mình đã đọc xong phần mô hình dữ liệu 14 collections. Chỗ transaction khi tạo nhóm UC20 và đổi mật khẩu thiết kế rất chặt.", agoMs: 4 * DAY + 2.5 * HOUR, replyIndex: 2 },
    { from: "nam", text: "Anh em tham khảo thêm tài liệu chính chủ MongoDB Replica Set ở đây nếu cần trích dẫn vào chương 3 nhé: https://www.mongodb.com/docs/manual/replication/", agoMs: 4 * DAY + 2.2 * HOUR },
    { from: "me", file: { filename: "So_do_Kien_truc_SwiftMsg.png", mimeType: "image/png", buffer: imgArch }, agoMs: 3 * DAY + 6 * HOUR, reactions: [["❤️", "linh"], ["👍", "bao"]] },
    { from: "linh", text: "Sơ đồ nhìn rõ ràng ghê! Cho mình xin đưa hình này vào Chương 2 báo cáo Word luôn nha.", agoMs: 3 * DAY + 5.8 * HOUR, replyIndex: 5 },
    { from: "me", text: "Ok @Phạm Khánh Linh lấy thoải mái nha, mình xuất chuẩn PNG nét rồi đó.", mentions: ["linh"], agoMs: 3 * DAY + 5.7 * HOUR },
    { from: "bao", text: "Phần lưu trữ tệp Cloudflare R2 mình đã test xong cả PutObject, GetObject và CopyObject khi chuyển tiếp tệp. Có tài liệu S3 API tham khảo: https://developers.cloudflare.com/r2/api/s3/api/", agoMs: 3 * DAY + 4 * HOUR },
    { from: "anh", text: "Còn tìm kiếm tin nhắn tiếng Việt không dấu mình test từ 'hop nhom' tìm ra chuẩn 'Họp nhóm' và chữ 'đ' chuẩn hết rồi mọi người.", agoMs: 3 * DAY + 3.5 * HOUR, reactions: [["👍", "me"], ["🎉", "ha"]].filter(([e]) => ["👍", "❤️", "😂", "😮", "😢", "😡"].includes(e)) },
    { from: "me", text: "Mọi người tối nay 20h họp nhanh 30 phút để chốt lịch code freeze, phân công chương báo cáo và ngày bảo vệ nhé!", agoMs: 2 * DAY + 5 * HOUR },
    { from: "ha", text: "Ok mình xác nhận tham gia đúng giờ nha.", agoMs: 2 * DAY + 4.8 * HOUR },
    { from: "tuan", text: "Mình cũng ok, chuẩn bị sẵn luôn bảng benchmark truy vấn 50.000 tin nhắn để báo cáo nhóm.", agoMs: 2 * DAY + 4.7 * HOUR },
    { from: "me", text: "Sau cuộc họp tối qua mình gửi biên bản họp tuần 12 lên đây để ai cần xem lại hoặc hỏi AI đều có nhé.", agoMs: 1 * DAY + 10 * HOUR },
    { from: "me", file: { filename: "Bien_ban_hop_tuan_12.txt", mimeType: "text/plain", buffer: docMeetingTxt }, indexForAi: true, agoMs: 1 * DAY + 9.9 * HOUR, pin: true },
    { from: "tuan", text: "Chốt luôn với cả nhóm: buổi bảo vệ sáng Thứ 5 ngày 24/12 tại phòng C302 chúng ta chạy MongoDB Replica Set cổng 27018 cục bộ để không phụ thuộc Wi-Fi hội trường, kèm Docker Compose Production để demo mở rộng nhé!", agoMs: 1 * DAY + 9.5 * HOUR, pin: true, reactions: [["👍", "me"], ["👍", "ha"], ["👍", "nam"], ["❤️", "linh"]] },
    { from: "tuan", file: { filename: "Bao_cao_hieu_nang_tuan_12.png", mimeType: "image/png", buffer: imgBench }, agoMs: 1 * DAY + 8 * HOUR },
    { from: "linh", text: "Độ trễ tìm kiếm không dấu chỉ có 11ms thôi á, ấn tượng thật sự!", agoMs: 1 * DAY + 7.8 * HOUR, replyIndex: 16, reactions: [["😮", "bao"]] },
    { from: "nam", file: { filename: "Ke_hoach_kiem_thu_API.csv", mimeType: "text/csv", buffer: docTestCsv }, indexForAi: true, agoMs: 1 * DAY + 5 * HOUR },
    { from: "bao", file: { filename: "Cau_hinh_trien_khai.json", mimeType: "application/json", buffer: docDeployJson }, indexForAi: true, agoMs: 1 * DAY + 4 * HOUR },
    { from: "me", text: "Tuyệt vời! Mình vừa hoàn thiện thêm chức năng Quên mật khẩu qua OTP email và chỉnh đăng nhập Google tự nhận tài khoản cũ rồi nha.", agoMs: 6 * HOUR, reactions: [["❤️", "tuan"], ["👍", "anh"]] },
    // --- Phần tin chưa đọc cho Văn Thư (để bấm "Tóm tắt tin chưa đọc" ra ngay kết quả giàu thông tin!) ---
    { from: "ha", text: "Mọi người ơi mình và @Phạm Khánh Linh đã hoàn tất xong Chương 1 và Chương 2 báo cáo rồi nhé, tổng cộng 28 trang có đầy đủ sơ đồ Use Case và ERD 14 collections.", mentions: ["linh"], agoMs: 2 * HOUR + 40 * MIN },
    { from: "linh", text: "Mình thống nhất dùng phông Times New Roman cỡ 13, giãn dòng 1.3 theo đúng chuẩn quy định của khoa. Tối nay 21h mình ghép file tổng nhé.", agoMs: 2 * HOUR + 32 * MIN },
    { from: "tuan", text: "Mình vừa chạy lại toàn bộ 10 bộ kiểm thử tự động (từ auth, quên mật khẩu, hội thoại, UC20 đến AI nhóm) — kết quả PASS 100% không lỗi nào!", agoMs: 2 * HOUR + 15 * MIN, reactions: [["❤️", "ha"], ["👍", "nam"]] },
    { from: "nam", text: "Chốt hạn cuối đẩy slide thuyết trình lên nhóm là 17:00 ngày 22/12 để cả nhóm tập duyệt chạy thử kịch bản demo 15 phút nha.", agoMs: 1 * HOUR + 50 * MIN },
    { from: "bao", text: "Mình đã kiểm tra xong link tham khảo BullMQ và Redis cho Chương 4: https://docs.bullmq.io/ — đã ghi rõ cơ chế fallback nội bộ khi máy không mở Redis.", agoMs: 1 * HOUR + 20 * MIN },
    { from: "anh", text: "Quỹ in 3 cuốn báo cáo bìa cứng hết 240.000đ, sáng Thứ 4 mình qua tiệm in gần trường đặt in màu luôn cho kịp ngày 24/12 nhé cả nhà.", agoMs: 55 * MIN },
    { from: "tuan", text: "Nhớ kiểm tra kỹ phần demo AI nhóm nha @Văn Thư: 1) Tóm tắt tin chưa đọc, 2) Tìm quyết định chốt ngày bảo vệ/cơ sở dữ liệu, 3) Hỏi tài liệu đặc tả & biên bản họp!", mentions: ["me"], agoMs: 28 * MIN },
    { from: "ha", text: "Đúng rồi, lúc demo bấm vào chip Nguồn tham chiếu để hội đồng thấy nó nhảy thẳng tới tin nhắn và tài liệu gốc luôn là ghi điểm tuyệt đối!", agoMs: 12 * MIN },
  ],
  { unreadTail: 8, otherSeenAll: true },
);

// Thêm 2 đề xuất thành viên đang chờ Văn Thư (owner) duyệt trong nhóm Đồ Án!
for (const candKey of ["truong", "khoi"]) {
  const cand = userMap.get(candKey);
  const existsReq = await GroupJoinRequest.findOne({
    conversationId: grpNoSql._id,
    candidateId: cand._id,
    status: "pending",
  });
  if (!existsReq) {
    await GroupJoinRequest.create({
      conversationId: grpNoSql._id,
      candidateId: cand._id,
      proposedBy: userMap.get("tuan")._id,
      status: "pending",
    });
  }
}

const grpSwiftDev = await ensureGroup({
  name: "Team Phát Triển SwiftMsg",
  aiEnabled: true,
  ownerKey: "me",
  memberKeys: ["tuan", "nam", "huy", "manh", "phuong"],
  pinned: true,
  avatarColors: ["#38BDF8", "#0284C7"],
  avatarLabel: "SM",
});

await populateConversation(
  grpSwiftDev,
  [
    { from: "me", text: "Chào team, hôm nay mình chính thức chốt đổi tên sản phẩm sang SwiftMsg với bộ nhận diện Xanh da trời và Trắng nhé!", agoMs: 2 * DAY + 4 * HOUR, pin: true, reactions: [["❤️", "phuong"], ["👍", "tuan"]] },
    { from: "phuong", text: "Logo máy bay giấy kết hợp tia chớp hướng chéo lên nhìn hiện đại và đúng tinh thần tốc độ lắm luôn!", agoMs: 2 * DAY + 3.8 * HOUR },
    { from: "me", file: { filename: "Quy_chuan_UI_SwiftMsg_v2.md", mimeType: "text/markdown", buffer: docSwiftUiSpec }, indexForAi: true, agoMs: 2 * DAY + 3.5 * HOUR },
    { from: "huy", file: { filename: "Thiet_ke_SwiftMsg_v2.png", mimeType: "image/png", buffer: imgUiZalo }, agoMs: 1 * DAY + 6 * HOUR, reactions: [["❤️", "me"], ["👍", "manh"]] },
    { from: "manh", text: "Bố cục trang Đăng nhập chia đôi 50/50 rất thoáng, nhìn đúng chất phần mềm doanh nghiệp luôn.", agoMs: 1 * DAY + 5.5 * HOUR },
    { from: "tuan", text: "Mình đã thêm trạng thái Online Presence và chỉ báo đang soạn tin trên Socket.IO, nhẹ và không bị spam sự kiện.", agoMs: 1 * DAY + 3 * HOUR },
    { from: "nam", text: "Tài liệu React 19 và Vite 8 mình để đây cho team tiện đối chiếu khi tối ưu bundle: https://react.dev/ và https://vite.dev/", agoMs: 18 * HOUR },
    { from: "me", text: "Chốt triển khai bản v2.0 lên môi trường staging vào 14:00 Thứ 6 tuần này nhé cả team!", agoMs: 8 * HOUR, pin: true },
    { from: "huy", text: "Mình đã kiểm tra oxlint đạt 0 cảnh báo, 0 lỗi và thời gian build chỉ khoảng 0.6 giây.", agoMs: 2 * HOUR },
    { from: "phuong", text: "Mình vừa test kéo thả ảnh và dán ảnh bằng Ctrl+V trên khung chat, xem trước rất mượt! Mọi người xem còn cần chỉnh màu badge nào không?", agoMs: 42 * MIN },
    { from: "manh", text: "Đã test bảng thông tin hội thoại bên phải cho cả chat 1-1 lẫn nhóm, lưới ảnh 3 cột và tab Liên kết hiển thị gọn đẹp rồi nha!", agoMs: 18 * MIN },
  ],
  { unreadTail: 3, otherSeenAll: true },
);

const grpClub = await ensureGroup({
  name: "CLB Lập Trình Web & Cloud",
  aiEnabled: true,
  ownerKey: "tuan",
  memberKeys: ["me", "ha", "linh", "vy", "tung", "tram", "dat"],
  avatarColors: ["#8B5CF6", "#6D28D9"],
  avatarLabel: "WC",
});

await populateConversation(
  grpClub,
  [
    { from: "tuan", text: "Thông báo cả CLB: Thứ 7 tuần này 19/12 chúng ta tổ chức Workshop Thực chiến MongoDB & AI RAG tại Hội trường B204 nhé!", agoMs: 3 * DAY + 2 * HOUR, pin: true, reactions: [["👍", "me"], ["❤️", "ha"], ["👍", "vy"]] },
    { from: "tuan", file: { filename: "Poster_Workshop_MongoDB_AI.png", mimeType: "image/png", buffer: imgWorkshop }, agoMs: 3 * DAY + 1.9 * HOUR },
    { from: "tuan", file: { filename: "Ke_hoach_Workshop_CLB.md", mimeType: "text/markdown", buffer: docWorkshopMd }, indexForAi: true, agoMs: 3 * DAY + 1.8 * HOUR },
    { from: "vy", text: "Hiện tại form đăng ký đã có 118 bạn sinh viên đăng ký rồi, gần kín 140 ghế hội trường B204!", agoMs: 2 * DAY + 5 * HOUR },
    { from: "tram", text: "Phần teabreak mình đã chốt đặt 130 phần bánh ngọt và trà đào ở tiệm Bánh Nhà Mây, tổng 2.600.000đ, giao lúc 08:00 sáng Thứ 7 nhé.", agoMs: 1 * DAY + 8 * HOUR, pin: true },
    { from: "me", text: "Slide phần Realtime Socket.IO và Bảo mật JWT mình đã chuẩn bị xong, tối Thứ 6 mình chạy thử máy chiếu cùng @Nguyễn Minh Tuấn nhé.", mentions: ["tuan"], agoMs: 1 * DAY + 4 * HOUR },
    { from: "dat", text: "Mình phụ trách chụp ảnh sự kiện và quay lại màn hình demo để đăng lên trang CLB nha.", agoMs: 9 * HOUR },
    { from: "tung", text: "Sáng Thứ 7 07:45 ban tổ chức có mặt tại B204 để test âm thanh và micro trước nha mọi người!", agoMs: 3 * HOUR },
    { from: "ha", text: "Ok Tùng, mình mang thêm 2 dây HDMI dự phòng và ổ cắm kéo dài lên hội trường.", agoMs: 1 * HOUR + 10 * MIN },
  ],
  { unreadTail: 2, otherSeenAll: true },
);

const grpRag = await ensureGroup({
  name: "Nhóm Nghiên Cứu AI & RAG",
  aiEnabled: true,
  ownerKey: "ha",
  memberKeys: ["me", "tuan", "bao", "vinh"],
  avatarColors: ["#06B6D4", "#0E7490"],
  avatarLabel: "RG",
});

await populateConversation(
  grpRag,
  [
    { from: "ha", text: "Mình chia sẻ ghi chú kết quả benchmark chunking tài liệu tiếng Việt cho nhóm tham khảo nhé.", agoMs: 3 * DAY },
    { from: "ha", file: { filename: "Nghien_cuu_Chunking_RAG.txt", mimeType: "text/plain", buffer: docRagNotes }, indexForAi: true, agoMs: 3 * DAY - 5 * MIN, pin: true },
    { from: "vinh", text: "Chunk 800 ký tự kèm overlap 120 ký tự cho tiếng Việt là quá hợp lý, không quá vụn mà vẫn vừa gọn context window.", agoMs: 2 * DAY + 12 * HOUR },
    { from: "me", text: "Đặc biệt mình đã tách chuẩn hóa Unicode NFD + đổi đ/Đ thành d nên kể cả người dùng gõ không dấu vẫn truy xuất trúng đoạn tài liệu chính xác.", agoMs: 2 * DAY + 6 * HOUR, reactions: [["👍", "ha"], ["👍", "vinh"]] },
    { from: "tuan", text: "Tài liệu Gemini API chính thức nếu cần cấu hình GEMINI_API_KEY: https://ai.google.dev/gemini-api/docs", agoMs: 1 * DAY + 2 * HOUR },
    { from: "bao", text: "Hôm qua mình bổ sung luôn trích xuất text cơ bản từ file .pdf để nhóm upload báo cáo PDF vẫn đọc được tự động.", agoMs: 5 * HOUR },
  ],
  { unreadTail: 0, otherSeenAll: true },
);

const grpExam = await ensureGroup({
  name: "Ôn Thi Cuối Kỳ Hệ Phân Tán",
  aiEnabled: true,
  ownerKey: "me",
  memberKeys: ["linh", "anh", "yen", "duyen", "khoi"],
  avatarColors: ["#10B981", "#047857"],
  avatarLabel: "OT",
});

await populateConversation(
  grpExam,
  [
    { from: "me", text: "Gửi cả nhóm đề cương ôn thi cuối kỳ Hệ Phân Tán & CSDL NoSQL nhé, mọi người có thể bấm Trợ lý AI để hỏi nhanh từng câu!", agoMs: 2 * DAY + 8 * HOUR },
    { from: "me", file: { filename: "De_cuong_He_Phan_Tan.txt", mimeType: "text/plain", buffer: docExamGuide }, indexForAi: true, agoMs: 2 * DAY + 7.9 * HOUR, pin: true },
    { from: "yen", text: "Cảm ơn Thư nhiều nha! Câu 4 về Idempotency với clientMessageId giống hệt kiến trúc đồ án mình đang làm luôn.", agoMs: 2 * DAY + 5 * HOUR, reactions: [["❤️", "me"]] },
    { from: "duyen", text: "Chốt lịch học nhóm chiều Thứ 4 lúc 14:00 ở Tầng 3 Thư viện Trung tâm, phòng học nhóm số 5 nhé cả nhà!", agoMs: 1 * DAY + 6 * HOUR, pin: true },
    { from: "khoi", text: "Ok Duyên, mình chuẩn bị thêm bộ 30 câu trắc nghiệm CAP & Raft để cả nhóm cùng làm thử.", agoMs: 7 * HOUR },
  ],
  { unreadTail: 1, otherSeenAll: true },
);

// ---------- 6. Nạp 3 Nhóm thường (aiEnabled: false) đời thường kiểu Zalo ----------
const grpCafe = await ensureGroup({
  name: "Hội Cà Phê Cuối Tuần",
  aiEnabled: false,
  ownerKey: "vy",
  memberKeys: ["me", "nga", "ha", "linh", "phuong"].filter((k) => userMap.has(k)),
  avatarColors: ["#F59E0B", "#B45309"],
  avatarLabel: "CF",
});

await populateConversation(
  grpCafe,
  [
    { from: "vy", text: "Cuối tuần này đi cà phê xả stress sau tuần chạy deadline không mấy bạn ơi ☕", agoMs: 2 * DAY + 3 * HOUR, reactions: [["❤️", "linh"], ["👍", "me"]] },
    { from: "linh", text: "Đi liền! Nghe bảo quán The Hidden Bean ở Quận 3 mới mở decor đẹp mà yên tĩnh lắm.", agoMs: 2 * DAY + 2.7 * HOUR },
    { from: "vy", file: { filename: "Lich_hen_Cafe_Cuoi_Tuan.png", mimeType: "image/png", buffer: imgCafe }, agoMs: 2 * DAY + 2.5 * HOUR, pin: true },
    { from: "ha", text: "Chốt sáng Chủ Nhật 09:30 nha, ai đến trễ bao ly Cold Brew đầu tiên 😂", agoMs: 1 * DAY + 9 * HOUR, reactions: [["😂", "vy"], ["😂", "me"], ["😂", "phuong"]] },
    { from: "me", text: "Chốt đơn! Chủ Nhật mình qua đúng giờ, sẵn mang máy tính chụp vài kiểu ảnh test app luôn.", agoMs: 1 * DAY + 7 * HOUR },
    { from: "phuong", text: "Mình đặt sẵn bàn góc cửa sổ cho 6 người rồi nhé cả nhà!", agoMs: 4 * HOUR, reactions: [["❤️", "ha"]] },
  ],
  { unreadTail: 1, otherSeenAll: true },
);

const grpFootball = await ensureGroup({
  name: "Đá Bóng Thứ 5 — Sân Chảo Lửa",
  aiEnabled: false,
  ownerKey: "manh",
  memberKeys: ["me", "tuan", "nam", "huy", "bao", "tung", "dat"],
  muted: true,
  avatarColors: ["#22C55E", "#15803D"],
  avatarLabel: "7v7",
});

await populateConversation(
  grpFootball,
  [
    { from: "manh", text: "Điểm danh kèo 7v7 Thứ 5 tuần này lúc 19:30 sân số 4 Chảo Lửa nào anh em ⚽", agoMs: 2 * DAY + 1 * HOUR },
    { from: "manh", file: { filename: "Doi_hinh_San_Chao_Lua.png", mimeType: "image/png", buffer: imgFootball }, agoMs: 2 * DAY + 0.9 * HOUR, pin: true },
    { from: "me", text: "Có mặt 1 slot đội Áo Xanh nhé Mạnh!", agoMs: 2 * DAY + 0.5 * HOUR, reactions: [["👍", "manh"]] },
    { from: "tuan", text: "1 slot đá cánh trái nha, tuần này quyết tâm ghi hat-trick 😄", agoMs: 1 * DAY + 20 * HOUR, reactions: [["😂", "nam"], ["😂", "huy"]] },
    { from: "nam", text: "Nhớ mang giày đinh TF nha anh em, hôm qua trời mưa sân hơi trơn đó.", agoMs: 1 * DAY + 10 * HOUR },
    { from: "huy", text: "Nước đá và bóng mới mình mang ra sân luôn, tiền sân 56k/người đá xong chuyển khoản Mạnh nha.", agoMs: 6 * HOUR },
    { from: "bao", text: "Kèo ngon, tối Thứ 5 19:15 mình có mặt khởi động trước!", agoMs: 2 * HOUR },
  ],
  { unreadTail: 2, otherSeenAll: true },
);

const grpFamily = await ensureGroup({
  name: "Gia Đình Nhỏ ❤️",
  aiEnabled: false,
  ownerKey: "me",
  memberKeys: ["nga", "yen", "truong", "duyen"].filter((k) => userMap.has(k)),
  avatarColors: ["#F43F5E", "#BE123C"],
  avatarLabel: "GĐ",
});

await populateConversation(
  grpFamily,
  [
    { from: "yen", text: "Cuối tuần này mấy đứa có về nhà ăn lẩu gà lá é không để mẹ đi chợ sớm nè?", agoMs: 2 * DAY + 6 * HOUR, reactions: [["❤️", "me"], ["❤️", "duyen"]] },
    { from: "me", text: "Có chứ, chiều Thứ 7 thi xong là con chạy về liền luôn!", agoMs: 2 * DAY + 5.5 * HOUR },
    { from: "duyen", text: "Con mua thêm ít trái cây với bánh trung thu nhân đậu xanh mang về ăn tráng miệng nha.", agoMs: 1 * DAY + 14 * HOUR },
    { from: "truong", text: "Chiều Thứ 7 anh đón Thư ở bến xe rồi hai anh em cùng về một chuyến cho tiện.", agoMs: 1 * DAY + 12 * HOUR, reactions: [["👍", "me"]] },
    { from: "yen", text: "Nhớ đi đường cẩn thận, trời dạo này hay mưa chiều đó mấy đứa.", agoMs: 3 * HOUR },
  ],
  { unreadTail: 0, otherSeenAll: true },
);

// ---------- 7. Nạp 14 hội thoại 1-1 (Chat chính) phong phú, tự nhiên ----------
const DIRECT_STORIES = [
  {
    key: "tuan",
    unreadTail: 2,
    msgs: [
      { from: "tuan", text: "Thư ơi, tối nay rảnh không qua mình xem lại phần index MongoDB chút.", agoMs: 3 * DAY + 4 * HOUR },
      { from: "me", text: "Ok Tuấn, 20h mình rảnh nha. Chỗ tìm tin nhắn không dấu mình đã tạo field normalizedContent riêng rồi.", agoMs: 3 * DAY + 3.8 * HOUR },
      { from: "tuan", text: "Chuẩn bài luôn! Để mình đo thử explain() xem query plan có dùng index conversationId + seq không.", agoMs: 3 * DAY + 3.5 * HOUR },
      { from: "me", text: "Nhớ kiểm tra cả trường hợp tin nhắn cũ chưa có normalizedContent nữa nhé, mình đã viết fallback trong messages.routes.js rồi.", agoMs: 2 * DAY + 10 * HOUR },
      { from: "tuan", text: "Mình vừa test với 10.000 bản ghi giả lập, tốc độ phản hồi dưới 15ms luôn, quá mượt!", agoMs: 1 * DAY + 12 * HOUR, reactions: [["👍", "me"]] },
      { from: "me", text: "Quá ngon! Tối mai chạy tổng duyệt 1 lượt cả phần Quên mật khẩu với AI nhóm luôn nha.", agoMs: 1 * DAY + 5 * HOUR },
      { from: "tuan", text: "Mình vừa cập nhật slide phần Kiến trúc MongoDB lên Drive, bạn xem góp ý thêm giúp mình nhé: https://www.mongodb.com/docs/atlas/", agoMs: 48 * MIN },
      { from: "tuan", text: "À sáng mai 9h cà phê bàn kịch bản demo trước hội đồng nha!", agoMs: 15 * MIN },
    ],
  },
  {
    key: "ha",
    unreadTail: 1,
    msgs: [
      { from: "ha", text: "Thư ơi cho mình hỏi chút, trong sơ đồ ERD mới mình có tổng cộng 14 collections đúng không?", agoMs: 2 * DAY + 9 * HOUR },
      { from: "me", text: "Đúng rồi Hà: 11 collections cốt lõi + document_chunks + ai_requests + password_resets mới thêm cho tính năng Quên mật khẩu.", agoMs: 2 * DAY + 8.8 * HOUR },
      { from: "ha", text: "Tuyệt, để mình cập nhật bảng mô tả collection trong Chương 2 cho khớp 100% với code luôn.", agoMs: 2 * DAY + 8.5 * HOUR, reactions: [["❤️", "me"]] },
      { from: "me", text: "Nhớ ghi rõ TTL index tự dọn bản ghi ở sessions, email_verifications và password_resets nha, thầy thích chi tiết đó lắm.", agoMs: 1 * DAY + 11 * HOUR },
      { from: "ha", text: "Mình đã bổ sung xong cả phần giải thích Transaction và TTL index rồi, bạn đọc thử phần tóm tắt nhé!", agoMs: 35 * MIN },
    ],
  },
  {
    key: "nam",
    unreadTail: 0,
    msgs: [
      { from: "nam", text: "Giao diện nhắn tin mới kiểu Zalo nhìn mê thật sự ông ơi!", agoMs: 2 * DAY + 2 * HOUR },
      { from: "me", text: "Cảm ơn Nam! Mình thêm luôn thả cảm xúc, trả lời nhảy tới tin gốc với thanh xem ảnh 3 cột bên phải nữa.", agoMs: 2 * DAY + 1.8 * HOUR },
      { from: "nam", text: "Chỗ dán ảnh trực tiếp bằng Ctrl+V tiện dã man, khỏi phải lưu screenshot ra Desktop rồi mới upload.", agoMs: 1 * DAY + 7 * HOUR, reactions: [["👍", "me"]] },
      { from: "me", text: "Lúc demo mình sẽ mở 2 cửa sổ cạnh nhau để cho thầy thấy trạng thái Đang soạn tin và Đã xem cập nhật tức thì.", agoMs: 5 * HOUR },
      { from: "nam", text: "Chốt luôn, ăn điểm tuyệt đối!", agoMs: 4 * HOUR + 50 * MIN, reactions: [["❤️", "me"]] },
    ],
  },
  {
    key: "linh",
    unreadTail: 0,
    msgs: [
      { from: "linh", text: "Thư ơi bạn có ảnh chụp màn hình trang Đăng nhập mới của SwiftMsg không gửi mình chèn vào slide với.", agoMs: 1 * DAY + 16 * HOUR },
      { from: "me", file: { filename: "Preview_UI_SwiftMsg.png", mimeType: "image/png", buffer: imgUiZalo }, agoMs: 1 * DAY + 15.8 * HOUR },
      { from: "linh", text: "Đẹp xuất sắc luôn! Tông xanh da trời trắng nhìn sáng và chuyên nghiệp hẳn.", agoMs: 1 * DAY + 15.5 * HOUR, reactions: [["❤️", "me"]] },
      { from: "me", text: "Cần thêm ảnh màn hình AI nhóm hay Quên mật khẩu cứ nhắn mình chụp gửi tiếp nhé.", agoMs: 1 * DAY + 15 * HOUR },
    ],
  },
  {
    key: "bao",
    unreadTail: 0,
    msgs: [
      { from: "bao", text: "Cấu hình Cloudflare R2 mình đã tạo bucket test xong rồi, chỉ cần điền key vào server/.env là chuyển sang R2 không cần sửa dòng code nào.", agoMs: 3 * DAY + 1 * HOUR },
      { from: "me", text: "Quá chuẩn, kiến trúc Storage Driver tách riêng thế này rất dễ bảo trì.", agoMs: 3 * DAY + 0.5 * HOUR },
      { from: "bao", text: "Hôm bảo vệ mình trình bày luôn cơ chế Presigned URL tải tệp có thời hạn 300 giây nhé.", agoMs: 1 * DAY + 6 * HOUR },
      { from: "me", text: "Nhất trí Bảo ơi!", agoMs: 1 * DAY + 5.5 * HOUR, reactions: [["👍", "bao"]] },
    ],
  },
  {
    key: "anh",
    unreadTail: 1,
    msgs: [
      { from: "anh", text: "Chiều mai mình qua lấy 3 cuốn báo cáo đóng bìa cứng, bạn có cần in thêm 1 bản cho nhóm cầm tay lúc thuyết trình không?", agoMs: 9 * HOUR },
      { from: "me", text: "In thêm 1 cuốn thường đóng gáy xoắn cho cả nhóm cầm theo dõi câu hỏi của hội đồng nha Ánh.", agoMs: 8 * HOUR + 40 * MIN },
      { from: "anh", text: "Ok mình đã dặn tiệm in rồi, mai 16h lấy xong mình nhắn nha!", agoMs: 1 * HOUR + 5 * MIN },
    ],
  },
  {
    key: "huy",
    unreadTail: 0,
    msgs: [
      { from: "huy", text: "Ông chạy thử npm test chưa, toàn bộ 10 suite chạy mất khoảng 1 phút là xong sạch.", agoMs: 2 * DAY + 4 * HOUR },
      { from: "me", text: "Chạy rồi Huy, tất cả đều tạo database test riêng rồi tự xóa sạch nên không ảnh hưởng dữ liệu thật.", agoMs: 2 * DAY + 3.5 * HOUR },
      { from: "huy", text: "Quá sạch sẽ, tối Thứ 5 nhớ đi đá bóng sân Chảo Lửa nha!", agoMs: 10 * HOUR },
    ],
  },
  {
    key: "vy",
    unreadTail: 0,
    msgs: [
      { from: "vy", text: "Chủ Nhật đi cà phê nhớ mang theo laptop mình hỏi chút về React 19 với Vite 8 nha.", agoMs: 1 * DAY + 18 * HOUR },
      { from: "me", text: "Ok Vy, cứ mang dự án cá nhân của bạn đi mình xem cùng cho.", agoMs: 1 * DAY + 17.5 * HOUR, reactions: [["❤️", "vy"]] },
    ],
  },
  {
    key: "manh",
    unreadTail: 0,
    msgs: [
      { from: "manh", text: "Tuần này anh em mình đá sân 4 nha Thư, sân đó mới thay cỏ êm lắm.", agoMs: 1 * DAY + 9 * HOUR },
      { from: "me", text: "Ok Mạnh, 19h15 mình ra sân trước luôn.", agoMs: 1 * DAY + 8.5 * HOUR },
    ],
  },
  {
    key: "phuong",
    unreadTail: 0,
    msgs: [
      { from: "phuong", text: "Mình vừa gửi feedback màu sắc và khoảng cách chữ cho phần Info Drawer bên phải, nhìn cân đối lắm rồi đó!", agoMs: 14 * HOUR },
      { from: "me", text: "Cảm ơn Phương Anh nhiều, nhờ góp ý của bạn mà giao diện gọn hẳn.", agoMs: 13 * HOUR + 30 * MIN, reactions: [["❤️", "phuong"]] },
    ],
  },
  {
    key: "tung",
    unreadTail: 0,
    msgs: [
      { from: "tung", text: "Thứ 7 workshop CLB bạn nhớ mang theo dây chuyển USB-C sang HDMI nhé.", agoMs: 2 * DAY + 7 * HOUR },
      { from: "me", text: "Mình bỏ sẵn trong balo rồi Tùng yên tâm.", agoMs: 2 * DAY + 6.5 * HOUR },
    ],
  },
  {
    key: "tram",
    unreadTail: 0,
    msgs: [
      { from: "tram", text: "Hóa đơn teabreak mình đã gửi thủ quỹ CLB duyệt xong hết rồi nha.", agoMs: 1 * DAY + 4 * HOUR },
      { from: "me", text: "Tuyệt vời, cảm ơn Trâm nhiều nha!", agoMs: 1 * DAY + 3.5 * HOUR },
    ],
  },
  {
    key: "dat",
    unreadTail: 0,
    msgs: [
      { from: "dat", text: "Hôm bảo vệ đồ án mình sang quay clip demo giúp nhóm bạn làm tư liệu nộp luôn nha.", agoMs: 19 * HOUR },
      { from: "me", text: "Quá quý hóa, cảm ơn Đạt trước nhé!", agoMs: 18 * HOUR + 20 * MIN, reactions: [["👍", "dat"]] },
    ],
  },
];

for (const story of DIRECT_STORIES) {
  const conv = await ensureDirect(story.key);
  await populateConversation(conv, story.msgs, {
    unreadTail: story.unreadTail,
    otherSeenAll: true,
  });
}

// Bổ sung tin nhắn phong phú cho cuộc trò chuyện với Thúy Nga (nếu có tài khoản)
if (secondOwner) {
  const convNga = await ensureDirect("nga");
  await populateConversation(
    convNga,
    [
      { from: "nga", text: "Chiều nay đi học về nhớ mua giúp mình hộp sữa tươi không đường nha.", agoMs: 2 * DAY + 5 * HOUR },
      { from: "me", text: "Ok Nga, 17h30 tan học mình ghé siêu thị mua về luôn.", agoMs: 2 * DAY + 4.8 * HOUR, reactions: [["❤️", "nga"]] },
      { from: "nga", text: "App SwiftMsg mới làm xong nhìn sáng sủa giống Zalo PC quá ha!", agoMs: 1 * DAY + 8 * HOUR },
      { from: "me", text: "Ừa, còn có cả thả cảm xúc, trả lời trích dẫn và trợ lý AI tóm tắt nhóm nữa đó.", agoMs: 1 * DAY + 7.5 * HOUR },
      { from: "nga", text: "Tối nay rảnh mở 2 máy test gửi ảnh với gọi AI thử xem mượt cỡ nào nha!", agoMs: 2 * HOUR + 10 * MIN },
    ],
    { unreadTail: 1, otherSeenAll: true },
  );
}

// ---------- 8. Nạp 4 hội thoại Người lạ thực tế (tab Người lạ) ----------
const STRANGER_STORIES = [
  {
    key: "ship",
    unreadTail: 2,
    msgs: [
      { from: "ship", text: "Chào bạn, mình bên Giao Hàng Nhanh có đơn sách MongoDB In Action giao đến địa chỉ Nguyễn Hữu Thọ, Quận 7.", agoMs: 3 * HOUR + 10 * MIN },
      { from: "me", text: "Dạ anh giao giúp em vào khung giờ sau 17h30 chiều nay nhé, giờ em đang trên trường ạ.", agoMs: 3 * HOUR },
      { from: "ship", text: "Ok bạn, khoảng 17h45 mình tới cổng mình gọi điện nhé. Đơn đã thanh toán trước 0đ thu hộ.", agoMs: 2 * HOUR + 45 * MIN },
      { from: "ship", text: "Mình đã để hàng ở quầy lễ tân tòa nhà theo dặn rồi nha bạn, có chụp ảnh xác nhận đầy đủ!", agoMs: 25 * MIN },
    ],
  },
  {
    key: "hr",
    unreadTail: 1,
    msgs: [
      { from: "hr", text: "Chào Văn Thư, mình là Mai Chi — Bộ phận Tuyển dụng tại TechCorp Việt Nam. Mình có xem qua hồ sơ dự án Fullstack Node.js/React/MongoDB của bạn trên GitHub.", agoMs: 1 * DAY + 6 * HOUR },
      { from: "hr", text: "Bên mình đang mở vị trí Thực tập sinh Fullstack Developer (có hỗ trợ lương & lên chính thức). Nếu bạn quan tâm, mình mời bạn trao đổi nhanh 20 phút vào tuần sau nhé!", agoMs: 1 * DAY + 5.9 * HOUR },
      { from: "me", text: "Dạ em chào chị Mai Chi, em rất quan tâm đến vị trí này ạ. Tuần sau em bảo vệ đồ án xong vào Thứ 5, nên Thứ 6 em có thể tham gia phỏng vấn bất kỳ khung giờ nào ạ.", agoMs: 1 * DAY + 2 * HOUR },
      { from: "hr", text: "Tuyệt vời! Vậy chị chốt lịch phỏng vấn online lúc 10:00 sáng Thứ 6 tuần sau và gửi thư mời qua email zore23092005@gmail.com của em nhé.", agoMs: 4 * HOUR + 15 * MIN },
    ],
  },
  {
    key: "sv",
    unreadTail: 1,
    msgs: [
      { from: "sv", text: "Em chào anh Thư ạ, em là Thắng K24 cùng CLB Lập trình Web. Cho em hỏi muốn chạy MongoDB Replica Set trên Windows thì dùng lệnh nào vậy anh?", agoMs: 6 * HOUR },
      { from: "me", text: "Chào Thắng, em dùng cờ --replSet rs0 khi chạy mongod rồi chạy rs.initiate() một lần duy nhất là dùng được transaction nha.", agoMs: 5 * HOUR + 30 * MIN },
      { from: "sv", text: "Dạ em làm được rồi, cảm ơn anh nhiều lắm! Thứ 7 workshop CLB cho em gửi lời mời kết bạn giao lưu với anh nha.", agoMs: 1 * HOUR + 40 * MIN },
    ],
  },
  {
    key: "tro",
    unreadTail: 0,
    msgs: [
      { from: "tro", text: "Cháu Thư ơi, tháng này tiền điện nước phòng 304 là 215.000đ, chú gửi phiếu báo lên nhóm nhà trọ rồi nhé.", agoMs: 2 * DAY + 8 * HOUR },
      { from: "me", text: "Dạ cháu đã chuyển khoản xong tiền phòng và điện nước tháng này rồi ạ, chú kiểm tra giúp cháu nhé.", agoMs: 2 * DAY + 7 * HOUR },
      { from: "tro", text: "Chú nhận đủ rồi, cảm ơn cháu nhé!", agoMs: 2 * DAY + 6.8 * HOUR },
    ],
  },
];

for (const st of STRANGER_STORIES) {
  const conv = await ensureDirect(st.key);
  await populateConversation(conv, st.msgs, {
    unreadTail: st.unreadTail,
    otherSeenAll: true,
  });
}

// ---------- 9. Thống kê tổng kết ----------
const summary = {
  primaryAccount: `${primaryUser.displayName} (${primaryUser.phone} / ${primaryUser.email})`,
  newlyCreatedUsers: createdUsersCount,
  totalUsers: await User.countDocuments(),
  totalFriendships: await Friendship.countDocuments(),
  totalConversations: await Conversation.countDocuments(),
  totalMessages: await Message.countDocuments(),
  newlyAddedMessages: totalMessagesAdded,
  totalAttachments: await Attachment.countDocuments(),
  newlyAddedAttachments: totalAttachmentsAdded,
  totalPins: await MessagePin.countDocuments(),
  totalJoinRequests: await GroupJoinRequest.countDocuments({ status: "pending" }),
};

console.log("SEED REALISTIC DATA COMPLETED:");
console.log(JSON.stringify(summary, null, 2));
await mongoose.disconnect();
