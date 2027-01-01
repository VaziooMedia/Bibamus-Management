import React, { useState } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { FortuneWheelThemesSection } from "./FortuneWheelThemesSection.jsx";
import { FortuneWheelsSection } from "./FortuneWheelsSection.jsx";
import { FortuneWheelPage } from "./FortuneWheelPage.jsx";

// La page du jeu « The Fortune Wheel » : ouverte par le crayon du bloc du jeu, sur la page BibaPlay (Fonctionnalités → BibaPlay). C'est ici que se créent et se modifient les roulettes
// du jeu (table `play_wheels`) : « ← Retour à BibaPlay », le nom du jeu, les thèmes (FortuneWheelThemesSection : les onglets-pastilles de l'app), puis la liste des roulettes (FortuneWheelsSection). Le crayon d'une roulette (ou « + Nouvelle roulette ») ouvre la page
// de la roulette (FortuneWheelPage), qui remplace celle-ci tant qu'elle est ouverte et y ramène à la fermeture.
// `title` : le nom du jeu tel qu'il est réglé sur la page BibaPlay (par défaut celui d'origine). `onBack()` : retour à la page BibaPlay.
export function FortuneWheelGamePage({ title = "The Fortune Wheel", onBack }) {
  const [wheelPage, setWheelPage] = useState(null); // la page d'une roulette ouverte : { wheel (vide = neuve), wheels (les roulettes de la liste) } | null
  const [back, setBack] = useState(null); // au retour de la page d'une roulette : ce qu'on remet à l'écran (le bloc de la roulette, ou « section »)

  if (wheelPage) {
    return (
      <FortuneWheelPage
        key={wheelPage.wheel ? wheelPage.wheel.id : "new"}
        wheel={wheelPage.wheel}
        wheels={wheelPage.wheels}
        backLabel={title}
        onClose={(id) => {
          setBack(id || "section");
          setWheelPage(null);
        }}
      />
    );
  }

  return (
    <div>
      <button type="button" data-back-to-play onClick={onBack} style={{ background: "none", border: "none", color: "#00C8FF", fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0, marginBottom: "14px" }}>
        ← Retour à BibaPlay
      </button>
      <PageTitle>{title}</PageTitle>
      <div style={{ maxWidth: "720px", marginTop: "22px" }}>
        <FortuneWheelThemesSection />
        <FortuneWheelsSection scrollTo={back} onOpenPage={(wheel, wheels) => setWheelPage({ wheel, wheels })} />
      </div>
    </div>
  );
}
