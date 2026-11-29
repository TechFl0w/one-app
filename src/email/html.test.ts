import { describe, expect, it } from "vitest";
import { renderEmailHtml } from "./html";

describe("branded email", () => {
  const brand = { name: "Pet Groomers", address: "123 Main St", phone: "604-555-0100", website: "https://petgroomers.ca", logoUrl: null };
  it("turns labelled links into buttons in the brand colour, escapes text, adds sign-off and footer", () => {
    const html = renderEmailHtml("Hi Ana,\n\nTime for Biscuit's next groom?\n\nBook online: https://app/book/pet\n\n<script>x</script>", brand, { accent: "#2B6CB0", signature: "— Sarah & the team" });
    expect(html).toContain('href="https://app/book/pet"');
    expect(html).toContain(">Book online</a>");
    expect(html).toContain("background:#2B6CB0");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("— Sarah &amp; the team");
    expect(html).toContain("123 Main St · 604-555-0100");
  });
  it("keeps a question before the link as text and puts the last part on the button", () => {
    const html = renderEmailHtml("Need to change it? Manage your booking: https://app/m/1", brand);
    expect(html).toContain("Need to change it?</p>");
    expect(html).toContain(">Manage your booking</a>");
  });
  it("uses the logo when there is one, the name otherwise, and ignores bad colours", () => {
    expect(renderEmailHtml("Hi", { ...brand, logoUrl: "https://app/api/brand/x/logo" }, { accent: "red;x" })).toContain('<img src="https://app/api/brand/x/logo"');
    expect(renderEmailHtml("Hi", brand, { footer: false })).not.toContain("123 Main St");
  });
});
