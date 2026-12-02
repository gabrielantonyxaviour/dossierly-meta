import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/admin-ui/ui/sonner";
import { TooltipProvider } from "@/components/admin-ui/ui/tooltip";
import "./admin.css";

/* The admin console is its own root layout, so the app's global styles never meet Tailwind here (and back). */
const text = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-text", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-face", display: "swap" });

export const metadata: Metadata = { title: "Admin · Dossierly", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${text.variable} ${mono.variable}`} style={{ colorScheme: "dark" }}>
      <body className="min-h-dvh font-sans">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster theme="dark" position="bottom-right" />
      </body>
    </html>
  );
}
