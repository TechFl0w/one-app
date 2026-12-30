import { getBusinessContext } from "@/server/context";
import { loadTeam } from "@/server/team";
import { loadStaffTexts } from "@/server/staffTexts";
import { moduleOf } from "@/modules/registry";
import { TeamManager } from "@/components/settings/TeamManager";
import { StaffTexts } from "@/components/settings/StaffTexts";
import { cancelTeamInviteAction, changeRoleAction, inviteToTeam, removeMemberAction, saveStaffAccessAction } from "../../team-actions";
import { loadStaffAccess } from "@/server/staffAccess";
import { StaffAccessPanel } from "@/components/settings/StaffAccessPanel";
import { newStaffSignupLinkAction, removeStaffPhoneAction, sendStaffTextAction } from "../../staff-text-actions";

/**
 * Settings › Team: who can use this shop and what they can do (the owner invites and changes people),
 * what staff can see (owners and admins choose, per part of the business),
 * and Staff texts for the owner and admins (staff never see colleagues' phone numbers).
 */
export default async function TeamPage({ params }: PageProps<"/b/[businessId]/settings/team">) {
  const { businessId } = await params;
  const [{ blueprint }, team] = await Promise.all([getBusinessContext(businessId), loadTeam(businessId)]);
  const manager = team.myRole !== "staff";
  const [staffTexts, staffAccess] = manager ? await Promise.all([loadStaffTexts(businessId, moduleOf(blueprint).module.id), loadStaffAccess(businessId)]) : [null, null];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Team</h1>
        <p className="mt-1 text-sm text-muted">Who can use {blueprint.business.name} in Tailor Waves, and what they can do.</p>
      </div>
      <TeamManager
        team={team}
        invite={inviteToTeam.bind(null, businessId)}
        cancel={cancelTeamInviteAction.bind(null, businessId)}
        changeRole={changeRoleAction.bind(null, businessId)}
        remove={removeMemberAction.bind(null, businessId)}
      />
      {staffAccess && <StaffAccessPanel data={staffAccess} save={saveStaffAccessAction.bind(null, businessId)} />}
      {staffTexts && (
        <StaffTexts
          data={staffTexts}
          shopName={blueprint.business.name}
          teamEmails={team.members.filter((m) => !m.you && m.email).map((m) => m.email!)}
          newLink={newStaffSignupLinkAction.bind(null, businessId)}
          remove={removeStaffPhoneAction.bind(null, businessId)}
          send={sendStaffTextAction.bind(null, businessId)}
        />
      )}
    </div>
  );
}
