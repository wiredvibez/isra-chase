import { adminAuth, isAdminConfigured } from "@/lib/firebase/admin";
import {
  classifyAccount,
  normalizeParticipantEmail,
  readErrorCode,
} from "@/lib/auth/participant-identity";
import { ApiError, badRequest, handler, readJson } from "@/lib/server/http";
import { z } from "zod";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .email("זה לא נראה כמו כתובת אימייל."),
  displayName: z.string().trim().min(1, "צריך שם.").max(60),
  /** Present when the browser is still an anonymous guest. */
  anonymousToken: z.string().min(1).max(8192).optional(),
});

const ORGANIZER_MESSAGE = "האימייל הזה שייך למארגן. מארגנים נכנסים עם סיסמה.";
const DISABLED_MESSAGE = "החשבון הזה חסום.";
const EMAIL_IN_USE =
  "האימייל הזה כבר שמור על מישהו אחר. בחרו אימייל אחר, או צאו מהאורח ואז היכנסו עם האימייל השמור.";

/**
 * Sign a participant in by email, with no password.
 *
 * The email is only an identity key: the same address returns the same uid,
 * and that uid is how their chases are stored. Organizer accounts keep their
 * password — this route will not mint a token for anyone who already has a
 * sign-in provider.
 */
export async function POST(request: Request) {
  return handler(async () => {
    if (!isAdminConfigured()) {
      throw new ApiError(
        500,
        "Server is missing FIREBASE_SERVICE_ACCOUNT_KEY.",
        "not_configured",
      );
    }

    const input = bodySchema.parse(await readJson(request));
    const email = normalizeParticipantEmail(input.email);
    const auth = adminAuth();
    const anonymousUid = await anonymousUidFrom(input.anonymousToken);

    let user = await findByEmail(email);
    if (user) {
      assertParticipant(classifyAccount(snapshot(user)));
      // Switching an anonymous guest onto someone else's uid would strand
      // every chase already stored under the guest. Keep the guest session.
      if (anonymousUid && user.uid !== anonymousUid) {
        throw new ApiError(409, EMAIL_IN_USE, "email_in_use");
      }
    } else if (anonymousUid) {
      try {
        await auth.updateUser(anonymousUid, {
          email,
          displayName: input.displayName,
          emailVerified: false,
        });
        user = await auth.getUser(anonymousUid);
      } catch (error) {
        const code = readErrorCode(error);
        if (code === "auth/invalid-email") {
          throw badRequest("זה לא נראה כמו כתובת אימייל.");
        }
        if (code === "auth/email-already-exists") {
          throw new ApiError(409, EMAIL_IN_USE, "email_in_use");
        }
        throw error;
      }
    } else {
      try {
        user = await auth.createUser({
          email,
          displayName: input.displayName,
          emailVerified: false,
        });
      } catch (error) {
        const code = readErrorCode(error);
        if (code === "auth/invalid-email") {
          throw badRequest("זה לא נראה כמו כתובת אימייל.");
        }
        if (code !== "auth/email-already-exists") throw error;
        user = await findByEmail(email);
        if (!user) throw error;
        assertParticipant(classifyAccount(snapshot(user)));
      }
    }

    if (!user) throw new ApiError(500, "משהו השתבש אצלנו. תנסו שוב.", "internal");

    if (user.displayName !== input.displayName) {
      await auth.updateUser(user.uid, { displayName: input.displayName });
    }

    await markParticipant(
      user.uid,
      user.customClaims as Record<string, unknown> | undefined,
    );
    const token = await auth.createCustomToken(user.uid);
    return { token };
  });
}

/**
 * The claim, not the provider list, is what bars a player from the studio.
 * A client can attach a password after this sign-in; it cannot clear the claim.
 */
async function markParticipant(
  uid: string,
  claims: Record<string, unknown> | undefined,
) {
  if (claims?.participant === true) return;
  await adminAuth().setCustomUserClaims(uid, { ...claims, participant: true });
}

async function anonymousUidFrom(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    if (decoded.firebase?.sign_in_provider !== "anonymous") return null;
    return decoded.uid;
  } catch {
    throw badRequest("הכניסה של האורח לא תקינה. תנסו שוב.");
  }
}

function snapshot(user: { providerData: { providerId: string }[]; disabled: boolean }) {
  return {
    providerIds: user.providerData.map((provider) => provider.providerId),
    disabled: user.disabled,
  };
}

function assertParticipant(kind: ReturnType<typeof classifyAccount>) {
  if (kind === "staff") {
    throw new ApiError(403, ORGANIZER_MESSAGE, "organizer_account");
  }
  if (kind === "disabled") {
    throw new ApiError(403, DISABLED_MESSAGE, "account_disabled");
  }
}

async function findByEmail(email: string) {
  try {
    return await adminAuth().getUserByEmail(email);
  } catch (error) {
    if (readErrorCode(error) === "auth/user-not-found") return null;
    throw error;
  }
}
