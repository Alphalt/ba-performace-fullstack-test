import Link from "next/link";
import { CandidateView } from "@/components/candidate-view";
import "./profile.css";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
};

export const metadata = { title: "Candidate profile | Candidate Desk" };

export default async function CandidatePage({ params, searchParams }: Props) {
  const { id } = await params;
  const { q } = await searchParams;
  const search = typeof q === "string" ? q : "";

  return (
    <div className="profile">
      <Link className="back" href={search ? `/?q=${encodeURIComponent(search)}` : "/"}>
        <span aria-hidden="true">←</span> {search ? "Search results" : "Candidates"}
      </Link>
      <CandidateView key={id} id={id} />
    </div>
  );
}
