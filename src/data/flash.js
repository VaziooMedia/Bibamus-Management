import { supabase } from "../supabaseClient.js";
import { fromBrusselsInput, toBrusselsInput } from "./events.js";

/* ---------------- BIBAFLASH : ANECDOTES ET INFOS EN BREF ----------------
   Table `flash_infos` (voir docs/DATABASE.md de bibamus-web, « BibaFlash ») : une anecdote sur un produit, une marque ou un producteur (jamais un lieu), écrite ici et
   envoyée en Push à tout le monde au moment de sa publication. Lecture et écriture réservées aux rôles admin et super_admin (une anecdote publiée part en Push à tout le monde) ;
   l'app n'affiche que les anecdotes « published » dont l'heure de publication est passée (`publish_at <= now()`).
   Le Push (SQL 4) : la tâche `flash-sends` passe toutes les 5 minutes, prend UNE anecdote publiée, due, `send_push` vrai et pas encore envoyée (`push_sent_at` vide), la marque
   envoyée tout de suite, puis envoie « BibaFlash » + le titre à chaque personne qui a gardé le Push et la catégorie. Une anecdote en retard de plus de 3 heures est marquée sans envoi.
   L'image est facultative (SQL 2, dossier public `flash-images`) : elle garde ses proportions, 1200 px au plus sur le grand côté, WebP (ou JPEG) de 150 Ko au plus. */

export const FLASH_CATEGORIES = [
  { value: "product", label: "Produit", plural: "Produits", entityType: "drink" },
  { value: "brand", label: "Marque", plural: "Marques", entityType: "brand" },
  { value: "producer", label: "Producteur", plural: "Producteurs", entityType: "producer" },
];
export const FLASH_CATEGORY = Object.fromEntries(FLASH_CATEGORIES.map((c) => [c.value, c]));

// La table où se trouve la fiche liée d'une catégorie (le lien `entity_id` n'a pas de clé étrangère : une fiche supprimée laisse simplement l'anecdote sans lien).
const ENTITY_TABLE = { product: "drinks_directory", brand: "brands_directory", producer: "breweries_directory" };

export const FLASH_TITLE_MAX = 80;
export const FLASH_BODY_MAX = 2000;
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

// Toutes les anecdotes (le plus récent en premier), chacune avec le nom de sa fiche liée (`entity_name`, vide si pas de lien ou fiche introuvable) : { items } ou { error }.
export async function loadFlashInfos() {
  const { data, error } = await supabase.from("flash_infos").select("*").order("publish_at", { ascending: false });
  if (error) {
    console.error("loadFlashInfos:", error);
    return { error: error.message };
  }
  const items = (data || []).map((i) => ({ ...i, entity_name: "" }));
  // Un seul appel par catégorie pour retrouver les noms des fiches liées. Un échec n'empêche pas d'afficher la liste.
  await Promise.all(
    FLASH_CATEGORIES.map(async (c) => {
      const ids = [...new Set(items.filter((i) => i.category === c.value && i.entity_id).map((i) => i.entity_id))];
      if (ids.length === 0) return;
      const { data: rows, error: namesError } = await supabase.from(ENTITY_TABLE[c.value]).select("id, name").in("id", ids);
      if (namesError) {
        console.error("loadFlashInfos (noms):", namesError);
        return;
      }
      const names = Object.fromEntries((rows || []).map((r) => [r.id, r.name]));
      items.forEach((i) => {
        if (i.category === c.value && i.entity_id) i.entity_name = names[i.entity_id] || "";
      });
    })
  );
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
  if (!FLASH_CATEGORY[f.category]) return "Choisis une catégorie.";
  const title = String(f.title || "").trim();
  if (!title) return "Le titre est obligatoire.";
  if (title.length > FLASH_TITLE_MAX) return `Le titre ne peut pas dépasser ${FLASH_TITLE_MAX} caractères.`;
  const body = String(f.body || "").trim();
  if (!body) return "Le texte est obligatoire.";
  if (body.length > FLASH_BODY_MAX) return `Le texte ne peut pas dépasser ${FLASH_BODY_MAX} caractères.`;
  if (f.status === "published" && !f.publish_at) return "Choisis le jour et l'heure de publication.";
  if (String(f.image_url || "").trim() && !isHttps(f.image_url)) return "L'adresse de l'image doit commencer par https://";
  return null;
}

const trimOrNull = (value) => (value && String(value).trim() ? String(value).trim() : null);

const clean = (f) => ({
  category: f.category,
  entity_id: trimOrNull(f.entity_id),
  title: f.title.trim(),
  body: f.body.trim(),
  image_url: trimOrNull(f.image_url),
  status: f.status === "published" ? "published" : "draft",
  // Un brouillon sans date prend le moment de l'enregistrement : la colonne est obligatoire.
  publish_at: f.publish_at || new Date().toISOString(),
  send_push: f.send_push !== false,
});

// Création (id vide ; `createdBy` = compte qui encode) ou modification : { item } ou { error }. `updated_at` est renseigné ici (aucun déclencheur côté base).
// Modifier une anecdote dont le Push est déjà parti (`push_sent_at`) ne le renvoie jamais.
export async function saveFlash(id, fields, createdBy = null) {
  const invalid = validateFlash(fields);
  if (invalid) return { error: invalid };
  const payload = { ...clean(fields), updated_at: new Date().toISOString() };
  const query = id ? supabase.from("flash_infos").update(payload).eq("id", id) : supabase.from("flash_infos").insert({ ...payload, created_by: createdBy });
  const { data, error } = await query.select("*").single();
  if (error) {
    console.error("saveFlash:", error);
    // Une modification refusée par la règle d'accès ne renvoie aucune ligne : `.single()` répond alors PGRST116.
    if (error.code === "PGRST116") return { error: "Modification refusée (droits insuffisants ou anecdote introuvable)." };
    return { error: readable(error) };
  }
  return { item: { ...data, entity_name: "" } };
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
