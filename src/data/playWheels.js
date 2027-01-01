import { supabase } from "../supabaseClient.js";
import { TEXT_SCALE_MIN, TEXT_SCALE_MAX } from "./fortuneWheelLayout.js";

/* ---------------- ROULETTES DE « THE FORTUNE WHEEL » (BibaPlay) ----------------
   Table `play_wheels` (voir docs/DATABASE.md de bibamus-web, « Les roulettes de The Fortune Wheel ») : une ligne par roulette. Lecture : tout compte connecté
   (l'app propose les roulettes actives) ; ajout, modification et suppression : rôles admin et super_admin seulement (règles `play_wheels_admin_insert`,
   `play_wheels_admin_update` et `play_wheels_admin_delete`).
   Une roulette : un titre (`title`, son thème, 1 à 30 caractères), de 2 à 24 tranches (`slices`, les textes dans l'ordre, 1 à 30 caractères chacun),
   un état (`status`, « active » : proposée dans l'app, « hidden » : n'apparaît pas), une place (`sort_order`, 1 = en haut ; changée par glisser-déposer) et la taille de son texte
   (`text_scale`, un pourcentage entier de 50 à 100 de la taille calculée par le dessin, 100 par défaut ; réglée sur la page de la roulette)
   et les traductions des tranches (`slices_i18n`, préparation du multilingue : un objet { code de langue : un texte par tranche } pour les sept langues autres que le français ;
   le français reste dans `slices`, seul texte que l'app lit pour l'instant ; un texte vide = pas encore traduit) et du titre (`title_i18n`, un objet { code de langue : texte } ; pas de clé = pas encore traduit).
   Tout est identique pour tous les pays. Mêmes limites dans la base, dans l'app et ici.

   LES THÈMES (SQL 7) : table `play_wheel_themes` (`name` en français, 1 à 30 caractères, unique aux majuscules près ; `name_i18n` : les sept autres langues, comme `title_i18n` ; `sort_order` : la place, changée par glisser-déposer).
   Une roulette a au plus un thème (`play_wheels.theme_id`, vide = l'onglet « Autres » de l'app ; supprimer un thème ne supprime pas ses roulettes). L'app en fait des onglets-pastilles, après l'onglet « Mes roulettes »
   (les roulettes personnelles des comptes, qui ne passent pas par la Gestion). Les noms « Mes roulettes » et « Autres » sont réservés. Mêmes droits que les roulettes (lecture par tout compte connecté, écriture admin et super_admin). */

export const WHEEL_TITLE_MAX = 30;
export const WHEEL_SLICE_MAX = 30;
export const WHEEL_SLICES_MIN = 2;
export const WHEEL_SLICES_MAX = 24;
// La taille du texte : de TEXT_SCALE_MIN à TEXT_SCALE_MAX (en pourcentage), par pas de 5 sur la page de la roulette ; 100 = la taille calculée.
export { TEXT_SCALE_MIN, TEXT_SCALE_MAX };
export const WHEEL_TEXT_SCALE_STEP = 5;
// La taille du texte d'une roulette lue dans la table (100 si la colonne manque ou si la valeur est invalide).
export const wheelTextScale = (wheel) => (wheel && Number.isInteger(wheel.text_scale) && wheel.text_scale >= TEXT_SCALE_MIN && wheel.text_scale <= TEXT_SCALE_MAX ? wheel.text_scale : TEXT_SCALE_MAX);
// Le nombre de tranches d'une roulette neuve.
export const WHEEL_NEW_SLICES = 6;

// Les langues des tranches, dans l'ordre des colonnes de la page d'une roulette (ordre voulu par Mehdi). Le français est la colonne `slices` (lue par l'app) ; les sept autres sont dans `slices_i18n`.
// Les noms sont ceux de la liste des langues de la Gestion (AdministratorDetailPanel : « Anglais (UK) », « Anglais (US) »).
export const WHEEL_LANGUAGES = [
  { code: "fr", label: "Français" },
  { code: "en-GB", label: "Anglais (UK)" },
  { code: "nl", label: "Néerlandais" },
  { code: "de", label: "Allemand" },
  { code: "it", label: "Italien" },
  { code: "es", label: "Espagnol" },
  { code: "pt", label: "Portugais" },
  { code: "en-US", label: "Anglais (US)" },
];
export const WHEEL_TRANSLATION_LANGUAGES = WHEEL_LANGUAGES.filter((l) => l.code !== "fr");

// Des traductions toutes vides pour `n` tranches : { code: ["", "", …] } pour chacune des sept langues.
export const emptyTranslations = (n) => Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, Array(n).fill("")]));
// Les traductions du titre : { code: "" } pour chacune des sept langues (vide = pas encore traduit).
export const emptyTitleTranslations = () => Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, ""]));
export function wheelTitleTranslations(wheel) {
  const raw = wheel && wheel.title_i18n && typeof wheel.title_i18n === "object" && !Array.isArray(wheel.title_i18n) ? wheel.title_i18n : {};
  return Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, typeof raw[code] === "string" ? raw[code] : ""]));
}
// Les traductions d'une roulette lue dans la table : { code: [un texte par tranche] } pour les sept langues, "" quand la langue ou la tranche n'a pas de texte (colonne absente comprise).
export function wheelTranslations(wheel) {
  const n = wheel && Array.isArray(wheel.slices) ? wheel.slices.length : 0;
  const raw = wheel && wheel.slices_i18n && typeof wheel.slices_i18n === "object" && !Array.isArray(wheel.slices_i18n) ? wheel.slices_i18n : {};
  return Object.fromEntries(
    WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => {
      const list = Array.isArray(raw[code]) ? raw[code] : [];
      return [code, Array.from({ length: n }, (_, i) => (typeof list[i] === "string" ? list[i] : ""))];
    }),
  );
}

export const WHEEL_STATUSES = [
  { value: "active", label: "Actif", help: "La roulette est proposée dans l'app.", color: "#39FF66" },
  { value: "hidden", label: "Masqué", help: "N'apparaît pas dans l'app.", color: "#8792A6" },
];

const NOT_ALLOWED = "modification refusée (droits insuffisants ou roulette introuvable).";

// Vérifie et nettoie une roulette tapée : { title, slices, textScale, translations, titleTranslations, themeId } propres (`themeId` : l'identifiant du thème, ou null = « Autres »), ou { error } (une courte phrase).
// `translations` : { code: un texte par tranche } (facultatif) ; sortie : seulement les langues qui ont au moins un texte, chaque liste aussi longue que `slices`, "" = pas encore traduit.
// `titleTranslations` : { code: le titre dans cette langue } (facultatif) ; sortie : seulement les langues qui ont un titre.
export function checkWheel({ title, slices, textScale = TEXT_SCALE_MAX, translations, titleTranslations, themeId = null }) {
  const t = typeof title === "string" ? title.trim() : "";
  const list = (Array.isArray(slices) ? slices : []).map((s) => (typeof s === "string" ? s.trim() : ""));
  if (!t) return { error: "Il faut un titre." };
  if (t.length > WHEEL_TITLE_MAX) return { error: `Le titre fait ${WHEEL_TITLE_MAX} caractères au plus.` };
  if (list.length < WHEEL_SLICES_MIN) return { error: `Il faut ${WHEEL_SLICES_MIN} tranches au moins.` };
  if (list.length > WHEEL_SLICES_MAX) return { error: `Il faut ${WHEEL_SLICES_MAX} tranches au plus.` };
  if (list.some((s) => !s)) return { error: "Chaque tranche doit avoir un texte." };
  if (list.some((s) => s.length > WHEEL_SLICE_MAX)) return { error: `Une tranche fait ${WHEEL_SLICE_MAX} caractères au plus.` };
  if (!Number.isInteger(textScale) || textScale < TEXT_SCALE_MIN || textScale > TEXT_SCALE_MAX) return { error: `La taille du texte va de ${TEXT_SCALE_MIN} à ${TEXT_SCALE_MAX} %.` };
  const cleanTranslations = {};
  for (const { code } of WHEEL_TRANSLATION_LANGUAGES) {
    const source = translations && Array.isArray(translations[code]) ? translations[code] : Array(list.length).fill("");
    if (source.length !== list.length) return { error: "Les traductions ne suivent pas les tranches." };
    const texts = source.map((x) => (typeof x === "string" ? x.trim() : ""));
    if (texts.some((x) => x.length > WHEEL_SLICE_MAX)) return { error: `Une traduction fait ${WHEEL_SLICE_MAX} caractères au plus.` };
    if (texts.some((x) => x)) cleanTranslations[code] = texts;
  }
  const cleanTitles = {};
  for (const { code } of WHEEL_TRANSLATION_LANGUAGES) {
    const x = titleTranslations && typeof titleTranslations[code] === "string" ? titleTranslations[code].trim() : "";
    if (x.length > WHEEL_TITLE_MAX) return { error: `Une traduction du titre fait ${WHEEL_TITLE_MAX} caractères au plus.` };
    if (x) cleanTitles[code] = x;
  }
  if (themeId !== null && (typeof themeId !== "string" || !themeId)) return { error: "Thème inconnu." };
  return { title: t, slices: list, textScale, translations: cleanTranslations, titleTranslations: cleanTitles, themeId };
}

// Les traductions s'écrivent dans `slices_i18n`. Tant que la colonne n'existe pas dans la base (script SQL des langues pas encore lancé), on ne l'envoie que s'il y a quelque chose à y mettre
// (`i18nColumn` vrai : la roulette lue la contient déjà, on l'envoie toujours, même vide, pour que retirer toutes les traductions les efface).
// Même règle pour `title_i18n` (`titleI18nColumn`).
const i18nPart = (checked, i18nColumn, titleI18nColumn) => ({
  ...(i18nColumn || Object.keys(checked.translations).length > 0 ? { slices_i18n: checked.translations } : {}),
  ...(titleI18nColumn || Object.keys(checked.titleTranslations).length > 0 ? { title_i18n: checked.titleTranslations } : {}),
});
// Le thème s'écrit dans `theme_id`. Même précaution : tant que la colonne n'existe pas (script SQL 7 pas encore lancé), on ne l'envoie que si un thème est choisi
// (`themeColumn` vrai : la roulette lue contient déjà la colonne, on l'envoie toujours, même vide, pour que « Aucun » retire le thème).
const themePart = (checked, themeColumn) => (themeColumn || checked.themeId ? { theme_id: checked.themeId } : {});

// Les roulettes dans l'ordre de la liste : par place (entier positif), puis par date de création, puis par titre. Même règle que l'app.
export function sortedWheels(rows) {
  const rank = (w) => (Number.isInteger(w.sort_order) && w.sort_order > 0 ? w.sort_order : Number.MAX_SAFE_INTEGER);
  return [...rows].sort((a, b) => rank(a) - rank(b) || String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.title).localeCompare(String(b.title), "fr"));
}

function errorMessage(error) {
  if (error.code === "PGRST116" || error.code === "42501") return NOT_ALLOWED;
  if (error.code === "23505" && /play_wheel_themes_name_key/.test(error.message || "")) return "un thème porte déjà ce nom.";
  if (error.code === "23503" && /theme_id/.test(error.message || "")) return "ce thème n'existe plus (relis la page).";
  if ((error.code === "PGRST205" || error.code === "42P01") && /play_wheel_themes/.test(error.message || "")) return "les thèmes ne peuvent pas encore être enregistrés (la table manque dans la base).";
  if ((error.code === "PGRST204" || error.code === "42703") && /theme_id/.test(error.message || "")) return "le thème ne peut pas encore être enregistré (la colonne manque dans la base).";
  if (/(slices|title)_i18n/.test(error.message || "") && (error.code === "PGRST204" || error.code === "42703")) return "les traductions ne peuvent pas encore être enregistrées (la colonne des langues manque dans la base).";
  return error.message;
}

// Les roulettes : { wheels: [lignes dans l'ordre] } ou { error }.
export async function loadPlayWheels() {
  const { data, error } = await supabase.from("play_wheels").select("*");
  if (error) {
    console.error("loadPlayWheels:", error);
    return { error: error.message };
  }
  return { wheels: sortedWheels(data || []) };
}

// Crée une roulette (en dernière place, active) : { wheel } ou { error }.
export async function createPlayWheel(wheels, data) {
  const checked = checkWheel(data);
  if (checked.error) return { error: checked.error };
  const last = wheels.reduce((m, w) => Math.max(m, Number.isInteger(w.sort_order) ? w.sort_order : 0), 0);
  const { data: row, error } = await supabase.from("play_wheels").insert({ title: checked.title, slices: checked.slices, text_scale: checked.textScale, ...i18nPart(checked, false, false), ...themePart(checked, false), status: "active", sort_order: last + 1 }).select().single();
  if (error) {
    console.error("createPlayWheel:", error);
    return { error: errorMessage(error) };
  }
  return { wheel: row };
}

// Change le titre, les tranches (et leurs traductions), la taille du texte et le thème d'une roulette : { wheel } ou { error }. `data.i18nColumn`, `data.titleI18nColumn` et `data.themeColumn` : la roulette lue contient déjà les colonnes des traductions des tranches, du titre et du thème.
export async function savePlayWheel(id, data) {
  const checked = checkWheel(data);
  if (checked.error) return { error: checked.error };
  const { data: row, error } = await supabase.from("play_wheels").update({ title: checked.title, slices: checked.slices, text_scale: checked.textScale, ...i18nPart(checked, data.i18nColumn === true, data.titleI18nColumn === true), ...themePart(checked, data.themeColumn === true), updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) {
    console.error("savePlayWheel:", error);
    return { error: errorMessage(error) };
  }
  return { wheel: row };
}

// Change l'état d'une roulette : { wheel } ou { error }.
export async function savePlayWheelStatus(id, status) {
  if (!WHEEL_STATUSES.some((s) => s.value === status)) return { error: "État inconnu." };
  const { data: row, error } = await supabase.from("play_wheels").update({ status, updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) {
    console.error("savePlayWheelStatus:", error);
    return { error: errorMessage(error) };
  }
  return { wheel: row };
}

// Supprime une roulette : { ok: true } ou { error }. Une suppression refusée par la règle d'accès ne supprime aucune ligne : on le voit à la réponse vide.
export async function deletePlayWheel(id) {
  const { data, error } = await supabase.from("play_wheels").delete().eq("id", id).select();
  if (error) {
    console.error("deletePlayWheel:", error);
    return { error: errorMessage(error) };
  }
  if (!data || data.length === 0) return { error: NOT_ALLOWED };
  return { ok: true };
}

// Enregistre un nouvel ordre des roulettes (`newIds` : tous les identifiants dans l'ordre voulu). Les places sont renumérotées de 1 au nombre de roulettes ; seules les lignes
// dont la place change sont écrites. Renvoie { wheels: [lignes modifiées] } ou { error, partial } (`partial` vrai si au moins une écriture est passée alors qu'une autre a échoué).
export async function reorderPlayWheels(wheels, newIds) {
  const valid = Array.isArray(newIds) && newIds.length === wheels.length && wheels.every((w) => newIds.includes(w.id));
  if (!valid) return { error: "Ordre invalide." };
  const byId = Object.fromEntries(wheels.map((w) => [w.id, w]));
  const changed = newIds.map((id, index) => ({ id, order: index + 1 })).filter(({ id, order }) => byId[id].sort_order !== order);
  if (changed.length === 0) return { wheels: [] };
  const now = new Date().toISOString();
  const results = await Promise.all(changed.map(({ id, order }) => supabase.from("play_wheels").update({ sort_order: order, updated_at: now }).eq("id", id).select().single()));
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("reorderPlayWheels:", failed.error);
    return { error: errorMessage(failed.error), partial: results.some((r) => !r.error) };
  }
  return { wheels: results.map((r) => r.data) };
}


/* ---------------- LES THÈMES DES ROULETTES (SQL 7) ---------------- */

export const THEME_NAME_MAX = 30;
// Deux onglets de l'app ne sont pas des thèmes : « Mes roulettes » (les roulettes personnelles) et « Autres » (les roulettes sans thème). Leurs noms ne peuvent donc pas servir.
export const RESERVED_THEME_NAMES = ["Mes roulettes", "Autres"];
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Les thèmes dans l'ordre de la liste : par place (entier positif), puis par date de création, puis par nom. Même règle que l'app.
export function sortedThemes(rows) {
  const rank = (t) => (Number.isInteger(t.sort_order) && t.sort_order > 0 ? t.sort_order : Number.MAX_SAFE_INTEGER);
  return [...rows].sort((a, b) => rank(a) - rank(b) || String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.name).localeCompare(String(b.name), "fr"));
}

// Les traductions du nom d'un thème lu dans la table : { code: "texte" } pour les sept langues, "" quand la langue n'a pas de texte.
export function themeTranslations(theme) {
  const raw = theme && theme.name_i18n && typeof theme.name_i18n === "object" && !Array.isArray(theme.name_i18n) ? theme.name_i18n : {};
  return Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, typeof raw[code] === "string" ? raw[code] : ""]));
}

// Vérifie et nettoie un thème tapé : { name, translations } propres (seules les langues qui ont un texte), ou { error } (une courte phrase).
// `themes` : les thèmes déjà là (pour refuser un nom pris) ; `ownId` : le thème qu'on modifie (son propre nom reste permis).
export function checkTheme({ name, translations }, themes = [], ownId = null) {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { error: "Il faut un nom." };
  if (n.length > THEME_NAME_MAX) return { error: `Le nom fait ${THEME_NAME_MAX} caractères au plus.` };
  if (RESERVED_THEME_NAMES.some((r) => sameName(r, n))) return { error: `« ${n} » est un onglet de l'app, pas un thème : choisis un autre nom.` };
  if (themes.some((t) => t.id !== ownId && sameName(t.name, n))) return { error: "Un thème porte déjà ce nom." };
  const clean = {};
  for (const { code } of WHEEL_TRANSLATION_LANGUAGES) {
    const x = translations && typeof translations[code] === "string" ? translations[code].trim() : "";
    if (x.length > THEME_NAME_MAX) return { error: `Une traduction fait ${THEME_NAME_MAX} caractères au plus.` };
    if (x) clean[code] = x;
  }
  return { name: n, translations: clean };
}

// Les thèmes : { themes: [lignes dans l'ordre] } ou { error }.
export async function loadPlayWheelThemes() {
  const { data, error } = await supabase.from("play_wheel_themes").select("*");
  if (error) {
    console.error("loadPlayWheelThemes:", error);
    return { error: errorMessage(error) };
  }
  return { themes: sortedThemes(data || []) };
}

// Crée un thème (en dernière place) : { theme } ou { error }.
export async function createPlayWheelTheme(themes, data) {
  const checked = checkTheme(data, themes);
  if (checked.error) return { error: checked.error };
  const last = themes.reduce((m, t) => Math.max(m, Number.isInteger(t.sort_order) ? t.sort_order : 0), 0);
  const { data: row, error } = await supabase.from("play_wheel_themes").insert({ name: checked.name, name_i18n: checked.translations, sort_order: last + 1 }).select().single();
  if (error) {
    console.error("createPlayWheelTheme:", error);
    return { error: errorMessage(error) };
  }
  return { theme: row };
}

// Change le nom et les traductions d'un thème : { theme } ou { error }.
export async function savePlayWheelTheme(themes, id, data) {
  const checked = checkTheme(data, themes, id);
  if (checked.error) return { error: checked.error };
  const { data: row, error } = await supabase.from("play_wheel_themes").update({ name: checked.name, name_i18n: checked.translations, updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) {
    console.error("savePlayWheelTheme:", error);
    return { error: errorMessage(error) };
  }
  return { theme: row };
}

// Supprime un thème : { ok: true } ou { error }. Ses roulettes restent, sans thème (« Autres » dans l'app). Une suppression refusée par la règle d'accès ne supprime aucune ligne : on le voit à la réponse vide.
export async function deletePlayWheelTheme(id) {
  const { data, error } = await supabase.from("play_wheel_themes").delete().eq("id", id).select();
  if (error) {
    console.error("deletePlayWheelTheme:", error);
    return { error: errorMessage(error) };
  }
  if (!data || data.length === 0) return { error: NOT_ALLOWED };
  return { ok: true };
}

// Enregistre un nouvel ordre des thèmes (`newIds` : tous les identifiants dans l'ordre voulu), comme reorderPlayWheels : { themes: [lignes modifiées] } ou { error, partial }.
export async function reorderPlayWheelThemes(themes, newIds) {
  const valid = Array.isArray(newIds) && newIds.length === themes.length && themes.every((t) => newIds.includes(t.id));
  if (!valid) return { error: "Ordre invalide." };
  const byId = Object.fromEntries(themes.map((t) => [t.id, t]));
  const changed = newIds.map((id, index) => ({ id, order: index + 1 })).filter(({ id, order }) => byId[id].sort_order !== order);
  if (changed.length === 0) return { themes: [] };
  const now = new Date().toISOString();
  const results = await Promise.all(changed.map(({ id, order }) => supabase.from("play_wheel_themes").update({ sort_order: order, updated_at: now }).eq("id", id).select().single()));
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("reorderPlayWheelThemes:", failed.error);
    return { error: errorMessage(failed.error), partial: results.some((r) => !r.error) };
  }
  return { themes: results.map((r) => r.data) };
}
