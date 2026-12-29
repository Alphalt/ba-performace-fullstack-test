import { readBody, respond, text, type IdContext } from "@/app/api/http";
import { editSummary, getProfile } from "@/services/applications";

export const runtime = "nodejs";

export function GET(_request: Request, context: IdContext) {
  return respond(async () => getProfile(text((await context.params).id, "candidateId")));
}

export function PATCH(request: Request, context: IdContext) {
  return respond(async () => {
    const body = await readBody(request);
    return editSummary(
      text((await context.params).id, "candidateId"),
      text(body.summary, "summary"),
      text(body.recruiterId, "recruiterId"),
    );
  });
}
