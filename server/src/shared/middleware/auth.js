import { AppError } from '../errors/AppError.js';

/**
 * Middleware xác thực người dùng
 * Hỗ trợ header Authorization hoặc x-user-id để tiện phát triển / test
 */
export const requireAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const customUserId = req.headers['x-user-id'];

  if (customUserId) {
    req.user = {
      _id: customUserId,
      username: req.headers['x-username'] || `User_${customUserId.slice(-4)}`,
    };
    return next();
  }

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    // Giả lập giải mã token hoặc tích hợp jsonwebtoken
    req.user = {
      _id: token.length > 10 ? token.slice(-24) : '65f1a2b3c4d5e6f7a8b9c0d1',
      username: 'sample_user',
    };
    return next();
  }

  // Chế độ phát triển linh hoạt: cho phép bypass với anonymous user nếu chưa gửi token
  req.user = {
    _id: '65f1a2b3c4d5e6f7a8b9c0d1',
    username: 'demo_user',
    displayName: 'Demo User',
  };
  next();
};
