import React, { useState, useEffect, useRef } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { BibaName } from "./BibaName.jsx";
import { OnOffSwitch } from "./OnOffSwitch.jsx";
import { DataTable } from "./DataTable.jsx";
import { AdminPhotoField } from "./AdminPhotoField.jsx";
import { DayField, TimeField } from "./DateTimeFields.jsx";
import { Field, Segmented } from "./EventsScreen.jsx";
import { AddressAutocomplete } from "./AddressAutocomplete.jsx";
import { COUNTRY_ISO_CODES } from "../constants.js";
import { searchEntitiesByName } from "../data/sharedDirectories.js";
import { formatEventDay, formatEventTime, formatEventDateLine, formatEventNumericDay } from "../data/events.js";
import {
  FLASH_CATEGORIES,
  FLASH_CATEGORY,
  FLASH_STATUSES,
  FLASH_TITLE_MAX,
  FLASH_BODY_MAX,
  FLASH_LINK_MAX,
  FLASH_PLACE_MAX,
  FLASH_RADIUS_DEFAULT,
  FLASH_PUSH_LATE_MS,
  flashStatus,
  flashPushState,
  knownFlashPosition,
  publishAtFromInputs,
  inputsFromPublishAt,
  loadFlashInfos,
  saveFlash,
  deleteFlash,
  uploadFlashImage,
  removeFlashImage,
} from "../data/flash.js";

// Communication → BibaFlash : les anecdotes sur les produits, marques et producteurs, envoyées en Push à l'heure choisie aux personnes qui ont gardé au moins une de leurs catégories (bouton « BibaFlash » de l'accueil de l'app).
// Elles sont dans la table `flash_infos` (voir bibamus-web/docs/DATABASE.md, « BibaFlash »). Réservé aux administrateurs : une anecdote publiée part en Push à tout le monde.

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const CYAN = "#00C8FF";
const AMBER = "#FFB020";
const BG = "#0D1B2A";
const GEOAPIFY_CONFIGURED = !!(typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_GEOAPIFY_API_KEY);

const inputStyle = { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "10px 18px", fontWeight: 700, fontSize: "13px", color: BG, cursor: "pointer" };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 16px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };
const linkButton = { background: "none", border: "none", color: CYAN, fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0 };

// `categories` : vide tant qu'on n'a pas choisi (rien n'est coché d'avance) ; une ou plusieurs (Orval est un produit ET une marque). `product_id`, `brand_id` et `producer_id` : la fiche liée de chaque catégorie cochée (facultative).
// `link_url` : le lien facultatif (https) vers la page de l'anecdote.
// `place_postal_code`, `place_city` et `place_radius` : le lieu facultatif (la commune, Belgique) et son rayon en km (25 d'avance) ; sans commune, l'anecdote est pour tout le monde. Le code postal n'est pas gardé : seule la commune l'est (`place_name`).
// `state` : « draft » (brouillon : invisible, aucun Push) ou « published » ; le jour et l'heure de publication (`pub_day`, `pub_time`, heure de Belgique) ne comptent que publiée.
// `send_push` : coché d'avance ; décoché, l'anecdote est publiée sans Push (par exemple pour remplir l'historique).
const EMPTY_FORM = { categories: [], product_id: "", brand_id: "", producer_id: "", title: "", body: "", image_url: "", link_url: "", place_postal_code: "", place_city: "", place_radius: String(FLASH_RADIUS_DEFAULT), state: "draft", pub_day: "", pub_time: "", send_push: true };

function formFromItem(i) {
  const at = inputsFromPublishAt(i.publish_at);
  return {
    categories: i.categories || [],
    product_id: i.product_id || "",
    brand_id: i.brand_id || "",
    producer_id: i.producer_id || "",
    title: i.title || "",
    body: i.body || "",
    image_url: i.image_url || "",
    link_url: i.link_url || "",
    place_postal_code: "",
    place_city: i.place_name || "",
    place_radius: String(i.radius_km || FLASH_RADIUS_DEFAULT),
    state: i.status === "published" ? "published" : "draft",
    pub_day: at.day,
    pub_time: at.time,
    send_push: i.send_push !== false,
  };
}

const STATES = [
  { value: "draft", label: "Brouillon" },
  { value: "published", label: "Publié" },
];

// Les catégories : des boutons à cocher (une ou plusieurs), dans l'ordre fixe Produit, Marque, Producteur.
function CategoryToggles({ value, onToggle }) {
  return (
    <div role="group" aria-label="Catégories" data-flash-categories style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
      {FLASH_CATEGORIES.map((c) => {
        const on = value.includes(c.value);
        return (
          <button
            key={c.value}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => onToggle(c.value)}
            style={{ border: `2px solid ${on ? GREEN : BORDER}`, borderRadius: "10px", padding: "7px 14px", fontWeight: 700, fontSize: "12.5px", cursor: "pointer", background: on ? GREEN : "transparent", color: on ? BG : INK }}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

function StatusPill({ status }) {
  const s = FLASH_STATUSES[status];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 700, color: s.color, lineHeight: 1.25 }}>
      <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: s.color, display: "inline-block", flexShrink: 0 }} />
      {s.label}
    </span>
  );
}

// La fiche liée (facultative) : une recherche par nom dans la table de la catégorie choisie (8 résultats au plus) ; une fois choisie, la fiche s'affiche dans une carte avec « Retirer ».
function EntityPicker({ category, entity, onPick }) {
  const entityType = category ? FLASH_CATEGORY[category].entityType : null;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null); // null = pas de recherche en cours, [] = aucun résultat
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    const mine = ++run.current;
    if (!entityType || query.trim().length < 2) {
      setResults(null);
      setBusy(false);
      return undefined;
    }
    setBusy(true);
    const timer = setTimeout(async () => {
      const r = await searchEntitiesByName(entityType, query);
      if (mine !== run.current) return;
      setBusy(false);
      setResults(r);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, entityType]);

  // Changer de catégorie vide la recherche.
  useEffect(() => {
    setQuery("");
  }, [category]);

  if (!category) return <p style={{ fontSize: "12px", color: MUTED, margin: 0 }}>Choisis d'abord la catégorie.</p>;

  if (entity) {
    return (
      <div data-entity-chosen style={{ display: "flex", alignItems: "center", gap: "12px", background: BG, border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 12px" }}>
        <div style={{ minWidth: 0, flex: 1, fontSize: "13.5px", fontWeight: 700, color: entity.name ? INK : AMBER, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entity.name || "Fiche introuvable"}</div>
        <button type="button" onClick={() => onPick(null)} style={linkButton}>
          Retirer
        </button>
      </div>
    );
  }

  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} style={inputStyle} aria-label="Chercher la fiche" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck="false" />
      {busy && <p style={{ fontSize: "12px", color: MUTED, margin: "7px 0 0" }}>Recherche...</p>}
      {!busy && results && results.length === 0 && <p style={{ fontSize: "12px", color: MUTED, margin: "7px 0 0" }}>Aucune fiche trouvée.</p>}
      {results && results.length > 0 && (
        <div data-entity-results style={{ marginTop: "6px", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "8px", overflow: "hidden" }}>
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onPick({ id: r.id, name: r.name })}
              style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", borderBottom: `1px solid ${BORDER}`, padding: "9px 12px", cursor: "pointer", fontSize: "13px", fontWeight: 700, color: INK }}
            >
              {r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Compteur discret : n'apparaît que près de la limite.
function Counter({ value, max }) {
  const n = String(value || "").length;
  if (n < max * 0.9) return null;
  return (
    <div data-counter style={{ textAlign: "right", fontSize: "11.5px", color: n >= max ? AMBER : MUTED, marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
      {n} / {max}
    </div>
  );
}

const nowInputs = () => inputsFromPublishAt(new Date().toISOString());

export function FlashForm({ item, myUserId, onClose, onSaved, onDeleted }) {
  const initial = item ? formFromItem(item) : EMPTY_FORM;
  const [f, setF] = useState(initial);
  // Les fiches liées choisies, par catégorie : { product, brand, producer } (chacune { id, name } ou null).
  const [entities, setEntities] = useState(() => (item && item.entities ? item.entities : { product: null, brand: null, producer: null }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  // Les images envoyées pendant ce formulaire et pas encore enregistrées : retirées du dossier si on les remplace, les retire ou ferme sans enregistrer.
  const sessionImages = useRef([]);
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  const close = () => {
    if (dirty && !confirm("Des modifications n'ont pas été enregistrées. Fermer quand même ?")) return;
    sessionImages.current.forEach((url) => removeFlashImage(url));
    sessionImages.current = [];
    onClose();
  };

  const dropSessionImage = (url) => {
    if (!url || !sessionImages.current.includes(url)) return;
    sessionImages.current = sessionImages.current.filter((u) => u !== url);
    removeFlashImage(url);
  };
  const uploadImage = async (file) => {
    setUploadingImage(true);
    setError(null);
    const result = await uploadFlashImage(file);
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

  // Cocher ou décocher une catégorie ; décocher retire sa fiche liée (la fiche d'une catégorie qui n'est plus cochée ne serait pas gardée).
  const toggleCategory = (value) => {
    const category = FLASH_CATEGORY[value];
    if (f.categories.includes(value)) {
      setEntities((prev) => ({ ...prev, [value]: null }));
      set({ categories: f.categories.filter((c) => c !== value), [category.idField]: "" });
    } else {
      set({ categories: FLASH_CATEGORIES.map((c) => c.value).filter((c) => c === value || f.categories.includes(c)) });
    }
  };
  const pickEntity = (value, e) => {
    setEntities((prev) => ({ ...prev, [value]: e }));
    set({ [FLASH_CATEGORY[value].idField]: e ? e.id : "" });
  };

  // Passer en « Publié » : le jour et l'heure prennent le moment présent quand ils sont vides ou déjà passés (une anecdote publiée avec une heure passée de plus de 3 heures n'envoie pas de Push) ;
  // une date future choisie plus tôt est gardée.
  const setState = (state) => {
    if (state === f.state) return;
    if (state === "published") {
      const at = publishAtFromInputs(f.pub_day, f.pub_time);
      if (!at || new Date(at) < new Date()) {
        const now = nowInputs();
        set({ state, pub_day: now.day, pub_time: now.time });
        return;
      }
    }
    set({ state });
  };

  const publishAt = f.state === "published" ? publishAtFromInputs(f.pub_day, f.pub_time) : null;
  const pushState = item ? flashPushState(item) : null;
  const pushAlreadyHandled = !!(item && item.push_sent_at);
  const tooLate = f.state === "published" && f.send_push && !pushAlreadyHandled && publishAt && Date.now() - new Date(publishAt).getTime() > FLASH_PUSH_LATE_MS;
  // La ligne sous les champs : ce qui va se passer (visibilité dans l'app et Push).
  const summary =
    f.state === "draft"
      ? "Brouillon : invisible dans l'app, aucun Push."
      : !publishAt
        ? null
        : new Date(publishAt) > new Date()
          ? `Publié le ${formatEventDay(publishAt)} à ${formatEventTime(publishAt)}${f.send_push ? ", avec Push" : ", sans Push"}.`
          : pushAlreadyHandled
            ? "Déjà publié."
            : `Publié tout de suite${!f.send_push ? ", sans Push" : tooLate ? "" : ", Push dans les 5 minutes"}.`;

  const submit = async () => {
    setSaving(true);
    setError(null);
    const result = await saveFlash(
      item ? item.id : null,
      { categories: f.categories, product_id: f.product_id, brand_id: f.brand_id, producer_id: f.producer_id, title: f.title, body: f.body, image_url: f.image_url, link_url: f.link_url, place_city: f.place_city, place_postal_code: f.place_postal_code, place_radius: f.place_radius, ...(knownFlashPosition(item, f.place_city) ? { place_lat: knownFlashPosition(item, f.place_city).lat, place_lng: knownFlashPosition(item, f.place_city).lng } : {}), status: f.state, publish_at: f.state === "published" ? publishAt : publishAtFromInputs(f.pub_day, f.pub_time), send_push: f.send_push },
      myUserId || null
    );
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    // L'image de l'anecdote avant la modification n'est plus utilisée si elle a changé ou été retirée.
    if (item && item.image_url && item.image_url !== result.item.image_url) removeFlashImage(item.image_url);
    sessionImages.current = [];
    onSaved(result.item);
  };

  const remove = async () => {
    if (!confirm(`Supprimer définitivement "${item.title}" ?`)) return;
    setSaving(true);
    setError(null);
    const result = await deleteFlash(item.id);
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (item.image_url) removeFlashImage(item.image_url);
    onDeleted(item.id);
  };

  return (
    <div>
      <button onClick={close} style={{ ...linkButton, marginBottom: "14px" }}>
        ← Retour à BibaFlash
      </button>
      <PageTitle>{item ? "Modifier l'anecdote" : "Nouvelle anecdote"}</PageTitle>

      <div style={{ maxWidth: "560px", marginTop: "22px" }}>
        <Field label="Catégories * (une ou plusieurs)">
          <CategoryToggles value={f.categories} onToggle={toggleCategory} />
        </Field>

        {f.categories.length === 0 ? (
          <Field label="Fiche liée (facultatif)">
            <p style={{ fontSize: "12px", color: MUTED, margin: 0 }}>Choisis d'abord la catégorie.</p>
          </Field>
        ) : (
          FLASH_CATEGORIES.filter((c) => f.categories.includes(c.value)).map((c) => (
            <Field key={c.value} label={`Fiche ${c.label} (facultatif)`}>
              <EntityPicker category={c.value} entity={entities[c.value]} onPick={(e) => pickEntity(c.value, e)} />
            </Field>
          ))
        )}

        <Field label="Titre *">
          <input value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={FLASH_TITLE_MAX} style={inputStyle} aria-label="Titre" />
          <Counter value={f.title} max={FLASH_TITLE_MAX} />
        </Field>

        <Field label="Texte *">
          <textarea value={f.body} onChange={(e) => set({ body: e.target.value })} maxLength={FLASH_BODY_MAX} rows={9} style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit", lineHeight: 1.4 }} aria-label="Texte" />
          <Counter value={f.body} max={FLASH_BODY_MAX} />
        </Field>

        <div>
          <AdminPhotoField label="Image (1200×800, facultatif)" photoUrl={f.image_url} aspect="banner" contain onUpload={uploadImage} onDelete={clearImage} uploading={uploadingImage} />
          <p style={{ fontSize: "11.5px", color: MUTED, margin: "-8px 0 16px" }}>Horizontale (3:2) conseillée. Une image plus grande est réduite toute seule (150 Ko au plus).</p>
        </div>

        <Field label="Lien (facultatif)">
          <input
            value={f.link_url}
            onChange={(e) => set({ link_url: e.target.value })}
            maxLength={FLASH_LINK_MAX}
            inputMode="url"
            style={inputStyle}
            aria-label="Lien"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
          />
          <p style={{ fontSize: "11.5px", color: MUTED, margin: "6px 0 0" }}>Un clic sur l'image, dans l'app, ouvre cette page (adresse en https).</p>
        </Field>

        <div data-flash-place style={{ marginBottom: "16px" }}>
          <label style={{ display: "block", fontSize: "12px", color: MUTED, fontWeight: 600, marginBottom: "6px" }}>Lieu (facultatif)</label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "12px", maxWidth: "460px" }}>
            {GEOAPIFY_CONFIGURED ? (
              <AddressAutocomplete
                postalCode={f.place_postal_code}
                city={f.place_city}
                countryIsoCode={COUNTRY_ISO_CODES.belgique}
                onPostalCodeChange={(v) => set({ place_postal_code: v })}
                onCityChange={(v) => set({ place_city: v })}
              />
            ) : (
              <>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: MUTED, fontWeight: 600, marginBottom: "4px" }}>Code postal</label>
                  <input value={f.place_postal_code} onChange={(e) => set({ place_postal_code: e.target.value })} style={inputStyle} aria-label="Code postal" />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: MUTED, fontWeight: 600, marginBottom: "4px" }}>Commune</label>
                  <input value={f.place_city} onChange={(e) => set({ place_city: e.target.value })} maxLength={FLASH_PLACE_MAX} style={inputStyle} aria-label="Commune" />
                </div>
              </>
            )}
          </div>
          {f.place_city.trim() && (
            <div data-flash-radius style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "10px" }}>
              <label style={{ fontSize: "12px", color: MUTED, fontWeight: 600 }} htmlFor="flash-radius">
                Rayon (km)
              </label>
              <input
                id="flash-radius"
                value={f.place_radius}
                onChange={(e) => set({ place_radius: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                inputMode="numeric"
                style={{ ...inputStyle, width: "76px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}
                aria-label="Rayon en kilomètres"
                autoComplete="off"
              />
            </div>
          )}
          <p style={{ fontSize: "11.5px", color: MUTED, margin: "6px 0 0" }}>Sans lieu, pour tout le monde. Avec un lieu, seulement pour les personnes dans ce rayon (vue et Push).</p>
        </div>

        <Field label="État">
          <Segmented value={f.state} options={STATES} onChange={setState} label="État" />
        </Field>

        {f.state === "published" && (
          <div data-publish-fields style={{ maxWidth: "300px" }}>
            <Field label="Publication *">
              <div style={{ display: "flex", gap: "8px" }}>
                <DayField value={f.pub_day} onChange={(v) => set({ pub_day: v })} label="Jour de publication" />
                <TimeField value={f.pub_time} onChange={(v) => set({ pub_time: v })} label="Heure de publication" />
              </div>
            </Field>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "0 0 10px" }}>
          <span style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>Envoyer un Push aux personnes concernées</span>
          <OnOffSwitch on={f.send_push} onChange={(v) => set({ send_push: v })} label="Envoyer un Push" />
        </div>
        <p style={{ fontSize: "11.5px", color: MUTED, margin: "0 0 18px", whiteSpace: "pre-line" }}>
          {summary && (
            <span data-publish-summary style={{ color: INK }}>
              {summary}
            </span>
          )}
          {tooLate && (
            <span data-push-late style={{ display: "block", color: AMBER, marginTop: "4px" }}>
              Cette heure est passée depuis plus de 3 heures : le Push ne partira pas.
            </span>
          )}
          {pushState === "done" && <span style={{ display: "block", marginTop: "4px" }}>Le Push est déjà parti : modifier l'anecdote ne le renvoie pas.</span>}
          {pushState === "late" && <span style={{ display: "block", marginTop: "4px" }}>Le Push n'est pas parti (publication trop en retard).</span>}
        </p>

        {error && <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "0 0 12px", whiteSpace: "pre-line" }}>{error}</p>}

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <button onClick={submit} disabled={saving || uploadingImage} style={{ ...primaryButton, opacity: saving ? 0.6 : 1 }}>
            {saving ? "Enregistrement..." : "Enregistrer"}
          </button>
          <button onClick={close} disabled={saving} style={ghostButton}>
            Annuler
          </button>
          {item && (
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
  { value: "all", label: "Tous" },
  { value: "draft", label: "Brouillons" },
  { value: "scheduled", label: "Planifiés" },
  { value: "published", label: "Publiés" },
];

// La colonne « Push » : où en est l'envoi (voir `flashPushState`).
function PushCell({ item }) {
  const state = flashPushState(item);
  if (state === "draft") return <span data-push="draft" style={{ color: MUTED }}>—</span>;
  const label = { off: ["Sans Push", MUTED], planned: ["Prévu", MUTED], waiting: ["En attente", CYAN], done: ["Envoyé", INK], late: ["Non envoyé", AMBER] }[state];
  const sentAt = state === "done" || state === "late" ? item.push_sent_at : null;
  return (
    <div data-push={state} style={{ whiteSpace: "nowrap" }}>
      <div style={{ fontSize: "13px", fontWeight: 700, color: label[1] }}>{label[0]}</div>
      {sentAt && <div style={{ fontSize: "12px", color: MUTED, fontVariantNumeric: "tabular-nums" }}>{`${formatEventNumericDay(sentAt)} ${formatEventTime(sentAt)}`}</div>}
    </div>
  );
}

export function FlashScreen({ myUserId }) {
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null); // null | "new" | une anecdote
  const [filter, setFilter] = useState("all");

  const refresh = () =>
    loadFlashInfos().then((r) => {
      if (r.error) setLoadError(r.error);
      else {
        setLoadError(null);
        setItems(r.items);
      }
    });
  useEffect(() => {
    refresh();
  }, []);

  if (editing) {
    return (
      <FlashForm
        key={editing === "new" ? "new" : editing.id}
        item={editing === "new" ? null : editing}
        myUserId={myUserId}
        onClose={() => setEditing(null)}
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

  const now = new Date();
  // Une ligne du tableau = l'anecdote (`_item`, telle que la base la renvoie) + les valeurs qui servent à trier et à chercher.
  const rows = (items || [])
    .map((i) => ({ ...i, _item: i, state: flashStatus(i, now), push: flashPushState(i, now), category_label: i.categories.map((c) => FLASH_CATEGORY[c].label).join(", ") }))
    .filter((r) => filter === "all" || r.state === filter);

  const columns = [
    {
      key: "publish_at",
      label: "Publication",
      render: (r) => (
        <div style={{ whiteSpace: "nowrap" }}>
          <div style={{ fontSize: "13px", fontWeight: 700, color: INK }}>{formatEventDateLine(r.publish_at)}</div>
          <div style={{ fontSize: "12px", color: MUTED, fontVariantNumeric: "tabular-nums" }}>{formatEventTime(r.publish_at)}</div>
        </div>
      ),
    },
    {
      key: "title",
      label: "Anecdote",
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.title}</div>
          <div data-flash-tags style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "4px" }}>
            {[...r.categories.map((c) => FLASH_CATEGORY[c].label), ...r.entity_names].map((t, n) => (
              <span key={`${n}-${t}`} style={{ background: "#1E3047", borderRadius: "999px", padding: "1px 8px", fontSize: "10.5px", fontWeight: 600, color: MUTED, whiteSpace: "nowrap" }}>
                {t}
              </span>
            ))}
            {r.place_name && (
              <span data-flash-place-tag style={{ background: "#1E3047", borderRadius: "999px", padding: "1px 8px", fontSize: "10.5px", fontWeight: 600, color: CYAN, whiteSpace: "nowrap" }}>
                {r.place_name} {r.radius_km} km
              </span>
            )}
          </div>
        </div>
      ),
    },
    { key: "push", label: "Push", render: (r) => <PushCell item={r._item} /> },
    { key: "state", label: "Statut", render: (r) => <StatusPill status={r.state} /> },
  ];

  return (
    <div>
      <div style={{ marginBottom: "24px" }}>
        <PageTitle><BibaName name="BibaFlash" /></PageTitle>
      </div>

      <div style={{ marginBottom: "14px" }}>
        <Segmented value={filter} options={FILTERS} onChange={setFilter} label="Statut" />
      </div>

      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les anecdotes : {loadError}</p>
      ) : !items ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : (
        <DataTable
          key={filter}
          items={rows}
          allColumns={columns}
          forcedKeys={["title", "state"]}
          defaultVisibleKeys={["publish_at", "title", "push", "state"]}
          storageKey="flash"
          defaultSort={{ key: "publish_at", dir: -1 }}
          onRowClick={(r) => setEditing(r._item)}
          onAdd={() => setEditing("new")}
          addLabel="Nouvelle anecdote"
          searchPlaceholder="Rechercher Anecdotes"
          extraSearchFields={(r) => [formatEventDateLine(r.publish_at), FLASH_STATUSES[r.state].label, r.category_label, r.entity_names.join(" "), r.place_name || "", r.body]}
          filterKey={filter}
          rowProps={(r) => ({ "data-flash-row": r.id })}
        />
      )}
    </div>
  );
}
