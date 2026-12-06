"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Rocket } from "lucide-react";
import { isStaffUser } from "@/lib/auth/participant-identity";
import { useAuth } from "@/lib/auth/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Menu } from "@/components/studio/menu";

/**
 * The Studio is organizer-only. Passwordless participants have a user, but
 * not a password, so the shell stays closed until the account has a real
 * sign-in provider. Children stay unmounted until then, and no Firestore
 * subscription starts.
 */
export default function StudioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const staff = Boolean(user && isStaffUser(user));

  React.useEffect(() => {
    if (!loading && !staff) {
      router.replace(`/signin?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, staff, pathname, router]);

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-4">
          <Link
            href="/studio"
            className="flex items-center gap-2 font-display text-base font-bold"
          >
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Rocket className="size-4" aria-hidden />
            </span>
            Isra Chase
            <span className="text-muted-foreground">סטודיו</span>
          </Link>
          <div className="flex-1" />
          {staff && user && (
            <Menu
              label="תפריט החשבון"
              trigger={
                <Avatar
                  name={user.displayName ?? user.email ?? "משתמש"}
                  src={user.photoURL}
                  size="sm"
                />
              }
              items={[
                {
                  id: "signout",
                  label: "יציאה",
                  icon: <LogOut className="size-4" aria-hidden />,
                  onSelect: () => void signOut(),
                },
              ]}
            />
          )}
        </div>
      </header>

      {staff ? (
        <main className="flex-1">{children}</main>
      ) : (
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-40 w-full" />
        </main>
      )}
    </div>
  );
}
