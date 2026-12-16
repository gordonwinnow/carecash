import { readFileSync } from "node:fs";
import { join } from "node:path";

// Never cached: this answers "what is running right now?"
export const dynamic = "force-dynamic";

const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();

function buildId(): string | null {
  try {
    return readFileSync(join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * GET /api/version: which deploy is live. Only a fixed set of non-secret Fly runtime values, never an env dump.
 * release: FLY_RELEASE_VERSION (null when Fly does not set it); machine: FLY_MACHINE_VERSION;
 * image: FLY_IMAGE_REF (registry image of the deploy); region: FLY_REGION. Missing values are null.
 */
export function GET() {
  const env = process.env;
  return Response.json(
    {
      release: env.FLY_RELEASE_VERSION || null,
      image: env.FLY_IMAGE_REF || null,
      machine: env.FLY_MACHINE_VERSION || null,
      region: env.FLY_REGION || null,
      buildId: buildId(),
      startedAt,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
