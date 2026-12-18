import mongoose from "mongoose";
import {
  User,
  Friendship,
  Conversation,
  ConversationMember as Member,
  Message,
} from "../../models.js";
import { fail } from "../auth/validation.js";

export function normalizeSearch(value) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}
export function conversationFilters(query) {
  const folder = query.folder ?? "all",
    unread = query.unreadOnly ?? "false",
    q = query.q ?? "",
    labelId = query.labelId ?? "";
  if (!["all", "main", "strangers"].includes(folder))
    fail(422, "Mục hội thoại không hợp lệ");
  if (!["true", "false"].includes(unread))
    fail(422, "Bộ lọc chưa đọc không hợp lệ");
  if (typeof q !== "string" || q.length > 100)
    fail(422, "Từ khóa tìm kiếm tối đa 100 ký tự");
  if (typeof labelId !== "string" || labelId.length > 32)
    fail(422, "Mã nhãn lọc không hợp lệ");
  return {
    folder,
    unreadOnly: unread === "true",
    q: normalizeSearch(q),
    labelId: labelId.trim(),
  };
}
export async function conversationList(
  userId,
  {
    folder = "all",
    unreadOnly = false,
    q = "",
    labelId = "",
    conversationId,
  } = {},
) {
  const own = await Member.find({
    userId,
    status: "active",
    ...(conversationId ? { conversationId } : {}),
  }).lean();
  if (!own.length) return [];
  const ids = own.map((m) => m.conversationId),
    ownById = new Map(own.map((m) => [String(m.conversationId), m]));
  const [conversations, members, friendships, unread] = await Promise.all([
    Conversation.find({ _id: { $in: ids } })
      .populate(
        "lastMessageId",
        "content type senderId seq recalledAt createdAt",
      )
      .lean(),
    Member.find({ conversationId: { $in: ids }, status: "active" })
      .populate("userId", "displayName avatarKey")
      .lean(),
    Friendship.find({
      status: "accepted",
      $or: [{ userLowId: userId }, { userHighId: userId }],
    })
      .select("userLowId userHighId")
      .lean(),
    Message.aggregate([
      {
        $match: {
          senderId: { $ne: new mongoose.Types.ObjectId(userId) },
          $or: own.map((m) => ({
            conversationId: m.conversationId,
            seq: { $gt: m.lastReadSeq },
          })),
        },
      },
      { $group: { _id: "$conversationId", count: { $sum: 1 } } },
    ]),
  ]);
  const friends = new Set(
    friendships.map((f) =>
      String(f.userLowId) === String(userId)
        ? String(f.userHighId)
        : String(f.userLowId),
    ),
  );
  const membersById = new Map();
  for (const m of members) {
    const id = String(m.conversationId);
    if (!membersById.has(id)) membersById.set(id, []);
    membersById.get(id).push(m);
  }
  const unreadById = new Map(unread.map((row) => [String(row._id), row.count]));
  return conversations
    .map((c) => {
      const list = membersById.get(String(c._id)) || [];
      const ownMember = ownById.get(String(c._id));
      const other = list.find(
        (m) => m.userId && String(m.userId._id) !== String(userId),
      )?.userId;
      const otherReadSeq = list.reduce((max, m) => {
        if (!m.userId || String(m.userId._id) === String(userId)) return max;
        return Math.max(max, m.lastReadSeq || 0);
      }, 0);
      const lastSenderId = c.lastMessageId?.senderId
        ? String(c.lastMessageId.senderId)
        : null;
      const lastSenderName = lastSenderId
        ? list.find((m) => m.userId && String(m.userId._id) === lastSenderId)
            ?.userId?.displayName || ""
        : "";
      return {
        ...c,
        name:
          c.type === "direct"
            ? other?.displayName || "Tài khoản không còn tồn tại"
            : c.name,
        members: list,
        otherUser: other || null,
        stranger:
          c.type === "direct" && (!other || !friends.has(String(other._id))),
        unreadCount: unreadById.get(String(c._id)) || 0,
        lastReadSeq: ownMember.lastReadSeq,
        otherReadSeq,
        lastSenderName,
        pinnedAt: ownMember.pinnedAt || null,
        muted: Boolean(ownMember.muted),
        labelIds: ownMember.labelIds || [],
      };
    })
    .filter(
      (c) =>
        (folder === "all" ||
          (folder === "strangers" ? c.stranger : !c.stranger)) &&
        (!unreadOnly || c.unreadCount > 0) &&
        (!labelId || (c.labelIds || []).includes(labelId)) &&
        (!q || normalizeSearch(c.name || "").includes(q)),
    )
    .sort((a, b) => {
      const pinA = a.pinnedAt ? new Date(a.pinnedAt).getTime() : 0;
      const pinB = b.pinnedAt ? new Date(b.pinnedAt).getTime() : 0;
      if (pinA !== pinB) return pinB - pinA;
      return (
        new Date(b.lastMessageAt || b.createdAt) -
          new Date(a.lastMessageAt || a.createdAt) ||
        String(b._id).localeCompare(String(a._id))
      );
    });
}
export async function openDirectConversation(userId, targetId) {
  if (typeof targetId !== "string" || !mongoose.isObjectIdOrHexString(targetId))
    fail(422, "Người nhận không hợp lệ", {
      userId: "ID người nhận không hợp lệ",
    });
  targetId = new mongoose.Types.ObjectId(targetId).toHexString();
  if (String(userId) === targetId)
    fail(422, "Không thể mở chat riêng với chính mình");
  const pair = [String(userId), targetId].sort(),
    directKey = pair.join(":");
  let result,
    created = false;
  try {
    await mongoose.connection.transaction(async (session) => {
      created = false;
      if (!(await User.exists({ _id: targetId }).session(session)))
        fail(404, "Người nhận không tồn tại");
      result = await Conversation.findOne({
        type: "direct",
        directKey,
      }).session(session);
      if (result) return;
      [result] = await Conversation.create(
        [{ type: "direct", directKey, createdBy: userId }],
        { session, ordered: true },
      );
      await Member.create(
        pair.map((id) => ({ conversationId: result._id, userId: id })),
        { session, ordered: true },
      );
      created = true;
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    result = await Conversation.findOne({ type: "direct", directKey });
    if (!result) throw error;
    created = false;
  }
  const members = await Member.find({
    conversationId: result._id,
    status: "active",
  }).select("userId");
  if (
    members.length !== 2 ||
    !pair.every((id) => members.some((m) => String(m.userId) === id))
  )
    fail(409, "Hội thoại cần được khôi phục trước khi mở");
  return { conversation: result, created };
}

export async function createGroupConversation(
  creatorId,
  { name, memberIds, groupType, aiEnabled } = {},
) {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100)
    fail(422, "Tên nhóm từ 1 đến 100 ký tự", {
      name: "Nhập tên nhóm hợp lệ",
    });

  let enableAi = false;
  if (groupType !== undefined) {
    if (!["normal", "ai"].includes(groupType))
      fail(422, "Loại nhóm không hợp lệ", {
        groupType: "Chọn nhóm thường hoặc nhóm AI",
      });
    enableAi = groupType === "ai";
  } else if (aiEnabled !== undefined) {
    if (typeof aiEnabled !== "boolean")
      fail(422, "Giá trị aiEnabled không hợp lệ");
    enableAi = aiEnabled;
  }

  if (!Array.isArray(memberIds))
    fail(422, "Nhóm cần tối thiểu 3 thành viên (gồm bạn và ít nhất 2 bạn bè)", {
      memberIds: "Chọn ít nhất 2 bạn bè",
    });

  const creatorHex = new mongoose.Types.ObjectId(creatorId).toHexString();
  const uniqueIds = [];
  const seen = new Set([creatorHex]);

  for (const rawId of memberIds) {
    if (typeof rawId !== "string" || !mongoose.isObjectIdOrHexString(rawId))
      fail(422, "Danh sách thành viên chứa ID không hợp lệ", {
        memberIds: "ID thành viên không hợp lệ",
      });
    const hex = new mongoose.Types.ObjectId(rawId).toHexString();
    if (!seen.has(hex)) {
      seen.add(hex);
      uniqueIds.push(hex);
    }
  }

  if (uniqueIds.length < 2)
    fail(422, "Nhóm cần tối thiểu 3 thành viên (gồm bạn và ít nhất 2 bạn bè)", {
      memberIds: "Chọn ít nhất 2 bạn bè khác nhau",
    });

  let result;
  const now = new Date();
  await mongoose.connection.transaction(async (session) => {
    const existingCount = await User.countDocuments({
      _id: { $in: uniqueIds },
    }).session(session);
    if (existingCount !== uniqueIds.length)
      fail(404, "Một hoặc nhiều thành viên không tồn tại");

    const pairs = uniqueIds.map((id) => {
      const [userLowId, userHighId] = [creatorHex, id].sort();
      return { userLowId, userHighId, status: "accepted" };
    });
    const acceptedCount = await Friendship.countDocuments({
      $or: pairs,
    }).session(session);
    if (acceptedCount !== uniqueIds.length)
      fail(403, "Chỉ có thể thêm bạn bè khi tạo nhóm", {
        memberIds: "Tất cả thành viên ban đầu phải là bạn bè của bạn",
      });

    [result] = await Conversation.create(
      [
        {
          type: "group",
          name: name.trim(),
          aiEnabled: enableAi,
          ...(enableAi ? { aiEnabledAt: now } : {}),
          createdBy: creatorId,
        },
      ],
      { session, ordered: true },
    );

    await Member.create(
      [
        { conversationId: result._id, userId: creatorId, role: "owner" },
        ...uniqueIds.map((userId) => ({
          conversationId: result._id,
          userId,
          role: "member",
        })),
      ],
      { session, ordered: true },
    );
  });

  return {
    conversation: result,
    participantIds: [creatorHex, ...uniqueIds],
  };
}
