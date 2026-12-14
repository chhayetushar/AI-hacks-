import { z } from "zod";

export const signupSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required").max(128),
});

/**
 * Validate `?next=` post-login redirect targets as strict same-origin relative paths.
 * Rejects protocol-relative `//`, URL schemes (e.g. `https:`, `javascript:`), and backslashes.
 */
export function isSafeInternalRedirect(next: string | null | undefined): next is string {
  if (!next) return false;
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return false;
  if (trimmed.includes("\\") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return false;
  }
  if (trimmed.includes(":")) return false;
  try {
    const decoded = decodeURIComponent(trimmed);
    if (decoded.startsWith("//") || decoded.includes("\\") || decoded.includes(":")) {
      return false;
    }
    const resolved = new URL(trimmed, "https://pathfinder.local");
    return resolved.origin === "https://pathfinder.local";
  } catch {
    return false;
  }
}
