import React from "react";

// Nom d'une fonctionnalité de l'app en deux couleurs : « Biba » dans la couleur du texte qui l'entoure, la suite du mot en vert fluo (BibaJob = Biba + Job).
// Le tout tient dans un seul <span> : dans un bouton du menu (affichage en ligne avec un écart entre éléments), le mot ne doit pas se couper en deux.
export function BibaName({ name }) {
  const isBiba = name.startsWith("Biba");
  return (
    <span>
      {isBiba ? "Biba" : ""}
      <span style={{ color: "#39FF66" }}>{isBiba ? name.slice(4) : name}</span>
    </span>
  );
}
