import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Candidates | Candidate Desk",
  description: "Search candidate profiles by name or role.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="masthead">
          <div className="wrap brand">
            <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden="true">
              <rect width="34" height="34" rx="9" fill="currentColor" />
              <g stroke="white" strokeWidth="2" strokeLinecap="round">
                <circle cx="14" cy="13" r="3.5" />
                <path d="M7.5 24c0-7 13-7 13 0M22 11h4m-4 5h4m-1 5h1" />
              </g>
            </svg>
            Candidate Desk
          </div>
        </header>
        <main className="wrap">{children}</main>
      </body>
    </html>
  );
}
