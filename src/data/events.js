import { supabase } from "../supabaseClient.js";
import { normalizeSearchText } from "../utils.js";
import { COUNTRY_ISO_CODES } from "../constants.js";
import { geocodeAddress } from "./sharedDirectories.js";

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
// « 18H00 » : l'heure de Belgique avec un H majuscule (« À partir de 18H00 »).
export const formatEventHourH = (iso) => formatEventTime(iso).replace(":", "H");

/* ---------------- ÉVÉNEMENTS SANS HEURES (colonne `time_mode`, SQL 5) ----------------
   « hours » : avec des heures (début et fin saisis). Sans heures, on ne saisit que des jours et la gestion calcule `starts_at` et `ends_at` (heure de Belgique) :
   « day » (toute la journée) : minuit → minuit ; « evening » (toute la soirée) : 18 h → 6 h ; « day_evening » (journée + soirée) : minuit → 6 h ;
   la fin tombe toujours le lendemain du DERNIER jour (la soirée déborde sur la nuit). Un seul jour : la fin se laisse vide. */

export const TIME_MODES = [
  { value: "day", label: "Toute la journée" },
  { value: "evening", label: "Toute la soirée" },
  { value: "day_evening", label: "Journée + soirée" },
];
export const timeModeLabel = (mode) => (TIME_MODES.find((m) => m.value === mode) || {}).label || "";
export const eventHasHours = (event) => !event.time_mode || event.time_mode === "hours";

const DAY_MODE_TIMES = { day: { start: "00:00", end: "00:00" }, evening: { start: "18:00", end: "06:00" }, day_evening: { start: "00:00", end: "06:00" } };
const isDayInput = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "");

// Le jour qui suit « AAAA-MM-JJ » (calcul sur le calendrier, sans heure : pas de souci de changement d'heure).
export function nextDayInput(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// Un jour « AAAA-MM-JJ » (champ « date ») → une date ISO à midi de Belgique, pour l'afficher avec les mêmes fonctions que les autres dates.
export const dayInputToIso = (day) => fromBrusselsInput(`${day}T12:00`);

// Premier et dernier jour saisis → { starts_at, ends_at } (ISO) ; { error } si le dernier jour précède le premier ; null si le premier jour manque.
export function timesFromDays(timeMode, firstDay, lastDay) {
  if (!DAY_MODE_TIMES[timeMode] || !isDayInput(firstDay)) return null;
  const last = isDayInput(lastDay) ? lastDay : firstDay;
  if (last < firstDay) return { error: "La date de fin ne peut pas précéder le début." };
  const t = DAY_MODE_TIMES[timeMode];
  return { starts_at: fromBrusselsInput(`${firstDay}T${t.start}`), ends_at: fromBrusselsInput(`${nextDayInput(last)}T${t.end}`) };
}

// Les jours d'un événement sans heures, comme le formulaire les montre : { first, last } (« last » vide quand l'événement tient en un jour).
// La fin tombe le lendemain à minuit ou à 6 h : 7 heures plus tôt, on est bien le dernier jour, changement d'heure compris.
export function daysFromEvent(event) {
  const first = toBrusselsInput(event.starts_at).slice(0, 10);
  const last = event.ends_at ? toBrusselsInput(new Date(new Date(event.ends_at).getTime() - 7 * 60 * 60 * 1000).toISOString()).slice(0, 10) : first;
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
  if (!f.starts_at) return "Le début est obligatoire.";
  if (f.ends_at && new Date(f.ends_at) <= new Date(f.starts_at)) return "La fin doit être postérieure au début.";
  if (f.time_mode && f.time_mode !== "hours" && !f.ends_at) return "La fin est obligatoire quand il n'y a pas d'heures.";
  if (String(f.link_url || "").trim() && !isHttps(f.link_url)) return "Le lien doit commencer par https://";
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

const clean = (f) => ({
  ...placeColumns(f),
  title: f.title.trim(),
  description: trimOrNull(f.description),
  categories: [...new Set(f.categories)],
  starts_at: f.starts_at,
  ends_at: f.ends_at || null,
  time_mode: TIME_MODES.some((m) => m.value === f.time_mode) ? f.time_mode : "hours",
  link_url: trimOrNull(f.link_url),
  status: f.status === "hidden" ? "hidden" : "published",
});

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
