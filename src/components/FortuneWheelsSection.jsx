import React, { useState, useEffect, useRef } from "react";
import { loadPlayWheels, loadPlayWheelThemes, savePlayWheelStatus, deletePlayWheel, reorderPlayWheels } from "../data/playWheels.js";
import { NavIcon } from "./icons.jsx";
import { WheelStatusChoice, DragHandle, CARD, BORDER, INK, MUTED, GREEN, RED, primaryButton, quietButton, iconButton } from "./fortuneWheelUi.jsx";

// La page du jeu The Fortune Wheel (FortuneWheelGamePage) : les roulettes du jeu de l'app. Une roulette = un titre (son thème) et de 2 à 24 tranches, chacune avec son texte.
// Ici, la liste : un bloc par roulette (titre, nombre de tranches, Actif / Masqué, un crayon, une croix), rangée par glisser-déposer. Le titre et les tranches se créent et se modifient
// sur une page à part (FortuneWheelPage.jsx), ouverte par le crayon du bloc ou par « + Nouvelle roulette » (`onOpenPage(roulette ou null, roulettes)`), où se choisit aussi son thème ; le bloc dit son thème
// (« Autres » quand elle n'en a pas : c'est l'onglet de l'app qui range les roulettes sans thème).
// Tout est dans la table `play_wheels` (voir bibamus-web/docs/DATABASE.md, « Les roulettes de The Fortune Wheel »). L'état et la place s'enregistrent tout de suite. L'app voit les
// changements à sa prochaine ouverture du jeu.
// `scrollTo` : au retour de la page d'une roulette, le bloc (identifiant) ou la section (« section ») à remettre à l'écran.

// Un bloc de roulette : poignée, titre, nombre de tranches, état, crayon (ouvre la page), croix (supprime, avec confirmation).
function WheelRow({ wheel, themeName, busy, anyBusy, dragging, lineShadow, onOpen, onStatus, onDelete, onHandleStart, onHandleEnd, onDragOver, onDrop }) {
  const [confirming, setConfirming] = useState(false);
  const count = wheel.slices.length;
  return (
    <div
      data-wheel-row={wheel.id}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "10px 14px 10px 10px", opacity: dragging ? 0.45 : 1, boxShadow: lineShadow || "none" }}
    >
      <DragHandle wheel={wheel} disabled={anyBusy} onStart={onHandleStart} onEnd={onHandleEnd} />
      <div style={{ flex: "1 1 160px", minWidth: 0 }}>
        <div data-wheel-title style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", color: INK, overflowWrap: "anywhere" }}>
          {wheel.title}
        </div>
        <div style={{ fontSize: "12.5px", color: MUTED, marginTop: "2px" }}>
          <span data-slice-count>{count}</span> tranches
          <span data-wheel-theme> · {themeName}</span>
        </div>
      </div>
      <WheelStatusChoice wheel={wheel} busy={busy} onPick={(status) => onStatus(wheel, status)} />
      <button type="button" data-open-wheel={wheel.id} onClick={() => onOpen(wheel)} disabled={anyBusy} aria-label={`Modifier ${wheel.title}`} title="Éditer la roulette" style={{ ...iconButton, display: "inline-flex" }}>
        <NavIcon name="pencil" size={17} color={MUTED} />
      </button>
      {confirming ? (
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: INK }}>
          Supprimer ?
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              onDelete(wheel);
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
        <button type="button" onClick={() => setConfirming(true)} disabled={busy} aria-label={`Supprimer ${wheel.title}`} title="Supprimer la roulette" style={iconButton}>
          ✕
        </button>
      )}
    </div>
  );
}

export function FortuneWheelsSection({ onOpenPage, scrollTo = null }) {
  const [wheels, setWheels] = useState(null); // [lignes dans l'ordre] | null
  const [themes, setThemes] = useState([]); // les thèmes (pour dire le thème de chaque roulette) ; vide tant qu'ils ne sont pas lus ou si leur table manque
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const [moving, setMoving] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const sectionRef = useRef(null);
  const scrolled = useRef(false);

  useEffect(() => {
    loadPlayWheels().then((r) => {
      if (r.error) setLoadError(r.error);
      else setWheels(r.wheels);
    });
    loadPlayWheelThemes().then((r) => {
      if (r.themes) setThemes(r.themes);
    });
  }, []);

  // Au retour de la page d'une roulette : on remet à l'écran le bloc qu'on vient de quitter (ou la section, pour une roulette neuve annulée), une seule fois, une fois la liste lue.
  useEffect(() => {
    if (scrolled.current || !scrollTo || !wheels || !sectionRef.current) return;
    scrolled.current = true;
    const el = scrollTo === "section" ? sectionRef.current : sectionRef.current.querySelector(`[data-wheel-row="${scrollTo}"]`) || sectionRef.current;
    el.scrollIntoView({ block: scrollTo === "section" ? "start" : "center" });
  }, [wheels, scrollTo]);

  const replaceRow = (row) => setWheels((prev) => prev.map((w) => (w.id === row.id ? row : w)));
  const setStatus = async (wheel, status) => {
    setBusyId(wheel.id);
    setActionError(null);
    setSavedId(null);
    const result = await savePlayWheelStatus(wheel.id, status);
    setBusyId(null);
    if (result.error) {
      setActionError(`Impossible d'enregistrer l'état de « ${wheel.title} » : ${result.error}`);
      return;
    }
    replaceRow(result.wheel);
    setSavedId(wheel.id);
  };
  const remove = async (wheel) => {
    setBusyId(wheel.id);
    setActionError(null);
    setSavedId(null);
    const result = await deletePlayWheel(wheel.id);
    setBusyId(null);
    if (result.error) {
      setActionError(`Impossible de supprimer « ${wheel.title} » : ${result.error}`);
      return;
    }
    setWheels((prev) => prev.filter((w) => w.id !== wheel.id));
  };

  // Glisser-déposer : la roulette lâchée prend la place de celle survolée (les autres se décalent). Si une des écritures échoue alors que d'autres sont passées, on relit la table.
  const startDrag = (e, wheel) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", wheel.id);
    const rowEl = e.currentTarget.closest("[data-wheel-row]");
    if (rowEl) e.dataTransfer.setDragImage(rowEl, 20, 20);
    setDragId(wheel.id);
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
    const ids = wheels.map((w) => w.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    const wheel = wheels.find((w) => w.id === fromId);
    setMoving(true);
    const result = await reorderPlayWheels(wheels, ids);
    if (result.error) {
      setActionError(`Impossible de déplacer « ${wheel.title} » : ${result.error}`);
      if (result.partial) {
        const fresh = await loadPlayWheels();
        if (fresh.wheels) setWheels(fresh.wheels);
      }
      setMoving(false);
      return;
    }
    setWheels((prev) => {
      const byId = Object.fromEntries(prev.map((w) => [w.id, w]));
      result.wheels.forEach((row) => {
        byId[row.id] = row;
      });
      return ids.map((id) => byId[id]);
    });
    setSavedId(fromId);
    setMoving(false);
  };

  const anyBusy = busyId !== null || moving;

  return (
    <section ref={sectionRef} data-fortune-section>
      <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", marginBottom: "12px" }}>
        <h2 style={{ margin: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", color: INK }}>Roulettes</h2>
        {wheels && (
          <button type="button" data-new-wheel onClick={() => onOpenPage(null, wheels)} disabled={anyBusy} style={quietButton}>
            + Nouvelle roulette
          </button>
        )}
      </div>
      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les roulettes : {loadError}</p>
      ) : !wheels ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : (
        <>
          {actionError && (
            <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>{actionError}</p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {wheels.map((w, index) => {
              const dragIndex = dragId ? wheels.findIndex((x) => x.id === dragId) : -1;
              const showLine = dragId && overId === w.id && dragId !== w.id;
              const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
              return (
                <div key={w.id}>
                  <WheelRow
                    wheel={w}
                    themeName={(themes.find((t) => t.id === w.theme_id) || { name: "Autres" }).name}
                    busy={busyId === w.id || moving}
                    anyBusy={anyBusy}
                    dragging={dragId === w.id}
                    lineShadow={line}
                    onOpen={(wheel) => onOpenPage(wheel, wheels)}
                    onStatus={setStatus}
                    onDelete={remove}
                    onHandleStart={startDrag}
                    onHandleEnd={endDrag}
                    onDragOver={(e) => {
                      if (!dragId || dragId === w.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (overId !== w.id) setOverId(w.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(w.id);
                    }}
                  />
                  {savedId === w.id && <div role="status" style={{ fontSize: "12px", color: GREEN, fontWeight: 700, margin: "4px 0 0 40px" }}>Enregistré</div>}
                </div>
              );
            })}
            {wheels.length === 0 && <p style={{ color: MUTED, fontSize: "13px", margin: 0 }}>Aucune roulette.</p>}
          </div>
        </>
      )}
    </section>
  );
}
