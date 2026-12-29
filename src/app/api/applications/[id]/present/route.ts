import { applicationId, readBody, respond, text, type IdContext } from "@/app/api/http";
import { present } from "@/services/applications";

export const runtime = "nodejs";

export function POST(request: Request, context: IdContext) {
  return respond(async () => {
    const body = await readBody(request);
    return present(applicationId((await context.params).id), text(body.recruiterId, "recruiterId"));
  });
}
