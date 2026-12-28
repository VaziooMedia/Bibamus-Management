// ============================================================
// Réordonner les blocs d'une liste verticale en maintenant le clic
// (ou le doigt) : appui long (HOLD_MS) sur un bloc, puis glisser ;
// les autres blocs s'écartent, on lâche à la place voulue. Pas de
// bibliothèque : tout se passe sur le DOM (transformations), puis
// l'ordre est rendu à React une seule fois, au dépôt.
//   - un appui sur un champ, un menu, un bouton ou un lien ne
//     déclenche rien ;
//   - si la souris/le doigt bouge de plus de 8 px avant la fin de
//     l'appui long, c'est un clic ou un défilement ordinaire ;
//   - Échap (ou une annulation du navigateur) abandonne le glissement ;
//   - la liste défile d'elle-même près de son bord haut et bas.
// ============================================================
export const HOLD_MS = 400;
const MOVE_TOLERANCE_PX = 8;
const EDGE_PX = 48;
const MAX_SCROLL_SPEED = 16;

// start(e, { container, rowId, rowAttr, onDrop(rowId, toIndex) }) : à appeler dans le onPointerDown d'un bloc.
export function startRowHold(e, { container, rowId, rowAttr = "data-entry", onDrop }) {
  if (!container) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (e.target.closest("input, select, textarea, button, a, label, [data-nodrag]")) return;
  const rowEl = e.currentTarget;
  const pointerId = e.pointerId;
  const startX = e.clientX;
  const startY = e.clientY;
  let x = startX;
  let y = startY;
  let dragging = false;
  let finished = false;
  let rafId = null;
  let els = [];
  let tops = [];
  let heights = [];
  let from = -1;
  let target = -1;
  let gap = 6;
  let scrollTop0 = 0;
  const prevBodyCursor = document.body.style.cursor;
  const prevBodySelect = document.body.style.userSelect;

  const update = () => {
    // Le bloc soulevé reste dans les limites de la liste (sinon il agrandit la zone défilable et la liste défile dans le vide).
    const last = els.length - 1;
    const minDy = tops[0] - tops[from];
    const maxDy = tops[last] + heights[last] - heights[from] - tops[from];
    const dy = Math.max(minDy, Math.min(maxDy, y - startY + (container.scrollTop - scrollTop0)));
    rowEl.style.transform = `translateY(${dy}px) scale(1.01)`;
    const center = tops[from] + heights[from] / 2 + dy;
    let t = 0;
    for (let i = 0; i < els.length; i++) if (i !== from && tops[i] + heights[i] / 2 < center) t++;
    // Tout en haut ou tout en bas de la liste : première ou dernière place, sans dépendre des arrondis.
    if (dy <= minDy) t = 0;
    else if (dy >= maxDy) t = last;
    target = t;
    const shift = heights[from] + gap;
    for (let i = 0; i < els.length; i++) {
      if (i === from) continue;
      let s = 0;
      if (i < from && i >= target) s = shift;
      else if (i > from && i <= target) s = -shift;
      els[i].style.transform = s ? `translateY(${s}px)` : "";
    }
  };

  const autoScroll = () => {
    if (!dragging || finished) return;
    const r = container.getBoundingClientRect();
    let speed = 0;
    if (y < r.top + EDGE_PX) speed = -Math.ceil(((r.top + EDGE_PX - y) / EDGE_PX) * MAX_SCROLL_SPEED);
    else if (y > r.bottom - EDGE_PX) speed = Math.ceil(((y - (r.bottom - EDGE_PX)) / EDGE_PX) * MAX_SCROLL_SPEED);
    if (speed) {
      const before = container.scrollTop;
      container.scrollTop = before + Math.max(-MAX_SCROLL_SPEED, Math.min(MAX_SCROLL_SPEED, speed));
      if (container.scrollTop !== before) update();
    }
    rafId = requestAnimationFrame(autoScroll);
  };

  const begin = () => {
    timer = null;
    els = [...container.querySelectorAll(`[${rowAttr}]`)];
    from = els.indexOf(rowEl);
    if (from < 0 || els.length < 2) return finish(false);
    const base = container.getBoundingClientRect();
    scrollTop0 = container.scrollTop;
    tops = els.map((el) => el.getBoundingClientRect().top - base.top + container.scrollTop);
    heights = els.map((el) => el.getBoundingClientRect().height);
    gap = els.length > 1 ? Math.max(0, tops[1] - (tops[0] + heights[0])) : 6;
    dragging = true;
    target = from;
    window.getSelection?.()?.removeAllRanges();
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    for (const el of els) el.style.transition = el === rowEl ? "box-shadow 0.15s" : "transform 0.15s ease";
    rowEl.style.position = "relative";
    rowEl.style.zIndex = "20";
    rowEl.style.boxShadow = "0 0 0 2px #39FF66, 0 12px 28px rgba(0,0,0,0.55)";
    rowEl.style.transition = "box-shadow 0.15s";
    update();
    rafId = requestAnimationFrame(autoScroll);
  };

  const cleanupListeners = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("contextmenu", onContextMenu);
    if (timer) clearTimeout(timer);
    if (rafId) cancelAnimationFrame(rafId);
  };

  function finish(commit) {
    if (finished) return;
    finished = true;
    cleanupListeners();
    if (!dragging) return;
    // Les blocs reprennent leur place sans animation ; si l'ordre a changé, React les redessine dans le nouvel ordre juste après.
    for (const el of els) {
      el.style.transition = "none";
      el.style.transform = "";
      el.style.position = "";
      el.style.zIndex = "";
      el.style.boxShadow = "";
    }
    requestAnimationFrame(() => {
      for (const el of els) el.style.transition = "";
    });
    document.body.style.cursor = prevBodyCursor;
    document.body.style.userSelect = prevBodySelect;
    if (commit && target !== from) onDrop(rowId, target);
  }

  function onMove(ev) {
    if (ev.pointerId !== pointerId) return;
    x = ev.clientX;
    y = ev.clientY;
    if (!dragging) {
      if (Math.hypot(x - startX, y - startY) > MOVE_TOLERANCE_PX) finish(false);
      return;
    }
    update();
  }
  function onUp(ev) {
    if (ev.pointerId === pointerId) finish(true);
  }
  function onCancel(ev) {
    if (ev.pointerId === pointerId) finish(false);
  }
  function onKey(ev) {
    if (ev.key === "Escape" && dragging) {
      ev.stopPropagation();
      finish(false);
    }
  }
  // Doigt : une fois le bloc soulevé, le défilement de la page est bloqué ; avant, le moindre mouvement laisse le navigateur défiler.
  function onTouchMove(ev) {
    if (dragging && ev.cancelable) ev.preventDefault();
  }
  function onContextMenu(ev) {
    if (e.pointerType !== "mouse") ev.preventDefault();
  }

  let timer = setTimeout(begin, HOLD_MS);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("contextmenu", onContextMenu);
}
