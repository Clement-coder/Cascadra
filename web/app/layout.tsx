import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const grotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-grotesk",
});
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

const title = "Cascadra | Cross-chain risk containment";
const description =
  "Dependency-aware, acknowledgement-gated risk containment. Explore the six-market simulation and inspect verified testnet execution.";

export const metadata: Metadata = {
  // Link previews need absolute URLs; the preview images themselves come
  // from app/opengraph-image.png and app/twitter-image.png.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://cascadra-web.vercel.app",
  ),
  title,
  description,
  openGraph: {
    type: "website",
    siteName: "Cascadra",
    title,
    description,
    url: "/",
  },
  twitter: { card: "summary_large_image", title, description },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${grotesk.variable} ${mono.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var t;try{t=localStorage.getItem("cascadra.theme")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t;var A=["slate","blue","teal","violet","amber","rose"],a;try{a=localStorage.getItem("cascadra.accent")}catch(e){}document.documentElement.dataset.accent=A.indexOf(a)>=0?a:"slate";try{if(localStorage.getItem("cascadra.sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed";if(localStorage.getItem("cascadra.motion")==="reduce")document.documentElement.dataset.motion="reduce"}catch(e){}})()`,
          }}
        />
      </head>
      {/* Extensions (e.g. ColorZilla) add attributes to <body> before hydration. */}
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
