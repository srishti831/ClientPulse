export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  return typeof email === "string" && email.length <= 254 && EMAIL_PATTERN.test(email);
}

export function isValidPassword(password) {
  if (typeof password !== "string") return false;

  return (
    password.trim().length > 0 &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
}
