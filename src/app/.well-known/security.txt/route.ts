import { company } from "@/legal/company";

export const dynamic = "force-dynamic";

/** RFC 9116 security contact (launch plan item 37): SECURITY_EMAIL, else the support address. */
export function GET() {
  const c = company();
  const email = c.securityEmail;
  const app = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const expires = new Date(Date.now() + 365 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  const lines = [
    `Contact: mailto:${email}`,
    `Expires: ${expires}`,
    "Preferred-Languages: en",
    ...(app ? [`Canonical: ${app}/.well-known/security.txt`, `Policy: ${app}/legal/security`] : []),
    `# ${c.name}`,
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
