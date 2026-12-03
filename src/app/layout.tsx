import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/playfair-display";
import "./globals.css";
import { CHURCH } from "@/lib/church";
import { siteUrl } from "@/lib/env";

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
  },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#070B16" },
    { media: "(prefers-color-scheme: dark)", color: "#070B16" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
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
    <html lang="en-GH">
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      </head>
      <body>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        {children}
        <script
          type="application/ld+json"
          // Static, developer-authored structured data (no user input).
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organisation) }}
        />
      </body>
    </html>
  );
}
