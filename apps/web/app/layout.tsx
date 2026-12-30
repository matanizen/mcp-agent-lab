import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MCP Agent Lab",
  description: "Behavior, security and reliability suites for MCP servers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
