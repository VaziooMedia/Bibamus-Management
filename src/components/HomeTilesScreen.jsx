import React, { useState, useEffect } from "react";
import { PageTitle } from "./PageTitle.jsx";
import {
  HOME_TILES,
  HOME_TILE_STATUSES,
  HOME_TILE_SUBTITLE_MAX,
  loadHomeTiles,
  saveHomeTile,
  saveHomeTileSubtitle,
  reorderHomeTiles,
  orderedTileKeys,
  tileSubtitle,
} from "../data/homeTiles.js";

// Fonctionnalités → Affichage (dernière entrée de la section ; auparavant dans Système) : les huit boutons de l'accueil de l'app (BibaClub, BibaCal, BibaPlay, BibaMeet, BibaCare, BibaFlash, BibaRound, BibaJob ; les deux derniers ne sont pas encore construits).
// Pour chacun : son état (Actif, Grisé avec le badge « Soon » et non cliquable, ou Masqué), sa place dans la grille (glisser-déposer) et son sous-titre,
// pour tous les pays à la fois. Tout est dans la table `home_tiles` (voir bibamus-web/docs/DATABASE.md, « Boutons de l'accueil »). Les états et les places
// s'enregistrent tout de suite (au clic, ou au lâcher du bloc glissé) ; le sous-titre avec « Enregistrer » (ou Entrée). L'app le voit à sa prochaine ouverture de l'accueil.

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const BG = "#0D1B2A";
const PAPER = "#08131F";

const inputStyle = { boxSizing: "border-box", padding: "7px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "7px 12px", fontWeight: 700, fontSize: "12px", color: BG, cursor: "pointer", flexShrink: 0 };

// État d'un bouton : celui de la table, sinon celui que l'app affiche par défaut quand la ligne manque.
const statusOf = (tiles, key) => (tiles[key] && tiles[key].status) || (HOME_TILES.find((t) => t.key === key) || {}).fallback || "soon";

// Le même titre que dans l'app : « Biba » en blanc, le nom en vert.
function TileName({ name, size = 17 }) {
  return (
    <span style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: `${size}px` }}>
      <span style={{ color: INK }}>Biba</span>
      <span style={{ color: GREEN }}>{name}</span>
    </span>
  );
}

// Aperçu en petit de la grille de l'accueil, dans l'état réglé : 2 colonnes, boutons masqués absents, boutons grisés assombris avec « Soon ».
function PhonePreview({ tiles }) {
  // Dans l'ordre réglé, les boutons masqués en moins : la première place est en haut à gauche, puis de gauche à droite, ligne par ligne.
  const shown = orderedTileKeys(tiles)
    .map((k) => HOME_TILES.find((t) => t.key === k))
    .filter((t) => statusOf(tiles, t.key) !== "hidden");
  return (
    <div>
      <div style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "6px" }}>Aperçu de l'accueil (téléphone)</div>
      <div style={{ width: "100%", maxWidth: "390px", boxSizing: "border-box", background: PAPER, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "20px" }}>
        {shown.length === 0 ? (
          <p style={{ margin: 0, color: MUTED, fontSize: "12.5px", textAlign: "center" }}>Aucun bouton : la grille n'apparaît pas sur l'accueil.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            {shown.map((t) => {
              const grey = statusOf(tiles, t.key) !== "active";
              return (
                <div
                  key={t.key}
                  data-preview-tile={t.key}
                  data-grey={grey ? "1" : "0"}
                  style={{ position: "relative", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "14px", padding: "12px 14px", minHeight: "80px", boxSizing: "border-box", opacity: grey ? 0.55 : 1 }}
                >
                  {grey && (
                    <span style={{ position: "absolute", top: "-10px", right: "10px", background: "#28405C", color: "#ef007c", fontSize: "11px", fontWeight: 800, letterSpacing: "0.04em", padding: "3px 10px", borderRadius: "999px" }}>Soon</span>
                  )}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                    <span style={{ width: "4px", height: "16px", background: GREEN, borderRadius: "2px", display: "inline-block" }} />
                    <TileName name={t.name} size={15} />
                  </div>
                  <div style={{ fontSize: "12px", color: MUTED, lineHeight: 1.3 }}>{tileSubtitle(tiles, t.key)}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Les trois états d'un bouton : un choix à la fois.
function StatusChoice({ tile, current, busy, onPick }) {
  return (
    <div role="radiogroup" aria-label={`État du bouton Biba${tile.name}`} style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden", flexShrink: 0 }}>
      {HOME_TILE_STATUSES.map((s) => {
        const selected = current === s.value;
        const unavailable = s.value === "active" && !tile.hasScreen;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={busy || unavailable}
            title={unavailable ? "Pas encore d'écran dans l'app pour ce bouton" : s.help}
            onClick={() => !selected && onPick(s.value)}
            style={{
              border: "none",
              padding: "8px 14px",
              fontWeight: 700,
              fontSize: "12.5px",
              cursor: busy ? "wait" : unavailable ? "not-allowed" : selected ? "default" : "pointer",
              background: selected ? s.color : "transparent",
              color: selected ? BG : unavailable ? "#4A5B73" : INK,
              opacity: unavailable && !selected ? 0.6 : 1,
            }}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

// La poignée de glisser-déposer d'un bloc : on l'attrape pour le déplacer dans la liste (l'image glissée est le bloc entier).
function DragHandle({ tile, disabled, onStart, onEnd }) {
  return (
    <span
      data-drag-handle={tile.key}
      role="img"
      aria-label={`Déplacer Biba${tile.name}`}
      title={disabled ? undefined : "Glisser pour changer la place"}
      draggable={!disabled}
      onDragStart={(e) => onStart(e, tile)}
      onDragEnd={onEnd}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "26px", height: "40px", flexShrink: 0, cursor: disabled ? "default" : "grab", opacity: disabled ? 0.35 : 1, touchAction: "none" }}
    >
      <svg width="14" height="22" viewBox="0 0 14 22" aria-hidden="true">
        {[3, 11, 19].map((y) => (
          <g key={y} fill={MUTED}>
            <circle cx="3.5" cy={y} r="2" />
            <circle cx="10.5" cy={y} r="2" />
          </g>
        ))}
      </svg>
    </span>
  );
}

// Le sous-titre d'un bouton : un champ qui montre le texte en cours (celui d'origine tant qu'on n'en a pas mis un autre). « Enregistrer » n'apparaît que
// si le texte a changé ; Entrée enregistre, Échap annule. Vider le champ (ou remettre le texte d'origine) rend le sous-titre d'origine.
function SubtitleField({ tile, tiles, busy, onSave }) {
  const current = tileSubtitle(tiles, tile.key);
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const dirty = draft.trim() !== current;
  const save = async () => {
    if (!dirty || busy) return;
    // Champ vidé alors que le sous-titre d'origine est déjà en place : rien à écrire, on remet seulement le texte.
    const target = draft.trim() || tile.subtitle;
    if (target === current) {
      setDraft(current);
      return;
    }
    const result = await onSave(tile, draft);
    if (result && result.tile) setDraft(tileSubtitle({ [tile.key]: result.tile }, tile.key));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px" }}>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setDraft(current);
        }}
        maxLength={HOME_TILE_SUBTITLE_MAX}
        placeholder={tile.subtitle}
        aria-label={`Sous-titre de Biba${tile.name}`}
        style={{ ...inputStyle, flex: "1 1 auto", minWidth: 0, maxWidth: "360px" }}
      />
      {dirty && (
        <button type="button" onClick={save} disabled={busy} style={primaryButton}>
          Enregistrer
        </button>
      )}
    </div>
  );
}

export function HomeTilesScreen() {
  const [tiles, setTiles] = useState(null); // { [clé]: ligne } | null
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [savedKey, setSavedKey] = useState(null);
  const [moving, setMoving] = useState(false);
  const [dragKey, setDragKey] = useState(null); // bloc en cours de glissement
  const [overKey, setOverKey] = useState(null); // bloc survolé : le trait vert montre où il ira

  useEffect(() => {
    loadHomeTiles().then((r) => {
      if (r.error) setLoadError(r.error);
      else setTiles(r.tiles);
    });
  }, []);

  const pick = async (tile, status) => {
    setBusyKey(tile.key);
    setActionError(null);
    setSavedKey(null);
    const result = await saveHomeTile(tile.key, status);
    setBusyKey(null);
    if (result.error) {
      setActionError(`Impossible d'enregistrer « Biba${tile.name} » : ${result.error}`);
      return;
    }
    setTiles((prev) => ({ ...prev, [tile.key]: result.tile }));
    setSavedKey(tile.key);
  };

  // Sous-titre : l'écriture se fait avec le bouton du champ ; renvoie le résultat pour que le champ se remette au texte enregistré.
  const saveSubtitle = async (tile, text) => {
    setBusyKey(tile.key);
    setActionError(null);
    setSavedKey(null);
    const result = await saveHomeTileSubtitle(tile.key, text);
    setBusyKey(null);
    if (result.error) {
      setActionError(`Impossible d'enregistrer le sous-titre de « Biba${tile.name} » : ${result.error}`);
      return result;
    }
    setTiles((prev) => ({ ...prev, [tile.key]: result.tile }));
    setSavedKey(tile.key);
    return result;
  };

  // Glisser-déposer : le bloc lâché prend la place du bloc survolé (les autres se décalent). Si une des écritures échoue alors que d'autres sont passées,
  // on relit la table pour afficher l'état réel.
  const startDrag = (e, tile) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", tile.key); // Firefox ne lance le glissement qu'avec une donnée
    const rowEl = e.currentTarget.closest("[data-tile-row]");
    if (rowEl) e.dataTransfer.setDragImage(rowEl, 20, 20);
    setDragKey(tile.key);
    setActionError(null);
    setSavedKey(null);
  };
  const endDrag = () => {
    setDragKey(null);
    setOverKey(null);
  };
  const dropOn = async (targetKey) => {
    const fromKey = dragKey;
    endDrag();
    if (!fromKey || fromKey === targetKey) return;
    const keys = orderedTileKeys(tiles);
    const from = keys.indexOf(fromKey);
    const to = keys.indexOf(targetKey);
    if (from < 0 || to < 0) return;
    keys.splice(to, 0, keys.splice(from, 1)[0]);
    const tile = HOME_TILES.find((t) => t.key === fromKey);
    setMoving(true);
    const result = await reorderHomeTiles(tiles, keys);
    if (result.error) {
      setActionError(`Impossible de déplacer « Biba${tile.name} » : ${result.error}`);
      if (result.partial) {
        const fresh = await loadHomeTiles();
        if (fresh.tiles) setTiles(fresh.tiles);
      }
      setMoving(false);
      return;
    }
    setTiles((prev) => {
      const next = { ...prev };
      result.tiles.forEach((row) => {
        next[row.tile_key] = row;
      });
      return next;
    });
    setSavedKey(fromKey);
    setMoving(false);
  };

  const missing = tiles ? HOME_TILES.filter((t) => !tiles[t.key]) : [];
  const orderedTiles = tiles ? orderedTileKeys(tiles).map((k) => HOME_TILES.find((t) => t.key === k)) : [];

  return (
    <div>
      <PageTitle>Affichage</PageTitle>

      <div style={{ marginTop: "22px" }}>
      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les boutons : {loadError}</p>
      ) : !tiles ? (
        <p style={{ color: MUTED }}>Chargement...</p>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "28px", alignItems: "flex-start", maxWidth: "1100px" }}>
          <div style={{ flex: "1 1 520px", minWidth: 0 }}>
            {missing.length > 0 && (
              <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>
                Boutons introuvables dans la table home_tiles : {missing.map((t) => `Biba${t.name}`).join(", ")}. L'app les affiche dans leur état d'origine.
              </p>
            )}
            {actionError && (
              <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>{actionError}</p>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {orderedTiles.map((t, index) => {
                // Le trait vert (hors du bloc, sans décaler la liste) : au-dessus si le bloc glissé vient d'en dessous, en dessous s'il vient d'au-dessus.
                const dragIndex = dragKey ? orderedTiles.findIndex((x) => x.key === dragKey) : -1;
                const showLine = dragKey && overKey === t.key && dragKey !== t.key;
                const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
                return (
                <div
                  key={t.key}
                  data-tile-row={t.key}
                  onDragOver={(e) => {
                    if (!dragKey || dragKey === t.key) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overKey !== t.key) setOverKey(t.key);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOn(t.key);
                  }}
                  style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "12px 16px 12px 10px", opacity: dragKey === t.key ? 0.45 : 1, boxShadow: line }}
                >
                  <DragHandle tile={t} disabled={moving || busyKey !== null} onStart={startDrag} onEnd={endDrag} />
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <TileName name={t.name} />
                    <SubtitleField tile={t} tiles={tiles} busy={busyKey === t.key || moving} onSave={saveSubtitle} />
                    {savedKey === t.key && <div role="status" style={{ fontSize: "12px", color: GREEN, marginTop: "4px", fontWeight: 700 }}>Enregistré</div>}
                  </div>
                  <StatusChoice tile={t} current={statusOf(tiles, t.key)} busy={busyKey === t.key || moving} onPick={(status) => pick(t, status)} />
                </div>
                );
              })}
            </div>
          </div>
          <PhonePreview tiles={tiles} />
        </div>
      )}
      </div>
    </div>
  );
}
