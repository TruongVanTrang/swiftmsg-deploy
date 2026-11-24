export const fail = (statusCode, message, fields) => {
  throw Object.assign(new Error(message), { statusCode, fields });
};
export function emailValue(value) {
  if (typeof value !== "string")
    fail(422, "Email không hợp lệ", { email: "Nhập email hợp lệ" });
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(422, "Email không hợp lệ", { email: "Nhập email hợp lệ" });
  return email;
}
export function phoneValue(value) {
  if (typeof value !== "string")
    fail(422, "Số điện thoại không hợp lệ", {
      phone: "Nhập số điện thoại Việt Nam",
    });
  const phone = value.replace(/[\s()-]/g, "").replace(/^0/, "+84");
  if (!/^\+84[35789]\d{8}$/.test(phone))
    fail(422, "Số điện thoại không hợp lệ", {
      phone: "Nhập 10 chữ số di động Việt Nam hoặc dạng +84",
    });
  return phone;
}
export function nameValue(value) {
  if (typeof value !== "string")
    fail(422, "Tên không hợp lệ", { displayName: "Tên phải có 2–50 ký tự" });
  const name = value.trim();
  if (
    [...name].length < 2 ||
    [...name].length > 50 ||
    /[\p{Cc}\p{Cf}]/u.test(name)
  )
    fail(422, "Tên không hợp lệ", {
      displayName: "Tên phải có 2–50 ký tự, không chứa ký tự điều khiển",
    });
  return name;
}
export function passwordValue(password, confirmation) {
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password, "utf8") > 72 ||
    /\s/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[\p{P}\p{S}]/u.test(password)
  )
    fail(422, "Mật khẩu chưa đạt yêu cầu", {
      password:
        "8 ký tự trở lên, có chữ hoa, chữ thường, số và ký tự đặc biệt; không có khoảng trắng; tối đa 72 byte",
    });
  if (password !== confirmation)
    fail(422, "Mật khẩu xác nhận không khớp", {
      confirmPassword: "Nhập lại mật khẩu trùng khớp",
    });
  return password;
}
