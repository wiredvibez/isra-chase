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
});

const ORGANIZER_MESSAGE = "האימייל הזה שייך למארגן. מארגנים נכנסים עם סיסמה.";
const DISABLED_MESSAGE = "החשבון הזה חסום.";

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

    let user = await findByEmail(email);
    let kind = classifyAccount(user ? snapshot(user) : null);
    assertParticipant(kind);

    if (!user) {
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
        kind = classifyAccount(snapshot(user));
        assertParticipant(kind);
      }
    }

    if (user.displayName !== input.displayName) {
      await auth.updateUser(user.uid, { displayName: input.displayName });
    }

    const token = await auth.createCustomToken(user.uid);
    return { token };
  });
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
