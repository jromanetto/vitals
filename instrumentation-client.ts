// Initialisation PostHog côté navigateur uniquement (Next.js charge ce fichier
// avant l'hydratation). Suivi d'erreurs seulement : pas d'autocapture, pas
// d'enregistrement de session, pas de profil personne, URLs sans query/fragment.
import posthog from "posthog-js";
// Extension embarquée dans le bundle : évite de charger un script externe (CSP).
import "posthog-js/dist/exception-autocapture";
import { BASE_PROPERTIES, POSTHOG_HOST, POSTHOG_KEY, posthogEnabled, scrubProperties } from "@/lib/observability/config";

if (posthogEnabled()) {
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    capture_exceptions: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    disable_surveys: true,
    // Pas de feature flags ni de script externe : l'extension exceptions est déjà dans le bundle.
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    person_profiles: "identified_only",
    persistence: "memory",
    before_send: (event) => {
      if (!event) return null;
      event.properties = { ...scrubProperties(event.properties ?? {}), ...BASE_PROPERTIES };
      return event;
    },
  });
}
