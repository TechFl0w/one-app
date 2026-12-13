import type { Metadata } from "next";
import { Inter, Geist_Mono, Inter_Tight, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { MediaViewerProvider } from "@/components/media/Media";
import { themeModeScript } from "@/theme/mode";
import { AuthProvider } from "@/components/auth/AuthProvider";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// The brand's type (wordmark, headlines): Inter Tight, with one or two words in Instrument Serif italic.
const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"], weight: ["600"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: "italic" });

export const metadata: Metadata = {
  title: "Tailor Waves",
  description: "Describe your business, get a working management system.",
  // Tailor Waves' own icon; business sites and booking pages set theirs (never the framework's default).
  icons: { icon: "/one-app-icon.svg" },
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
        </AuthProvider>
      </body>
    </html>
  );
}
