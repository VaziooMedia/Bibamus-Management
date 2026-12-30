import React from "react";
import { BibaName } from "./BibaName.jsx";

// `twoTone` : le titre est le nom d'une fonctionnalité de l'app (BibaClub…) : « Biba » en clair, la suite en vert fluo.
export function ComingSoon({ title, twoTone = false }) {
  return (
    <div>
      <h1 style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "26px", marginBottom: "16px" }}>{twoTone ? <BibaName name={title} /> : title}</h1>
      <div style={{ background: "#16273D", borderRadius: "12px", padding: "24px", color: "#8792A6", fontSize: "14px" }}>
        Cette section n'est pas encore construite — on posera le contenu ici prochainement.
      </div>
    </div>
  );
}
