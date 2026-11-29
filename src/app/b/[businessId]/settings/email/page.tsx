import { Mail } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { ensureEmailSettings } from "@/server/email";
import { emailDomains, fromAddress, inboundAddress } from "@/email/compose";
import { domainState } from "@/server/emailDomain";
import { OwnDomain } from "@/components/inbox/OwnDomain";
import { EmailLook } from "@/components/inbox/EmailLook";
import { EmailSettingsForm } from "@/components/inbox/EmailSettingsForm";
import { addDomainAction, checkDomainAction, removeDomainAction, saveEmailSettingsAction, saveEmailStyleAction, sendTestEmailAction, setLogoAction, uploadLogoAction } from "../../email-actions";

export default async function EmailSettingsPage({ params }: PageProps<"/b/[businessId]/settings/email">) {
  const { businessId } = await params;
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const settings = await ensureEmailSettings(supabase, businessId, blueprint.business.name).catch(() => null);
  const d = emailDomains();
  const domain = settings ? await domainState(supabase, businessId).catch(() => null) : null;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex items-center gap-3">
        <Mail className="h-6 w-6 text-accent" />
        <h1 className="text-2xl font-bold tracking-tight">Email</h1>
      </div>
      {settings && (
        <div className="mb-6">
          <OwnDomain
            state={domain}
            sharedFrom={`hello@${d.send}`}
            add={addDomainAction.bind(null, businessId)}
            check={checkDomainAction.bind(null, businessId)}
            remove={removeDomainAction.bind(null, businessId)}
          />
        </div>
      )}
      {settings && (
        <div className="mb-6">
          <EmailLook
            initial={settings.style ?? {}}
            themeAccent={blueprint.theme?.colors?.accent ?? "#17694F"}
            brand={{ name: settings.fromName, logoUrl: blueprint.business.logo ? `/api/brand/${businessId}/logo` : null, address: blueprint.business.address ?? null, phone: blueprint.business.phone ?? null }}
            save={saveEmailStyleAction.bind(null, businessId)}
            uploadLogo={uploadLogoAction.bind(null, businessId)}
            setLogo={setLogoAction.bind(null, businessId)}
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
        <div className="card p-10 text-center text-sm text-muted">Only owners and admins can change email settings.</div>
      )}
    </div>
  );
}
