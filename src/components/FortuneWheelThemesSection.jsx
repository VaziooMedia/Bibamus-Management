import React, { useState, useEffect, useRef } from "react";
import { loadPlayWheelThemes, createPlayWheelTheme, savePlayWheelTheme, deletePlayWheelTheme, reorderPlayWheelThemes, themeTranslations, THEME_NAME_MAX, WHEEL_LANGUAGES, WHEEL_TRANSLATION_LANGUAGES } from "../data/playWheels.js";
import { NavIcon } from "./icons.jsx";
import { DragHandle, CARD, BORDER, INK, MUTED, GREEN, RED, inputStyle, primaryButton, quietButton, iconButton } from "./fortuneWheelUi.jsx";

// La section « Thèmes » de la page du jeu The Fortune Wheel (FortuneWheelGamePage), au-dessus des roulettes. Un thème = un onglet-pastille de l'app (boissons, coquins, ...) ; une roulette se range dans un thème
// depuis sa page (FortuneWheelPage, « Thème »). Un bloc par thème : poignée (glisser-déposer : l'ordre des onglets de l'app), nom, crayon (ouvre le formulaire du thème dans le bloc), croix (supprime, avec
// confirmation : ses roulettes restent et passent dans l'onglet « Autres »). Le formulaire : le nom en français (celui que l'app lit) et ses sept traductions (préparation du multilingue, l'app ne les lit pas encore),
// « Enregistrer » et « Annuler » ; Entrée enregistre, Échap annule. « + Nouveau thème » ouvre le même formulaire en haut de la liste (le thème neuf se range en dernière place).
// Tout est dans la table `play_wheel_themes` (voir bibamus-web/docs/DATABASE.md, « Les thèmes des roulettes »). L'ordre et les suppressions s'enregistrent tout de suite. « Mes roulettes » et « Autres » sont des noms réservés.

const NAME_HINT = `${THEME_NAME_MAX} caractères max.`; // le grisé de la case du nom en français (s'efface à la première frappe)
const bigPrimary = { ...primaryButton, padding: "9px 16px", fontSize: "13px" };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "7px 14px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };

// Le formulaire d'un thème (neuf ou à modifier) : huit cases (français + sept langues), une par ligne. `theme` vide : un thème neuf.
function ThemeForm({ theme, busy, problem, onSave, onCancel }) {
  const [name, setName] = useState(theme ? theme.name : "");
  const [translations, setTranslations] = useState(theme ? themeTranslations(theme) : Object.fromEntries(WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => [code, ""])));
  const longest = Math.max(12, name.length === 0 ? NAME_HINT.length : 0, name.length, ...Object.values(translations).map((t) => t.length)) + 4;
  const keys = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!busy) onSave({ name, translations });
    }
    if (e.key === "Escape") onCancel();
  };
  return (
    <div data-theme-form={theme ? theme.id : "new"} style={{ flex: "1 1 100%", minWidth: 0 }}>
      <div style={{ display: "grid", gridTemplateColumns: `auto ${longest}ch`, gap: "6px 12px", alignItems: "center", justifyContent: "start" }}>
        {WHEEL_LANGUAGES.map((lang) => {
          const isFrench = lang.code === "fr";
          return (
            <React.Fragment key={lang.code}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>{lang.label}</span>
              <input
                data-theme-field={lang.code}
                value={isFrench ? name : translations[lang.code]}
                autoFocus={isFrench}
                maxLength={THEME_NAME_MAX}
                placeholder={isFrench ? NAME_HINT : undefined}
                aria-label={isFrench ? "Nom du thème" : `Nom du thème (${lang.label})`}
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
        <button type="button" data-theme-save onClick={() => onSave({ name, translations })} disabled={busy} style={{ ...bigPrimary, opacity: busy ? 0.5 : 1, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "Enregistrement..." : theme ? "Enregistrer" : "Créer"}
        </button>
        <button type="button" data-theme-cancel onClick={onCancel} disabled={busy} style={ghostButton}>
          Annuler
        </button>
      </div>
    </div>
  );
}

// Un bloc de thème : poignée, nom, crayon, croix (avec confirmation).
function ThemeRow({ theme, busy, anyBusy, dragging, lineShadow, editing, problem, onEdit, onSave, onCancel, onDelete, onHandleStart, onHandleEnd, onDragOver, onDrop }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      data-theme-row={theme.id}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "10px 14px 10px 10px", opacity: dragging ? 0.45 : 1, boxShadow: lineShadow || "none" }}
    >
      {editing ? (
        <ThemeForm theme={theme} busy={busy} problem={problem} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          <DragHandle wheel={{ id: theme.id, title: theme.name }} disabled={anyBusy} onStart={onHandleStart} onEnd={onHandleEnd} />
          <div data-theme-name style={{ flex: "1 1 160px", minWidth: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", color: INK, overflowWrap: "anywhere" }}>
            {theme.name}
          </div>
          <button type="button" data-edit-theme={theme.id} onClick={() => onEdit(theme)} disabled={anyBusy} aria-label={`Modifier ${theme.name}`} title="Éditer le thème" style={{ ...iconButton, display: "inline-flex" }}>
            <NavIcon name="pencil" size={17} color={MUTED} />
          </button>
          {confirming ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: INK, flexWrap: "wrap" }}>
              Supprimer ? Ses roulettes iront dans « Autres ».
              <button
                type="button"
                data-confirm-delete-theme
                onClick={() => {
                  setConfirming(false);
                  onDelete(theme);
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
            <button type="button" data-delete-theme={theme.id} onClick={() => setConfirming(true)} disabled={busy} aria-label={`Supprimer ${theme.name}`} title="Supprimer le thème" style={iconButton}>
              ✕
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function FortuneWheelThemesSection() {
  const [themes, setThemes] = useState(null); // [lignes dans l'ordre] | null
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [formError, setFormError] = useState(null); // le problème affiché dans le formulaire ouvert
  const [editingId, setEditingId] = useState(null); // « new » (thème neuf), l'identifiant d'un thème, ou null
  const [busyId, setBusyId] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const [moving, setMoving] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    loadPlayWheelThemes().then((r) => {
      if (r.error) setLoadError(r.error);
      else setThemes(r.themes);
    });
  }, []);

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
    const result = editingId === "new" ? await createPlayWheelTheme(themes, data) : await savePlayWheelTheme(themes, editingId, data);
    setBusyId(null);
    if (result.error) {
      setFormError(editingId === "new" ? `Impossible de créer le thème : ${result.error}` : `Impossible d'enregistrer le thème : ${result.error}`);
      return;
    }
    const row = result.theme;
    setThemes((prev) => (editingId === "new" ? [...prev, row] : prev.map((t) => (t.id === row.id ? row : t))));
    setSavedId(row.id);
    setEditingId(null);
  };
  const remove = async (theme) => {
    setBusyId(theme.id);
    setActionError(null);
    setSavedId(null);
    const result = await deletePlayWheelTheme(theme.id);
    setBusyId(null);
    if (result.error) {
      setActionError(`Impossible de supprimer « ${theme.name} » : ${result.error}`);
      return;
    }
    setThemes((prev) => prev.filter((t) => t.id !== theme.id));
  };

  // Glisser-déposer : le thème lâché prend la place de celui survolé (les autres se décalent). Si une des écritures échoue alors que d'autres sont passées, on relit la table.
  const startDrag = (e, item) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", item.id);
    const rowEl = e.currentTarget.closest("[data-theme-row]");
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
    const ids = themes.map((t) => t.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    const theme = themes.find((t) => t.id === fromId);
    setMoving(true);
    const result = await reorderPlayWheelThemes(themes, ids);
    if (result.error) {
      setActionError(`Impossible de déplacer « ${theme.name} » : ${result.error}`);
      if (result.partial) {
        const fresh = await loadPlayWheelThemes();
        if (fresh.themes) setThemes(fresh.themes);
      }
      setMoving(false);
      return;
    }
    setThemes((prev) => {
      const byId = Object.fromEntries(prev.map((t) => [t.id, t]));
      result.themes.forEach((row) => {
        byId[row.id] = row;
      });
      return ids.map((id) => byId[id]);
    });
    setSavedId(fromId);
    setMoving(false);
  };

  const anyBusy = busyId !== null || moving || editingId !== null;

  return (
    <section data-fortune-themes style={{ marginBottom: "34px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", marginBottom: "12px" }}>
        <h2 style={{ margin: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", color: INK }}>Thèmes</h2>
        {themes && (
          <button type="button" data-new-theme onClick={() => openForm("new")} disabled={anyBusy} style={{ ...quietButton, opacity: anyBusy ? 0.5 : 1 }}>
            + Nouveau thème
          </button>
        )}
      </div>
      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les thèmes : {loadError}</p>
      ) : !themes ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : (
        <>
          {actionError && (
            <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>{actionError}</p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {editingId === "new" && (
              <div data-theme-row="new" style={{ display: "flex", background: CARD, border: `2px solid ${GREEN}`, borderRadius: "12px", padding: "12px 14px" }}>
                <ThemeForm theme={null} busy={busyId === "new"} problem={formError} onSave={save} onCancel={closeForm} />
              </div>
            )}
            {themes.map((t, index) => {
              const dragIndex = dragId ? themes.findIndex((x) => x.id === dragId) : -1;
              const showLine = dragId && overId === t.id && dragId !== t.id;
              const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
              return (
                <div key={t.id}>
                  <ThemeRow
                    theme={t}
                    busy={busyId === t.id || moving}
                    anyBusy={anyBusy}
                    dragging={dragId === t.id}
                    lineShadow={line}
                    editing={editingId === t.id}
                    problem={formError}
                    onEdit={(theme) => openForm(theme.id)}
                    onSave={save}
                    onCancel={closeForm}
                    onDelete={remove}
                    onHandleStart={startDrag}
                    onHandleEnd={endDrag}
                    onDragOver={(e) => {
                      if (!dragId || dragId === t.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (overId !== t.id) setOverId(t.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(t.id);
                    }}
                  />
                  {savedId === t.id && <div role="status" style={{ fontSize: "12px", color: GREEN, fontWeight: 700, margin: "4px 0 0 40px" }}>Enregistré</div>}
                </div>
              );
            })}
            {themes.length === 0 && editingId !== "new" && <p style={{ color: MUTED, fontSize: "13px", margin: 0 }}>Aucun thème.</p>}
          </div>
        </>
      )}
    </section>
  );
}
