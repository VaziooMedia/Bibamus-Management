import React, { useState, useEffect } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { BibaName } from "./BibaName.jsx";
import { NavIcon } from "./icons.jsx";
import { CountryOverrides } from "./FeatureFlagsScreen.jsx";
import { loadFeatureFlags, updateFeatureFlag } from "../data/sharedDirectories.js";
import { MEET_INTENT_FLAGS, MEET_LIMIT_FIELDS, loadMeetLimits, saveMeetLimit } from "../data/meetSettings.js";

// Fonctionnalités → BibaMeet (option B, décidée par Mehdi le 2027-01-02, voir bibamus-web/docs/BIBAMEET.md) : deux blocs.
// « Intentions » : Amical, Pro et Rencard, chacune avec un interrupteur global et ses exceptions par pays (les mêmes drapeaux que l'écran « Feature flags », clés `meet_intent_…`).
// Le pays est celui du profil de la personne ; sans pays, c'est la valeur globale. Une intention coupée ne peut plus être choisie ni proposée ; les propositions déjà créées restent visibles jusqu'à leur date.
// « Seuils » : propositions à venir par personne, demandes par 24 heures, jours à l'avance pour proposer un verre (table `meet_limits`, fonctions get_meet_limits et set_meet_limit,
// rôles admin et super_admin). Un seuil s'enregistre avec la coche (ou Entrée) ; l'app le voit à sa prochaine lecture de l'état BibaMeet.

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const BG = "#0D1B2A";
const CYAN = "#00C8FF";

function BlockTitle({ children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", margin: "26px 0 10px" }}>
      <span style={{ width: "4px", height: "16px", background: GREEN, borderRadius: "2px", display: "inline-block", flexShrink: 0 }} />
      <span style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px" }}>{children}</span>
    </div>
  );
}

function Switch({ on, busy, label, onClick }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      disabled={busy}
      style={{ width: "52px", height: "28px", borderRadius: "999px", border: "none", background: on ? GREEN : BORDER, position: "relative", cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1, flexShrink: 0 }}
    >
      <span style={{ position: "absolute", top: "3px", left: on ? "27px" : "3px", width: "22px", height: "22px", borderRadius: "50%", background: BG, transition: "left 0.15s" }} />
    </button>
  );
}

function IntentRow({ intent, on, busy, open, onToggleOpen, onSwitch }) {
  return (
    <div data-meet-intent-row={intent.key} style={{ background: CARD, borderRadius: "10px", padding: "14px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px" }}>
        <span style={{ fontSize: "14px", fontWeight: 700, color: INK }}>{intent.label}</span>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0 }}>
          <button type="button" data-meet-intent-countries={intent.key} onClick={onToggleOpen} style={{ background: "none", border: "none", color: CYAN, fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}>
            {open ? "▼ Pays" : "▶ Pays"}
          </button>
          <Switch on={on} busy={busy} label={`${intent.label} : ${on ? "désactiver" : "activer"}`} onClick={onSwitch} />
        </div>
      </div>
      {open && <CountryOverrides flagKey={intent.flag} />}
    </div>
  );
}

function LimitRow({ field, saved, onSaved }) {
  const [draft, setDraft] = useState(String(saved));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Le seuil enregistré a changé (lecture, ou enregistrement d'un autre seuil) : le champ suit.
  useEffect(() => {
    setDraft(String(saved));
  }, [saved]);
  const changed = draft.trim() !== String(saved);
  const save = async () => {
    if (!changed || busy) return;
    const text = draft.trim();
    const value = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
    setBusy(true);
    setError(null);
    const result = await saveMeetLimit(field.key, value);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onSaved(result.limits);
  };
  return (
    <div data-meet-limit-row={field.key} style={{ background: CARD, borderRadius: "10px", padding: "12px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px" }}>
        <span style={{ fontSize: "13.5px", color: INK }}>{field.label}</span>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
          <input
            type="text"
            inputMode="numeric"
            aria-label={field.label}
            value={draft}
            disabled={busy}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
            }}
            style={{ boxSizing: "border-box", width: "56px", padding: "7px 8px", textAlign: "center", borderRadius: "8px", border: `2px solid ${error ? RED : BORDER}`, background: BG, color: INK, fontSize: "14px", fontWeight: 700 }}
          />
          <span style={{ display: "inline-flex", width: "30px", justifyContent: "center" }}>
            {changed && (
              <button type="button" data-meet-limit-save={field.key} title="Enregistrer" aria-label={`Enregistrer : ${field.label}`} onClick={save} disabled={busy} style={{ background: GREEN, border: "none", borderRadius: "8px", width: "30px", height: "30px", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", cursor: busy ? "wait" : "pointer" }}>
                <NavIcon name="check" size={16} color={BG} />
              </button>
            )}
          </span>
        </div>
      </div>
      {error && <p data-meet-limit-error={field.key} style={{ margin: "8px 0 0", fontSize: "12px", color: RED }}>{error}</p>}
    </div>
  );
}

export function MeetSettingsScreen() {
  const [flags, setFlags] = useState(null); // null : lecture en cours ; { meet_intent_amical: true, … }
  const [limits, setLimits] = useState(null); // null : lecture en cours ; { error } ; { active_proposals, … }
  const [busyFlag, setBusyFlag] = useState(null);
  const [openFlag, setOpenFlag] = useState(null);
  const [flagError, setFlagError] = useState(null);

  const refreshFlags = () =>
    loadFeatureFlags().then((rows) => {
      const map = {};
      for (const r of rows) if (MEET_INTENT_FLAGS.some((i) => i.flag === r.flag_key)) map[r.flag_key] = r.enabled;
      setFlags(map);
    });
  useEffect(() => {
    refreshFlags();
    loadMeetLimits().then((r) => setLimits(r.error ? { error: r.error } : r.limits));
  }, []);

  const toggle = async (intent) => {
    setBusyFlag(intent.flag);
    setFlagError(null);
    const result = await updateFeatureFlag(intent.flag, !flags[intent.flag]);
    setBusyFlag(null);
    if (result.error) setFlagError(result.error);
    refreshFlags();
  };

  const haveFlags = flags && MEET_INTENT_FLAGS.every((i) => typeof flags[i.flag] === "boolean");
  return (
    <div style={{ maxWidth: "560px" }}>
      <PageTitle>
        <BibaName name="BibaMeet" />
      </PageTitle>

      <BlockTitle>Intentions</BlockTitle>
      {!flags ? (
        <p style={{ color: MUTED, fontSize: "13px" }}>Chargement...</p>
      ) : !haveFlags ? (
        <p data-meet-flags-missing style={{ color: MUTED, fontSize: "13px" }}>Les intentions ne sont pas encore réglables : le script SQL 5 n'a pas été lancé.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {MEET_INTENT_FLAGS.map((i) => (
            <IntentRow key={i.key} intent={i} on={flags[i.flag]} busy={busyFlag === i.flag} open={openFlag === i.flag} onToggleOpen={() => setOpenFlag(openFlag === i.flag ? null : i.flag)} onSwitch={() => toggle(i)} />
          ))}
          {flagError && <p style={{ margin: "2px 0 0", fontSize: "12px", color: RED }}>{flagError}</p>}
          <p style={{ margin: "4px 0 0", fontSize: "12px", lineHeight: 1.5, color: MUTED }}>
            Une intention coupée ne peut plus être choisie ni proposée.
            <br />
            Les propositions déjà créées restent visibles jusqu'à leur date.
          </p>
        </div>
      )}

      <BlockTitle>Seuils</BlockTitle>
      {!limits ? (
        <p style={{ color: MUTED, fontSize: "13px" }}>Chargement...</p>
      ) : limits.error ? (
        <p data-meet-limits-error style={{ color: RED, fontSize: "13px" }}>{limits.error}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {MEET_LIMIT_FIELDS.map((f) => (
            <LimitRow key={f.key} field={f} saved={limits[f.key]} onSaved={setLimits} />
          ))}
        </div>
      )}
    </div>
  );
}
