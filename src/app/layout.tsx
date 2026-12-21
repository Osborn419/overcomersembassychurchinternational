import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/playfair-display";
import "./globals.css";
import { CHURCH } from "@/lib/church";
import { siteUrl } from "@/lib/env";
import { ThemeProvider, ThemeScript } from "@/components/theme/theme-provider";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: `${CHURCH.name} — ${CHURCH.motto}`,
    template: `%s · ${CHURCH.shortName}`,
  },
  description:
    "Overcomers Embassy Church International — a global family of overcomers led by Prophet Robert Darko Frimpong. Sermons, the Overcomers Teaching Academy, branches, events and members' portal.",
  applicationName: CHURCH.shortName,
  keywords: [
    "Overcomers Embassy Church International",
    "Prophet Robert Darko Frimpong",
    "church in Ghana",
    "Accra church",
    "sermons",
    "Teaching Academy",
  ],
  authors: [{ name: CHURCH.name }],
  verification: {
    google: "d3L5S32KEZttW2sgSKFj9c-im_4RYcdrZn8H7xdOlEw",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: CHURCH.shortName,
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: CHURCH.name,
    title: `${CHURCH.name} — ${CHURCH.motto}`,
    description:
      "Discover the Embassy: worship, the Word, the Teaching Academy and a family of overcomers in Ghana and across the nations.",
    // The social artwork carries the official mark beside the church name.
    // It was generated but never referenced, so shared links had no preview.
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: `${CHURCH.name} — ${CHURCH.motto}`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${CHURCH.name} — ${CHURCH.motto}`,
    description:
      "Discover the Embassy: worship, the Word, the Teaching Academy and a family of overcomers in Ghana and across the nations.",
    images: ["/og-image.jpg"],
  },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfcfd" },
    { media: "(prefers-color-scheme: dark)", color: "#070B16" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: CHURCH.name,
    alternateName: [CHURCH.shortName, CHURCH.acronym],
    url: `${siteUrl()}/`,
  };
  const organisation = {
    "@context": "https://schema.org",
    "@type": "Church",
    name: CHURCH.name,
    alternateName: CHURCH.acronym,
    slogan: CHURCH.motto,
    url: siteUrl(),
    employee: {
      "@type": "Person",
      name: CHURCH.headPastor.name,
      jobTitle: CHURCH.headPastor.title,
    },
  };

  return (
    <html
      lang="en-GH"
      data-theme="system"
      /*
       * Root-level only, and only for `data-theme`: the pre-paint script in
       * <head> rewrites that attribute before React hydrates, which is the whole
       * point of it. Nothing inside the tree is suppressed — in particular no
       * <script> carries suppressHydrationWarning; the inline scripts are allowed
       * by CSP hash instead of a nonce precisely so that no attribute differs
       * between the server and the client. Removing this attribute would make
       * every page warn again, so it stays until the theme bootstrap is tested
       * without it.
       */
      suppressHydrationWarning
      /* Hoisted to the document element so that everything fixed or portalled —
         the header, the preview notice and the mobile drawer rendered into
         <body> — reads the same offset. Scoped to a wrapper div, the drawer
         could not see it once the drawer left that subtree. */
        /* Measured at runtime by <PreviewBarMetrics>: the notice is 68px tall on a
           phone and 36px on a desktop, so a constant can only be right at one of
           them. This is the pre-measurement default. */
        style={{ ["--preview-bar-h" as string]: "0px" }}
    >
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* Applies the stored theme before first paint — prevents a flash. */}
        <ThemeScript />
      </head>
      <body>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        <ThemeProvider>{children}</ThemeProvider>
        <script
          type="application/ld+json"
          // Static, developer-authored structured data (no user input).
          dangerouslySetInnerHTML={{ __html: JSON.stringify([website, organisation]) }}
        />
      </body>
    </html>
  );
}
