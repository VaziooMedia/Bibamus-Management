// Listes de la fiche produit modifiables depuis la gestion (table custom_list_items), par-dessus les listes
// figées du code. Une ligne de cette table est de deux sortes, pour une liste donnée (list_key) :
//   - un élément AJOUTÉ à la main (code « perso_… ») ;
//   - une MODIFICATION d'un élément de la liste figée (même code que lui) : nouveau nom, nouveau groupe,
//     ou masqué (« supprimé » : la liste figée est dans le code, on ne peut pas l'effacer).
// C'est le même modèle que les styles de bières & cidres (customStyles.js), en générique : une « liste »
// est décrite par un objet (voir FLAVOR_NOTES) qui donne sa clé, ses groupes de départ et ses mots. Une liste
// « plate » (`flat: true` : accords alimentaires, moment, verre) n'a pas de groupes : un seul groupe sans titre.
// Les mêmes listes servent aussi à la fiche Lieu (moyens de paiement, types d'établissement, aménités), à la fiche
// Producteur (type et profil du producteur) et à la fiche Marque (classification et type de marque) : `entity` dit alors
// ce que la liste décrit (des lieux, des producteurs ou des marques, et non des produits), `source` d'où viennent ses
// éléments comptés et supprimés, et `orderable` autorise à changer l'ordre
// d'affichage (table custom_list_order). Sans `entity`, la liste décrit des produits.
// Ce module ne contient que de la logique pure : génération du code, détection des doublons, fusion avec
// les groupes de départ, mise à jour de la liste en mémoire, contrôles et messages d'erreur.

import { FLAVOR_NOTE_GROUPS, FOOD_PAIRINGS, OCCASIONS, PRODUCT_CHARACTERISTICS, RECOMMENDED_GLASSES } from "./beerCiderStyles.js";
import { WATER_STYLES, SODA_STYLE_GROUPS, JUICE_STYLE_GROUPS, ENERGY_STYLE_GROUPS, SPORT_STYLE_GROUPS, DAIRY_STYLE_GROUPS, SYRUP_STYLE_GROUPS } from "./softStyles.js";
import { SOFT_CHARACTERISTICS } from "./softCharacteristics.js";
import { COFFEE_STYLE_GROUPS, TEA_STYLE_GROUPS, INFUSION_STYLE_GROUPS, HOT_MILK_STYLE_GROUPS, SOUP_STYLE_GROUPS, HOT_MIX_STYLE_GROUPS, CEREAL_CHICORY_STYLE_GROUPS } from "./hotStyles.js";
import { COCKTAIL_STYLE_GROUPS, MOCKTAIL_STYLE_GROUPS, RTD_STYLES } from "./cocktailStyles.js";
import { WINE_STYLE_GROUPS, WINE_EFFERVESCENT_STYLE_GROUPS } from "./wineStyles.js";
import { SPIRIT_STYLE_GROUPS_BY_SUBTYPE, SPIRIT_STYLE_PREFIXES } from "./spiritStyles.js";
import { COCKTAIL_CHARACTERISTIC_GROUPS } from "./cocktailCharacteristics.js";
import { HOT_CHARACTERISTIC_GROUPS } from "./hotCharacteristics.js";
import { SNACK_CHARACTERISTIC_GROUPS } from "./snackCharacteristics.js";
import { PAYMENT_METHODS, VENUE_TYPES, PRODUCER_TYPES, PRODUCER_PROFILES, BRAND_CLASSIFICATIONS, BRAND_TYPES, SHOP_CATEGORIES, EVENT_CATEGORIES } from "../constants.js";

// Un code ne peut avoir qu'une place dans une liste modifiable (une modification d'un élément vise son code, et
// un code ne se range que dans un groupe). On garde donc la première place de chaque code. Dans la liste des
// arômes, trois codes figuraient dans deux groupes (banane, épicé, poivre) : ils ne restent que dans le premier.
export function withoutRepeatedCodes(groups) {
  const seen = new Set();
  return groups.map((g) => ({
    ...g,
    tags: g.tags.filter((t) => {
      if (seen.has(t.code)) return false;
      seen.add(t.code);
      return true;
    }),
  }));
}

// Arômes & saveurs (Niveau 2). `words` : les mots de la liste, pour que les messages et les libellés de
// l'écran s'accordent (« cet arôme », « l'arôme »…).
export const FLAVOR_NOTES = {
  key: "flavor_note",
  builtinGroups: withoutRepeatedCodes(FLAVOR_NOTE_GROUPS),
  orphanTitle: "Autres arômes",
  words: {
    noun: "arôme",
    one: "un arôme",
    this: "cet arôme",
    the: "l'arôme",
    ofThe: "de l'arôme",
    ofAll: "des arômes",
    namePlaceholder: "Nom de l'arôme (ex. Fleur de sureau)",
    searchPlaceholder: "Chercher un arôme (ex. agrumes, caramel, vanille...)",
  },
};

// Listes plates de « Service & consommation » (Niveau 2) : un seul groupe, sans titre ; les éléments ajoutés ou
// déplacés par erreur dans un autre groupe rejoignent ce groupe.
export const FOOD_PAIRING_LIST = {
  key: "food_pairing",
  flat: true,
  builtinGroups: [{ title: "", tags: FOOD_PAIRINGS }],
  orphanTitle: "",
  words: { noun: "accord", one: "un accord", this: "cet accord", the: "l'accord", ofThe: "de l'accord", ofAll: "des accords", namePlaceholder: "Nom de l'accord (ex. Frites)" },
};
// Dérivés d'une bière (Mazout = pils + cola, Tango = pils + sirop de grenadine…) : une liste plate commune à toutes les bières, modifiable
// depuis la gestion comme les accords alimentaires. Tous ses éléments sont ajoutés à la main (aucun élément de départ dans le code).
export const BEER_DERIVATIVE_LIST = {
  key: "beer_derivative",
  source: "derivatives",
  flat: true,
  orderable: true,
  // L'ordre des dérivés est PROPRE À CHAQUE PRODUIT (un rhum a le cola en premier, un gin le tonic) : c'est l'ordre des codes cochés de la fiche
  // (colonne drinks_directory.derivatives), changé par les flèches du tableau. L'ordre commun de la liste ne sert plus que de départ.
  productOrder: true,
  // L'énergie (kcal/100ml) d'un dérivé est PROPRE À CHAQUE PRODUIT (une Jupiler au Mazout n'a pas celle d'une Leffe au Mazout) : une saisie par dérivé
  // coché dans le tableau de la fiche du produit (colonne drinks_directory.derivative_kcal), JAMAIS dans la liste commune : un dérivé n'a pas de valeur
  // par défaut. Quand elle est saisie, l'application la prend à la place de l'énergie du produit ; sans valeur, elle garde celle du produit.
  kcal: { label: "Énergie (kcal/100ml)", column: "Kcal/100ml.", placeholder: "Ex. 52", missing: "valeur du produit" },
  builtinGroups: [{ title: "", tags: [] }],
  orphanTitle: "",
  words: { noun: "dérivé", one: "un dérivé", this: "ce dérivé", the: "le dérivé", ofThe: "du dérivé", ofAll: "des dérivés", namePlaceholder: "Nom du dérivé (ex. Mazout)" },
};
// Dérivés d'un spiritueux (Whisky Coca = whisky + cola, Gin Tonic = gin + tonic…) : une seconde liste plate, commune à tous les spiritueux et
// distincte de celle des bières (mêmes règles, même colonne drinks_directory.derivatives : les codes de chaque produit sont ceux de SA liste).
// `codePrefix` : un dérivé ajouté à la main s'appelle « perso_spirit_… », pour ne jamais se confondre avec un dérivé de bière.
export const SPIRIT_DERIVATIVE_LIST = {
  key: "spirit_derivative",
  source: "derivatives",
  codePrefix: "perso_spirit_",
  flat: true,
  orderable: true,
  productOrder: true, // voir BEER_DERIVATIVE_LIST
  kcal: { label: "Énergie (kcal/100ml)", column: "Kcal/100ml.", placeholder: "Ex. 70", missing: "valeur du produit" }, // propre au produit, voir BEER_DERIVATIVE_LIST
  // Volume du verre quand le spiritueux est pris en dérivé (Vodka + Red Bull = 20 cl au lieu des 4 cl de la vodka seule) : une valeur PAR
  // PRODUIT et par dérivé coché, saisie dans le tableau de la fiche du spiritueux (colonne drinks_directory.derivative_volumes), pas dans
  // la liste commune. Vide = le verre garde le volume du produit.
  volume: { label: "Volume (cl.)", column: "Volume (cl.)", placeholder: "Ex. 20", missing: "volume du produit" },
  builtinGroups: [{ title: "", tags: [] }],
  orphanTitle: "",
  words: { noun: "dérivé", one: "un dérivé", this: "ce dérivé", the: "le dérivé", ofThe: "du dérivé", ofAll: "des dérivés", namePlaceholder: "Nom du dérivé (ex. Whisky Coca)" },
};
// Dérivés d'un thé ou d'une infusion (Thé citron, Thé au lait, Infusion miel…) : une troisième liste plate, commune aux thés ET aux infusions et
// distincte de celles des bières et des spiritueux. Mêmes règles que les bières : une énergie propre à chaque produit et à chaque dérivé, un ordre propre à chaque
// produit, PAS de volume par dérivé (la tasse garde son volume). Même colonne drinks_directory.derivatives : les codes de chaque produit sont
// ceux de SA liste. `codePrefix` : un dérivé ajouté à la main s'appelle « perso_tea_… ».
export const TEA_DERIVATIVE_LIST = {
  key: "tea_derivative",
  source: "derivatives",
  codePrefix: "perso_tea_",
  flat: true,
  orderable: true,
  productOrder: true, // voir BEER_DERIVATIVE_LIST
  kcal: { label: "Énergie (kcal/100ml)", column: "Kcal/100ml.", placeholder: "Ex. 20", missing: "valeur du produit" }, // propre au produit, voir BEER_DERIVATIVE_LIST
  builtinGroups: [{ title: "", tags: [] }],
  orphanTitle: "",
  words: { noun: "dérivé", one: "un dérivé", this: "ce dérivé", the: "le dérivé", ofThe: "du dérivé", ofAll: "des dérivés", namePlaceholder: "Nom du dérivé (ex. Thé citron)" },
};
export const OCCASION_LIST = {
  key: "occasion",
  flat: true,
  builtinGroups: [{ title: "", tags: OCCASIONS }],
  orphanTitle: "",
  words: { noun: "moment", one: "un moment", this: "ce moment", the: "le moment", ofThe: "du moment", ofAll: "des moments", namePlaceholder: "Nom du moment (ex. Barbecue)" },
};
export const GLASS_LIST = {
  key: "recommended_glass",
  flat: true,
  builtinGroups: [{ title: "", tags: RECOMMENDED_GLASSES }],
  orphanTitle: "",
  words: { noun: "verre", one: "un verre", this: "ce verre", the: "le verre", ofThe: "du verre", ofAll: "des verres", namePlaceholder: "Nom du verre (ex. Gobelet)" },
};

// Caractéristiques & labels (Niveau 2) : une liste plate à plusieurs choix, comme les accords. « Sans gluten » et « Bio »
// (icône et filtre), ainsi que le label « Authentic Trappist Product (ATP) » (grande icône sur la fiche produit), sont aussi
// lus par l'application Bibamus : `deleteNotices` en avertit à la confirmation d'une suppression.
const APP_NOTICE = (name, shownAs = "icône et filtre") =>
  `Attention : « ${name} » est aussi affiché par l'application Bibamus (${shownAs}). Une fois supprimé, il disparaîtra de tous les produits dans l'application.`;
export const CHARACTERISTIC_LIST = {
  key: "characteristic",
  flat: true,
  builtinGroups: [{ title: "", tags: PRODUCT_CHARACTERISTICS }],
  orphanTitle: "",
  words: {
    noun: "caractéristique",
    one: "une caractéristique",
    this: "cette caractéristique",
    the: "la caractéristique",
    ofThe: "de la caractéristique",
    ofAll: "des caractéristiques",
    namePlaceholder: "Nom de la caractéristique (ex. Végétarien)",
  },
  deleteNotices: {
    gluten_free: APP_NOTICE("Sans gluten"),
    bio: APP_NOTICE("Bio"),
    // Code créé par la gestion le 2026-10-30 ; l'application le reconnaît (ATP_CHARACTERISTIC_CODE) et le garde même si le nom change.
    perso_authentic_trappist_product_atp: APP_NOTICE("Authentic Trappist Product (ATP)", "grande icône sur la fiche produit"),
  },
};

// Ce que décrit une liste : des produits (par défaut) ou des lieux. Sert aux messages (« utilisé par 3 lieux »).
export const PRODUCT_ENTITY = {
  one: "produit",
  many: "produits",
  this: "ce produit",
  ofThis: "de ce produit",
  ofThese: "de ces produits",
  forThis: "pour ce produit",
  all: "tous les produits",
  none: "aucun produit",
};
export const VENUE_ENTITY = {
  one: "lieu",
  many: "lieux",
  this: "ce lieu",
  ofThis: "de ce lieu",
  ofThese: "de ces lieux",
  forThis: "pour ce lieu",
  all: "tous les lieux",
  none: "aucun lieu",
};
export const PRODUCER_ENTITY = {
  one: "producteur",
  many: "producteurs",
  this: "ce producteur",
  ofThis: "de ce producteur",
  ofThese: "de ces producteurs",
  forThis: "pour ce producteur",
  all: "tous les producteurs",
  none: "aucun producteur",
};
export const SHOP_ENTITY = {
  one: "shop",
  many: "shops",
  this: "ce shop",
  ofThis: "de ce shop",
  ofThese: "de ces shops",
  forThis: "pour ce shop",
  all: "tous les shops",
  none: "aucun shop",
};
export const EVENT_ENTITY = {
  one: "événement",
  many: "événements",
  this: "cet événement",
  ofThis: "de cet événement",
  ofThese: "de ces événements",
  forThis: "pour cet événement",
  all: "tous les événements",
  none: "aucun événement",
};
export const BRAND_ENTITY = {
  one: "marque",
  many: "marques",
  this: "cette marque",
  ofThis: "de cette marque",
  ofThese: "de ces marques",
  forThis: "pour cette marque",
  all: "toutes les marques",
  none: "aucune marque",
};
export const entityOf = (list) => list.entity || PRODUCT_ENTITY;
export const countLabel = (list, n) => `${n} ${n > 1 ? entityOf(list).many : entityOf(list).one}`;

// Avertissement quand l'application Bibamus affiche aussi l'élément qu'on supprime.
const venueAppNotice = (name) =>
  `Attention : « ${name} » est aussi affiché par l'application Bibamus. Une fois supprimé, il disparaîtra de tous les lieux dans l'application.`;

// Fiche Lieu : moyens de paiement acceptés (plusieurs choix, étiquettes). Les codes sont ceux de la colonne
// accepted_payment_methods ; « bancontact » est déjà porté par des lieux.
export const PAYMENT_LIST = {
  key: "payment_method",
  flat: true,
  orderable: true,
  source: "venues",
  entity: VENUE_ENTITY,
  builtinGroups: [{ title: "", tags: PAYMENT_METHODS }],
  orphanTitle: "",
  words: {
    noun: "moyen de paiement",
    one: "un moyen de paiement",
    this: "ce moyen de paiement",
    the: "le moyen de paiement",
    ofThe: "du moyen de paiement",
    ofAll: "des moyens de paiement",
    namePlaceholder: "Nom du moyen de paiement (ex. Twint)",
  },
};

// Fiche Lieu : types d'établissement (plusieurs choix, étiquettes). Colonne venue_types. L'application Bibamus les
// affiche sur les fiches et les cartes publiques, et en tire des statistiques : la suppression d'un type de départ en avertit.
export const VENUE_TYPE_LIST = {
  key: "venue_type",
  flat: true,
  orderable: true,
  source: "venues",
  entity: VENUE_ENTITY,
  builtinGroups: [{ title: "", tags: VENUE_TYPES }],
  orphanTitle: "",
  words: {
    noun: "type d'établissement",
    one: "un type d'établissement",
    this: "ce type d'établissement",
    the: "le type d'établissement",
    ofThe: "du type d'établissement",
    ofAll: "des types d'établissement",
    namePlaceholder: "Nom du type (ex. Bar à chicha)",
  },
  deleteNoticeDefault: (name) =>
    `Attention : « ${name} » est aussi utilisé par l'application Bibamus (fiches et cartes publiques, statistiques). Une fois supprimé, il disparaîtra de tous les lieux dans l'application.`,
};

// Fiche Lieu : aménités (plusieurs choix, cases à cocher). Colonne amenities ; les dix-huit cases historiques
// (has_wifi…) sont tenues à jour par la base. L'application affiche « WiFi », « Accessible PMR » et « Danser ».
export const AMENITIES = [
  { code: "has_occasional_karaoke", fr: "Karaokés occasionnels" },
  { code: "has_occasional_concerts", fr: "Concerts occasionnels" },
  { code: "has_billiards", fr: "Billard" },
  { code: "has_foosball", fr: "Babyfoot - Kicker" },
  { code: "has_darts", fr: "Jeu de fléchettes" },
  { code: "has_bingo", fr: "Bingo" },
  { code: "has_food", fr: "Restauration" },
  { code: "has_snacks", fr: "Petite restauration" },
  { code: "has_terrace", fr: "Terrasse" },
  { code: "wheelchair_accessible", fr: "Accessible PMR" },
  { code: "has_wifi", fr: "WiFi gratuit" },
  { code: "has_dogs", fr: "Chiens acceptés" },
  { code: "can_dance", fr: "Possibilité de danser (en soirée)" },
  { code: "reservation_possible", fr: "Réservation possible" },
  { code: "good_for_groups", fr: "Idéal pour des grands groupes" },
  { code: "privatization_possible", fr: "Privatisation possible" },
  { code: "has_private_room", fr: "Salle annexe privée disponible" },
  { code: "smoking_area", fr: "Espace fumeurs" },
];
export const AMENITY_LIST = {
  key: "amenity",
  flat: true,
  orderable: true,
  source: "venues",
  entity: VENUE_ENTITY,
  builtinGroups: [{ title: "", tags: AMENITIES }],
  orphanTitle: "",
  words: {
    noun: "aménité",
    one: "une aménité",
    this: "cette aménité",
    the: "l'aménité",
    ofThe: "de l'aménité",
    ofAll: "des aménités",
    namePlaceholder: "Nom de l'aménité (ex. Piscine)",
  },
  deleteNotices: {
    has_wifi: venueAppNotice("WiFi gratuit"),
    wheelchair_accessible: venueAppNotice("Accessible PMR"),
    can_dance: venueAppNotice("Possibilité de danser (en soirée)"),
  },
};

// Fiche Producteur : type de producteur (plusieurs choix, étiquettes). Colonne producer_types. L'application Bibamus
// affiche le type sur les cartes publiques des producteurs : la suppression d'un type de départ en avertit.
export const PRODUCER_TYPE_LIST = {
  key: "producer_type",
  flat: true,
  orderable: true,
  source: "producers",
  entity: PRODUCER_ENTITY,
  builtinGroups: [{ title: "", tags: PRODUCER_TYPES }],
  orphanTitle: "",
  words: {
    noun: "type de producteur",
    one: "un type de producteur",
    this: "ce type de producteur",
    the: "le type de producteur",
    ofThe: "du type de producteur",
    ofAll: "des types de producteur",
    namePlaceholder: "Nom du type (ex. Vinaigrerie)",
  },
  deleteNoticeDefault: (name) =>
    `Attention : « ${name} » est aussi utilisé par l'application Bibamus (cartes publiques des producteurs). Une fois supprimé, il disparaîtra de tous les producteurs dans l'application.`,
};

// Fiche Producteur : profil du producteur (plusieurs choix, étiquettes). Colonne producer_profiles.
export const PRODUCER_PROFILE_LIST = {
  key: "producer_profile",
  flat: true,
  orderable: true,
  source: "producers",
  entity: PRODUCER_ENTITY,
  builtinGroups: [{ title: "", tags: PRODUCER_PROFILES }],
  orphanTitle: "",
  words: {
    noun: "profil",
    one: "un profil",
    this: "ce profil",
    the: "le profil",
    ofThe: "du profil",
    ofAll: "des profils",
    namePlaceholder: "Nom du profil (ex. Familial)",
  },
};

// Fiche Shop : catégorie du shop (plusieurs choix, étiquettes : supermarché, négociant en vin…). Colonne shop_categories.
export const SHOP_CATEGORY_LIST = {
  key: "shop_category",
  flat: true,
  orderable: true,
  source: "shops",
  entity: SHOP_ENTITY,
  builtinGroups: [{ title: "", tags: SHOP_CATEGORIES }],
  orphanTitle: "",
  words: {
    noun: "catégorie de shop",
    one: "une catégorie de shop",
    this: "cette catégorie de shop",
    the: "la catégorie de shop",
    ofThe: "de la catégorie de shop",
    ofAll: "des catégories de shop",
    namePlaceholder: "Nom de la catégorie (ex. Night shop)",
  },
};

// Formulaire Événement (BibaCal) : catégories de l'événement (plusieurs choix, tableau : concert, soirée DJ, souper…). Colonne events_directory.categories.
// L'ordre est PROPRE À CHAQUE ÉVÉNEMENT (`productOrder`) : celui qui l'encode met l'attraction principale en premier avec les flèches du tableau ; l'app l'affiche tel quel
// (« Souper + Concert + Soirée DJ »). L'ordre commun de la liste (réglé en mode « Modifier la liste ») ne sert qu'aux éléments non cochés et aux puces de filtre de l'app. Au moins une catégorie par événement
// (contrôle du formulaire). Supprimer une catégorie la retire de tous les événements qui la portent (un événement sans catégorie n'apparaît que sous « Tout » dans l'app).
export const EVENT_CATEGORY_LIST = {
  key: "event_category",
  flat: true,
  orderable: true,
  productOrder: true,
  // L'ordre commun de la liste (celui des puces de filtre de l'application) se règle en mode « Modifier la liste » : « Monter » / « Descendre » dans le panneau d'une catégorie.
  commonOrderInPanel: true,
  commonOrderNote: "Dans ce mode, l'ordre est celui de la liste : c'est aussi celui des filtres dans l'application.\nL'ordre propre à un événement se règle avec les flèches du tableau, hors de ce mode.",
  source: "events",
  entity: EVENT_ENTITY,
  builtinGroups: [{ title: "", tags: EVENT_CATEGORIES }],
  orphanTitle: "",
  // L'application Bibamus lit cette liste (puces de filtre et noms des événements) : on prévient avant de supprimer un élément de départ.
  deleteNoticeDefault: (name) => `Attention : « ${name} » est aussi affiché par l'application Bibamus (filtres et fiches de BibaCal).\nUne fois supprimé, il disparaîtra de tous les événements.`,
  words: {
    noun: "catégorie",
    one: "une catégorie",
    this: "cette catégorie",
    the: "la catégorie",
    ofThe: "de la catégorie",
    ofAll: "des catégories",
    namePlaceholder: "Nom de la catégorie",
  },
};

// Fiche Marque : classification de la marque (plusieurs choix, étiquettes). Colonne classifications. L'application
// Bibamus ne l'affiche pas sur les cartes publiques : elle ne s'en sert que pour proposer le choix à qui crée une marque.
export const BRAND_CLASSIFICATION_LIST = {
  key: "brand_classification",
  flat: true,
  orderable: true,
  source: "brands",
  entity: BRAND_ENTITY,
  builtinGroups: [{ title: "", tags: BRAND_CLASSIFICATIONS }],
  orphanTitle: "",
  words: {
    noun: "classification",
    one: "une classification",
    this: "cette classification",
    the: "la classification",
    ofThe: "de la classification",
    ofAll: "des classifications",
    namePlaceholder: "Nom de la classification (ex. Sirop)",
  },
};

// Fiche Marque : type de marque (plusieurs choix, étiquettes). Colonne brand_types. L'application Bibamus affiche le type
// sur les cartes publiques des marques : la suppression d'un type de départ en avertit.
export const BRAND_TYPE_LIST = {
  key: "brand_type",
  flat: true,
  orderable: true,
  source: "brands",
  entity: BRAND_ENTITY,
  builtinGroups: [{ title: "", tags: BRAND_TYPES }],
  orphanTitle: "",
  words: {
    noun: "type de marque",
    one: "un type de marque",
    this: "ce type de marque",
    the: "le type de marque",
    ofThe: "du type de marque",
    ofAll: "des types de marque",
    namePlaceholder: "Nom du type (ex. Familiale)",
  },
  deleteNoticeDefault: (name) =>
    `Attention : « ${name} » est aussi utilisé par l'application Bibamus (cartes publiques des marques). Une fois supprimé, il disparaîtra de toutes les marques dans l'application.`,
};

// Fiche Softs & Eaux : styles de l'Eau (plusieurs choix, étiquettes, sans groupes), colonne styles — la même que celle des
// bières, d'où `codePrefix` : un style ajouté à la main s'appelle « perso_eau_… », jamais « perso_… » tout court, pour ne pas se
// confondre avec un style de bière ajouté à la main. Seuls les produits Softs & Eaux sont comptés et modifiés
// (`source: "soft_styles"`). Les cinq styles de départ sont dans softStyles.js.
export const WATER_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les eaux", none: "aucune eau" };
export const WATER_STYLE_LIST = {
  key: "water_style",
  orderable: true,
  flat: true,
  source: "soft_styles",
  codePrefix: "perso_eau_",
  entity: WATER_ENTITY,
  builtinGroups: [{ title: "", tags: WATER_STYLES }],
  orphanTitle: "",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Mineral)",
  },
};

// Fiche Softs & Eaux : styles du Soda — trois classifications (Gazéification, Types, Saveurs), donc une liste à groupes comme
// les arômes : plusieurs choix, étiquettes rangées en groupes dépliables, avec recherche. Même colonne styles, d'où `codePrefix`
// (« perso_soda_… ») ; seuls les produits Softs & Eaux sont comptés et modifiés. Les styles de départ sont dans softStyles.js.
export const SODA_ENTITY = { ...PRODUCT_ENTITY, all: "tous les sodas", none: "aucun soda" };
export const SODA_STYLE_LIST = {
  key: "soda_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_soda_",
  entity: SODA_ENTITY,
  builtinGroups: SODA_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Dandelion)",
    searchPlaceholder: "Chercher un style (ex. Cola, Lemon, Sparkling...)",
  },
};

// Fiche Softs & Eaux : styles du Jus — quatre classifications (Type, Fruits & Saveurs, Légumes & Végétaux, Texture & Composition),
// donc une liste à groupes comme le Soda. Sa sous-catégorie s'appelle « Jus » à l'écran mais « jus_de_fruits » en base ; ses styles
// s'appellent « jus_… » (« perso_jus_… » pour un ajout à la main, voir `codePrefix`). Seuls les produits Softs & Eaux sont comptés et modifiés.
export const JUICE_ENTITY = { ...PRODUCT_ENTITY, all: "tous les jus", none: "aucun jus" };
export const JUICE_STYLE_LIST = {
  key: "juice_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_jus_",
  entity: JUICE_ENTITY,
  builtinGroups: JUICE_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Watermelon)",
    searchPlaceholder: "Chercher un style (ex. Orange, Carrot, Pulp...)",
  },
};

// Fiche Softs & Eaux : styles d'Energy — quatre classifications (Gazéification, Types de boissons, Saveurs fruitées, Autres saveurs),
// donc une liste à groupes comme le Soda et le Jus. Ses styles s'appellent « energy_… » (« perso_energy_… » pour un ajout à la main,
// voir `codePrefix`). Seuls les produits Softs & Eaux sont comptés et modifiés.
export const ENERGY_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les boissons Energy", none: "aucune boisson Energy" };
export const ENERGY_STYLE_LIST = {
  key: "energy_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_energy_",
  entity: ENERGY_ENTITY,
  builtinGroups: ENERGY_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Guarana)",
    searchPlaceholder: "Chercher un style (ex. Classic, Mango, Mint...)",
  },
};

// Fiche Softs & Eaux : styles de Sport — quatre classifications (Type de boisson sportive, Gazéification, Saveurs fruitées, Autres saveurs),
// donc une liste à groupes comme le Soda, le Jus et Energy. Ses styles s'appellent « sport_… » (« perso_sport_… » pour un ajout à la main,
// voir `codePrefix`). Seuls les produits Softs & Eaux sont comptés et modifiés.
export const SPORT_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les boissons sportives", none: "aucune boisson sportive" };
export const SPORT_STYLE_LIST = {
  key: "sport_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_sport_",
  entity: SPORT_ENTITY,
  builtinGroups: SPORT_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Zero Sugar)",
    searchPlaceholder: "Chercher un style (ex. Isotonic, Lemon, Mint...)",
  },
};

// Fiche Softs & Eaux : styles de Lactée — quatre classifications (Types de boissons lactées, Base lactée ou végétale, Saveurs, Texture &
// Consistance), donc une liste à groupes comme le Soda, le Jus, Energy et Sport. La liste s'appelle « dairy_style » (nom déjà autorisé
// côté base), ses styles « lactee_… » (« perso_lactee_… » pour un ajout à la main, voir `codePrefix`). Seuls les produits Softs & Eaux
// sont comptés et modifiés.
export const DAIRY_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les boissons lactées", none: "aucune boisson lactée" };
export const DAIRY_STYLE_LIST = {
  key: "dairy_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_lactee_",
  entity: DAIRY_ENTITY,
  builtinGroups: DAIRY_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Skyr)",
    searchPlaceholder: "Chercher un style (ex. Kefir, Oat, Vanilla...)",
  },
};

// Fiche Softs & Eaux : styles de Sirop — quatre classifications (Type de sirops, Saveurs fruitées, Saveurs florales, végétales & épicées,
// Saveurs gourmandes & cocktails), donc une liste à groupes comme le Soda, le Jus, Energy, Sport et Lactée. La liste s'appelle « syrup_style »
// (nom déjà autorisé côté base), ses styles « sirop_… » (« perso_sirop_… » pour un ajout à la main, voir `codePrefix`). Seuls les produits
// Softs & Eaux sont comptés et modifiés.
export const SYRUP_ENTITY = { ...PRODUCT_ENTITY, all: "tous les sirops", none: "aucun sirop" };
export const SYRUP_STYLE_LIST = {
  key: "syrup_style",
  orderable: true,
  source: "soft_styles",
  codePrefix: "perso_sirop_",
  entity: SYRUP_ENTITY,
  builtinGroups: SYRUP_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Elderberry)",
    searchPlaceholder: "Chercher un style (ex. Grenadine, Mint, Vanilla...)",
  },
};
// La liste de styles de chaque sous-catégorie de Softs & Eaux (clé : code de la sous-catégorie).
export const SOFT_STYLE_LISTS = { eau: WATER_STYLE_LIST, soda: SODA_STYLE_LIST, jus_de_fruits: JUICE_STYLE_LIST, energy: ENERGY_STYLE_LIST, sport: SPORT_STYLE_LIST, lactee: DAIRY_STYLE_LIST, sirop: SYRUP_STYLE_LIST };

// Fiche Softs & Eaux, Niveau 2 : « Caractéristiques & labels » — une liste plate à plusieurs choix (étiquettes), comme celle des bières mais
// avec ses propres éléments, en anglais (voir softCharacteristics.js). La liste s'appelle « soft_characteristic » ; son choix est rangé dans
// la même colonne que celui des bières (drinks_directory.characteristics). Quatre éléments de départ ont le code de leur équivalent des
// bières (« gluten_free », « bio », « sugar_free », « lactose_free »), les autres commencent par « soft_ » (« perso_soft_… » pour un ajout à
// la main, voir `codePrefix`). Seuls les produits Softs & Eaux sont comptés et modifiés (`source: "soft_characteristics"`) : cette colonne est
// aussi celle des bières, des vins et des spiritueux. « Gluten Free » et « Organic » sont, comme « Sans gluten » et « Bio » des bières, lus par
// l'application Bibamus (cases « sans gluten » et « bio ») : `deleteNotices` en avertit à la confirmation d'une suppression.
export const SOFT_CHARACTERISTIC_ENTITY = { ...PRODUCT_ENTITY, all: "tous les softs et eaux", none: "aucun soft ni eau" };
export const SOFT_CHARACTERISTIC_LIST = {
  key: "soft_characteristic",
  flat: true,
  source: "soft_characteristics",
  codePrefix: "perso_soft_",
  entity: SOFT_CHARACTERISTIC_ENTITY,
  builtinGroups: [{ title: "", tags: SOFT_CHARACTERISTICS }],
  orphanTitle: "",
  words: {
    noun: "caractéristique",
    one: "une caractéristique",
    this: "cette caractéristique",
    the: "la caractéristique",
    ofThe: "de la caractéristique",
    ofAll: "des caractéristiques",
    namePlaceholder: "Nom de la caractéristique (ex. Kosher)",
  },
  deleteNotices: {
    gluten_free: APP_NOTICE("Gluten Free"),
    bio: APP_NOTICE("Organic"),
  },
};

// Fiche Boissons chaudes : styles du Café — six classifications (Types de café, Variétés de café, Torréfaction, Profil aromatique,
// Profil gustatif, Traitement des grains), donc une liste à groupes comme celles des softs. La liste s'appelle « coffee_style »,
// ses styles « cafe_… » (« perso_cafe_… » pour un ajout à la main, voir `codePrefix`). Seules les boissons chaudes sont comptées et
// modifiées (`source: "hot_styles"`) : cette colonne est aussi celle des bières, des vins et des softs. Les styles de départ sont
// dans hotStyles.js.
export const COFFEE_ENTITY = { ...PRODUCT_ENTITY, all: "tous les cafés", none: "aucun café" };
export const COFFEE_STYLE_LIST = {
  key: "coffee_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_cafe_",
  entity: COFFEE_ENTITY,
  builtinGroups: COFFEE_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Arabica, Dark Roast, Fruity...)",
  },
};
// Fiche Boissons chaudes : styles du Thé — six classifications (Types de thé, Présentation du thé, Variétés & Spécialités, Saveurs
// fruitées, Saveurs florales, végétales & épicées, Profil gustatif), donc une liste à groupes comme celle du Café. La liste
// s'appelle « tea_style », ses styles « the_… » (« perso_the_… » pour un ajout à la main, voir `codePrefix`). Même fonctionnement
// que le Café : seules les boissons chaudes sont comptées et modifiées (`source: "hot_styles"`). Les styles de départ sont dans
// hotStyles.js.
export const TEA_ENTITY = { ...PRODUCT_ENTITY, all: "tous les thés", none: "aucun thé" };
export const TEA_STYLE_LIST = {
  key: "tea_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_the_",
  entity: TEA_ENTITY,
  builtinGroups: TEA_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Earl Grey, Matcha, Lemon...)",
  },
};
// Fiche Boissons chaudes : styles de l'Infusion — cinq classifications (Types d'infusions, Présentation, Plantes, fleurs & végétaux,
// Fruits & saveurs, Profil aromatique & gustatif), donc une liste à groupes comme celles du Café et du Thé. La liste s'appelle
// « infusion_style », ses styles « infusion_… » (« perso_infusion_… » pour un ajout à la main, voir `codePrefix`). Même
// fonctionnement que le Café : seules les boissons chaudes sont comptées et modifiées (`source: "hot_styles"`). Les styles de
// départ sont dans hotStyles.js.
export const INFUSION_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les infusions", none: "aucune infusion" };
export const INFUSION_STYLE_LIST = {
  key: "infusion_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_infusion_",
  entity: INFUSION_ENTITY,
  builtinGroups: INFUSION_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Rooibos, Chamomile, Lemon...)",
  },
};
// Fiche Boissons chaudes : styles du Hot Milk — cinq classifications (Types de boissons, Base lactée ou végétale, Saveurs, Présentation
// commerciale, Texture & Profil gustatif), donc une liste à groupes comme celles du Café, du Thé et de l'Infusion. La liste s'appelle
// « hot_milk_style », ses styles « hot_milk_… » (« perso_hot_milk_… » pour un ajout à la main, voir `codePrefix`). Même
// fonctionnement que le Café : seules les boissons chaudes sont comptées et modifiées (`source: "hot_styles"`). Les styles de
// départ sont dans hotStyles.js.
export const HOT_MILK_ENTITY = { ...PRODUCT_ENTITY, all: "tous les Hot Milk", none: "aucun Hot Milk" };
export const HOT_MILK_STYLE_LIST = {
  key: "hot_milk_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_hot_milk_",
  entity: HOT_MILK_ENTITY,
  builtinGroups: HOT_MILK_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Hot Chocolate, Oat, Vanilla...)",
  },
};
// Fiche Boissons chaudes : styles de la Soupe — six classifications (Types de soupes, Présentation commerciale, Légumes & Saveurs
// végétales, Viandes, poissons & autres saveurs, Texture & Profil gustatif, Garnitures & Ingrédients complémentaires), donc une liste
// à groupes comme celles du Café, du Thé, de l'Infusion et du Hot Milk. La liste s'appelle « soup_style », ses styles « soupe_… »
// (« perso_soupe_… » pour un ajout à la main, voir `codePrefix`). Même fonctionnement que le Café : seules les boissons chaudes sont
// comptées et modifiées (`source: "hot_styles"`). Les styles de départ sont dans hotStyles.js.
export const SOUP_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les soupes", none: "aucune soupe" };
export const SOUP_STYLE_LIST = {
  key: "soup_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_soupe_",
  entity: SOUP_ENTITY,
  builtinGroups: SOUP_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Tomato, Broth, Creamy...)",
  },
};
// Fiche Boissons chaudes : styles du Hot Mix — trois classifications (Types de boissons, Base alcoolisée, Saveurs & Épices), donc une
// liste à groupes comme celles du Café, du Thé, de l'Infusion, du Hot Milk et de la Soupe. La liste s'appelle « hot_mix_style », ses
// styles « hot_mix_… » (« perso_hot_mix_… » pour un ajout à la main, voir `codePrefix`). Même fonctionnement que le Café : seules les
// boissons chaudes sont comptées et modifiées (`source: "hot_styles"`). Les styles de départ sont dans hotStyles.js.
export const HOT_MIX_ENTITY = { ...PRODUCT_ENTITY, all: "tous les Hot Mix", none: "aucun Hot Mix" };
export const HOT_MIX_STYLE_LIST = {
  key: "hot_mix_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_hot_mix_",
  entity: HOT_MIX_ENTITY,
  builtinGroups: HOT_MIX_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Punch, Rum, Cinnamon...)",
  },
};
// Fiche Boissons chaudes : styles de Céréales & Chicorée — cinq classifications (Types de boissons, Ingrédients principaux, Présentation
// commerciale, Saveurs & Arômes, Profil gustatif), donc une liste à groupes comme celles du Café, du Thé, de l'Infusion, du Hot Milk, de
// la Soupe et du Hot Mix. La liste s'appelle « cereal_chicory_style », ses styles « cereales_chicoree_… » (« perso_cereales_chicoree_… »
// pour un ajout à la main, voir `codePrefix`). Même fonctionnement que le Café : seules les boissons chaudes sont comptées et modifiées
// (`source: "hot_styles"`). Les styles de départ sont dans hotStyles.js.
export const CEREAL_CHICORY_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les boissons Céréales & Chicorée", none: "aucune boisson Céréales & Chicorée" };
export const CEREAL_CHICORY_STYLE_LIST = {
  key: "cereal_chicory_style",
  orderable: true,
  source: "hot_styles",
  codePrefix: "perso_cereales_chicoree_",
  entity: CEREAL_CHICORY_ENTITY,
  builtinGroups: CEREAL_CHICORY_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Decaf)",
    searchPlaceholder: "Chercher un style (ex. Chicory, Barley, Roasted...)",
  },
};
// La liste de styles de chaque sous-catégorie de Boissons chaudes (clé : code de la sous-catégorie) ; les autres n'en ont pas encore.
export const HOT_STYLE_LISTS = { cafe: COFFEE_STYLE_LIST, the: TEA_STYLE_LIST, infusion: INFUSION_STYLE_LIST, hot_milk: HOT_MILK_STYLE_LIST, soupe: SOUP_STYLE_LIST, hot_mix: HOT_MIX_STYLE_LIST, cereales_chicoree: CEREAL_CHICORY_STYLE_LIST };

// Fiche Vins & Bulles : styles du Wine (sous-catégorie « vin ») — deux classifications (Style, Labels), donc une liste à groupes comme celles
// des softs. La liste s'appelle « wine_style », ses styles « wine_… » (« perso_wine_… » pour un ajout à la main, voir `codePrefix`) : avant
// le 2026-11-24 les vins et les vins effervescents partageaient des codes sans préfixe (« sec », « doux »…), voir wineStyles.js. Seuls les
// produits Vins & Bulles sont comptés et modifiés (`source: "wine_styles"`) : cette colonne est aussi celle des bières, des spiritueux, des
// softs, des boissons chaudes et des cocktails. Les styles de départ sont dans wineStyles.js.
export const WINE_ENTITY = { ...PRODUCT_ENTITY, all: "tous les vins", none: "aucun vin" };
export const WINE_STYLE_LIST = {
  key: "wine_style",
  orderable: true,
  source: "wine_styles",
  codePrefix: "perso_wine_",
  entity: WINE_ENTITY,
  builtinGroups: WINE_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Orange)",
    searchPlaceholder: "Chercher un style (ex. Sec, Liquoreux, Bio...)",
  },
};

// Fiche Vins & Bulles : styles du Sparkling Wine (sous-catégorie « vin_effervescent ») — quatre classifications (Style / Dosage, Style de cuvée,
// Méthode, Labels). La liste s'appelle « sparkling_wine_style », ses styles « sparkling_… » (« perso_sparkling_… » pour un ajout à la main).
export const SPARKLING_WINE_ENTITY = { ...PRODUCT_ENTITY, all: "tous les vins effervescents", none: "aucun vin effervescent" };
export const SPARKLING_WINE_STYLE_LIST = {
  key: "sparkling_wine_style",
  orderable: true,
  source: "wine_styles",
  codePrefix: "perso_sparkling_",
  entity: SPARKLING_WINE_ENTITY,
  builtinGroups: WINE_EFFERVESCENT_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Pet-nat)",
    searchPlaceholder: "Chercher un style (ex. Brut, Blanc de Blancs, Charmat...)",
  },
};
// La liste de styles de chaque sous-catégorie de vins (clé : code de la sous-catégorie).
export const WINE_STYLE_LISTS = { vin: WINE_STYLE_LIST, vin_effervescent: SPARKLING_WINE_STYLE_LIST };

// Fiche Spiritueux : styles de chacune des 16 sous-catégories (Whisky, Rum, Gin…) — une liste PLATE par sous-catégorie (un seul groupe « Style »
// à chaque fois, donc des étiquettes sans accordéon, comme l'Eau), à plusieurs choix. La liste s'appelle « <préfixe>_style » (« whisky_style »,
// « rum_style »…, voir SPIRIT_STYLE_PREFIXES) ; les styles de départ (128, codes inchangés) sont dans spiritStyles.js, et un style ajouté à la
// main s'appelle « perso_<préfixe>_… » (voir `codePrefix`). Seuls les produits Spiritueux sont comptés et modifiés (`source: "spirit_styles"`) :
// cette colonne est aussi celle des bières, des vins, des softs, des boissons chaudes et des cocktails.
const SPIRIT_ENTITY_WORDS = {
  whisky: ["tous les whiskies", "aucun whisky"],
  rhum: ["tous les rhums", "aucun rhum"],
  gin: ["tous les gins", "aucun gin"],
  genever: ["tous les genevers", "aucun genever"],
  vodka: ["toutes les vodkas", "aucune vodka"],
  agave: ["tous les spiritueux d'agave", "aucun spiritueux d'agave"],
  brandy: ["tous les brandys", "aucun brandy"],
  wine_spirits: ["toutes les eaux-de-vie de vin", "aucune eau-de-vie de vin"],
  eaux_de_vie_de_fruits: ["toutes les eaux-de-vie de fruits", "aucune eau-de-vie de fruits"],
  eaux_de_vie_de_marc: ["toutes les eaux-de-vie de marc", "aucune eau-de-vie de marc"],
  liqueurs_cremes: ["toutes les liqueurs et crèmes", "aucune liqueur ni crème"],
  anises: ["tous les spiritueux anisés", "aucun spiritueux anisé"],
  bitters: ["tous les bitters", "aucun bitter"],
  herbal: ["tous les spiritueux aux herbes", "aucun spiritueux aux herbes"],
  spiritueux_de_canne: ["tous les spiritueux de canne", "aucun spiritueux de canne"],
  autres_spiritueux: ["tous les autres spiritueux", "aucun autre spiritueux"],
};
const spiritStyleList = (subtype) => {
  const prefix = SPIRIT_STYLE_PREFIXES[subtype];
  const [all, none] = SPIRIT_ENTITY_WORDS[subtype];
  return {
    key: `${prefix}_style`,
    orderable: true,
    flat: true,
    source: "spirit_styles",
    codePrefix: `perso_${prefix}_`,
    entity: { ...PRODUCT_ENTITY, all, none },
    builtinGroups: [{ title: "", tags: SPIRIT_STYLE_GROUPS_BY_SUBTYPE[subtype].flatMap((g) => g.tags) }],
    orphanTitle: "",
    words: {
      noun: "style",
      one: "un style",
      this: "ce style",
      the: "le style",
      ofThe: "du style",
      ofAll: "des styles",
      namePlaceholder: "Nom du style",
    },
  };
};
// La liste de styles de chaque sous-catégorie de spiritueux (clé : code de la sous-catégorie).
export const SPIRIT_STYLE_LISTS = Object.fromEntries(Object.keys(SPIRIT_STYLE_PREFIXES).map((subtype) => [subtype, spiritStyleList(subtype)]));

// Fiche Cocktails / Mocktails : styles des Cocktails — six classifications (Types de cocktails, Bases alcoolisées, Bases non alcoolisées
// & Mixers, Gazéification, Saveurs & Profil aromatique, Texture & Présentation), donc une liste à groupes comme celles des softs et des
// boissons chaudes. La liste s'appelle « cocktail_style », ses styles « cocktail_… » (« perso_cocktail_… » pour un ajout à la main, voir
// `codePrefix`). Seuls les produits Cocktails / Mocktails sont comptés et modifiés (`source: "cocktail_styles"`) : cette colonne est
// aussi celle des bières, des vins, des softs et des boissons chaudes. Les styles de départ sont dans cocktailStyles.js.
export const COCKTAIL_ENTITY = { ...PRODUCT_ENTITY, all: "tous les cocktails", none: "aucun cocktail" };
export const COCKTAIL_STYLE_LIST = {
  key: "cocktail_style",
  orderable: true,
  source: "cocktail_styles",
  codePrefix: "perso_cocktail_",
  entity: COCKTAIL_ENTITY,
  builtinGroups: COCKTAIL_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Flip)",
    searchPlaceholder: "Chercher un style (ex. Long Drink, Gin, Mint...)",
  },
};

// Styles des Mocktails : six classifications (Types de mocktails, Bases sans alcool & Mixers, Gazéification, Saveurs fruitées,
// Saveurs végétales, épicées & Profil aromatique, Texture & Présentation). La liste s'appelle « mocktail_style », ses styles
// « mocktail_… » (« perso_mocktail_… » pour un ajout à la main). Même colonne et mêmes fonctions de comptage et de suppression que
// celles des Cocktails (`source: "cocktail_styles"`, qui ne regardent que les produits Cocktails / Mocktails) : seul le nom de la
// liste change. Les styles de départ sont dans cocktailStyles.js.
export const MOCKTAIL_ENTITY = { ...PRODUCT_ENTITY, all: "tous les mocktails", none: "aucun mocktail" };
export const MOCKTAIL_STYLE_LIST = {
  key: "mocktail_style",
  orderable: true,
  source: "cocktail_styles",
  codePrefix: "perso_mocktail_",
  entity: MOCKTAIL_ENTITY,
  builtinGroups: MOCKTAIL_STYLE_GROUPS,
  orphanTitle: "Autres styles",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Cooler)",
    searchPlaceholder: "Chercher un style (ex. Long Drink, Fruit Juice, Mint...)",
  },
};
// Styles des Ready-to-Drink : une liste plate (étiquettes, sans groupes), comme les styles de l'Eau, dont l'ordre se modifie (flèches du
// panneau d'un style, ordre commun à tous les produits). La liste s'appelle « rtd_style », ses styles « rtd_… » (« perso_rtd_… » pour un
// ajout à la main). Même colonne et mêmes fonctions de comptage et de suppression que celles des Cocktails et des Mocktails
// (`source: "cocktail_styles"`). Les styles de départ sont dans cocktailStyles.js.
export const RTD_ENTITY = { ...PRODUCT_ENTITY, all: "tous les ready-to-drink", none: "aucun ready-to-drink" };
export const RTD_STYLE_LIST = {
  key: "rtd_style",
  flat: true,
  orderable: true,
  source: "cocktail_styles",
  codePrefix: "perso_rtd_",
  entity: RTD_ENTITY,
  builtinGroups: [{ title: "", tags: RTD_STYLES }],
  orphanTitle: "",
  words: {
    noun: "style",
    one: "un style",
    this: "ce style",
    the: "le style",
    ofThe: "du style",
    ofAll: "des styles",
    namePlaceholder: "Nom du style (ex. Hard Cider RTD)",
  },
};
// La liste de styles de chaque sous-catégorie de Cocktails / Mocktails (clé : code de la sous-catégorie).
export const COCKTAIL_STYLE_LISTS = { cocktail: COCKTAIL_STYLE_LIST, mocktail: MOCKTAIL_STYLE_LIST, rtd: RTD_STYLE_LIST };

// Fiche Cocktails / Mocktails, Niveau 2 : « Caractéristiques & labels » — cinq classifications (Alcool, Sucre & Calories, Allergènes &
// Régimes alimentaires, Caféine & Stimulants, Labels & Certifications), donc une liste à groupes (accordéon), une seule pour les Cocktails ET
// les Mocktails (voir cocktailCharacteristics.js). La liste s'appelle « cocktail_characteristic » ; son choix est rangé dans la même colonne que
// celui des bières et des softs (drinks_directory.characteristics). Quatre éléments de départ ont le code de leur équivalent des bières
// (« gluten_free », « bio », « sugar_free », « lactose_free »), les autres commencent par « cocktail_ » (« perso_cocktail_… » pour un ajout à la
// main, voir `codePrefix`). Seuls les produits Cocktails / Mocktails sont comptés et modifiés (`source: "cocktail_characteristics"`) : cette
// colonne est aussi celle des bières, des vins, des spiritueux et des softs. « Gluten Free » et « Organic » sont, comme « Sans gluten » et « Bio »
// des bières, lus par l'application Bibamus (cases « sans gluten » et « bio ») : `deleteNotices` en avertit à la confirmation d'une suppression.
export const COCKTAIL_CHARACTERISTIC_ENTITY = { ...PRODUCT_ENTITY, all: "tous les cocktails et mocktails", none: "aucun cocktail ni mocktail" };
export const COCKTAIL_CHARACTERISTIC_LIST = {
  key: "cocktail_characteristic",
  source: "cocktail_characteristics",
  codePrefix: "perso_cocktail_",
  entity: COCKTAIL_CHARACTERISTIC_ENTITY,
  builtinGroups: COCKTAIL_CHARACTERISTIC_GROUPS,
  orphanTitle: "Autres caractéristiques",
  words: {
    noun: "caractéristique",
    one: "une caractéristique",
    this: "cette caractéristique",
    the: "la caractéristique",
    ofThe: "de la caractéristique",
    ofAll: "des caractéristiques",
    namePlaceholder: "Nom de la caractéristique (ex. Sulphite Free)",
    searchPlaceholder: "Chercher une caractéristique (ex. Vegan, Sugar, Caffeine...)",
    // « Aucune caractéristique ne correspond à… » : le nom est féminin (par défaut : « Aucun » + le nom).
    noneFound: "Aucune caractéristique",
  },
  deleteNotices: {
    gluten_free: APP_NOTICE("Gluten Free"),
    bio: APP_NOTICE("Organic"),
  },
};

// Fiche Boissons chaudes, Niveau 2 : « Caractéristiques & labels » — quatre classifications (Sucre & Calories, Caféine & Stimulants,
// Composition & Régimes alimentaires, Labels & Certifications), donc une liste à groupes (accordéon), une seule pour TOUTES les
// sous-catégories des Boissons chaudes (Café, Thé, Infusion, Hot Milk, Soupe, Hot Mix, Céréales & Chicorée — voir hotCharacteristics.js).
// La liste s'appelle « hot_characteristic » ; son choix est rangé dans la même colonne que celui des bières, des softs et des cocktails
// (drinks_directory.characteristics). Quatre éléments de départ ont le code de leur équivalent des bières (« gluten_free », « bio »,
// « sugar_free », « lactose_free »), les autres commencent par « hot_ » (« perso_hot_… » pour un ajout à la main, voir `codePrefix`). Seuls
// les produits Boissons chaudes sont comptés et modifiés (`source: "hot_characteristics"`) : cette colonne est aussi celle des bières, des
// vins, des spiritueux, des softs et des cocktails. « Gluten Free » et « Organic » sont, comme « Sans gluten » et « Bio » des bières, lus par
// l'application Bibamus (cases « sans gluten » et « bio ») : `deleteNotices` en avertit à la confirmation d'une suppression.
export const HOT_CHARACTERISTIC_ENTITY = { ...PRODUCT_ENTITY, all: "toutes les boissons chaudes", none: "aucune boisson chaude" };
export const HOT_CHARACTERISTIC_LIST = {
  key: "hot_characteristic",
  source: "hot_characteristics",
  codePrefix: "perso_hot_",
  entity: HOT_CHARACTERISTIC_ENTITY,
  builtinGroups: HOT_CHARACTERISTIC_GROUPS,
  orphanTitle: "Autres caractéristiques",
  words: {
    noun: "caractéristique",
    one: "une caractéristique",
    this: "cette caractéristique",
    the: "la caractéristique",
    ofThe: "de la caractéristique",
    ofAll: "des caractéristiques",
    namePlaceholder: "Nom de la caractéristique (ex. Sulphite Free)",
    searchPlaceholder: "Chercher une caractéristique (ex. Decaf, Sugar, Organic...)",
    // « Aucune caractéristique ne correspond à… » : le nom est féminin (par défaut : « Aucun » + le nom).
    noneFound: "Aucune caractéristique",
  },
  deleteNotices: {
    gluten_free: APP_NOTICE("Gluten Free"),
    bio: APP_NOTICE("Organic"),
  },
};

// Fiche Snacks, Niveau 2 : « Caractéristiques & labels » — quatre classifications (Sucre & Nutrition, Allergènes & Régimes alimentaires,
// Composition & Fabrication, Labels & Certifications), donc une liste à groupes (accordéon), une seule pour TOUTES les sous-catégories des
// Snacks (Chips, Apéritifs, Charcuterie, Fromage, Snacks chauds, Glaces, Chocolats, Confiseries, Biscuits & Gâteaux — voir
// snackCharacteristics.js). La liste s'appelle « snack_characteristic » ; son choix est rangé dans la même colonne que celui des bières, des
// softs, des cocktails et des boissons chaudes (drinks_directory.characteristics). Quatre éléments de départ ont le code de leur équivalent
// des bières (« gluten_free », « bio », « sugar_free », « lactose_free »), les autres commencent par « snack_ » (« perso_snack_… » pour un
// ajout à la main, voir `codePrefix`). Seuls les produits Snacks sont comptés et modifiés (`source: "snack_characteristics"`) : cette colonne
// est aussi celle des bières, des vins, des spiritueux, des softs, des cocktails et des boissons chaudes. « Gluten Free » et « Organic »
// sont, comme « Sans gluten » et « Bio » des bières, lus par l'application Bibamus (cases « sans gluten » et « bio ») : `deleteNotices` en
// avertit à la confirmation d'une suppression.
export const SNACK_CHARACTERISTIC_ENTITY = { ...PRODUCT_ENTITY, all: "tous les snacks", none: "aucun snack" };
export const SNACK_CHARACTERISTIC_LIST = {
  key: "snack_characteristic",
  source: "snack_characteristics",
  codePrefix: "perso_snack_",
  entity: SNACK_CHARACTERISTIC_ENTITY,
  builtinGroups: SNACK_CHARACTERISTIC_GROUPS,
  orphanTitle: "Autres caractéristiques",
  words: {
    noun: "caractéristique",
    one: "une caractéristique",
    this: "cette caractéristique",
    the: "la caractéristique",
    ofThe: "de la caractéristique",
    ofAll: "des caractéristiques",
    namePlaceholder: "Nom de la caractéristique (ex. Sulphite Free)",
    searchPlaceholder: "Chercher une caractéristique (ex. Protein, Sugar, Organic...)",
    // « Aucune caractéristique ne correspond à… » : le nom est féminin (par défaut : « Aucun » + le nom).
    noneFound: "Aucune caractéristique",
  },
  deleteNotices: {
    gluten_free: APP_NOTICE("Gluten Free"),
    bio: APP_NOTICE("Organic"),
  },
};

// L'avertissement à montrer avant de supprimer cet élément, ou null : celui propre au code, sinon celui de la liste
// (qui ne vaut que pour un élément de départ : un élément ajouté à la main n'existait pas dans l'application).
export function deleteNoticeFor(list, item) {
  const own = list.deleteNotices?.[item.code];
  if (own) return own;
  if (list.deleteNoticeDefault && !isAddedItemCode(item.code)) return list.deleteNoticeDefault(item.fr);
  return null;
}

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const MAX_ITEM_NAME_LENGTH = 60;

// Forme comparable d'un nom : sans accents, sans casse, sans ponctuation — pour que « Fumé », « FUME » et
// « fume » soient le même élément, comme « Pain d'épices » et « pain d epices ».
export const normalizeItemName = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Le préfixe « perso_ » distingue sans ambiguïté un élément ajouté à la main d'un élément de la liste figée
// (c'est aussi celui que lit le SQL de suppression).
// `prefix` : celui d'une liste dont les codes partagent leur colonne avec d'autres listes (les styles de l'Eau, voir `codePrefix`).
export function itemCodeFromName(name, prefix = "perso_") {
  const n = normalizeItemName(name);
  return n ? `${prefix}${n.replace(/ /g, "_")}` : null;
}

// Un code toujours libre : en cas de collision, on suffixe _2, _3...
export function uniqueItemCode(name, takenCodes, prefix = "perso_") {
  const base = itemCodeFromName(name, prefix);
  if (!base) return null;
  const taken = new Set(takenCodes);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}_${i}`)) i++;
  return `${base}_${i}`;
}

export const isAddedItemCode = (code) => String(code ?? "").startsWith("perso_");

export const allItemCodes = (list, custom) => [...list.builtinGroups.flatMap((g) => g.tags.map((t) => t.code)), ...custom.map((c) => c.code)];

// Les groupes affichés : la liste figée avec les modifications de la gestion, plus chaque élément ajouté à la
// main dans son groupe (triés entre eux, après ceux de la liste figée).
//   - un élément de la liste figée renommé reste à sa place ; déplacé vers un autre groupe, il rejoint les
//     éléments ajoutés de ce groupe ; supprimé (masqué), il disparaît ;
//   - un élément dont le groupe n'existe plus atterrit dans le groupe « orphanTitle » plutôt que de disparaître.
export function mergeCustomItems(list, custom) {
  const groups = list.builtinGroups;
  if (!custom || custom.length === 0) return groups;
  const builtinCodes = new Set(groups.flatMap((g) => g.tags.map((t) => t.code)));
  const changeByCode = new Map();
  const toPlace = [];
  custom.forEach((c) => {
    if (builtinCodes.has(c.code)) changeByCode.set(c.code, c);
    else if (!c.hidden) toPlace.push({ code: c.code, fr: c.fr, groupTitle: c.groupTitle, kcalPer100ml: c.kcalPer100ml });
  });

  const kept = groups.map((g) => ({
    ...g,
    tags: g.tags.flatMap((t) => {
      const change = changeByCode.get(t.code);
      if (!change) return [t];
      if (change.hidden) return [];
      if (change.groupTitle && change.groupTitle !== g.title) {
        toPlace.push({ code: t.code, fr: change.fr, groupTitle: change.groupTitle });
        return [];
      }
      return [{ ...t, fr: change.fr }];
    }),
  }));

  const byTitle = new Map(groups.map((g) => [g.title, []]));
  const orphans = [];
  [...toPlace].sort((a, b) => a.fr.localeCompare(b.fr)).forEach((c) => {
    const tag = { code: c.code, fr: c.fr };
    if (c.kcalPer100ml != null) tag.kcalPer100ml = c.kcalPer100ml;
    const home = list.flat ? byTitle.get(groups[0].title) : byTitle.get(c.groupTitle);
    if (home) home.push(tag);
    else orphans.push(tag);
  });
  const merged = kept.map((g) => ({ ...g, tags: [...g.tags, ...byTitle.get(g.title)] }));
  if (orphans.length > 0) merged.push({ title: list.orphanTitle, tags: orphans });
  return merged;
}

// L'ordre d'affichage. `order` est la suite des codes enregistrée pour la liste (table custom_list_order) ; sans
// ordre enregistré, la liste garde son ordre de départ. Les éléments qui n'y figurent pas (ajoutés depuis) viennent
// à la fin, dans leur ordre d'origine ; les codes de l'ordre qui n'existent plus sont ignorés.
export function applyOrder(items, order) {
  if (!Array.isArray(order) || order.length === 0) return items;
  const rank = new Map();
  order.forEach((code, i) => {
    if (!rank.has(code)) rank.set(code, i);
  });
  const placed = items.filter((t) => rank.has(t.code)).sort((a, b) => rank.get(a.code) - rank.get(b.code));
  const rest = items.filter((t) => !rank.has(t.code));
  return [...placed, ...rest];
}

// Le nom à afficher pour un code de la liste (tableaux, résumés), avec les modifications de la gestion : un élément renommé
// ou ajouté à la main porte son nom enregistré. Un code inconnu (ou supprimé) s'affiche tel quel, « — » s'il est vide.
export function itemLabelResolver(list, custom) {
  const names = new Map(mergeCustomItems(list, custom).flatMap((g) => g.tags).map((t) => [t.code, t.fr]));
  return (code) => names.get(code) || code || "—";
}

// Les éléments visibles de la liste, à plat, dans l'ordre d'affichage.
export const orderedItems = (list, custom, order) => applyOrder(mergeCustomItems(list, custom).flatMap((g) => g.tags), order);

// La suite des codes après avoir déplacé `code` d'un cran (direction -1 : vers le haut, +1 : vers le bas) ou tout au bout
// (« first » : en premier, « last » : en dernier) ; null si le déplacement est impossible (déjà à sa place, ou code inconnu).
export function moveInOrder(codes, code, direction) {
  const i = codes.indexOf(code);
  if (i < 0) return null;
  if (direction === "first" || direction === "last") {
    const j = direction === "first" ? 0 : codes.length - 1;
    if (i === j) return null;
    const next = codes.filter((c) => c !== code);
    next.splice(j, 0, code);
    return next;
  }
  const j = i + direction;
  if (j < 0 || j >= codes.length) return null;
  const next = [...codes];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ---------- Ordre des styles (Mehdi, 2026-11-25 : « pouvoir modifier l'ordre des styles (la position), partout, sur tous les styles de toutes les
// sous-catégories ») ----------
// Une liste de styles (clé « …_style ») garde son ordre dans la table custom_list_order, comme les listes des fiches Lieu, Producteur et Marque.
// Liste PLATE (Eau, Spiritueux, Vin effervescent, RTD) : la suite des codes, comme ces listes. Liste À GROUPES (bière/cidre, Soda, Jus, Café,
// Thé, Vin, Cocktail…) : l'ordre vaut DANS UN GROUPE, et chaque entrée est « titre du groupe::code » — un même style peut ainsi figurer dans
// deux groupes (sept styles de bière sont dans deux groupes) avec une place différente dans chacun, et un style rangé dans un autre groupe
// arrive en dernier dans ce groupe. Les groupes eux-mêmes ne se déplacent pas.
export const isStyleList = (list) => String(list?.key ?? "").endsWith("_style");
const GROUP_ORDER_SEPARATOR = "::";
export const groupOrderEntry = (groupTitle, code) => `${groupTitle}${GROUP_ORDER_SEPARATOR}${code}`;

// Les groupes avec les éléments de chacun dans l'ordre enregistré (un groupe sans entrée garde son ordre de départ ; les éléments qui n'y figurent pas
// viennent à la fin).
export function orderGroups(groups, order) {
  if (!Array.isArray(order) || order.length === 0) return groups;
  return groups.map((g) => {
    const prefix = `${g.title}${GROUP_ORDER_SEPARATOR}`;
    const codes = order.filter((e) => typeof e === "string" && e.startsWith(prefix)).map((e) => e.slice(prefix.length));
    return codes.length === 0 ? g : { ...g, tags: applyOrder(g.tags, codes) };
  });
}

// L'ordre enregistré après avoir déplacé `code` dans son groupe (`action` : -1, 1, « first » ou « last », voir moveInOrder). `groups` : TOUS les
// groupes de la liste, déjà dans leur ordre d'affichage. Seules les entrées de ce groupe changent : celles des autres groupes sont gardées telles
// quelles. null si le déplacement est impossible.
export function moveWithinGroup(groups, order, groupTitle, code, action) {
  const group = groups.find((g) => g.title === groupTitle);
  if (!group) return null;
  const next = moveInOrder(group.tags.map((t) => t.code), code, action);
  if (!next) return null;
  const prefix = `${groupTitle}${GROUP_ORDER_SEPARATOR}`;
  const others = (Array.isArray(order) ? order : []).filter((e) => !(typeof e === "string" && e.startsWith(prefix)));
  return [...others, ...next.map((c) => groupOrderEntry(groupTitle, c))];
}

// Ordre PROPRE À UN PRODUIT (dérivés) : d'abord les éléments cochés, dans l'ordre des codes cochés du produit, puis les autres dans l'ordre commun.
// Un code coché qui n'existe plus dans la liste est ignoré ici (il reste dans la fiche).
export function orderForProduct(items, selected) {
  const byCode = new Map(items.map((t) => [t.code, t]));
  const seen = new Set();
  const picked = [];
  for (const code of selected || []) {
    const t = byCode.get(code);
    if (t && !seen.has(code)) {
      seen.add(code);
      picked.push(t);
    }
  }
  return [...picked, ...items.filter((t) => !seen.has(t.code))];
}

// Les codes cochés d'un produit après avoir déplacé `code` d'un cran parmi les éléments cochés visibles ; null si impossible. Les codes cochés
// qui n'existent plus dans la liste restent à la fin, sans changer entre eux.
export function moveSelectedInOrder(selected, visibleCodes, code, direction) {
  const known = new Set(visibleCodes);
  const shown = [];
  for (const c of selected || []) if (known.has(c) && !shown.includes(c)) shown.push(c);
  const stale = (selected || []).filter((c) => !known.has(c));
  const next = moveInOrder(shown, code, direction);
  return next ? [...next, ...stale] : null;
}

// L'élément visible qui porte déjà ce nom, ou null. On compare avec les noms tels qu'ils s'affichent (les
// modifications faites depuis la gestion comptent, les éléments supprimés non). `exceptCode` : l'élément
// qu'on est en train de modifier, qui ne fait pas doublon avec lui-même.
export function findDuplicateItem(list, name, custom, exceptCode = null) {
  const target = normalizeItemName(name);
  if (!target) return null;
  for (const g of mergeCustomItems(list, custom)) {
    for (const t of g.tags) if (t.code !== exceptCode && normalizeItemName(t.fr) === target) return { fr: t.fr, groupTitle: g.title };
  }
  return null;
}

// La liste en mémoire après l'enregistrement d'un élément (ajouté ou modifié) : sa ligne est remplacée ou ajoutée.
export function withItemSaved(custom, item) {
  const row = { code: item.code, fr: item.fr, groupTitle: item.groupTitle, hidden: false };
  if (item.kcalPer100ml != null) row.kcalPer100ml = item.kcalPer100ml;
  return custom.some((c) => c.code === item.code) ? custom.map((c) => (c.code === item.code ? row : c)) : [...custom, row];
}

// La liste en mémoire après la suppression d'un élément : un élément ajouté disparaît ; un élément de la liste
// figée est gardé masqué (avec le nom qu'il avait), comme le fait la base.
export function withItemDeleted(custom, item) {
  if (isAddedItemCode(item.code)) return custom.filter((c) => c.code !== item.code);
  const existing = custom.find((c) => c.code === item.code);
  const row = { code: item.code, fr: existing?.fr ?? item.fr, groupTitle: existing?.groupTitle ?? item.groupTitle, hidden: true };
  return existing ? custom.map((c) => (c.code === item.code ? row : c)) : [...custom, row];
}

// Contrôles avant création ou modification ; rend un message, ou null si tout est correct.
// `exceptCode` : l'élément modifié (qui ne fait pas doublon avec son propre nom).
export function validateItemFields(list, name, groupTitle, custom, exceptCode = null) {
  const w = list.words;
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return `Saisissez le nom ${w.ofThe}.`;
  if (trimmed.length > MAX_ITEM_NAME_LENGTH) return `Le nom est trop long (${MAX_ITEM_NAME_LENGTH} caractères maximum).`;
  if (!itemCodeFromName(trimmed)) return "Le nom doit contenir au moins une lettre ou un chiffre.";
  if (!list.flat && !groupTitle) return `Choisissez le groupe dans lequel ranger ${w.this}.`;
  const dup = findDuplicateItem(list, trimmed, custom, exceptCode);
  if (dup) return dup.groupTitle ? `« ${dup.fr} » existe déjà, dans le groupe « ${dup.groupTitle} ».` : `« ${dup.fr} » existe déjà.`;
  return null;
}

// Volume du verre d'un dérivé (liste avec `volume`) : saisie facultative, pour UN produit et UN dérivé coché, en cl (100 au plus) ou en grammes pour un snack (1000 au plus).
// Rend { value } (nombre, ou null si vide = le verre garde le volume du produit) ou { error } (message).
export const MAX_DERIVATIVE_VOLUME_CL = 100;
export const MAX_DERIVATIVE_VOLUME_G = 1000;
export function parseDerivativeVolume(raw, unit = "cl") {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (text === "") return { value: null };
  const n = Number(text);
  const max = unit === "g" ? MAX_DERIVATIVE_VOLUME_G : MAX_DERIVATIVE_VOLUME_CL;
  if (!Number.isFinite(n) || n <= 0) return { error: `Le volume doit être un nombre positif (en ${unit}).` };
  if (n > max) return { error: `Le volume semble trop grand (${max} ${unit} au maximum).` };
  return { value: n };
}

// Les volumes à enregistrer pour un produit : { code: volume } pour les seuls dérivés cochés qui ont un volume saisi (cl, ou grammes pour un snack : `unit`).
// `raw` = { code: texte saisi }. Rend { volumes } ou { error } (le premier volume refusé, avec le nom du dérivé si `nameOf(code)` le donne).
export function derivativeVolumesToSave(checkedCodes, raw, nameOf = (code) => code, unit = "cl") {
  const volumes = {};
  for (const code of checkedCodes || []) {
    const res = parseDerivativeVolume(raw?.[code], unit);
    if (res.error) return { error: `${nameOf(code)} : ${res.error}` };
    if (res.value != null) volumes[code] = res.value;
  }
  return { volumes };
}

// Les volumes saisis d'un produit, remis en texte pour les champs de la fiche : { code: "20" }.
export function derivativeVolumesToForm(volumes) {
  const out = {};
  if (volumes && typeof volumes === "object" && !Array.isArray(volumes)) {
    Object.entries(volumes).forEach(([code, v]) => {
      if (typeof v === "number" && Number.isFinite(v)) out[code] = String(v);
    });
  }
  return out;
}

// Les énergies à enregistrer pour un produit : { code: kcal/100ml } pour les seuls dérivés cochés qui ont une énergie saisie. `raw` = { code: texte saisi }.
// Rend { kcal } ou { error } (la première énergie refusée, avec le nom du dérivé si `nameOf(code)` le donne). Sans valeur, l'application garde l'énergie du produit.
export function derivativeKcalToSave(checkedCodes, raw, nameOf = (code) => code) {
  const kcal = {};
  for (const code of checkedCodes || []) {
    const res = parseItemEnergy(raw?.[code]);
    if (res.error) return { error: `${nameOf(code)} : ${res.error}` };
    if (res.value != null) kcal[code] = res.value;
  }
  return { kcal };
}

// Les énergies saisies d'un produit, remises en texte pour les champs de la fiche : { code: "52" }.
export function derivativeKcalToForm(kcal) {
  const out = {};
  if (kcal && typeof kcal === "object" && !Array.isArray(kcal)) {
    Object.entries(kcal).forEach(([code, v]) => {
      if (typeof v === "number" && Number.isFinite(v)) out[code] = String(v);
    });
  }
  return out;
}

// Énergie d'un élément (liste avec `energy`) : saisie facultative en kcal/100ml. Rend { value } (nombre, ou null si vide) ou { error } (message).
export const MAX_ITEM_KCAL = 900;
export function parseItemEnergy(raw) {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (text === "") return { value: null };
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return { error: "L'énergie doit être un nombre positif (kcal pour 100 ml)." };
  if (n > MAX_ITEM_KCAL) return { error: `L'énergie semble trop haute (${MAX_ITEM_KCAL} kcal/100ml au maximum).` };
  return { value: n };
}

// Message lisible pour un refus de la base.
export function describeItemError(list, error) {
  const w = list.words;
  const msg = String(error?.message || "");
  if (error?.code === "23505") return `${capitalize(w.one)} portant ce nom existe déjà.`;
  if (error?.code === "42501") return `Droits insuffisants pour modifier la liste ${w.ofAll}.`;
  if (error?.code === "42P01" || error?.code === "42703" || error?.code === "PGRST202" || error?.code === "PGRST204" || error?.code === "PGRST205" || /does not exist|schema cache|could not find/i.test(msg)) {
    return "La base n'est pas à jour pour les listes modifiables : lancez d'abord le SQL fourni.";
  }
  return `${msg || "Erreur"}${error?.code ? ` (${error.code})` : ""}`;
}
