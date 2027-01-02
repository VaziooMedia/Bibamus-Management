import React, { useState, useEffect } from "react";
import { loadReports, resolveReport, dismissReport, archiveReportedEntity, confirmDuplicate, loadEntityDetail, hidePulseContent, keepPulseContent, hideReportedEvent, hideReportedPrivateEvent, restoreReportedPrivateEvent, hideReportedMeet, restoreReportedMeet } from "../data/sharedDirectories.js";
import { eventPlaceLines, formatEventDateLine, formatEventTime, eventHasEndHour } from "../data/events.js";
import { EventForm } from "./EventsScreen.jsx";
import { PageTitle } from "./PageTitle.jsx";
import { STATUSES } from "./StatusSelector.jsx";
import { DRINK_TYPES } from "./DrinkDetailPanel.jsx";
import { VenueDetailPanel } from "./VenueDetailPanel.jsx";
import { DrinkDetailPanel } from "./DrinkDetailPanel.jsx";
import { BreweryDetailPanel } from "./BreweryDetailPanel.jsx";
import { BrandDetailPanel } from "./BrandDetailPanel.jsx";
import { ShopDetailPanel } from "./ShopDetailPanel.jsx";

const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label || key;
const drinkTypeLabel = (key) => DRINK_TYPES.find((t) => t.code === key)?.fr || key;

const REASON_LABELS = {
  suggestion: "Suggestion de modification",
  closed_permanently: "Établissement fermé définitivement",
  wrong_info: "Information(s) incorrecte(s)",
  duplicate: "Fiche en double",
  inappropriate: "Contenu inapproprié",
  spam: "Spam ou publicité",
  harassment: "Harcèlement ou propos blessants",
  personal_info: "Photo ou information personnelle sans accord",
  cancelled: "Événement annulé",
  // BibaMeet (script SQL 4 de BibaMeet) : les trois raisons d'un signalement de rencontre (« Contenu inapproprié » et « Autre raison » existent déjà plus haut).
  unsafe: "Comportement inquiétant",
  // Posé par le serveur (script 36) : l'organisateur d'un événement privé masqué l'a modifié, la modération le réexamine.
  edited_after_hide: "Modifié par l'organisateur après masquage",
  other: "Autre raison",
};

// « Fermé définitivement » s'écrit selon la fiche : un établissement ou un shop.
const reasonLabel = (r) => (r.reason === "closed_permanently" && r.entity_type === "shop" ? "Shop fermé définitivement" : REASON_LABELS[r.reason] || r.reason);

const ENTITY_TYPE_LABELS = { venue: "Établissement", drink: "Produit", brand: "Marque", producer: "Producteur", shop: "Shop", pulse_event: "Publication", pulse_comment: "Commentaire", event: "Événement", private_event: "Événement privé", meet_proposal: "Rencontre" };

// Aperçu compact d'une fiche (photo + nom + détails spécifiques au type) — juste pour situer le
// signalement d'un coup d'œil. L'action se fait via "Ouvrir la fiche complète" (le vrai
// panneau d'édition, identique à celui de la Database), pas ici.
function EntityPreview({ entityType, details, onOpen, keeperControl }) {
  if (!details) {
    return <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic" }}>{entityType === "event" ? "Événement introuvable (peut-être déjà supprimé)." : "Fiche introuvable (peut-être déjà supprimée)."}</p>;
  }
  const photo = details.cover_photo_url || details.profile_photo_url || details.main_photo_url || details.logo_url || details.image_url;
  const isCertified = ["bibamus", "producteur"].includes(details.certification_level);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "10px", background: "#0D1B2A", borderRadius: "8px" }}>
      <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
        <div style={{ width: "48px", height: "48px", borderRadius: "8px", background: "#28405C", flexShrink: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {photo ? <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ color: "#8792A6", fontSize: "18px" }}>—</span>}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ fontWeight: 700, color: "#F2F2E8", margin: 0, fontSize: "13.5px" }}>
            {details.name || details.title} {isCertified && <span style={{ color: "#39FF66", fontSize: "11px" }}>🛡️ Certifiée</span>}
          </p>
          {entityType === "venue" && (
            <p style={{ fontSize: "11.5px", color: "#8792A6", margin: "8px 0 0" }}>
              {[details.street_name, details.street_number].filter(Boolean).join(" ")}
              {details.city ? `, ${details.city}` : ""}
            </p>
          )}
          {entityType === "drink" && <p style={{ fontSize: "11.5px", color: "#8792A6", margin: "8px 0 0" }}>{drinkTypeLabel(details.type)}</p>}
          {entityType === "producer" && <p style={{ fontSize: "11.5px", color: "#8792A6", margin: "8px 0 0" }}>{details.country}</p>}
          {entityType === "shop" && (
            <p style={{ fontSize: "11.5px", color: "#8792A6", margin: "8px 0 0" }}>
              {details.has_store ? [[details.street_name, details.street_number].filter(Boolean).join(" "), details.city].filter(Boolean).join(", ") || "Magasin" : "En ligne"}
              {details.has_store && details.has_online ? " · aussi en ligne" : ""}
            </p>
          )}
          {entityType === "event" && (
            <p style={{ fontSize: "11.5px", color: "#8792A6", margin: "8px 0 0" }}>
              {formatEventDateLine(details.starts_at)}
              {" · "}
              {eventHasEndHour(details) ? `${formatEventTime(details.starts_at)} → ${formatEventTime(details.ends_at)}` : `À partir de ${formatEventTime(details.starts_at)}`}
              {(() => {
                const place = eventPlaceLines({ ...details, venue: details.venue });
                return place.name ? ` · ${place.name}${place.city ? `, ${place.city}` : ""}` : "";
              })()}
            </p>
          )}
          <p style={{ fontSize: "11px", color: entityType === "event" && details.status === "hidden" ? "#FFB020" : "#8792A6", margin: "8px 0 0" }}>
            Statut : {entityType === "event" ? (details.status === "hidden" ? "Masqué" : "Publié") : statusLabel(details.status)}
          </p>
        </div>
        {onOpen && (
          <button
            onClick={onOpen}
            title="Ouvrir la fiche complète"
            aria-label="Ouvrir la fiche complète"
            style={{
              width: "28px",
              height: "28px",
              borderRadius: "50%",
              border: "2px solid #39FF66",
              background: "none",
              cursor: "pointer",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#39FF66" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 6 15 12 9 18" />
            </svg>
          </button>
        )}
      </div>
      {keeperControl && (
        <button
          onClick={keeperControl.onSelect}
          style={{
            padding: "7px",
            borderRadius: "6px",
            border: `2px solid ${keeperControl.selected ? "#39FF66" : "#28405C"}`,
            background: keeperControl.selected ? "#39FF66" : "none",
            color: keeperControl.selected ? "#0D1B2A" : "#F2F2E8",
            fontWeight: 700,
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          {keeperControl.selected ? "✓ Fiche à conserver" : "Conserver celle-ci"}
        </button>
      )}
    </div>
  );
}

const PULSE_ACTION_LABELS = { drink_checked: "Check", venue_visit: "Visite", product_discovered: "Découverte" };
const PULSE_VISIBILITY_LABELS = { public: "Publique", relations: "Bibax uniquement", private: "Privée" };

// Aperçu d'une publication ou d'un commentaire signalé : auteur, date, contenu, et surtout son
// état actuel (visible / masqué, et par qui) — c'est ce qui décide des boutons proposés.
function PulsePreview({ report }) {
  const d = report.pulseDetails;
  if (!d) {
    return <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", marginBottom: "12px" }}>Contenu introuvable (peut-être déjà supprimé).</p>;
  }
  const author = [d.author_name, d.author_last_name].filter(Boolean).join(" ") || "Quelqu'un";
  const state = !d.is_hidden ? "Visible" : d.hidden_by === "moderation" ? "Masqué par la modération" : d.hidden_by === "author" ? "Masqué par son auteur" : "Masqué";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "10px", background: "#0D1B2A", borderRadius: "8px", marginBottom: "12px" }}>
      <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
        <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "#28405C", flexShrink: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {d.author_avatar_url ? <img src={d.author_avatar_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ color: "#8792A6", fontSize: "14px" }}>—</span>}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ fontWeight: 700, color: "#F2F2E8", margin: 0, fontSize: "13px" }}>{author}</p>
          <p style={{ fontSize: "11px", color: "#8792A6", margin: "4px 0 0" }}>{d.created_at ? d.created_at.slice(0, 10) : ""}</p>
        </div>
      </div>
      {report.entity_type === "pulse_event" ? (
        <>
          <p style={{ fontSize: "12.5px", color: "#F2F2E8", margin: 0 }}>
            {PULSE_ACTION_LABELS[d.event_type] || "Activité"} @ <strong style={{ color: "#39FF66" }}>{d.objectName || "(fiche introuvable)"}</strong>
            {d.venueName && d.object_type !== "venue" ? " — " + d.venueName : ""}
          </p>
          <p style={{ fontSize: "11px", color: "#8792A6", margin: 0 }}>Visibilité : {PULSE_VISIBILITY_LABELS[d.visibility] || d.visibility}</p>
        </>
      ) : (
        <p style={{ fontSize: "12px", color: "#F2F2E8", margin: 0, fontStyle: "italic" }}>"{d.body}"</p>
      )}
      <p style={{ fontSize: "11px", color: d.is_hidden ? "#FF3B4E" : "#8792A6", margin: 0, fontWeight: 700 }}>{state}</p>
    </div>
  );
}

// Aperçu d'un événement PRIVÉ signalé (SQL 33) : la copie faite par le serveur à l'instant du signalement (ce que l'organisateur avait écrit, même s'il l'a modifié depuis), l'image lue en direct tant que
// l'événement existe, le nombre de personnes qui l'ont signalé, et son état actuel (c'est lui qui décide des boutons proposés). La modération ne voit aucun autre événement privé.
const PRIVATE_EVENT_STATES = { active: "Visible", cancelled: "Annulé (visible de ses invités)", hidden: "Masqué par la modération" };
function privateEventWhen(copy) {
  if (!copy || !copy.starts_at) return "";
  const start = formatEventTime(copy.starts_at);
  if (!copy.ends_at) return `${formatEventDateLine(copy.starts_at)} · À partir de ${start}`;
  const sameDay = formatEventDateLine(copy.starts_at) === formatEventDateLine(copy.ends_at);
  return `${formatEventDateLine(copy.starts_at)} · ${start} → ${sameDay ? "" : formatEventDateLine(copy.ends_at) + " · "}${formatEventTime(copy.ends_at)}`;
}
function PrivateEventPreview({ report }) {
  const d = report.privateEventPreview;
  if (!d || !d.copy) {
    return <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", marginBottom: "12px" }}>Copie introuvable (signalement antérieur à la copie, ou lecture impossible).</p>;
  }
  const c = d.copy;
  const place = [c.venue_name, c.place_text].filter(Boolean)[0] || "";
  const organizer = [c.organizer_name, c.organizer_code ? `(${c.organizer_code})` : ""].filter(Boolean).join(" ");
  const isReview = Boolean(c.review);
  const state = !d.event_exists ? "Événement supprimé" : PRIVATE_EVENT_STATES[d.event_status] || d.event_status;
  const stateColor = !d.event_exists ? "#8792A6" : d.event_status === "hidden" ? "#FF3B4E" : "#8792A6";
  const lines = [
    ["Quand", privateEventWhen(c)],
    ["Lieu", place],
    ["Organisateur", organizer],
    ["Invités", c.invitees_count != null ? String(c.invitees_count) : ""],
  ].filter(([, value]) => value);
  return (
    <div data-private-event-preview style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "10px", background: "#0D1B2A", borderRadius: "8px", marginBottom: "12px" }}>
      {d.event_exists && d.event_image_url && <img src={d.event_image_url} alt="" style={{ width: "100%", aspectRatio: "3 / 1", objectFit: "cover", borderRadius: "6px" }} />}
      <p style={{ fontWeight: 700, color: "#F2F2E8", margin: 0, fontSize: "13.5px", overflowWrap: "anywhere" }}>{c.title}</p>
      {lines.map(([label, value]) => (
        <p key={label} style={{ fontSize: "11.5px", color: "#8792A6", margin: 0, overflowWrap: "anywhere" }}>
          {label} : <span style={{ color: "#F2F2E8" }}>{value}</span>
        </p>
      ))}
      {c.description && <p style={{ fontSize: "12px", color: "#F2F2E8", margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{c.description}</p>}
      <p style={{ fontSize: "10.5px", color: "#8792A6", margin: 0, fontStyle: "italic" }}>
        {isReview ? "Contenu tel que l'organisateur l'a modifié (sa dernière modification)." : "Contenu tel qu'il était au moment du signalement."}
      </p>
      {d.reports_count > 0 && (
        <p style={{ fontSize: "11px", color: "#8792A6", margin: 0 }}>
          Signalé par {d.reports_count} {d.reports_count > 1 ? "personnes" : "personne"}
        </p>
      )}
      <p data-private-event-state style={{ fontSize: "11px", color: stateColor, margin: 0, fontWeight: 700 }}>
        {state}
        {d.event_exists && d.event_status === "hidden" && d.hidden_at ? ` (le ${d.hidden_at.slice(0, 10)})` : ""}
      </p>
    </div>
  );
}

// Aperçu d'une rencontre BibaMeet signalée (script SQL 4 de BibaMeet) : la copie faite par le serveur à l'instant du signalement (lieu, moment, intention, mot, places), qui signale qui, le nombre de personnes qui
// l'ont signalée, et l'état actuel de la rencontre (c'est lui qui décide des boutons proposés). La modération ne voit aucune autre rencontre.
const MEET_INTENT_LABELS = { amical: "Amical", pro: "Pro", rencard: "Rencard" };
const MEET_ROLE_LABELS = { viewer: "la voyait dans sa liste", requester: "avait demandé à venir", partant: "partant accepté", author: "auteur de la proposition" };
function meetPerson(p) {
  if (!p) return "";
  const name = [p.name, p.last_name].filter(Boolean).join(" ") || "(compte supprimé)";
  return p.code ? `${name} (${p.code})` : name;
}
function MeetPreview({ report }) {
  const d = report.meetPreview;
  if (!d) {
    return <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", marginBottom: "12px" }}>Copie introuvable (la rencontre a été supprimée depuis, ou lecture impossible).</p>;
  }
  const state = d.hidden ? (d.status === "cancelled" ? "Masquée (et annulée par son auteur)" : "Masquée") : d.status === "cancelled" ? "Annulée par son auteur" : d.status === "full" ? "Visible (complète)" : "Visible (ouverte)";
  const lines = [
    ["Quand", d.starts_at ? `${formatEventDateLine(d.starts_at)} · ${formatEventTime(d.starts_at)}` : ""],
    ["Intention", [MEET_INTENT_LABELS[d.intent] || d.intent, d.no_alcohol ? "sans alcool" : ""].filter(Boolean).join(", ")],
    ["Places", d.seats != null ? String(d.seats) : ""],
    ["Signalant", d.reporter ? `${meetPerson(d.reporter)}${MEET_ROLE_LABELS[d.reporter_role] ? ", " + MEET_ROLE_LABELS[d.reporter_role] : ""}` : ""],
    ["Personne signalée", meetPerson(d.reported)],
  ].filter(([, value]) => value);
  return (
    <div data-meet-preview style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "10px", background: "#0D1B2A", borderRadius: "8px", marginBottom: "12px" }}>
      <p style={{ fontWeight: 700, color: "#F2F2E8", margin: 0, fontSize: "13.5px", overflowWrap: "anywhere" }}>{d.venue_name ? `Verre à ${d.venue_name}` : "Verre"}</p>
      {lines.map(([label, value]) => (
        <p key={label} style={{ fontSize: "11.5px", color: "#8792A6", margin: 0, overflowWrap: "anywhere" }}>
          {label} : <span style={{ color: "#F2F2E8" }}>{value}</span>
        </p>
      ))}
      {d.note && <p style={{ fontSize: "12px", color: "#F2F2E8", margin: 0, whiteSpace: "pre-line", overflowWrap: "anywhere", fontStyle: "italic" }}>"{d.note}"</p>}
      <p style={{ fontSize: "10.5px", color: "#8792A6", margin: 0, fontStyle: "italic" }}>Contenu tel qu'il était au moment du signalement.</p>
      {d.reporters_count > 0 && (
        <p style={{ fontSize: "11px", color: "#8792A6", margin: 0 }}>
          Signalée par {d.reporters_count} {d.reporters_count > 1 ? "personnes" : "personne"}
        </p>
      )}
      <p data-meet-state style={{ fontSize: "11px", color: d.hidden ? "#FF3B4E" : "#8792A6", margin: 0, fontWeight: 700 }}>
        {state}
      </p>
    </div>
  );
}

const TABS = [
  { key: "pending", label: "À traiter" },
  { key: "archived", label: "Archivés" },
  { key: "resolved", label: "Traités" },
  { key: "dismissed", label: "Ignorés" },
];

export function ReportsScreen({ myUserId }) {
  const [tab, setTab] = useState("pending");
  const [reports, setReports] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  // Fiche complète actuellement ouverte en édition — { entityType, data } ou null.
  const [openEntity, setOpenEntity] = useState(null);
  // Quelle fiche garder, par signalement — aucune présumée par défaut, un choix explicite est
  // requis avant de pouvoir confirmer un doublon.
  const [keeperChoice, setKeeperChoice] = useState({});
  // La raison facultative saisie avant de masquer un événement privé (script 34, décidé par Mehdi le 2026-12-27), par signalement ; elle est transmise à l'organisateur seulement.
  const [hideReason, setHideReason] = useState({});

  const refresh = () => loadReports(tab).then(setReports);
  useEffect(() => {
    setReports(null);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleResolve = async (id) => {
    setBusyId(id);
    await resolveReport(id);
    setBusyId(null);
    refresh();
  };

  const handleDismiss = async (id) => {
    setBusyId(id);
    await dismissReport(id);
    setBusyId(null);
    refresh();
  };

  const handleArchive = async (report) => {
    setBusyId(report.id);
    const result = await archiveReportedEntity(report.id, report.entity_type, report.entity_id);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  const handleConfirmDuplicate = async (report) => {
    const keeperId = keeperChoice[report.id];
    const loserId = keeperId === report.entity_id ? report.duplicate_of_id : report.entity_id;
    const loserDetails = loserId === report.entity_id ? report.entityDetails : report.duplicateDetails;
    if (loserDetails && ["bibamus", "producteur"].includes(loserDetails.certification_level)) {
      alert("Cette fiche est certifiée — elle ne peut pas être marquée comme doublon.");
      return;
    }
    setBusyId(report.id);
    const result = await confirmDuplicate(report.id, report.entity_type, loserId, keeperId);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  // Un événement signalé : on le masque (réversible depuis l'écran « BibaCal ») ; les signalements en attente sur lui sont traités ensemble.
  const handleHideEvent = async (report) => {
    setBusyId(report.id);
    const result = await hideReportedEvent(report.entity_id);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  // Événement privé (SQL 33). Une confirmation avant chaque action : masquer prévient l'organisateur et retire aux invités leurs notifications sur l'événement (elles ne reviennent pas au rétablissement).
  const handleHidePrivateEvent = async (report) => {
    const reason = (hideReason[report.id] || "").trim();
    if (!window.confirm("Masquer cet événement privé ?\nL'organisateur sera prévenu" + (reason ? " et recevra votre raison." : " (sans raison).") + " Les invités ne le verront plus et leurs notifications à son sujet seront retirées.")) return;
    setBusyId(report.id);
    const result = await hideReportedPrivateEvent(report.entity_id, reason);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    setHideReason((prev) => {
      const next = { ...prev };
      delete next[report.id];
      return next;
    });
    refresh();
  };

  // Garder masqué (script 36) : l'organisateur a modifié son événement masqué ; la modération le garde masqué. Il reçoit à nouveau la raison (la nouvelle si elle est donnée, sinon l'ancienne).
  const handleKeepPrivateEventHidden = async (report) => {
    const reason = (hideReason[report.id] || "").trim();
    if (!window.confirm("Garder cet événement privé masqué ?\nL'organisateur est prévenu qu'il reste masqué, " + (reason ? "avec votre nouvelle raison." : "avec la raison précédente."))) return;
    setBusyId(report.id);
    const result = await hideReportedPrivateEvent(report.entity_id, reason);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    setHideReason((prev) => {
      const next = { ...prev };
      delete next[report.id];
      return next;
    });
    refresh();
  };

  const handleRestorePrivateEvent = async (report) => {
    if (!window.confirm("Rétablir cet événement privé ?\nL'organisateur en est prévenu. Ses invités le revoient. Les notifications retirées au masquage ne reviennent pas.")) return;
    setBusyId(report.id);
    const result = await restoreReportedPrivateEvent(report.entity_id, { dismissPending: tab === "pending" });
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  // Rencontre BibaMeet. Une confirmation avant chaque action : masquer ferme la conversation et retire le jour J ; l'auteur est prévenu quand la proposition est ouverte ou complète.
  const handleHideMeet = async (report) => {
    if (!window.confirm("Masquer cette rencontre ?\nElle disparaît des listes, sa conversation se ferme et le jour J n'est plus proposé. L'auteur est prévenu si sa proposition est ouverte ou complète. Les partants ne reçoivent rien.")) return;
    setBusyId(report.id);
    const result = await hideReportedMeet(report.entity_id);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  const handleRestoreMeet = async (report) => {
    if (!window.confirm("Rétablir cette rencontre ?\nElle revient dans les listes, sa conversation se rouvre et le jour J est de nouveau proposé. L'auteur en est prévenu si sa proposition est ouverte ou complète.")) return;
    setBusyId(report.id);
    const result = await restoreReportedMeet(report.entity_id, { dismissPending: tab === "pending" });
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  const handlePulseHide = async (report) => {
    setBusyId(report.id);
    const result = await hidePulseContent(report.entity_type, report.entity_id);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    refresh();
  };

  const handlePulseKeep = async (report) => {
    setBusyId(report.id);
    const result = await keepPulseContent(report.entity_type, report.entity_id);
    setBusyId(null);
    if (result.error) {
      alert("Erreur : " + result.error);
      return;
    }
    if (result.note) alert(result.note);
    refresh();
  };

  const handleOpenEntity = async (entityType, entityId) => {
    const data = await loadEntityDetail(entityType, entityId);
    if (!data) {
      alert("Impossible de charger cette fiche.");
      return;
    }
    setOpenEntity({ entityType, data });
  };

  const handleEntitySaved = () => {
    setOpenEntity(null);
    refresh();
  };

  // Un événement s'ouvre dans son formulaire complet (celui de l'écran « BibaCal »), en pleine page ; en le refermant on revient ici.
  if (openEntity?.entityType === "event") {
    const back = () => {
      setOpenEntity(null);
      refresh();
    };
    return <EventForm key={openEntity.data.id} event={openEntity.data} myUserId={myUserId} onClose={back} onSaved={back} onDeleted={back} />;
  }

  return (
    <div>
      <PageTitle>Signalements</PageTitle>

      <div style={{ display: "flex", gap: "8px", marginTop: "28px", marginBottom: "20px" }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              padding: "8px 16px",
              borderRadius: "8px",
              border: `2px solid ${tab === t.key ? "#39FF66" : "#28405C"}`,
              background: tab === t.key ? "#39FF66" : "none",
              color: tab === t.key ? "#0D1B2A" : "#F2F2E8",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!reports ? (
        <p style={{ color: "#8792A6" }}>Chargement...</p>
      ) : reports.length === 0 ? (
        <p style={{ color: "#8792A6", fontSize: "13px" }}>Aucun signalement dans cette catégorie.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "12px" }}>
          {reports.map((r) => {
            const expanded = expandedId === r.id;
            const isPulse = r.entity_type === "pulse_event" || r.entity_type === "pulse_comment";
            const isPrivateEvent = r.entity_type === "private_event";
            // Un événement privé se juge sur sa copie (pas sur une fiche) : même dépliant que le Pulse, « Voir le contenu ».
            // Une rencontre BibaMeet se juge aussi sur sa copie : même dépliant, « Voir le contenu ».
            const isMeet = r.entity_type === "meet_proposal";
            const showsContent = isPulse || isPrivateEvent || isMeet;
            const mp = r.meetPreview;
            const meetHidden = isMeet && mp && mp.hidden;
            const meetHideable = isMeet && mp && !mp.hidden;
            const pe = r.privateEventPreview;
            const privateHidden = isPrivateEvent && pe && pe.event_exists && pe.event_status === "hidden";
            const privateHideable = isPrivateEvent && pe && pe.event_exists && pe.event_status !== "hidden";
            // Une modification de l'organisateur sur son événement masqué (script 36) : la modération le rétablit ou le garde masqué.
            const isReview = isPrivateEvent && r.reason === "edited_after_hide";
            const privateKeepable = isReview && privateHidden && tab === "pending";
            return (
              <div key={r.id} data-report={r.id} style={{ background: "#16273D", borderRadius: "8px", padding: "10px 12px", width: "320px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "#F2F2E8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.entityName}</span>
                  <span style={{ fontSize: "10px", color: "#8792A6", flexShrink: 0 }}>{r.created_at ? r.created_at.slice(0, 10) : ""}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginTop: "14px" }}>
                  <span style={{ fontSize: "11px", color: "#39FF66", fontWeight: 700 }}>{reasonLabel(r)}</span>
                  <span style={{ fontSize: "10px", color: "#8792A6", textTransform: "uppercase", fontWeight: 700, flexShrink: 0 }}>{ENTITY_TYPE_LABELS[r.entity_type] || r.entity_type}</span>
                </div>

                <div style={{ borderTop: "1px solid #28405C", margin: "10px 0" }} />

                {r.comment && <p style={{ fontSize: "11.5px", color: "#F2F2E8", margin: "4px 0 0", fontStyle: "italic" }}>"{r.comment}"</p>}
                {!isReview && !(isMeet && mp) && <p style={{ fontSize: "10px", color: "#8792A6", margin: "10px 0 0" }}>Signalé par : {r.reported_by || "(anonymisé)"}</p>}

                <button
                  onClick={() => setExpandedId(expanded ? null : r.id)}
                  style={{ background: "none", border: "none", color: "#39FF66", fontSize: "11.5px", fontWeight: 700, cursor: "pointer", padding: 0, marginTop: "18px", marginBottom: "14px" }}
                >
                  {expanded ? (showsContent ? "▼ Réduire" : "▼ Masquer la fiche") : showsContent ? "▶ Voir le contenu" : "▶ Voir la fiche"}
                </button>

                {expanded && isPulse && <PulsePreview report={r} />}
                {expanded && isPrivateEvent && <PrivateEventPreview report={r} />}
                {expanded && isMeet && <MeetPreview report={r} />}

                {expanded && !showsContent && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "12px" }}>
                    <EntityPreview
                      entityType={r.entity_type}
                      details={r.entityDetails}
                      onOpen={() => handleOpenEntity(r.entity_type, r.entity_id)}
                      keeperControl={
                        r.reason === "duplicate" && r.duplicate_of_id
                          ? { selected: keeperChoice[r.id] === r.entity_id, onSelect: () => setKeeperChoice((prev) => ({ ...prev, [r.id]: r.entity_id })) }
                          : null
                      }
                    />
                    {r.reason === "duplicate" && (
                      <>
                        <p style={{ fontSize: "11px", color: "#8792A6", margin: 0, textAlign: "center" }}>signalée comme doublon de</p>
                        <EntityPreview
                          entityType={r.entity_type}
                          details={r.duplicateDetails}
                          onOpen={() => handleOpenEntity(r.entity_type, r.duplicate_of_id)}
                          keeperControl={
                            r.duplicate_of_id
                              ? { selected: keeperChoice[r.id] === r.duplicate_of_id, onSelect: () => setKeeperChoice((prev) => ({ ...prev, [r.id]: r.duplicate_of_id })) }
                              : null
                          }
                        />
                      </>
                    )}
                  </div>
                )}

                {tab === "pending" && isPulse ? (
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      onClick={() => handlePulseHide(r)}
                      disabled={busyId === r.id}
                      style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                    >
                      {r.pulseDetails?.is_hidden ? "Confirmer le masquage" : "Masquer"}
                    </button>
                    <button
                      onClick={() => handlePulseKeep(r)}
                      disabled={busyId === r.id}
                      style={{ flex: 1, background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                    >
                      {r.pulseDetails?.is_hidden ? "Rétablir" : "Ignorer"}
                    </button>
                  </div>
                ) : tab === "pending" ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {isPrivateEvent && (privateHideable || privateKeepable) && (
                      <>
                        <label htmlFor={`hide-reason-${r.id}`} style={{ fontSize: "11px", color: "#8792A6" }}>
                          {privateKeepable ? "Nouvelle raison (facultative, vue par l'organisateur ; sinon l'ancienne est gardée)" : "Raison du masquage (facultative, vue par l'organisateur)"}
                        </label>
                        <input
                          id={`hide-reason-${r.id}`}
                          data-hide-reason={r.id}
                          value={hideReason[r.id] || ""}
                          maxLength={200}
                          onChange={(e) => setHideReason((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          style={{ width: "100%", boxSizing: "border-box", background: "#0D1B2A", border: "2px solid #28405C", borderRadius: "6px", padding: "6px 8px", fontSize: "11.5px", color: "#F2F2E8", fontFamily: "inherit" }}
                        />
                      </>
                    )}
                    {r.reason === "duplicate" && r.duplicate_of_id && !keeperChoice[r.id] && (
                      <p style={{ fontSize: "11.5px", color: "#8792A6", margin: 0 }}>▶ Dépliez la fiche ci-dessus et choisissez laquelle conserver avant de confirmer le doublon.</p>
                    )}
                    <div style={{ display: "flex", gap: "6px" }}>
                      {r.reason === "duplicate" && r.duplicate_of_id && (
                        <button
                          onClick={() => handleConfirmDuplicate(r)}
                          disabled={busyId === r.id || !keeperChoice[r.id]}
                          style={{
                            flex: 1,
                            background: "#00C8FF",
                            border: "none",
                            borderRadius: "6px",
                            padding: "6px",
                            fontWeight: 700,
                            color: "#0D1B2A",
                            cursor: "pointer",
                            opacity: busyId === r.id || !keeperChoice[r.id] ? 0.4 : 1,
                            fontSize: "11px",
                          }}
                        >
                          Confirmer le doublon
                        </button>
                      )}
                    {isMeet ? (
                      // Une rencontre ne s'archive pas : on la masque (les listes ne la montrent plus, sa conversation se ferme, l'auteur est prévenu) ou, déjà masquée, on la rétablit. Rien à faire si elle a disparu ou si la copie est illisible ; « Traité » et « Ignorer » ne touchent jamais la rencontre.
                      <>
                        {meetHideable && (
                          <button
                            onClick={() => handleHideMeet(r)}
                            disabled={busyId === r.id}
                            style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                          >
                            Masquer
                          </button>
                        )}
                        {meetHidden && (
                          <button
                            onClick={() => handleRestoreMeet(r)}
                            disabled={busyId === r.id}
                            style={{ flex: 1, background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                          >
                            Rétablir
                          </button>
                        )}
                      </>
                    ) : isPrivateEvent ? (
                      // Un événement privé ne s'archive pas : on le masque (les invités ne le voient plus, l'organisateur est prévenu) ou, déjà masqué, on le rétablit. Rien à faire s'il a disparu ou si la copie est illisible.
                      <>
                        {privateHideable && (
                          <button
                            onClick={() => handleHidePrivateEvent(r)}
                            disabled={busyId === r.id}
                            style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                          >
                            Masquer
                          </button>
                        )}
                        {privateKeepable && (
                          <button
                            onClick={() => handleKeepPrivateEventHidden(r)}
                            disabled={busyId === r.id}
                            style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                          >
                            Garder masqué
                          </button>
                        )}
                        {privateHidden && (
                          <button
                            onClick={() => handleRestorePrivateEvent(r)}
                            disabled={busyId === r.id}
                            style={{ flex: 1, background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                          >
                            Rétablir
                          </button>
                        )}
                      </>
                    ) : r.entity_type === "event" ? (
                      // Un événement ne s'archive pas : on le masque (il reste dans « BibaCal », où on peut le rétablir). Rien à masquer s'il l'est déjà ou s'il a disparu.
                      r.entityDetails && r.entityDetails.status !== "hidden" && (
                        <button
                          onClick={() => handleHideEvent(r)}
                          disabled={busyId === r.id}
                          style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                        >
                          Masquer
                        </button>
                      )
                    ) : (
                      <button
                        onClick={() => handleArchive(r)}
                        disabled={busyId === r.id}
                        style={{ flex: 1, background: "#800020", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#fff", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                      >
                        Archiver
                      </button>
                    )}
                    {/* Une modification de l'organisateur se règle par « Rétablir » ou « Garder masqué » : il n'y a ni « Traité » ni « Ignorer » (l'organisateur attend une réponse). */}
                    {!privateKeepable && (
                      <>
                        <button
                          onClick={() => handleResolve(r.id)}
                          disabled={busyId === r.id}
                          style={{ flex: 1, background: "#39FF66", border: "none", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#0D1B2A", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                        >
                          Traité
                        </button>
                        <button
                          onClick={() => handleDismiss(r.id)}
                          disabled={busyId === r.id}
                          style={{ flex: 1, background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                        >
                          Ignorer
                        </button>
                      </>
                    )}
                  </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <p style={{ fontSize: "11px", color: "#8792A6", margin: 0 }}>{r.resolved_at ? `Traité le ${r.resolved_at.slice(0, 10)}` : ""}</p>
                    {/* Masquer traite les signalements : le rétablissement se fait donc aussi depuis les autres onglets, tant que l'événement est masqué. */}
                    {privateHidden && (
                      <button
                        onClick={() => handleRestorePrivateEvent(r)}
                        disabled={busyId === r.id}
                        style={{ alignSelf: "flex-start", background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px 12px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                      >
                        Rétablir l'événement
                      </button>
                    )}
                    {meetHidden && (
                      <button
                        onClick={() => handleRestoreMeet(r)}
                        disabled={busyId === r.id}
                        style={{ alignSelf: "flex-start", background: "none", border: "2px solid #28405C", borderRadius: "6px", padding: "6px 12px", fontWeight: 700, color: "#F2F2E8", cursor: "pointer", opacity: busyId === r.id ? 0.6 : 1, fontSize: "11px" }}
                      >
                        Rétablir la rencontre
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {openEntity?.entityType === "venue" && (
        <VenueDetailPanel venue={openEntity.data} onClose={() => setOpenEntity(null)} onSaved={handleEntitySaved} onManageMenu={() => {}} />
      )}
      {openEntity?.entityType === "drink" && <DrinkDetailPanel drink={openEntity.data} onClose={() => setOpenEntity(null)} onSaved={handleEntitySaved} />}
      {openEntity?.entityType === "producer" && <BreweryDetailPanel brewery={openEntity.data} onClose={() => setOpenEntity(null)} onSaved={handleEntitySaved} />}
      {openEntity?.entityType === "brand" && <BrandDetailPanel brand={openEntity.data} onClose={() => setOpenEntity(null)} onSaved={handleEntitySaved} />}
      {openEntity?.entityType === "shop" && <ShopDetailPanel shop={openEntity.data} myUserId={myUserId} onClose={() => setOpenEntity(null)} onSaved={handleEntitySaved} />}
    </div>
  );
}
