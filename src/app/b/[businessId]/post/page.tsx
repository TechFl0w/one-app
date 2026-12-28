import Link from "next/link";
import { ExternalLink, Send } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { formatDateTime } from "@/components/blocks/format";
import { listSocialPosts, postTargets } from "@/server/socialPost";
import { PostComposer } from "@/components/social/PostComposer";
import { publishPost, socialPhotoTarget } from "../marketing-actions";

const LABEL = { facebook: "Facebook", instagram: "Instagram" } as const;

/** New post to the business's Facebook Page and Instagram, and the posts made from here. */
export default async function NewPostPage({ params }: PageProps<"/b/[businessId]/post">) {
  const { businessId } = await params;
  const { supabase, blueprint, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const ctx = { timezone: blueprint.business.timezone };
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);

  const header = (
    <div className="mb-5 flex items-center gap-2.5">
      <Send className="h-5 w-5 text-accent" />
      <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">New post</h1>
      <Link href={`${base}/settings/integrations/marketing#facebook-connect`} className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Settings</Link>
    </div>
  );
  if (!canManage)
    return (
      <div className="mx-auto max-w-2xl">
        {header}
        <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">Only owners and admins can post to the business’s Facebook Page and Instagram.</div>
      </div>
    );
  const db = tenantDb(businessId);
  const [places, posts] = await Promise.all([postTargets(db, businessId), listSocialPosts(db, businessId, 20)]);

  return (
    <div className="mx-auto max-w-2xl">
      {header}
      <p className="mb-4 text-sm text-muted">Write once and post to your Facebook Page, Instagram or both. It goes out as soon as you press Post.</p>
      <PostComposer places={places} upload={socialPhotoTarget.bind(null, businessId)} publish={publishPost.bind(null, businessId)} />

      <h2 className="mb-2 mt-8 text-sm font-semibold">Posted from Tailor Waves</h2>
      {!posts.length ? (
        <div className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">Nothing yet. Your posts show up here.</div>
      ) : (
        <div className="card divide-y divide-line-soft">
          {posts.map((p) => (
            <div key={p.id} className="px-4 py-3">
              <p className="line-clamp-2 text-sm">{p.message || p.link || "Photo"}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span>{formatDateTime(p.createdAt, ctx)}</span>
                {p.targets.map((t) => {
                  const r = p.results[t];
                  return r?.ok ? (
                    r.url ? (
                      <a key={t} href={r.url} target="_blank" rel="noreferrer" className="inline-flex cursor-pointer items-center gap-0.5 hover:text-ink">
                        {LABEL[t]} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span key={t}>{LABEL[t]}</span>
                    )
                  ) : (
                    <span key={t} className="text-red-700" title={r && !r.ok ? r.error : undefined}>{LABEL[t]}: didn’t post</span>
                  );
                })}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
