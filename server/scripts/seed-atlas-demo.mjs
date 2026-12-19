import "dotenv/config";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDatabase } from "../src/infrastructure/mongodb.js";
import { normalizeVietnamese } from "../src/shared/text.js";
import {
  User,
  Friendship,
  Conversation,
  ConversationMember,
  Message,
  MessagePin,
  Poll,
  GroupTask,
} from "../src/models.js";

// Đọc tham số CLI: --uri=..., --email=..., --phone=...
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith("--") && a.includes("="))
    .map((a) => {
      const idx = a.indexOf("=");
      return [a.slice(2, idx), a.slice(idx + 1)];
    }),
);

const uri = args.uri || process.env.ATLAS_MONGODB_URI || process.env.MONGODB_URI;
if (!uri) {
  console.error(
    "Thiếu MONGODB_URI. Hãy truyền --uri=\"mongodb+srv://...\" hoặc đặt biến ATLAS_MONGODB_URI.",
  );
  process.exit(1);
}

await connectDatabase(uri);

const now = Date.now();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(now - ms);

// 1. Tìm tài khoản chính đã đăng ký trên Atlas (không xóa dữ liệu thật)
let primaryUser = null;
if (args.email) {
  primaryUser = await User.findOne({ email: args.email.trim().toLowerCase() });
} else if (args.phone) {
  const normPhone = args.phone.trim().replace(/^0/, "+84");
  primaryUser = await User.findOne({
    $or: [{ phone: args.phone.trim() }, { phone: normPhone }],
  });
} else {
  primaryUser = await User.findOne({
    email: { $not: /\.demo@swiftmsg\.vn$/ },
  }).sort({ createdAt: 1 });
}

if (!primaryUser) {
  console.error(
    "Không tìm thấy tài khoản người dùng trên MongoDB Atlas. Hãy đăng ký ít nhất 1 tài khoản trên web trước, hoặc truyền --email=<email-cua-ban>.",
  );
  await mongoose.disconnect();
  process.exit(1);
}

console.log(
  `Đang nạp dữ liệu demo (bản gọn ~50%) cho tài khoản: ${primaryUser.displayName} (${primaryUser.email})`,
);

// 2. 12 người dùng demo (bằng một nửa bộ gốc: 8 bạn bè, 2 lời mời kết bạn, 2 người lạ)
const DEMO_PEOPLE = [
  { key: "tuan", name: "Nguyễn Minh Tuấn", phone: "+84912483901", email: "minhtuan.demo@swiftmsg.vn", rel: "friend" },
  { key: "ha", name: "Trần Thu Hà", phone: "+84983741205", email: "thuha.demo@swiftmsg.vn", rel: "friend" },
  { key: "nam", name: "Lê Hoàng Nam", phone: "+84904512876", email: "hoangnam.demo@swiftmsg.vn", rel: "friend" },
  { key: "linh", name: "Phạm Khánh Linh", phone: "+84976238410", email: "khanhlinh.demo@swiftmsg.vn", rel: "friend" },
  { key: "bao", name: "Đỗ Quốc Bảo", phone: "+84938194720", email: "quocbao.demo@swiftmsg.vn", rel: "friend" },
  { key: "anh", name: "Vũ Ngọc Ánh", phone: "+84961827345", email: "ngocanh.demo@swiftmsg.vn", rel: "friend" },
  { key: "huy", name: "Bùi Gia Huy", phone: "+84945619283", email: "giahuy.demo@swiftmsg.vn", rel: "friend" },
  { key: "vy", name: "Đặng Thảo Vy", phone: "+84918372649", email: "thaovy.demo@swiftmsg.vn", rel: "friend" },
  // 2 lời mời kết bạn đang chờ duyệt
  { key: "quynh", name: "Tạ Như Quỳnh", phone: "+84919283746", email: "nhuquynh.demo@swiftmsg.vn", rel: "incoming" },
  { key: "khang", name: "Lương Gia Khang", phone: "+84984512390", email: "giakhang.demo@swiftmsg.vn", rel: "incoming" },
  // 2 người lạ nhắn tin
  { key: "hr", name: "Lê Thị Mai Chi (HR TechCorp)", phone: "+84939812745", email: "maichi.demo@swiftmsg.vn", rel: "stranger" },
  { key: "ship", name: "Nguyễn Văn Hùng (Giao Hàng)", phone: "+84972348190", email: "vanhung.demo@swiftmsg.vn", rel: "stranger" },
];

const demoPasswordHash = await bcrypt.hash("SwiftMsgDemo123!", 10);
const usersByKey = { me: primaryUser };

for (const p of DEMO_PEOPLE) {
  let u = await User.findOne({ $or: [{ email: p.email }, { phone: p.phone }] });
  if (!u) {
    u = await User.create({
      displayName: p.name,
      phone: p.phone,
      email: p.email,
      passwordHash: demoPasswordHash,
      emailVerifiedAt: ago(10 * DAY),
    });
  }
  usersByKey[p.key] = u;
}

// 3. Tạo quan hệ bạn bè & lời mời kết bạn (idempotent)
async function upsertFriendship(u1, u2, status, requestedBy) {
  const [low, high] =
    String(u1._id) < String(u2._id) ? [u1._id, u2._id] : [u2._id, u1._id];
  await Friendship.findOneAndUpdate(
    { userLowId: low, userHighId: high },
    {
      $setOnInsert: {
        userLowId: low,
        userHighId: high,
        requestedBy: requestedBy._id,
        status,
      },
    },
    { upsert: true },
  );
}

for (const p of DEMO_PEOPLE) {
  if (p.rel === "friend") {
    await upsertFriendship(primaryUser, usersByKey[p.key], "accepted", primaryUser);
  } else if (p.rel === "incoming") {
    await upsertFriendship(primaryUser, usersByKey[p.key], "pending", usersByKey[p.key]);
  }
}

// Helper tạo tin nhắn cho hội thoại mới
async function appendMessages(conv, entries) {
  let seq = conv.nextSeq || 0;
  let lastMsg = null;
  const createdMsgs = [];
  for (const item of entries) {
    seq += 1;
    const sender = usersByKey[item.from] || primaryUser;
    const createdAt = ago(item.agoMs);
    const msg = await Message.create({
      conversationId: conv._id,
      senderId: sender._id,
      seq,
      type: "text",
      content: item.text,
      normalizedContent: normalizeVietnamese(item.text),
      clientMessageId: `atlas-demo-${randomUUID()}`,
      reactions: item.reaction
        ? [{ emoji: item.reaction, userId: primaryUser._id }]
        : [],
      createdAt,
      updatedAt: createdAt,
    });
    lastMsg = msg;
    createdMsgs.push(msg);
  }
  if (lastMsg) {
    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          nextSeq: seq,
          lastMessageId: lastMsg._id,
          lastMessageAt: lastMsg.createdAt,
        },
      },
    );
  }
  return createdMsgs;
}

// 4. Tạo 5 hội thoại 1-1 với bạn bè + 2 hội thoại người lạ
const DIRECT_CHATS = [
  {
    key: "ha",
    labels: ["do-an"],
    pinned: true,
    unreadFromEnd: 1,
    messages: [
      { from: "ha", agoMs: 2 * DAY + 3 * HOUR, text: "Chiều nay cậu rảnh không, mình rà lại phần mô hình MongoDB cho báo cáo nhé?" },
      { from: "me", agoMs: 2 * DAY + 2 * HOUR, text: "Ok Hà, khoảng 15h mình gọi trong nhóm luôn cho tiện." },
      { from: "ha", agoMs: 1 * DAY + 4 * HOUR, text: "Mình vừa bổ sung xong bảng mô tả collection và TTL index cho sessions, email_verifications rồi nha." },
      { from: "me", agoMs: 1 * DAY + 3 * HOUR, text: "Quá chuẩn, nhớ ghi thêm phần Replica Set hỗ trợ Transaction gửi tin và bình chọn nữa nhé!", reaction: "👍" },
      { from: "ha", agoMs: 25 * MIN, text: "Mình cập nhật xong slide bảo vệ rồi, tối nay test thử trên bản deploy Render nhé!" },
    ],
  },
  {
    key: "tuan",
    labels: ["cong-viec"],
    unreadFromEnd: 0,
    messages: [
      { from: "tuan", agoMs: 1 * DAY + 6 * HOUR, text: "Link deploy Render chạy mượt lắm nha, Socket.IO kết nối tức thì luôn." },
      { from: "me", agoMs: 1 * DAY + 5 * HOUR, text: "Tốt rồi, lát nữa Tuấn test giúp mình tính năng hẹn giờ gửi tin với bình chọn nhóm nha." },
      { from: "tuan", agoMs: 2 * HOUR, text: "Đã test cả 2 rồi, hoạt động ổn áp cả giao diện sáng lẫn tối!" },
      { from: "me", agoMs: 1 * HOUR + 40 * MIN, text: "Cảm ơn Tuấn nhiều, sáng mai 9h cà phê bàn kịch bản demo nhé." },
    ],
  },
  {
    key: "nam",
    labels: ["do-an", "quan-trong"],
    unreadFromEnd: 1,
    messages: [
      { from: "nam", agoMs: 3 * DAY, text: "Mình vừa đo thử tốc độ tìm kiếm tin nhắn tiếng Việt không dấu, gần như tức thì." },
      { from: "me", agoMs: 3 * DAY - 20 * MIN, text: "Có index theo normalizedContent nên query rất nhẹ." },
      { from: "nam", agoMs: 4 * HOUR, text: "À tối nay nhớ xuất bản backup dữ liệu Atlas để dự phòng lúc chấm đồ án nha!" },
    ],
  },
  {
    key: "anh",
    labels: ["ban-be"],
    unreadFromEnd: 0,
    messages: [
      { from: "anh", agoMs: 1 * DAY + 2 * HOUR, text: "Tối thứ 7 cả nhóm đi ăn mừng nộp đồ án không?" },
      { from: "me", agoMs: 1 * DAY + 1 * HOUR, text: "Chốt luôn! Để mình tạo bình chọn quán ăn trong nhóm." },
      { from: "anh", agoMs: 5 * HOUR, text: "Ok mình đặt bàn trước cho chắc nhé!" },
    ],
  },
  {
    key: "linh",
    labels: ["ban-be"],
    unreadFromEnd: 0,
    messages: [
      { from: "linh", agoMs: 2 * DAY, text: "Cậu gửi mình xin mẫu báo cáo chương 3 được không?" },
      { from: "me", agoMs: 2 * DAY - 15 * MIN, text: "Mình vừa gửi vào nhóm Đồ Án rồi đó Linh, vào tab Tài liệu là thấy ngay." },
    ],
  },
  // 2 người lạ
  {
    key: "hr",
    labels: [],
    unreadFromEnd: 1,
    stranger: true,
    messages: [
      { from: "hr", agoMs: 6 * HOUR, text: "Chào bạn, mình là Mai Chi bên HR TechCorp. Mình thấy dự án SwiftMsg của bạn rất ấn tượng, không biết bạn có quan tâm vị trí Thực tập Fullstack không?" },
    ],
  },
  {
    key: "ship",
    labels: [],
    unreadFromEnd: 1,
    stranger: true,
    messages: [
      { from: "ship", agoMs: 3 * HOUR, text: "Alo bạn ơi mình giao đơn hàng bàn phím cơ ở cổng trường, lát xuống nhận giúp mình nha." },
    ],
  },
];

let createdDirectCount = 0;
for (const dc of DIRECT_CHATS) {
  const other = usersByKey[dc.key];
  const [low, high] =
    String(primaryUser._id) < String(other._id)
      ? [primaryUser._id, other._id]
      : [other._id, primaryUser._id];
  const directKey = `${low}:${high}`;

  const exists = await Conversation.findOne({ type: "direct", directKey });
  if (exists) continue;

  const conv = await Conversation.create({
    type: "direct",
    directKey,
    createdBy: dc.stranger ? other._id : primaryUser._id,
    nextSeq: 0,
  });

  const msgs = await appendMessages(conv, dc.messages);
  const myReadSeq = Math.max(0, msgs.length - (dc.unreadFromEnd || 0));

  await ConversationMember.insertMany([
    {
      conversationId: conv._id,
      userId: primaryUser._id,
      role: "member",
      status: "active",
      lastReadSeq: myReadSeq,
      pinnedAt: dc.pinned ? ago(1 * DAY) : undefined,
      labelIds: dc.labels || [],
    },
    {
      conversationId: conv._id,
      userId: other._id,
      role: "member",
      status: "active",
      lastReadSeq: msgs.length,
    },
  ]);
  createdDirectCount += 1;
}

// 5. Tạo 3 nhóm tiêu biểu (2 nhóm AI + 1 nhóm thường) kèm Bình chọn & Đầu việc AI
const DEMO_GROUPS = [
  {
    name: "Đồ Án CSDL Phi Quan Hệ",
    aiEnabled: true,
    pinned: true,
    labels: ["do-an", "quan-trong"],
    members: ["ha", "tuan", "nam", "linh"],
    deputy: "ha",
    unreadFromEnd: 2,
    messages: [
      { from: "me", agoMs: 4 * DAY, text: "Chào cả nhóm! Nhóm này bật Trợ lý AI để hỗ trợ tóm tắt, hỏi tài liệu và gom đầu việc cho đồ án SwiftMsg nhé." },
      { from: "ha", agoMs: 3 * DAY + 5 * HOUR, text: "Thống nhất dùng MongoDB Atlas (Replica Set) cho Transaction và Hybrid Vector RAG lưu embedding trong document_chunks." },
      { from: "tuan", agoMs: 2 * DAY + 3 * HOUR, text: "Mình đã kiểm tra xong bộ test 17 suite backend, tất cả đều PASS 100%." },
      { from: "nam", agoMs: 1 * DAY + 4 * HOUR, text: "Nhờ Hà hoàn thiện chương 2 mô tả schema MongoDB trước 20h tối nay nhé." },
      { from: "me", agoMs: 1 * DAY + 2 * HOUR, text: "Tuấn kiểm tra lại link deploy Render và UptimeRobot trước sáng mai giúp nhóm nha." },
      { from: "linh", agoMs: 5 * HOUR, text: "Linh phụ trách ghép slide thuyết trình và kịch bản demo live trước thứ 6 nhé!" },
      { from: "ha", agoMs: 40 * MIN, text: "Mọi người nhớ vào bình chọn khung giờ chạy thử demo bên dưới nha." },
      { from: "tuan", agoMs: 15 * MIN, text: "Mình vote 20:00 tối nay luôn cho thoải mái!" },
    ],
    pinIndex: 1,
    poll: {
      question: "Chốt giờ chạy thử demo trước buổi bảo vệ?",
      options: ["19:30 tối nay", "20:00 tối nay", "09:00 sáng mai"],
      allowMultiple: false,
      anonymous: false,
      votes: [
        { user: "tuan", optionIdx: 1 },
        { user: "ha", optionIdx: 1 },
        { user: "nam", optionIdx: 0 },
      ],
    },
    tasks: [
      { title: "Hoàn thiện chương 2 mô tả schema MongoDB & TTL index", assigneeName: "Trần Thu Hà", dueText: "20h tối nay", status: "todo", extractedByAi: true },
      { title: "Kiểm tra link deploy Render và UptimeRobot", assigneeName: "Nguyễn Minh Tuấn", dueText: "Sáng mai", status: "done", extractedByAi: true },
      { title: "Ghép slide thuyết trình và kịch bản demo live", assigneeName: "Phạm Khánh Linh", dueText: "Trước thứ 6", status: "todo", extractedByAi: true },
    ],
  },
  {
    name: "Team Phát Triển SwiftMsg",
    aiEnabled: true,
    pinned: false,
    labels: ["cong-viec"],
    members: ["tuan", "bao", "huy"],
    deputy: "tuan",
    unreadFromEnd: 1,
    messages: [
      { from: "bao", agoMs: 2 * DAY, text: "Giao diện Dark Mode trên cả trang chat và cài đặt nhìn đồng bộ lắm rồi." },
      { from: "huy", agoMs: 1 * DAY, text: "Mình vừa test tính năng chỉnh sửa tin nhắn trong 15 phút và thu hồi 2 chế độ, chạy rất mượt." },
      { from: "me", agoMs: 5 * HOUR, text: "Nhờ Bảo rà lại phần Responsive trên màn hình nhỏ trước khi khóa bản demo nhé." },
      { from: "tuan", agoMs: 50 * MIN, text: "Đã bật Google Apps Script gửi OTP qua HTTPS 443, đăng ký trên Render nhận mail trong 2 giây!" },
    ],
    tasks: [
      { title: "Rà soát Responsive trên màn hình nhỏ trước khi khóa bản demo", assigneeName: "Đỗ Quốc Bảo", dueText: "Hôm nay", status: "todo", extractedByAi: true },
    ],
  },
  {
    name: "Hội Bạn Thân CNTT",
    aiEnabled: false,
    pinned: false,
    labels: ["ban-be"],
    members: ["anh", "vy", "linh", "bao"],
    deputy: "anh",
    unreadFromEnd: 0,
    messages: [
      { from: "vy", agoMs: 2 * DAY, text: "Cuối tuần này xong đồ án rồi, cả hội đi ăn lẩu nướng nhé mọi người!" },
      { from: "anh", agoMs: 1 * DAY + 18 * HOUR, text: "Quá hợp lý luôn, tạo bình chọn chọn quán đi." },
      { from: "me", agoMs: 1 * DAY + 12 * HOUR, text: "Mình tạo bình chọn ngay bên dưới, mọi người vote nhé!" },
    ],
    poll: {
      question: "Cuối tuần đi ăn món gì mừng nộp đồ án?",
      options: ["Lẩu Thái Tomyum", "Nướng BBQ Hàn Quốc", "Cà phê boardgame"],
      allowMultiple: true,
      anonymous: false,
      votes: [
        { user: "vy", optionIdx: 0 },
        { user: "anh", optionIdx: 1 },
        { user: "linh", optionIdx: 0 },
      ],
    },
  },
];

let createdGroupCount = 0;
for (const g of DEMO_GROUPS) {
  const exists = await Conversation.findOne({ type: "group", name: g.name });
  if (exists) continue;

  const conv = await Conversation.create({
    type: "group",
    name: g.name,
    aiEnabled: g.aiEnabled,
    createdBy: primaryUser._id,
    nextSeq: 0,
  });

  const msgs = await appendMessages(conv, g.messages);
  let lastSeq = msgs.length;

  // Ghim 1 tin quan trọng nếu có
  if (typeof g.pinIndex === "number" && msgs[g.pinIndex]) {
    await MessagePin.create({
      conversationId: conv._id,
      messageId: msgs[g.pinIndex]._id,
      pinnedBy: primaryUser._id,
    });
  }

  // Tạo tin nhắn Bình chọn nếu có
  if (g.poll) {
    lastSeq += 1;
    const options = g.poll.options.map((text, idx) => ({
      id: `opt-${idx + 1}`,
      text,
      voterIds: (g.poll.votes || [])
        .filter((v) => v.optionIdx === idx)
        .map((v) => usersByKey[v.user]._id),
    }));
    const pollDoc = await Poll.create({
      conversationId: conv._id,
      creatorId: primaryUser._id,
      question: g.poll.question,
      options,
      allowMultiple: g.poll.allowMultiple,
      anonymous: g.poll.anonymous,
    });
    const pollMsg = await Message.create({
      conversationId: conv._id,
      senderId: primaryUser._id,
      seq: lastSeq,
      type: "poll",
      content: g.poll.question,
      normalizedContent: normalizeVietnamese(g.poll.question),
      pollId: pollDoc._id,
      clientMessageId: `atlas-poll-${randomUUID()}`,
      createdAt: ago(10 * MIN),
      updatedAt: ago(10 * MIN),
    });
    pollDoc.messageId = pollMsg._id;
    await pollDoc.save();
    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          nextSeq: lastSeq,
          lastMessageId: pollMsg._id,
          lastMessageAt: pollMsg.createdAt,
        },
      },
    );
  }

  // Tạo Đầu việc AI nếu có
  if (Array.isArray(g.tasks) && g.tasks.length) {
    await GroupTask.insertMany(
      g.tasks.map((t, idx) => ({
        groupId: conv._id,
        createdBy: primaryUser._id,
        title: t.title,
        assigneeName: t.assigneeName,
        dueText: t.dueText,
        status: t.status,
        extractedByAi: t.extractedByAi,
        sourceMessageId: msgs[Math.min(idx + 3, msgs.length - 1)]?._id,
      })),
    );
  }

  const myReadSeq = Math.max(0, lastSeq - (g.unreadFromEnd || 0));
  const memberDocs = [
    {
      conversationId: conv._id,
      userId: primaryUser._id,
      role: "owner",
      status: "active",
      lastReadSeq: myReadSeq,
      pinnedAt: g.pinned ? ago(1 * DAY) : undefined,
      labelIds: g.labels || [],
    },
    ...g.members.map((mKey) => ({
      conversationId: conv._id,
      userId: usersByKey[mKey]._id,
      role: g.deputy === mKey ? "deputy" : "member",
      status: "active",
      lastReadSeq: lastSeq,
    })),
  ];
  await ConversationMember.insertMany(memberDocs);
  createdGroupCount += 1;
}

console.log(
  `Hoàn tất nạp dữ liệu demo vào Atlas! Đã thêm ${createdDirectCount} chat 1-1 và ${createdGroupCount} nhóm (kèm bình chọn, đầu việc AI, thẻ phân loại & lời mời kết bạn).`,
);
await mongoose.disconnect();
