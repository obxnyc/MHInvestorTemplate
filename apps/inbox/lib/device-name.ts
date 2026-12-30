/** A registered device, in words somebody would use for it. */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/iphone/i.test(ua)) return "iPhone";
  if (/ipad/i.test(ua)) return "iPad";
  if (/android/i.test(ua)) return "Android phone";
  if (/macintosh/i.test(ua)) return "Mac";
  if (/windows/i.test(ua)) return "Windows computer";
  return "Another device";
}

export const isPhone = (userAgent: string | null): boolean => /iphone|android/i.test(userAgent ?? "");
