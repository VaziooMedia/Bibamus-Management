import React, { useState, useEffect, useRef } from "react";
import {
  WHEEL_TITLE_MAX,
  WHEEL_SLICE_MAX,
  WHEEL_SLICES_MIN,
  WHEEL_SLICES_MAX,
  WHEEL_NEW_SLICES,
  WHEEL_STATUSES,
  checkWheel,
  loadPlayWheels,
  createPlayWheel,
  savePlayWheel,
  savePlayWheelStatus,
  deletePlayWheel,
  reorderPlayWheels,
} from "../data/playWheels.js";
import { slicePath, sliceTone, labelLayout, labelPlacement, HUB_R } from "../data/fortuneWheelLayout.js";

// Fonctionnalités → BibaPlay → Roulettes : les roulettes du jeu « The Fortune Wheel » de l'app. Une roulette = un titre (son thème) et de 2 à 24 tranches, chacune avec son texte.
// On en crée, on en modifie (titre, textes, nombre de tranches), on les range par glisser-déposer, on les rend Actives ou Masquées, on les supprime (avec confirmation), pour tous les pays à la fois.
// Tout est dans la table `play_wheels` (voir bibamus-web/docs/DATABASE.md, « Les roulettes de The Fortune Wheel »). L'état et la place s'enregistrent tout de suite ; le titre et les tranches
// avec « Enregistrer » (ou « Créer » pour une roulette neuve). L'aperçu de la roue se met à jour en tapant. L'app voit les changements à sa prochaine ouverture du jeu.

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const BG = "#0D1B2A";
const PINK = "#ef007c";

const inputStyle = { boxSizing: "border-box", padding: "6px 9px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "7px 12px", fontWeight: 700, fontSize: "12px", color: BG, cursor: "pointer", flexShrink: 0 };
const quietButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "5px 10px", fontWeight: 700, fontSize: "12px", color: INK, cursor: "pointer", flexShrink: 0 };
const iconButton = { background: "none", border: "none", cursor: "pointer", color: MUTED, fontSize: "16px", lineHeight: 1, padding: "4px 6px", flexShrink: 0 };

// L'aperçu d'une roulette : la roue comme l'app la dessine (mêmes tranches, couleurs et textes), pointeur en haut. `slices` : les textes tapés (même vides).
function WheelPreview({ slices, size = 170 }) {
  const n = Math.max(WHEEL_SLICES_MIN, slices.length);
  const list = slices.length >= WHEEL_SLICES_MIN ? slices : [...slices, ...Array(WHEEL_SLICES_MIN - slices.length).fill("")];
  const s = 360 / n;
  const pt = (deg, r) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(3)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(3)}`;
  return (
    <svg data-wheel-preview={slices.length} viewBox="0 0 200 200" width={size} height={size} style={{ display: "block", overflow: "visible", flexShrink: 0 }} aria-hidden="true">
      {list.map((_, k) => (
        <path key={k} d={slicePath(k, n)} fill={sliceTone(k, n)} />
      ))}
      {list.map((_, k) => (
        <path key={`l${k}`} d={`M 100 100 L ${pt(k * s, 98)}`} stroke={GREEN} strokeOpacity="0.55" strokeWidth="0.8" strokeLinecap="round" />
      ))}
      {list.map((text, k) => {
        const { lines, fontSize } = labelLayout(text, n);
        const p = labelPlacement(k, n);
        return (
          <text key={`t${k}`} transform={`rotate(${p.rotate.toFixed(3)} 100 100)`} fill={INK} fontWeight="700" fontSize={fontSize} textAnchor={p.anchor}>
            {lines.map((line, i) => (
              <tspan key={i} x={p.x} y="100" dy={`${(-(lines.length - 1) / 2 + i) * 1.15 + 0.35}em`}>
                {line}
              </tspan>
            ))}
          </text>
        );
      })}
      <circle cx="100" cy="100" r="98" fill="none" stroke={GREEN} strokeWidth="4" />
      <circle cx="100" cy="100" r={HUB_R} fill={BG} stroke={GREEN} strokeWidth="2.5" />
      <path d="M 100 17 L 90 -6 L 110 -6 Z" fill={PINK} stroke={PINK} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

// Les deux états d'une roulette : un choix à la fois, enregistré tout de suite.
function WheelStatusChoice({ wheel, busy, onPick }) {
  return (
    <div role="radiogroup" aria-label={`État de ${wheel.title}`} style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden", flexShrink: 0 }}>
      {WHEEL_STATUSES.map((s) => {
        const selected = wheel.status === s.value;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={busy}
            title={s.help}
            onClick={() => !selected && onPick(s.value)}
            style={{ border: "none", padding: "7px 13px", fontWeight: 700, fontSize: "12.5px", cursor: busy ? "wait" : selected ? "default" : "pointer", background: selected ? s.color : "transparent", color: selected ? BG : INK }}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

// La poignée de glisser-déposer d'un bloc.
function DragHandle({ wheel, disabled, onStart, onEnd }) {
  return (
    <span
      data-drag-handle={wheel.id}
      role="img"
      aria-label={`Déplacer ${wheel.title}`}
      title={disabled ? undefined : "Glisser pour changer la place"}
      draggable={!disabled}
      onDragStart={(e) => onStart(e, wheel)}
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

// Une roulette : son titre, ses tranches (un champ par tranche, « × » pour en retirer une, « + » pour en ajouter), l'aperçu de la roue, l'état et la suppression.
// `wheel` vide : une roulette neuve (WHEEL_NEW_SLICES tranches vides), pas encore enregistrée.
function WheelCard({ wheel, busy, anyBusy, dragging, lineShadow, onCreate, onCancelNew, onSave, onStatus, onDelete, onHandleStart, onHandleEnd, onDragOver, onDrop }) {
  const isNew = !wheel;
  const savedTitle = wheel ? wheel.title : "";
  const savedSlices = wheel ? wheel.slices : Array(WHEEL_NEW_SLICES).fill("");
  const savedKey = `${savedTitle}\u0001${savedSlices.join("\u0001")}`;
  const [title, setTitle] = useState(savedTitle);
  const [slices, setSlices] = useState(savedSlices);
  const [problem, setProblem] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const focusIndex = useRef(null);
  const inputRefs = useRef([]);

  // Ce qui est enregistré change (après « Enregistrer », ou lecture de la table) : les champs reprennent ce texte. Un changement d'état ne touche pas aux champs.
  useEffect(() => {
    setTitle(savedTitle);
    setSlices(savedSlices);
    setProblem(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  useEffect(() => {
    if (focusIndex.current !== null && inputRefs.current[focusIndex.current]) {
      inputRefs.current[focusIndex.current].focus();
      focusIndex.current = null;
    }
  }, [slices.length]);

  const dirty = isNew || title.trim() !== savedTitle || slices.length !== savedSlices.length || slices.some((s, i) => s.trim() !== savedSlices[i]);
  const cancel = () => {
    if (isNew) {
      onCancelNew();
      return;
    }
    setTitle(savedTitle);
    setSlices(savedSlices);
    setProblem(null);
  };
  const save = async () => {
    if (!dirty || busy) return;
    const checked = checkWheel({ title, slices });
    if (checked.error) {
      setProblem(checked.error);
      return;
    }
    setProblem(null);
    const result = isNew ? await onCreate(checked) : await onSave(wheel, checked);
    if (result && result.error) setProblem(result.error);
  };
  const keys = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") cancel();
  };
  const setSlice = (i, value) => {
    setSlices((prev) => prev.map((s, idx) => (idx === i ? value : s)));
    setProblem(null);
  };
  const addSlice = () => {
    if (slices.length >= WHEEL_SLICES_MAX) return;
    focusIndex.current = slices.length;
    setSlices((prev) => [...prev, ""]);
    setProblem(null);
  };
  const removeSlice = (i) => {
    if (slices.length <= WHEEL_SLICES_MIN) return;
    setSlices((prev) => prev.filter((_, idx) => idx !== i));
    setProblem(null);
  };
  const label = savedTitle || "la nouvelle roulette";

  return (
    <div
      data-wheel-row={isNew ? "new" : wheel.id}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ display: "flex", alignItems: "flex-start", gap: "14px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "12px 16px 12px 10px", opacity: dragging ? 0.45 : 1, boxShadow: lineShadow || "none" }}
    >
      {isNew ? <span style={{ width: "26px", flexShrink: 0 }} /> : <DragHandle wheel={wheel} disabled={anyBusy} onStart={onHandleStart} onEnd={onHandleEnd} />}
      <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: "10px" }}>
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setProblem(null);
          }}
          onKeyDown={keys}
          maxLength={WHEEL_TITLE_MAX}
          aria-label={`Titre de ${label}`}
          style={{ ...inputStyle, width: `${Math.max(title.length, 8) + 3}ch`, maxWidth: "100%", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", padding: "4px 10px" }}
        />
        <div>
          <div style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "6px" }}>
            Tranches <span data-slice-count>{slices.length}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 8px", alignItems: "center" }}>
            {slices.map((text, i) => (
              <span key={i} data-slice-field={i} style={{ display: "inline-flex", alignItems: "center", background: BG, border: `2px solid ${BORDER}`, borderRadius: "8px", paddingRight: "2px" }}>
                <input
                  ref={(el) => {
                    inputRefs.current[i] = el;
                  }}
                  value={text}
                  onChange={(e) => setSlice(i, e.target.value)}
                  onKeyDown={keys}
                  maxLength={WHEEL_SLICE_MAX}
                  aria-label={`Tranche ${i + 1} de ${label}`}
                  style={{ border: "none", outline: "none", background: "transparent", color: INK, fontSize: "13px", padding: "6px 4px 6px 9px", width: `${Math.max(text.length, 6) + 2}ch`, maxWidth: "240px" }}
                />
                <button type="button" onClick={() => removeSlice(i)} disabled={slices.length <= WHEEL_SLICES_MIN} aria-label={`Retirer la tranche ${i + 1} de ${label}`} title="Retirer la tranche" style={{ ...iconButton, fontSize: "15px", padding: "2px 5px", opacity: slices.length <= WHEEL_SLICES_MIN ? 0.3 : 1, cursor: slices.length <= WHEEL_SLICES_MIN ? "default" : "pointer" }}>
                  ×
                </button>
              </span>
            ))}
            <button type="button" onClick={addSlice} disabled={slices.length >= WHEEL_SLICES_MAX} aria-label={`Ajouter une tranche à ${label}`} title="Ajouter une tranche" style={{ ...quietButton, borderRadius: "50%", width: "30px", height: "30px", padding: 0, fontSize: "18px", lineHeight: 1, opacity: slices.length >= WHEEL_SLICES_MAX ? 0.3 : 1, cursor: slices.length >= WHEEL_SLICES_MAX ? "default" : "pointer" }}>
              +
            </button>
          </div>
        </div>
        {(dirty || problem) && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            {dirty && (
              <>
                <button type="button" onClick={save} disabled={busy} style={primaryButton}>
                  {isNew ? "Créer" : "Enregistrer"}
                </button>
                <button type="button" onClick={cancel} disabled={busy} style={quietButton}>
                  Annuler
                </button>
              </>
            )}
            {problem && (
              <span role="alert" style={{ color: RED, fontSize: "12px" }}>
                {problem}
              </span>
            )}
          </div>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", flexShrink: 0 }}>
        <WheelPreview slices={slices} />
        {!isNew && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <WheelStatusChoice wheel={wheel} busy={busy} onPick={(status) => onStatus(wheel, status)} />
            {confirming ? (
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: INK }}>
                Supprimer ?
                <button type="button" onClick={() => { setConfirming(false); onDelete(wheel); }} disabled={busy} style={{ ...primaryButton, background: RED, color: INK, padding: "5px 9px" }}>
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
        )}
      </div>
    </div>
  );
}

// `gameTitle` : le nom du jeu tel qu'il est réglé plus haut sur la page (par défaut « The Fortune Wheel »).
export function FortuneWheelsSection({ gameTitle = "The Fortune Wheel" }) {
  const [wheels, setWheels] = useState(null); // [lignes dans l'ordre] | null
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const [moving, setMoving] = useState(false);
  const [creating, setCreating] = useState(false); // une roulette neuve en cours de saisie, en tête de liste
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);

  useEffect(() => {
    loadPlayWheels().then((r) => {
      if (r.error) setLoadError(r.error);
      else setWheels(r.wheels);
    });
  }, []);

  const replaceRow = (row) => setWheels((prev) => prev.map((w) => (w.id === row.id ? row : w)));
  const run = async (wheel, write, what) => {
    setBusyId(wheel.id);
    setActionError(null);
    setSavedId(null);
    const result = await write();
    setBusyId(null);
    if (result.error) {
      setActionError(`Impossible d'enregistrer ${what} de « ${wheel.title} » : ${result.error}`);
      return result;
    }
    replaceRow(result.wheel);
    setSavedId(wheel.id);
    return result;
  };
  const save = (wheel, data) => run(wheel, () => savePlayWheel(wheel.id, data), "la roulette");
  const setStatus = (wheel, status) => run(wheel, () => savePlayWheelStatus(wheel.id, status), "l'état");
  const create = async (data) => {
    setBusyId("new");
    setActionError(null);
    setSavedId(null);
    const result = await createPlayWheel(wheels, data);
    setBusyId(null);
    if (result.error) return result;
    setWheels((prev) => [...prev, result.wheel]);
    setCreating(false);
    setSavedId(result.wheel.id);
    return result;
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
    <section data-fortune-section style={{ marginTop: "34px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", marginBottom: "12px" }}>
        <h2 style={{ margin: 0, fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", color: INK }}>Roulettes</h2>
        <span style={{ fontSize: "12.5px", color: MUTED }}>{gameTitle}</span>
        {wheels && !creating && (
          <button type="button" data-new-wheel onClick={() => setCreating(true)} disabled={anyBusy} style={quietButton}>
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
            {creating && (
              <WheelCard wheel={null} busy={busyId === "new"} anyBusy={anyBusy} onCreate={create} onCancelNew={() => setCreating(false)} />
            )}
            {wheels.map((w, index) => {
              const dragIndex = dragId ? wheels.findIndex((x) => x.id === dragId) : -1;
              const showLine = dragId && overId === w.id && dragId !== w.id;
              const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
              return (
                <div key={w.id}>
                  <WheelCard
                    wheel={w}
                    busy={busyId === w.id || moving}
                    anyBusy={anyBusy}
                    dragging={dragId === w.id}
                    lineShadow={line}
                    onSave={save}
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
            {!creating && wheels.length === 0 && <p style={{ color: MUTED, fontSize: "13px", margin: 0 }}>Aucune roulette.</p>}
          </div>
        </>
      )}
    </section>
  );
}
