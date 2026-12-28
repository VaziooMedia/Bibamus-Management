// ============================================================
// Petites fonctions communes à l'éditeur de carte d'un lieu et à
// la fenêtre « Copier la carte d'un autre lieu ».
// ============================================================
import { MENU_CATEGORIES } from "../constants.js";

const categoryOf = (d) => (MENU_CATEGORIES.includes(d.menuCategory) ? d.menuCategory : MENU_CATEGORIES.includes(d.type) ? d.type : "Non classé");

// Entrée de répertoire dont la fiche n'existe plus (produit supprimé) : sans nom ni type. Même si l'entrée a gardé une ancienne catégorie, elle est rangée
// d'office dans « Non classé » : c'est là qu'on la retire (sinon elle resterait dans sa catégorie, sans nom).
export const isGhostEntry = (raw, resolved) => !!raw.fromDirectory && !!raw.sourceDrinkId && !resolved.name;
export const entryCategoryOf = (raw, resolved) => (isGhostEntry(raw, resolved) ? "Non classé" : categoryOf(resolved));

// Une entrée de carte porte plusieurs volumes (champ volumes), chacun avec son propre prix — à la place de
// l'ancien volumeCl/price uniques posés directement sur l'entrée. Les entrées enregistrées avant ce changement
// n'ont que l'ancienne forme : on la retrouve ici sans jamais la réécrire tant que l'admin ne modifie pas l'entrée.
export function normalizeVolumes(raw) {
  if (raw.volumes) return raw.volumes;
  return [{ id: raw.id, cl: raw.volumeCl ?? null, price: raw.price ?? 0, isDefault: true }];
}

// Le producteur d'un produit tel qu'on l'affiche : les noms des producteurs liés (`producerIds`, dans l'ordre choisi sur la fiche), sinon le texte « brewery »
// (que la plateforme n'écrit pas toujours : un produit lié à son producteur peut ne pas avoir ce texte). `producersById` : Map identifiant → nom.
export function producerLabelOf(drink, producersById) {
  const names = (drink?.producerIds || []).map((id) => producersById?.get(id)).filter(Boolean);
  return names.length > 0 ? names.join(", ") : drink?.brewery || "";
}
