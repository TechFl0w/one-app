import { getBusinessContext } from "@/server/context";
import { isSuperAdmin } from "@/server/superAdmin";
import { myRole } from "@/server/settingsAccess";
import { SettingsTabs, type SettingsTab } from "@/components/settings/SettingsTabs";

/**
 * Every settings page shares the tab menu across the top. Shop owners get the settings they use;
 * Email, WhatsApp & texts and AI apps open from Integrations (which stays highlighted there).
 * Platform-level settings (API & code) show to super admins only, marked as such. Staff see their
 * account and the team; the shop's setup is for owners and admins.
 */
export default async function SettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const [, admin, role] = await Promise.all([getBusinessContext(businessId), isSuperAdmin(), myRole(businessId)]);
  const base = `/b/${businessId}/settings`;
  const all: SettingsTab[] = [
    { href: base, label: "General" },
    { href: `${base}/appearance`, label: "Appearance" },
    { href: `${base}/documents`, label: "Documents" },
    // Always there: a business that books on another site (Jane App…) sets its booking link here.
    { href: `${base}/booking`, label: "Online booking" },
    { href: `${base}/payments`, label: "Payments" },
    { href: `${base}/billing`, label: "Billing" },
    { href: `${base}/team`, label: "Team" },
    { href: `${base}/integrations`, label: "Integrations", also: [`${base}/email`, `${base}/whatsapp`, `${base}/connections`] },
    ...(admin ? [{ href: `${base}/code`, label: "API & code", superAdmin: true }] : []),
  ];
  const tabs = role === "staff" ? all.filter((t) => t.href === base || t.href === `${base}/team`) : all;
  return (
    <div>
      <SettingsTabs tabs={tabs} />
      {children}
    </div>
  );
}
