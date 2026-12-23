import { supabase } from "../supabaseClient.js";
import { fromBrusselsInput, toBrusselsInput, geocodeEventPlace } from "./events.js";

/* ---------------- BIBAFLASH : ANECDOTES ET INFOS EN BREF ----------------
   Table `flash_infos` (voir docs/DATABASE.md de bibamus-web, « BibaFlash ») : une anecdote sur un produit, une marque ou un producteur (jamais un lieu), écrite ici et
   envoyée en Push à tout le monde au moment de sa publication. Elle peut avoir plusieurs catégories (`categories`, de une à trois : Orval est un produit ET une marque), une fiche liée facultative
   par catégorie (`product_id`, `brand_id`, `producer_id`) et un lien facultatif (`link_url`, en https) vers sa page sur le web (SQL 5).
   Un lieu et un rayon facultatifs (`place_name` = la commune, `place_lat`, `place_lng` = son centre, `radius_km` de 1 à 2000, SQL 8) réservent l'anecdote à la région : seules les personnes à moins de ce rayon de leur commune la voient et reçoivent le Push
   (SQL 9 et 10) ; les personnes dont la position est inconnue la voient aussi. Sans lieu, elle est pour tout le monde. Les quatre colonnes sont remplies ensemble ou pas du tout ; le centre de la commune est calculé à l'enregistrement.
   Les anciennes colonnes `category` et `entity_id` sont encore remplies (première catégorie et sa fiche) pour que l'app déjà en ligne continue de lire ; un SQL de nettoyage les retirera plus tard. Lecture et écriture réservées aux rôles admin et super_admin (une anecdote publiée part en Push à tout le monde) ;
   l'app n'affiche que les anecdotes « published » dont l'heure de publication est passée (`publish_at <= now()`).
   Le Push (SQL 4) : la tâche `flash-sends` passe toutes les 5 minutes, prend UNE anecdote publiée, due, `send_push` vrai et pas encore envoyée (`push_sent_at` vide), la marque
   envoyée tout de suite, puis envoie « BibaFlash » + le titre à chaque personne qui a gardé le Push et au moins une des catégories de l'anecdote (une seule fois, SQL 6). Une anecdote en retard de plus de 3 heures est marquée sans envoi.
   L'image est facultative (SQL 2, dossier public `flash-images`) : elle garde ses proportions, 1200 px au plus sur le grand côté, WebP (ou JPEG) de 150 Ko au plus. */

export const FLASH_CATEGORIES = [
  { value: "product", label: "Produit", plural: "Produits", entityType: "drink", idField: "product_id" },
  { value: "brand", label: "Marque", plural: "Marques", entityType: "brand", idField: "brand_id" },
  { value: "producer", label: "Producteur", plural: "Producteurs", entityType: "producer", idField: "producer_id" },
];
export const FLASH_CATEGORY = Object.fromEntries(FLASH_CATEGORIES.map((c) => [c.value, c]));

// La table où se trouve la fiche liée d'une catégorie (les liens `product_id`, `brand_id` et `producer_id` n'ont pas de clé étrangère : une fiche supprimée laisse simplement l'anecdote sans lien).
const ENTITY_TABLE = { product: "drinks_directory", brand: "brands_directory", producer: "breweries_directory" };

export const FLASH_TITLE_MAX = 80;
export const FLASH_BODY_MAX = 2000;
export const FLASH_LINK_MAX = 500;
export const FLASH_PLACE_MAX = 120;
export const FLASH_RADIUS_DEFAULT = 25;
export const FLASH_RADIUS_MAX = 2000;
// Au-delà de ce retard, `run_flash_sends()` marque l'anecdote traitée sans envoyer de Push (voir SQL 4).
export const FLASH_PUSH_LATE_MS = 3 * 60 * 60 * 1000;

export const FLASH_STATUSES = {
  draft: { label: "Brouillon", color: "#8792A6" },
  scheduled: { label: "Planifié", color: "#00C8FF" },
  published: { label: "Publié", color: "#39FF66" },
};

// Statut calculé : ce que les utilisateurs voient maintenant.
export function flashStatus(info, now = new Date()) {
  if (info.status !== "published") return "draft";
  return new Date(info.publish_at) > now ? "scheduled" : "published";
}

// Où en est le Push d'une anecdote : « off » (case décochée), « done » (envoyé), « late » (marquée sans envoi : plus de 3 heures de retard), « waiting » (due, part dans les 5 minutes),
// « planned » (sera envoyé à la publication), « draft » (brouillon : rien ne part).
export function flashPushState(info, now = new Date()) {
  if (!info.send_push) return "off";
  if (info.push_sent_at) return new Date(info.push_sent_at).getTime() - new Date(info.publish_at).getTime() > FLASH_PUSH_LATE_MS ? "late" : "done";
  if (info.status !== "published") return "draft";
  return new Date(info.publish_at) > now ? "planned" : "waiting";
}

/* ---------------- LECTURE ---------------- */

// Les catégories d'une anecdote, dans l'ordre Produit, Marque, Producteur (une anecdote d'avant le SQL 5 n'a que `category`).
export function flashCategoriesOf(info) {
  const list = Array.isArray(info.categories) && info.categories.length > 0 ? info.categories : [info.category];
  return FLASH_CATEGORIES.map((c) => c.value).filter((v) => list.includes(v));
}

// Toutes les anecdotes (le plus récent en premier), chacune avec ses catégories (`categories`, dans l'ordre) et les fiches liées : `entities` = { product, brand, producer } (chacune { id, name } ou null ; `name` vide si la fiche
// est introuvable) et `entity_names` = les noms des fiches trouvées, pour les pastilles et la recherche : { items } ou { error }.
export async function loadFlashInfos() {
  const { data, error } = await supabase.from("flash_infos").select("*").order("publish_at", { ascending: false });
  if (error) {
    console.error("loadFlashInfos:", error);
    return { error: error.message };
  }
  const items = (data || []).map((i) => {
    const categories = flashCategoriesOf(i);
    const entities = Object.fromEntries(FLASH_CATEGORIES.map((c) => [c.value, categories.includes(c.value) && i[c.idField] ? { id: i[c.idField], name: "" } : null]));
    return { ...i, categories, entities, entity_names: [] };
  });
  // Un seul appel par catégorie pour retrouver les noms des fiches liées. Un échec n'empêche pas d'afficher la liste.
  await Promise.all(
    FLASH_CATEGORIES.map(async (c) => {
      const ids = [...new Set(items.filter((i) => i.entities[c.value]).map((i) => i.entities[c.value].id))];
      if (ids.length === 0) return;
      const { data: rows, error: namesError } = await supabase.from(ENTITY_TABLE[c.value]).select("id, name").in("id", ids);
      if (namesError) {
        console.error("loadFlashInfos (noms):", namesError);
        return;
      }
      const names = Object.fromEntries((rows || []).map((r) => [r.id, r.name]));
      items.forEach((i) => {
        if (i.entities[c.value]) i.entities[c.value].name = names[i.entities[c.value].id] || "";
      });
    })
  );
  items.forEach((i) => {
    i.entity_names = FLASH_CATEGORIES.map((c) => (i.entities[c.value] && i.entities[c.value].name) || "").filter(Boolean);
  });
  return { items };
}

/* ---------------- ÉCRITURE ---------------- */

const readable = (error, action = "Modification") => (/row-level security|permission denied/i.test(error.message || "") ? `${action} refusée : ton compte n'a pas les droits nécessaires.` : error.message);

const isHttps = (value) => {
  try {
    return new URL(String(value).trim()).protocol === "https:";
  } catch {
    return false;
  }
};

// Contrôle des champs du formulaire avant l'envoi (la base refait les mêmes contrôles) : un message en français ou null. `publish_at` est déjà une date ISO (ou vide).
export function validateFlash(f) {
  const categories = Array.isArray(f.categories) ? f.categories : [];
  if (categories.length === 0) return "Choisis au moins une catégorie.";
  if (categories.length > FLASH_CATEGORIES.length || new Set(categories).size !== categories.length || categories.some((c) => !FLASH_CATEGORY[c])) return "Les catégories choisies ne sont pas valides.";
  const title = String(f.title || "").trim();
  if (!title) return "Le titre est obligatoire.";
  if (title.length > FLASH_TITLE_MAX) return `Le titre ne peut pas dépasser ${FLASH_TITLE_MAX} caractères.`;
  const body = String(f.body || "").trim();
  if (!body) return "Le texte est obligatoire.";
  if (body.length > FLASH_BODY_MAX) return `Le texte ne peut pas dépasser ${FLASH_BODY_MAX} caractères.`;
  if (f.status === "published" && !f.publish_at) return "Choisis le jour et l'heure de publication.";
  if (String(f.image_url || "").trim() && !isHttps(f.image_url)) return "L'adresse de l'image doit commencer par https://";
  const link = String(f.link_url || "").trim();
  if (link && !(isHttps(link) && !/\s/.test(link))) return "Le lien doit commencer par https:// et ne pas contenir d'espace.";
  if (link.length > FLASH_LINK_MAX) return `Le lien ne peut pas dépasser ${FLASH_LINK_MAX} caractères.`;
  // Le lieu : la commune ou rien (un code postal seul ne suffit pas), et son rayon.
  const city = String(f.place_city || "").trim();
  if (!city) return String(f.place_postal_code || "").trim() ? "Choisis la commune du lieu, ou efface le code postal." : null;
  if (city.length > FLASH_PLACE_MAX) return `La commune ne peut pas dépasser ${FLASH_PLACE_MAX} caractères.`;
  if (!/^\d+$/.test(String(f.place_radius || "").trim()) || Number(f.place_radius) < 1 || Number(f.place_radius) > FLASH_RADIUS_MAX) return `Le rayon doit être un nombre entier de 1 à ${FLASH_RADIUS_MAX} km.`;
  return null;
}

// La position déjà enregistrée d'une anecdote, tant que la commune n'a pas changé : { lat, lng } ou null (le rayon ne change pas la position).
export function knownFlashPosition(item, city) {
  if (!item || item.place_lat == null || item.place_lng == null) return null;
  return String(item.place_name || "").trim().toLowerCase() === String(city || "").trim().toLowerCase() ? { lat: item.place_lat, lng: item.place_lng } : null;
}

const trimOrNull = (value) => (value && String(value).trim() ? String(value).trim() : null);

// Le lieu écrit dans la base : les quatre colonnes ensemble (commune, centre, rayon) ou toutes vides (pour tout le monde). `f.place` = { city, lat, lng, radius_km } déjà positionné, ou null.
const placeColumns = (place) =>
  place
    ? { place_name: place.city.trim(), place_lat: place.lat, place_lng: place.lng, radius_km: Number(place.radius_km) }
    : { place_name: null, place_lat: null, place_lng: null, radius_km: null };

// Ce qui est écrit dans la base. Les catégories sont rangées dans l'ordre Produit, Marque, Producteur ; la fiche d'une catégorie décochée n'est jamais gardée.
// `category` et `entity_id` (anciennes colonnes) reçoivent la première catégorie et sa fiche, pour l'app déjà en ligne.
const clean = (f) => {
  const categories = FLASH_CATEGORIES.map((c) => c.value).filter((v) => f.categories.includes(v));
  const idOf = (c) => (categories.includes(c.value) ? trimOrNull(f[c.idField]) : null);
  const first = FLASH_CATEGORY[categories[0]];
  return {
    categories,
    product_id: idOf(FLASH_CATEGORY.product),
    brand_id: idOf(FLASH_CATEGORY.brand),
    producer_id: idOf(FLASH_CATEGORY.producer),
    link_url: trimOrNull(f.link_url),
    ...placeColumns(f.place),
    category: first.value,
    entity_id: idOf(first),
    title: f.title.trim(),
    body: f.body.trim(),
    image_url: trimOrNull(f.image_url),
    status: f.status === "published" ? "published" : "draft",
    // Un brouillon sans date prend le moment de l'enregistrement : la colonne est obligatoire.
    publish_at: f.publish_at || new Date().toISOString(),
    send_push: f.send_push !== false,
  };
};

// Création (id vide ; `createdBy` = compte qui encode) ou modification : { item } ou { error }. `updated_at` est renseigné ici (aucun déclencheur côté base).
// Modifier une anecdote dont le Push est déjà parti (`push_sent_at`) ne le renvoie jamais.
// Un lieu sans position connue (`place.lat` vide) est placé ici, après les contrôles : { error } si Geoapify ne trouve pas la commune, sans rien enregistrer.
export async function saveFlash(id, fields, createdBy = null) {
  const invalid = validateFlash(fields);
  if (invalid) return { error: invalid };
  let place = String(fields.place_city || "").trim()
    ? { city: fields.place_city, radius_km: fields.place_radius, lat: fields.place_lat == null ? null : fields.place_lat, lng: fields.place_lng == null ? null : fields.place_lng }
    : null;
  if (place && (place.lat == null || place.lng == null)) {
    const position = await geocodeEventPlace({ street: "", city: place.city });
    if (position.error) return { error: position.error };
    place = { ...place, ...position };
  }
  const payload = { ...clean({ ...fields, place }), updated_at: new Date().toISOString() };
  const query = id ? supabase.from("flash_infos").update(payload).eq("id", id) : supabase.from("flash_infos").insert({ ...payload, created_by: createdBy });
  const { data, error } = await query.select("*").single();
  if (error) {
    console.error("saveFlash:", error);
    // Une modification refusée par la règle d'accès ne renvoie aucune ligne : `.single()` répond alors PGRST116.
    if (error.code === "PGRST116") return { error: "Modification refusée (droits insuffisants ou anecdote introuvable)." };
    return { error: readable(error) };
  }
  return { item: data };
}

// Suppression définitive : { ok: true } ou { error }.
export async function deleteFlash(id) {
  const { data, error } = await supabase.from("flash_infos").delete().eq("id", id).select("id");
  if (error) {
    console.error("deleteFlash:", error);
    return { error: readable(error, "Suppression") };
  }
  // Une suppression refusée par la règle d'accès ne renvoie aucune ligne et aucune erreur.
  if (!data || data.length === 0) return { error: "Suppression refusée (droits insuffisants ou anecdote déjà supprimée)." };
  return { ok: true };
}

/* ---------------- HEURE DE PUBLICATION (heure de Belgique) ---------------- */

// Le jour et l'heure de publication choisis (« AAAA-MM-JJ » et « HH:MM », heure de Belgique) → date ISO ; null tant qu'ils ne sont pas complets.
export function publishAtFromInputs(day, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "") || !/^\d{2}:\d{2}$/.test(time || "")) return null;
  return fromBrusselsInput(`${day}T${time}`);
}

// Une date ISO → { day, time } en heure de Belgique, pour les champs du formulaire.
export function inputsFromPublishAt(iso) {
  const value = toBrusselsInput(iso);
  return { day: value.slice(0, 10), time: value.slice(11, 16) };
}

/* ---------------- IMAGE (colonne `image_url`, dossier `flash-images`, SQL 2) ---------------- */

export const FLASH_IMAGE_BUCKET = "flash-images";
const FLASH_IMAGE_MAX_BYTES = 153600; // 150 Ko, le même plafond que le dossier
const FLASH_IMAGE_MAX_SIDE = 1200;
const FLASH_IMAGE_QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35];
const FLASH_IMAGE_SHRINKS = [1, 0.8, 0.65, 0.5];

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Réduit l'image choisie (proportions gardées, 1200 px au plus sur le grand côté) et l'écrit en WebP (JPEG si le navigateur ne sait pas), assez compressée pour tenir dans 150 Ko.
// Une image simple tient presque toujours dès la première taille ; sinon on la réduit encore. { blob, type } ou null.
async function compressFlashImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, FLASH_IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  for (const shrink of FLASH_IMAGE_SHRINKS) {
    const w = Math.max(1, Math.round(bitmap.width * scale * shrink));
    const h = Math.max(1, Math.round(bitmap.height * scale * shrink));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    for (const quality of FLASH_IMAGE_QUALITIES) {
      let blob = await toBlob(canvas, "image/webp", quality);
      if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
      if (blob && blob.size <= FLASH_IMAGE_MAX_BYTES && (blob.type === "image/webp" || blob.type === "image/jpeg")) return { blob, type: blob.type };
    }
  }
  return null;
}

// Réduit et envoie une image : { url } ou { error } (message en français, lignes séparées par « \n »).
export async function uploadFlashImage(file) {
  let packed = null;
  try {
    packed = await compressFlashImage(file);
  } catch {
    return { error: "Ce fichier ne se lit pas comme une image." };
  }
  if (!packed) return { error: "L'image est trop lourde, même réduite.\nChoisis-en une plus simple." };
  const path = `${crypto.randomUUID()}.${packed.type === "image/webp" ? "webp" : "jpg"}`;
  const { error } = await supabase.storage.from(FLASH_IMAGE_BUCKET).upload(path, packed.blob, { contentType: packed.type, cacheControl: "31536000", upsert: false });
  if (error) {
    console.error("uploadFlashImage:", error);
    return { error: /row-level security|not authorized|unauthorized/i.test(error.message || "") ? "Envoi refusé : ton compte n'a pas les droits nécessaires." : `L'image n'a pas pu être envoyée.\n${error.message}` };
  }
  return { url: supabase.storage.from(FLASH_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl };
}

// Chemin dans le dossier d'une adresse d'image, ou null si l'image n'est pas dans notre dossier.
function flashImagePath(url) {
  if (typeof url !== "string") return null;
  const prefix = supabase.storage.from(FLASH_IMAGE_BUCKET).getPublicUrl("x").data.publicUrl.slice(0, -1);
  return url.startsWith(prefix) && url.length > prefix.length ? decodeURIComponent(url.slice(prefix.length)) : null;
}

// Retire du dossier l'image d'une adresse, si elle y est et qu'aucune anecdote ne s'en sert encore. Ne bloque jamais : au pire, une image reste.
export async function removeFlashImage(url) {
  try {
    const path = flashImagePath(url);
    if (!path) return;
    const { count, error: countError } = await supabase.from("flash_infos").select("id", { count: "exact", head: true }).eq("image_url", url);
    if (countError || count > 0) return;
    const { error } = await supabase.storage.from(FLASH_IMAGE_BUCKET).remove([path]);
    if (error) console.error("removeFlashImage:", error);
  } catch (e) {
    console.error("removeFlashImage:", e);
  }
}
