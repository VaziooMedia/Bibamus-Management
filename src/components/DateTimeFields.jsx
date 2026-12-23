import React, { useState, useEffect, useRef } from "react";

// Champs « jour » et « heure » du formulaire d'événement (décidé par Mehdi le 2026-12-23).
// Pourquoi ne plus utiliser les champs natifs du navigateur : ils se comportent différemment d'un navigateur à l'autre (valeurs de départ « aujourd'hui » et « 12:30 », pas de passage
// des heures aux minutes, matin / après-midi, effacement morceau par morceau). Ici : un champ texte à masque, toujours en 24 h, vide au départ, qui passe tout seul aux minutes
// (ou au mois, puis à l'année) dès que les deux chiffres sont tapés. Valeur échangée avec l'écran : « HH:MM » / « AAAA-MM-JJ », ou « » tant que la saisie est incomplète ou fausse.

const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const BG = "#0D1B2A";

const fieldStyle = { boxSizing: "border-box", padding: "9px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px", fontVariantNumeric: "tabular-nums", minWidth: 0 };

/* ---------------- MASQUES (fonctions pures, testées dans la simulation) ---------------- */

const digitsOf = (raw) => String(raw || "").replace(/\D/g, "");

// Heure : « 21 » → « 21: » → « 21:30 ». Un premier chiffre trop grand prend un zéro devant (« 9 » → « 09: »). Heures de 00 à 23, minutes de 00 à 59 (un chiffre refusé n'est pas écrit).
// `deleting` : la personne efface, on n'ajoute pas les « : » tout seuls (sinon on ne pourrait pas les effacer).
export function maskTime(raw, deleting = false) {
  let out = "";
  for (const c of digitsOf(raw)) {
    const n = out.replace(":", "").length; // chiffres déjà écrits
    if (n === 0) out = Number(c) > 2 ? `0${c}` : c;
    else if (n === 1) {
      if (out[0] === "2" && Number(c) > 3) continue;
      out += c;
    } else if (n === 2) out = `${out}:${Number(c) > 5 ? `0${c}` : c}`;
    else if (n === 3) out += c;
    if (out.replace(":", "").length >= 4) break;
  }
  const n = out.replace(":", "").length;
  if (n === 2 && !deleting) out = `${out}:`;
  return out;
}
const timeValue = (text) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : "");

// Jour : « 30 » → « 30/ » → « 30/12/ » → « 30/12/2026 ». Un premier chiffre trop grand prend un zéro devant (« 4 » → « 04/ ») ; jours de 01 à 31, mois de 01 à 12 (un chiffre refusé n'est pas écrit).
export function maskDate(raw, deleting = false) {
  let day = "";
  let month = "";
  let year = "";
  for (const c of digitsOf(raw)) {
    if (day.length < 2) {
      if (day.length === 0) day = Number(c) > 3 ? `0${c}` : c;
      else {
        if ((day === "3" && Number(c) > 1) || (day === "0" && c === "0")) continue;
        day += c;
      }
    } else if (month.length < 2) {
      if (month.length === 0) month = Number(c) > 1 ? `0${c}` : c;
      else {
        if ((month === "1" && Number(c) > 2) || (month === "0" && c === "0")) continue;
        month += c;
      }
    } else if (year.length < 4) year += c;
  }
  let out = day;
  if (day.length === 2 && (month.length > 0 || !deleting)) out += "/";
  out += month;
  if (month.length === 2 && (year.length > 0 || !deleting)) out += "/";
  return out + year;
}
const dateValue = (text) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return "";
  const [, dd, mm, yyyy] = m;
  const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (date.getUTCFullYear() !== Number(yyyy) || date.getUTCMonth() !== Number(mm) - 1 || date.getUTCDate() !== Number(dd) || Number(yyyy) < 1900) return "";
  return `${yyyy}-${mm}-${dd}`;
};
const dateText = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/* ---------------- CHAMP À MASQUE ---------------- */

// Le texte tapé est gardé ici ; la valeur (complète et juste, sinon vide) remonte à l'écran. Quand l'écran change la valeur de son côté (le jour de fin qui suit le jour de début),
// le texte est réécrit. Un texte incomplet ou faux reste affiché tel quel (on ne l'efface pas sous les doigts de la personne) ; la valeur remontée est alors vide.
function MaskedField({ value, onChange, onText, label, mask, toValue, toText, width, trailing }) {
  const [text, setText] = useState(toText(value));
  useEffect(() => {
    // Valeur changée par l'écran (pas par la frappe) : on réécrit le texte.
    if (toValue(text) !== value && !(value === "" && toValue(text) === "")) setText(toText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const handle = (e) => {
    const raw = e.target.value;
    const next = mask(raw, raw.length < text.length);
    setText(next);
    if (onText) onText(next);
    onChange(toValue(next));
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={text}
      onChange={handle}
      aria-label={label}
      style={{ ...fieldStyle, width, paddingRight: trailing ? "34px" : "10px" }}
    />
  );
}

/* ---------------- HEURE ---------------- */

// `clearable` : une petite croix efface l'heure (l'heure de fin est facultative) ; sa place de 26 px reste réservée sans croix pour que les heures de début et de fin restent alignées.
export function TimeField({ value, onChange, label, clearable = false }) {
  const [version, setVersion] = useState(0);
  const [typed, setTyped] = useState(!!value);
  const clear = () => {
    onChange("");
    setTyped(false);
    setVersion((v) => v + 1);
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "2px", flex: "0 0 auto" }}>
      <MaskedField key={version} value={value} onChange={onChange} onText={(t) => setTyped(t !== "")} label={label} mask={maskTime} toValue={timeValue} toText={(v) => v} width="86px" />
      {clearable && (value || typed) ? (
        <button type="button" data-clear-time onClick={clear} title="Effacer l'heure" aria-label={`Effacer : ${label}`} style={{ flex: "0 0 auto", width: "26px", background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: "14px", lineHeight: 1, padding: "6px 0" }}>
          ✕
        </button>
      ) : (
        <span aria-hidden="true" style={{ flex: "0 0 auto", width: "26px" }} />
      )}
    </div>
  );
}

/* ---------------- JOUR ---------------- */

const CalendarIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
);

// Un jour tapé en « JJ/MM/AAAA » (les « / » viennent tout seuls), avec un petit calendrier à droite pour le choisir à la souris : le calendrier du navigateur s'ouvre
// depuis un champ caché, qui ne montre jamais de valeur par défaut.
export function DayField({ value, onChange, label, min }) {
  const picker = useRef(null);
  const open = () => {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };
  return (
    <div style={{ position: "relative", flex: "1 1 auto", minWidth: 0 }}>
      <MaskedField value={value} onChange={onChange} label={label} mask={maskDate} toValue={dateValue} toText={dateText} width="100%" trailing />
      <button type="button" data-open-calendar onClick={open} title="Choisir dans le calendrier" aria-label={`Calendrier : ${label}`} style={{ position: "absolute", right: "4px", top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: MUTED, cursor: "pointer", padding: "6px", lineHeight: 0 }}>
        <CalendarIcon />
      </button>
      <input ref={picker} type="date" data-calendar-picker tabIndex={-1} aria-hidden="true" value={value || ""} min={min || undefined} onChange={(e) => e.target.value && onChange(e.target.value)} style={{ position: "absolute", right: 0, bottom: 0, width: "1px", height: "1px", opacity: 0, pointerEvents: "none", border: "none", padding: 0 }} />
    </div>
  );
}
