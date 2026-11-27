import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";
export const metadata: Metadata = {
  title: "Cascadra | Cross-chain risk containment",
  description:
    "Dependency-aware, acknowledgement-gated risk containment. Explore the six-market simulation and inspect verified testnet execution.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
