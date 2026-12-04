import { describe, expect, it } from "vitest";

import { canEdit, effectiveRole, isOwner, maxRole } from "../../server/src/access";
import type { User } from "../../server/src/users";

const user = (isAdmin = false) => ({ id: "u1", principal: "anna@example.com", displayName: "Anna", isAdmin }) as unknown as User;

describe("Rechte", () => {
  it("maxRole nimmt die höchste Rolle", () => {
    expect(maxRole(null, "viewer", "editor")).toBe("editor");
    expect(maxRole("owner", "viewer")).toBe("owner");
    expect(maxRole(null, undefined)).toBeNull();
  });

  it("nur Bearbeiter und Besitzer dürfen bearbeiten", () => {
    expect(canEdit("viewer")).toBe(false);
    expect(canEdit(null)).toBe(false);
    expect(canEdit("editor")).toBe(true);
    expect(canEdit("owner")).toBe(true);
    expect(isOwner("editor")).toBe(false);
  });

  it("geschlossener Raum ohne Mitgliedschaft: kein Zugriff", () => {
    expect(effectiveRole(user(), null, "none")).toBeNull();
  });

  it("offener Raum gibt die freigegebene Rolle, Mitgliedschaft kann sie erhöhen", () => {
    expect(effectiveRole(user(), null, "viewer")).toBe("viewer");
    expect(effectiveRole(user(), "editor", "viewer")).toBe("editor");
    expect(effectiveRole(user(), "viewer", "editor")).toBe("editor");
  });

  it("Admins sind überall Besitzer", () => {
    expect(effectiveRole(user(true), null, "none")).toBe("owner");
  });
});
