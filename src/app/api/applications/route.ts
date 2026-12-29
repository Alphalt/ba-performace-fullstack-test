import { readBody, respond, text } from "@/app/api/http";
import { addDraft } from "@/services/applications";

export const runtime = "nodejs";

export function POST(request: Request) {
  return respond(async () => {
    const body = await readBody(request);
    return addDraft(
      text(body.candidateId, "candidateId"),
      text(body.openingId, "openingId"),
      text(body.recruiterId, "recruiterId"),
    );
  }, 201);
}
