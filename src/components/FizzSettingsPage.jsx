import React, { useEffect, useState } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { FIZZ_GROUPS, FIZZ_MAX, loadFizzSettings, saveFizzAmount } from "../data/fizzSettings.js";

// Fonctionnalités → BibaPlay → FizzWallet : les montants des Fizz (gains, maximum par jour, prix dans BarLife). Table `fizz_settings` (src/data/fizzSettings.js).
// Un champ par montant ; Le ✓ (enregistrer) n'apparaît que si le nombre a changé ; Entrée enregistre, Échap annule.

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const BG = "#0D1B2A";

// L'icône des Fizz (la même que dans l'app : bibamus-web/src/components/WalletScreen.jsx).
export function FizzToken({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Fizz" style={{ flexShrink: 0, display: "block" }}>
      <circle cx="12" cy="12" r="11.2" fill={GREEN} />
      <path d="M9.3 18V6.4h6.9M9.3 12h5.6" fill="none" stroke={BG} strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const WalletName = () => <span>Fizz<span style={{ color: GREEN }}>Wallet</span></span>;

function AmountRow({ row, amount, onSaved }) {
  const [draft, setDraft] = useState(String(amount));
  const [state, setState] = useState("idle"); // idle, busy, saved
  const [problem, setProblem] = useState(null);
  const dirty = draft.trim() !== String(amount);
  const save = async () => {
    if (!dirty || state === "busy") return;
    const max = row.max || FIZZ_MAX;
    const n = /^\d{1,7}$/.test(draft.trim()) ? Number(draft.trim()) : NaN;
    if (!(n >= row.min && n <= max)) return setProblem(`De ${row.min} à ${max.toLocaleString("fr-BE")}.`);
    if (n === amount) return setDraft(String(amount));
    setState("busy");
    setProblem(null);
    const result = await saveFizzAmount(row.key, n);
    if (result.error) {
      setState("idle");
      return setProblem(`Impossible d'enregistrer : ${result.error}`);
    }
    onSaved(row.key, result.amount);
    setDraft(String(result.amount));
    setState("saved");
  };
  return (
    <div data-fizz-row={row.key} style={{ padding: "5px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        <label htmlFor={`fizz-${row.key}`} style={{ width: "168px", flexShrink: 0, fontSize: "13.5px", color: INK }}>{row.label}</label>
        <input
          id={`fizz-${row.key}`}
          value={draft}
          inputMode="numeric"
          maxLength={String(row.max || FIZZ_MAX).length}
          disabled={state === "busy"}
          onChange={(e) => {
            setDraft(e.target.value.replace(/\D/g, ""));
            setProblem(null);
            setState("idle");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setDraft(String(amount));
              setProblem(null);
            }
          }}
          style={{ boxSizing: "border-box", width: (row.max || FIZZ_MAX) > 100000 ? "84px" : "70px", padding: "6px 4px", textAlign: "center", borderRadius: "8px", border: `2px solid ${problem ? RED : BORDER}`, background: BG, color: INK, fontSize: "14px", fontWeight: 700 }}
        />
        {dirty ? (
          <button type="button" onClick={save} disabled={state === "busy"} aria-label={`Enregistrer : ${row.label}`} title="Enregistrer" style={{ background: GREEN, border: "none", borderRadius: "8px", padding: "7px 9px", cursor: "pointer", flexShrink: 0, display: "inline-flex" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.500 12.500l5 5 10-11" fill="none" stroke={BG} strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        ) : (
          state === "saved" && <span role="status" style={{ fontSize: "12px", color: GREEN, fontWeight: 700 }}>Enregistré</span>
        )}
      </div>
      {problem && <div role="alert" style={{ color: RED, fontSize: "12px", marginTop: "4px" }}>{problem}</div>}
    </div>
  );
}

export function FizzSettingsPage({ onBack }) {
  const [amounts, setAmounts] = useState(null);
  const [loadError, setLoadError] = useState(null);
  useEffect(() => {
    loadFizzSettings().then((r) => (r.error ? setLoadError(r.error) : setAmounts(r.amounts)));
  }, []);
  return (
    <div>
      <button type="button" data-back-to-play onClick={onBack} style={{ background: "none", border: "none", color: "#00C8FF", fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0, marginBottom: "14px" }}>
        ← Retour à BibaPlay
      </button>
      <PageTitle><WalletName /> <FizzToken size={22} /></PageTitle>
      {loadError ? (
        <p role="alert" style={{ color: RED, fontSize: "13px", marginTop: "22px" }}>Impossible de charger les montants : {loadError}</p>
      ) : !amounts ? (
        <p style={{ color: MUTED, marginTop: "22px" }}>Chargement...</p>
      ) : (
        <>
          <p style={{ color: MUTED, fontSize: "12.5px", margin: "10px 0 0" }}>Les Fizz déjà gagnés ne changent pas.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", alignItems: "flex-start", marginTop: "16px", maxWidth: "710px" }}>
            {FIZZ_GROUPS.filter((g) => g.rows.some((r) => r.key in amounts)).map((g) => (
              <section key={g.title} style={{ width: "342px", maxWidth: "100%", boxSizing: "border-box", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "12px 16px" }}>
                <h2 style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "15px", margin: "0 0 6px", color: INK }}>{g.title}</h2>
                {g.rows.filter((r) => r.key in amounts).map((r) => (
                  <AmountRow key={r.key} row={r} amount={amounts[r.key]} onSaved={(key, n) => setAmounts((prev) => ({ ...prev, [key]: n }))} />
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
