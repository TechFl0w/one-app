import { describe, expect, it } from "vitest";
import { cleanCallbackUrl, oauthClientLabel, oauthClientName } from "./oauthClients";
import { AI_APPS } from "./aiApps";

const biz = "b3d93972-eed9-47b1-b826-0470854fc529";

describe("sign-in details for AI apps", () => {
  it("names a client after its business and only claims its own", () => {
    const name = oauthClientName("Muse", biz);
    expect(name).toBe(`Tailor Waves · Muse · ${biz}`);
    expect(oauthClientLabel(name, biz)).toBe("Muse");
    expect(oauthClientLabel(name, "00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(oauthClientLabel(`Claude · ${biz}`, biz)).toBeNull(); // a self-registered app, not ours
    expect(oauthClientLabel(oauthClientName("My · app", biz), biz)).toBe("My - app");
  });
  it("accepts only https callback addresses", () => {
    expect(cleanCallbackUrl(" https://agent.meta.ai/api/hatch/oauth/callback ")).toBe("https://agent.meta.ai/api/hatch/oauth/callback");
    for (const bad of ["http://agent.meta.ai/cb", "javascript:alert(1)", "https://localhost/cb", "https://a.b/cb#x", "https://u:p@a.b/cb", "not a url"]) expect(cleanCallbackUrl(bad)).toBeNull();
  });
  it("gives Muse its callback address", () => {
    const muse = AI_APPS.find((a) => a.id === "muse")!;
    expect(muse.auth).toBe("client");
    expect(cleanCallbackUrl(muse.callbackUrl!)).toBe(muse.callbackUrl);
  });
});
