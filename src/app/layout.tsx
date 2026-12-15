import type { ReactNode } from "react";

export const metadata = { title: "Zyvilo", robots: { index: false, follow: false } };
export const viewport = { width: "device-width", initialScale: 1, maximumScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif", background: "#0f1115", color: "#f2f3f5" }}>
        {children}
      </body>
    </html>
  );
}
