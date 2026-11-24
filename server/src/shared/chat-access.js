import { ConversationMember as Member } from "../models.js";
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { statusCode: status });
};
export async function notify(req, conversationId, event, data) {
  const members = await Member.find({ conversationId, status: "active" });
  for (const member of members)
    req.app
      .get("io")
      .to("user:" + member.userId)
      .emit(event, data);
}
export const same = (a, b) => String(a) === String(b);
export async function membership(cid, uid, owner = false) {
  const member = await Member.findOne({
    conversationId: cid,
    userId: uid,
    status: "active",
  });
  if (!member || (owner && member.role !== "owner")) fail(403, "Access denied");
  return member;
}
