// Configuration PostHog partagée navigateur + serveur. Aucune valeur en dur :
// clé et hôte viennent de l'environnement ; release / environment sont injectés
// au build par next.config.mjs (NEXT_PUBLIC_RELEASE / NEXT_PUBLIC_ENVIRONMENT).
// Sans clé ou hôte, posthogEnabled() est faux et les SDK restent inertes.

export const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
export const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "";
export const RELEASE = process.env.NEXT_PUBLIC_RELEASE || "unknown";
export const ENVIRONMENT = process.env.NEXT_PUBLIC_ENVIRONMENT || "development";

export function posthogEnabled(): boolean {
  return Boolean(POSTHOG_KEY && POSTHOG_HOST);
}

/** Propriétés posées sur chaque événement (navigateur et serveur). */
export const BASE_PROPERTIES = { release: RELEASE, environment: ENVIRONMENT } as const;

/**
 * Retire query string et fragment d'une URL (absolue ou relative) : les
 * paramètres peuvent porter des jetons, e-mails ou identifiants.
 */
export function stripUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** Remplace toute URL contenue dans un texte (message, pile) par sa version sans ?query/#fragment. */
export function stripUrlsInText(text: string): string {
  return text.replace(/(https?:\/\/[^\s?#)'"]+)[?#][^\s)'"]*/g, "$1");
}

type ExceptionFrame = { filename?: string; abs_path?: string } & Record<string, unknown>;
type ExceptionEntry = {
  value?: string;
  stacktrace?: { frames?: ExceptionFrame[] } & Record<string, unknown>;
} & Record<string, unknown>;

/** Nettoie les URL des propriétés d'un événement ($current_url, $referrer, $exception_list…). */
export function scrubProperties(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...props };
  for (const key of ["$current_url", "$referrer", "$pathname", "$initial_current_url", "$initial_referrer", "url"]) {
    const v = out[key];
    if (typeof v === "string") out[key] = stripUrl(v);
  }
  const list = out.$exception_list;
  if (Array.isArray(list)) {
    out.$exception_list = (list as ExceptionEntry[]).map((ex) => ({
      ...ex,
      value: typeof ex.value === "string" ? stripUrlsInText(ex.value) : ex.value,
      stacktrace: ex.stacktrace
        ? {
            ...ex.stacktrace,
            frames: ex.stacktrace.frames?.map((f) => ({
              ...f,
              filename: typeof f.filename === "string" ? stripUrl(f.filename) : f.filename,
              abs_path: typeof f.abs_path === "string" ? stripUrl(f.abs_path) : f.abs_path,
            })),
          }
        : ex.stacktrace,
    }));
  }
  return out;
}
