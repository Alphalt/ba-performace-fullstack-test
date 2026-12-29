import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RecruiterProvider } from "@/components/recruiter";
import "./globals.css";

export const metadata: Metadata = {
  title: "Candidates | Candidate Desk",
  description: "Search candidate profiles by name or role.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <RecruiterProvider>
          <main className="wrap">{children}</main>
        </RecruiterProvider>
      </body>
    </html>
  );
}
