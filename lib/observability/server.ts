// Capture serveur des erreurs vers PostHog (runtime Node.js uniquement).
// Chaque capture est envoyée immédiatement et attendue : en serverless / avant
// la fin d'une requête, un événement resté en file serait perdu.
import { PostHog } from "posthog-node";
import { BASE_PROPERTIES, POSTHOG_HOST, POSTHOG_KEY, posthogEnabled, stripUrl, stripUrlsInText } from "./config";

let client: PostHog | null = null;

function getClient(): PostHog | null {
  if (!posthogEnabled()) return null;
  if (!client) {
    client = new PostHog(POSTHOG_KEY, {
      host: POSTHOG_HOST,
      flushAt: 1,
      flushInterval: 0,
      // Pas de géolocalisation ; l'IP de l'utilisateur n'est jamais transmise
      // (seule celle du serveur est visible) — « Discard client IP data » côté projet.
      disableGeoip: true,
      // Aucune propriété ne porte de donnée personnelle : on ne pose que
      // release / environment / chemin sans query.
      beforeSend: (event) => {
        if (!event) return event;
        const props = { ...(event.properties ?? {}) } as Record<string, unknown>;
        if (Array.isArray(props.$exception_list)) {
          props.$exception_list = (props.$exception_list as Array<Record<string, unknown>>).map((ex) => ({
            ...ex,
            value: typeof ex.value === "string" ? stripUrlsInText(ex.value) : ex.value,
          }));
        }
        return { ...event, properties: props };
      },
    });
  }
  return client;
}

/**
 * Copie de l'erreur sans donnée personnelle : URLs sans query/fragment, et
 * message des SyntaxError (JSON.parse) masqué car il cite le texte analysé
 * (potentiellement des données de santé). L'erreur d'origine n'est pas modifiée.
 */
function sanitizeError(error: unknown): Error {
  const src = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-Error thrown");
  const message =
    src.name === "SyntaxError" ? "message redacted (may contain parsed content)" : stripUrlsInText(src.message);
  const safe = new Error(message);
  safe.name = src.name;
  const frames = (src.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l));
  safe.stack = [`${safe.name}: ${message}`, ...frames].join("\n");
  return safe;
}

export type ServerErrorContext = {
  /** Chemin de la requête (query / fragment retirés automatiquement). */
  path?: string;
  method?: string;
  /** Origine de la capture : route API, onRequestError… */
  source?: string;
};

/**
 * Envoie l'erreur à PostHog et attend l'envoi. Ne lève jamais : un échec de
 * télémétrie ne doit pas masquer l'erreur d'origine ni casser la réponse.
 */
export async function captureServerError(error: unknown, ctx: ServerErrorContext = {}): Promise<void> {
  const ph = getClient();
  if (!ph) return;
  try {
    await ph.captureExceptionImmediate(sanitizeError(error), {
      // Identifiant opaque et constant : aucune personne n'est rattachée.
      distinctId: "vitals-server",
      properties: {
        ...BASE_PROPERTIES,
        $process_person_profile: false,
        ...(ctx.path ? { $current_url: stripUrl(ctx.path), path: stripUrl(ctx.path) } : {}),
        ...(ctx.method ? { method: ctx.method } : {}),
        ...(ctx.source ? { source: ctx.source } : {}),
      },
    });
    await ph.flush();
  } catch (e) {
    console.error("[observability] PostHog capture failed:", (e as Error)?.message);
  }
}
