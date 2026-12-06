"use client";

import * as React from "react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { deleteField, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getDb, getFirebaseAuth } from "@/lib/firebase/client";
import { isStaffUser } from "@/lib/auth/participant-identity";
import { ApiClientError, apiPost } from "@/lib/api-client";

export interface AuthState {
  user: User | null;
  loading: boolean;
  /** False until custom claims for the current user have been read. */
  accessReady: boolean;
  /** Organizer session. A participant claim blocks this even with a password. */
  staff: boolean;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signInGuest: (displayName: string) => Promise<void>;
  /** Email only. Same address comes back to the same chases. No password. */
  signInParticipant: (email: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

async function postSession(idToken: string) {
  return fetch("/api/auth/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
}

/** Mirror the Firebase ID token into an httpOnly cookie for server routes. */
async function syncSession(user: User | null) {
  try {
    if (!user) {
      await fetch("/api/auth/session", { method: "DELETE" });
      return;
    }

    let response = await postSession(await user.getIdToken());

    // A 401 here means the server would not mint a cookie from the cached
    // token — usually because the session expired, so the refresh path no
    // longer applies. One forced token refresh is worth trying before we
    // give up and leave server-rendered pages unauthenticated.
    if (response.status === 401) {
      response = await postSession(await user.getIdToken(true));
    }

    if (!response.ok && process.env.NODE_ENV !== "production") {
      const body = await response.json().catch(() => null);
      console.warn(
        `[auth] session sync failed (${response.status})`,
        body?.code ?? body?.error ?? "",
      );
    }
  } catch {
    // Beyond that, a failed sync only costs server-side rendering of private
    // data; the client SDK remains authenticated either way.
  }
}

/** Create the user profile document on first sign-in. */
async function ensureUserDoc(user: User) {
  const ref = doc(getDb(), "users", user.uid);
  const snap = await getDoc(ref);
  // Email stays on the Auth user. The profile doc is readable by every
  // signed-in player, so writing it here would ignore "don't collect emails".
  const base = {
    displayName: user.displayName ?? "Player",
    photoURL: user.photoURL ?? null,
    isAnonymous: user.isAnonymous,
    updatedAt: serverTimestamp(),
  };
  if (!snap.exists()) {
    await setDoc(ref, { ...base, createdAt: serverTimestamp() });
  } else {
    await setDoc(ref, { ...base, email: deleteField() }, { merge: true });
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [participantClaim, setParticipantClaim] = React.useState(false);
  const [accessReady, setAccessReady] = React.useState(false);
  const staff = Boolean(user && isStaffUser(user, { participant: participantClaim }));

  React.useEffect(() => {
    const unsub = onIdTokenChanged(getFirebaseAuth(), async (next) => {
      setUser(next);
      if (!next) {
        setParticipantClaim(false);
        setAccessReady(true);
        setLoading(false);
        await syncSession(null);
        return;
      }
      try {
        const token = await next.getIdTokenResult();
        setParticipantClaim(token.claims.participant === true);
      } catch {
        setParticipantClaim(false);
      }
      setAccessReady(true);
      setLoading(false);
      await syncSession(next);
      await ensureUserDoc(next).catch(() => {});
    });
    return unsub;
  }, []);

  const value = React.useMemo<AuthState>(
    () => ({
      user,
      loading,
      accessReady,
      staff,
      async signInEmail(email, password) {
        await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
      },
      async signUpEmail(email, password, displayName) {
        const cred = await createUserWithEmailAndPassword(
          getFirebaseAuth(),
          email,
          password,
        );
        await updateProfile(cred.user, { displayName });
        await ensureUserDoc(cred.user);
        await syncSession(cred.user);
      },
      async signInGoogle() {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await signInWithPopup(getFirebaseAuth(), provider);
      },
      async signInGuest(displayName) {
        const cred = await signInAnonymously(getFirebaseAuth());
        await updateProfile(cred.user, { displayName });
        await ensureUserDoc(cred.user);
        await syncSession(cred.user);
      },
      async signInParticipant(email, displayName) {
        const current = getFirebaseAuth().currentUser;
        const anonymousToken = current?.isAnonymous
          ? await current.getIdToken()
          : undefined;
        const { token } = await apiPost<{ token: string }>("/api/auth/participant", {
          email,
          displayName,
          ...(anonymousToken ? { anonymousToken } : {}),
        });
        const cred = await signInWithCustomToken(getFirebaseAuth(), token);
        await updateProfile(cred.user, { displayName });
        await cred.user.reload();
        if (!cred.user.email) {
          throw new ApiClientError(
            500,
            "האימייל לא נשמר על החשבון. תנסו שוב.",
            "missing_email",
          );
        }
        await ensureUserDoc(cred.user);
        await syncSession(cred.user);
      },
      async resetPassword(email) {
        await sendPasswordResetEmail(getFirebaseAuth(), email);
      },
      async signOut() {
        await fbSignOut(getFirebaseAuth());
        await fetch("/api/auth/session", { method: "DELETE" });
      },
    }),
    [user, loading, accessReady, staff],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}
