import { respond, text } from "@/app/api/http";
import { listCandidates } from "@/db/candidates";

export const runtime = "nodejs";

export function GET(request: Request) {
  return respond(async () => {
    const query = new URL(request.url).searchParams.get("q");
    return listCandidates(query?.trim() ? text(query, "q") : "");
  });
}
