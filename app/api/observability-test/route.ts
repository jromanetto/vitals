import { createHash, timingSafeEqual } from "node:crypto";
import { captureServerError } from "@/lib/observability/server";
import { RELEASE } from "@/lib/observability/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

// Comparaison en temps constant sur des empreintes de longueur fixe : jamais
// d'exception de timingSafeEqual (longueurs différentes) donc jamais de 500.
function authorized(provided: string | null): boolean {
  const expected = process.env.OBSERVABILITY_TEST_SECRET;
  if (!expected || !provided) return false;
  return timingSafeEqual(sha256(provided), sha256(expected));
}

const notFound = () => new Response("Not Found", { status: 404 });

// Route d'erreur de test : vérifie de bout en bout la capture serveur PostHog.
// Sans le bon en-tête x-observability-secret, elle se comporte comme une route inexistante.
export async function GET(req: Request) {
  if (!authorized(req.headers.get("x-observability-secret"))) return notFound();
  try {
    throw new Error("JR_OBSERVABILITY_TEST " + RELEASE);
  } catch (e) {
    await captureServerError(e, { path: "/api/observability-test", method: "GET", source: "api:observability-test" });
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
