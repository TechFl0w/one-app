import type { Metadata } from "next";
import { Inter, Geist_Mono, Inter_Tight, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { MediaViewerProvider } from "@/components/media/Media";
import { themeModeScript } from "@/theme/mode";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { ClickFeedback } from "@/components/ui/ClickFeedback";
import { PlatformAnalytics } from "@/components/analytics/PlatformAnalytics";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// The brand's type (wordmark, headlines): Inter Tight, with one or two words in Instrument Serif italic.
const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"], weight: ["600"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: "italic" });

/** The app's own address, so share images and links in metadata are absolute (unset in local dev). */
const appBase = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
  } catch {
    return undefined;
  }
})();

export const metadata: Metadata = {
  ...(appBase ? { metadataBase: appBase } : {}),
  title: "Tailor Waves",
  applicationName: "Tailor Waves",
  description: "Describe your business, get a working management system.",
  // Tailor Waves' own icons; business sites and booking pages set theirs (never the framework's default).
  // The home-screen icon has its own name: /apple-touch-icon.png is fetched on every host, business domains too.
  // PNGs for browsers that don't show an SVG tab icon (Safari); /favicon.ico answers on our own hosts only.
  icons: {
    icon: [
      { url: "/tw-mark.svg", type: "image/svg+xml" },
      { url: "/tw-icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/tw-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/tw-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/tw-apple-icon.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The mode script sets the "dark" class before first paint, so the class differs from the server's.
    <html lang="en" className={`${inter.variable} ${mono.variable} ${interTight.variable} ${instrumentSerif.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeModeScript }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <AuthProvider>
          <MediaViewerProvider>{children}</MediaViewerProvider>
          <ClickFeedback />
          {/* Google Analytics for Tailor Waves' own pages only (never a business's website or booking page). */}
          <PlatformAnalytics />
        </AuthProvider>
      </body>
    </html>
  );
}
