// ============================================================
// Accès aux 4 répertoires partagés (établissements, produits,
// brasseries & producteurs, marques) via Supabase.
//
// Contrairement à l'ancien système (un seul gros bloc JSON par
// répertoire, tout réécrit à chaque modification), chaque élément
// est maintenant sa propre ligne dans la base — donc plus besoin
// du filet de sécurité "sauvegarde + récupération automatique"
// qu'on avait mis en place côté Claude : Supabase gère déjà ça
// nativement, et une modification n'affecte plus jamais les autres
// lignes par accident.
// ============================================================

import { supabase } from "../supabaseClient.js";
import { DRINK_TYPE_CODE_TO_LABEL } from "../constants.js";
import { normalizeSearchText } from "../utils.js";
import { loadShopById } from "./shops.js";

/* ---------------- PERMISSIONS CENTRALISÉES ---------------- */

// Miroir côté code de la fonction SQL has_capability() — une seule matrice à consulter pour
// savoir "ce rôle a-t-il cette capacité ?", plutôt que de comparer des rôles un peu partout
// dans l'interface. À tenir à jour en même temps que la fonction SQL équivalente.
const CAPABILITY_MATRIX = {
  view_reports: ["moderator", "admin", "super_admin"],
  resolve_reports: ["moderator", "admin", "super_admin"],
  block_users: ["admin", "super_admin"],
  manage_admins: ["super_admin"],
  manage_database: ["admin", "super_admin"],
  view_all_statuses: ["moderator", "admin", "super_admin"],
  moderate_content: ["moderator", "admin", "super_admin"],
};

/* ---------------- SIGNALEMENTS ---------------- */

const ENTITY_TABLE_BY_TYPE = { venue: "public_venues", drink: "drinks_directory", brand: "brands_directory", producer: "breweries_directory", shop: "shops_directory", event: "events_directory" };
const ENTITY_SELECT_FIELDS = {
  venue: "id, name, street_name, street_number, city, cover_photo_url, profile_photo_url, status, certification_level",
  drink: "id, name, type, photo_url, status, certification_level",
  brand: "id, name, logo_url, status, certification_level",
  producer: "id, name, country, profile_photo_url, cover_photo_url, status, certification_level",
  shop: "id, name, has_store, has_online, street_name, street_number, city, country, profile_photo_url, cover_photo_url, status",
  // Un événement de BibaCal (signalements acceptés depuis le SQL 10) : son titre tient lieu de nom ; le nom du lieu de BibAtlas est ajouté à part (voir loadReports).
  event: "id, title, starts_at, ends_at, time_mode, venue_id, place_name, place_city, image_url, status",
};

// Événements PRIVÉS signalés (SQL 33, décidé par Mehdi le 2026-12-26) : la modération ne lit jamais les tables des événements privés ; elle lit, par signalement, la copie du contenu faite par le serveur à l'instant
// du signalement (titre, description, jour et heure, lieu, organisateur) et l'état actuel de l'événement (`get_private_event_report_preview`, réservée à la modération). Rend { [identifiant du signalement]: aperçu }.
// Un signalement sans aperçu lisible (fonction absente, copie introuvable) n'a pas d'entrée : l'écran le dit.
async function loadPrivateEventReportPreviews(reports) {
  const mine = reports.filter((r) => r.entity_type === "private_event");
  const result = {};
  await Promise.all(
    mine.map(async (r) => {
      const { data, error } = await supabase.rpc("get_private_event_report_preview", { p_report_id: r.id });
      if (error) {
        console.error("loadPrivateEventReportPreviews:", error);
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (row) result[r.id] = row;
    })
  );
  return result;
}

// Rencontres BibaMeet signalées (script SQL 4 de BibaMeet) : la modération ne lit jamais les tables des rencontres ; elle lit, par signalement, la copie de la rencontre faite par le serveur à l'instant du signalement
// (lieu, moment, intention, mot, places), qui signale qui, le nombre de personnes qui l'ont signalée et son état actuel (`get_meet_report_preview`, réservée à la modération). Rend { [identifiant du signalement]: aperçu }.
// Pas d'aperçu (null côté serveur) quand la rencontre a été supprimée depuis : le signalement reste, sans copie.
async function loadMeetReportPreviews(reports) {
  const mine = reports.filter((r) => r.entity_type === "meet_proposal");
  const result = {};
  await Promise.all(
    mine.map(async (r) => {
      const { data, error } = await supabase.rpc("get_meet_report_preview", { p_report_id: r.id });
      if (error) {
        console.error("loadMeetReportPreviews:", error);
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (row) result[r.id] = row;
    })
  );
  return result;
}

// Détails des publications / commentaires signalés (auteur, état, objet concerné) — via une
// fonction serveur réservée aux modérateurs : la lecture directe des tables du Pulse ne leur est
// pas garantie, surtout pour un contenu déjà masqué.
async function loadPulseReportDetails(reports) {
  const eventIds = reports.filter((r) => r.entity_type === "pulse_event").map((r) => r.entity_id);
  const commentIds = reports.filter((r) => r.entity_type === "pulse_comment").map((r) => r.entity_id);
  const byKey = {};
  if (eventIds.length === 0 && commentIds.length === 0) return byKey;

  const { data, error } = await supabase.rpc("get_pulse_moderation_details", { p_event_ids: eventIds, p_comment_ids: commentIds });
  if (error) {
    console.error("loadPulseReportDetails:", error);
    return byKey;
  }
  const rows = data || [];

  // Noms des objets concernés par les publications (produit, lieu, producteur, marque).
  const idsByTable = {};
  const addObject = (type, id) => {
    const table = ENTITY_TABLE_BY_TYPE[type];
    if (!table || !id) return;
    (idsByTable[table] = idsByTable[table] || new Set()).add(id);
  };
  rows.forEach((row) => {
    if (row.kind !== "event") return;
    addObject(row.object_type, row.object_id);
    addObject("venue", row.venue_id);
  });
  const nameById = {};
  await Promise.all(
    Object.entries(idsByTable).map(async ([table, ids]) => {
      const { data: named } = await supabase.from(table).select("id, name").in("id", Array.from(ids));
      (named || []).forEach((n) => (nameById[n.id] = n.name));
    })
  );

  rows.forEach((row) => {
    byKey[row.kind + ":" + row.id] = { ...row, objectName: nameById[row.object_id] || null, venueName: nameById[row.venue_id] || null };
  });
  return byKey;
}

export async function loadReports(status = "pending") {
  const { data: reports, error } = await supabase.from("entity_reports").select("*").eq("status", status).order("created_at", { ascending: false });
  if (error) {
    console.error("loadReports:", error);
    return [];
  }

  // Récupère les détails complets de chaque fiche concernée (et, pour un doublon, de la fiche
  // identifiée aussi) — regroupé par table plutôt qu'une requête par signalement.
  const idsByTable = {};
  const addId = (entityType, id) => {
    const table = ENTITY_TABLE_BY_TYPE[entityType];
    if (!table || !id) return;
    idsByTable[table] = idsByTable[table] || new Set();
    idsByTable[table].add(id);
  };
  reports.forEach((r) => {
    addId(r.entity_type, r.entity_id);
    if (r.duplicate_of_id) addId(r.entity_type, r.duplicate_of_id);
  });

  const detailsById = {};
  await Promise.all(
    Object.entries(idsByTable).map(async ([table, ids]) => {
      const entityType = Object.keys(ENTITY_TABLE_BY_TYPE).find((k) => ENTITY_TABLE_BY_TYPE[k] === table);
      const { data } = await supabase.from(table).select(ENTITY_SELECT_FIELDS[entityType]).in("id", Array.from(ids));
      (data || []).forEach((row) => (detailsById[row.id] = row));
    })
  );

  // Les événements signalés : le nom du lieu de BibAtlas où ils ont lieu (les autres événements ont leur nom d'endroit dans `place_name`).
  const eventVenueIds = Object.values(detailsById).filter((d) => d.venue_id && d.title !== undefined).map((d) => d.venue_id);
  if (eventVenueIds.length > 0) {
    const { data: venues } = await supabase.from("public_venues").select("id, name, city").in("id", Array.from(new Set(eventVenueIds)));
    const venueById = {};
    (venues || []).forEach((v) => (venueById[v.id] = v));
    Object.values(detailsById).forEach((d) => {
      if (d.venue_id && d.title !== undefined) d.venue = venueById[d.venue_id] || null;
    });
  }

  const pulseDetails = await loadPulseReportDetails(reports);
  const privateEventPreviews = await loadPrivateEventReportPreviews(reports);
  const meetPreviews = await loadMeetReportPreviews(reports);

  return reports.map((r) => {
    if (r.entity_type === "meet_proposal") {
      const mp = meetPreviews[r.id] || null;
      return { ...r, entityName: mp && mp.venue_name ? "Verre à " + mp.venue_name : "(rencontre introuvable)", entityDetails: null, duplicateDetails: null, meetPreview: mp };
    }
    if (r.entity_type === "private_event") {
      const pe = privateEventPreviews[r.id] || null;
      return { ...r, entityName: pe && pe.copy && pe.copy.title ? pe.copy.title : "(événement introuvable)", entityDetails: null, duplicateDetails: null, privateEventPreview: pe };
    }
    if (r.entity_type === "pulse_event" || r.entity_type === "pulse_comment") {
      const isEvent = r.entity_type === "pulse_event";
      const pd = pulseDetails[(isEvent ? "event" : "comment") + ":" + r.entity_id] || null;
      const label = isEvent ? "Publication" : "Commentaire";
      const author = pd ? [pd.author_name, pd.author_last_name].filter(Boolean).join(" ") || "Quelqu'un" : null;
      return { ...r, entityName: pd ? label + " de " + author : label + " (introuvable)", entityDetails: null, duplicateDetails: null, pulseDetails: pd };
    }
    return {
      ...r,
      entityName: detailsById[r.entity_id]?.name || detailsById[r.entity_id]?.title || (r.entity_type === "event" ? "(événement introuvable)" : "(fiche introuvable)"),
      entityDetails: detailsById[r.entity_id] || null,
      duplicateDetails: r.duplicate_of_id ? detailsById[r.duplicate_of_id] || null : null,
    };
  });
}

// Vraie source de vérité pour "Modifications suggérées" — juste l'ensemble des identifiants de
// fiches (pour un type donné) ayant au moins un vrai signalement encore en attente. Beaucoup
// plus léger que loadReports (pas de détails de fiche, pas de champs superflus) puisque appelé
// à chaque rafraîchissement des blocs de comptage.
export async function loadPendingReportEntityIds(entityType) {
  const { data, error } = await supabase.from("entity_reports").select("entity_id").eq("entity_type", entityType).eq("status", "pending");
  if (error) {
    console.error("loadPendingReportEntityIds:", error);
    return new Set();
  }
  return new Set((data || []).map((r) => r.entity_id));
}

// Confirme un doublon : marque le lien officiel (duplicate_of_id) et passe la fiche au statut
// "duplicate" — plus juste qu'un archivage générique, puisque ça garde la trace de quelle
// fiche est la bonne à conserver.
// Correction directe depuis "Signalements" — un modérateur a déjà le droit de modifier ces
// champs (seuls statut/certification/doublon sont protégés), il ne manquait que l'interface.
export async function updateEntityField(entityType, entityId, patch) {
  const table = ENTITY_TABLE_BY_TYPE[entityType];
  if (!table) return { error: "Type de fiche inconnu." };
  const { error } = await supabase.from(table).update(patch).eq("id", entityId);
  if (error) return { error: error.message };
  return { ok: true };
}

// Charge une fiche complète (même format que dans la Database), quel que soit son type — pour
// pouvoir ouvrir la vraie fiche d'édition directement depuis un signalement.
export async function loadEntityDetail(entityType, entityId) {
  const table = ENTITY_TABLE_BY_TYPE[entityType];
  if (!table) return null;
  if (entityType === "shop") return loadShopById(entityId);
  if (entityType === "event") {
    // Même lecture que la liste de l'écran « BibaCal » (l'événement et son lieu), pour l'ouvrir dans le même formulaire. Lue ici et non depuis events.js, qui importe déjà ce fichier.
    const { data: event, error: eventError } = await supabase.from(table).select("*, venue:public_venues(id, name, city, address, status, lat, lng)").eq("id", entityId).maybeSingle();
    if (eventError) console.error("loadEntityDetail event:", eventError);
    return event || null;
  }
  const { data, error } = await supabase.from(table).select("*").eq("id", entityId).single();
  if (error || !data) return null;
  if (entityType === "venue") return rowToVenue(data);
  if (entityType === "drink") return rowToDrink(data);
  if (entityType === "producer") return rowToBrewery(data);
  if (entityType === "brand") return rowToBrand(data);
  return null;
}

// Fusion réelle — transfère les relations (propriété Business, produits liés à une
// marque/producteur fusionné, favoris d'un shop, revendications en attente), pas seulement le tombstone.
// Tous les types passent par la fonction serveur `merge_entities` (y compris « shop » depuis 2026-11-24).
export async function mergeEntities(entityType, loserId, keeperId) {
  const { data, error } = await supabase.rpc("merge_entities", { p_entity_type: entityType, p_loser_id: loserId, p_keeper_id: keeperId });
  if (error) return { error: error.message };
  if (data?.error) return { error: data.error };
  return { ok: true };
}

export async function confirmDuplicate(reportId, entityType, loserId, keeperId) {
  const mergeResult = await mergeEntities(entityType, loserId, keeperId);
  if (mergeResult.error) return { error: mergeResult.error };

  const { error: resolveError } = await supabase.from("entity_reports").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", reportId);
  if (resolveError) return { error: resolveError.message };

  return { ok: true };
}

export async function archiveReportedEntity(reportId, entityType, entityId) {
  const table = ENTITY_TABLE_BY_TYPE[entityType];
  if (!table) return { error: "Type de fiche inconnu." };

  const { error: archiveError } = await supabase.from(table).update({ status: "archived" }).eq("id", entityId);
  if (archiveError) return { error: archiveError.message };

  const { error: resolveError } = await supabase.from("entity_reports").update({ status: "archived", resolved_at: new Date().toISOString() }).eq("id", reportId);
  if (resolveError) return { error: resolveError.message };

  return { ok: true };
}

export async function resolveReport(id, resolverId) {
  const { error } = await supabase.from("entity_reports").update({ status: "resolved", resolved_by: resolverId || null, resolved_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function dismissReport(id, resolverId) {
  const { error } = await supabase.from("entity_reports").update({ status: "dismissed", resolved_by: resolverId || null, resolved_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  return { ok: true };
}

// --- Modération des publications et commentaires du Pulse ---
// Toujours via des fonctions serveur qui vérifient le droit de modérer. Ne supprime jamais rien :
// masquer est réversible. Un contenu masqué par son auteur n'est jamais rétabli par la modération.
async function moderatePulseContent(entityType, entityId, action) {
  const { data, error } = await supabase.rpc("moderate_pulse_content", { p_entity_type: entityType, p_entity_id: entityId, p_action: action });
  if (error) return { error: error.message };
  if (data === "ok") return { ok: true };
  if (data === "hidden_by_author") return { error: "Contenu masqué par son auteur : la modération ne le rétablit pas.", code: data };
  if (data === "not_allowed") return { error: "Vous n'avez pas le droit de modérer.", code: data };
  return { error: "Action de modération invalide.", code: data };
}

// Tous les signalements encore en attente sur un même contenu sont traités ensemble.
async function resolvePendingReportsFor(entityType, entityId, status) {
  const { error } = await supabase
    .from("entity_reports")
    .update({ status, resolved_at: new Date().toISOString() })
    .eq("entity_type", entityType)
    .eq("entity_id", entityId)
    .eq("status", "pending");
  if (error) return { error: error.message };
  return { ok: true };
}

// Un événement signalé : on le masque (réversible depuis l'écran « BibaCal ») et tous les signalements encore en attente sur lui sont traités ensemble.
export async function hideReportedEvent(eventId) {
  const { error } = await supabase.from("events_directory").update({ status: "hidden", updated_at: new Date().toISOString() }).eq("id", eventId);
  if (error) return { error: error.message };
  return resolvePendingReportsFor("event", eventId, "resolved");
}

// Masquer ou rétablir un événement privé (`moderate_private_event`, réservée à la modération ; réversible, mais les notifications retirées aux invités à l'instant du masquage ne reviennent pas).
// Masquer : l'organisateur est prévenu (fil + Push) avec une raison facultative (script 34, 200 caractères au plus), les invités ne le voient plus. Rétablir : l'événement reprend son statut d'avant et l'organisateur en est prévenu (script 34).
async function moderatePrivateEvent(eventId, action, reason = "") {
  const { data, error } = await supabase.rpc("moderate_private_event", { p_id: eventId, p_action: action, p_reason: reason || null });
  if (error) return { error: error.message };
  return { ok: true, status: data };
}

// Un événement privé signalé : on le masque, et tous les signalements encore en attente sur lui sont traités ensemble (comme pour un événement public).
// Sur un événement DÉJÀ masqué dont l'organisateur a modifié le contenu (élément « edited_after_hide », script 36), le même appel veut dire « garder masqué » : le serveur renvoie la raison à l'organisateur.
export async function hideReportedPrivateEvent(eventId, reason = "") {
  const result = await moderatePrivateEvent(eventId, "hide", reason);
  if (result.error) return result;
  return resolvePendingReportsFor("private_event", eventId, "resolved");
}

// Rétablir un événement privé masqué. Depuis « À traiter », les signalements en attente sur lui sont ignorés (comme « Rétablir » d'une publication du Pulse) ; depuis les autres onglets, rien d'autre ne change.
export async function restoreReportedPrivateEvent(eventId, { dismissPending = false } = {}) {
  const result = await moderatePrivateEvent(eventId, "restore");
  if (result.error) return result;
  if (!dismissPending) return result;
  const dismissed = await resolvePendingReportsFor("private_event", eventId, "dismissed");
  return dismissed.error ? dismissed : result;
}

// Masquer ou rétablir une rencontre BibaMeet (`moderate_meet_proposal`, réservée à la modération ; réversible). Masquée, elle disparaît des listes, sa conversation se ferme et le jour J n'est plus proposé.
// L'auteur est prévenu (fil + Push « BibaMeet ») quand la proposition est ouverte ou complète ; les partants et les signalants ne reçoivent rien. Le serveur rend « hidden » ou « visible ».
async function moderateMeetProposal(proposalId, action) {
  const { data, error } = await supabase.rpc("moderate_meet_proposal", { p_id: proposalId, p_action: action });
  if (error) return { error: error.message };
  return { ok: true, state: data };
}

// Une rencontre signalée : on la masque, et tous les signalements encore en attente sur elle sont traités ensemble (comme pour un événement).
export async function hideReportedMeet(proposalId) {
  const result = await moderateMeetProposal(proposalId, "hide");
  if (result.error) return result;
  return resolvePendingReportsFor("meet_proposal", proposalId, "resolved");
}

// Rétablir une rencontre masquée. Depuis « À traiter », les signalements en attente sur elle sont ignorés (comme « Rétablir » d'un événement privé) ; depuis les autres onglets, rien d'autre ne change.
export async function restoreReportedMeet(proposalId, { dismissPending = false } = {}) {
  const result = await moderateMeetProposal(proposalId, "restore");
  if (result.error) return result;
  if (!dismissPending) return result;
  const dismissed = await resolvePendingReportsFor("meet_proposal", proposalId, "dismissed");
  return dismissed.error ? dismissed : result;
}

export async function hidePulseContent(entityType, entityId) {
  const result = await moderatePulseContent(entityType, entityId, "hide");
  if (result.error) return result;
  return resolvePendingReportsFor(entityType, entityId, "resolved");
}

export async function keepPulseContent(entityType, entityId) {
  const result = await moderatePulseContent(entityType, entityId, "restore");
  if (result.error && result.code !== "hidden_by_author") return result;
  const resolved = await resolvePendingReportsFor(entityType, entityId, "dismissed");
  if (resolved.error) return resolved;
  return result.code === "hidden_by_author"
    ? { ok: true, note: "Signalements ignorés. Ce contenu reste masqué : c'est son auteur qui l'avait masqué." }
    : { ok: true };
}

// supabase-js masque le vrai message renvoyé par une Edge Function derrière un texte
// générique ("Edge Function returned a non-2xx status code") — cette fonction va lire le
// vrai contenu de la réponse pour afficher le message utile à la place.
async function extractFunctionError(error) {
  if (error?.context) {
    try {
      const body = await error.context.json();
      if (body?.error) return body.error;
    } catch {
      // le corps n'était pas du JSON exploitable — on retombe sur le message générique
    }
  }
  return error?.message || "Une erreur est survenue.";
}

/* ---------------- COLLABORATEURS (comptes pro de la plateforme de gestion) ---------------- */

export async function loadAppUsers() {
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, email, name, last_name, nickname, gender, gender_custom, bibro_code, birth_date, avatar_emoji, country, city, locality, phone, facebook_url, whatsapp_url, instagram_url, tiktok_url, snapchat_url, x_url, threads_url, linkedin_url, pinterest_url, twitch_url, app_language, active, blocked_reason, blocked_until, created_at"
    )
    .eq("role", "user")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("loadAppUsers:", error);
    return [];
  }
  return data;
}

export async function createAppUser(email, password, firstName, lastName, nickname, birthDate) {
  const { data, error } = await supabase.functions.invoke("admin-create-user", {
    body: { email, password, firstName, lastName, nickname, birthDate },
  });
  if (error) return { error: await extractFunctionError(error) };
  if (data?.error) return { error: data.error };
  return { ok: true };
}

export async function deleteAppUser(targetUserId, confirmPassword) {
  const { data, error } = await supabase.functions.invoke("admin-delete-user", { body: { targetUserId, confirmPassword } });
  if (error) return { error: await extractFunctionError(error) };
  if (data?.error) return { error: data.error };
  return { ok: true };
}

export async function updateAppUserProfile(userId, patch) {
  const { error } = await supabase
    .from("profiles")
    .update({
      name: patch.firstName,
      last_name: patch.lastName,
      nickname: patch.nickname,
      gender: patch.gender,
      gender_custom: patch.genderCustom,
      birth_date: patch.birthDate || null,
      country: patch.country,
      locality: patch.locality,
      city: patch.city,
      phone: patch.phone,
      facebook_url: patch.facebookUrl,
      whatsapp_url: patch.whatsappUrl,
      instagram_url: patch.instagramUrl,
      tiktok_url: patch.tiktokUrl,
      snapchat_url: patch.snapchatUrl,
      x_url: patch.xUrl,
      threads_url: patch.threadsUrl,
      linkedin_url: patch.linkedinUrl,
      pinterest_url: patch.pinterestUrl,
      twitch_url: patch.twitchUrl,
      app_language: patch.appLanguage,
      active: patch.active,
      blocked_reason: patch.active === false ? patch.blockedReason || null : null,
      blocked_until: patch.active === false ? patch.blockedUntil || null : null,
    })
    .eq("id", userId);
  if (error) return { error: error.message };
  return { ok: true };
}

/* ---------------- NOMS D'UTILISATEUR (@nom) — réservé aux administrateurs ---------------- */

// Le nom d'utilisateur d'un compte, d'un lieu, d'une marque ou d'un producteur ne s'écrit jamais
// directement dans la table (la base le refuse, même à un administrateur) : il passe par deux
// fonctions du serveur. admin_check_username ne modifie rien et rend NULL si le nom peut être
// attribué, sinon la phrase qui dit pourquoi ; admin_set_username applique les mêmes contrôles
// (et refuse tout compte qui n'est pas administrateur) en renvoyant une erreur portant la même phrase.
// kind : 'user' (compte), 'venue' (lieu), 'brand' (marque) ou 'brewery' (producteur).
const USERNAME_TABLE_BY_KIND = { user: "profiles", venue: "public_venues", brand: "brands_directory", brewery: "breweries_directory" };
const USERNAME_UNAVAILABLE = "Impossible pour le moment. Réessaie dans un instant.";

export async function loadUsername(kind, id) {
  const table = USERNAME_TABLE_BY_KIND[kind];
  if (!table || !id) return null;
  const { data, error } = await supabase.from(table).select("username, username_changed_at").eq("id", id).single();
  if (error || !data) {
    console.error("loadUsername:", error);
    return null;
  }
  return { username: data.username || "", changedAt: data.username_changed_at || null };
}

export async function checkUsernameAdmin(kind, id, name) {
  const { data, error } = await supabase.rpc("admin_check_username", { p_kind: kind, p_id: id, p_username: name });
  if (error) {
    console.error("checkUsernameAdmin:", error);
    return { ok: false, unavailable: true, reason: USERNAME_UNAVAILABLE };
  }
  return data ? { ok: false, reason: data } : { ok: true };
}

export async function setUsernameAdmin(kind, id, name) {
  const { data, error } = await supabase.rpc("admin_set_username", { p_kind: kind, p_id: id, p_username: name });
  if (error) {
    console.error("setUsernameAdmin:", error);
    // Seules les phrases voulues par le serveur (P0001) sont montrées telles quelles ; toute autre
    // erreur (réseau, droits…) reste un message neutre.
    return { error: error.code === "P0001" && error.message ? error.message : USERNAME_UNAVAILABLE };
  }
  return { username: data };
}

const CLAIM_ENTITY_TABLE = { venue: "public_venues", drink: "drinks_directory", brand: "brands_directory", producer: "breweries_directory" };

// Toutes les fiches liées au compte Business actuellement connecté, tous types confondus.
export async function loadMyBusinessEntities(userId) {
  const tables = [
    { table: "public_venues", type: "venue", label: "Lieu" },
    { table: "drinks_directory", type: "drink", label: "Produit" },
    { table: "brands_directory", type: "brand", label: "Marque" },
    { table: "breweries_directory", type: "producer", label: "Producteur" },
  ];
  const results = await Promise.all(
    tables.map(async ({ table, type, label }) => {
      const { data } = await supabase.from(table).select("id, name, status").eq("business_owner_id", userId);
      return (data || []).map((row) => ({ ...row, entityType: type, entityTypeLabel: label }));
    })
  );
  return results.flat();
}

export async function loadClaims(status = "pending") {
  const { data, error } = await supabase.from("entity_claims").select("*").eq("status", status).order("created_at", { ascending: false });
  if (error) {
    console.error("loadClaims:", error);
    return [];
  }

  const claimantIds = [...new Set(data.map((c) => c.claimant_id).filter(Boolean))];
  if (claimantIds.length === 0) return data;

  const { data: claimants } = await supabase.from("profiles").select("id, name, last_name, email").in("id", claimantIds);
  const byId = Object.fromEntries((claimants || []).map((p) => [p.id, p]));

  return data.map((c) => ({ ...c, claimant: byId[c.claimant_id] || null }));
}

// Nouvelles fiches "à traiter" (status to_process), tous types confondus — une entrée par fiche
// fraîchement créée depuis l'app, jamais encore relue. Distinct des Signalements/Revendications
// ci-dessus, et des "Nouvelles contributions" (data_contributions), qui concernent des
// modifications suggérées sur une fiche déjà existante, pas les nouveaux ajouts.
const NEW_ITEMS_TABLES = { drink: "drinks_directory", venue: "public_venues", brand: "brands_directory", producer: "breweries_directory", shop: "shops_directory" };

export async function loadNewItems() {
  const entries = await Promise.all(
    Object.entries(NEW_ITEMS_TABLES).map(async ([entityType, table]) => {
      const { data, error } = await supabase
        .from(table)
        .select("id, name, created_at")
        .eq("status", "to_process")
        .eq("created_via", "app")
        .order("created_at", { ascending: false });
      if (error) {
        console.error("loadNewItems:", table, error);
        return [];
      }
      return data.map((row) => ({ ...row, entityType }));
    })
  );
  return entries.flat().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

const BUSINESS_FIELDS =
  "id, email, name, last_name, active, company_name, vat_number, company_email, company_phone, company_street, company_street_number, " +
  "company_address_line2, company_postal_code, company_city, company_country, contact_function, contact_email, contact_phone, contact_languages, " +
  "business_label, business_status";

export async function loadBusinessAccountsFull() {
  const { data, error } = await supabase.from("profiles").select(BUSINESS_FIELDS).eq("role", "business").order("company_name");
  if (error) {
    console.error("loadBusinessAccountsFull:", error);
    return [];
  }
  return data;
}

// Nombre de vraies fiches (lieux/produits/marques/producteurs confondus) liées à chaque compte
// Business — un vrai comptage séparé par table, vu qu'il n'existe aucune vraie table commune.
// Renvoie, pour chaque compte Business, le vrai nombre de fiches liées ET leurs vrais noms
// (pour un vrai survol qui les liste) — un vrai comptage séparé par table, vu qu'il n'existe
// aucune vraie table commune.
export async function loadBusinessEntityCounts() {
  const tables = ["public_venues", "drinks_directory", "brands_directory", "breweries_directory"];
  const byBusiness = {};
  await Promise.all(
    tables.map(async (table) => {
      const { data, error } = await supabase.from(table).select("business_owner_id, name").not("business_owner_id", "is", null);
      if (error) {
        console.error(`loadBusinessEntityCounts (${table}):`, error);
        return;
      }
      data.forEach((row) => {
        if (!byBusiness[row.business_owner_id]) byBusiness[row.business_owner_id] = [];
        byBusiness[row.business_owner_id].push(row.name);
      });
    })
  );
  return byBusiness;
}

const BUSINESS_ENTITY_TABLE = { venue: "public_venues", drink: "drinks_directory", brand: "brands_directory", producer: "breweries_directory" };

export async function unlinkEntityFromBusiness(entityType, entityId, entityName) {
  const table = BUSINESS_ENTITY_TABLE[entityType];
  if (!table) return { error: "Type de fiche inconnu." };
  const { error } = await supabase.from(table).update({ business_owner_id: null }).eq("id", entityId);
  if (error) return { error: error.message };
  await supabase.rpc("log_audit_event", { p_action: "ownership_revoked", p_entity_type: entityType, p_entity_id: entityId, p_entity_name: entityName || null, p_details: null });
  return { ok: true };
}

export async function linkEntityToBusiness(entityType, entityId, businessId, entityName) {
  const table = BUSINESS_ENTITY_TABLE[entityType];
  if (!table) return { error: "Type de fiche inconnu." };
  // Le lien précédent (le cas échéant) permet de distinguer une première attribution d'un
  // transfert d'un compte Business à un autre (ex. revente d'un établissement).
  const { data: current } = await supabase.from(table).select("business_owner_id").eq("id", entityId).single();
  const previousOwnerId = current?.business_owner_id || null;

  const { error } = await supabase.from(table).update({ business_owner_id: businessId }).eq("id", entityId);
  if (error) return { error: error.message };

  const action = previousOwnerId && previousOwnerId !== businessId ? "ownership_transferred" : "ownership_granted";
  await supabase.rpc("log_audit_event", {
    p_action: action,
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_entity_name: entityName || null,
    p_details: previousOwnerId ? { from_business_id: previousOwnerId, to_business_id: businessId } : { to_business_id: businessId },
  });
  return { ok: true };
}

// Recherche par nom, pour retrouver une fiche à lier manuellement (transfert suite à une
// revente, par exemple) — indépendamment de son propriétaire Business actuel, s'il en a un.
export async function searchEntitiesByName(entityType, query) {
  const table = BUSINESS_ENTITY_TABLE[entityType];
  if (!table || !query.trim()) return [];
  const { data, error } = await supabase.from(table).select("id, name, business_owner_id").ilike("search_text", `%${normalizeSearchText(query)}%`).limit(8);
  if (error) {
    console.error("searchEntitiesByName:", error);
    return [];
  }
  return data;
}

// Organisation et abonnement d'un compte Business — architecture posée pour le chantier B2B,
// pas encore utilisée pour restreindre quoi que ce soit (aucune fonctionnalité payante
// n'existe encore), affichée ici à titre informatif.
export async function loadOrganizationForProfile(profileId) {
  const { data: membership } = await supabase.from("memberships").select("organization_id").eq("profile_id", profileId).maybeSingle();
  if (!membership) return null;
  const [{ data: org }, { data: sub }] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", membership.organization_id).maybeSingle(),
    supabase.from("subscriptions").select("*").eq("organization_id", membership.organization_id).maybeSingle(),
  ]);
  return { organization: org, subscription: sub };
}

export async function loadBusinessAccountById(userId) {
  const { data, error } = await supabase.from("profiles").select(BUSINESS_FIELDS).eq("id", userId).single();
  if (error) {
    console.error("loadBusinessAccountById:", error);
    return null;
  }
  return data;
}

export async function updateBusinessAccount(userId, patch) {
  const { error } = await supabase
    .from("profiles")
    .update({
      name: patch.firstName,
      last_name: patch.lastName,
      company_name: patch.companyName,
      vat_number: patch.vatNumber,
      company_email: patch.companyEmail,
      company_phone: patch.companyPhone,
      company_street: patch.companyStreet,
      company_street_number: patch.companyStreetNumber,
      company_address_line2: patch.companyAddressLine2,
      company_postal_code: patch.companyPostalCode,
      company_city: patch.companyCity,
      company_country: patch.companyCountry,
      contact_function: patch.contactFunction,
      contact_email: patch.contactEmail,
      contact_phone: patch.contactPhone,
      contact_languages: patch.contactLanguages,
      business_label: patch.businessLabel,
      business_status: patch.businessStatus,
      active: patch.active,
    })
    .eq("id", userId);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadBusinessAccounts() {
  const { data, error } = await supabase.from("profiles").select("id, name, last_name, email, company_name").eq("role", "business").order("company_name");
  if (error) {
    console.error("loadBusinessAccounts:", error);
    return [];
  }
  return data;
}

// Lie une fiche à un compte Business (existant ou nouvellement créé) et marque la
// revendication comme approuvée.
export async function approveClaim(claimId, entityType, entityId, businessId, entityName) {
  const table = CLAIM_ENTITY_TABLE[entityType];
  if (!table) return { error: "Type de fiche inconnu." };

  const { error: linkError } = await supabase.from(table).update({ business_owner_id: businessId }).eq("id", entityId);
  if (linkError) return { error: linkError.message };

  const { error: claimError } = await supabase.from("entity_claims").update({ status: "approved", reviewed_at: new Date().toISOString() }).eq("id", claimId);
  if (claimError) return { error: claimError.message };

  await supabase.rpc("log_audit_event", {
    p_action: "ownership_granted",
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_entity_name: entityName || null,
    p_details: { claim_id: claimId, to_business_id: businessId },
  });

  return { ok: true };
}

export async function rejectClaim(claimId, reason) {
  const { error } = await supabase.from("entity_claims").update({ status: "rejected", rejection_reason: reason || null, reviewed_at: new Date().toISOString() }).eq("id", claimId);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadAuditLog(filters = {}) {
  let query = supabase.from("audit_log").select("*").order("created_at", { ascending: false }).limit(200);
  if (filters.action) query = query.eq("action", filters.action);
  if (filters.entityType) query = query.eq("entity_type", filters.entityType);
  const { data, error } = await query;
  if (error) {
    console.error("loadAuditLog:", error);
    return [];
  }
  return data;
}

// Le journal de la purge nocturne des événements privés (script SQL 38) : une ligne par nuit, de la plus récente à la plus ancienne.
// Rend { rows } quand tout va bien ; { forbidden: true } si le compte n'est pas de la modération (le bloc n'est alors pas affiché) ;
// { missing: true } si le script 38 n'est pas encore lancé ; { failed: true } pour toute autre erreur.
export async function loadPrivateEventPurgeLog(limit = 14) {
  const { data, error } = await supabase.rpc("get_private_event_purge_log", { p_limit: limit });
  if (error) {
    if (error.code === "42501") return { forbidden: true };
    if (error.code === "PGRST202" || error.code === "42883") return { missing: true };
    console.error("loadPrivateEventPurgeLog:", error);
    return { failed: true };
  }
  return {
    rows: (data || []).map((r) => ({
      id: r.o_id,
      runAt: r.o_run_at,
      eventsDeleted: r.o_events_deleted,
      notificationsDeleted: r.o_notifications_deleted,
      filesDeleted: r.o_files_deleted,
      filesFailed: r.o_files_failed,
    })),
  };
}

export async function loadMyActivity() {
  const { data, error } = await supabase.rpc("my_audit_activity");
  if (error) {
    console.error("loadMyActivity:", error);
    return [];
  }
  return data;
}

// Seuil d'âge minimum pour un pays donné — piloté depuis "Configuration pays", plus besoin de
// déploiement de code pour ajuster un seuil ou ajouter un pays.
export async function getMinimumAge(countryCode) {
  const { data, error } = await supabase.from("market_config").select("config_value").eq("country_code", countryCode).eq("config_key", "minimum_age").maybeSingle();
  if (error || !data) return 18;
  return data.config_value;
}

export async function loadAnalyticsEvents() {
  const { data, error } = await supabase.from("analytics_events").select("*").order("created_at", { ascending: false }).limit(5000);
  if (error) {
    console.error("loadAnalyticsEvents:", error);
    return [];
  }
  return data;
}

export async function loadCrashReports() {
  const { data, error } = await supabase.from("crash_reports").select("*").order("created_at", { ascending: false }).limit(200);
  if (error) {
    console.error("loadCrashReports:", error);
    return [];
  }
  return data;
}

export async function loadFeatureFlagOverrides(flagKey) {
  const { data, error } = await supabase.from("feature_flag_overrides").select("*").eq("flag_key", flagKey).order("country_code");
  if (error) {
    console.error("loadFeatureFlagOverrides:", error);
    return [];
  }
  return data;
}

export async function setFeatureFlagOverride(flagKey, countryCode, enabled) {
  const { error } = await supabase
    .from("feature_flag_overrides")
    .upsert({ flag_key: flagKey, country_code: countryCode, enabled, updated_at: new Date().toISOString() }, { onConflict: "flag_key,country_code" });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function removeFeatureFlagOverride(flagKey, countryCode) {
  const { error } = await supabase.from("feature_flag_overrides").delete().eq("flag_key", flagKey).eq("country_code", countryCode);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadFeatureFlags() {
  const { data, error } = await supabase.from("feature_flags").select("*").order("flag_key");
  if (error) {
    console.error("loadFeatureFlags:", error);
    return [];
  }
  return data;
}

export async function updateFeatureFlag(flagKey, enabled) {
  const { error } = await supabase.from("feature_flags").update({ enabled, updated_at: new Date().toISOString() }).eq("flag_key", flagKey);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadCountryRules() {
  const { data, error } = await supabase.from("market_config").select("country_code, config_value, updated_at").eq("config_key", "minimum_age").order("country_code");
  if (error) {
    console.error("loadCountryRules:", error);
    return [];
  }
  return data.map((r) => ({ country_code: r.country_code, minimum_age: r.config_value, updated_at: r.updated_at }));
}

export async function updateCountryRule(countryCode, minimumAge) {
  const { error } = await supabase
    .from("market_config")
    .upsert({ country_code: countryCode, config_key: "minimum_age", config_value: minimumAge, updated_at: new Date().toISOString() }, { onConflict: "country_code,config_key" });
  if (error) return { error: error.message };
  return { ok: true };
}

// Chat interne — un vrai canal unique partagé par toute l'équipe. Les 100 derniers messages,
// avec le vrai nom/avatar de l'expéditeur (jointure sur profiles, la même table que les
// collaborateurs) — le temps réel se branche séparément côté écran (Supabase Realtime).
// Vrai suivi de lecture générique, partagé par les 3 badges de chat — voir
// bibamus-schema-admin-read-markers.sql pour la vraie structure.
export async function loadReadMarkers(userId) {
  const { data, error } = await supabase.from("admin_read_markers").select("marker_key, last_read_at").eq("user_id", userId);
  if (error) {
    console.error("loadReadMarkers:", error);
    return {};
  }
  const map = {};
  data.forEach((row) => (map[row.marker_key] = row.last_read_at));
  return map;
}

export async function markAsRead(userId, markerKey) {
  const { error } = await supabase.from("admin_read_markers").upsert({ user_id: userId, marker_key: markerKey, last_read_at: new Date().toISOString() });
  if (error) console.error("markAsRead:", error);
}

// Vrai archivage propre à chaque utilisateur — voir bibamus-schema-admin-chat-archive.sql.
export async function loadArchivedConversationKeys(userId) {
  const { data, error } = await supabase.from("admin_chat_archived_conversations").select("conversation_key").eq("user_id", userId);
  if (error) {
    console.error("loadArchivedConversationKeys:", error);
    return new Set();
  }
  return new Set(data.map((r) => r.conversation_key));
}

export async function archiveConversation(userId, conversationKey) {
  const { error } = await supabase.from("admin_chat_archived_conversations").upsert({ user_id: userId, conversation_key: conversationKey });
  if (error) console.error("archiveConversation:", error);
}

export async function unarchiveConversation(userId, conversationKey) {
  const { error } = await supabase.from("admin_chat_archived_conversations").delete().eq("user_id", userId).eq("conversation_key", conversationKey);
  if (error) console.error("unarchiveConversation:", error);
}

// Vraie suppression — efface réellement les vrais messages (visible à tous les participants,
// contrairement à l'archivage qui reste propre à chacun). messageIds : tous les vrais messages
// de cette conversation, déjà connus côté client au moment de l'appel.
export async function deleteConversationMessages(messageIds) {
  if (messageIds.length === 0) return { ok: true };
  const { error } = await supabase.from("admin_chat_messages").delete().in("id", messageIds);
  if (error) {
    console.error("deleteConversationMessages:", error);
    return { error: error.message };
  }
  return { ok: true };
}

// Vraies réactions emoji — toutes celles des messages déjà chargés, en un vrai seul appel
// plutôt qu'une requête par message.
export async function loadReactionsForMessages(messageIds) {
  if (messageIds.length === 0) return [];
  const { data, error } = await supabase.from("admin_chat_reactions").select("id, message_id, user_id, emoji").in("message_id", messageIds);
  if (error) {
    console.error("loadReactionsForMessages:", error);
    return [];
  }
  return data;
}

// Bascule une vraie réaction : l'ajoute si l'utilisateur ne l'avait pas encore mise sur ce
// message, la retire sinon.
export async function toggleReaction(messageId, userId, emoji, alreadyReacted) {
  if (alreadyReacted) {
    const { error } = await supabase.from("admin_chat_reactions").delete().eq("message_id", messageId).eq("user_id", userId).eq("emoji", emoji);
    if (error) console.error("toggleReaction (remove):", error);
  } else {
    const { error } = await supabase.from("admin_chat_reactions").insert({ message_id: messageId, user_id: userId, emoji });
    if (error) console.error("toggleReaction (add):", error);
  }
}

export async function loadAdminChatMessages(scope = "team") {
  const { data, error } = await supabase
    .from("admin_chat_messages")
    .select("id, message, created_at, sender_id, recipient_role, recipient_ids, profiles(name, last_name, avatar_url, role)")
    .eq("scope", scope)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) {
    console.error("loadAdminChatMessages:", error);
    return [];
  }
  return data.map((row) => ({
    id: row.id,
    message: row.message,
    createdAt: row.created_at,
    senderId: row.sender_id,
    senderName: [row.profiles?.name, row.profiles?.last_name].filter(Boolean).join(" ") || "Collaborateur",
    senderRole: row.profiles?.role || null,
    senderAvatarUrl: row.profiles?.avatar_url || null,
    recipientRole: row.recipient_role,
    recipientIds: row.recipient_ids || null,
  }));
}

// recipient: { role: "moderator" } pour cibler tout un vrai type d'administration, ou
// { ids: [uuid, ...] } pour une ou plusieurs vraies personnes précises — jamais les deux.
export async function sendAdminChatMessage(senderId, message, recipient, scope = "team") {
  const { error } = await supabase.from("admin_chat_messages").insert({
    sender_id: senderId,
    message,
    recipient_role: recipient.role || null,
    recipient_ids: recipient.ids || null,
    scope,
  });
  if (error) {
    console.error("sendAdminChatMessage:", error);
    return { error: error.message };
  }
  return { ok: true };
}

// Chat clients — vrais balbutiements pour l'instant : lecture seule des vrais messages déjà
// envoyés depuis l'app ("Nous écrire" / "Signaler un problème"), pas encore de vraie réponse
// depuis la plateforme de gestion.
export async function loadSupportMessages() {
  const { data, error } = await supabase.from("support_messages").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) {
    console.error("loadSupportMessages:", error);
    return [];
  }
  return data;
}

export async function loadCollaborators() {
  const { data, error } = await supabase.from("profiles").select("id, email, name, last_name, birth_date, country, main_language, avatar_url, role, active, can_moderate").order("name");
  if (error) {
    console.error("loadCollaborators:", error);
    return [];
  }
  return data;
}

// Passe par la fonction serveur dédiée — un compte ne peut jamais être créé directement
// depuis le navigateur, quel que soit le rôle de la personne connectée.
export async function createCollaborator(email, password, firstName, lastName, birthDate, role, canModerate, extra = {}) {
  // Vérifié ici plutôt que de vraiment se fier au message renvoyé par la vraie fonction
  // serveur en cas de doublon — celui-ci ("Unable to validate email address: invalid
  // format") est vraiment trompeur et ne dit jamais que l'adresse est déjà prise.
  const { data: existing } = await supabase.from("profiles").select("id").ilike("email", email).limit(1);
  if (existing && existing.length > 0) return { error: "Adresse déjà utilisée" };

  const { data, error } = await supabase.functions.invoke("admin-create-collaborator", {
    body: { email, password, firstName, lastName, birthDate, role, canModerate, ...extra },
  });
  if (error) return { error: await extractFunctionError(error) };
  if (data?.error) return { error: data.error };
  return { ok: true, userId: data.userId };
}

// Modification de la fiche (nom/prénom/date de naissance/rôle/statut actif/modération) — le
// rôle, le statut actif, et le droit de modération restent malgré tout protégés côté base de
// données (réservés au super_admin), peu importe qui appelle cette fonction.
export async function updateCollaboratorProfile(userId, { firstName, lastName, birthDate, role, active, canModerate, avatarUrl, country, mainLanguage }) {
  const { error } = await supabase
    .from("profiles")
    .update({ name: firstName, last_name: lastName, birth_date: birthDate || null, role, active, can_moderate: canModerate, avatar_url: avatarUrl, country, main_language: mainLanguage })
    .eq("id", userId);
  if (error) return { error: error.message };
  return { ok: true };
}

export async function deleteCollaborator(targetUserId, confirmPassword) {
  const { data, error } = await supabase.functions.invoke("admin-delete-collaborator", { body: { targetUserId, confirmPassword } });
  if (error) return { error: await extractFunctionError(error) };
  if (data?.error) return { error: data.error };
  return { ok: true };
}

// Convertit un blob en base64 — nécessaire pour l'envoyer à la fonction serveur de pipeline
// média (vérification de contenu + enregistrement dans media_assets).
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function uploadAdminAvatar(userId, file) {
  const blob = await resizeImageTo(file, 400, 400);
  const imageBase64 = await blobToBase64(blob);
  const path = `${userId}-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "admin-avatars", path, imageBase64, contentType: "image/jpeg", entityType: "admin", entityId: userId, kind: "avatar" },
  });
  if (error) {
    console.error("uploadAdminAvatar:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadAdminAvatar:", data.error);
    return null;
  }
  return data.url;
}

/* ---------------- ÉTABLISSEMENTS & LIEUX ---------------- */

export async function loadPublicVenues() {
  const { data, error } = await supabase.from("public_venues").select("*").order("name");
  if (error) {
    console.error("loadPublicVenues:", error);
    return [];
  }
  return data.map(rowToVenue);
}

// Répartition des appréciations d'un lieu (système à 5 paliers positifs) — réservé à la
// plateforme de gestion : les utilisateurs finaux ne voient que le label et le nombre total,
// jamais cette répartition détaillée par palier.
export async function loadVenueRatingSummary(venueId) {
  const { data, error } = await supabase.rpc("get_venue_rating_summary", { p_venue_id: venueId });
  if (error) {
    console.error("loadVenueRatingSummary:", error);
    return null;
  }
  return data?.[0] || null;
}

export async function createPublicVenue(venue) {
  const row = venueToRow(venue);
  const { data, error } = await supabase.from("public_venues").insert(row).select().single();
  if (error) {
    console.error("createPublicVenue:", error);
    return null;
  }
  return rowToVenue(data);
}

export async function updatePublicVenue(id, patch) {
  const { data, error } = await supabase.from("public_venues").update(venueToRow(patch, true)).eq("id", id).select("id");
  if (error) {
    console.error("updatePublicVenue:", error);
    return { error: error.message };
  }
  // Une modification refusée par les droits d'accès ne renvoie aucune erreur : aucune ligne n'est modifiée, et il ne faut pas afficher « enregistré ».
  if (!data || data.length === 0) {
    console.error("updatePublicVenue: aucune ligne modifiée", id);
    return { error: "aucune modification n'a été enregistrée (fiche introuvable ou droits insuffisants)." };
  }
  return { ok: true };
}

export async function deletePublicVenue(id) {
  const { data, error } = await supabase.from("public_venues").delete().eq("id", id).select();
  if (error) {
    console.error("deletePublicVenue:", error);
    return { error: error.message };
  }
  if (!data || data.length === 0) {
    return { error: "Vous n'avez pas les droits nécessaires pour supprimer cette fiche." };
  }
  return { ok: true };
}

function rowToVenue(row) {
  return {
    id: row.id,
    name: row.name,
    subtitle: row.subtitle,
    streetName: row.street_name,
    streetNumber: row.street_number,
    postalCode: row.postal_code,
    city: row.city,
    village: row.village,
    country: row.country,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    website: row.website,
    googleUrl: row.google_url,
    facebookUrl: row.facebook_url,
    instagramUrl: row.instagram_url,
    tiktokUrl: row.tiktok_url,
    snapchatUrl: row.snapchat_url,
    restaurantGuruUrl: row.restaurant_guru_url,
    tripadvisorUrl: row.tripadvisor_url,
    hasFood: row.has_food,
    defaultCurrency: row.default_currency,
    jetonUnitValue: row.jeton_unit_value,
    tags: row.tags || [],
    lat: row.lat,
    lng: row.lng,
    avatarEmoji: row.avatar_emoji,
    profilePhotoUrl: row.profile_photo_url,
    coverPhotoUrl: row.cover_photo_url,
    acceptedPaymentMethods: row.accepted_payment_methods || [],
    venueType: row.venue_type,
    venueTypes: row.venue_types || [],
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    hasDogs: !!row.has_dogs,
    canDance: !!row.can_dance,
    reservationPossible: !!row.reservation_possible,
    goodForGroups: !!row.good_for_groups,
    privatizationPossible: !!row.privatization_possible,
    hasPrivateRoom: !!row.has_private_room,
    smokingArea: !!row.smoking_area,
    hasSnacks: !!row.has_snacks,
    hasOccasionalKaraoke: !!row.has_occasional_karaoke,
    hasOccasionalConcerts: !!row.has_occasional_concerts,
    hasBilliards: !!row.has_billiards,
    hasFoosball: !!row.has_foosball,
    hasDarts: !!row.has_darts,
    hasBingo: !!row.has_bingo,
    menuPdfUrl: row.menu_pdf_url,
    hasTerrace: !!row.has_terrace,
    wheelchairAccessible: !!row.wheelchair_accessible,
    hasWifi: !!row.has_wifi,
    googlePlaceId: row.google_place_id,
    googlePlaceIdCheckedAt: row.google_place_id_checked_at,
    noGooglePresence: !!row.no_google_presence,
    noFixedHours: !!row.no_fixed_hours,
    googleHoursLastFetchAt: row.google_hours_last_fetch_at,
    googleHoursLastStatus: row.google_hours_last_status,
    geocodeSource: row.geocode_source,
    geocodeConfidence: row.geocode_confidence,
    geocodeStatus: row.geocode_status,
    geocodedAt: row.geocoded_at,
    ownerManaged: !!row.owner_managed,
    status: row.status,
    aliases: row.aliases || [],
    alternateName: row.alternate_name,
    translations: row.translations || [],
    certificationLevel: row.certification_level,
    pendingContributionsCount: row.pending_contributions_count || 0,
    createdVia: row.created_via,
    duplicateOfId: row.duplicate_of_id,
    openReportsCount: row.open_reports_count || 0,
    likes: row.likes || [],
    menu: row.menu || [],
    stats: row.stats || {},
    pendingEdit: row.pending_edit || null,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
  };
}

function venueToRow(v, partial = false) {
  const row = {
    name: v.name,
    subtitle: v.subtitle,
    street_name: v.streetName,
    street_number: v.streetNumber,
    postal_code: v.postalCode,
    city: v.city,
    village: v.village,
    country: v.country,
    phone: v.phone,
    whatsapp: v.whatsapp,
    email: v.email,
    website: v.website,
    google_url: v.googleUrl,
    facebook_url: v.facebookUrl,
    instagram_url: v.instagramUrl,
    tiktok_url: v.tiktokUrl,
    snapchat_url: v.snapchatUrl,
    restaurant_guru_url: v.restaurantGuruUrl,
    tripadvisor_url: v.tripadvisorUrl,
    has_food: v.hasFood,
    default_currency: v.defaultCurrency,
    jeton_unit_value: v.jetonUnitValue,
    tags: v.tags,
    lat: v.lat,
    lng: v.lng,
    geocode_status: v.geocodeStatus,
    geocode_source: v.geocodeSource,
    geocode_confidence: v.geocodeConfidence,
    avatar_emoji: v.avatarEmoji,
    profile_photo_url: v.profilePhotoUrl,
    cover_photo_url: v.coverPhotoUrl,
    accepted_payment_methods: v.acceptedPaymentMethods,
    venue_type: v.venueType,
    venue_types: v.venueTypes,
    amenities: v.amenities,
    has_dogs: v.hasDogs,
    can_dance: v.canDance,
    reservation_possible: v.reservationPossible,
    good_for_groups: v.goodForGroups,
    privatization_possible: v.privatizationPossible,
    has_private_room: v.hasPrivateRoom,
    smoking_area: v.smokingArea,
    has_snacks: v.hasSnacks,
    has_occasional_karaoke: v.hasOccasionalKaraoke,
    has_occasional_concerts: v.hasOccasionalConcerts,
    has_billiards: v.hasBilliards,
    has_foosball: v.hasFoosball,
    has_darts: v.hasDarts,
    has_bingo: v.hasBingo,
    menu_pdf_url: v.menuPdfUrl,
    has_terrace: v.hasTerrace,
    wheelchair_accessible: v.wheelchairAccessible,
    has_wifi: v.hasWifi,
    owner_managed: v.ownerManaged,
    status: v.status,
    aliases: v.aliases,
    alternate_name: v.alternateName,
    translations: v.translations,
    certification_level: v.certificationLevel,
    duplicate_of_id: v.duplicateOfId,
    likes: v.likes,
    menu: v.menu,
    stats: v.stats,
    pending_edit: v.pendingEdit,
    submitted_by: v.submittedBy,
    submitted_at: v.submittedAt ? new Date(v.submittedAt).toISOString() : undefined,
  };
  if (!partial) row.id = v.id;
  // Only include keys that were actually provided, so a partial update doesn't null out
  // fields the caller didn't mean to touch.
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
}

/* ---------------- HORAIRES — GOOGLE PLACES (source unique) ---------------- */

// Les horaires ne sont jamais encodés à la main — Google est la source unique. Ces fonctions
// ne gèrent QUE la liaison (recherche + confirmation du Google Place ID) ; l'appel réel à
// Google se fait côté serveur (Edge Function Supabase), jamais depuis le navigateur, pour ne
// jamais exposer la clé API.

export async function searchGooglePlaceMatches({ name, address }) {
  try {
    const { data, error } = await supabase.functions.invoke("google-place-search", { body: { name, address } });
    if (error) {
      console.error("searchGooglePlaceMatches:", error);
      return null;
    }
    return data?.candidates || [];
  } catch (e) {
    console.error("searchGooglePlaceMatches:", e);
    return null;
  }
}

// La liaison à Google se fait sur la fiche d'un lieu (table `public_venues`, par défaut) ou d'un shop (`shops_directory`, qui a les mêmes colonnes Google).
export async function linkGooglePlace(venueId, googlePlaceId, table = "public_venues") {
  const { error } = await supabase
    .from(table)
    .update({ google_place_id: googlePlaceId, google_place_id_checked_at: new Date().toISOString() })
    .eq("id", venueId);
  if (error) console.error("linkGooglePlace:", error);
}

// Geoapify géocode l'adresse (adresse → lat/lng) — jamais de calcul de proximité ici, ça reste
// le rôle de PostGIS côté Supabase (fonction get_nearby_venues). N'écrit rien elle-même ; c'est
// l'appelant qui enregistre ensuite le résultat sur la fiche.
export async function geocodeAddress({ streetName, streetNumber, postalCode, city, countryIsoCode }) {
  try {
    const { data, error } = await supabase.functions.invoke("geoapify-geocode", {
      body: { streetName, streetNumber, postalCode, city, countryIsoCode },
    });
    if (error) {
      console.error("geocodeAddress:", error);
      return null;
    }
    return data;
  } catch (e) {
    console.error("geocodeAddress:", e);
    return null;
  }
}

export async function saveGeocodeResult(venueId, { lat, lng, source, confidence, status }) {
  const { error } = await supabase
    .from("public_venues")
    .update({
      lat,
      lng,
      geocode_source: source,
      geocode_confidence: confidence,
      geocode_status: status,
      geocoded_at: new Date().toISOString(),
    })
    .eq("id", venueId);
  if (error) console.error("saveGeocodeResult:", error);
}

export async function saveBreweryGeocodeResult(breweryId, { lat, lng, source, confidence, status }) {
  const { error } = await supabase
    .from("breweries_directory")
    .update({
      lat,
      lng,
      geocode_source: source,
      geocode_confidence: confidence,
      geocode_status: status,
      geocoded_at: new Date().toISOString(),
    })
    .eq("id", breweryId);
  if (error) console.error("saveBreweryGeocodeResult:", error);
}

export async function unlinkGooglePlace(venueId, table = "public_venues") {
  const { error } = await supabase
    .from(table)
    .update({ google_place_id: null, google_place_id_checked_at: null, google_hours_last_fetch_at: null, google_hours_last_status: null })
    .eq("id", venueId);
  if (error) console.error("unlinkGooglePlace:", error);
}

export async function setNoGooglePresence(venueId, value, table = "public_venues") {
  const { error } = await supabase.from(table).update({ no_google_presence: value }).eq("id", venueId);
  if (error) console.error("setNoGooglePresence:", error);
}

export async function setNoFixedHours(venueId, value, table = "public_venues") {
  const { error } = await supabase.from(table).update({ no_fixed_hours: value }).eq("id", venueId);
  if (error) console.error("setNoFixedHours:", error);
}

/* ---------------- PHOTOS D'ÉTABLISSEMENTS ---------------- */

export async function resizeImageTo(file, targetW, targetH, quality = 0.85) {
  const bitmap = await createImageBitmap(file);
  // Recadrage centré pour remplir exactement le format demandé (carré pour le profil,
  // bannière large pour la couverture), plutôt que de déformer l'image.
  const srcRatio = bitmap.width / bitmap.height;
  const targetRatio = targetW / targetH;
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height;
  if (srcRatio > targetRatio) {
    sw = bitmap.height * targetRatio;
    sx = (bitmap.width - sw) / 2;
  } else {
    sh = bitmap.width / targetRatio;
    sy = (bitmap.height - sh) / 2;
  }
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

// ============================================================
// Stories officielles Bibamus — déposées uniquement depuis la
// plateforme de gestion, visibles par tout le monde dans l'app.
// ============================================================
export async function uploadOfficialStoryMedia(adminUserId, file) {
  const blob = await resizeImageTo(file, 720, 1280);
  const imageBase64 = await blobToBase64(blob);
  const path = `official-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "stories", path, imageBase64, contentType: "image/jpeg", entityType: "story", entityId: adminUserId, kind: "story" },
  });
  if (error) return { error: error.message };
  if (data?.error) return { error: data.error };
  return { url: data.url };
}

// tags : { locationText, taggedVenueId, taggedDrinkId, taggedBrandId, taggedProducerId } —
// chacun facultatif, une Story peut cumuler plusieurs vrais tags à la fois.
export async function createOfficialStory(mediaUrl, caption, createdBy, tags = {}) {
  const { error } = await supabase.from("official_stories").insert({
    media_url: mediaUrl,
    caption: caption || null,
    created_by: createdBy,
    location_text: tags.locationText || null,
    tagged_venue_id: tags.taggedVenueId || null,
    tagged_drink_id: tags.taggedDrinkId || null,
    tagged_brand_id: tags.taggedBrandId || null,
    tagged_producer_id: tags.taggedProducerId || null,
    tag_positions: tags.tagPositions || null,
  });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function loadOfficialStoriesAdmin() {
  const { data, error } = await supabase.from("official_stories").select("*").order("created_at", { ascending: false });
  if (error) {
    console.error("loadOfficialStoriesAdmin:", error);
    return [];
  }
  return data.map((s) => ({
    id: s.id,
    mediaUrl: s.media_url,
    caption: s.caption,
    createdAt: s.created_at,
    locationText: s.location_text,
    taggedVenueId: s.tagged_venue_id,
    taggedDrinkId: s.tagged_drink_id,
    taggedBrandId: s.tagged_brand_id,
    taggedProducerId: s.tagged_producer_id,
    tagPositions: s.tag_positions || {},
  }));
}

export async function deleteOfficialStory(id) {
  const { data, error } = await supabase.from("official_stories").delete().eq("id", id).select();
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    // .delete() sans .select() ne renvoie jamais d'erreur même si les vraies règles de
    // sécurité (RLS) bloquent la ligne — la requête « réussit » en n'affectant simplement
    // aucune vraie ligne. .select() permet de le détecter : rien n'est revenu, rien n'a été
    // réellement supprimé.
    return { error: "Suppression refusée (droits insuffisants) — la Story n'a pas été supprimée côté serveur." };
  }
  return { ok: true };
}

export async function uploadVenuePhoto(venueId, file, kind) {
  const dims = kind === "cover" ? [1200, 400] : [400, 400];
  const blob = await resizeImageTo(file, dims[0], dims[1]);
  const imageBase64 = await blobToBase64(blob);
  const path = `${venueId}-${kind}-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "venue-photos", path, imageBase64, contentType: "image/jpeg", entityType: "venue", entityId: venueId, kind: kind === "cover" ? "cover" : "profile_photo" },
  });
  if (error) {
    console.error("uploadVenuePhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadVenuePhoto:", data.error);
    return null;
  }
  return data.url;
}

// Limite des menus PDF. La même valeur est imposée par le serveur (réglage du dossier « venue-menus »).
export const MENU_PDF_MAX_MB = 10;
export const MENU_PDF_MAX_BYTES = MENU_PDF_MAX_MB * 1024 * 1024;

export async function uploadVenueMenuPdf(venueId, file) {
  const path = `${venueId}-menu-${Date.now()}.pdf`;
  // Chaque envoi crée un nouveau nom de fichier (horodaté) : jamais d'écrasement, donc pas d'« upsert ».
  const { error: uploadError } = await supabase.storage.from("venue-menus").upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) {
    console.error("uploadVenueMenuPdf:", uploadError);
    return null;
  }
  const { data } = supabase.storage.from("venue-menus").getPublicUrl(path);
  return data.publicUrl;
}

/* ---------------- PRODUITS (RÉPERTOIRE DES BOISSONS) ---------------- */

// Chargements allégés (juste id + nom) pour alimenter les menus déroulants avec recherche —
// bien plus légers qu'un chargement complet des fiches, pour les liens marque/producteur.
export async function loadBrandsForSelect() {
  const { data, error } = await supabase.from("brands_directory").select("id, name").order("name");
  if (error) {
    console.error("loadBrandsForSelect:", error);
    return [];
  }
  return data;
}

export async function loadBreweriesForSelect() {
  const { data, error } = await supabase.from("breweries_directory").select("id, name").order("name");
  if (error) {
    console.error("loadBreweriesForSelect:", error);
    return [];
  }
  return data;
}

// Tous les producteurs (identifiant + nom), par tranches de 1 000 : un produit se relie à ses producteurs par `producer_ids`, et la plateforme n'écrit pas toujours
// leur nom dans le texte « brewery » du produit. Sert à afficher le producteur d'un produit (éditeur de carte).
export async function loadBreweryNames() {
  const rows = [];
  let total = Infinity;
  for (let page = 0; rows.length < total && page < DIRECTORY_MAX_PAGES; page++) {
    const { data, count, error } = await supabase
      .from("breweries_directory")
      .select("id, name", { count: "exact" })
      .order("name")
      .order("id")
      .range(rows.length, rows.length + DIRECTORY_PAGE_SIZE - 1);
    if (error) {
      console.error("loadBreweryNames:", error);
      return [];
    }
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (typeof count === "number") total = count;
  }
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

export async function uploadDrinkMainPhoto(drinkId, file) {
  const blob = await resizeImageTo(file, 800, 800);
  const imageBase64 = await blobToBase64(blob);
  const path = `${drinkId}-main-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "drink-photos", path, imageBase64, contentType: "image/jpeg", entityType: "drink", entityId: drinkId, kind: "profile_photo" },
  });
  if (error) {
    console.error("uploadDrinkMainPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadDrinkMainPhoto:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadDrinkCoverPhoto(drinkId, file) {
  const blob = await resizeImageTo(file, 1200, 400);
  const imageBase64 = await blobToBase64(blob);
  const path = `${drinkId}-cover-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "drink-photos", path, imageBase64, contentType: "image/jpeg", entityType: "drink", entityId: drinkId, kind: "cover" },
  });
  if (error) {
    console.error("uploadDrinkCoverPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadDrinkCoverPhoto:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadDrinkGalleryPhoto(drinkId, file) {
  const blob = await resizeImageTo(file, 1000, 1000);
  const imageBase64 = await blobToBase64(blob);
  const path = `${drinkId}-gallery-${Date.now()}-${Math.floor(Math.random() * 10000)}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "drink-photos", path, imageBase64, contentType: "image/jpeg", entityType: "drink", entityId: drinkId, kind: "gallery" },
  });
  if (error) {
    console.error("uploadDrinkGalleryPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadDrinkGalleryPhoto:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadDrinkAwardBadge(drinkId, file) {
  const blob = await resizeImageTo(file, 600, 600);
  const imageBase64 = await blobToBase64(blob);
  const path = `${drinkId}-award-${Date.now()}-${Math.floor(Math.random() * 10000)}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "drink-photos", path, imageBase64, contentType: "image/jpeg", entityType: "drink", entityId: drinkId, kind: "award_badge" },
  });
  if (error) {
    console.error("uploadDrinkAwardBadge:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadDrinkAwardBadge:", data.error);
    return null;
  }
  return data.url;
}

// Le serveur ne renvoie jamais plus de 1 000 lignes par requête (plafond par défaut de Supabase) : une seule lecture de « tout le répertoire »
// s'arrêtait donc en silence à la 1 000e fiche (par ordre alphabétique), et les produits suivants n'étaient plus reconnus — sur la carte d'un lieu,
// leurs entrées se retrouvaient rangées en « Non classé » et sortaient des comptes par catégorie. On lit donc par tranches, jusqu'à épuisement.
// Le tri se fait sur le nom puis sur l'identifiant : le nom seul n'est pas unique, et deux fiches de même nom pourraient alors sauter ou se doubler
// d'une tranche à l'autre.
const DIRECTORY_PAGE_SIZE = 1000;
const DIRECTORY_MAX_PAGES = 200;

export async function loadDrinksDirectory() {
  const rows = [];
  let total = Infinity;
  for (let page = 0; rows.length < total && page < DIRECTORY_MAX_PAGES; page++) {
    const { data, count, error } = await supabase
      .from("drinks_directory")
      .select("*", { count: "exact" })
      .order("name")
      .order("id")
      .range(rows.length, rows.length + DIRECTORY_PAGE_SIZE - 1);
    if (error) {
      console.error("loadDrinksDirectory:", error);
      return [];
    }
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (typeof count === "number") total = count;
  }
  // Une fiche ajoutée pendant la lecture peut décaler les tranches : une même fiche ne doit jamais apparaître deux fois.
  const data = [...new Map(rows.map((row) => [row.id, row])).values()];
  // Le type est stocké en base sous forme de code technique (ex. "bieres_cidres") — cette
  // fonction alimente des écrans (comme la carte d'un lieu) qui comparent sur le libellé
  // français des catégories, d'où la traduction ici plutôt que dans rowToDrink lui-même (qui
  // reste au format code brut pour les autres usages, ex. la page "Produits"). La nationalité,
  // elle, reste au format code brut : COUNTRY_ISO_CODES (utilisé pour retrouver le drapeau) est
  // lui-même indexé par ces codes, pas par le libellé français.
  return data.map(rowToDrink).map((d) => ({ ...d, type: DRINK_TYPE_CODE_TO_LABEL[d.type] || d.type }));
}

// Un statut vide en base ("null") équivaut à "à traiter" — traité comme tel dans les comptages.
// Une "nouvelle entrée" : fiche créée depuis l'app et jamais encore relue (statut "à traiter") —
// la même définition que la pastille de la barre latérale (useNewItemsCounts) et que la section
// "Nouveaux ajouts" de Notifications, pour que les trois affichent toujours le même chiffre.
function applyNewEntriesFilter(query) {
  return query.eq("status", "to_process").eq("created_via", "app");
}

function applyStatusFilter(query, status) {
  if (status === "draft") return query.or("status.is.null,status.eq.draft");
  return query.eq("status", status);
}

// Un produit garde son producteur direct (colonne producer_ids, indépendante de toute marque) —
// le seul cas qui manquait : un « produit unique » sans marque affichait « aucun producteur »,
// alors que rien n'empêche de le renseigner directement. On ne retombe sur le ou les producteurs
// déduits de la marque (elle aussi désormais multiple, comme un produit) que si le produit n'a
// lui-même AUCUN producteur direct renseigné.
function resolveProducerName(row, producerNameById) {
  const direct = (row.producer_ids || []).map((id) => producerNameById[id]).filter(Boolean);
  if (direct.length > 0) return direct.join(", ");
  const viaBrand = (row.brands_directory?.producer_ids || []).map((id) => producerNameById[id]).filter(Boolean);
  return viaBrand.length > 0 ? viaBrand.join(", ") : null;
}

const KNOWN_DRINK_TYPES = ["bieres_cidres", "vins_bulles", "spiritueux", "cocktails_mocktails", "softs_eaux", "boissons_chaudes", "snacks", "generiques"];

function applyTypeFilter(query, type) {
  if (!type) return query;
  if (type === "__other__") return query.not("type", "in", `(${KNOWN_DRINK_TYPES.map((t) => `"${t}"`).join(",")})`);
  // Pas une vraie catégorie — filtre transitoire pour retrouver les produits déjà cochés
  // "Générique" (is_generic) via la nouvelle case, indépendamment de leur catégorie réelle.
  if (type === "__generic_checked__") return query.eq("is_generic", true);
  return query.eq("type", type);
}

// Charge une SEULE page de produits, filtrée et triée côté serveur — jamais l'ensemble du
// répertoire d'un coup, pour rester rapide même avec des dizaines ou centaines de milliers de
// produits.
// Un vrai seul produit complet par id — nécessaire pour l'ouvrir directement (ex. depuis une
// revendication) sans dépendre de la vraie page actuellement chargée côté ServerDataTable.
export async function loadDrinkById(id) {
  const { data, error } = await supabase.from("drinks_directory").select("*, brands_directory(name, producer_ids)").eq("id", id).single();
  if (error) {
    console.error("loadDrinkById:", error);
    return null;
  }
  const { data: breweriesData } = await supabase.from("breweries_directory").select("id, name");
  const producerNameById = {};
  (breweriesData || []).forEach((b) => (producerNameById[b.id] = b.name));
  return {
    ...rowToDrink(data),
    brandName: data.brands_directory?.name || null,
    producerName: resolveProducerName(data, producerNameById),
  };
}

export async function loadDrinksPage({ type, status, certificationLevel, hasPendingContributions, newEntries, reportedIds, nationalityCodes, search, sortKey = "name", sortDir = 1, page = 0, pageSize = 50 } = {}) {
  // Jointure sur une seule profondeur seulement — une double jointure imbriquée (produit → marque
  // → producteur) s'est révélée trop fragile : si Supabase n'arrive pas à résoudre sans ambiguïté
  // l'une des deux relations, la requête ENTIÈRE échoue et plus aucun produit ne s'affiche.
  let query = supabase.from("drinks_directory").select("*, brands_directory(name, producer_ids)", { count: "exact" });
  query = applyTypeFilter(query, type);
  if (status) query = applyStatusFilter(query, status);
  if (certificationLevel) query = query.eq("certification_level", certificationLevel);
  if (hasPendingContributions) query = query.gt("pending_contributions_count", 0);
  if (newEntries) query = applyNewEntriesFilter(query);
  if (reportedIds) query = query.in("id", reportedIds.size > 0 ? Array.from(reportedIds) : ["__none__"]);
  if (nationalityCodes) query = query.in("nationality", nationalityCodes.length > 0 ? nationalityCodes : ["__none__"]);
  if (search && search.trim()) {
    query = query.ilike("search_text", `%${normalizeSearchText(search)}%`);
  }
  // "brandName"/"producerName" résultent d'une jointure, pas d'une vraie colonne — on trie par brand_id à la place.
  const realSortKey = sortKey === "brandName" || sortKey === "producerName" ? "brand_id" : sortKey;
  query = query.order(realSortKey, { ascending: sortDir === 1, nullsFirst: false });
  query = query.range(page * pageSize, page * pageSize + pageSize - 1);

  const [{ data, error, count }, { data: breweriesData }] = await Promise.all([
    query,
    supabase.from("breweries_directory").select("id, name"),
  ]);
  if (error) {
    console.error("loadDrinksPage:", error);
    return { items: [], total: 0 };
  }
  const producerNameById = {};
  (breweriesData || []).forEach((b) => (producerNameById[b.id] = b.name));

  return {
    items: data.map((row) => ({
      ...rowToDrink(row),
      brandName: row.brands_directory?.name || null,
      producerName: resolveProducerName(row, producerNameById),
    })),
    total: count || 0,
  };
}

// Un seul décompte rapide (via count exact, sans jamais rapatrier les lignes elles-mêmes) —
// utilisé pour les blocs de statistiques, avec un filtre de catégorie optionnel pour qu'ils
// restent justes une fois qu'une catégorie est sélectionnée.
export async function countDrinks({ type, status, certificationLevel, hasPendingContributions, newEntries, reportedIds, nationalityCodes } = {}) {
  let query = supabase.from("drinks_directory").select("id", { count: "exact", head: true });
  query = applyTypeFilter(query, type);
  if (status) query = applyStatusFilter(query, status);
  if (certificationLevel) query = query.eq("certification_level", certificationLevel);
  if (hasPendingContributions) query = query.gt("pending_contributions_count", 0);
  if (newEntries) query = applyNewEntriesFilter(query);
  if (reportedIds) query = query.in("id", reportedIds.size > 0 ? Array.from(reportedIds) : ["__none__"]);
  if (nationalityCodes) query = query.in("nationality", nationalityCodes.length > 0 ? nationalityCodes : ["__none__"]);
  const { count, error } = await query;
  if (error) {
    console.error("countDrinks:", error);
    return 0;
  }
  return count || 0;
}

// Compte les produits par catégorie (les 8 blocs), y compris "Autres - Divers" — 8 petites
// requêtes de comptage exact, bien plus légères qu'un chargement complet du répertoire pour
// ensuite compter en mémoire.
/* ---------------- CONTRIBUTIONS (modifications suggérées, en attente de relecture) ----------------
   Une ligne par champ proposé — plusieurs peuvent donc concerner la même fiche. L'écriture
   (proposeContribution) se fait déjà côté app ; seules la lecture et la décision (accepter/
   rejeter) manquaient ici. */
function rowToContribution(row) {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    fieldPath: row.field_path,
    proposedValue: row.proposed_value,
    previousValue: row.previous_value,
    sourceType: row.source_type,
    sourceId: row.source_id,
    status: row.status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    appliedAt: row.applied_at,
  };
}

export async function loadContributionsForEntity(entityType, entityId, status = "pending_review") {
  let query = supabase.from("data_contributions").select("*").eq("entity_type", entityType).eq("entity_id", entityId);
  if (status) query = query.eq("status", status);
  const { data, error } = await query.order("created_at");
  if (error) {
    console.error("loadContributionsForEntity:", error);
    return [];
  }
  return data.map(rowToContribution);
}

const CONTRIBUTION_ENTITY_TABLES = { venue: "public_venues", drink: "drinks_directory", brand: "brands_directory", producer: "breweries_directory", shop: "shops_directory" };

async function incrementPendingCount(entityType, entityId, delta) {
  const table = CONTRIBUTION_ENTITY_TABLES[entityType];
  if (!table) return;
  const { data } = await supabase.from(table).select("pending_contributions_count").eq("id", entityId).single();
  const current = data?.pending_contributions_count || 0;
  await supabase.from(table).update({ pending_contributions_count: Math.max(0, current + delta) }).eq("id", entityId);
}

// Applique la valeur proposée sur la vraie fiche, marque la contribution "published", et
// archive (sans supprimer) toute contribution précédemment publiée pour ce même champ.
export async function approveContribution(contribution, reviewerId) {
  const table = CONTRIBUTION_ENTITY_TABLES[contribution.entityType];
  if (!table) return;

  await supabase
    .from("data_contributions")
    .update({ status: "superseded" })
    .eq("entity_type", contribution.entityType)
    .eq("entity_id", contribution.entityId)
    .eq("field_path", contribution.fieldPath)
    .eq("status", "published");

  await supabase
    .from(table)
    .update({ [contribution.fieldPath]: contribution.proposedValue })
    .eq("id", contribution.entityId);

  await supabase
    .from("data_contributions")
    .update({ status: "published", reviewed_by: reviewerId || null, reviewed_at: new Date().toISOString(), applied_at: new Date().toISOString() })
    .eq("id", contribution.id);

  await incrementPendingCount(contribution.entityType, contribution.entityId, -1);
}

export async function rejectContribution(contribution, reviewerId) {
  await supabase
    .from("data_contributions")
    .update({ status: "rejected", reviewed_by: reviewerId || null, reviewed_at: new Date().toISOString() })
    .eq("id", contribution.id);
  await incrementPendingCount(contribution.entityType, contribution.entityId, -1);
}

export async function countDrinksByType() {
  const results = await Promise.all([
    ...KNOWN_DRINK_TYPES.map((t) => countDrinks({ type: t })),
    countDrinks({ type: "__other__" }),
    countDrinks({ type: "__generic_checked__" }),
  ]);
  const map = {};
  KNOWN_DRINK_TYPES.forEach((t, i) => (map[t] = results[i]));
  map.autres = results[KNOWN_DRINK_TYPES.length];
  map.__generic_checked__ = results[KNOWN_DRINK_TYPES.length + 1];
  return map;
}

export async function createDrink(drink) {
  const { data, error } = await supabase.from("drinks_directory").insert(drinkToRow(drink)).select().single();
  if (error) {
    console.error("createDrink:", error);
    return { error: error.message };
  }
  return { created: rowToDrink(data) };
}

export async function updateDrink(id, patch) {
  const { error } = await supabase.from("drinks_directory").update(drinkToRow(patch, true)).eq("id", id);
  if (error) {
    console.error("updateDrink:", error);
    return { error: error.message };
  }
  return { ok: true };
}

export async function deleteDrink(id) {
  const { data, error } = await supabase.from("drinks_directory").delete().eq("id", id).select();
  if (error) {
    console.error("deleteDrink:", error);
    return { error: error.message };
  }
  if (!data || data.length === 0) {
    return { error: "Vous n'avez pas les droits nécessaires pour supprimer cette fiche." };
  }
  return { ok: true };
}

// Une entrée de carte « liée » à une fiche du répertoire : fromDirectory + sourceDrinkId. Le nom,
// le type, etc. viennent de la fiche — si la fiche disparaît, l'entrée reste sans nom dans la carte.
// Le filtre est passé en JSON (chaîne) car postgrest-js transformerait un tableau en liste Postgres.
const venueMenuLinkedTo = (drinkId) => JSON.stringify([{ fromDirectory: true, sourceDrinkId: drinkId }]);

// Lieux dont la carte contient ce produit. Sert à prévenir AVANT la suppression de la fiche.
export async function loadVenuesUsingDrink(drinkId) {
  const { data, error } = await supabase.from("public_venues").select("id, name").contains("menu", venueMenuLinkedTo(drinkId)).order("name");
  if (error) {
    console.error("loadVenuesUsingDrink:", error);
    return { error: error.message };
  }
  return { venues: data || [] };
}

// Retire ce produit de la carte de chaque lieu qui le contient. Les cartes sont relues ici même
// (pas celles lues pour l'avertissement) pour ne pas écraser une modification faite entre-temps.
// Une mise à jour refusée par les droits ne renvoie pas d'erreur mais aucune ligne : on le vérifie.
export async function removeDrinkFromVenueMenus(drinkId) {
  const { data, error } = await supabase.from("public_venues").select("id, name, menu").contains("menu", venueMenuLinkedTo(drinkId));
  if (error) {
    console.error("removeDrinkFromVenueMenus:", error);
    return { error: error.message, failed: [] };
  }
  const failed = [];
  for (const venue of data || []) {
    const menu = (venue.menu || []).filter((item) => !(item.fromDirectory && item.sourceDrinkId === drinkId));
    const { data: updated, error: updateError } = await supabase.from("public_venues").update({ menu }).eq("id", venue.id).select("id");
    if (updateError || !updated || updated.length === 0) {
      console.error("removeDrinkFromVenueMenus:", venue.id, updateError);
      failed.push(venue.name);
    }
  }
  if (failed.length > 0) return { error: "Mise à jour refusée ou échouée.", failed };
  return { ok: true };
}

function rowToDrink(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    brewery: row.brewery,
    brand: row.brand,
    nationality: row.nationality,
    wineColor: row.wine_color,
    appellation: row.appellation,
    grapeVarieties: row.grape_varieties || [],
    vintage: row.vintage,
    abv: row.abv,
    kcalPer100ml: row.kcal_per_100ml,
    volumeCl: row.volume_cl,
    glutenFree: row.gluten_free,
    bio: row.bio,
    servingMode: row.serving_mode,
    beerTags: row.beer_tags || [],
    status: row.status,
    aliases: row.aliases || [],
    certificationLevel: row.certification_level,
    pendingContributionsCount: row.pending_contributions_count || 0,
    createdVia: row.created_via,
    pendingEdit: row.pending_edit || null,
    duplicateOfId: row.duplicate_of_id,
    openReportsCount: row.open_reports_count || 0,
    isGeneric: row.is_generic,
    averagePrice: row.average_price,
    averageJetonValue: row.average_jeton_value,
    avatarEmoji: row.avatar_emoji,
    brandId: row.brand_id,
    producerIds: row.producer_ids || [],
    defaultVolumeCl: row.default_volume_cl,
    defaultServingMode: row.default_serving_mode,
    defaultPriceEuro: row.default_price_euro,
    defaultPriceJeton: row.default_price_jeton,
    // Dérivés cochés pour ce produit (bières, spiritueux, thés et infusions) : codes de la liste du produit (« beer_derivative », « spirit_derivative » ou « tea_derivative ») ; [] = aucun.
    derivatives: Array.isArray(row.derivatives) ? row.derivatives : [],
    // Volume du verre de chaque dérivé coché (spiritueux) : { code du dérivé: cl } ; {} = aucun (le verre garde le volume du produit).
    derivativeVolumes: row.derivative_volumes && typeof row.derivative_volumes === "object" && !Array.isArray(row.derivative_volumes) ? row.derivative_volumes : {},
    // Énergie (kcal/100ml) de chaque dérivé coché, PROPRE à ce produit : { code du dérivé: kcal } ; {} = aucune (le verre garde l'énergie du produit).
    derivativeKcal: row.derivative_kcal && typeof row.derivative_kcal === "object" && !Array.isArray(row.derivative_kcal) ? row.derivative_kcal : {},
    servesAsShot: !!row.serves_as_shot,
    defaultAsShot: !!row.default_as_shot,
    defaultShotVolumeCl: row.default_shot_volume_cl,
    defaultShotServingMode: row.default_shot_serving_mode,
    defaultShotPriceEuro: row.default_shot_price_euro,
    defaultShotPriceJeton: row.default_shot_price_jeton,
    beverageSubtype: row.beverage_subtype,
    hasCaffeine: row.has_caffeine ?? null,
    originRegion: row.origin_region,
    originCity: row.origin_city,
    mainPhotoUrl: row.photo_url,
    coverPhotoUrl: row.cover_photo_url,
    galleryPhotos: row.gallery_photos || [],
    styles: row.styles || [],
    productStatus: row.product_status,
    alternateName: row.alternate_name,
    translations: row.translations || [],
    launchYear: row.launch_year,
    // Niveau 2 — composition bière
    malts: row.malts || [],
    hops: row.hops || [],
    yeast: row.yeast,
    cereals: row.cereals || [],
    fruits: row.fruits || [],
    spices: row.spices || [],
    otherIngredients: row.other_ingredients || [],
    allergens: row.allergens || [],
    // Niveau 2 — fabrication bière
    fermentationType: row.fermentation_type,
    bottleRefermented: row.bottle_refermented,
    filtered: row.filtered,
    pasteurized: row.pasteurized,
    dryHopping: row.dry_hopping,
    beerAging: row.beer_aging,
    barrelType: row.barrel_type,
    // Niveau 2 — composition & fabrication cidre/poiré
    mainFruit: row.main_fruit,
    fruitVarieties: row.fruit_varieties,
    fruitOrigin: row.fruit_origin,
    pureJuice: row.pure_juice,
    concentrateUsed: row.concentrate_used,
    ciderFermentation: row.cider_fermentation,
    carbonationMethod: row.carbonation_method,
    ciderFiltered: row.cider_filtered,
    ciderPasteurized: row.cider_pasteurized,
    ciderAging: row.cider_aging,
    ciderBarrelType: row.cider_barrel_type,
    // Niveau 2 — profil gustatif
    tasteBitterness: row.taste_bitterness,
    tasteSweetness: row.taste_sweetness,
    tasteAcidity: row.taste_acidity,
    tasteBody: row.taste_body,
    tasteFruitiness: row.taste_fruitiness,
    tasteHoppiness: row.taste_hoppiness,
    tasteMaltiness: row.taste_maltiness,
    tasteTannin: row.taste_tannin,
    tasteCarbonation: row.taste_carbonation,
    // Niveau 2 — arômes & saveurs
    flavorNotes: row.flavor_notes || [],
    // Niveau 2 — service & consommation
    servingTemperature: row.serving_temperature,
    recommendedGlass: row.recommended_glass,
    foodPairings: row.food_pairings || [],
    occasion: row.occasion,
    // Niveau 2 — caractéristiques & labels
    // La liste des caractéristiques (codes) remplace les sept cases ; « glutenFree » et « bio » restent lus plus haut
    // (l'annuaire et les icônes les utilisent) : un déclencheur de la base les garde d'accord avec la liste.
    characteristics: row.characteristics || [],
    vegan: row.vegan,
    certifications: row.certifications || [],
    // Niveau 2 — présentation
    shortDescription: row.short_description,
    fullDescription: row.full_description,
    productHistory: row.product_history,
    officialUrl: row.official_url,
    videoLinks: row.video_links || [],
    barcodes: row.barcodes || [],
    awardBadges: row.award_badges || [],
    // Niveau 3 — données techniques bière
    ibu: row.ibu,
    colorEbc: row.color_ebc,
    colorSrm: row.color_srm,
    originalGravity: row.original_gravity,
    finalGravity: row.final_gravity,
    platoDegree: row.plato_degree,
    apparentAttenuation: row.apparent_attenuation,
    finalPh: row.final_ph,
    carbonationTechnical: row.carbonation_technical,
    relativeBitterness: row.relative_bitterness,
    realExtract: row.real_extract,
    // Niveau 3 — procédé brassicole avancé
    mashingProcess: row.mashing_process,
    hoppingDetails: row.hopping_details,
    dryHopDetail: row.dry_hop_detail,
    yeastStrain: row.yeast_strain,
    primaryFermentation: row.primary_fermentation,
    secondaryFermentation: row.secondary_fermentation,
    conditioningProcess: row.conditioning_process,
    maturationDetails: row.maturation_details,
    barrelDetails: row.barrel_details,
    blendDetails: row.blend_details,
    // Niveau 3 — données techniques cidre/poiré
    ciderInitialGravity: row.cider_initial_gravity,
    ciderFinalGravity: row.cider_final_gravity,
    residualSugar: row.residual_sugar,
    totalAcidity: row.total_acidity,
    ciderPh: row.cider_ph,
    tanninLevel: row.tannin_level,
    ciderCarbonationTechnical: row.cider_carbonation_technical,
    detailedVarieties: row.detailed_varieties,
    appleType: row.apple_type,
    pressingMethod: row.pressing_method,
    defecationKeeving: row.defecation_keeving,
    malolacticFermentation: row.malolactic_fermentation,
    ciderBlendDetails: row.cider_blend_details,
    ciderAgingDetails: row.cider_aging_details,
    // Niveau 3 — traçabilité & sources
    infoSource: row.info_source,
    sourceUrl: row.source_url,
    verificationDate: row.verification_date,
    contributor: row.contributor,
    verificationStatus: row.verification_status,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
    description: row.description,
    snackType: row.snack_type,
    weightG: row.weight_g,
    countsAsDrinkId: row.counts_as_drink_id,
    ratings: row.ratings || {},
    ratingDates: row.rating_dates || {},
    ratedServingModes: row.rated_serving_modes || {},
    pendingEdit: row.pending_edit || null,
  };
}

function drinkToRow(d, partial = false) {
  const row = {
    name: d.name,
    type: d.type,
    brewery: d.brewery,
    brand: d.brand,
    nationality: d.nationality,
    wine_color: d.wineColor,
    appellation: d.appellation,
    grape_varieties: d.grapeVarieties,
    vintage: d.vintage,
    abv: d.abv,
    kcal_per_100ml: d.kcalPer100ml,
    volume_cl: d.volumeCl,
    gluten_free: d.glutenFree,
    bio: d.bio,
    serving_mode: d.servingMode,
    beer_tags: d.beerTags,
    status: d.status,
    aliases: d.aliases,
    certification_level: d.certificationLevel,
    duplicate_of_id: d.duplicateOfId,
    is_generic: d.isGeneric,
    average_price: d.averagePrice,
    average_jeton_value: d.averageJetonValue,
    avatar_emoji: d.avatarEmoji,
    brand_id: d.brandId,
    producer_ids: d.producerIds,
    default_volume_cl: d.defaultVolumeCl,
    default_serving_mode: d.defaultServingMode,
    default_price_euro: d.defaultPriceEuro,
    default_price_jeton: d.defaultPriceJeton,
    derivatives: d.derivatives,
    derivative_volumes: d.derivativeVolumes,
    derivative_kcal: d.derivativeKcal,
    serves_as_shot: d.servesAsShot,
    default_as_shot: d.defaultAsShot,
    default_shot_volume_cl: d.defaultShotVolumeCl,
    default_shot_serving_mode: d.defaultShotServingMode,
    default_shot_price_euro: d.defaultShotPriceEuro,
    default_shot_price_jeton: d.defaultShotPriceJeton,
    beverage_subtype: d.beverageSubtype,
    has_caffeine: d.hasCaffeine,
    origin_region: d.originRegion,
    origin_city: d.originCity,
    photo_url: d.mainPhotoUrl,
    cover_photo_url: d.coverPhotoUrl,
    gallery_photos: d.galleryPhotos,
    styles: d.styles,
    product_status: d.productStatus,
    alternate_name: d.alternateName,
    translations: d.translations,
    launch_year: d.launchYear,
    malts: d.malts,
    hops: d.hops,
    yeast: d.yeast,
    cereals: d.cereals,
    fruits: d.fruits,
    spices: d.spices,
    other_ingredients: d.otherIngredients,
    allergens: d.allergens,
    fermentation_type: d.fermentationType,
    bottle_refermented: d.bottleRefermented,
    filtered: d.filtered,
    pasteurized: d.pasteurized,
    dry_hopping: d.dryHopping,
    beer_aging: d.beerAging,
    barrel_type: d.barrelType,
    main_fruit: d.mainFruit,
    fruit_varieties: d.fruitVarieties,
    fruit_origin: d.fruitOrigin,
    pure_juice: d.pureJuice,
    concentrate_used: d.concentrateUsed,
    cider_fermentation: d.ciderFermentation,
    carbonation_method: d.carbonationMethod,
    cider_filtered: d.ciderFiltered,
    cider_pasteurized: d.ciderPasteurized,
    cider_aging: d.ciderAging,
    cider_barrel_type: d.ciderBarrelType,
    taste_bitterness: d.tasteBitterness,
    taste_sweetness: d.tasteSweetness,
    taste_acidity: d.tasteAcidity,
    taste_body: d.tasteBody,
    taste_fruitiness: d.tasteFruitiness,
    taste_hoppiness: d.tasteHoppiness,
    taste_maltiness: d.tasteMaltiness,
    taste_tannin: d.tasteTannin,
    taste_carbonation: d.tasteCarbonation,
    flavor_notes: d.flavorNotes,
    serving_temperature: d.servingTemperature,
    recommended_glass: d.recommendedGlass,
    food_pairings: d.foodPairings,
    occasion: d.occasion,
    characteristics: d.characteristics,
    vegan: d.vegan,
    certifications: d.certifications,
    short_description: d.shortDescription,
    full_description: d.fullDescription,
    product_history: d.productHistory,
    official_url: d.officialUrl,
    video_links: d.videoLinks,
    barcodes: d.barcodes,
    award_badges: d.awardBadges,
    ibu: d.ibu,
    color_ebc: d.colorEbc,
    color_srm: d.colorSrm,
    original_gravity: d.originalGravity,
    final_gravity: d.finalGravity,
    plato_degree: d.platoDegree,
    apparent_attenuation: d.apparentAttenuation,
    final_ph: d.finalPh,
    carbonation_technical: d.carbonationTechnical,
    relative_bitterness: d.relativeBitterness,
    real_extract: d.realExtract,
    mashing_process: d.mashingProcess,
    hopping_details: d.hoppingDetails,
    dry_hop_detail: d.dryHopDetail,
    yeast_strain: d.yeastStrain,
    primary_fermentation: d.primaryFermentation,
    secondary_fermentation: d.secondaryFermentation,
    conditioning_process: d.conditioningProcess,
    maturation_details: d.maturationDetails,
    barrel_details: d.barrelDetails,
    blend_details: d.blendDetails,
    cider_initial_gravity: d.ciderInitialGravity,
    cider_final_gravity: d.ciderFinalGravity,
    residual_sugar: d.residualSugar,
    total_acidity: d.totalAcidity,
    cider_ph: d.ciderPh,
    tannin_level: d.tanninLevel,
    cider_carbonation_technical: d.ciderCarbonationTechnical,
    detailed_varieties: d.detailedVarieties,
    apple_type: d.appleType,
    pressing_method: d.pressingMethod,
    defecation_keeving: d.defecationKeeving,
    malolactic_fermentation: d.malolacticFermentation,
    cider_blend_details: d.ciderBlendDetails,
    cider_aging_details: d.ciderAgingDetails,
    info_source: d.infoSource,
    source_url: d.sourceUrl,
    verification_date: d.verificationDate,
    contributor: d.contributor,
    verification_status: d.verificationStatus,
    submitted_by: d.submittedBy,
    submitted_at: d.submittedAt ? new Date(d.submittedAt).toISOString() : undefined,
    description: d.description,
    snack_type: d.snackType,
    weight_g: d.weightG,
    counts_as_drink_id: d.countsAsDrinkId,
    ratings: d.ratings,
    rating_dates: d.ratingDates,
    rated_serving_modes: d.ratedServingModes,
    pending_edit: d.pendingEdit,
  };
  if (!partial) row.id = d.id;
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
}

/* ---------------- CONDITIONNEMENTS / VARIANTES (réutilise drink_barcodes) ---------------- */

// Une variante = un conditionnement précis (bouteille 33cl, canette 50cl, fût...) rattaché à un
// produit. Le code-barres est optionnel — une variante peut exister sans qu'on le connaisse
// encore. Cette table est la même que celle utilisée par le scanner dans l'app.
function rowToVariant(row) {
  return {
    id: row.id,
    drinkId: row.product_id,
    barcode: row.barcode,
    container: row.container,
    volumeMl: row.volume_ml,
    marketCountry: row.market_country,
    verified: !!row.verified,
  };
}

export async function loadDrinkVariants(drinkId) {
  const { data, error } = await supabase.from("drink_barcodes").select("*").eq("product_id", drinkId).order("created_at");
  if (error) {
    console.error("loadDrinkVariants:", error);
    return [];
  }
  return data.map(rowToVariant);
}

// Écritures "contrôlées" : elles RENDENT l'erreur au lieu de l'avaler (ex. code-barres déjà pris par un
// autre produit), pour que l'onglet Ajout rapide puisse la montrer. Les versions historiques plus bas
// gardent leur contrat (null / rien en cas de refus).
export async function createDrinkVariantChecked({ drinkId, container, volumeMl, barcode, marketCountry }) {
  const row = {
    id: `variant-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    product_id: drinkId,
    container: container || null,
    volume_ml: volumeMl || null,
    barcode: barcode || null,
    market_country: marketCountry || null,
    verified: false,
  };
  const { data, error } = await supabase.from("drink_barcodes").insert(row).select().single();
  if (error) {
    console.error("createDrinkVariant:", error);
    return { error };
  }
  return { variant: rowToVariant(data) };
}

export async function updateDrinkVariantChecked(id, { container, volumeMl, barcode, marketCountry }) {
  const patch = { container: container || null, volume_ml: volumeMl || null, barcode: barcode || null, market_country: marketCountry || null };
  const { error } = await supabase.from("drink_barcodes").update(patch).eq("id", id);
  if (error) {
    console.error("updateDrinkVariant:", error);
    return { error };
  }
  return { ok: true };
}

export async function deleteDrinkVariantChecked(id) {
  const { error } = await supabase.from("drink_barcodes").delete().eq("id", id);
  if (error) {
    console.error("deleteDrinkVariant:", error);
    return { error };
  }
  return { ok: true };
}

// Nom du produit qui détient déjà ce code-barres (pour expliquer un refus), ou null.
export async function findBarcodeOwnerName(barcode) {
  const { data: row } = await supabase.from("drink_barcodes").select("product_id").eq("barcode", barcode).maybeSingle();
  if (!row) return null;
  const { data: drink } = await supabase.from("drinks_directory").select("name").eq("id", row.product_id).maybeSingle();
  return drink?.name || null;
}

export async function createDrinkVariant(args) {
  const { variant } = await createDrinkVariantChecked(args);
  return variant || null;
}

export async function updateDrinkVariant(id, fields) {
  await updateDrinkVariantChecked(id, fields);
}

export async function deleteDrinkVariant(id) {
  await deleteDrinkVariantChecked(id);
}

/* ---------------- MILLÉSIMES (Vins & Bulles) ----------------
   Liste séparée des conditionnements/codes-barres : une année + son propre taux d'alcool (qui
   peut différer d'un millésime à l'autre pour un même vin). N'affecte pas le champ "Millésime"
   existant sur le produit lui-même. */
function rowToVintage(row) {
  return {
    id: row.id,
    productId: row.product_id,
    year: row.year,
    abv: row.abv != null ? Number(row.abv) : null,
    container: row.container || null,
    volumeMl: row.volume_ml != null ? Number(row.volume_ml) : null,
    barcode: row.barcode || null,
  };
}

export async function loadDrinkVintages(drinkId) {
  const { data, error } = await supabase.from("drink_vintages").select("*").eq("product_id", drinkId).order("year");
  if (error) {
    console.error("loadDrinkVintages:", error);
    return [];
  }
  return data.map(rowToVintage);
}

export async function createDrinkVintage({ drinkId, year, abv, container, volumeMl, barcode }) {
  const row = {
    id: `vintage-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    product_id: drinkId,
    year,
    abv: abv != null && abv !== "" ? abv : null,
    container: container || null,
    volume_ml: volumeMl || null,
    barcode: barcode ? barcode.trim() || null : null,
  };
  const { data, error } = await supabase.from("drink_vintages").insert(row).select().single();
  if (error) {
    console.error("createDrinkVintage:", error);
    return null;
  }
  return rowToVintage(data);
}

export async function updateDrinkVintage(id, { year, abv, container, volumeMl, barcode }) {
  const patch = {
    year,
    abv: abv != null && abv !== "" ? abv : null,
    container: container || null,
    volume_ml: volumeMl || null,
    barcode: barcode ? barcode.trim() || null : null,
  };
  const { error } = await supabase.from("drink_vintages").update(patch).eq("id", id);
  if (error) console.error("updateDrinkVintage:", error);
}

export async function deleteDrinkVintage(id) {
  const { error } = await supabase.from("drink_vintages").delete().eq("id", id);
  if (error) console.error("deleteDrinkVintage:", error);
}

/* ---------------- BRASSERIES & PRODUCTEURS ---------------- */

export async function loadGrapeVarieties() {
  const { data, error } = await supabase.from("grape_varieties").select("id, name, sparkling_only").order("name");
  if (error) {
    console.error("loadGrapeVarieties:", error);
    return [];
  }
  return data.map((row) => ({ id: row.id, name: row.name, sparklingOnly: !!row.sparkling_only }));
}

export async function createGrapeVariety(name) {
  const { data, error } = await supabase.from("grape_varieties").insert({ name: name.trim() }).select("id, name").single();
  if (error) {
    console.error("createGrapeVariety:", error);
    return null;
  }
  return data;
}

// Styles de bières & cidres modifiés depuis la gestion, par-dessus la liste figée : styles ajoutés à la main
// (code « perso_… »), et modifications d'un style de la liste figée (même code que lui : nouveau nom,
// nouveau groupe, ou masqué = supprimé). Lus par la gestion ET par l'app publique ; écrits uniquement par
// les rôles de la gestion (voir le SQL). `select("*")` : la colonne « hidden » vient d'un script SQL
// qui peut ne pas être encore passé, et son absence ne doit pas casser la lecture.
const rowToCustomStyle = (r) => ({ code: r.code, fr: r.fr, groupTitle: r.group_title, hidden: !!r.hidden });

export async function loadCustomBeerCiderStyles() {
  const { data, error } = await supabase.from("custom_beer_cider_styles").select("*").order("fr");
  if (error) {
    console.error("loadCustomBeerCiderStyles:", error);
    return [];
  }
  return data.map(rowToCustomStyle);
}

export async function createCustomBeerCiderStyle({ code, fr, groupTitle }) {
  const { data, error } = await supabase.from("custom_beer_cider_styles").insert({ code, fr, group_title: groupTitle }).select("*").single();
  if (error) {
    console.error("createCustomBeerCiderStyle:", error);
    return { error };
  }
  return { style: rowToCustomStyle(data) };
}

// Modifier un style (nom et/ou groupe) : met à jour sa ligne, ou la crée s'il vient de la liste figée
// (pas encore de ligne). Un style masqué qu'on enregistre redevient visible.
export async function saveCustomBeerCiderStyle({ code, fr, groupTitle }) {
  const { data, error } = await supabase
    .from("custom_beer_cider_styles")
    .upsert({ code, fr, group_title: groupTitle, hidden: false }, { onConflict: "code" })
    .select("*")
    .single();
  if (error) {
    console.error("saveCustomBeerCiderStyle:", error);
    return { error };
  }
  return { style: rowToCustomStyle(data) };
}

// Combien de produits portent ce style (pour prévenir avant de le supprimer).
export async function countDrinksWithBeerCiderStyle(code) {
  const { data, error } = await supabase.rpc("count_drinks_with_beer_cider_style", { p_code: code });
  if (error) {
    console.error("countDrinksWithBeerCiderStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de tous les produits qui le portent, puis le supprime (ou le masque, s'il
// vient de la liste figée) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteCustomBeerCiderStyle({ code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_beer_cider_style", { p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteCustomBeerCiderStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Listes de la fiche produit modifiables depuis la gestion (arômes & saveurs, puis accords, moment, verre) :
// éléments ajoutés à la main (code « perso_… ») et modifications d'un élément de la liste figée (même code :
// nouveau nom, nouveau groupe, ou masqué = supprimé). Une seule table pour toutes ces listes
// (custom_list_items), distinguées par list_key. Lue par la gestion ; écrite uniquement par les rôles de la
// gestion (voir le SQL). Un échec de lecture rend une liste vide : on retombe sur la liste figée.
// kcalPer100ml : énergie propre à l'élément (dérivés des bières), null = pas de valeur (l'appli utilise alors celle du produit).
const rowToCustomListItem = (r) => ({
  code: r.code,
  fr: r.fr,
  groupTitle: r.group_title ?? "",
  hidden: !!r.hidden,
  kcalPer100ml: r.kcal_per_100ml ?? null,
});

export async function loadCustomListItems(listKey) {
  const { data, error } = await supabase.from("custom_list_items").select("*").eq("list_key", listKey).order("fr");
  if (error) {
    console.error("loadCustomListItems:", error);
    return [];
  }
  return data.map(rowToCustomListItem);
}

export async function createCustomListItem(listKey, { code, fr, groupTitle, kcalPer100ml }) {
  const row = { list_key: listKey, code, fr, group_title: groupTitle };
  // Colonne d'énergie envoyée seulement par les listes qui en ont une (dérivés) : les autres ne la touchent pas.
  if (kcalPer100ml !== undefined) row.kcal_per_100ml = kcalPer100ml;
  const { data, error } = await supabase.from("custom_list_items").insert(row).select("*").single();
  if (error) {
    console.error("createCustomListItem:", error);
    return { error };
  }
  return { item: rowToCustomListItem(data) };
}

// Modifier un élément (nom et/ou groupe) : met à jour sa ligne, ou la crée s'il vient de la liste figée
// (pas encore de ligne). Un élément masqué qu'on enregistre redevient visible.
export async function saveCustomListItem(listKey, { code, fr, groupTitle, kcalPer100ml }) {
  const row = { list_key: listKey, code, fr, group_title: groupTitle, hidden: false };
  // undefined = liste sans énergie : la colonne n'est pas touchée ; null = valeur effacée (l'appli reprend celle du produit).
  if (kcalPer100ml !== undefined) row.kcal_per_100ml = kcalPer100ml;
  const { data, error } = await supabase
    .from("custom_list_items")
    .upsert(row, { onConflict: "list_key,code" })
    .select("*")
    .single();
  if (error) {
    console.error("saveCustomListItem:", error);
    return { error };
  }
  return { item: rowToCustomListItem(data) };
}

// Combien de produits portent cet élément (pour prévenir avant de le supprimer).
export async function countDrinksWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de tous les produits qui le portent, puis le supprime (ou le masque, s'il
// vient de la liste figée) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteCustomListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteCustomListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Dérivés des bières, des spiritueux et des thés (listes « beer_derivative », « spirit_derivative », « tea_derivative », colonne drinks_directory.derivatives) : comptés et retirés dans cette seule colonne,
// par des fonctions SQL propres (voir le script « derives-1-ecriture »), comme celles des lieux, producteurs et marques.
export async function countDrinksWithDerivative(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_derivative", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithDerivative:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un dérivé : le retire de tous les produits qui le portent, puis le supprime (ou le masque, s'il vient de la liste de
// départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteDerivative(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_derivative", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteDerivative:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Styles des Softs & Eaux (liste « water_style » de custom_list_items, colonne drinks_directory.styles) : comptés et retirés
// uniquement parmi les produits Softs & Eaux, car cette colonne est aussi celle des bières et des vins. Fonctions SQL
// propres (voir le script « eau-styles »), comme celles des lieux, producteurs et marques.
export async function countDrinksWithSoftStyle(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_soft_style", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithSoftStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de tous les produits Softs & Eaux qui le portent, puis le supprime (ou le masque, s'il vient
// de la liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteSoftStyle(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_soft_style", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteSoftStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Styles des vins (listes « wine_style » et « sparkling_wine_style » de custom_list_items, colonne drinks_directory.styles) : comptés et
// retirés uniquement parmi les produits Vins & Bulles, car cette colonne est aussi celle des bières, des spiritueux et des softs. Fonctions
// SQL propres (voir le script « vins-styles-1-fonctions »), sur le modèle de celles des softs.
export async function countDrinksWithWineStyle(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_wine_style", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithWineStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de tous les vins qui le portent, puis le supprime (ou le masque, s'il vient de la liste de départ) — en une
// seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteWineStyle(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_wine_style", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteWineStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Styles des spiritueux (les 16 listes « whisky_style », « rum_style »… de custom_list_items, colonne drinks_directory.styles) : comptés et
// retirés uniquement parmi les produits Spiritueux, car cette colonne est aussi celle des bières, des vins et des softs. Fonctions SQL
// propres (voir le script « spiritueux-styles-1-fonctions »), sur le modèle de celles des vins et des softs.
export async function countDrinksWithSpiritStyle(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_spirit_style", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithSpiritStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de tous les spiritueux qui le portent, puis le supprime (ou le masque, s'il vient de la liste de départ) —
// en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteSpiritStyle(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_spirit_style", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteSpiritStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Styles des Boissons chaudes (liste « coffee_style » de custom_list_items, colonne drinks_directory.styles) : comptés et retirés
// uniquement parmi les produits Boissons chaudes, car cette colonne est aussi celle des bières, des vins et des softs. Fonctions
// SQL propres (voir le script « cafe-styles »), sur le modèle de celles des softs.
export async function countDrinksWithHotStyle(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_hot_style", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithHotStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de toutes les boissons chaudes qui le portent, puis le supprime (ou le masque, s'il vient de
// la liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteHotStyle(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_hot_style", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteHotStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Styles des Cocktails / Mocktails (listes « cocktail_style » et « mocktail_style » de custom_list_items, colonne drinks_directory.styles) : comptés et retirés
// uniquement parmi les produits Cocktails / Mocktails, car cette colonne est aussi celle des bières, des vins, des softs et des boissons
// chaudes. Fonctions SQL propres (voir le script « cocktail-styles », qui accepte les deux listes), sur le modèle de celles des boissons chaudes.
export async function countDrinksWithCocktailStyle(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_cocktail_style", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithCocktailStyle:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un style : le retire de tous les cocktails / mocktails qui le portent, puis le supprime (ou le masque, s'il vient de la
// liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteCocktailStyle(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_cocktail_style", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteCocktailStyle:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Caractéristiques & labels des Softs & Eaux (liste « soft_characteristic » de custom_list_items, colonne drinks_directory.characteristics) :
// comptées et retirées uniquement parmi les produits Softs & Eaux, car cette colonne est aussi celle des bières, des vins et des spiritueux.
// Fonctions SQL propres (voir le script « softs-caracteristiques »), sur le modèle de celles des styles des softs.
export async function countDrinksWithSoftCharacteristic(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_soft_characteristic", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithSoftCharacteristic:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer une caractéristique : la retire de tous les produits Softs & Eaux qui la portent, puis la supprime (ou la masque, si elle vient de
// la liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteSoftCharacteristic(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_soft_characteristic", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteSoftCharacteristic:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Caractéristiques & labels des Cocktails / Mocktails (liste « cocktail_characteristic » de custom_list_items, colonne
// drinks_directory.characteristics) : comptées et retirées uniquement parmi les produits Cocktails / Mocktails, car cette colonne est aussi celle
// des bières, des vins, des spiritueux et des softs. Fonctions SQL propres (voir le script « cocktails-caracteristiques »), sur le modèle de
// celles des caractéristiques des softs.
export async function countDrinksWithCocktailCharacteristic(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_cocktail_characteristic", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithCocktailCharacteristic:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer une caractéristique : la retire de tous les cocktails / mocktails qui la portent, puis la supprime (ou la masque, si elle vient de
// la liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteCocktailCharacteristic(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_cocktail_characteristic", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteCocktailCharacteristic:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Caractéristiques & labels des Boissons chaudes (liste « hot_characteristic » de custom_list_items, colonne
// drinks_directory.characteristics) : comptées et retirées uniquement parmi les produits Boissons chaudes, car cette colonne est aussi celle
// des bières, des vins, des spiritueux, des softs et des cocktails. Fonctions SQL propres (voir le script « boissons-chaudes-caracteristiques »),
// sur le modèle de celles des caractéristiques des cocktails.
export async function countDrinksWithHotCharacteristic(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_hot_characteristic", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithHotCharacteristic:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer une caractéristique : la retire de toutes les boissons chaudes qui la portent, puis la supprime (ou la masque, si elle vient de
// la liste de départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteHotCharacteristic(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_hot_characteristic", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteHotCharacteristic:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Caractéristiques & labels des Snacks (liste « snack_characteristic » de custom_list_items, colonne drinks_directory.characteristics) :
// comptées et retirées uniquement parmi les produits Snacks, car cette colonne est aussi celle des bières, des vins, des spiritueux, des
// softs, des cocktails et des boissons chaudes. Fonctions SQL propres (voir le script « snacks-caracteristiques »), sur le modèle de celles
// des caractéristiques des boissons chaudes.
export async function countDrinksWithSnackCharacteristic(listKey, code) {
  const { data, error } = await supabase.rpc("count_drinks_with_snack_characteristic", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countDrinksWithSnackCharacteristic:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer une caractéristique : la retire de tous les snacks qui la portent, puis la supprime (ou la masque, si elle vient de la liste de
// départ) — en une seule opération côté base. Rend le nombre de produits modifiés.
export async function deleteSnackCharacteristic(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_snack_characteristic", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteSnackCharacteristic:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Fiche Lieu : les mêmes listes modifiables (moyens de paiement, types d'établissement, aménités), avec en plus un
// ordre d'affichage (table custom_list_order : une ligne par liste, la suite des codes dans l'ordre voulu, lisible
// par tous, écrite par la gestion). Un échec de lecture rend un ordre vide : la liste garde son ordre de départ.
export async function loadCustomListOrder(listKey) {
  const { data, error } = await supabase.from("custom_list_order").select("codes").eq("list_key", listKey).maybeSingle();
  if (error) {
    console.error("loadCustomListOrder:", error);
    return [];
  }
  return Array.isArray(data?.codes) ? data.codes.filter((c) => typeof c === "string") : [];
}

// Enregistre l'ordre d'une liste (la suite complète des codes, dans l'ordre voulu).
export async function saveCustomListOrder(listKey, codes) {
  const { data, error } = await supabase
    .from("custom_list_order")
    .upsert({ list_key: listKey, codes, updated_at: new Date().toISOString() }, { onConflict: "list_key" })
    .select("codes")
    .single();
  if (error) {
    console.error("saveCustomListOrder:", error);
    return { error };
  }
  return { codes: Array.isArray(data?.codes) ? data.codes : codes };
}

// Combien de lieux portent cet élément (pour prévenir avant de le supprimer).
export async function countVenuesWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_venues_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countVenuesWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de tous les lieux qui le portent et de l'ordre de sa liste, puis le supprime (ou
// le masque, s'il vient de la liste figée) — en une seule opération côté base. Rend le nombre de lieux modifiés.
export async function deleteVenueListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_venue_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteVenueListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Fiche Producteur : mêmes listes modifiables (type et profil du producteur), avec l'ordre d'affichage.
// Combien de producteurs portent cet élément (pour prévenir avant de le supprimer).
export async function countProducersWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_producers_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countProducersWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de tous les producteurs qui le portent et de l'ordre de sa liste, puis le supprime (ou
// le masque, s'il vient de la liste figée) — en une seule opération côté base. Rend le nombre de producteurs modifiés.
export async function deleteProducerListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_producer_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteProducerListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Fiche Shop : même liste modifiable (catégorie de shop), avec l'ordre d'affichage.
// Combien de shops portent cet élément (pour prévenir avant de le supprimer).
export async function countShopsWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_shops_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countShopsWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de tous les shops qui le portent et de l'ordre de sa liste, puis le supprime (ou
// le masque, s'il vient de la liste figée) — en une seule opération côté base. Rend le nombre de shops modifiés.
export async function deleteShopListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_shop_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteShopListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Formulaire Événement (BibaCal) : même liste modifiable (catégorie d'un événement), avec l'ordre d'affichage.
// Combien d'événements portent cet élément (pour prévenir avant de le supprimer).
export async function countEventsWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_events_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countEventsWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de tous les événements qui le portent et de l'ordre de sa liste, puis le supprime (ou
// le masque, s'il vient de la liste figée) — en une seule opération côté base. Rend le nombre d'événements modifiés.
export async function deleteEventListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_event_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteEventListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

// Fiche Marque : mêmes listes modifiables (classification et type de marque), avec l'ordre d'affichage.
// Combien de marques portent cet élément (pour prévenir avant de le supprimer).
export async function countBrandsWithListItem(listKey, code) {
  const { data, error } = await supabase.rpc("count_brands_with_list_item", { p_list: listKey, p_code: code });
  if (error) {
    console.error("countBrandsWithListItem:", error);
    return { error };
  }
  return { count: Number(data) || 0 };
}

// Supprimer un élément : le retire de toutes les marques qui le portent et de l'ordre de sa liste, puis le supprime (ou
// le masque, s'il vient de la liste figée) — en une seule opération côté base. Rend le nombre de marques modifiées.
export async function deleteBrandListItem(listKey, { code, fr, groupTitle }) {
  const { data, error } = await supabase.rpc("delete_brand_list_item", { p_list: listKey, p_code: code, p_fr: fr, p_group_title: groupTitle });
  if (error) {
    console.error("deleteBrandListItem:", error);
    return { error };
  }
  return { removedFrom: Number(data) || 0 };
}

export async function loadBreweriesDirectory() {
  const { data, error } = await supabase.from("breweries_directory").select("*").order("name");
  if (error) {
    console.error("loadBreweriesDirectory:", error);
    return [];
  }
  return data.map(rowToBrewery);
}

export async function createBrewery(brewery) {
  const { data, error } = await supabase.from("breweries_directory").insert(breweryToRow(brewery)).select().single();
  if (error) {
    console.error("createBrewery:", error);
    return null;
  }
  return rowToBrewery(data);
}

export async function updateBrewery(id, patch) {
  const { error } = await supabase.from("breweries_directory").update(breweryToRow(patch, true)).eq("id", id);
  if (error) {
    console.error("updateBrewery:", error);
    return { error: error.message };
  }
  return { ok: true };
}

export async function deleteBrewery(id) {
  const { data, error } = await supabase.from("breweries_directory").delete().eq("id", id).select();
  if (error) {
    console.error("deleteBrewery:", error);
    return { error: error.message };
  }
  if (!data || data.length === 0) {
    return { error: "Vous n'avez pas les droits nécessaires pour supprimer cette fiche." };
  }
  return { ok: true };
}

function rowToBrewery(row) {
  return {
    id: row.id,
    name: row.name,
    subtitle: row.subtitle,
    country: row.country,
    profilePhotoUrl: row.profile_photo_url,
    coverPhotoUrl: row.cover_photo_url,
    galleryPhotos: row.gallery_photos || [],
    videoLinks: row.video_links || [],
    streetName: row.street_name,
    streetNumber: row.street_number,
    postalCode: row.postal_code,
    city: row.city,
    village: row.village,
    lat: row.lat,
    lng: row.lng,
    geocodeStatus: row.geocode_status,
    geocodeSource: row.geocode_source,
    geocodeConfidence: row.geocode_confidence ?? null,
    phone: row.phone,
    email: row.email,
    website: row.website,
    googleUrl: row.google_url,
    whatsappUrl: row.whatsapp_url,
    facebookUrl: row.facebook_url,
    instagramUrl: row.instagram_url,
    linkedinUrl: row.linkedin_url,
    youtubeUrl: row.youtube_url,
    tiktokUrl: row.tiktok_url,
    snapchatUrl: row.snapchat_url,
    producerTypes: row.producer_types || [],
    producerProfiles: row.producer_profiles || [],
    linkedVenueId: row.linked_venue_id,
    status: row.status,
    aliases: row.aliases || [],
    alternateName: row.alternate_name,
    translations: row.translations || [],
    certificationLevel: row.certification_level,
    duplicateOfId: row.duplicate_of_id,
    openReportsCount: row.open_reports_count || 0,
    ownerManaged: !!row.owner_managed,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
    pendingContributionsCount: row.pending_contributions_count || 0,
    createdVia: row.created_via,
    pendingEdit: row.pending_edit || null,
  };
}

function breweryToRow(b, partial = false) {
  const row = {
    name: b.name,
    subtitle: b.subtitle,
    country: b.country,
    profile_photo_url: b.profilePhotoUrl,
    cover_photo_url: b.coverPhotoUrl,
    gallery_photos: b.galleryPhotos,
    video_links: b.videoLinks,
    street_name: b.streetName,
    street_number: b.streetNumber,
    postal_code: b.postalCode,
    city: b.city,
    village: b.village,
    lat: b.lat,
    lng: b.lng,
    geocode_status: b.geocodeStatus,
    geocode_source: b.geocodeSource,
    geocode_confidence: b.geocodeConfidence,
    phone: b.phone,
    email: b.email,
    website: b.website,
    google_url: b.googleUrl,
    whatsapp_url: b.whatsappUrl,
    facebook_url: b.facebookUrl,
    instagram_url: b.instagramUrl,
    tiktok_url: b.tiktokUrl,
    snapchat_url: b.snapchatUrl,
    linkedin_url: b.linkedinUrl,
    youtube_url: b.youtubeUrl,
    producer_types: b.producerTypes,
    producer_profiles: b.producerProfiles,
    linked_venue_id: b.linkedVenueId,
    status: b.status,
    aliases: b.aliases,
    alternate_name: b.alternateName,
    translations: b.translations,
    certification_level: b.certificationLevel,
    duplicate_of_id: b.duplicateOfId,
    owner_managed: b.ownerManaged,
    submitted_by: b.submittedBy,
    submitted_at: b.submittedAt ? new Date(b.submittedAt).toISOString() : undefined,
    pending_edit: b.pendingEdit,
  };
  if (!partial) row.id = b.id;
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
}

export async function uploadBreweryPhoto(breweryId, file, kind) {
  const dims = kind === "cover" ? [1200, 400] : [400, 400];
  const blob = await resizeImageTo(file, dims[0], dims[1]);
  const imageBase64 = await blobToBase64(blob);
  const path = `${breweryId}-${kind}-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "brewery-photos", path, imageBase64, contentType: "image/jpeg", entityType: "producer", entityId: breweryId, kind: kind === "cover" ? "cover" : "profile_photo" },
  });
  if (error) {
    console.error("uploadBreweryPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadBreweryPhoto:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadBreweryGalleryPhoto(breweryId, file) {
  const blob = await resizeImageTo(file, 1000, 1000);
  const imageBase64 = await blobToBase64(blob);
  const path = `${breweryId}-gallery-${Date.now()}-${Math.floor(Math.random() * 10000)}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "brewery-photos", path, imageBase64, contentType: "image/jpeg", entityType: "producer", entityId: breweryId, kind: "gallery" },
  });
  if (error) {
    console.error("uploadBreweryGalleryPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadBreweryGalleryPhoto:", data.error);
    return null;
  }
  return data.url;
}

// Images d'un shop (image de profil 400×400, image de couverture 1200×400) : même fonction d'envoi (vérification de contenu) que les producteurs.
export async function uploadShopPhoto(shopId, file, kind) {
  const dims = kind === "cover" ? [1200, 400] : [400, 400];
  const blob = await resizeImageTo(file, dims[0], dims[1]);
  const imageBase64 = await blobToBase64(blob);
  const path = `${shopId}-${kind}-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "shop-photos", path, imageBase64, contentType: "image/jpeg", entityType: "shop", entityId: shopId, kind: kind === "cover" ? "cover" : "profile_photo" },
  });
  if (error) {
    console.error("uploadShopPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadShopPhoto:", data.error);
    return null;
  }
  return data.url;
}

/* ---------------- MARQUES ---------------- */

export async function loadBrandsDirectory() {
  const { data, error } = await supabase.from("brands_directory").select("*").order("name");
  if (error) {
    console.error("loadBrandsDirectory:", error);
    return [];
  }
  return data.map(rowToBrand);
}

export async function createBrand(brand) {
  const { data, error } = await supabase.from("brands_directory").insert(brandToRow(brand)).select().single();
  if (error) {
    console.error("createBrand:", error);
    return null;
  }
  return rowToBrand(data);
}

export async function updateBrand(id, patch) {
  const { error } = await supabase.from("brands_directory").update(brandToRow(patch, true)).eq("id", id);
  if (error) {
    console.error("updateBrand:", error);
    return { error: error.message };
  }
  return { ok: true };
}

export async function deleteBrand(id) {
  const { data, error } = await supabase.from("brands_directory").delete().eq("id", id).select();
  if (error) {
    console.error("deleteBrand:", error);
    return { error: error.message };
  }
  if (!data || data.length === 0) {
    return { error: "Vous n'avez pas les droits nécessaires pour supprimer cette fiche." };
  }
  return { ok: true };
}

function rowToBrand(row) {
  return {
    id: row.id,
    name: row.name,
    alternateName: row.alternate_name,
    translations: row.translations || [],
    slogan: row.slogan,
    logoUrl: row.logo_url,
    coverPhotoUrl: row.cover_photo_url,
    galleryPhotos: row.gallery_photos || [],
    videoLinks: row.video_links || [],
    foundedYear: row.founded_year,
    originCountry: row.origin_country,
    originRegion: row.origin_region,
    originCity: row.origin_city,
    classifications: row.classifications || [],
    brandTypes: row.brand_types || [],
    website: row.website,
    facebookUrl: row.facebook_url,
    instagramUrl: row.instagram_url,
    tiktokUrl: row.tiktok_url,
    youtubeUrl: row.youtube_url,
    snapchatUrl: row.snapchat_url,
    producerIds: row.producer_ids || [],
    brandOwner: row.brand_owner,
    status: row.status,
    aliases: row.aliases || [],
    certificationLevel: row.certification_level,
    duplicateOfId: row.duplicate_of_id,
    openReportsCount: row.open_reports_count || 0,
    ownerManaged: !!row.owner_managed,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : null,
    pendingContributionsCount: row.pending_contributions_count || 0,
    createdVia: row.created_via,
    pendingEdit: row.pending_edit || null,
  };
}

function brandToRow(b, partial = false) {
  const row = {
    name: b.name,
    alternate_name: b.alternateName,
    translations: b.translations,
    slogan: b.slogan,
    logo_url: b.logoUrl,
    cover_photo_url: b.coverPhotoUrl,
    gallery_photos: b.galleryPhotos,
    video_links: b.videoLinks,
    founded_year: b.foundedYear,
    origin_country: b.originCountry,
    origin_region: b.originRegion,
    origin_city: b.originCity,
    classifications: b.classifications,
    brand_types: b.brandTypes,
    website: b.website,
    facebook_url: b.facebookUrl,
    instagram_url: b.instagramUrl,
    tiktok_url: b.tiktokUrl,
    snapchat_url: b.snapchatUrl,
    youtube_url: b.youtubeUrl,
    producer_ids: b.producerIds,
    // L'app (bibamus-web) ne lit encore que l'ancien champ à un seul producteur — tant qu'elle
    // n'est pas mise à jour elle aussi, on le maintient au premier producteur de la liste pour
    // qu'elle reste à peu près à jour plutôt que figée sur une très vieille valeur.
    producer_id: b.producerIds?.[0] || null,
    brand_owner: b.brandOwner,
    status: b.status,
    aliases: b.aliases,
    certification_level: b.certificationLevel,
    duplicate_of_id: b.duplicateOfId,
    owner_managed: b.ownerManaged,
    submitted_by: b.submittedBy,
    submitted_at: b.submittedAt ? new Date(b.submittedAt).toISOString() : undefined,
    pending_edit: b.pendingEdit,
  };
  if (!partial) row.id = b.id;
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
}

export async function uploadBrandLogo(brandId, file) {
  const blob = await resizeImageTo(file, 400, 400);
  const imageBase64 = await blobToBase64(blob);
  const path = `${brandId}-logo-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "brand-logos", path, imageBase64, contentType: "image/jpeg", entityType: "brand", entityId: brandId, kind: "logo" },
  });
  if (error) {
    console.error("uploadBrandLogo:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadBrandLogo:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadBrandCoverPhoto(brandId, file) {
  const blob = await resizeImageTo(file, 1200, 400);
  const imageBase64 = await blobToBase64(blob);
  const path = `${brandId}-cover-${Date.now()}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "brand-logos", path, imageBase64, contentType: "image/jpeg", entityType: "brand", entityId: brandId, kind: "cover" },
  });
  if (error) {
    console.error("uploadBrandCoverPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadBrandCoverPhoto:", data.error);
    return null;
  }
  return data.url;
}

export async function uploadBrandGalleryPhoto(brandId, file) {
  const blob = await resizeImageTo(file, 1000, 1000);
  const imageBase64 = await blobToBase64(blob);
  const path = `${brandId}-gallery-${Date.now()}-${Math.floor(Math.random() * 10000)}.jpg`;
  const { data, error } = await supabase.functions.invoke("moderate-and-upload-photo", {
    body: { bucket: "brand-logos", path, imageBase64, contentType: "image/jpeg", entityType: "brand", entityId: brandId, kind: "gallery" },
  });
  if (error) {
    console.error("uploadBrandGalleryPhoto:", error);
    return null;
  }
  if (data?.error) {
    console.error("uploadBrandGalleryPhoto:", data.error);
    return null;
  }
  return data.url;
}

// Vraie recherche transversale de la barre du haut — un vrai appel par catégorie, en
// parallèle, limité à 5 résultats chacun (aperçu rapide, pas un vrai remplacement des tableaux
// complets de chaque écran). Utilise search_text quand la vraie table l'a déjà (lieux,
// produits, marques, producteurs) ; les vrais comptes (utilisateurs/business/administrateurs)
// n'ont pas cette vraie colonne, donc recherche sur nom/email directement.
export async function globalSearch(query) {
  const q = (query || "").trim();
  if (!q) return { venues: [], drinks: [], brands: [], breweries: [], users: [], business: [], admins: [] };
  const nq = normalizeSearchText(q);

  const [venuesRes, drinksRes, brandsRes, breweriesRes, usersRes, businessRes, adminsRes] = await Promise.all([
    supabase.from("public_venues").select("id, name, city").ilike("search_text", `%${nq}%`).limit(5),
    loadDrinksPage({ search: q, pageSize: 5 }),
    supabase.from("brands_directory").select("id, name").ilike("search_text", `%${nq}%`).limit(5),
    supabase.from("breweries_directory").select("id, name, country").ilike("search_text", `%${nq}%`).limit(5),
    supabase.from("profiles").select("id, name, last_name, email, bibro_code").eq("role", "user").or(`name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%,bibro_code.ilike.%${q}%`).limit(5),
    supabase.from("profiles").select("id, company_name, email").eq("role", "business").ilike("company_name", `%${q}%`).limit(5),
    supabase
      .from("profiles")
      .select("id, name, last_name, email, role")
      .in("role", ["editor", "super_editor", "moderator", "admin", "super_admin"])
      .or(`name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%`)
      .limit(5),
  ]);

  return {
    venues: venuesRes.data || [],
    drinks: ((drinksRes || {}).items || []).slice(0, 5),
    brands: brandsRes.data || [],
    breweries: breweriesRes.data || [],
    users: usersRes.data || [],
    business: businessRes.data || [],
    admins: adminsRes.data || [],
  };
}

// Vrai changement de son propre mot de passe (Paramètres > Mon profil) — vraie session déjà
// active, pas besoin de connaître l'ancien mot de passe (Supabase Auth le permet tant que la
// vraie session est valide).
export async function updateOwnPassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return { error: authPasswordErrorText(error) };
  return { ok: true };
}

// Supabase Auth refuse un mot de passe trouvé dans une liste de mots de passe volés (réglage
// « Prevent use of leaked passwords ») avec l'erreur « weak_password » et la raison « pwned » ;
// son texte est en anglais, on le remplace donc ici. Toute autre erreur garde le texte de Supabase.
function authPasswordErrorText(error) {
  if (error.code === "weak_password") {
    const reasons = Array.isArray(error.reasons) ? error.reasons : [];
    if (reasons.length === 0 || reasons.includes("pwned")) {
      return "Ce mot de passe est apparu dans des fuites de données : choisis-en un autre.";
    }
  }
  return error.message;
}

// Vraies préférences de notification personnelles (Paramètres > Notifications) — quels vrais
// événements comptent dans la vraie cloche de cet administrateur.
export async function updateNotificationPrefs(userId, prefs) {
  const { error } = await supabase.from("profiles").update({ notification_prefs: prefs }).eq("id", userId);
  if (error) return { error: error.message };
  return { ok: true };
}

// Vrai service client du MVP "Compléter avec l'IA" — aucune écriture directe dans la vraie
// table de l'entité elle-même : requestAICompletion se contente de déclencher la vraie
// fonction serveur (qui écrit dans ai_proposals), et resolveAIProposal n'écrit dans la vraie
// fiche produit qu'après un vrai clic explicite "Accepter" côté administrateur.
export async function requestAICompletion(entityType, entityId) {
  const { data, error } = await supabase.functions.invoke("ai-complete-entity", { body: { entityType, entityId } });
  if (error) return { error: await extractFunctionError(error) };
  if (data?.error) return { error: data.error };
  return { ok: true, proposals: data.proposals || [] };
}

export async function loadPendingAIProposals(entityType, entityId) {
  const { data, error } = await supabase
    .from("ai_proposals")
    .select("*")
    .eq("entity_type", entityType)
    .eq("entity_id", entityId)
    .eq("status", "pending")
    .order("created_at");
  if (error) {
    console.error("loadPendingAIProposals:", error);
    return [];
  }
  return data;
}

// action: "accepted" | "rejected". Pour "accepted", écrit aussi la vraie valeur dans la vraie
// table drinks_directory via updateDrink — jamais l'inverse (jamais drinks_directory modifié
// sans ce vrai passage explicite). updateDrink attend des vraies clés camelCase (comme le
// reste de la plateforme), alors que proposal.field est en snake_case (nom de colonne tel
// qu'utilisé par la fonction serveur) — vraie conversion nécessaire ici.
const ARRAY_FIELDS = new Set(["styles"]);
const snakeToCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

export async function resolveAIProposal(proposal, action) {
  if (action === "accepted") {
    const camelField = snakeToCamel(proposal.field);
    const value = ARRAY_FIELDS.has(proposal.field)
      ? proposal.proposed_value.split(",").map((v) => v.trim()).filter(Boolean)
      : proposal.proposed_value;
    const writeResult = await updateDrink(proposal.entity_id, { [camelField]: value });
    if (writeResult.error) return { error: writeResult.error };
  }
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("ai_proposals")
    .update({ status: action, resolved_at: new Date().toISOString(), resolved_by: user?.id || null })
    .eq("id", proposal.id);
  if (error) return { error: error.message };
  return { ok: true };
}
