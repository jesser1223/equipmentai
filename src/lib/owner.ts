/**
 * The platform owner (super admin). Recognised by user ID (OWNER_USER_ID) or by
 * sign-in email (OWNER_EMAILS, comma separated). Either one is enough.
 */
export function isConfiguredOwner(userId: string | null | undefined, email?: string | null) {
  const ownerId = process.env.OWNER_USER_ID?.trim();
  if (ownerId && userId && userId === ownerId) return true;
  const emails = (process.env.OWNER_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return !!email && emails.includes(email.trim().toLowerCase());
}

export function ownerConfigured() {
  return !!process.env.OWNER_USER_ID?.trim() || !!process.env.OWNER_EMAILS?.trim();
}
