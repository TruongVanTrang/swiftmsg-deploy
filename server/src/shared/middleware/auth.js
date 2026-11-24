import jwt from "jsonwebtoken";
import { Session } from "../../models.js";
export async function requireAuth(req, res, next) {
  try {
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    if (!token)
      return res.status(401).json({ message: "Authentication required" });
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    const session = await Session.findOne({
      _id: payload.sid,
      userId: payload.sub,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (!session) return res.status(401).json({ message: "Session expired" });
    req.user = { _id: payload.sub };
    req.sessionId = payload.sid;
    next();
  } catch {
    res.status(401).json({ message: "Invalid access token" });
  }
}
