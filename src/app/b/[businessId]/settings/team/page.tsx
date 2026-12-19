import { getBusinessContext } from "@/server/context";
import { loadTeam } from "@/server/team";
import { TeamManager } from "@/components/settings/TeamManager";
import { cancelTeamInviteAction, changeRoleAction, inviteToTeam, removeMemberAction } from "../../team-actions";

/** Settings › Team: who can use this shop and what they can do. The owner invites and changes people. */
export default async function TeamPage({ params }: PageProps<"/b/[businessId]/settings/team">) {
  const { businessId } = await params;
  const [{ blueprint }, team] = await Promise.all([getBusinessContext(businessId), loadTeam(businessId)]);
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
    </div>
  );
}
