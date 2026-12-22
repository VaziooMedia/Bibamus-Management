import React, { useState, useEffect, useRef } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { OnOffSwitch } from "./OnOffSwitch.jsx";
import { normalizeSearchText } from "../utils.js";
import { SimpleListField } from "./SimpleListField.jsx";
import { AddressAutocomplete } from "./AddressAutocomplete.jsx";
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
  fromBrusselsInput,
  formatEventDay,
  formatEventShortDay,
  formatEventTime,
  eventDayKey,
  eventHasHours,
  TIME_MODES,
  timeModeLabel,
  timesFromDays,
  daysFromEvent,
  dayInputToIso,
  loadEvents,
  searchVenuesForEvent,
  saveEvent,
  setEventStatus,
  deleteEvent,
} from "../data/events.js";

// Database → Événements : les concerts et soirées DJ affichés dans BibaCal (le bouton « Cal » de l'accueil de l'app).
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

// Quand | Événement | Lieu | Statut | Visible | ›
const COLUMNS = "160px minmax(150px, 1.2fr) minmax(150px, 1fr) 88px 86px 14px";

const inputStyle = { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "10px 18px", fontWeight: 700, fontSize: "13px", color: BG, cursor: "pointer" };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 16px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };
const linkButton = { background: "none", border: "none", color: CYAN, fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0 };

// `with_hours` : l'interrupteur « Avec des heures » ; sans heures, `day_mode` (day, evening, day_evening) et les jours `first_day` / `last_day` remplacent le début et la fin.
// `place_mode` : « venue » (un lieu de BibAtlas, `venue_id`) ou « place » (un autre endroit : `place_name` = nom ou lieu-dit facultatif, rue et numéro facultatifs, code postal facultatif, commune obligatoire).
const EMPTY_FORM = { title: "", categories: [], place_mode: "venue", venue_id: "", place_name: "", place_street: "", place_street_number: "", place_postal_code: "", place_city: "", description: "", starts_at: "", ends_at: "", with_hours: true, day_mode: "day", first_day: "", last_day: "", link_url: "", visible: true };

function formFromEvent(e) {
  const hours = eventHasHours(e);
  const days = hours ? { first: "", last: "" } : daysFromEvent(e);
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
    description: e.description || "",
    starts_at: toBrusselsInput(e.starts_at),
    ends_at: toBrusselsInput(e.ends_at),
    with_hours: hours,
    day_mode: hours ? "day" : e.time_mode,
    first_day: days.first,
    last_day: days.last,
    link_url: e.link_url || "",
    visible: e.status !== "hidden",
  };
}

// Jour et heures d'un événement, en heure de Belgique : « 21:00 → 23:30 », ou avec le jour de fin quand il n'est pas le même.
// Sans heures : « Toute la journée », « Toute la soirée » ou « Journée + soirée », suivi du dernier jour quand il y en a plusieurs (« Toute la journée → 16 févr. »).
function whenLines(event) {
  const day = formatEventDay(event.starts_at);
  if (!eventHasHours(event)) {
    const { last } = daysFromEvent(event);
    return { day, time: last ? `${timeModeLabel(event.time_mode)} → ${formatEventShortDay(dayInputToIso(last))}` : timeModeLabel(event.time_mode) };
  }
  const start = formatEventTime(event.starts_at);
  if (!event.ends_at) return { day, time: `À ${start}` };
  const sameDay = eventDayKey(event.ends_at) === eventDayKey(event.starts_at);
  return { day, time: sameDay ? `${start} → ${formatEventTime(event.ends_at)}` : `${start} → ${formatEventShortDay(event.ends_at)} ${formatEventTime(event.ends_at)}` };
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

function Field({ label, hint, children }) {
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
function Segmented({ value, options, onChange, label }) {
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

function EventForm({ event, myUserId, onClose, onSaved, onDeleted }) {
  const initial = event ? formFromEvent(event) : EMPTY_FORM;
  const [f, setF] = useState(initial);
  // Ce que la fiche contenait à l'ouverture, pour savoir s'il y a des modifications à enregistrer. Une catégorie supprimée depuis la liste est déjà retirée de
  // l'événement en base : elle sort aussi de ce point de départ, sinon on demanderait d'enregistrer ce qui l'est déjà.
  const [baseline, setBaseline] = useState(initial);
  const [venue, setVenue] = useState(event ? event.venue : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const dirty = JSON.stringify(f) !== JSON.stringify(baseline);

  const close = () => {
    if (dirty && !confirm("Des modifications n'ont pas été enregistrées. Fermer quand même ?")) return;
    onClose();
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

  // « Avec des heures » : OFF ramène le formulaire à des jours seuls (le début et la fin sont alors calculés), ON rend les champs avec heures tels qu'ils étaient.
  const setWithHours = (on) =>
    setF((prev) => {
      if (on) return { ...prev, with_hours: true };
      const sameDay = prev.ends_at.slice(0, 10) === prev.starts_at.slice(0, 10);
      return { ...prev, with_hours: false, first_day: prev.first_day || prev.starts_at.slice(0, 10), last_day: prev.last_day || (prev.starts_at && prev.ends_at && !sameDay ? prev.ends_at.slice(0, 10) : "") };
    });

  const timeMode = f.with_hours ? "hours" : f.day_mode;
  const dayTimes = f.with_hours ? null : timesFromDays(f.day_mode, f.first_day, f.last_day);
  const startIso = f.with_hours ? fromBrusselsInput(f.starts_at) : dayTimes && !dayTimes.error ? dayTimes.starts_at : null;
  const endIso = f.with_hours ? fromBrusselsInput(f.ends_at) : dayTimes && !dayTimes.error ? dayTimes.ends_at : null;
  const dayError = dayTimes && dayTimes.error ? dayTimes.error : null;
  const dateSummary = f.with_hours
    ? startIso
      ? `${formatEventDay(startIso)}, ${endIso ? `de ${formatEventTime(startIso)} à ${formatEventTime(endIso)}${eventDayKey(endIso) !== eventDayKey(startIso) ? ` (${formatEventShortDay(endIso)})` : ""}` : `à ${formatEventTime(startIso)}`}`
      : null
    : startIso
      ? `${timeModeLabel(f.day_mode).toLowerCase()}, ${f.last_day && f.last_day !== f.first_day ? `du ${formatEventDay(startIso)} au ${formatEventDay(dayInputToIso(f.last_day))}` : formatEventDay(startIso)}`
      : null;

  const submit = async () => {
    if (dayError) {
      setError(dayError);
      return;
    }
    setSaving(true);
    setError(null);
    // Un autre endroit : la position déjà enregistrée est gardée tant que l'adresse n'a pas changé, sinon elle est recalculée à l'enregistrement.
    const place =
      f.place_mode === "place"
        ? (() => {
            const p = { name: f.place_name, street: f.place_street, street_number: f.place_street_number, postal_code: f.place_postal_code, city: f.place_city };
            return { ...p, ...(knownPlacePosition(event, p) || { lat: null, lng: null }) };
          })()
        : null;
    const result = await saveEvent(
      event ? event.id : null,
      { ...f, venue_id: f.place_mode === "venue" ? f.venue_id : "", place, starts_at: startIso, ends_at: endIso, time_mode: timeMode, status: f.visible ? "published" : "hidden" },
      myUserId || null
    );
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onSaved(result.event);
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
    onDeleted(event.id);
  };

  return (
    <div>
      <button onClick={close} style={{ ...linkButton, marginBottom: "14px" }}>
        ← Retour aux événements
      </button>
      <PageTitle>{event ? "Modifier l'événement" : "Nouvel événement"}</PageTitle>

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

        <div style={{ marginBottom: "16px" }}>
          <div style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "8px" }}>Avec des heures</div>
          <OnOffSwitch on={f.with_hours} onChange={setWithHours} label="Avec des heures" />
          {!f.with_hours && (
            <div role="radiogroup" aria-label="Moment" style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden", marginTop: "10px", maxWidth: "100%", flexWrap: "wrap" }}>
              {TIME_MODES.map((m) => {
                const selected = f.day_mode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set({ day_mode: m.value })}
                    style={{ border: "none", padding: "8px 14px", fontWeight: 700, fontSize: "12.5px", cursor: selected ? "default" : "pointer", background: selected ? GREEN : "transparent", color: selected ? BG : INK }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {f.with_hours ? (
          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 210px" }}>
              <Field label="Début *">
                <input type="datetime-local" value={f.starts_at} onChange={(e) => set({ starts_at: e.target.value })} style={inputStyle} aria-label="Début" />
              </Field>
            </div>
            <div style={{ flex: "1 1 210px" }}>
              <Field label="Fin (facultatif)">
                <input type="datetime-local" value={f.ends_at} onChange={(e) => set({ ends_at: e.target.value })} style={inputStyle} aria-label="Fin" />
              </Field>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 210px" }}>
              <Field label="Début *">
                <input type="date" value={f.first_day} onChange={(e) => set({ first_day: e.target.value })} style={inputStyle} aria-label="Premier jour" />
              </Field>
            </div>
            <div style={{ flex: "1 1 210px" }}>
              <Field label="Fin (facultatif)">
                <input type="date" value={f.last_day} min={f.first_day || undefined} onChange={(e) => set({ last_day: e.target.value })} style={inputStyle} aria-label="Dernier jour" />
              </Field>
            </div>
          </div>
        )}
        <p style={{ fontSize: "11.5px", color: MUTED, margin: "-6px 0 18px" }}>
          {f.with_hours ? (
            <>
              Heure de Belgique.
              <br />
              Sans fin, l'événement reste affiché 6 h après son début.
            </>
          ) : (
            f.day_mode !== "day" && <>Une soirée reste affichée jusqu'à 6 h du matin, le lendemain du dernier jour.</>
          )}
          {dateSummary && (
            <>
              {(f.with_hours || f.day_mode !== "day") && <br />}
              <span data-date-summary style={{ color: INK }}>Dans l'app : {dateSummary}</span>
            </>
          )}
        </p>

        <Field label="Description (facultatif)">
          <textarea value={f.description} onChange={(e) => set({ description: e.target.value })} rows={5} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit", lineHeight: 1.4 }} aria-label="Description" />
        </Field>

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

function HeaderCell({ children, align }) {
  return <div style={{ fontSize: "10.5px", fontWeight: 700, color: MUTED, textTransform: "uppercase", letterSpacing: "0.4px", lineHeight: 1.25, textAlign: align }}>{children}</div>;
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
  const [editing, setEditing] = useState(null); // null | "new" | un événement
  const [busyId, setBusyId] = useState(null);
  const [filter, setFilter] = useState("upcoming");
  const [search, setSearch] = useState("");
  // Les modifications de la liste des catégories (noms renommés, éléments ajoutés), pour afficher les bons noms.
  const [categoryChanges, setCategoryChanges] = useState([]);

  const refresh = () =>
    Promise.all([loadEvents(), loadCustomListItems(EVENT_CATEGORY_LIST.key)]).then(([r, changes]) => {
      setCategoryChanges(changes);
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
        key={editing === "new" ? "new" : editing.id}
        event={editing === "new" ? null : editing}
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
  const q = normalizeSearchText(search.trim());
  const shown = (events || [])
    .filter((e) => (filter === "all" ? true : filter === "upcoming" ? eventEndMs(e) > now : eventEndMs(e) <= now))
    .filter((e) => !q || normalizeSearchText([e.title, e.venue && e.venue.name, e.venue && e.venue.city, e.place_name, e.place_city, e.place_street].filter(Boolean).join(" ")).includes(q))
    .sort((a, b) => (filter === "upcoming" ? new Date(a.starts_at) - new Date(b.starts_at) : new Date(b.starts_at) - new Date(a.starts_at)));

  const emptyText = q
    ? "Aucun événement ne correspond à cette recherche."
    : filter === "upcoming"
      ? "Aucun événement à venir. Clique sur « Nouvel événement » pour en ajouter un."
      : filter === "past"
        ? "Aucun événement passé."
        : "Aucun événement pour le moment. Clique sur « Nouvel événement » pour créer le premier.";

  return (
    <div>
      <PageTitle>Événements</PageTitle>
      <p style={{ fontSize: "12.5px", color: MUTED, margin: "8px 0 22px" }}>
        Concerts, soirées DJ, soupers… affichés dans BibaCal (le bouton « Cal » de l'accueil de l'app).
        <br />
        Un événement apparaît dans l'app s'il est visible, dans un lieu visible et placé sur la carte (ou à un autre endroit), et pas encore terminé.
      </p>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "14px", maxWidth: "1100px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div role="radiogroup" aria-label="Période" style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden" }}>
            {FILTERS.map((x) => {
              const selected = filter === x.value;
              return (
                <button
                  key={x.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setFilter(x.value)}
                  style={{ border: "none", padding: "8px 14px", fontWeight: 700, fontSize: "12.5px", cursor: selected ? "default" : "pointer", background: selected ? GREEN : "transparent", color: selected ? BG : INK }}
                >
                  {x.label}
                </button>
              );
            })}
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>
            Chercher
            <input value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, width: "220px" }} aria-label="Chercher un événement" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck="false" />
          </label>
        </div>
        <button onClick={() => setEditing("new")} style={primaryButton}>
          + Nouvel événement
        </button>
      </div>

      {actionError && <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "0 0 10px" }}>{actionError}</p>}

      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les événements : {loadError}</p>
      ) : !events ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : shown.length === 0 ? (
        <div style={{ background: CARD, borderRadius: "12px", padding: "24px", color: MUTED, fontSize: "14px", maxWidth: "1100px" }}>{emptyText}</div>
      ) : (
        <div style={{ overflowX: "auto", maxWidth: "1100px" }}>
          <div style={{ minWidth: "768px" }}>
            <div style={{ display: "grid", gridTemplateColumns: COLUMNS, gap: "10px", padding: "0 12px 8px", alignItems: "end" }}>
              <HeaderCell>Quand</HeaderCell>
              <HeaderCell>Événement</HeaderCell>
              <HeaderCell>Lieu</HeaderCell>
              <HeaderCell>Statut</HeaderCell>
              <HeaderCell>Visible</HeaderCell>
              <HeaderCell>{""}</HeaderCell>
            </div>
            {shown.map((e) => {
              const when = whenLines(e);
              const where = eventPlaceLines(e);
              const problem = e.status !== "hidden" && e.venue_id ? venueProblem(e.venue) : null;
              return (
                <div
                  key={e.id}
                  data-event-row={e.id}
                  onClick={() => setEditing(e)}
                  style={{ display: "grid", gridTemplateColumns: COLUMNS, gap: "10px", alignItems: "center", background: CARD, borderRadius: "10px", padding: "10px 12px", marginBottom: "6px", cursor: "pointer", opacity: busyId === e.id ? 0.6 : 1 }}
                >
                  <div>
                    <div style={{ fontSize: "12.5px", fontWeight: 700, color: INK }}>{when.day}</div>
                    <div style={{ fontSize: "12px", color: MUTED, fontVariantNumeric: "tabular-nums" }}>{when.time}</div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "13.5px", fontWeight: 700, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</div>
                    {eventCategoriesText(e, categoryLabelOf) ? (
                      <div style={{ fontSize: "12px", color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{eventCategoriesText(e, categoryLabelOf)}</div>
                    ) : (
                      <div data-no-category style={{ fontSize: "12px", color: AMBER, fontWeight: 600 }}>Sans catégorie</div>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div data-event-where style={{ fontSize: "13px", color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{where.name || "—"}</div>
                    {where.city && <div style={{ fontSize: "12px", color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{where.city}</div>}
                    {problem && (
                      <div data-venue-problem title={problem} style={{ fontSize: "11.5px", color: AMBER, fontWeight: 600 }}>
                        Pas visible dans l'app (lieu)
                      </div>
                    )}
                  </div>
                  <StatusPill status={eventStatus(e)} />
                  <div onClick={(ev) => ev.stopPropagation()}>
                    <OnOffSwitch on={e.status !== "hidden"} onChange={(v) => flip(e, v)} label={`Visible : ${e.title}`} />
                  </div>
                  <span aria-hidden="true" style={{ color: CYAN, fontSize: "16px", fontWeight: 700, textAlign: "right" }}>›</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
