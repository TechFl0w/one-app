import type { Metadata } from "next";
import { SitePageView, siteMetadata } from "./render";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return siteMetadata((await params).slug);
}

/** A business's public website (no account needed). */
export default async function SitePage({ params }: Params) {
  return <SitePageView slug={(await params).slug} />;
}
