import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { Inter, Space_Grotesk, Literata } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import ClientErrorReporter from "@/components/shell/ClientErrorReporter";
import ServiceWorkerRegister from "@/components/shell/ServiceWorkerRegister";
import {
  TITLE_TEMPLATE,
  SITE_DEFAULT_TITLE,
  SITE_DESCRIPTION,
  OG_TITLE,
  OG_DESCRIPTION,
  SITE_NAME,
} from "@/lib/copy/site";
import { ICON_SVG, APPLE_TOUCH_ICON } from "@/lib/media/assets";
import { buildBootstrapScript as buildReaderPrefsBootstrapScript } from "@/lib/reader/reader-prefs";

const sans = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-src",
  display: "swap",
});

const display = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display-src",
  display: "swap",
});

const reading = Literata({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-reading-src",
  display: "swap",
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.NEXTAUTH_URL ??
  "http://localhost:3000";
const rootFontClassName = [sans.variable, display.variable, reading.variable].join(" ");

export const viewport: Viewport = {
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    template: TITLE_TEMPLATE,
    default: SITE_DEFAULT_TITLE,
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: OG_TITLE,
    description: OG_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: OG_TITLE,
    description: OG_DESCRIPTION,
  },
  icons: {
    icon: ICON_SVG,
    apple: APPLE_TOUCH_ICON,
  },
};

// Blocking, pre-paint theme resolution to avoid a light/dark flash (FOUC) and
// to guarantee an explicit data-theme attribute exists before hydration.
// Key literal MUST match STORAGE_KEYS.THEME in src/lib/ui/storage-keys.ts.
const themeStorageKey = "readwise:theme";
const themeScript = `(function(){try{var t=localStorage.getItem("${themeStorageKey}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.dataset.theme=t;}catch(e){}})();`;
const readerPrefsScript = buildReaderPrefsBootstrapScript();

type RootLayoutProps = {
  children: ReactNode;
};

async function AppRuntime({ children }: RootLayoutProps) {
  const session = await getServerSession(authOptions);
  return (
    <>
      <ClientErrorReporter />
      <ServiceWorkerRegister />
      <Providers session={session}>{children}</Providers>
    </>
  );
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      className={rootFontClassName}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script id="readwise-theme-bootstrap" dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script
          id="readwise-reader-prefs-bootstrap"
          dangerouslySetInnerHTML={{ __html: readerPrefsScript }}
        />
      </head>
      <body>
        <AppRuntime>{children}</AppRuntime>
      </body>
    </html>
  );
}
