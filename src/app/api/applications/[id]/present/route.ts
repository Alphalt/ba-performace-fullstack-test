import { applicationId, readBody, respond, text, type IdContext } from "@/app/api/http";
import { changeStatus } from "@/services/applications";

export const runtime = "nodejs";

export function POST(request: Request, context: IdContext) {
  return respond(async () => {
    const body = await readBody(request);
    const id = applicationId((await context.params).id);
    return changeStatus(id, text(body.recruiterId, "recruiterId"), "presented");
  });
}
