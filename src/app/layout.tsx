import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Campus Calendar",
  description: "Your IIM Amritsar academic schedule, automatically in Google Calendar.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#153e53",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
