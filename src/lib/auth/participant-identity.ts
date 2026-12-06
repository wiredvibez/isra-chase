/**
 * Participants sign in with an email and no password. The email is the stable
 * key, so the same address always resolves to the same Firebase user and the
 * chases saved under that uid come back with them.
 *
 * Accounts that already have a real sign-in provider (password, Google, …)
 * are organizers. Minting a custom token for them would skip that password,
 * so the participant door refuses them. A user we created here has no
 * linked provider at all. The `participant` custom claim is what keeps them
 * out of the studio even if they later attach a password in the browser —
 * provider data alone is not a secret the client can't add.
 */
export type AccountKind = "new" | "participant" | "staff" | "disabled";

export function normalizeParticipantEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Anonymous is not an organizer provider. Password and Google are. */
export function organizerProviderIds(providerIds: readonly string[]): string[] {
  return providerIds.filter((id) => id !== "anonymous");
}

export function classifyAccount(
  account: { providerIds: readonly string[]; disabled: boolean } | null,
): AccountKind {
  if (!account) return "new";
  if (account.disabled) return "disabled";
  if (organizerProviderIds(account.providerIds).length === 0) return "participant";
  return "staff";
}

/**
 * Studio access. A participant claim wins over a linked provider, so attaching
 * a password from the client SDK does not promote a player to organizer.
 */
export function isStaffAccount(
  account: {
    providerIds: readonly string[];
    disabled: boolean;
    participant?: boolean;
  } | null,
): boolean {
  if (!account || account.disabled || account.participant) return false;
  return classifyAccount(account) === "staff";
}

/** Client-side mirror. `participant` is the custom claim from the ID token. */
export function isStaffUser(
  user: {
    isAnonymous: boolean;
    providerData: ReadonlyArray<{ providerId: string }>;
  },
  claims?: { participant?: boolean },
): boolean {
  if (user.isAnonymous || claims?.participant) return false;
  return organizerProviderIds(user.providerData.map((provider) => provider.providerId)).length > 0;
}

export function readErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}
