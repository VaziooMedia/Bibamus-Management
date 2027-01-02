import React, { useState } from "react";
import { createPlayGameGroup, savePlayGameGroup, deletePlayGameGroup, reorderPlayGameGroups, loadPlayGameGroups, groupTranslations, PLAY_GAME_GROUP_NAME_MAX } from "../data/playGames.js";
import { WHEEL_LANGUAGES, WHEEL_TRANSLATION_LANGUAGES } from "../data/playWheels.js";
import { NavIcon } from "./icons.jsx";
import { DragHandle, CARD, BORDER, INK, MUTED, GREEN, RED, inputStyle, primaryButton, quietButton, iconButton } from "./fortuneWheelUi.jsx";

// La section « Catégories » de la page BibaPlay (PlayGamesScreen), au-dessus des jeux. Une catégorie = un onglet de la liste des jeux de l'app (Bibamus, Hasard, Classiques au départ) ; un jeu se range
// dans une catégorie depuis son bloc (« Catégorie »). Même fonctionnement que la section « Thèmes » de The Fortune Wheel (FortuneWheelThemesSection) : un bloc par catégorie avec poignée (glisser-déposer :
// l'ordre des onglets de l'app), nom, crayon (ouvre le formulaire dans le bloc) et croix (supprime, avec confirmation : ses jeux restent et passent dans l'onglet « Autres »). Le formulaire : le nom en français
// (celui que l'app lit) et ses sept traductions (préparation du multilingue, l'app ne les lit pas encore), « Enregistrer » et « Annuler » ; Entrée enregistre, Échap annule. « + Nouvelle catégorie » ouvre le
// même formulaire en haut de la liste (la catégorie neuve se range en dernière place). Tout est dans la table `play_game_groups` (voir bibamus-web/docs/DATABASE.md, « Les catégories des jeux de BibaPlay »).
// L'état `groups` est celui de la page (PlayGamesScreen), qui en a besoin pour ranger les jeux ; `onDeleted(id)` lui dit qu'une catégorie a disparu (ses jeux n'ont plus de catégorie). « Autres » est un nom réservé.

const NAME_HINT = `${PLAY_GAME_GROUP_NAME_MAX} caractères max.`; // le grisé de la case du nom en français (s'efface à la première frappe)
const bigPrimary = { ...primaryButton, padding: "9px 16px", fontSize: "13px" };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "7px 14px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };

// Le formulaire d'une catégorie (neuve ou à modifier) : huit cases (français + sept langues), une par ligne. `group` vide : une catégorie neuve.
function GroupForm({ group, busy, problem, onSave, onCancel }) {
  const [name, setName] = useState(group ? group.name : "");
  const [translations, setTranslations] = useState(group ? groupTranslations(group) : Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, ""])));
  const longest = Math.max(12, name.length === 0 ? NAME_HINT.length : 0, name.length, ...Object.values(translations).map((t) => t.length)) + 4;
  const keys = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!busy) onSave({ name, translations });
    }
    if (e.key === "Escape") onCancel();
  };
  return (
    <div data-group-form={group ? group.id : "new"} style={{ flex: "1 1 100%", minWidth: 0 }}>
      <div style={{ display: "grid", gridTemplateColumns: `auto ${longest}ch`, gap: "6px 12px", alignItems: "center", justifyContent: "start" }}>
        {WHEEL_LANGUAGES.map((lang) => {
          const isFrench = lang.code === "fr";
          return (
            <React.Fragment key={lang.code}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>{lang.label}</span>
              <input
                data-group-field={lang.code}
                value={isFrench ? name : translations[lang.code]}
                autoFocus={isFrench}
                maxLength={PLAY_GAME_GROUP_NAME_MAX}
                placeholder={isFrench ? NAME_HINT : undefined}
                aria-label={isFrench ? "Nom de la catégorie" : `Nom de la catégorie (${lang.label})`}
                onChange={(e) => (isFrench ? setName(e.target.value) : setTranslations((prev) => ({ ...prev, [lang.code]: e.target.value })))}
                onKeyDown={keys}
                style={{ ...inputStyle, width: "100%", maxWidth: "100%", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "15px", padding: "5px 10px" }}
              />
            </React.Fragment>
          );
        })}
      </div>
      {problem && (
        <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "10px 0 0" }}>
          {problem}
        </p>
      )}
      <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
        <button type="button" data-group-save onClick={() => onSave({ name, translations })} disabled={busy} style={{ ...bigPrimary, opacity: busy ? 0.5 : 1, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "Enregistrement..." : group ? "Enregistrer" : "Créer"}
        </button>
        <button type="button" data-group-cancel onClick={onCancel} disabled={busy} style={ghostButton}>
          Annuler
        </button>
      </div>
    </div>
  );
}

// Un bloc de catégorie : poignée, nom, crayon, croix (avec confirmation).
function GroupRow({ group, busy, anyBusy, dragging, lineShadow, editing, problem, onEdit, onSave, onCancel, onDelete, onHandleStart, onHandleEnd, onDragOver, onDrop }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      data-group-row={group.id}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "10px 14px 10px 10px", opacity: dragging ? 0.45 : 1, boxShadow: lineShadow || "none" }}
    >
      {editing ? (
        <GroupForm group={group} busy={busy} problem={problem} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          <DragHandle wheel={{ id: group.id, title: group.name }} disabled={anyBusy} onStart={onHandleStart} onEnd={onHandleEnd} />
          <div data-group-name style={{ flex: "1 1 160px", minWidth: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", color: INK, overflowWrap: "anywhere" }}>
            {group.name}
          </div>
          <button type="button" data-edit-group={group.id} onClick={() => onEdit(group)} disabled={anyBusy} aria-label={`Modifier ${group.name}`} title="Éditer la catégorie" style={{ ...iconButton, display: "inline-flex" }}>
            <NavIcon name="pencil" size={17} color={MUTED} />
          </button>
          {confirming ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: INK, flexWrap: "wrap" }}>
              Supprimer ? Ses jeux iront dans « Autres ».
              <button
                type="button"
                data-confirm-delete-group
                onClick={() => {
                  setConfirming(false);
                  onDelete(group);
                }}
                disabled={busy}
                style={{ ...primaryButton, background: RED, color: INK, padding: "5px 9px" }}
              >
                Oui
              </button>
              <button type="button" onClick={() => setConfirming(false)} style={{ ...quietButton, padding: "3px 8px" }}>
                Non
              </button>
            </span>
          ) : (
            <button type="button" data-delete-group={group.id} onClick={() => setConfirming(true)} disabled={busy} aria-label={`Supprimer ${group.name}`} title="Supprimer la catégorie" style={iconButton}>
              ✕
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function PlayGameGroupsSection({ groups, setGroups, onDeleted }) {
  const [actionError, setActionError] = useState(null);
  const [formError, setFormError] = useState(null); // le problème affiché dans le formulaire ouvert
  const [editingId, setEditingId] = useState(null); // « new » (catégorie neuve), l'identifiant d'une catégorie, ou null
  const [busyId, setBusyId] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const [moving, setMoving] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);

  const openForm = (id) => {
    setEditingId(id);
    setFormError(null);
    setActionError(null);
    setSavedId(null);
  };
  const closeForm = () => {
    setEditingId(null);
    setFormError(null);
  };
  const save = async (data) => {
    setBusyId(editingId);
    setFormError(null);
    const result = editingId === "new" ? await createPlayGameGroup(groups, data) : await savePlayGameGroup(groups, editingId, data);
    setBusyId(null);
    if (result.error) {
      setFormError(editingId === "new" ? `Impossible de créer la catégorie : ${result.error}` : `Impossible d'enregistrer la catégorie : ${result.error}`);
      return;
    }
    const row = result.group;
    setGroups((prev) => (editingId === "new" ? [...prev, row] : prev.map((g) => (g.id === row.id ? row : g))));
    setSavedId(row.id);
    setEditingId(null);
  };
  const remove = async (group) => {
    setBusyId(group.id);
    setActionError(null);
    setSavedId(null);
    const result = await deletePlayGameGroup(group.id);
    setBusyId(null);
    if (result.error) {
      setActionError(`Impossible de supprimer « ${group.name} » : ${result.error}`);
      return;
    }
    setGroups((prev) => prev.filter((g) => g.id !== group.id));
    onDeleted(group.id);
  };

  // Glisser-déposer : la catégorie lâchée prend la place de celle survolée (les autres se décalent). Si une des écritures échoue alors que d'autres sont passées, on relit la table.
  const startDrag = (e, item) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", item.id);
    const rowEl = e.currentTarget.closest("[data-group-row]");
    if (rowEl) e.dataTransfer.setDragImage(rowEl, 20, 20);
    setDragId(item.id);
    setActionError(null);
    setSavedId(null);
  };
  const endDrag = () => {
    setDragId(null);
    setOverId(null);
  };
  const dropOn = async (targetId) => {
    const fromId = dragId;
    endDrag();
    if (!fromId || fromId === targetId) return;
    const ids = groups.map((g) => g.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    const group = groups.find((g) => g.id === fromId);
    setMoving(true);
    const result = await reorderPlayGameGroups(groups, ids);
    if (result.error) {
      setActionError(`Impossible de déplacer « ${group.name} » : ${result.error}`);
      if (result.partial) {
        const fresh = await loadPlayGameGroups();
        if (fresh.groups) setGroups(fresh.groups);
      }
      setMoving(false);
      return;
    }
    setGroups((prev) => {
      const byId = Object.fromEntries(prev.map((g) => [g.id, g]));
      result.groups.forEach((row) => {
        byId[row.id] = row;
      });
      return ids.map((id) => byId[id]);
    });
    setSavedId(fromId);
    setMoving(false);
  };

  const anyBusy = busyId !== null || moving || editingId !== null;

  return (
    <section data-game-groups style={{ marginBottom: "34px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", marginBottom: "12px" }}>
        <h2 style={{ margin: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", color: INK }}>Catégories</h2>
        <button type="button" data-new-group onClick={() => openForm("new")} disabled={anyBusy} style={{ ...quietButton, opacity: anyBusy ? 0.5 : 1 }}>
          + Nouvelle catégorie
        </button>
      </div>
      {actionError && (
        <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>{actionError}</p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {editingId === "new" && (
          <div data-group-row="new" style={{ display: "flex", background: CARD, border: `2px solid ${GREEN}`, borderRadius: "12px", padding: "12px 14px" }}>
            <GroupForm group={null} busy={busyId === "new"} problem={formError} onSave={save} onCancel={closeForm} />
          </div>
        )}
        {groups.map((g, index) => {
          const dragIndex = dragId ? groups.findIndex((x) => x.id === dragId) : -1;
          const showLine = dragId && overId === g.id && dragId !== g.id;
          const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
          return (
            <div key={g.id}>
              <GroupRow
                group={g}
                busy={busyId === g.id || moving}
                anyBusy={anyBusy}
                dragging={dragId === g.id}
                lineShadow={line}
                editing={editingId === g.id}
                problem={formError}
                onEdit={(group) => openForm(group.id)}
                onSave={save}
                onCancel={closeForm}
                onDelete={remove}
                onHandleStart={startDrag}
                onHandleEnd={endDrag}
                onDragOver={(e) => {
                  if (!dragId || dragId === g.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (overId !== g.id) setOverId(g.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOn(g.id);
                }}
              />
              {savedId === g.id && <div role="status" style={{ fontSize: "12px", color: GREEN, fontWeight: 700, margin: "4px 0 0 40px" }}>Enregistré</div>}
            </div>
          );
        })}
        {groups.length === 0 && editingId !== "new" && <p style={{ color: MUTED, fontSize: "13px", margin: 0 }}>Aucune catégorie.</p>}
      </div>
    </section>
  );
}
