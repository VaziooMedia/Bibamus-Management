import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavIcon } from "./icons.jsx";
import { listSource } from "./FlatListField.jsx";
import { useCustomListItems } from "./useCustomListItems.js";
import { useCustomListOrder } from "./useCustomListOrder.js";
import { orderedItems, orderForProduct, validateItemFields, uniqueItemCode, allItemCodes, describeItemError, withItemSaved, withItemDeleted, countLabel } from "../data/customLists.js";
import { createCustomListItem, saveCustomListItem, saveCustomListOrder } from "../data/sharedDirectories.js";

// Champ « liste à plusieurs choix » épuré (décidé par Mehdi le 2026-12-22 : pas de gros boutons avec du texte, des icônes et des gestes) ; pour l'instant
// seules les catégories d'un événement l'utilisent (EVENT_CATEGORY_LIST) ; les autres listes gardent FlatListField.
//   Cases à cocher, une ligne par élément. Ordre PROPRE À L'ÉVÉNEMENT : on maintient une ligne cochée appuyée (0,35 s), puis on la glisse ; l'ordre est
//   enregistré avec la fiche (`onSelectedReorder`). Sous le tableau : « + » (ajouter) et un crayon (mode modification).
//   Mode crayon : chaque ligne a un crayon (renommer sur place) et une croix (supprimer, avec confirmation sur la ligne, qui dit combien d'éléments sont touchés) ;
//   maintenir une ligne et la glisser règle l'ordre COMMUN de la liste (enregistré tout de suite : c'est celui des filtres dans l'app).
//   list           : la liste (customLists.js : `words`, `entity`, `source`)
//   selected       : codes cochés, dans l'ordre de l'événement
//   onToggle(code) : coche / décoche
//   onAdded(item)  : un élément vient d'être ajouté (le parent le coche)
//   onDeleted(code): un élément vient d'être supprimé (le parent le retire)
//   onSelectedReorder(codes) : le nouvel ordre des codes cochés

const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const HOLD_MS = 350; // durée d'appui avant que la ligne se détache
const MOVE_CANCEL_PX = 6; // un doigt ou une souris qui bouge avant la fin du délai : on ne glisse pas (défilement, sélection de texte)

const iconButton = (color) => ({ width: "30px", height: "30px", padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", borderRadius: "6px", cursor: "pointer", color, flexShrink: 0 });
const inputStyle = { flex: 1, minWidth: 0, boxSizing: "border-box", padding: "6px 10px", borderRadius: "6px", border: `2px solid ${BORDER}`, background: "#0D1B2A", color: INK, fontSize: "13px", fontWeight: 600 };

function IconButton({ name, label, color = MUTED, onClick, disabled, pressed }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} style={{ ...iconButton(color), opacity: disabled ? 0.4 : 1 }}>
      <NavIcon name={name} size={16} color={color} />
    </button>
  );
}

export function SimpleListField({ list, selected, onToggle, onAdded, onDeleted, onSelectedReorder }) {
  const w = list.words;
  const source = listSource(list);
  const [custom, setCustom] = useCustomListItems(list.key);
  const [order, setOrder] = useCustomListOrder(list.key, true);
  const [editMode, setEditMode] = useState(false);
  const [rowState, setRowState] = useState(null); // { kind: "rename", code, text } | { kind: "delete", code, count } | { kind: "add", text }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(null); // { code, codes } : la ligne détachée et l'ordre en cours des lignes déplaçables

  const commonItems = useMemo(() => orderedItems(list, custom, order), [list, custom, order]);
  const base = useMemo(() => (editMode ? commonItems : orderForProduct(commonItems, selected)), [editMode, commonItems, selected]);
  const draggableCodes = useMemo(() => (editMode ? base.map((t) => t.code) : base.filter((t) => selected.includes(t.code)).map((t) => t.code)), [editMode, base, selected]);
  let items = base;
  if (drag) {
    const byCode = new Map(base.map((t) => [t.code, t]));
    items = [...drag.codes.map((c) => byCode.get(c)).filter(Boolean), ...base.filter((t) => !drag.codes.includes(t.code))];
  }

  // --- maintenir une ligne appuyée, puis la glisser -------------------------------------------------------------------------------
  const boxRef = useRef(null);
  const rowRefs = useRef(new Map());
  const press = useRef(null); // { code, pointerId, x, y, timer, active, codes, mids, last }
  const suppressClick = useRef(false);
  const latest = useRef({});
  latest.current = { editMode, draggableCodes, selected, rowState, busy };

  // Doigt : une fois la ligne détachée, le défilement de la page doit s'arrêter (écouteur non passif, seul moyen d'empêcher le défilement sur téléphone).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const stop = (ev) => {
      if (press.current && press.current.active) ev.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  useEffect(() => () => press.current && clearTimeout(press.current.timer), []);

  const activate = () => {
    const p = press.current;
    if (!p) return;
    const codes = latest.current.draggableCodes;
    if (!codes.includes(p.code)) {
      press.current = null;
      return;
    }
    p.active = true;
    p.codes = codes;
    p.last = codes;
    p.mids = codes.map((c) => {
      const r = rowRefs.current.get(c)?.getBoundingClientRect();
      return r ? r.top + r.height / 2 : 0;
    });
    try {
      rowRefs.current.get(p.code)?.setPointerCapture(p.pointerId);
    } catch {
      /* le glisser marche aussi sans capture */
    }
    setDrag({ code: p.code, codes });
  };

  const onPointerDown = (ev, code) => {
    if (ev.button !== undefined && ev.button !== 0) return;
    if (latest.current.rowState || latest.current.busy) return;
    if (ev.target.closest("button, input[type=text]")) return;
    if (!latest.current.draggableCodes.includes(code)) return;
    if (press.current) clearTimeout(press.current.timer);
    press.current = { code, pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, active: false, timer: setTimeout(activate, HOLD_MS) };
  };

  const onPointerMove = (ev) => {
    const p = press.current;
    if (!p) return;
    if (!p.active) {
      if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > MOVE_CANCEL_PX) {
        clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    // La ligne va dans l'emplacement le plus proche du pointeur (les lignes ont toutes la même hauteur).
    let slot = 0;
    for (let i = 1; i < p.mids.length; i++) if (Math.abs(p.mids[i] - ev.clientY) < Math.abs(p.mids[slot] - ev.clientY)) slot = i;
    const others = p.codes.filter((c) => c !== p.code);
    const next = [...others.slice(0, slot), p.code, ...others.slice(slot)];
    if (next.join("|") !== p.last.join("|")) {
      p.last = next;
      setDrag({ code: p.code, codes: next });
    }
  };

  const onPointerEnd = async (ev) => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    press.current = null;
    if (!p.active) return;
    // Le relâchement produit un clic sur la ligne : il ne doit pas (dé)cocher.
    suppressClick.current = true;
    setTimeout(() => {
      suppressClick.current = false;
    }, 120);
    try {
      rowRefs.current.get(p.code)?.releasePointerCapture(p.pointerId);
    } catch {
      /* déjà relâchée */
    }
    const next = p.last;
    const changed = next.join("|") !== p.codes.join("|");
    if (ev.type === "pointercancel" || !changed) {
      setDrag(null);
      return;
    }
    if (!latest.current.editMode) {
      const known = new Set(next);
      onSelectedReorder([...next, ...latest.current.selected.filter((c) => !known.has(c))]);
      setDrag(null);
      return;
    }
    // Mode crayon : l'ordre commun est enregistré tout de suite ; la ligne reste à sa place pendant l'enregistrement.
    setError(null);
    setBusy(true);
    const res = await saveCustomListOrder(list.key, next);
    setBusy(false);
    setDrag(null);
    if (res.error) setError(describeItemError(list, res.error));
    else setOrder(next);
  };

  // --- ajouter, renommer, supprimer -----------------------------------------------------------------------------------------------
  const cancelRow = () => {
    setRowState(null);
    setError(null);
  };

  const openAdd = () => {
    setEditMode(false);
    setError(null);
    setRowState({ kind: "add", text: "" });
  };

  const openRename = (item) => {
    setError(null);
    setRowState({ kind: "rename", code: item.code, text: item.fr });
  };

  const openDelete = async (item) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = await source.count(list.key, item.code);
    setBusy(false);
    if (res.error) {
      setError(describeItemError(list, res.error));
      return;
    }
    setRowState({ kind: "delete", code: item.code, count: res.count });
  };

  const confirmRow = async () => {
    if (busy || !rowState) return;
    setError(null);
    if (rowState.kind === "add") {
      const problem = validateItemFields(list, rowState.text, "", custom);
      if (problem) {
        setError(problem);
        return;
      }
      const fr = rowState.text.trim().replace(/\s+/g, " ");
      const code = uniqueItemCode(fr, allItemCodes(list, custom), list.codePrefix);
      setBusy(true);
      const res = await createCustomListItem(list.key, { code, fr, groupTitle: "" });
      setBusy(false);
      if (res.error) {
        setError(describeItemError(list, res.error));
        return;
      }
      setCustom((prev) => [...prev, res.item]);
      setRowState(null);
      onAdded(res.item);
      return;
    }
    if (rowState.kind === "rename") {
      const current = commonItems.find((t) => t.code === rowState.code);
      const fr = rowState.text.trim().replace(/\s+/g, " ");
      if (current && fr === current.fr) {
        cancelRow();
        return;
      }
      const problem = validateItemFields(list, rowState.text, "", custom, rowState.code);
      if (problem) {
        setError(problem);
        return;
      }
      setBusy(true);
      const res = await saveCustomListItem(list.key, { code: rowState.code, fr, groupTitle: "" });
      setBusy(false);
      if (res.error) {
        setError(describeItemError(list, res.error));
        return;
      }
      setCustom((prev) => withItemSaved(prev, res.item));
      setRowState(null);
      return;
    }
    // suppression confirmée
    const item = commonItems.find((t) => t.code === rowState.code);
    if (!item) {
      cancelRow();
      return;
    }
    setBusy(true);
    const res = await source.remove(list.key, { code: item.code, fr: item.fr, groupTitle: "" });
    setBusy(false);
    if (res.error) {
      setError(describeItemError(list, res.error));
      setRowState(null);
      return;
    }
    setCustom((prev) => withItemDeleted(prev, item));
    setOrder((prev) => prev.filter((c) => c !== item.code));
    setRowState(null);
    onDeleted(item.code);
  };

  const onRowKey = (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      confirmRow();
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      cancelRow();
    }
  };

  // --- rendu ------------------------------------------------------------------------------------------------------------------------------
  // Les lignes restent dans le même ordre dans la page (on ne déplace jamais un élément qu'on tient) : leur place à l'écran vient de `order`.
  const rowBase = { display: "flex", alignItems: "center", gap: "10px", padding: "4px 6px 4px 12px", minHeight: "42px", borderTop: `1px solid ${BORDER}`, userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" };
  const placeOf = new Map(items.map((t, i) => [t.code, i]));
  const placed = (code, extra) => {
    const at = placeOf.get(code) ?? 0;
    return { ...rowBase, order: at, ...(at === 0 ? { borderTop: "none" } : null), ...extra };
  };
  const confirmButtons = (
    <span style={{ display: "inline-flex", flexShrink: 0 }}>
      <IconButton name="check" label="Valider" color={GREEN} onClick={confirmRow} disabled={busy} />
      <IconButton name="x" label="Annuler" onClick={cancelRow} disabled={busy} />
    </span>
  );

  const renderRow = (item) => {
    const checked = selected.includes(item.code);
    const dragging = drag && drag.code === item.code;
    const draggable = draggableCodes.includes(item.code);
    const state = rowState && rowState.code === item.code ? rowState : null;
    const lifted = dragging ? { background: "#1E3350", boxShadow: "0 6px 16px rgba(0,0,0,0.5)", position: "relative", zIndex: 1, cursor: "grabbing" } : null;
    const refSetter = (el) => {
      if (el) rowRefs.current.set(item.code, el);
      else rowRefs.current.delete(item.code);
    };
    const handlers = draggable ? { onPointerDown: (ev) => onPointerDown(ev, item.code), onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onContextMenu: (ev) => press.current && press.current.active && ev.preventDefault() } : {};

    if (state && state.kind === "rename") {
      return (
        <div key={item.code} ref={refSetter} style={placed(item.code)}>
          <input autoFocus value={state.text} aria-label={`Nom ${w.ofThe}`} onChange={(ev) => setRowState({ ...state, text: ev.target.value })} onKeyDown={onRowKey} style={inputStyle} />
          {confirmButtons}
        </div>
      );
    }
    if (state && state.kind === "delete") {
      return (
        <div key={item.code} ref={refSetter} style={placed(item.code)}>
          <span style={{ flex: 1, minWidth: 0, fontSize: "13px", color: INK }}>
            <strong>{item.fr}</strong> : {state.count > 0 ? `utilisé par ${countLabel(list, state.count)}` : "jamais utilisé"}. Supprimer ?
          </span>
          <span style={{ display: "inline-flex", flexShrink: 0 }}>
            <IconButton name="check" label="Supprimer" color={RED} onClick={confirmRow} disabled={busy} />
            <IconButton name="x" label="Annuler" onClick={cancelRow} disabled={busy} />
          </span>
        </div>
      );
    }
    if (editMode) {
      return (
        <div key={item.code} ref={refSetter} data-simple-row={item.code} {...handlers} style={placed(item.code, { cursor: "grab", touchAction: "pan-y", ...lifted })}>
          <span style={{ flex: 1, minWidth: 0, fontSize: "13px", fontWeight: 600, color: INK }}>{item.fr}</span>
          <IconButton name="pencil" label={`Renommer ${w.the} ${item.fr}`} onClick={() => openRename(item)} />
          <IconButton name="x" label={`Supprimer ${w.the} ${item.fr}`} onClick={() => openDelete(item)} disabled={busy} />
        </div>
      );
    }
    return (
      <label
        key={item.code}
        ref={refSetter}
        data-simple-row={item.code}
        {...handlers}
        onClick={(ev) => suppressClick.current && ev.preventDefault()}
        style={placed(item.code, { cursor: "pointer", background: checked ? "rgba(57,255,102,0.08)" : "none", touchAction: "pan-y", ...lifted })}
      >
        <input type="checkbox" checked={checked} onChange={() => onToggle(item.code)} />
        <span style={{ flex: 1, minWidth: 0, fontSize: "13px", fontWeight: 600, color: INK }}>{item.fr}</span>
      </label>
    );
  };

  const hint = editMode ? "Maintiens une ligne pour changer l'ordre des filtres de l'app." : selected.length > 1 ? "Maintiens une ligne cochée pour la déplacer." : null;

  return (
    <div>
      <div ref={boxRef} style={{ display: "flex", flexDirection: "column", border: `2px solid ${BORDER}`, borderRadius: "8px", overflow: "hidden" }}>
        {base.map((item) => renderRow(item))}
        {rowState && rowState.kind === "add" && (
          <div style={{ ...rowBase, order: items.length, ...(items.length === 0 ? { borderTop: "none" } : null) }}>
            <input autoFocus value={rowState.text} aria-label={`Nom ${w.ofThe}`} onChange={(ev) => setRowState({ ...rowState, text: ev.target.value })} onKeyDown={onRowKey} style={inputStyle} />
            {confirmButtons}
          </div>
        )}
        {items.length === 0 && !rowState && <p style={{ margin: 0, padding: "10px 12px", fontSize: "12.5px", color: MUTED }}>Aucune {w.noun} : ajoute-en avec +.</p>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "2px", marginTop: "4px" }}>
        <IconButton name="plus" label={`Ajouter ${w.one}`} color={GREEN} onClick={openAdd} disabled={!!rowState} />
        <IconButton
          name="pencil"
          label="Modifier la liste"
          color={editMode ? GREEN : MUTED}
          pressed={editMode}
          disabled={!!rowState}
          onClick={() => {
            setError(null);
            setEditMode((v) => !v);
          }}
        />
        {hint && <span style={{ marginLeft: "8px", fontSize: "11.5px", color: MUTED }}>{hint}</span>}
      </div>
      {error && <p role="alert" style={{ margin: "4px 0 0", fontSize: "12px", color: RED }}>{error}</p>}
    </div>
  );
}
