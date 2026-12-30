import React from "react";
import { WHEEL_SLICES_MIN, WHEEL_STATUSES } from "../data/playWheels.js";
import { slicePath, sliceTone, labelLayout, labelPlacement, HUB_R } from "../data/fortuneWheelLayout.js";

// Les morceaux communs à la liste des roulettes (FortuneWheelsSection.jsx, Fonctionnalités → BibaPlay → Roulettes) et à la page d'une roulette (FortuneWheelPage.jsx) :
// couleurs et styles, aperçu de la roue, choix Actif / Masqué, poignée de glisser-déposer.

export const CARD = "#16273D";
export const BORDER = "#28405C";
export const INK = "#F2F2E8";
export const MUTED = "#8792A6";
export const GREEN = "#39FF66";
export const RED = "#FF3B4E";
export const BG = "#0D1B2A";
export const PINK = "#ef007c";

export const inputStyle = { boxSizing: "border-box", padding: "6px 9px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
export const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "7px 12px", fontWeight: 700, fontSize: "12px", color: BG, cursor: "pointer", flexShrink: 0 };
export const quietButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "5px 10px", fontWeight: 700, fontSize: "12px", color: INK, cursor: "pointer", flexShrink: 0 };
export const iconButton = { background: "none", border: "none", cursor: "pointer", color: MUTED, fontSize: "16px", lineHeight: 1, padding: "4px 6px", flexShrink: 0 };

// L'aperçu d'une roulette : la roue comme l'app la dessine (mêmes tranches, couleurs et textes), pointeur en haut. `slices` : les textes tapés (même vides). `textScale` : la taille du texte en pourcentage (100 = la taille calculée).
export function WheelPreview({ slices, size = 170, textScale = 100 }) {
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
        const { lines, fontSize } = labelLayout(text, n, textScale);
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
export function WheelStatusChoice({ wheel, busy, onPick }) {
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
export function DragHandle({ wheel, disabled, onStart, onEnd }) {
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
