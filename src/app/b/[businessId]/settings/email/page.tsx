import { getBusinessContext } from "@/server/context";
import { ensureEmailSettings } from "@/server/email";
import { emailDomains, fromAddress, inboundAddress } from "@/email/compose";
import { domainState } from "@/server/emailDomain";
import { OwnDomain } from "@/components/inbox/OwnDomain";
import { EmailSettingsForm } from "@/components/inbox/EmailSettingsForm";
import { addDomainAction, checkDomainAction, removeDomainAction, saveEmailSettingsAction, sendTestEmailAction } from "../../email-actions";
import { keepStaffOut } from "@/server/settingsAccess";

export default async function EmailSettingsPage({ params }: PageProps<"/b/[businessId]/settings/email">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const settings = await ensureEmailSettings(supabase, businessId, blueprint.business.name).catch(() => null);
  const d = emailDomains();
  const domain = settings ? await domainState(supabase, businessId).catch(() => null) : null;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">Email</h1>
      {settings && (
        <div className="mb-5">
          <OwnDomain
            state={domain}
            sharedFrom={`hello@${d.send}`}
            add={addDomainAction.bind(null, businessId)}
            check={checkDomainAction.bind(null, businessId)}
            remove={removeDomainAction.bind(null, businessId)}
          />
        </div>
      )}
      {settings ? (
        <EmailSettingsForm
          settings={settings}
          fromAddress={fromAddress(settings, d)}
          inboundAddress={inboundAddress(settings.slug, d)}
          save={saveEmailSettingsAction.bind(null, businessId)}
          sendTest={sendTestEmailAction.bind(null, businessId)}
        />
      ) : (
        <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change email settings.</div>
      )}
    </div>
  );
}
