import { supabase } from "../supabaseClient.js";

/* ---------------- MONTANTS DES FIZZ (portefeuille de BibaPlay) ----------------
   Table `fizz_settings` (voir bibamus-web/docs/JEU-DU-BAR.md, « Montants réglables ») : une ligne par montant (`key`, `amount`). Lecture : tout compte connecté ;
   modification : rôles admin et super_admin seulement. Les fonctions du serveur lisent cette table pour payer et pour retirer ; l'app la lit pour afficher.
   Un changement vaut pour la suite : les Fizz déjà inscrits ne bougent pas. Un gain à 0 ne rapporte plus rien ; un prix et le maximum par jour valent au moins 1 (même règle dans la base). */

export const FIZZ_MAX = 500;
export const FIZZ_GROUPS = [
  { title: "Checks et notes, la première fois", rows: [
    { key: "venue_check", label: "Checker un lieu", min: 0 },
    { key: "drink_check", label: "Checker un produit", min: 0 },
    { key: "venue_rating", label: "Noter un lieu", min: 0 },
    { key: "drink_rating", label: "Noter un produit", min: 0 },
    { key: "daily_cap", label: "Maximum par jour", min: 1 },
  ] },
  { title: "Contributions validées", rows: [
    { key: "new_drink", label: "Nouveau produit", min: 0 },
    { key: "new_venue", label: "Nouveau lieu", min: 0 },
    { key: "new_shop", label: "Nouveau shop", min: 0 },
    { key: "report", label: "Suggestion acceptée", min: 0 },
  ] },
  { title: "BarLife, gains", rows: [{ key: "collection", label: "Collection terminée", min: 0 }] },
  { title: "BarLife, prix", rows: [
    { key: "price_terrace", label: "Ouvrir la Terrasse", min: 1 },
    { key: "price_kitchen", label: "Ouvrir la Cuisine", min: 1 },
    { key: "price_rush", label: "Lancer un coup de feu", min: 1 },
  ] },
  // Le bar commun du Lac (script bibamus-sql-barlife-5-associes.sql) : ce que met chacun des trois associés. Les Caps sont l'argent du jeu BarLife.
  { title: "BarLife, bar à trois", rows: [
    { key: "lake_fizz", label: "Apport en Fizz", min: 0 },
    { key: "lake_caps", label: "Apport en Caps", min: 0, max: 5000000 },
  ] },
];

// Les montants : { amounts: { [key]: nombre } } ou { error }.
export async function loadFizzSettings() {
  const { data, error } = await supabase.from("fizz_settings").select("key, amount");
  if (error) {
    console.error("loadFizzSettings:", error);
    return { error: error.message };
  }
  return { amounts: Object.fromEntries((data || []).map((r) => [r.key, r.amount])) };
}

// Change un montant : { amount } ou { error }. Une modification refusée (compte non admin) ne renvoie aucune ligne : PGRST116.
export async function saveFizzAmount(key, amount) {
  const { data, error } = await supabase.from("fizz_settings").update({ amount, updated_at: new Date().toISOString() }).eq("key", key).select("key, amount").single();
  if (error) {
    console.error("saveFizzAmount:", error);
    return { error: error.code === "PGRST116" ? "modification refusée (droits insuffisants ou montant introuvable)." : error.message };
  }
  return { amount: data.amount };
}
