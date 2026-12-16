import { ConversationMember as Member } from "../models.js";
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { statusCode: status });
};
export async function notify(req, conversationId, event, data) {
  const io = req.app.get("io");
  if (!io) return;
  const members = await Member.find({ conversationId, status: "active" });
  for (const member of members)
    io.to("user:" + member.userId).emit(event, data);
}
export const same = (a, b) => String(a) === String(b);
export async function membership(cid, uid, required = false) {
  const member = await Member.findOne({
    conversationId: cid,
    userId: uid,
    status: "active",
  });
  if (!member) fail(403, "Access denied");
  if (required === true || required === "owner") {
    if (member.role !== "owner") fail(403, "Access denied");
  } else if (required === "manager") {
    if (!["owner", "deputy"].includes(member.role)) fail(403, "Access denied");
  }
  return member;
}
