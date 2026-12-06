/**
 * Participants sign in with an email and no password. The email is the stable
 * key, so the same address always resolves to the same Firebase user and the
 * chases saved under that uid come back with them.
 *
 * Accounts that already have a real sign-in provider (password, Google, …)
 * are organizers. Minting a custom token for them would skip that password,
 * so the participant door refuses them. A user we created here has no
 * linked provider at all.
 */
export type AccountKind = "new" | "participant" | "staff" | "disabled";

export function normalizeParticipantEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function classifyAccount(
  account: { providerIds: readonly string[]; disabled: boolean } | null,
): AccountKind {
  if (!account) return "new";
  if (account.disabled) return "disabled";
  if (account.providerIds.length === 0) return "participant";
  return "staff";
}

/** Client-side mirror of `staff`: anonymous and passwordless players are not. */
export function isStaffUser(user: {
  isAnonymous: boolean;
  providerData: ReadonlyArray<{ providerId: string }>;
}): boolean {
  return !user.isAnonymous && user.providerData.length > 0;
}

export function readErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}
