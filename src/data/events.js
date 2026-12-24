import { supabase } from "../supabaseClient.js";
import { normalizeSearchText } from "../utils.js";
import { COUNTRY_ISO_CODES } from "../constants.js";
import { geocodeAddress, resizeImageTo } from "./sharedDirectories.js";

/* ---------------- ÉVÉNEMENTS (BIBACAL) ----------------
   Table `events_directory` (voir docs/DATABASE.md de bibamus-web, « BibaCal ») : un événement festif (concert, soirée DJ…) dans un lieu de la base `public_venues`
   OU à « un autre endroit » (SQL 6) : `venue_id` vide et colonnes `place_*` (nom ou lieu-dit facultatif, rue et numéro facultatifs, code postal facultatif, commune obligatoire,
   position `place_lat` / `place_lng` calculée à l'enregistrement : adresse exacte si elle est donnée, sinon centre de la commune). Jamais les deux à la fois (contrainte de la base).
   Lecture et écriture : rôles editor, super_editor, moderator, admin et super_admin (règles `events_select`, `events_staff_insert/update/delete`).
   L'app publique ne lit jamais cette table directement : elle passe par la fonction `get_nearby_events`, qui ne renvoie que les événements « published »
   des lieux visibles dans l'app et ayant une position sur la carte, encore à venir ou en cours.
   Les heures s'encodent et s'affichent en heure de Belgique (comme dans l'app), quel que soit le fuseau de l'ordinateur. */

// Les catégories d'un événement (colonne `categories`, plusieurs, dans l'ordre choisi à l'encodage : la première est la principale) viennent de la liste modifiable
// « event_category » (voir EVENT_CATEGORY_LIST dans customLists.js) : ajout, renommage, suppression et ordre se font depuis le formulaire.
// Le texte d'un événement dans la liste : « Souper + Concert + Soirée DJ » (`labelOf` : le nom d'un code, voir itemLabelResolver) ; vide s'il n'a aucune catégorie.
export const eventCategoriesText = (event, labelOf) => (Array.isArray(event.categories) ? event.categories : []).map(labelOf).join(" + ");

// Statuts d'un lieu que `get_nearby_events` laisse passer : un événement dans un lieu d'un autre statut n'apparaît pas dans BibaCal.
const VISIBLE_VENUE_STATUSES = ["to_process", "to_fix", "complete"];

// Même règle que l'app : un événement reste en ligne jusqu'à sa fin, ou 6 h après son début quand il n'a pas de fin.
const NO_END_GRACE_MS = 6 * 60 * 60 * 1000;

export const EVENT_STATUSES = {
  live: { label: "En cours", color: "#39FF66" },
  upcoming: { label: "À venir", color: "#00C8FF" },
  over: { label: "Terminé", color: "#8792A6" },
  hidden: { label: "Masqué", color: "#FFB020" },
};

export const eventEndMs = (event) => (event.ends_at ? new Date(event.ends_at).getTime() : new Date(event.starts_at).getTime() + NO_END_GRACE_MS);

// Statut calculé : ce que verront les utilisateurs maintenant. « Masqué » prime sur les dates.
export function eventStatus(event, now = new Date()) {
  if (event.status === "hidden") return "hidden";
  if (eventEndMs(event) <= now.getTime()) return "over";
  if (new Date(event.starts_at) > now) return "upcoming";
  return "live";
}

// Ce qui empêche un événement publié d'apparaître dans BibaCal à cause de son lieu : un message en français, ou null.
export function venueProblem(venue) {
  if (!venue) return "Lieu introuvable.";
  if (!VISIBLE_VENUE_STATUSES.includes(venue.status)) return "Ce lieu n'est pas visible dans l'app : l'événement n'apparaîtra pas dans BibaCal.";
  if (venue.lat == null || venue.lng == null) return "Ce lieu n'a pas de position sur la carte : l'événement n'apparaîtra pas dans BibaCal.";
  return null;
}

// Le lieu d'un événement tel que la liste l'affiche : { name, city } (le nom d'un lieu de BibAtlas, ou le nom / lieu-dit de l'autre endroit, sinon sa commune seule).
// `isPlace` : l'événement est à un autre endroit (aucun lieu de BibAtlas).
export function eventPlaceLines(event) {
  if (event.venue_id) return { isPlace: false, name: event.venue ? event.venue.name : "", city: event.venue ? event.venue.city || "" : "" };
  const name = String(event.place_name || "").trim();
  const city = String(event.place_city || "").trim();
  return { isPlace: true, name: name || city, city: name ? city : "" };
}

/* ---------------- HEURE DE BELGIQUE ---------------- */

const TIME_ZONE = "Europe/Brussels";
const zoneParts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

function partsOf(date) {
  const p = {};
  zoneParts.formatToParts(date).forEach((x) => {
    p[x.type] = x.value;
  });
  return p;
}

// Décalage (en ms) de l'heure de Belgique par rapport à UTC à cet instant (3 600 000 l'hiver, 7 200 000 l'été).
function zoneOffsetMs(date) {
  const p = partsOf(date);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// ISO (base) → valeur d'un champ « datetime-local » en heure de Belgique (« 2026-12-24T21:00 »).
export function toBrusselsInput(iso) {
  if (!iso) return "";
  const p = partsOf(new Date(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Valeur d'un champ « datetime-local » lue comme une heure de Belgique → ISO (base) ; null si vide ou illisible.
export function fromBrusselsInput(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || "");
  if (!m) return null;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  let ts = wall - zoneOffsetMs(new Date(wall));
  const again = zoneOffsetMs(new Date(ts)); // autour du passage heure d'été / heure d'hiver, le premier décalage peut être le mauvais
  if (wall - again !== ts) ts = wall - again;
  return new Date(ts).toISOString();
}

const dayFormat = new Intl.DateTimeFormat("fr-BE", { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("fr-BE", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const shortDayFormat = new Intl.DateTimeFormat("fr-BE", { timeZone: TIME_ZONE, day: "numeric", month: "short" });
const weekdayFormat = new Intl.DateTimeFormat("fr-BE", { timeZone: TIME_ZONE, weekday: "long" });
const numericDayFormat = new Intl.DateTimeFormat("fr-BE", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric" });

export const formatEventDay = (iso) => dayFormat.format(new Date(iso));
export const formatEventShortDay = (iso) => shortDayFormat.format(new Date(iso));
// Jour (heure de Belgique) d'une date ISO, « 2026-12-24 » : sert à savoir si deux dates tombent le même jour.
export const eventDayKey = (iso) => toBrusselsInput(iso).slice(0, 10);
export const formatEventTime = (iso) => timeFormat.format(new Date(iso));
// « 26/12/2026 » (jour/mois/année, heure de Belgique).
export const formatEventNumericDay = (iso) => numericDayFormat.format(new Date(iso));
// « 26/12/2026 - Samedi » : la date en chiffres, un tiret, puis le jour de la semaine en entier (majuscule), comme la colonne « Date(s) » de la liste.
export function formatEventDateLine(iso) {
  const weekday = weekdayFormat.format(new Date(iso));
  return `${numericDayFormat.format(new Date(iso))} - ${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`;
}

/* ---------------- HEURE DE DÉBUT ET DE FIN (colonne `time_mode`, SQL 5) ----------------
   Le formulaire demande le début (jour + heure, tapés) et, facultatifs, le jour et l'heure de fin (heures écrites « 21:00 » partout, décidé par Mehdi le 2026-12-22).
   Avec une heure de fin : `time_mode` « hours », `starts_at` et `ends_at` tels que saisis (« De 21:00 à 23:30 » dans l'app).
   Sans heure de fin : « À partir de 18:00 » dans l'app (suivi de « jusqu'au 16 févr. » sur plusieurs jours). `time_mode` « day_evening » (aucun nouveau SQL) ; `starts_at` est le début
   tapé et `ends_at` tombe le lendemain du DERNIER jour à 6 h (heure de Belgique) : l'événement reste affiché jusqu'à 6 h du matin. Un seul jour : le dernier jour est le jour du début.
   Sans heure (interrupteur « Sans heure », 2026-12-23) : `time_mode` « day », minuit du premier jour → minuit qui suit le dernier jour ; « Toute la journée » dans la liste de l'app, aucune heure sur la fiche.
   L'ancienne valeur « evening » (18 h → 6 h) se lit encore ; elle est réécrite en « day_evening » à la prochaine modification. */

const TIME_MODE_VALUES = ["hours", "day", "evening", "day_evening"];
// Un événement avec une heure de fin saisie (« De 21:00 à 23:30 ») ; sinon « À partir de … ».
export const eventHasEndHour = (event) => (!event.time_mode || event.time_mode === "hours") && !!event.ends_at;

const isDayInput = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "");
const isTimeInput = (value) => /^\d{2}:\d{2}$/.test(value || "");
const NO_END_HOUR = "06:00";

// Le jour qui suit « AAAA-MM-JJ » (calcul sur le calendrier, sans heure : pas de souci de changement d'heure).
export function nextDayInput(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// Un jour « AAAA-MM-JJ » plus `n` jours (`n` peut être nul).
export function addDaysInput(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// Le nombre de jours entre deux jours « AAAA-MM-JJ » (0 si l'un des deux manque ou si le second précède le premier).
export function daysBetweenInputs(from, to) {
  if (!isDayInput(from) || !isDayInput(to)) return 0;
  const a = from.split("-").map(Number);
  const b = to.split("-").map(Number);
  return Math.max(0, Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000));
}

// Répétition chaque semaine (décidé par Mehdi le 2026-12-24) : au plus 52 dates (un an), une ligne par date.
export const EVENT_REPEAT_MAX = 52;

// Les jours d'une répétition chaque semaine : du jour de début au jour « jusqu'au » compris, de 7 en 7 jours (le même jour de la semaine).
// { days } (vide tant que le jour de début n'est pas complet) ou { error } : pas de dernier jour, moins d'une semaine après le début, ou plus de 52 dates.
export function weeklyDays(startDay, untilDay) {
  if (!isDayInput(startDay)) return { days: [] };
  if (!isDayInput(untilDay)) return { error: "Choisis le dernier jour de la répétition." };
  if (untilDay < addDaysInput(startDay, 7)) return { error: "Le dernier jour doit tomber au moins une semaine après le début." };
  const total = Math.floor(daysBetweenInputs(startDay, untilDay) / 7) + 1;
  if (total > EVENT_REPEAT_MAX) return { error: `${EVENT_REPEAT_MAX} dates au plus (un an) : choisis un dernier jour plus proche.` };
  return { days: Array.from({ length: total }, (_, i) => addDaysInput(startDay, 7 * i)) };
}

// Un jour « AAAA-MM-JJ » (champ « date ») → une date ISO à midi de Belgique, pour l'afficher avec les mêmes fonctions que les autres dates.
export const dayInputToIso = (day) => fromBrusselsInput(`${day}T12:00`);

// Les quatre champs du formulaire (jour et heure de début, jour et heure de fin facultatifs) → { time_mode, starts_at, ends_at } (ISO) ;
// { error } si la fin ne suit pas le début ; null si le jour ou l'heure de début manque.
// Un jour de fin vide veut dire le même jour que le début ; avec une heure de fin, la fin doit tomber après le début (un événement de nuit : choisir le lendemain).
// `noHours` (l'interrupteur « Sans heure », décidé par Mehdi le 2026-12-23 : par défaut il faut choisir une heure, mais celui qui encode peut décider qu'il n'y en a pas) : seuls les jours comptent,
// `time_mode` « day », `starts_at` = minuit du premier jour, `ends_at` = minuit qui suit le DERNIER jour (l'événement reste affiché jusqu'à la fin du dernier jour) ; la base exige une fin sans heures.
export function timesFromInputs({ startDay, startTime, endDay, endTime, noHours = false }) {
  if (noHours) {
    if (!isDayInput(startDay)) return null;
    const last = isDayInput(endDay) ? endDay : startDay;
    if (last < startDay) return { error: "La date de fin ne peut pas précéder le début." };
    return { time_mode: "day", starts_at: fromBrusselsInput(`${startDay}T00:00`), ends_at: fromBrusselsInput(`${nextDayInput(last)}T00:00`) };
  }
  if (!isDayInput(startDay) || !isTimeInput(startTime)) return null;
  const starts_at = fromBrusselsInput(`${startDay}T${startTime}`);
  if (!starts_at) return null;
  if (isTimeInput(endTime)) {
    const ends_at = fromBrusselsInput(`${isDayInput(endDay) ? endDay : startDay}T${endTime}`);
    if (!ends_at || new Date(ends_at) <= new Date(starts_at)) return { error: "La fin doit être postérieure au début." };
    return { time_mode: "hours", starts_at, ends_at };
  }
  const last = isDayInput(endDay) ? endDay : startDay;
  if (last < startDay) return { error: "La date de fin ne peut pas précéder le début." };
  return { time_mode: "day_evening", starts_at, ends_at: fromBrusselsInput(`${nextDayInput(last)}T${NO_END_HOUR}`) };
}

// Le dernier jour d'un événement sans heure de fin : { first, last } en « AAAA-MM-JJ » (« last » vide quand l'événement tient en un jour).
// La fin tombe le lendemain à minuit ou à 6 h : 12 heures plus tôt, on est bien le dernier jour, changement d'heure compris (7 heures se trompaient le 30 octobre 2027).
export function daysFromEvent(event) {
  const first = toBrusselsInput(event.starts_at).slice(0, 10);
  const last = event.ends_at ? toBrusselsInput(new Date(new Date(event.ends_at).getTime() - 12 * 60 * 60 * 1000).toISOString()).slice(0, 10) : first;
  return { first, last: last === first ? "" : last };
}

/* ---------------- LECTURE ET ÉCRITURE ---------------- */

const VENUE_COLUMNS = "id, name, city, address, status, lat, lng";
const EVENT_SELECT = `*, venue:public_venues(${VENUE_COLUMNS})`;

// Tous les événements, avec leur lieu : { events } ou { error }. Le tri se fait dans l'écran.
export async function loadEvents() {
  const { data, error } = await supabase.from("events_directory").select(EVENT_SELECT).order("starts_at", { ascending: false });
  if (error) {
    console.error("loadEvents:", error);
    return { error: error.message };
  }
  return { events: data || [] };
}

// Le nombre de participants de chaque événement (SQL 9, fonction réservée au personnel ; la table des participations reste fermée) :
// { counts: { [id de l'événement]: { going (niveau 2 : « On Fire ! » ; avant le SQL 11 : niveaux 2 et 3), maybe (niveau 1 : « Rappel » ; avant le SQL 11 : « peut-être ») } } } ou { error } (par exemple tant que le script n'est pas lancé : la colonne montre alors un tiret).
export async function loadEventParticipationCounts() {
  const { data, error } = await supabase.rpc("get_event_participation_counts");
  if (error) {
    console.error("loadEventParticipationCounts:", error);
    return { error: error.message };
  }
  return { counts: Object.fromEntries((data || []).map((r) => [r.event_id, { going: r.going_count || 0, maybe: r.maybe_count || 0 }])) };
}

// Recherche d'un lieu par son nom (ou sa commune), pour le choisir dans le formulaire : { venues } ou { error }. 12 résultats au plus.
export async function searchVenuesForEvent(text) {
  const q = normalizeSearchText(String(text || "").trim());
  if (q.length < 2) return { venues: [] };
  const { data, error } = await supabase.from("public_venues").select(VENUE_COLUMNS).ilike("search_text", `%${q}%`).order("name").limit(12);
  if (error) {
    console.error("searchVenuesForEvent:", error);
    return { error: error.message };
  }
  return { venues: data || [] };
}

// Message d'erreur de la base en français quand c'est un refus d'accès ; sinon le message tel quel.
const readable = (error, action = "Modification") => (/row-level security|permission denied/i.test(error.message || "") ? `${action} refusée : ton compte n'a pas les droits nécessaires.` : error.message);

const isHttps = (value) => {
  try {
    return new URL(String(value).trim()).protocol === "https:";
  } catch {
    return false;
  }
};

// Contrôle des champs du formulaire avant l'envoi (la base refait les mêmes contrôles) : renvoie un message en français ou null.
// `starts_at` et `ends_at` sont déjà des dates ISO (ou vides).
export function validateEvent(f) {
  if (!String(f.title || "").trim()) return "Le titre est obligatoire.";
  if (!Array.isArray(f.categories) || f.categories.length === 0) return "Choisis au moins une catégorie.";
  if (!f.venue_id) {
    if (!f.place) return "Choisis un lieu.";
    if (!String(f.place.city || "").trim()) return "Indique la commune.";
  }
  if (!f.starts_at) return f.time_mode === "day" ? "Le jour de début est obligatoire." : "Le jour et l'heure de début sont obligatoires.";
  if (f.ends_at && new Date(f.ends_at) <= new Date(f.starts_at)) return "La fin doit être postérieure au début.";
  if (f.time_mode && f.time_mode !== "hours" && !f.ends_at) return "Le dernier jour est obligatoire sans heure de fin.";
  if (f.organizer_mode === "other") {
    const organizer = String(f.organizer || "").trim();
    if (!organizer) return "Indique le nom de l'organisateur, ou choisis « Le lieu ».";
    if (organizer.length > 100) return "Le nom de l'organisateur ne peut pas dépasser 100 caractères.";
  }
  if (String(f.link_url || "").trim() && !isHttps(f.link_url)) return "Le lien doit commencer par https://";
  if (String(f.image_url || "").trim() && !isHttps(f.image_url)) return "L'adresse de l'image doit commencer par https://";
  return null;
}

const trimOrNull = (value) => (value && String(value).trim() ? String(value).trim() : null);

// Les sept colonnes de l'autre endroit, toutes vides : un événement dans un lieu de BibAtlas n'en a aucune (la base l'exige).
const NO_PLACE = { place_name: null, place_street: null, place_street_number: null, place_postal_code: null, place_city: null, place_lat: null, place_lng: null };

// Le lieu de l'événement dans la base : soit un lieu de BibAtlas (`venue_id`, aucune colonne `place_*`), soit un autre endroit (`venue_id` vide).
// Un numéro sans rue n'a pas de sens : il n'est pas gardé.
const placeColumns = (f) => {
  if (f.venue_id) return { venue_id: f.venue_id, ...NO_PLACE };
  const p = f.place;
  const street = trimOrNull(p.street);
  return {
    venue_id: null,
    place_name: trimOrNull(p.name),
    place_street: street,
    place_street_number: street ? trimOrNull(p.street_number) : null,
    place_postal_code: trimOrNull(p.postal_code),
    place_city: String(p.city).trim(),
    place_lat: p.lat,
    place_lng: p.lng,
  };
};

// L'organisateur : vide = le lieu (on ne recopie pas son nom). La colonne n'est envoyée que si elle a une valeur ou si la base la connaît déjà (SQL 17) : avant le script, rien ne change.
const organizerColumn = (f) => {
  const organizer = f.organizer_mode === "other" ? trimOrNull(f.organizer) : null;
  return organizer !== null || f.organizer_known ? { organizer } : {};
};

const clean = (f) => ({
  ...placeColumns(f),
  ...organizerColumn(f),
  title: f.title.trim(),
  description: trimOrNull(f.description),
  categories: [...new Set(f.categories)],
  starts_at: f.starts_at,
  ends_at: f.ends_at || null,
  time_mode: TIME_MODE_VALUES.includes(f.time_mode) ? f.time_mode : "hours",
  link_url: trimOrNull(f.link_url),
  image_url: trimOrNull(f.image_url),
  status: f.status === "hidden" ? "hidden" : "published",
});

/* ---------------- IMAGE DE L'ÉVÉNEMENT (colonne `image_url`, dossier `event-images`, SQL 7) ---------------- */

// Décidé par Mehdi le 2026-12-22 : une image facultative, au format 1200 × 400 comme les couvertures et les annonces (bandeau en haut de la fiche dans l'app).
// Le fichier choisi est recadré au centre en 1200 × 400 dans le navigateur, écrit en JPEG et réduit (qualité) jusqu'à tenir dans les 150 Ko du dossier, puis envoyé tout de suite
// sous un nom unique ; l'adresse publique est enregistrée avec l'événement. Pas de contrôle Google Vision : seul le personnel qui encode les événements peut écrire dans le dossier.
export const EVENT_IMAGE_BUCKET = "event-images";
const EVENT_IMAGE_MAX_BYTES = 153600;
const EVENT_IMAGE_QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35];

// Recadre, réduit et envoie une image : { url } ou { error } (message en français, lignes séparées par « \n »).
export async function uploadEventImage(file) {
  let blob = null;
  try {
    for (const quality of EVENT_IMAGE_QUALITIES) {
      blob = await resizeImageTo(file, 1200, 400, quality);
      if (blob && blob.size <= EVENT_IMAGE_MAX_BYTES) break;
    }
  } catch {
    return { error: "Ce fichier ne se lit pas comme une image." };
  }
  if (!blob) return { error: "Ce fichier ne se lit pas comme une image." };
  if (blob.size > EVENT_IMAGE_MAX_BYTES) return { error: "L'image est trop lourde, même réduite.\nChoisis-en une plus simple." };
  const path = `${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(EVENT_IMAGE_BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) {
    console.error("uploadEventImage:", error);
    return { error: /row-level security|not authorized|unauthorized/i.test(error.message || "") ? "Envoi refusé : ton compte n'a pas les droits nécessaires." : `L'image n'a pas pu être envoyée.\n${error.message}` };
  }
  return { url: supabase.storage.from(EVENT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl };
}

// Chemin dans le dossier d'une adresse d'image, ou null si l'image n'est pas dans notre dossier.
function eventImagePath(url) {
  if (typeof url !== "string") return null;
  const prefix = supabase.storage.from(EVENT_IMAGE_BUCKET).getPublicUrl("x").data.publicUrl.slice(0, -1);
  return url.startsWith(prefix) && url.length > prefix.length ? decodeURIComponent(url.slice(prefix.length)) : null;
}

// Retire du dossier l'image d'une adresse, si elle y est et qu'aucun événement ne s'en sert encore. Ne bloque jamais : au pire, une image reste.
export async function removeEventImage(url) {
  try {
    const path = eventImagePath(url);
    if (!path) return;
    const { count, error: countError } = await supabase.from("events_directory").select("id", { count: "exact", head: true }).eq("image_url", url);
    if (countError || count > 0) return;
    const { error } = await supabase.storage.from(EVENT_IMAGE_BUCKET).remove([path]);
    if (error) console.error("removeEventImage:", error);
  } catch (e) {
    console.error("removeEventImage:", e);
  }
}

/* ---------------- POSITION D'UN AUTRE ENDROIT ---------------- */

const sameText = (a, b) => String(a || "").trim() === String(b || "").trim();

// La position déjà enregistrée d'un événement à un autre endroit, tant que l'adresse (rue, numéro, code postal, commune) n'a pas changé : { lat, lng } ou null.
// Le nom ou lieu-dit ne change pas la position : le modifier ne demande pas de recalculer.
export function knownPlacePosition(event, place) {
  if (!event || event.venue_id || event.place_lat == null || event.place_lng == null) return null;
  const same = sameText(event.place_street, place.street) && sameText(event.place_postal_code, place.postal_code) && sameText(event.place_city, place.city) && (sameText(place.street, "") || sameText(event.place_street_number, place.street_number));
  return same ? { lat: event.place_lat, lng: event.place_lng } : null;
}

// Position d'un autre endroit (Belgique) : l'adresse exacte quand une rue est donnée, sinon le centre de la commune. { lat, lng } ou { error }.
export async function geocodeEventPlace(place) {
  const hasStreet = !!String(place.street || "").trim();
  const result = await geocodeAddress(
    hasStreet
      ? { streetName: place.street.trim(), streetNumber: String(place.street_number || "").trim(), postalCode: String(place.postal_code || "").trim(), city: place.city.trim(), countryIsoCode: COUNTRY_ISO_CODES.belgique }
      : { city: place.city.trim(), countryIsoCode: COUNTRY_ISO_CODES.belgique }
  );
  // Pas de réponse (fonction hors service, réseau) : ce n'est pas l'adresse qui est en cause.
  if (!result || result.error) return { error: "Impossible de calculer la position pour le moment.\nRéessaie dans un instant." };
  const lat = Number(result.lat);
  const lng = Number(result.lng);
  if (result.notFound || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { error: hasStreet ? "Adresse introuvable.\nVérifie la rue et la commune, ou laisse la rue vide pour placer l'événement au centre de la commune." : "Commune introuvable.\nVérifie son nom." };
  }
  return { lat, lng };
}

// Création (id vide ; `createdBy` = compte qui encode) ou modification : { event } ou { error }. `updated_at` est renseigné ici (aucun déclencheur côté base).
// Un autre endroit sans position connue (`place.lat` vide) est placé ici, après les contrôles : { error } si Geoapify ne le trouve pas, sans rien enregistrer.
export async function saveEvent(id, fields, createdBy = null) {
  const invalid = validateEvent(fields);
  if (invalid) return { error: invalid };
  let place = fields.venue_id ? null : fields.place;
  if (place && (place.lat == null || place.lng == null)) {
    const position = await geocodeEventPlace(place);
    if (position.error) return { error: position.error };
    place = { ...place, ...position };
  }
  const payload = { ...clean({ ...fields, place }), updated_at: new Date().toISOString() };
  const query = id ? supabase.from("events_directory").update(payload).eq("id", id) : supabase.from("events_directory").insert({ ...payload, created_by: createdBy });
  const { data, error } = await query.select(EVENT_SELECT).single();
  if (error) {
    console.error("saveEvent:", error);
    // Une modification refusée par la règle d'accès ne renvoie aucune ligne : `.single()` répond alors PGRST116.
    if (error.code === "PGRST116") return { error: "Modification refusée (droits insuffisants ou événement introuvable)." };
    return { error: readable(error) };
  }
  return { event: data };
}

// Crée plusieurs événements d'un coup (répétition chaque semaine) : `fieldsList` = les champs de chaque date (même titre, même lieu ; début et fin propres à la date).
// Une seule écriture, donc tout ou rien ; l'autre endroit n'est géocodé qu'une fois. { events } ou { error }.
export async function saveEvents(fieldsList, createdBy = null) {
  if (!fieldsList.length) return { error: "Aucune date à créer." };
  for (const fields of fieldsList) {
    const invalid = validateEvent(fields);
    if (invalid) return { error: invalid };
  }
  let place = fieldsList[0].venue_id ? null : fieldsList[0].place;
  if (place && (place.lat == null || place.lng == null)) {
    const position = await geocodeEventPlace(place);
    if (position.error) return { error: position.error };
    place = { ...place, ...position };
  }
  const updated_at = new Date().toISOString();
  const rows = fieldsList.map((fields) => ({ ...clean({ ...fields, place }), updated_at, created_by: createdBy }));
  const { data, error } = await supabase.from("events_directory").insert(rows).select(EVENT_SELECT);
  if (error) {
    console.error("saveEvents:", error);
    return { error: readable(error) };
  }
  return { events: data || [] };
}

// Bascule rapide depuis la liste (Visible dans l'app) : { event } ou { error }.
export async function setEventStatus(id, status) {
  const { data, error } = await supabase
    .from("events_directory")
    .update({ status: status === "hidden" ? "hidden" : "published", updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(EVENT_SELECT)
    .single();
  if (error) {
    console.error("setEventStatus:", error);
    if (error.code === "PGRST116") return { error: "Modification refusée (droits insuffisants ou événement introuvable)." };
    return { error: readable(error) };
  }
  return { event: data };
}

// Suppression définitive : { ok: true } ou { error }.
export async function deleteEvent(id) {
  const { data, error } = await supabase.from("events_directory").delete().eq("id", id).select("id");
  if (error) {
    console.error("deleteEvent:", error);
    return { error: readable(error, "Suppression") };
  }
  // Une suppression refusée par la règle d'accès ne renvoie aucune ligne et aucune erreur.
  if (!data || data.length === 0) return { error: "Suppression refusée (droits insuffisants ou événement déjà supprimé)." };
  return { ok: true };
}
