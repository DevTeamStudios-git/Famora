import { describe, expect, it } from "vitest";
import { contentPolicies } from "@/lib/csp";

describe("the content security policy", () => {
  it("lets only scripts with this page's nonce run", () => {
    const { enforced, reportOnly } = contentPolicies("abc", { supabase: "https://x.supabase.co", tempo: "https://tempo.test/x", development: false });
    const scripts = enforced.split("; ").find((part) => part.startsWith("script-src "))!;
    expect(scripts).toContain("'nonce-abc' 'strict-dynamic'");
    expect(scripts).not.toMatch(/unsafe-inline|'unsafe-eval'|https?:/);
    expect(enforced).toContain("script-src-attr 'none'");
    expect(enforced).toContain("object-src 'none'");
    expect(reportOnly).toContain("connect-src 'self' data: blob: https://x.supabase.co wss://x.supabase.co");
    expect(reportOnly).toContain("https://x.supabase.co https://tempo.test");
  });
  it("cannot be widened by an odd address", () => {
    expect(contentPolicies("abc", { supabase: "not a url; script-src *", tempo: "", development: false }).reportOnly).not.toContain("*");
  });
});
