import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getPublicBytes } from "./seoFetch";

describe("getPublicBytes", () => {
  it("never fetches private, local or cloud-internal addresses", async () => {
    for (const u of ["http://169.254.169.254/latest/meta-data", "http://127.0.0.1/x.png", "http://localhost/x.png", "http://10.0.0.5/x.png", "https://[::1]/x.png", "file:///etc/passwd", "https://example.com:8443/x.png", "https://user:pw@example.com/x.png"]) {
      await expect(getPublicBytes(u, { maxBytes: 1000 })).rejects.toThrow();
    }
  });
});
