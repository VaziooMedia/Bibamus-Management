// « Contient de la caféine » (demandé par Mehdi le 2026-12-31, pour la Pause caféine de BibaCare) : colonne `has_caffeine` de `drinks_directory`.
// La case se propose toute seule selon la sous-catégorie, les styles et les caractéristiques ; un clic l'emporte.
export const CAFFEINE_TYPES = ["softs_eaux", "boissons_chaudes", "cocktails_mocktails"];
const FREE = ["soft_caffeine_free", "hot_caffeine_free", "hot_decaf", "cocktail_caffeine_free"];
const HIGH = ["soft_high_caffeine", "hot_high_caffeine", "cocktail_high_caffeine"];
const STYLES = ["soda_cola", "soda_iced_tea", "soda_mate", "lactee_coffee", "infusion_mate", "hot_milk_coffee", "hot_mix_coffee_based", "hot_mix_tea_based", "hot_mix_coffee", "cocktail_cola", "cocktail_coffee", "cocktail_tea", "mocktail_cola", "mocktail_coffee", "mocktail_tea"];

// La proposition. L'app, elle, ne regarde que la case enregistrée.
export function suggestCaffeine({ type, beverageSubtype, styles = [], characteristics = [] }) {
  if (!CAFFEINE_TYPES.includes(type)) return false;
  if (characteristics.some((c) => FREE.includes(c))) return false;
  if (characteristics.some((c) => HIGH.includes(c))) return true;
  if (["cafe", "the", "energy"].includes(beverageSubtype)) return true;
  return styles.some((c) => STYLES.includes(c) && c.startsWith(`${beverageSubtype}_`)); // un style resté coché d'une autre sous-catégorie ne compte pas : il est retiré à l'enregistrement
}
