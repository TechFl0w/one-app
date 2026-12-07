import type { Metadata } from "next";
import { SitePageView, siteMetadata } from "../render";

type Params = { params: Promise<{ slug: string; page: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, page } = await params;
  return siteMetadata(slug, page);
}

/** A landing page of a business's website (/s/<site>/<page>): one offer, campaign or ad. */
export default async function LandingPage({ params }: Params) {
  const { slug, page } = await params;
  return <SitePageView slug={slug} pageSlug={page} />;
}
