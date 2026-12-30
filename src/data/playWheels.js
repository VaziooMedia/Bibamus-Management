import { supabase } from "../supabaseClient.js";
import { TEXT_SCALE_MIN, TEXT_SCALE_MAX } from "./fortuneWheelLayout.js";

/* ---------------- ROULETTES DE « THE FORTUNE WHEEL » (BibaPlay) ----------------
   Table `play_wheels` (voir docs/DATABASE.md de bibamus-web, « Les roulettes de The Fortune Wheel ») : une ligne par roulette. Lecture : tout compte connecté
   (l'app propose les roulettes actives) ; ajout, modification et suppression : rôles admin et super_admin seulement (règles `play_wheels_admin_insert`,
   `play_wheels_admin_update` et `play_wheels_admin_delete`).
   Une roulette : un titre (`title`, son thème, 1 à 30 caractères), de 2 à 24 tranches (`slices`, les textes dans l'ordre, 1 à 30 caractères chacun),
   un état (`status`, « active » : proposée dans l'app, « hidden » : n'apparaît pas), une place (`sort_order`, 1 = en haut ; changée par glisser-déposer) et la taille de son texte
   (`text_scale`, un pourcentage entier de 50 à 100 de la taille calculée par le dessin, 100 par défaut ; réglée sur la page de la roulette).
   Tout est identique pour tous les pays. Mêmes limites dans la base, dans l'app et ici. */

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

export const WHEEL_STATUSES = [
  { value: "active", label: "Actif", help: "La roulette est proposée dans l'app.", color: "#39FF66" },
  { value: "hidden", label: "Masqué", help: "N'apparaît pas dans l'app.", color: "#8792A6" },
];

const NOT_ALLOWED = "modification refusée (droits insuffisants ou roulette introuvable).";

// Vérifie et nettoie une roulette tapée : { title, slices, textScale } propres, ou { error } (une courte phrase).
export function checkWheel({ title, slices, textScale = TEXT_SCALE_MAX }) {
  const t = typeof title === "string" ? title.trim() : "";
  const list = (Array.isArray(slices) ? slices : []).map((s) => (typeof s === "string" ? s.trim() : ""));
  if (!t) return { error: "Il faut un titre." };
  if (t.length > WHEEL_TITLE_MAX) return { error: `Le titre fait ${WHEEL_TITLE_MAX} caractères au plus.` };
  if (list.length < WHEEL_SLICES_MIN) return { error: `Il faut ${WHEEL_SLICES_MIN} tranches au moins.` };
  if (list.length > WHEEL_SLICES_MAX) return { error: `Il faut ${WHEEL_SLICES_MAX} tranches au plus.` };
  if (list.some((s) => !s)) return { error: "Chaque tranche doit avoir un texte." };
  if (list.some((s) => s.length > WHEEL_SLICE_MAX)) return { error: `Une tranche fait ${WHEEL_SLICE_MAX} caractères au plus.` };
  if (!Number.isInteger(textScale) || textScale < TEXT_SCALE_MIN || textScale > TEXT_SCALE_MAX) return { error: `La taille du texte va de ${TEXT_SCALE_MIN} à ${TEXT_SCALE_MAX} %.` };
  return { title: t, slices: list, textScale };
}

// Les roulettes dans l'ordre de la liste : par place (entier positif), puis par date de création, puis par titre. Même règle que l'app.
export function sortedWheels(rows) {
  const rank = (w) => (Number.isInteger(w.sort_order) && w.sort_order > 0 ? w.sort_order : Number.MAX_SAFE_INTEGER);
  return [...rows].sort((a, b) => rank(a) - rank(b) || String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.title).localeCompare(String(b.title), "fr"));
}

function errorMessage(error) {
  if (error.code === "PGRST116" || error.code === "42501") return NOT_ALLOWED;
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
  const { data: row, error } = await supabase.from("play_wheels").insert({ title: checked.title, slices: checked.slices, text_scale: checked.textScale, status: "active", sort_order: last + 1 }).select().single();
  if (error) {
    console.error("createPlayWheel:", error);
    return { error: errorMessage(error) };
  }
  return { wheel: row };
}

// Change le titre, les tranches et la taille du texte d'une roulette : { wheel } ou { error }.
export async function savePlayWheel(id, data) {
  const checked = checkWheel(data);
  if (checked.error) return { error: checked.error };
  const { data: row, error } = await supabase.from("play_wheels").update({ title: checked.title, slices: checked.slices, text_scale: checked.textScale, updated_at: new Date().toISOString() }).eq("id", id).select().single();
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
