import React from "react";

// Le bouton d'ajout des tableaux de la gestion (DataTable et ServerDataTable) : un « + » rond vert (décidé par Mehdi le 2026-12-22, d'abord pour Événements puis pour tous les tableaux).
// `label` : son nom, lu par les lecteurs d'écran et affiché au survol (« Nouvel événement », « Nouveau lieu »…).
export function RoundAddButton({ onClick, label = "Ajouter" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      style={{ width: "40px", height: "40px", borderRadius: "50%", background: "#39FF66", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0D1B2A" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    </button>
  );
}
