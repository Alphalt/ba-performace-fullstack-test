import { respond } from "@/app/api/http";
import { listRecruiters } from "@/db/candidates";

export const runtime = "nodejs";

export function GET() {
  return respond(listRecruiters);
}
