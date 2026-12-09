import type { Instrumentation } from "next";

export async function register() {}

// Toute erreur non rattrapée d'un rendu serveur, d'une route API ou d'une
// server action remonte ici. posthog-node n'est chargé que dans le runtime
// Node.js (jamais dans le middleware edge).
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { captureServerError } = await import("./lib/observability/server");
  await captureServerError(error, {
    path: request.path,
    method: request.method,
    source: `onRequestError:${context.routeType}`,
  });
};
