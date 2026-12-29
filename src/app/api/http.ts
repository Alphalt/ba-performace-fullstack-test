import { ActionError } from "@/services/applications";

class InvalidInput extends Error {}

export type IdContext = { params: Promise<{ id: string }> };

export function applicationId(id: string) {
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) {
    throw new InvalidInput("Expected a positive application ID.");
  }
  return Number(id);
}

export async function readBody(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new InvalidInput("Expected a JSON object.");
  }
  return body as Record<string, unknown>;
}

export function text(value: unknown, field: string) {
  if (typeof value !== "string" || value.includes("\0") || !value.isWellFormed()) {
    throw new InvalidInput(`Expected valid text for ${field}.`);
  }
  const trimmed = value.trim();
  if (!trimmed && field !== "summary") throw new InvalidInput(`Missing ${field}.`);
  return trimmed;
}

export async function respond(action: () => Promise<unknown>, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await action(), { status, headers });
  } catch (error) {
    if (error instanceof InvalidInput) {
      return Response.json({ code: "INVALID_INPUT", message: error.message }, { status: 400, headers });
    }
    if (error instanceof ActionError) {
      const { code, message, nextStep } = error;
      const status = code === "NOT_FOUND" ? 404 : code === "SUMMARY_REQUIRED" ? 422 : 409;
      return Response.json({ code, message, nextStep }, { status, headers });
    }
    console.error("Request failed", error);
    return Response.json({ code: "INTERNAL_ERROR", message: "Please try again." }, { status: 500, headers });
  }
}
