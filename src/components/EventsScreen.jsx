import React, { useState, useEffect, useRef } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { BibaName } from "./BibaName.jsx";
import { OnOffSwitch } from "./OnOffSwitch.jsx";
import { SimpleListField } from "./SimpleListField.jsx";
import { AddressAutocomplete } from "./AddressAutocomplete.jsx";
import { DataTable } from "./DataTable.jsx";
import { AdminPhotoField } from "./AdminPhotoField.jsx";
import { DayField, TimeField } from "./DateTimeFields.jsx";
import { COUNTRY_ISO_CODES } from "../constants.js";
import { EVENT_CATEGORY_LIST, itemLabelResolver } from "../data/customLists.js";
import { loadCustomListItems } from "../data/sharedDirectories.js";
import {
  EVENT_STATUSES,
  eventCategoriesText,
  eventEndMs,
  eventStatus,
  venueProblem,
  eventPlaceLines,
  knownPlacePosition,
  toBrusselsInput,
  formatEventDay,
  formatEventShortDay,
  formatEventTime,
  formatEventDateLine,
  formatEventNumericDay,
  eventDayKey,
  eventHasEndHour,
  timesFromInputs,
  daysFromEvent,
  dayInputToIso,
  addDaysInput,
  daysBetweenInputs,
  weeklyDays,
  loadEvents,
  searchVenuesForEvent,
  saveEvent,
  saveEvents,
  setEventStatus,
  deleteEvent,
  uploadEventImage,
  removeEventImage, loadEventParticipationCounts } from "../data/events.js";

// Fonctionnalités → BibaCal (écran « Événements » de DataBase jusqu'au 2026-12-23) : les concerts et soirées DJ affichés dans BibaCal (le bouton « Cal » de l'accueil de l'app).
// Chaque événement est dans un lieu de BibAtlas OU à « un autre endroit » (un carnaval dans une ville, un marché de Noël…), jamais les deux ;
// il est dans la table `events_directory` (voir bibamus-web/docs/DATABASE.md, « BibaCal »).

const GEOAPIFY_CONFIGURED = !!(typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_GEOAPIFY_API_KEY);

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const CYAN = "#00C8FF";
const AMBER = "#FFB020";
const BG = "#0D1B2A";

const inputStyle = { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "10px 18px", fontWeight: 700, fontSize: "13px", color: BG, cursor: "pointer" };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 16px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };
const linkButton = { background: "none", border: "none", color: CYAN, fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0 };

// Début : `start_day` (« AAAA-MM-JJ ») et `start_time` (« 21:00 »), obligatoires. Fin facultative : `end_day` (vide = le même jour) et `end_time` ; sans `end_time`, l'événement n'a pas d'heure de fin (« À partir de … »).
// `organizer_mode` : « venue » (l'organisateur est le lieu : colonne `organizer` vide) ou « other » (texte libre, `organizer`, 100 caractères au plus ; SQL 17). `organizer_known` : la base connaît la colonne (la ligne lue la contient) ;
// tant que le SQL 17 n'est pas lancé, `organizer` n'est jamais envoyé, pour ne pas faire échouer l'enregistrement.
// `place_mode` : « venue » (un lieu de BibAtlas, `venue_id`) ou « place » (un autre endroit : `place_name` = nom ou lieu-dit facultatif, rue et numéro facultatifs, code postal facultatif, commune obligatoire).
const EMPTY_FORM = { title: "", categories: [], place_mode: "venue", venue_id: "", place_name: "", place_street: "", place_street_number: "", place_postal_code: "", place_city: "", organizer_mode: "venue", organizer: "", organizer_known: false, no_hours: false, end_synced: true, description: "", image_url: "", start_day: "", start_time: "", end_day: "", end_time: "", link_url: "", visible: true, repeat: false, repeat_until: "" };

function formFromEvent(e) {
  const start = toBrusselsInput(e.starts_at);
  // Une heure de fin saisie : son jour (vide quand c'est le jour du début) et son heure ; sinon seulement le dernier jour, quand il y en a plusieurs.
  const end = eventHasEndHour(e) ? toBrusselsInput(e.ends_at) : "";
  const endDay = end ? (end.slice(0, 10) === start.slice(0, 10) ? "" : end.slice(0, 10)) : daysFromEvent(e).last;
  return {
    title: e.title || "",
    categories: Array.isArray(e.categories) ? [...e.categories] : [],
    place_mode: e.venue_id ? "venue" : "place",
    venue_id: e.venue_id || "",
    place_name: e.place_name || "",
    place_street: e.place_street || "",
    place_street_number: e.place_street_number || "",
    place_postal_code: e.place_postal_code || "",
    place_city: e.place_city || "",
    organizer_mode: e.organizer ? "other" : "venue",
    organizer: e.organizer || "",
    organizer_known: "organizer" in e,
    description: e.description || "",
    image_url: e.image_url || "",
    start_day: start.slice(0, 10),
    no_hours: e.time_mode === "day",
    start_time: e.time_mode === "day" ? "" : start.slice(11, 16),
    // Le jour de fin est toujours écrit (le même jour que le début quand l'événement tient en un jour) ; `end_synced` : il suit le jour de début.
    end_day: endDay || start.slice(0, 10),
    end_synced: !endDay,
    end_time: end.slice(11, 16),
    link_url: e.link_url || "",
    visible: e.status !== "hidden",
    repeat: false,
    repeat_until: "",
  };
}

// Le formulaire d'une COPIE (décidé par Mehdi le 2026-12-23 : copier un événement, par exemple pour un rendez-vous qui revient) : tout ce que dit l'événement copié (titre, catégories, lieu, organisateur, heures,
// description, image, lien, visibilité) SAUF la date : le jour de début est vide, il faut le choisir. L'écart entre le début et le dernier jour est gardé (`span_days`) : le jour de fin suit le jour de début choisi.
// Ni les participants, ni les rappels, ni les signalements ne sont copiés (ils appartiennent à l'événement d'origine).
function formFromCopy(e) {
  const base = formFromEvent(e);
  return { ...base, start_day: "", end_day: "", end_synced: true, span_days: daysBetweenInputs(base.start_day, base.end_day) };
}

// Colonne « Date(s) » de la liste, en heure de Belgique : la date en chiffres, un tiret et le jour en entier (« 26/12/2026 - Samedi »), puis en dessous les heures, écrites « 21:00 »
// (format décidé par Mehdi le 2026-12-22) : « 21:00 → 23:30 », ou avec la date de fin quand elle n'est pas le même jour (« 22:00 → 26/12/2026 03:00 »).
// Sans heure de fin : l'heure de départ tapée (« À partir de 18:00 »), suivie de la date du dernier jour quand il y en a plusieurs (« À partir de 00:00 → 16/02/2027 »).
function whenLines(event) {
  const day = formatEventDateLine(event.starts_at);
  const start = formatEventTime(event.starts_at);
  if (event.time_mode === "day") {
    const { last } = daysFromEvent(event);
    return { day, time: last ? `Sans heure → ${formatEventNumericDay(dayInputToIso(last))}` : "Sans heure" };
  }
  if (!eventHasEndHour(event)) {
    const { last } = daysFromEvent(event);
    const from = `À partir de ${start}`;
    return { day, time: last ? `${from} → ${formatEventNumericDay(dayInputToIso(last))}` : from };
  }
  const sameDay = eventDayKey(event.ends_at) === eventDayKey(event.starts_at);
  return { day, time: sameDay ? `${start} → ${formatEventTime(event.ends_at)}` : `${start} → ${formatEventNumericDay(event.ends_at)} ${formatEventTime(event.ends_at)}` };
}

function StatusPill({ status }) {
  const s = EVENT_STATUSES[status];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 700, color: s.color, lineHeight: 1.25 }}>
      <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: s.color, display: "inline-block", flexShrink: 0 }} />
      {s.label}
    </span>
  );
}

export function Field({ label, hint, children }) {
  return (
    <div style={{ marginBottom: "16px" }}>
      <label style={{ fontSize: "12.5px", color: MUTED, marginBottom: "6px", display: "block", fontWeight: 600 }}>{label}</label>
      {children}
      {hint && <p style={{ fontSize: "11.5px", color: MUTED, margin: "5px 0 0", whiteSpace: "pre-line" }}>{hint}</p>}
    </div>
  );
}

const venueLine = (v) => [v.city, v.address].filter(Boolean).join(" · ");

// Deux choix côte à côte (même style que « Période » dans la liste).
export function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden", maxWidth: "100%", flexWrap: "wrap" }}>
      {options.map((o) => {
        const selected = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            style={{ border: "none", padding: "8px 14px", fontWeight: 700, fontSize: "12.5px", cursor: selected ? "default" : "pointer", background: selected ? GREEN : "transparent", color: selected ? BG : INK }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const PLACE_MODES = [
  { value: "venue", label: "Lieu de BibAtlas" },
  { value: "place", label: "Autre endroit" },
];

const ORGANIZER_MODES = [
  { value: "venue", label: "Le lieu" },
  { value: "other", label: "Autre" },
];

const smallLabel = { display: "block", fontSize: "12px", color: MUTED, fontWeight: 600, marginBottom: "4px" };

// Un autre endroit : nom ou lieu-dit (facultatif), code postal, commune (obligatoire), rue et numéro (facultatifs). Pays : Belgique.
// La position est calculée à l'enregistrement : l'adresse exacte quand une rue est donnée, sinon le centre de la commune.
function PlaceFields({ f, set }) {
  return (
    <div data-place-fields>
      <div style={{ marginBottom: "12px" }}>
        <label style={smallLabel}>Nom ou lieu-dit (facultatif)</label>
        <input value={f.place_name} onChange={(e) => set({ place_name: e.target.value })} style={inputStyle} aria-label="Nom ou lieu-dit" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "12px", marginBottom: "12px" }}>
        {GEOAPIFY_CONFIGURED ? (
          <AddressAutocomplete
            postalCode={f.place_postal_code}
            city={f.place_city}
            countryIsoCode={COUNTRY_ISO_CODES.belgique}
            onPostalCodeChange={(v) => set({ place_postal_code: v })}
            onCityChange={(v) => set({ place_city: v })}
            cityLabel="Commune *"
          />
        ) : (
          <>
            <div>
              <label style={smallLabel}>Code postal</label>
              <input value={f.place_postal_code} onChange={(e) => set({ place_postal_code: e.target.value })} style={inputStyle} aria-label="Code postal" />
            </div>
            <div>
              <label style={smallLabel}>Commune *</label>
              <input value={f.place_city} onChange={(e) => set({ place_city: e.target.value })} style={inputStyle} aria-label="Commune" />
            </div>
          </>
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 80px", gap: "12px" }}>
        <div>
          <label style={smallLabel}>Rue</label>
          <input value={f.place_street} onChange={(e) => set({ place_street: e.target.value })} style={inputStyle} aria-label="Rue" />
        </div>
        <div>
          <label style={smallLabel}>N°</label>
          <input value={f.place_street_number} onChange={(e) => set({ place_street_number: e.target.value })} style={inputStyle} aria-label="Numéro" />
        </div>
      </div>
    </div>
  );
}

// Choix du lieu : une recherche par nom ou commune (12 résultats au plus) ; une fois choisi, le lieu s'affiche dans une carte avec « Changer ».
function VenuePicker({ venue, onPick }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null); // null = pas de recherche en cours, [] = aucun résultat
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    const mine = ++run.current;
    if (query.trim().length < 2) {
      setResults(null);
      setError(null);
      setBusy(false);
      return undefined;
    }
    setBusy(true);
    const timer = setTimeout(async () => {
      const r = await searchVenuesForEvent(query);
      if (mine !== run.current) return;
      setBusy(false);
      if (r.error) {
        setError(r.error);
        setResults(null);
      } else {
        setError(null);
        setResults(r.venues);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  if (venue) {
    const problem = venueProblem(venue);
    return (
      <div data-venue-chosen>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", background: BG, border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 12px" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: "13.5px", fontWeight: 700, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{venue.name}</div>
            {venueLine(venue) && <div style={{ fontSize: "12px", color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{venueLine(venue)}</div>}
          </div>
          <button type="button" onClick={() => onPick(null)} style={linkButton}>
            Changer
          </button>
        </div>
        {problem && (
          <p data-venue-problem style={{ fontSize: "12px", color: AMBER, margin: "7px 0 0" }}>
            {problem}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} style={inputStyle} aria-label="Chercher un lieu" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck="false" />
      {busy && <p style={{ fontSize: "12px", color: MUTED, margin: "7px 0 0" }}>Recherche...</p>}
      {error && <p role="alert" style={{ fontSize: "12px", color: RED, margin: "7px 0 0" }}>La recherche a échoué : {error}</p>}
      {!busy && results && results.length === 0 && <p style={{ fontSize: "12px", color: MUTED, margin: "7px 0 0" }}>Aucun lieu trouvé.</p>}
      {results && results.length > 0 && (
        <div data-venue-results style={{ marginTop: "6px", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "8px", overflow: "hidden" }}>
          {results.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => onPick(v)}
              style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", borderBottom: `1px solid ${BORDER}`, padding: "9px 12px", cursor: "pointer" }}
            >
              <div style={{ fontSize: "13px", fontWeight: 700, color: INK }}>{v.name}</div>
              {venueLine(v) && <div style={{ fontSize: "12px", color: MUTED }}>{venueLine(v)}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// `event` : l'événement modifié ; `copyOf` : l'événement dont on fait une copie (un nouvel événement rempli comme lui, sans la date) ; `onCopy(event)` : ouvre la copie depuis le formulaire d'un événement.
export function EventForm({ event, copyOf = null, myUserId, onClose, onSaved, onDeleted, onCopy }) {
  const source = event || copyOf;
  const initial = event ? formFromEvent(event) : copyOf ? formFromCopy(copyOf) : EMPTY_FORM;
  const [f, setF] = useState(initial);
  // Ce que la fiche contenait à l'ouverture, pour savoir s'il y a des modifications à enregistrer. Une catégorie supprimée depuis la liste est déjà retirée de
  // l'événement en base : elle sort aussi de ce point de départ, sinon on demanderait d'enregistrer ce qui l'est déjà.
  const [baseline, setBaseline] = useState(initial);
  const [venue, setVenue] = useState(source ? source.venue : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  // Les images envoyées pendant ce formulaire et pas encore enregistrées : retirées du dossier si on les remplace, les retire ou ferme sans enregistrer.
  const sessionImages = useRef([]);
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  // Le jour de fin suit le jour de début (décidé par Mehdi le 2026-12-23) tant qu'on ne l'a pas choisi plus tard (`end_synced`) ; s'il tombe avant le nouveau début, il le rejoint.
  // Un jour de début incomplet (en cours de frappe) ne change rien.
  // Une copie d'un événement de plusieurs jours (`span_days`) garde l'écart : le jour de fin suit le jour de début choisi, tant qu'on n'a pas choisi soi-même le jour de fin.
  const setStartDay = (day) =>
    setF((prev) => {
      if (!day) return { ...prev, start_day: day };
      if (prev.span_days > 0) return { ...prev, start_day: day, end_day: addDaysInput(day, prev.span_days), end_synced: false };
      const follows = prev.end_synced || !prev.end_day || prev.end_day < day;
      return { ...prev, start_day: day, end_day: follows ? day : prev.end_day, end_synced: follows ? true : prev.end_synced };
    });
  const setEndDay = (day) => setF((prev) => ({ ...prev, end_day: day, end_synced: !day || day === prev.start_day, span_days: 0 }));
  const dirty = JSON.stringify(f) !== JSON.stringify(baseline);

  const close = () => {
    if (dirty && !confirm("Des modifications n'ont pas été enregistrées. Fermer quand même ?")) return;
    sessionImages.current.forEach((url) => removeEventImage(url));
    sessionImages.current = [];
    onClose();
  };

  // Image : l'ancienne image envoyée pendant ce formulaire (pas encore enregistrée) est retirée du dossier ; celle de l'événement enregistré n'est retirée qu'après l'enregistrement.
  const dropSessionImage = (url) => {
    if (!url || !sessionImages.current.includes(url)) return;
    sessionImages.current = sessionImages.current.filter((u) => u !== url);
    removeEventImage(url);
  };
  const uploadImage = async (file) => {
    setUploadingImage(true);
    setError(null);
    const result = await uploadEventImage(file);
    setUploadingImage(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    dropSessionImage(f.image_url);
    sessionImages.current.push(result.url);
    set({ image_url: result.url });
  };
  const clearImage = () => {
    dropSessionImage(f.image_url);
    set({ image_url: "" });
  };

  const pickVenue = (v) => {
    setVenue(v);
    set({ venue_id: v ? v.id : "" });
  };

  // Catégories : cocher / décocher, ajout (l'élément créé est coché), suppression (retiré de l'événement) et flèches (ordre PROPRE à l'événement : la première est la principale).
  const toggleCategory = (code) => setF((prev) => ({ ...prev, categories: prev.categories.includes(code) ? prev.categories.filter((c) => c !== code) : [...prev.categories, code] }));
  const addCategory = (item) => setF((prev) => ({ ...prev, categories: prev.categories.includes(item.code) ? prev.categories : [...prev.categories, item.code] }));
  const removeCategory = (code) => {
    setF((prev) => ({ ...prev, categories: prev.categories.filter((c) => c !== code) }));
    setBaseline((prev) => ({ ...prev, categories: prev.categories.filter((c) => c !== code) }));
  };

  // Les heures du formulaire → { time_mode, starts_at, ends_at } (voir `timesFromInputs`) ; null tant que le début n'est pas complet.
  const times = timesFromInputs({ startDay: f.start_day, startTime: f.start_time, endDay: f.end_day, endTime: f.end_time, noHours: f.no_hours });
  const timesError = times && times.error ? times.error : null;
  const startIso = times && !times.error ? times.starts_at : null;
  const endIso = times && !times.error ? times.ends_at : null;
  const withEndHour = times && times.time_mode === "hours";
  const lastDay = f.end_day && f.end_day > f.start_day ? f.end_day : "";
  // Répétition chaque semaine : seulement à la création (un nouvel événement ou une copie), jamais en modification.
  const repeating = !event && f.repeat;
  const repeatPlan = repeating ? weeklyDays(f.start_day, f.repeat_until) : { days: [] };
  const repeatRange = repeatPlan.days && repeatPlan.days.length > 1 ? `du ${formatEventDay(dayInputToIso(repeatPlan.days[0]))} au ${formatEventDay(dayInputToIso(repeatPlan.days[repeatPlan.days.length - 1]))}` : "";
  // Les champs de début et de fin de chaque date : le jour change, les heures et l'écart entre le début et le dernier jour restent.
  const weeklyOccurrences = (form) => {
    const span = daysBetweenInputs(form.start_day, form.end_day);
    return weeklyDays(form.start_day, form.repeat_until).days.map((day) => {
      const t = timesFromInputs({ startDay: day, startTime: form.start_time, endDay: form.end_day ? addDaysInput(day, span) : "", endTime: form.end_time, noHours: form.no_hours });
      return { starts_at: t.starts_at, ends_at: t.ends_at, time_mode: t.time_mode };
    });
  };
  // La ligne « Dans l'app » sous les champs : ce que les utilisateurs liront.
  const dateSummary = !startIso
    ? null
    : f.no_hours
      ? `${lastDay ? `du ${formatEventDay(startIso)} au ${formatEventDay(dayInputToIso(lastDay))}` : formatEventDay(startIso)}, toute la journée`
      : withEndHour
      ? `${formatEventDay(startIso)}, de ${formatEventTime(startIso)} à ${formatEventTime(endIso)}${eventDayKey(endIso) !== eventDayKey(startIso) ? ` (${formatEventShortDay(endIso)})` : ""}`
      : `${f.end_day && f.end_day > f.start_day ? `du ${formatEventDay(startIso)} au ${formatEventDay(dayInputToIso(f.end_day))}` : formatEventDay(startIso)}, à partir de ${formatEventTime(startIso)}`;

  const submit = async () => {
    if (timesError) {
      setError(timesError);
      return;
    }
    // Plusieurs dates d'un coup : on le dit avant de les créer (il n'y a pas de suppression groupée).
    if (repeating && startIso) {
      if (repeatPlan.error) {
        setError(repeatPlan.error);
        return;
      }
      if (!confirm(`Créer ${repeatPlan.days.length} événements, ${repeatRange} ?`)) return;
    }
    setSaving(true);
    setError(null);
    // Un autre endroit : la position déjà enregistrée est gardée tant que l'adresse n'a pas changé, sinon elle est recalculée à l'enregistrement.
    const place =
      f.place_mode === "place"
        ? (() => {
            const p = { name: f.place_name, street: f.place_street, street_number: f.place_street_number, postal_code: f.place_postal_code, city: f.place_city };
            return { ...p, ...(knownPlacePosition(source, p) || { lat: null, lng: null }) };
          })()
        : null;
    const base = { ...f, venue_id: f.place_mode === "venue" ? f.venue_id : "", place, status: f.visible ? "published" : "hidden" };
    const single = { ...base, starts_at: startIso, ends_at: endIso, time_mode: times ? times.time_mode : f.no_hours ? "day" : "hours" };
    // Répétition chaque semaine (nouvel événement ou copie seulement) : une date par semaine, mêmes heures, même durée en jours ; les heures se calculent date par date (21:00 reste 21:00 après un changement d'heure).
    const occurrences = repeating && startIso ? weeklyOccurrences(f) : null;
    const result = occurrences
      ? await saveEvents(occurrences.map((o) => ({ ...base, ...o })), myUserId || null)
      : await saveEvent(event ? event.id : null, single, myUserId || null);
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    // L'image de l'événement avant la modification n'est plus utilisée si elle a changé ou été retirée.
    if (event && event.image_url && event.image_url !== result.event.image_url) removeEventImage(event.image_url);
    sessionImages.current = [];
    onSaved(result.event || result.events[0]);
  };

  // Copier : la version ENREGISTRÉE de l'événement (les modifications pas encore enregistrées ne sont pas reprises : on le demande).
  const copy = () => {
    if (dirty && !confirm("Des modifications n'ont pas été enregistrées. Copier quand même la version enregistrée ?")) return;
    sessionImages.current.forEach((url) => removeEventImage(url));
    sessionImages.current = [];
    onCopy(event);
  };

  const remove = async () => {
    if (!confirm(`Supprimer définitivement "${event.title}" ?`)) return;
    setSaving(true);
    setError(null);
    const result = await deleteEvent(event.id);
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (event.image_url) removeEventImage(event.image_url);
    onDeleted(event.id);
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", maxWidth: "560px", marginBottom: "14px" }}>
        <button onClick={close} style={linkButton}>
          ← Retour aux événements
        </button>
        {event && onCopy && (
          <button data-event-copy onClick={copy} disabled={saving} style={linkButton}>
            Copier cet événement
          </button>
        )}
      </div>
      <PageTitle>{event ? "Modifier l'événement" : "Nouvel événement"}</PageTitle>
      {copyOf && (
        <p data-copy-of style={{ fontSize: "12px", color: MUTED, margin: "6px 0 0" }}>
          Copie de « {copyOf.title} » : choisis la date.
        </p>
      )}

      <div style={{ maxWidth: "560px", marginTop: "22px" }}>
        <Field label="Titre *">
          <input value={f.title} onChange={(e) => set({ title: e.target.value })} style={inputStyle} aria-label="Titre" />
        </Field>

        <Field label="Catégories *">
          <SimpleListField list={EVENT_CATEGORY_LIST} selected={f.categories} onToggle={toggleCategory} onAdded={addCategory} onDeleted={removeCategory} onSelectedReorder={(codes) => set({ categories: codes })} />
        </Field>

        <Field
          label="Lieu *"
          hint={f.place_mode === "place" ? "Sans rue, l'événement est placé au centre de la commune." : venue ? null : "Tape le nom du lieu (ou sa commune), puis choisis-le dans la liste."}
        >
          <Segmented value={f.place_mode} options={PLACE_MODES} onChange={(v) => set({ place_mode: v })} label="Type de lieu" />
          <div style={{ marginTop: "10px" }}>{f.place_mode === "place" ? <PlaceFields f={f} set={set} /> : <VenuePicker venue={venue} onPick={pickVenue} />}</div>
        </Field>

        <Field label="Organisateur">
          <Segmented value={f.organizer_mode} options={ORGANIZER_MODES} onChange={(v) => set({ organizer_mode: v })} label="Organisateur" />
          {f.organizer_mode === "other" && (
            <div style={{ marginTop: "10px" }}>
              <input value={f.organizer} onChange={(e) => set({ organizer: e.target.value })} maxLength={100} style={inputStyle} aria-label="Nom de l'organisateur" />
            </div>
          )}
        </Field>

        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 250px" }}>
            <Field label="Début *">
              <div style={{ display: "flex", gap: "8px" }}>
                <DayField value={f.start_day} onChange={setStartDay} label="Jour de début" />
                {!f.no_hours && <TimeField value={f.start_time} onChange={(v) => set({ start_time: v })} label="Heure de début" />}
              </div>
            </Field>
          </div>
          <div style={{ flex: "1 1 250px" }}>
            <Field label="Fin (facultatif)">
              <div style={{ display: "flex", gap: "8px" }}>
                <DayField value={f.end_day} onChange={setEndDay} label="Jour de fin" min={f.start_day} />
                {!f.no_hours && <TimeField value={f.end_time} onChange={(v) => set({ end_time: v })} label="Heure de fin" clearable />}
              </div>
            </Field>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "0 0 10px" }}>
          <span style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>Sans heure</span>
          <OnOffSwitch on={f.no_hours} onChange={(v) => set({ no_hours: v })} label="Sans heure" />
        </div>
        <p style={{ fontSize: "11.5px", color: MUTED, margin: "0 0 18px" }}>
          {!f.no_hours && !f.end_time && <>Sans heure de fin, l'événement reste affiché jusqu'à 6 h du matin, le lendemain du dernier jour.</>}
          {dateSummary && (
            <>
              {!f.no_hours && !f.end_time && <br />}
              <span data-date-summary style={{ color: INK }}>Dans l'app : {dateSummary}</span>
            </>
          )}
        </p>

        {!event && (
          <div style={{ margin: "0 0 18px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>Répéter chaque semaine</span>
              <OnOffSwitch on={f.repeat} onChange={(v) => set({ repeat: v })} label="Répéter chaque semaine" />
              {f.repeat && (
                <>
                  <span style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginLeft: "8px" }}>Jusqu'au</span>
                  <div style={{ width: "170px" }}>
                    <DayField value={f.repeat_until} onChange={(day) => set({ repeat_until: day })} label="Répéter jusqu'au" min={f.start_day ? addDaysInput(f.start_day, 7) : undefined} />
                  </div>
                </>
              )}
            </div>
            {f.repeat && repeatRange && (
              <p data-repeat-summary style={{ fontSize: "11.5px", color: INK, margin: "7px 0 0" }}>
                {repeatPlan.days.length} dates, {repeatRange}
              </p>
            )}
          </div>
        )}

        <Field label="Description (facultatif)">
          <textarea value={f.description} onChange={(e) => set({ description: e.target.value })} rows={5} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit", lineHeight: 1.4 }} aria-label="Description" />
        </Field>

        <AdminPhotoField label="Image (1200×400, facultatif)" photoUrl={f.image_url} aspect="banner" ratio="3 / 1" onUpload={uploadImage} onDelete={clearImage} uploading={uploadingImage} />

        <Field label="Lien « Plus d'infos » (adresse https, facultatif)" hint="Ouvert dans un nouvel onglet depuis la fiche de l'événement.">
          <input value={f.link_url} onChange={(e) => set({ link_url: e.target.value })} style={inputStyle} aria-label="Lien" />
        </Field>

        <div style={{ marginBottom: "20px" }}>
          <div style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "8px" }}>Visible dans l'app</div>
          <OnOffSwitch on={f.visible} onChange={(v) => set({ visible: v })} label="Visible dans l'app" />
          {!f.visible && <p style={{ fontSize: "11.5px", color: AMBER, margin: "7px 0 0" }}>Masqué : l'événement n'apparaît pas dans BibaCal.</p>}
        </div>

        {error && <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "0 0 12px", whiteSpace: "pre-line" }}>{error}</p>}

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <button onClick={submit} disabled={saving} style={{ ...primaryButton, opacity: saving ? 0.6 : 1 }}>
            {saving ? "Enregistrement..." : "Enregistrer"}
          </button>
          <button onClick={close} disabled={saving} style={ghostButton}>
            Annuler
          </button>
          {event && (
            <button onClick={remove} disabled={saving} style={{ ...ghostButton, borderColor: RED, color: RED, marginLeft: "auto" }}>
              Supprimer
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const FILTERS = [
  { value: "upcoming", label: "À venir" },
  { value: "past", label: "Passés" },
  { value: "all", label: "Tous" },
];

export function EventsScreen({ myUserId }) {
  const [events, setEvents] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [editing, setEditing] = useState(null); // null | "new" | un événement | { copyOf: un événement } (sa copie)
  const [busyId, setBusyId] = useState(null);
  const [filter, setFilter] = useState("upcoming");
  // Les modifications de la liste des catégories (noms renommés, éléments ajoutés), pour afficher les bons noms.
  const [categoryChanges, setCategoryChanges] = useState([]);
  // Le nombre de participants par événement (SQL 9) ; null tant que la lecture n'a pas réussi (script pas lancé) : la colonne montre alors un tiret.
  const [counts, setCounts] = useState(null);

  const refresh = () =>
    Promise.all([loadEvents(), loadCustomListItems(EVENT_CATEGORY_LIST.key), loadEventParticipationCounts()]).then(([r, changes, c]) => {
      setCategoryChanges(changes);
      setCounts(c.counts || null);
      if (r.error) setLoadError(r.error);
      else {
        setLoadError(null);
        setEvents(r.events);
      }
    });
  useEffect(() => {
    refresh();
  }, []);

  const flip = async (event, visible) => {
    setBusyId(event.id);
    setActionError(null);
    const result = await setEventStatus(event.id, visible ? "published" : "hidden");
    setBusyId(null);
    if (result.error) {
      setActionError(result.error);
      return;
    }
    setEvents((prev) => prev.map((e) => (e.id === event.id ? result.event : e)));
  };

  if (editing) {
    return (
      <EventForm
        key={editing === "new" ? "new" : editing.copyOf ? `copy-${editing.copyOf.id}` : editing.id}
        event={editing === "new" || editing.copyOf ? null : editing}
        copyOf={editing !== "new" && editing.copyOf ? editing.copyOf : null}
        onCopy={(e) => setEditing({ copyOf: e })}
        myUserId={myUserId}
        onClose={() => {
          // Une catégorie supprimée ou renommée dans le formulaire change aussi la liste : on la relit.
          setEditing(null);
          refresh();
        }}
        onSaved={() => {
          setEditing(null);
          refresh();
        }}
        onDeleted={() => {
          setEditing(null);
          refresh();
        }}
      />
    );
  }

  const now = Date.now();
  const categoryLabelOf = itemLabelResolver(EVENT_CATEGORY_LIST, categoryChanges);

  // Une ligne du tableau = l'événement (`_event`, tel que la base le renvoie) + les valeurs qui servent à trier et à chercher.
  // `status` est ici le statut calculé (En cours / À venir / Terminé / Masqué) et `visible` l'interrupteur (1 = visible dans l'app).
  const rows = (events || [])
    .filter((e) => (filter === "all" ? true : filter === "upcoming" ? eventEndMs(e) > now : eventEndMs(e) <= now))
    .map((e) => {
      const where = eventPlaceLines(e);
      return { ...e, _event: e, _where: where, where: [where.name, where.city].filter(Boolean).join(" "), status: eventStatus(e), visible: e.status !== "hidden" ? 1 : 0, participants: counts ? (counts[e.id] ? counts[e.id].going : 0) : null };
    });

  // Dates : « Date(s) » ; catégories : sous le titre, une petite pastille grise par catégorie, dans l'ordre de l'événement.
  const columns = [
    {
      key: "starts_at",
      label: "Date(s)",
      render: (r) => {
        const when = whenLines(r._event);
        return (
          <div style={{ whiteSpace: "nowrap" }}>
            <div style={{ fontSize: "13px", fontWeight: 700, color: INK }}>{when.day}</div>
            <div style={{ fontSize: "12px", color: MUTED, fontVariantNumeric: "tabular-nums" }}>{when.time}</div>
          </div>
        );
      },
    },
    {
      key: "title",
      label: "Événement",
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.title}</div>
          {r.categories && r.categories.length > 0 ? (
            <div data-event-categories style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "4px" }}>
              {r.categories.map((code) => (
                <span key={code} style={{ background: "#1E3047", borderRadius: "999px", padding: "1px 8px", fontSize: "10.5px", fontWeight: 600, color: MUTED, whiteSpace: "nowrap" }}>
                  {categoryLabelOf(code)}
                </span>
              ))}
            </div>
          ) : (
            <div data-no-category style={{ fontSize: "11.5px", color: AMBER, fontWeight: 600, marginTop: "3px" }}>Sans catégorie</div>
          )}
        </div>
      ),
    },
    {
      key: "where",
      label: "Lieu",
      render: (r) => {
        const problem = r.status !== "hidden" && r._event.venue_id ? venueProblem(r._event.venue) : null;
        return (
          <div style={{ minWidth: 0 }}>
            <div data-event-where style={{ fontSize: "13px", color: INK }}>{r._where.name || "—"}</div>
            {r._where.city && <div style={{ fontSize: "12px", color: MUTED }}>{r._where.city}</div>}
            {problem && (
              <div data-venue-problem title={problem} style={{ fontSize: "11.5px", color: AMBER, fontWeight: 600 }}>
                Pas visible dans l'app (lieu)
              </div>
            )}
          </div>
        );
      },
    },
    {
      // Les « On Fire ! » (niveau 2) en gras, les « Rappel » (niveau 1) dessous en gris, les « Nope ! » ne comptent pas (décidé le 2026-12-23 ; renommés par Mehdi le 2026-12-23, anciens « Chaud ! », « rappelle-moi » et « Sans moi ») ; un tiret quand il n'y a personne ou quand le nombre n'est pas lisible.
      key: "participants",
      label: "Participants",
      render: (r) => {
        const c = counts && counts[r.id];
        if (!c) return <span data-participants="none" style={{ color: MUTED }}>—</span>;
        return (
          <div data-participants={c.going} style={{ whiteSpace: "nowrap" }}>
            <div style={{ fontSize: "13px", fontWeight: 700, color: INK, fontVariantNumeric: "tabular-nums" }}>{c.going}</div>
            {c.maybe > 0 && <div style={{ fontSize: "12px", color: MUTED }}>{c.maybe} Rappel</div>}
          </div>
        );
      },
    },
    { key: "status", label: "Statut", render: (r) => <StatusPill status={r.status} /> },
    {
      key: "visible",
      label: "Visible",
      render: (r) => (
        <div onClick={(ev) => ev.stopPropagation()} style={{ display: "inline-block", opacity: busyId === r.id ? 0.6 : 1 }}>
          <OnOffSwitch on={r.visible === 1} onChange={(v) => !busyId && flip(r._event, v)} label={`Visible : ${r.title}`} />
        </div>
      ),
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: "24px" }}>
        <PageTitle><BibaName name="BibaCal" /></PageTitle>
      </div>

      <div style={{ marginBottom: "14px" }}>
        <Segmented value={filter} options={FILTERS} onChange={setFilter} label="Période" />
      </div>

      {actionError && <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "0 0 10px" }}>{actionError}</p>}

      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les événements : {loadError}</p>
      ) : !events ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : (
        <DataTable
          key={filter}
          items={rows}
          allColumns={columns}
          forcedKeys={["title", "status"]}
          defaultVisibleKeys={["starts_at", "title", "where", "participants", "status", "visible"]}
          storageKey="events"
          defaultSort={{ key: "starts_at", dir: filter === "upcoming" ? 1 : -1 }}
          onRowClick={(r) => setEditing(r._event)}
          onAdd={() => setEditing("new")}
          addLabel="Nouvel événement"
          searchPlaceholder="Rechercher Événements"
          extraSearchFields={(r) => [formatEventDateLine(r.starts_at), EVENT_STATUSES[r.status].label, r.place_name, r.place_city, r.place_street, ...(r.categories || []).map(categoryLabelOf), r._event.venue && r._event.venue.name, r._event.venue && r._event.venue.city]}
          filterKey={filter}
          rowProps={(r) => ({ "data-event-row": r.id })}
        />
      )}
    </div>
  );
}
