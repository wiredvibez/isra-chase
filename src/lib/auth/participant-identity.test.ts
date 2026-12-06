import { describe, expect, it } from "vitest";
import {
  classifyAccount,
  isStaffAccount,
  isStaffUser,
  normalizeParticipantEmail,
} from "./participant-identity";

describe("normalizeParticipantEmail", () => {
  it("trims and lowercases so the same person is one account", () => {
    expect(normalizeParticipantEmail("  Noa@School.COM ")).toBe("noa@school.com");
  });
});

describe("classifyAccount", () => {
  it("treats a missing user as someone we can create", () => {
    expect(classifyAccount(null)).toBe("new");
  });

  it("reuses a passwordless participant", () => {
    expect(classifyAccount({ providerIds: [], disabled: false })).toBe("participant");
  });

  it("treats a leftover anonymous provider as a participant, not staff", () => {
    expect(classifyAccount({ providerIds: ["anonymous"], disabled: false })).toBe("participant");
  });

  it("refuses a password account", () => {
    expect(classifyAccount({ providerIds: ["password"], disabled: false })).toBe("staff");
  });

  it("refuses a Google account", () => {
    expect(classifyAccount({ providerIds: ["google.com"], disabled: false })).toBe("staff");
  });

  it("refuses a disabled account before looking at providers", () => {
    expect(classifyAccount({ providerIds: ["password"], disabled: true })).toBe("disabled");
    expect(classifyAccount({ providerIds: [], disabled: true })).toBe("disabled");
  });
});

describe("isStaffAccount", () => {
  it("stays false when a participant claim is set, even with a password provider", () => {
    expect(
      isStaffAccount({
        providerIds: ["password"],
        disabled: false,
        participant: true,
      }),
    ).toBe(false);
  });

  it("is true for a password account with no participant claim", () => {
    expect(isStaffAccount({ providerIds: ["password"], disabled: false })).toBe(true);
  });
});

describe("isStaffUser", () => {
  it("is true only for a linked sign-in provider", () => {
    expect(isStaffUser({ isAnonymous: false, providerData: [{ providerId: "password" }] })).toBe(
      true,
    );
    expect(isStaffUser({ isAnonymous: false, providerData: [{ providerId: "google.com" }] })).toBe(
      true,
    );
  });

  it("is false for anonymous guests and passwordless participants", () => {
    expect(isStaffUser({ isAnonymous: true, providerData: [] })).toBe(false);
    expect(isStaffUser({ isAnonymous: false, providerData: [] })).toBe(false);
  });

  it("is false when the participant claim is set, even after a password is linked", () => {
    expect(
      isStaffUser(
        { isAnonymous: false, providerData: [{ providerId: "password" }] },
        { participant: true },
      ),
    ).toBe(false);
  });
});
