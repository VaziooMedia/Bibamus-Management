import { supabase } from "../supabaseClient.js";

/* ---------------- MONTANTS DES FIZZ (portefeuille de BibaPlay) ----------------
   Table `fizz_settings` (voir bibamus-web/docs/JEU-DU-BAR.md, « Montants réglables ») : une ligne par montant (`key`, `amount`). Lecture : tout compte connecté ;
   modification : rôles admin et super_admin seulement. Les fonctions du serveur lisent cette table pour payer et pour retirer ; l'app la lit pour afficher.
   Un changement vaut pour la suite : les Fizz déjà inscrits ne bougent pas. Un gain à 0 ne rapporte plus rien ; un prix et le maximum par jour valent au moins 1 (même règle dans la base). */

export const FIZZ_MAX = 100000;
export const FIZZ_GROUPS = [
  { title: "Checks et notes, la première fois", rows: [
    { key: "venue_check", label: "Checker un lieu", min: 0 },
    { key: "drink_check", label: "Checker un produit", min: 0 },
    { key: "venue_rating", label: "Noter un lieu", min: 0 },
    { key: "drink_rating", label: "Noter un produit", min: 0 },
    { key: "daily_cap", label: "Maximum par jour", min: 1 },
  ] },
  { title: "Checks suivants du même lieu ou produit", rows: [
    { key: "venue_recheck", label: "Lieu déjà checké", min: 0 },
    { key: "drink_recheck", label: "Produit déjà checké", min: 0 },
    { key: "recheck_cap", label: "Maximum par jour", min: 0 },
  ] },
  { title: "Contributions validées", rows: [
    { key: "new_drink", label: "Nouveau produit", min: 0 },
    { key: "new_venue", label: "Nouveau lieu", min: 0 },
    { key: "new_shop", label: "Nouveau shop", min: 0 },
    { key: "report", label: "Suggestion acceptée", min: 0 },
  ] },
  { title: "BarLife, gains", rows: [
    { key: "collection", label: "Collection terminée", min: 0 },
    { key: "dividend", label: "Dividendes, par bar et par semaine", min: 0 },
  ] },
  // Ce que le joueur (et la banque) met de son portefeuille privé à chaque ouverture (script bibamus-sql-fizz-6-societe.sql).
  { title: "BarLife, apport privé", rows: [
    { key: "open_1", label: "Créer la société", min: 1 },
    { key: "open_2", label: "Ouvrir le 2e bar", min: 1 },
    { key: "open_3", label: "Ouvrir le 3e bar", min: 1 },
    { key: "open_4", label: "Ouvrir le 4e bar", min: 1 },
    { key: "loan_rate", label: "Banque, intérêts au maximum (%)", min: 0, max: 100 },
  ] },
  { title: "BarLife, payé par la société", rows: [
    { key: "price_terrace", label: "Ouvrir la Terrasse", min: 1 },
    { key: "price_kitchen", label: "Ouvrir la Cuisine", min: 1 },
  ] },
  // Le bar commun du Lac : ce que met chacun des trois associés.
  { title: "BarLife, bar à trois", rows: [
    { key: "lake_fizz", label: "Apport privé", min: 0 },
    { key: "lake_caps", label: "Apport de la société", min: 0, max: 5000000 },
  ] },
  // Predict : des Fizz offerts, personne ne mise (scripts bibamus-sql-jeux-12-predict.sql et -15-handball.sql). La semaine va du lundi 6 h au lundi 6 h.
  { title: "Predict", rows: [
    { key: "predict_result", label: "Bon résultat", min: 0 },
    { key: "predict_exact", label: "Score exact, au foot", min: 0 },
    { key: "predict_gap", label: "Bon écart ou nul, au handball", min: 0 },
    { key: "predict_duel", label: "Défi gagné", min: 0 },
    { key: "predict_week", label: "Maximum par semaine", min: 0 },
  ] },
  // Le jeu de la carte (script bibamus-sql-jeux-16-quest.sql). Le premier lieu d'une commune n'entre pas dans le maximum : il est validé dans la Gestion.
  { title: "BibaQuest", rows: [
    { key: "quest_light", label: "Allumer une commune", min: 0 },
    { key: "quest_master", label: "Maîtriser une commune", min: 0 },
    { key: "quest_week", label: "Maximum par semaine", min: 0 },
    { key: "quest_first", label: "Premier lieu d'une commune", min: 0 },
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
