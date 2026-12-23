import React, { useEffect } from "react";

// Le titre d'une page : quand il apparaît (nouvel écran, mais aussi passage d'une liste à son formulaire plein écran, ou retour du formulaire à la liste), la page
// repart en haut. Sans ça, la fenêtre garde la hauteur de défilement de la vue d'avant : on arrive en bas, sans voir le titre, et la page semble vide.
export function PageTitle({ children }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <h1 style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "26px", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
      <span style={{ width: "4px", height: "22px", background: "#39FF66", borderRadius: "2px", display: "inline-block", flexShrink: 0 }} />
      {children}
    </h1>
  );
}
