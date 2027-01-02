import { supabase } from "../supabaseClient.js";

/* ---------------- BIBAMEET : INTENTIONS ET SEUILS (Fonctionnalités → BibaMeet) ----------------
   Voir bibamus-web/docs/BIBAMEET.md (« Script SQL 5 »). Les trois intentions (Amical, Pro, Rencard) sont trois drapeaux de fonctionnalités (`feature_flags`, clés `meet_intent_…`)
   avec leurs exceptions par pays (`feature_flag_overrides`), lus et écrits comme ceux de l'écran « Feature flags ». Les trois seuils sont dans la table fermée `meet_limits`,
   lue par `get_meet_limits()` et changée par `set_meet_limit(clé, valeur)` : ces deux fonctions du serveur sont réservées aux rôles admin et super_admin. */

export const MEET_INTENT_FLAGS = [
  { key: "amical", label: "Amical", flag: "meet_intent_amical" },
  { key: "pro", label: "Pro", flag: "meet_intent_pro" },
  { key: "rencard", label: "Rencard", flag: "meet_intent_rencard" },
];

// Les seuils : la clé du serveur, le libellé, la plage permise (le serveur refuse tout ce qui en sort).
export const MEET_LIMIT_FIELDS = [
  { key: "active_proposals", label: "Propositions à venir par personne", min: 1, max: 10 },
  { key: "requests_per_day", label: "Demandes par 24 heures", min: 1, max: 30 },
  { key: "horizon_days", label: "Jours à l'avance pour proposer un verre", min: 1, max: 30 },
];

const isWhole = (n) => Number.isInteger(n);

// Les seuils en vigueur : { limits: { active_proposals, requests_per_day, horizon_days } } ou { error }.
export async function loadMeetLimits() {
  const { data, error } = await supabase.rpc("get_meet_limits");
  if (error || !data) {
    console.error("loadMeetLimits:", error);
    return { error: error && error.message ? error.message : "Lecture impossible." };
  }
  return { limits: data };
}

// Change un seuil ; renvoie les trois seuils après le changement, ou { error }.
export async function saveMeetLimit(key, value) {
  const field = MEET_LIMIT_FIELDS.find((f) => f.key === key);
  if (!field) return { error: "Réglage inconnu." };
  if (!isWhole(value) || value < field.min || value > field.max) return { error: `Un nombre entier de ${field.min} à ${field.max}.` };
  const { data, error } = await supabase.rpc("set_meet_limit", { p_key: key, p_value: value });
  if (error || !data) {
    console.error("saveMeetLimit:", error);
    return { error: error && error.message ? error.message : "Enregistrement impossible." };
  }
  return { limits: data };
}
