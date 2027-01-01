import React, { useState, useRef, useEffect } from "react";
import { WHEEL_TITLE_MAX, WHEEL_SLICE_MAX, WHEEL_SLICES_MIN, WHEEL_SLICES_MAX, WHEEL_NEW_SLICES, WHEEL_LANGUAGES, WHEEL_TRANSLATION_LANGUAGES, emptyTranslations, wheelTranslations, emptyTitleTranslations, wheelTitleTranslations, TEXT_SCALE_MIN, TEXT_SCALE_MAX, WHEEL_TEXT_SCALE_STEP, wheelTextScale, checkWheel, createPlayWheel, savePlayWheel, loadPlayWheelThemes } from "../data/playWheels.js";
import { PageTitle } from "./PageTitle.jsx";
import { WheelPreview, BORDER, INK, MUTED, GREEN, RED, BG, inputStyle, primaryButton, quietButton, iconButton } from "./fortuneWheelUi.jsx";

// La page d'une roulette (création et modification), ouverte depuis le bloc de la roulette (le crayon) ou depuis « + Nouvelle roulette », sur la page du jeu The Fortune Wheel (FortuneWheelGamePage).
// Même principe que la page d'une anecdote BibaFlash : « ← Retour » en haut, titre de la page, formulaire, « Enregistrer » et « Annuler ». Le titre (le thème) et les tranches
// (un champ par tranche, « × » pour en retirer une, « + » pour en ajouter ; de 2 à 24) se règlent ici, ainsi que la taille du texte des tranches (un curseur sous l'aperçu, de 50 à 100 %) ;
// l'aperçu de la roue se met à jour en tapant et en réglant la taille. L'état (Actif / Masqué), la place
// et la suppression restent sur le bloc de la liste.
// Les tranches forment une grille : une tranche par ligne, une colonne par langue (Français, Anglais (UK), Néerlandais, Allemand, Italien, Espagnol, Portugais, Anglais (US)) ; le français est la tranche
// que l'app lit, les sept autres colonnes sont les traductions, facultatives (préparation du multilingue). « × » retire la ligne entière, « + » en ajoute une pour toutes les langues.
// Le titre se traduit aussi : une case par langue, en liste à gauche de la roue (la roue et son curseur « Taille du texte » sont à droite) ; le français est le titre que l'app lit.
// Coller du texte sur plusieurs lignes (une colonne copiée d'un traducteur ou d'un tableur) dans une case de tranche remplit les cases du dessous, dans la même langue.
// Les cases du titre et des tranches en français montrent en grisé le nombre de caractères permis (le grisé s'efface à la première frappe) ; « Tranches (6) » dit le nombre de tranches, avec « Maximum 24 tranches » ;
// les sous-titres « Titre », « Thème », « Tranches » et « Taille du texte » portent un petit triangle vert fluo devant (SubTitleArrow).
// Le thème (sous le titre) range la roulette dans un onglet-pastille de l'app : un choix parmi les thèmes de la page du jeu, ou « Aucun » (la roulette va dans l'onglet « Autres »). Les thèmes se créent sur la page du jeu.
// `wheel` vide : une roulette neuve (WHEEL_NEW_SLICES tranches vides). `wheels` : les roulettes déjà là (la neuve se range en dernière place).
// Après « Enregistrer » ou « Créer », on RESTE sur la page (« Enregistré » s'affiche) ; une roulette qui vient d'être créée devient une roulette à modifier (titre de la page, « Enregistrer »).
// `backLabel` : le nom du jeu (la page du jeu est la page d'avant). `onClose(id)` : retour à la page du jeu (« ← Retour à <le jeu> » ou « Annuler »), avec l'identifiant de la roulette (vide si elle n'a jamais été créée) pour la remettre à l'écran.

const linkButton = { background: "none", border: "none", color: "#00C8FF", fontWeight: 700, fontSize: "12.5px", cursor: "pointer", padding: 0 };
const ghostButton = { background: "none", border: `2px solid ${BORDER}`, borderRadius: "8px", padding: "9px 16px", fontWeight: 700, fontSize: "13px", color: INK, cursor: "pointer" };
const bigPrimary = { ...primaryButton, padding: "10px 18px", fontSize: "13px" };
const labelStyle = { fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "6px", display: "block" };
const subTitleStyle = { fontSize: "13px", color: INK, fontWeight: 700, display: "flex", alignItems: "center", gap: "7px", boxSizing: "border-box", padding: "4px 10px 4px 8px", borderRadius: "6px", background: "rgba(57, 255, 102, 0.14)", textTransform: "uppercase", letterSpacing: "0.04em" }; // un sous-titre de la page : triangle vert devant, texte blanc en majuscules, surligné d'une bande vert fluo à 14 % sur toute la largeur (comme les titres de l'écran de dames de l'app)
const CHARS_HINT = `${WHEEL_TITLE_MAX} caractères max.`; // le grisé de la case du titre
const SLICE_HINT = `${WHEEL_SLICE_MAX} caractères max.`; // le grisé d'une case de tranche

// Le petit triangle vert fluo (pointe vers la droite) devant un sous-titre.
function SubTitleArrow() {
  return (
    <svg data-subtitle-arrow width="8" height="10" viewBox="0 0 8 10" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M1.2 1.2 L6.8 5 L1.2 8.8 Z" fill={GREEN} stroke={GREEN} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function FortuneWheelPage({ wheel: openedWheel, wheels, onClose, backLabel = "The Fortune Wheel" }) {
  const [wheel, setWheel] = useState(openedWheel); // la roulette telle qu'elle est enregistrée ; vide tant qu'une roulette neuve n'est pas créée
  const isNew = !wheel;
  const initialTitle = wheel ? wheel.title : "";
  const initialSlices = wheel ? wheel.slices : Array(WHEEL_NEW_SLICES).fill("");
  const [title, setTitle] = useState(initialTitle);
  const [slices, setSlices] = useState(initialSlices);
  const initialTranslations = wheel ? wheelTranslations(wheel) : emptyTranslations(WHEEL_NEW_SLICES);
  const [translations, setTranslations] = useState(initialTranslations); // { code: un texte par tranche } pour les sept langues autres que le français
  const initialTitleTranslations = wheel ? wheelTitleTranslations(wheel) : emptyTitleTranslations();
  const [titleTranslations, setTitleTranslations] = useState(initialTitleTranslations); // { code: le titre dans cette langue } pour les sept langues autres que le français
  const initialScale = wheel ? wheelTextScale(wheel) : TEXT_SCALE_MAX;
  const [scale, setScale] = useState(initialScale); // la taille du texte des tranches, en pourcentage
  const initialThemeId = wheel && wheel.theme_id ? wheel.theme_id : "";
  const [themeId, setThemeId] = useState(initialThemeId); // l'identifiant du thème ("" = aucun, onglet « Autres »)
  const [themes, setThemes] = useState(null); // les thèmes à proposer : [lignes] | null tant qu'ils ne sont pas lus
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const focusIndex = useRef(null);
  const inputRefs = useRef([]);

  const translationsChanged = WHEEL_TRANSLATION_LANGUAGES.some(({ code }) => translations[code].some((t, i) => t.trim() !== (initialTranslations[code][i] ?? "")));
  const translationsFilled = WHEEL_TRANSLATION_LANGUAGES.some(({ code }) => translations[code].some((t) => t.trim() !== ""));
  const titleTranslationsChanged = WHEEL_TRANSLATION_LANGUAGES.some(({ code }) => titleTranslations[code].trim() !== initialTitleTranslations[code]);
  const titleTranslationsFilled = WHEEL_TRANSLATION_LANGUAGES.some(({ code }) => titleTranslations[code].trim() !== "");
  const dirty = isNew || title.trim() !== initialTitle || scale !== initialScale || themeId !== initialThemeId || slices.length !== initialSlices.length || slices.some((s, i) => s.trim() !== initialSlices[i]) || translationsChanged || titleTranslationsChanged;

  useEffect(() => {
    let cancelled = false;
    loadPlayWheelThemes().then((r) => {
      if (!cancelled) setThemes(r.themes || []); // thèmes illisibles (table absente) : le choix ne propose que « Aucun »
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (focusIndex.current !== null && inputRefs.current[focusIndex.current]) {
      inputRefs.current[focusIndex.current].focus();
      focusIndex.current = null;
    }
  }, [slices.length]);

  // Quelque chose à perdre en quittant : une modification pas enregistrée, ou, pour une roulette neuve, du texte déjà tapé.
  const hasChanges = isNew ? title.trim() !== "" || scale !== TEXT_SCALE_MAX || themeId !== "" || slices.length !== WHEEL_NEW_SLICES || slices.some((s) => s.trim() !== "") || translationsFilled || titleTranslationsFilled : dirty;
  const close = () => {
    if (saving) return;
    if (hasChanges && !confirm("Des modifications n'ont pas été enregistrées. Fermer quand même ?")) return;
    onClose(wheel ? wheel.id : null);
  };
  const save = async () => {
    if (saving || !dirty) return;
    const checked = checkWheel({ title, slices, textScale: scale, translations, titleTranslations, themeId: themeId || null });
    if (checked.error) {
      setProblem(checked.error);
      return;
    }
    setProblem(null);
    setJustSaved(false);
    setSaving(true);
    const result = isNew ? await createPlayWheel(wheels, checked) : await savePlayWheel(wheel.id, { ...checked, i18nColumn: "slices_i18n" in wheel, titleI18nColumn: "title_i18n" in wheel, themeColumn: "theme_id" in wheel });
    setSaving(false);
    if (result.error) {
      setProblem(isNew ? `Impossible de créer la roulette : ${result.error}` : `Impossible d'enregistrer la roulette : ${result.error}`);
      return;
    }
    // On reste sur la page : les champs reprennent le texte enregistré (nettoyé de ses espaces) et la roulette est désormais une roulette à modifier.
    setWheel(result.wheel);
    setTitle(result.wheel.title);
    setSlices(result.wheel.slices);
    setTranslations(wheelTranslations(result.wheel));
    setTitleTranslations(wheelTitleTranslations(result.wheel));
    setScale(wheelTextScale(result.wheel));
    setThemeId(result.wheel.theme_id || "");
    setJustSaved(true);
  };
  const keys = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") close();
  };
  const setSlice = (i, value) => {
    setSlices((prev) => prev.map((s, idx) => (idx === i ? value : s)));
    setProblem(null);
    setJustSaved(false);
  };
  const addSlice = () => {
    if (slices.length >= WHEEL_SLICES_MAX) return;
    focusIndex.current = slices.length;
    setSlices((prev) => [...prev, ""]);
    setTranslations((prev) => Object.fromEntries(Object.entries(prev).map(([code, list]) => [code, [...list, ""]])));
    setProblem(null);
    setJustSaved(false);
  };
  const setTitleTranslation = (code, value) => {
    setTitleTranslations((prev) => ({ ...prev, [code]: value }));
    setProblem(null);
    setJustSaved(false);
  };
  // Coller du texte sur plusieurs lignes dans une case de tranche (une colonne copiée d'un traducteur ou d'un tableur) : chaque ligne va dans la case du dessous, dans la même langue, à partir de la case collée.
  // Les lignes en trop (plus bas que la dernière ligne de la grille) ne sont pas collées, celles de plus de 30 caractères sont raccourcies : un message le dit. Une seule ligne : collage normal.
  const pasteColumn = (code, i, e) => {
    const raw = e.clipboardData ? e.clipboardData.getData("text") : "";
    const lines = raw.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
    if (lines.length < 2) return;
    e.preventDefault();
    const room = slices.length - i;
    let shortened = 0;
    const texts = lines.slice(0, room).map((l) => {
      const t = l.replace(/\t/g, " ").trim();
      if (t.length <= WHEEL_SLICE_MAX) return t;
      shortened++;
      return t.slice(0, WHEEL_SLICE_MAX).trim();
    });
    const fill = (list) => list.map((t, idx) => (idx >= i && idx < i + texts.length ? texts[idx - i] : t));
    if (code === "fr") setSlices(fill);
    else setTranslations((prev) => ({ ...prev, [code]: fill(prev[code]) }));
    const extra = lines.length - texts.length;
    const notes = [];
    if (extra > 0) notes.push(`${extra} ${extra > 1 ? "lignes en trop n'ont pas été collées" : "ligne en trop n'a pas été collée"} (la grille a ${slices.length} lignes).`);
    if (shortened > 0) notes.push(`${shortened} ${shortened > 1 ? "lignes ont été raccourcies" : "ligne a été raccourcie"} à ${WHEEL_SLICE_MAX} caractères.`);
    setProblem(notes.length ? notes.join(" ") : null);
    setJustSaved(false);
  };
  const setTranslation = (code, i, value) => {
    setTranslations((prev) => ({ ...prev, [code]: prev[code].map((t, idx) => (idx === i ? value : t)) }));
    setProblem(null);
    setJustSaved(false);
  };
  const removeSlice = (i) => {
    if (slices.length <= WHEEL_SLICES_MIN) return;
    // La croix retire la ligne entière : si des traductions y sont déjà tapées, on demande avant de les perdre.
    if (WHEEL_TRANSLATION_LANGUAGES.some(({ code }) => translations[code][i].trim() !== "") && !confirm("Retirer cette tranche et ses traductions ?")) return;
    setSlices((prev) => prev.filter((_, idx) => idx !== i));
    setTranslations((prev) => Object.fromEntries(Object.entries(prev).map(([code, list]) => [code, list.filter((_, idx) => idx !== i)])));
    setProblem(null);
    setJustSaved(false);
  };

  // La largeur d'une colonne de langue, en caractères : celle de son texte le plus long (au moins le nom de la langue) ; en français, tant qu'une case est vide, assez pour le grisé en entier.
  const columnChars = Object.fromEntries(
    WHEEL_LANGUAGES.map((lang) => {
      const texts = lang.code === "fr" ? slices : translations[lang.code];
      const longest = texts.reduce((m, t) => Math.max(m, t.length), 0);
      const floor = lang.code === "fr" && texts.some((t) => t.length === 0) ? SLICE_HINT.length : 6;
      return [lang.code, Math.max(longest, floor, lang.label.length - 2) + 1];
    }),
  );

  // La largeur des huit cases du titre (les mêmes partout), en caractères : celle du titre le plus long ; tant que le titre français est vide, assez pour le grisé en entier.
  const titleChars = Math.max(12, title.length === 0 ? CHARS_HINT.length : 0, title.length, ...WHEEL_TRANSLATION_LANGUAGES.map(({ code }) => titleTranslations[code].length)) + 4;

  return (
    <div data-fortune-page={isNew ? "new" : wheel.id}>
      <style>{`[data-fortune-page] input::placeholder { color: ${MUTED}; opacity: 0.75; }`}</style>
      <button type="button" onClick={close} style={{ ...linkButton, marginBottom: "14px" }}>
        ← Retour à {backLabel}
      </button>
      <PageTitle>{isNew ? "Nouvelle roulette" : "Éditer la roulette"}</PageTitle>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "32px 48px", marginTop: "22px", alignItems: "flex-start" }}>
        <div style={{ flex: "0 1 auto", minWidth: 0 }}>
          <label style={{ ...subTitleStyle, marginBottom: "8px" }} htmlFor="fortune-wheel-title">
            <SubTitleArrow />
            Titre
          </label>
          <div data-title-grid style={{ display: "grid", gridTemplateColumns: `auto ${WHEEL_TITLE_MAX + 4}ch`, gap: "6px 12px", alignItems: "center", justifyContent: "start", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px" }}>
            {WHEEL_LANGUAGES.map((lang) => {
              const isFrench = lang.code === "fr";
              const value = isFrench ? title : titleTranslations[lang.code];
              return (
                <React.Fragment key={lang.code}>
                  <span data-lang-label={lang.code} style={{ fontSize: "12px", fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>
                    {lang.label}
                  </span>
                  <input
                    id={isFrench ? "fortune-wheel-title" : undefined}
                    data-title-field={lang.code}
                    value={value}
                    autoFocus={isFrench && isNew}
                    onChange={(e) => (isFrench ? (setTitle(e.target.value), setProblem(null), setJustSaved(false)) : setTitleTranslation(lang.code, e.target.value))}
                    onKeyDown={keys}
                    maxLength={WHEEL_TITLE_MAX}
                    placeholder={isFrench ? CHARS_HINT : undefined}
                    aria-label={isFrench ? "Titre de la roulette" : `Titre de la roulette (${lang.label})`}
                    style={{ ...inputStyle, width: `${titleChars}ch`, maxWidth: "100%", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", padding: "6px 10px" }}
                  />
                </React.Fragment>
              );
            })}
          </div>
          <label style={{ ...subTitleStyle, margin: "22px 0 8px" }} htmlFor="fortune-wheel-theme">
            <SubTitleArrow />
            Thème
          </label>
          <select
            id="fortune-wheel-theme"
            data-theme-select
            value={themeId}
            disabled={themes === null}
            onChange={(e) => {
              setThemeId(e.target.value);
              setProblem(null);
              setJustSaved(false);
            }}
            onKeyDown={(e) => e.key === "Escape" && close()}
            style={{ ...inputStyle, fontSize: "13px", padding: "6px 9px", maxWidth: "100%", cursor: "pointer" }}
          >
            <option value="">Aucun (onglet « Autres »)</option>
            {(themes || []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            {themeId && themes && !themes.some((t) => t.id === themeId) && <option value={themeId}>Thème introuvable</option>}
          </select>
        </div>
        <div style={{ paddingTop: "12px", width: "260px", flexShrink: 0 }}>
          <WheelPreview slices={slices} size={260} textScale={scale} />
          <div style={{ marginTop: "22px" }}>
            <label htmlFor="fortune-wheel-scale" style={{ ...subTitleStyle, marginBottom: "8px" }}>
              <SubTitleArrow />
              Taille du texte
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <input
                id="fortune-wheel-scale"
                type="range"
                min={TEXT_SCALE_MIN}
                max={TEXT_SCALE_MAX}
                step={WHEEL_TEXT_SCALE_STEP}
                value={scale}
                onChange={(e) => {
                  setScale(Number(e.target.value));
                  setProblem(null);
                  setJustSaved(false);
                }}
                onKeyDown={(e) => e.key === "Escape" && close()}
                aria-label="Taille du texte"
                style={{ flex: 1, minWidth: 0, accentColor: GREEN, cursor: "pointer" }}
              />
              <span data-text-scale style={{ fontSize: "12.5px", color: INK, fontWeight: 700, width: "40px", textAlign: "right", flexShrink: 0 }}>
                {scale} %
              </span>
            </div>
          </div>
        </div>

      </div>

      <p style={{ ...subTitleStyle, margin: "26px 0 8px" }}>
        <SubTitleArrow />
        <span>
          Tranches (<span data-slice-count>{slices.length}</span>)
        </span>
        <span data-slice-max style={{ fontSize: "12px", color: MUTED, fontWeight: 400, textTransform: "none", letterSpacing: "normal" }}>
          Maximum {WHEEL_SLICES_MAX} tranches
        </span>
      </p>
      <div data-slice-grid style={{ overflowX: "auto", paddingBottom: "6px" }}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${WHEEL_LANGUAGES.length}, auto) auto`, gap: "6px 8px", alignItems: "center", justifyContent: "start" }}>
          {WHEEL_LANGUAGES.map((lang) => (
            <div key={lang.code} data-lang-header={lang.code} style={{ fontSize: "12px", fontWeight: 700, color: INK, whiteSpace: "nowrap", padding: "0 2px 2px" }}>
              {lang.label}
            </div>
          ))}
          <div />
          {slices.map((text, i) => (
            <React.Fragment key={i}>
              {WHEEL_LANGUAGES.map((lang) => {
                const isFrench = lang.code === "fr";
                const value = isFrench ? text : translations[lang.code][i];
                return (
                  <span key={lang.code} data-slice-field={isFrench ? i : undefined} data-cell={`${i}-${lang.code}`} style={{ display: "flex", alignItems: "center", background: BG, border: `2px solid ${BORDER}`, borderRadius: "8px" }}>
                    <input
                      ref={
                        isFrench
                          ? (el) => {
                              inputRefs.current[i] = el;
                            }
                          : undefined
                      }
                      value={value}
                      onChange={(e) => (isFrench ? setSlice(i, e.target.value) : setTranslation(lang.code, i, e.target.value))}
                      onKeyDown={keys}
                      onPaste={(e) => pasteColumn(lang.code, i, e)}
                      maxLength={WHEEL_SLICE_MAX}
                      placeholder={isFrench ? SLICE_HINT : undefined}
                      aria-label={`Tranche ${i + 1} (${lang.label})`}
                      style={{ border: "none", outline: "none", background: "transparent", color: INK, fontSize: "13px", padding: "6px 9px", flex: 1, minWidth: 0, width: `${columnChars[lang.code]}ch` }}
                    />
                  </span>
                );
              })}
              <button
                type="button"
                onClick={() => removeSlice(i)}
                disabled={slices.length <= WHEEL_SLICES_MIN}
                aria-label={`Retirer la tranche ${i + 1}`}
                title="Retirer la tranche"
                style={{ ...iconButton, fontSize: "15px", padding: "2px 5px", opacity: slices.length <= WHEEL_SLICES_MIN ? 0.3 : 1, cursor: slices.length <= WHEEL_SLICES_MIN ? "default" : "pointer" }}
              >
                ×
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={addSlice}
        disabled={slices.length >= WHEEL_SLICES_MAX}
        aria-label="Ajouter une tranche"
        title="Ajouter une tranche"
        style={{ ...quietButton, borderRadius: "50%", width: "30px", height: "30px", padding: 0, fontSize: "17px", lineHeight: 1, marginTop: "8px", opacity: slices.length >= WHEEL_SLICES_MAX ? 0.3 : 1, cursor: slices.length >= WHEEL_SLICES_MAX ? "default" : "pointer" }}
      >
        +
      </button>

      {problem && (
        <p role="alert" style={{ fontSize: "12.5px", color: RED, margin: "16px 0 0" }}>
          {problem}
        </p>
      )}

      <div style={{ display: "flex", gap: "10px", alignItems: "center", marginTop: "22px" }}>
        <button type="button" onClick={save} disabled={saving || !dirty} style={{ ...bigPrimary, opacity: saving || !dirty ? 0.5 : 1, cursor: saving ? "wait" : dirty ? "pointer" : "default" }}>
          {saving ? "Enregistrement..." : isNew ? "Créer" : "Enregistrer"}
        </button>
        <button type="button" onClick={close} disabled={saving} style={ghostButton}>
          Annuler
        </button>
        {justSaved && (
          <span role="status" style={{ fontSize: "12.5px", color: GREEN, fontWeight: 700 }}>
            Enregistré
          </span>
        )}
      </div>
    </div>
  );
}
