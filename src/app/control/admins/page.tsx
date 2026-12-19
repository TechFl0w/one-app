import { listSuperAdmins } from "@/server/control";
import { SuperAdmins } from "./SuperAdmins";

/** Control center › Super admins: who runs Tailor Waves itself (this control center and the platform settings). */
export default async function ControlAdmins() {
  const admins = await listSuperAdmins();
  return (
    <main className="mx-auto w-full max-w-[900px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Super admins</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Super admins open this control center and see the platform settings shop owners don’t (API &amp; code, the assistant’s model, its usage details). Roles inside a shop (owner, admin, staff) are set by its owner in Settings › Team.
        </p>
      </div>
      <SuperAdmins admins={admins} />
    </main>
  );
}
