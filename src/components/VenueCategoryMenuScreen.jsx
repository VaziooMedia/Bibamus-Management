// ============================================================
// Éditeur de la carte d'un établissement (Gestion → Lieux → Carte).
// Deux colonnes dans un grand panneau : la base produits à gauche
// (recherche toujours visible, clavier d'abord), la carte du lieu à
// droite. Les catégories sont des pastilles en haut : on passe de
// l'une à l'autre sans fermer le panneau. Les modifications sont
// enregistrées automatiquement (pas de bouton « Enregistrer »).
// ============================================================
import React, { useState, useRef, useEffect, useMemo, useCallback, memo } from "react";
import { COLORS, MENU_CATEGORIES, SERVING_MODE_LABELS, BEER_TYPES } from "../constants.js";
import { updatePublicVenue, uploadVenueMenuPdf, loadBreweryNames, MENU_PDF_MAX_MB, MENU_PDF_MAX_BYTES } from "../data/sharedDirectories.js";
import { ProductAppLines } from "./DrinkDisplay.jsx";
import { NavIcon } from "./icons.jsx";
import { BEER_CIDER_SUBTYPES, WINE_SUBTYPES, SPIRIT_SUBTYPES, SOFT_SUBTYPES, HOT_SUBTYPES, COCKTAIL_SUBTYPES, SNACK_SUBTYPES } from "./DrinkDetailPanel.jsx";
import { resolveMenuItem, nextId, normalizeForSearch } from "../utils.js";
import { VenueMenuCopyDialog } from "./VenueMenuCopyDialog.jsx";
import { isGhostEntry, entryCategoryOf, normalizeVolumes, producerLabelOf } from "./venueMenuHelpers.js";
import { startRowHold } from "./rowDrag.js";

// Réexporté : la fiche du lieu s'en sert pour compter les produits par catégorie.
export { entryCategoryOf };

// Prix lisible de la première ligne de volume d'une entrée sans fiche (« 2,70 € »), vide s'il n'y en a pas.
function formatGhostPrice(raw) {
  const price = normalizeVolumes(raw)[0]?.price;
  return typeof price === "number" && price > 0 ? `${price.toFixed(2).replace(".", ",")} €` : "";
}

// Nom affiché d'une sous-catégorie (« Bière », « Whisky »…), d'après les listes de la fiche produit.
const SUBTYPE_FR = Object.fromEntries([...BEER_CIDER_SUBTYPES, ...WINE_SUBTYPES, ...SPIRIT_SUBTYPES, ...SOFT_SUBTYPES, ...HOT_SUBTYPES, ...COCKTAIL_SUBTYPES, ...SNACK_SUBTYPES].map((x) => [x.code, x.fr]));

const EMPTY_ARRAY = [];
const EMPTY_SET = new Set();
const PRICE_TO_ADAPT_COLOR = "#FF2FD0"; // prix repris de la fiche à l'ajout, à adapter au lieu : le cadre disparaît dès que le prix est modifié
const SAVE_DELAY_MS = 1500;
const CHUNK = 60;
const collator = new Intl.Collator();

const fmtPrice = (n) => (typeof n === "number" && n > 0 ? n.toFixed(2).replace(".", ",") : "");
const parsePrice = (txt) => {
  const n = parseFloat(String(txt).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const positiveOrNull = (v) => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

// Champ de prix : simple texte précédé de €, sélectionné au clic, virgule ou point, mis en forme (3,50) en le quittant.
// Entrée = « j'ai fini » (le parent renvoie alors sur la recherche) ; flèches haut/bas = ± 0,10.
function PriceInput({ value, volumeId, toAdapt, onChange, onEnter }) {
  const [txt, setTxt] = useState(() => fmtPrice(value));
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setTxt(fmtPrice(value));
  }, [value]);
  const frame = toAdapt ? PRICE_TO_ADAPT_COLOR : "#28405C";
  return (
    <div
      title={toAdapt ? "Prix repris de la fiche : à adapter à ce lieu" : undefined}
      style={{ display: "flex", alignItems: "stretch", border: `2px solid ${frame}`, borderRadius: "6px", overflow: "hidden", flexShrink: 0, boxShadow: toAdapt ? `0 0 7px ${PRICE_TO_ADAPT_COLOR}99` : "none" }}
    >
      <span style={{ fontSize: "11.5px", color: "#8792A6", padding: "0 6px", display: "flex", alignItems: "center", background: "#0D1B2A" }}>€</span>
      <input
        type="text"
        inputMode="decimal"
        data-price={volumeId}
        aria-label="Prix"
        value={txt}
        onFocus={(e) => {
          focusedRef.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focusedRef.current = false;
          setTxt(fmtPrice(parsePrice(txt)));
        }}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^0-9.,]/g, "");
          setTxt(raw);
          onChange(parsePrice(raw));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onEnter?.();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const next = Math.max(0, Math.round((parsePrice(txt) + (e.key === "ArrowUp" ? 0.1 : -0.1)) * 100) / 100);
            setTxt(fmtPrice(next));
            onChange(next);
          }
        }}
        style={{ width: "50px", padding: "5px 6px", border: "none", borderLeft: `2px solid ${frame}`, fontSize: "12.5px", textAlign: "right", fontFamily: "'Urbanist', sans-serif", background: "#16273D", color: "#F2F2E8" }}
      />
    </div>
  );
}

// Volume en texte libre (en cl) : on écrit « 33 », « 27,5 », « 150 », ou avec l'unité (« 33 cl », « 33 cl. », « 1,5 l » = 150 cl, « 330 ml » = 33 cl). Vide = pas de volume.
// Renvoie un nombre de cl (supérieur à 0), null pour un champ vide, ou undefined quand le texte n'est pas un volume lisible.
const parseVolume = (txt) => {
  const t = String(txt).trim().toLowerCase().replace(/\s+/g, " ");
  if (t === "") return null;
  const m = t.match(/^(\d+(?:[.,]\d+)?)(?: ?(cl|l|ml)\.?)?$/);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(",", "."));
  const cl = m[2] === "l" ? n * 100 : m[2] === "ml" ? n / 10 : n;
  const rounded = Math.round(cl * 100) / 100;
  return rounded > 0 && rounded <= 100000 ? rounded : undefined;
};
const fmtVolume = (cl) => (typeof cl === "number" && cl > 0 ? String(cl).replace(".", ",") : "");

// Champ de volume : texte libre suivi de « cl », sélectionné au clic, mis en forme en le quittant. Entrée = passe au prix de la même ligne.
function VolumeInput({ value, volumeId, onChange, onEnter }) {
  const [txt, setTxt] = useState(() => fmtVolume(value));
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setTxt(fmtVolume(value));
  }, [value]);
  return (
    <div style={{ display: "flex", alignItems: "stretch", border: "2px solid #28405C", borderRadius: "6px", overflow: "hidden", flexShrink: 0 }}>
      <input
        type="text"
        inputMode="decimal"
        data-volume={volumeId}
        aria-label="Volume"
        value={txt}
        onFocus={(e) => {
          focusedRef.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focusedRef.current = false;
          const parsed = parseVolume(txt);
          setTxt(fmtVolume(parsed === undefined ? value : parsed));
        }}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^0-9.,a-zA-Z ]/g, "");
          setTxt(raw);
          const parsed = parseVolume(raw);
          if (parsed !== undefined) onChange(parsed);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onEnter?.(e.currentTarget);
          }
        }}
        style={{ width: "46px", padding: "5px 6px", border: "none", fontSize: "12.5px", textAlign: "right", fontFamily: "'Urbanist', sans-serif", background: "#16273D", color: "#F2F2E8" }}
      />
      <span style={{ fontSize: "11.5px", color: "#8792A6", padding: "0 6px", display: "flex", alignItems: "center", background: "#0D1B2A" }}>cl.</span>
    </div>
  );
}

const selectStyle = { padding: "5px 6px", borderRadius: "6px", border: "2px solid #28405C", fontSize: "12px", background: "#0D1B2A", color: "#F2F2E8" };
// Rond pointillé « + » (ajout d'un volume) : un bouton de la taille d'un rond, calé sous les croix de suppression des volumes.
const addCircleStyle = {
  appearance: "none",
  WebkitAppearance: "none",
  width: "20px",
  height: "20px",
  padding: 0,
  borderRadius: "50%",
  border: "2px dashed #8792A6",
  background: "transparent",
  color: "#8792A6",
  fontSize: "14px",
  fontWeight: 700,
  lineHeight: 1,
  textAlign: "center",
  textAlignLast: "center",
  cursor: "pointer",
};
// Bande des boutons (▲ ▼ × et repli) à droite de chaque bloc de la carte : une couleur différente et une fine barre la séparent du contenu.
const STRIP_BG = "#0F1C2E";
const iconBtn = { background: "none", border: "none", color: "#8792A6", fontSize: "11px", cursor: "pointer", padding: "2px 4px", lineHeight: 1 };

// Boutons d'action de la colonne « Carte du lieu » (copier une carte, PDF de la carte).
const actionBtn = { display: "inline-flex", alignItems: "center", background: "#16273D", border: "2px solid #28405C", borderRadius: "8px", padding: "6px 12px", fontSize: "12px", fontWeight: 600, color: "#F2F2E8", cursor: "pointer", whiteSpace: "nowrap", textDecoration: "none", lineHeight: 1.3 };
// Bouton de repli : un rond vert fluo avec la flèche ▾ (déplié) ou ▸ (replié), les mêmes signes que les sections de la fiche du lieu.
const foldCircle = (size) => ({ width: `${size}px`, height: `${size}px`, flexShrink: 0, background: "#39FF66", color: "#0D1B2A", border: "none", borderRadius: "50%", fontSize: `${Math.round(size * 0.62)}px`, fontWeight: 800, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, lineHeight: 1 });
const pdfIconBtn = (color) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "28px", height: "28px", background: "none", border: "none", padding: 0, cursor: "pointer", color });

const clLabel = (cl) => `${String(cl).replace(".", ",")} cl.`;

// Rond de profil du produit, comme dans l'app (EntityAvatar) : la photo de la fiche, sinon son emoji, sinon la petite bouteille verte sur fond gris-bleu.
// Si la photo ne se charge pas, on retombe sur la bouteille. Chargement différé (liste de plusieurs centaines de lignes).
const ROUND_PX = 40;
const ProductRound = memo(function ProductRound({ photoUrl, emoji }) {
  const [failed, setFailed] = useState(false);
  const showPhoto = !!photoUrl && !failed;
  return (
    <span
      style={{ width: `${ROUND_PX}px`, height: `${ROUND_PX}px`, borderRadius: "50%", background: COLORS.paperAlt, border: `2px solid ${COLORS.paperAlt}`, boxSizing: "border-box", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: "17px" }}
    >
      {showPhoto ? (
        <img src={photoUrl} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : emoji ? (
        emoji
      ) : (
        <NavIcon name="bottle" size={23} color={COLORS.amber} />
      )}
    </span>
  );
});

// Ligne d'un produit de la carte : volumes (cl + prix) toujours visibles sur la ligne, pas de dépliage.
const CarteRow = memo(function CarteRow({ raw, master, producers, isFirst, isLast, canMove, adaptSet, flash, folded, H }) {
  const resolved = useMemo(() => resolveMenuItem(raw, master ? [master] : EMPTY_ARRAY), [raw, master]);
  const isBeer = BEER_TYPES.includes(resolved.type);
  // Le produit tel qu'il s'affiche : la sous-catégorie vient de la fiche de la base produits.
  const shownDrink = useMemo(() => ({ ...resolved, beverageSubtype: master?.beverageSubtype }), [resolved, master]);
  const volumes = normalizeVolumes(raw);
  // Type de service tel qu'on l'écrit : le choix fait, sinon un trait « - » pour une bière (obligatoire à renseigner), rien pour les autres catégories.
  const defaultVolumeId = (volumes.find((v) => v.isDefault) || volumes[0])?.id;
  const serviceLabel = raw.servingMode && SERVING_MODE_LABELS[raw.servingMode] ? SERVING_MODE_LABELS[raw.servingMode] : isBeer ? "-" : "";

  if (isGhostEntry(raw, resolved)) {
    return (
      <div data-entry={raw.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", background: "#16273D", border: "2px solid #28405C", borderRadius: "8px", padding: "10px 12px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#F2F2E8" }}>Produit supprimé — fiche introuvable</div>
          <div style={{ fontSize: "11px", color: "#8792A6", marginTop: "3px", overflowWrap: "anywhere" }}>
            {formatGhostPrice(raw)}
            {formatGhostPrice(raw) ? " · " : ""}
            {raw.sourceDrinkId}
          </div>
        </div>
        <button
          onClick={() => H.remove(raw.id)}
          style={{ flexShrink: 0, background: "none", border: "2px solid #FF3B4E", borderRadius: "6px", padding: "5px 10px", color: "#FF3B4E", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
        >
          Retirer
        </button>
      </div>
    );
  }

  return (
    <div
      data-entry={raw.id}
      // Maintenir le clic (ou le doigt) sur le bloc, puis glisser : réordonne les produits de la catégorie. Sans effet sur les champs, menus et boutons.
      onPointerDown={canMove && !(isFirst && isLast) ? (e) => H.rowDown(e, raw.id) : undefined}
      onDragStart={(e) => e.preventDefault()}
      style={{ background: "#16273D", border: `2px solid ${flash ? "#39FF66" : "#28405C"}`, borderRadius: "8px", padding: 0, display: "flex", alignItems: "stretch", transition: "border-color 0.6s", cursor: canMove && !(isFirst && isLast) ? "grab" : undefined }}
    >
      {/* Colonne du contenu (infos, résumé ou service et volumes) ; les boutons sont dans la bande de droite, de la hauteur du bloc. */}
      <div style={{ flex: 1, minWidth: 0, padding: "8px 10px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: "10px" }}>
          <ProductRound photoUrl={master?.mainPhotoUrl} emoji={master?.avatarEmoji} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <ProductAppLines drink={shownDrink} subtypeLabel={SUBTYPE_FR[shownDrink.beverageSubtype]} producerLabel={master ? producerLabelOf(master, producers) : shownDrink.brewery || ""} />
          </div>
        </div>
        {/* Bloc replié : le type de service puis les volumes et les prix en deux colonnes alignées (volumes à gauche, prix à droite) remplacent le menu de service et les
            champs. Un prix repris de la fiche et pas encore adapté garde la couleur de son cadre. */}
        {folded && (
          <div data-fold-summary style={{ alignSelf: "center", flexShrink: 0, marginRight: "16px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "3px", fontSize: "11.5px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
            {serviceLabel && (
              <span data-fold-service style={{ color: raw.servingMode ? "#F2F2E8" : "#8792A6", fontWeight: 600 }}>
                {serviceLabel}
              </span>
            )}
            {/* Quatre colonnes : petit point vert du volume par défaut (seulement s'il y a plusieurs volumes), volumes, fine barre verticale, prix (le « € » en plus petit). */}
            <div style={{ display: "grid", gridTemplateColumns: "auto auto 17px auto", columnGap: 0, rowGap: "2px" }}>
              <span data-fold-bar aria-hidden="true" style={{ gridColumn: 3, gridRow: `1 / span ${Math.max(1, volumes.length)}`, justifySelf: "center", width: "1px", background: "#28405C" }} />
              {volumes.map((v, i) => {
                const adapt = adaptSet.has(v.id);
                // Même règle que le choix du volume par défaut : le marqué, sinon le premier ; le point n'apparaît que s'il y a plusieurs volumes.
                const isDef = volumes.length > 1 && v.id === defaultVolumeId;
                return (
                  <React.Fragment key={v.id}>
                    {isDef && <span data-fold-dot title="Volume par défaut" style={{ gridColumn: 1, gridRow: i + 1, alignSelf: "center", width: "6px", height: "6px", marginRight: "5px", borderRadius: "50%", background: "#39FF66" }} />}
                    <span data-fold-vol style={{ gridColumn: 2, gridRow: i + 1, color: adapt ? PRICE_TO_ADAPT_COLOR : "#8792A6", textAlign: "left" }}>
                      {v.cl == null ? "—" : clLabel(v.cl)}
                    </span>
                    <span data-fold-price style={{ gridColumn: 4, gridRow: i + 1, color: adapt ? PRICE_TO_ADAPT_COLOR : "#F2F2E8", textAlign: "right" }}>
                      {fmtPrice(v.price) || "—"} <span data-fold-euro style={{ fontSize: "9px" }}>€</span>
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {/* Le type de service au-dessus du premier volume : un menu pour les bières & cidres, un simple texte (non modifiable ici) pour les autres catégories. */}
      {/* Une barre fine sous le producteur sépare l'en-tête du produit de ses réglages (service, volumes et prix). */}
      {!folded && <div data-carte-sep style={{ borderTop: "1px solid #28405C", marginTop: "8px" }} />}
      {folded ? null : isBeer ? (
        <div style={{ marginTop: "8px" }}>
          <select tabIndex={-1} aria-label="Type de service" value={raw.servingMode || ""} onChange={(e) => H.servingMode(raw.id, e.target.value)} style={selectStyle}>
            {/* Un trait « - » s'affiche tant qu'aucun service n'est choisi, mais n'est plus un choix de la liste. */}
            <option value="" disabled hidden>
              -
            </option>
            {Object.entries(SERVING_MODE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        raw.servingMode && <div style={{ marginTop: "6px", fontSize: "11.5px", color: "#8792A6" }}>{SERVING_MODE_LABELS[raw.servingMode]}</div>
      )}
      {/* Un volume par ligne, les uns sous les autres, en colonnes alignées (point, volume, prix, croix) ; le rond pointillé « + » est sous la croix du dernier volume
          (dans la même colonne) : il ajoute un volume. */}
      {!folded && (
      <div style={{ display: "grid", gridTemplateColumns: volumes.length > 1 ? "auto auto auto auto" : "auto auto auto", justifyContent: "start", alignItems: "center", gap: "6px 4px", marginTop: "8px" }}>
        {volumes.map((v) => (
          <React.Fragment key={v.id}>
            {volumes.length > 1 && (
              <button
                tabIndex={-1}
                onClick={() => H.setDefault(raw.id, v.id)}
                title={v.isDefault ? "Volume par défaut" : "Définir comme volume par défaut"}
                style={{ width: "14px", height: "14px", flexShrink: 0, borderRadius: "50%", border: `2px solid ${v.isDefault ? "#39FF66" : "#28405C"}`, background: v.isDefault ? "#39FF66" : "transparent", padding: 0, cursor: "pointer" }}
              />
            )}
            <VolumeInput
              value={v.cl}
              volumeId={v.id}
              onChange={(cl) => H.volumeField(raw.id, v.id, { cl })}
              onEnter={(el) => {
                const price = el.closest("[data-entry]")?.querySelector(`[data-price="${v.id}"]`);
                if (price) price.focus();
              }}
            />
            <PriceInput value={v.price} volumeId={v.id} toAdapt={adaptSet.has(v.id)} onChange={(price) => H.volumeField(raw.id, v.id, { price })} onEnter={H.priceEnter} />
            {volumes.length > 1 && (
              <button tabIndex={-1} onClick={() => H.removeVolume(raw.id, v.id)} title="Retirer ce volume" aria-label="Retirer ce volume" style={{ ...iconBtn, color: "#FF3B4E", fontSize: "14px", padding: "0 2px", justifySelf: "center" }}>
                ×
              </button>
            )}
          </React.Fragment>
        ))}
        {/* Rond pointillé « + » : ajoute une ligne de volume vide et place le curseur dans son volume. */}
        <button
          tabIndex={-1}
          title="Ajouter un volume"
          aria-label="Ajouter un volume"
          onClick={() => H.addVolume(raw.id)}
          style={{ ...addCircleStyle, gridRow: volumes.length + 1, gridColumn: volumes.length > 1 ? 4 : 3, justifySelf: "center" }}
        >
          +
        </button>
      </div>
      )}
      </div>
      <div data-carte-controls style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: "5px", padding: "8px 8px", background: STRIP_BG, borderLeft: "1px solid #28405C", borderRadius: "0 6px 6px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0px" }}>
          {canMove && (
            <>
              <button tabIndex={-1} onClick={() => H.move(raw.id, "up")} disabled={isFirst} title="Monter" style={{ ...iconBtn, opacity: isFirst ? 0.3 : 1, cursor: isFirst ? "default" : "pointer" }}>
                ▲
              </button>
              <button tabIndex={-1} onClick={() => H.move(raw.id, "down")} disabled={isLast} title="Descendre" style={{ ...iconBtn, opacity: isLast ? 0.3 : 1, cursor: isLast ? "default" : "pointer" }}>
                ▼
              </button>
            </>
          )}
          <button
            tabIndex={-1}
            onClick={() => {
              if (window.confirm(`Retirer « ${resolved.name} » de la carte ?`)) H.remove(raw.id);
            }}
            title="Retirer de la carte"
            aria-label={`Retirer ${resolved.name} de la carte`}
            style={{ ...iconBtn, color: "#FF3B4E", fontSize: "15px", padding: "0 4px" }}
          >
            ×
          </button>
        </div>
        {/* Sous les boutons de tri et de suppression : replie / déplie ce bloc. */}
        <button tabIndex={-1} onClick={() => H.toggleFold(raw.id)} aria-expanded={!folded} aria-label={`${folded ? "Déplier" : "Replier"} ${resolved.name}`} title={folded ? "Déplier" : "Replier"} style={foldCircle(24)}>
          {folded ? "▸" : "▾"}
        </button>
        </div>
    </div>
  );
});

// Ligne de la base produits (colonne de gauche).
const DirectoryRow = memo(function DirectoryRow({ d, producers, count, active, onAdd }) {
  return (
    <div data-dir={d.id} style={{ display: "flex", alignItems: "center", gap: "8px", background: "#16273D", border: `2px solid ${active ? "#39FF66" : "#28405C"}`, borderRadius: "8px", padding: "8px 10px" }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: "10px" }}>
        <ProductRound photoUrl={d.mainPhotoUrl} emoji={d.avatarEmoji} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <ProductAppLines drink={d} subtypeLabel={SUBTYPE_FR[d.beverageSubtype]} producerLabel={producerLabelOf(d, producers)} />
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
        {count > 0 && (
          <span style={{ fontSize: "10.5px", color: "#8792A6" }}>
            <span style={{ color: "#39FF66" }}>✓</span> {count > 1 ? `${count}× ` : ""}sur la carte
          </span>
        )}
        <button
          onClick={() => onAdd(d)}
          title={`Ajouter ${d.name}`}
          aria-label={`Ajouter ${d.name}`}
          style={{ width: "24px", height: "24px", flexShrink: 0, background: "#39FF66", color: "#0D1B2A", border: "none", borderRadius: "6px", fontSize: "14px", fontWeight: 800, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, lineHeight: 1 }}
        >
          +
        </button>
      </div>
    </div>
  );
});

function ColumnTitle({ children, count }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 700, color: "#F2F2E8" }}>
      <span style={{ width: "4px", height: "14px", background: "#39FF66", borderRadius: "2px", display: "inline-block" }} />
      <span>{children}</span>
      {count != null && <span style={{ color: "#8792A6", fontWeight: 600 }}>({count})</span>}
    </div>
  );
}

function SaveStatus({ status, error, onRetry }) {
  if (status === "error") {
    return (
      <span style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#FF3B4E", minWidth: 0 }}>
        <span title={error} style={{ maxWidth: "300px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Échec : {error}
        </span>
        <button onClick={onRetry} style={{ flexShrink: 0, background: "none", border: "none", color: "#FF3B4E", fontSize: "12px", fontWeight: 700, textDecoration: "underline", cursor: "pointer", padding: 0 }}>
          Réessayer
        </button>
      </span>
    );
  }
  const label = status === "saving" ? "Enregistrement…" : status === "pending" ? "Modifications en attente…" : null;
  return (
    <span style={{ fontSize: "12px", color: "#8792A6", whiteSpace: "nowrap" }}>
      {label || (
        <>
          Enregistré <span style={{ color: "#39FF66" }}>✓</span>
        </>
      )}
    </span>
  );
}

export function VenueCategoryMenuScreen({ venue, category: initialCategory, drinksDirectory, onClose, onMenuUpdated }) {
  const directory = drinksDirectory || EMPTY_ARRAY;
  const [menu, setMenu] = useState(venue.menu || EMPTY_ARRAY);
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState("");
  const [hideOnMenu, setHideOnMenu] = useState(false);
  const [hi, setHi] = useState(0);
  const [shown, setShown] = useState(CHUNK);
  // Volumes dont le prix vient d'être repris de la fiche et n'a pas encore été touché (cadre rose fluo). Propre à cette session d'encodage.
  const [priceToAdapt, setPriceToAdapt] = useState(() => new Set());
  const [flashId, setFlashId] = useState(null);
  // Produits de la carte dont le bloc est replié (en mémoire, le temps de l'ouverture de l'éditeur ; un produit ajouté arrive toujours déplié).
  const [folded, setFolded] = useState(() => new Set());
  const [status, setStatus] = useState("saved"); // saved | pending | saving | error
  const [saveError, setSaveError] = useState("");
  const [copyOpen, setCopyOpen] = useState(false);
  // PDF de la carte : modifié ici, enregistré avec la carte (même enregistrement automatique).
  const [pdfUrl, setPdfUrl] = useState(venue.menuPdfUrl || null);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState("");
  // Producteurs (identifiant → nom) : le produit s'y relie par `producer_ids` ; chargés une fois à l'ouverture.
  const [producers, setProducers] = useState(null);
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.innerWidth >= 960);

  useEffect(() => {
    let alive = true;
    loadBreweryNames().then((rows) => {
      if (alive) setProducers(new Map(rows.map((r) => [r.id, r.name])));
    });
    return () => {
      alive = false;
    };
  }, []);

  const searchRef = useRef(null);
  const leftListRef = useRef(null);
  const rightListRef = useRef(null);
  const sentinelRef = useRef(null);
  const pendingFocusRef = useRef(null);
  const flashTimerRef = useRef(null);

  // Enregistrement automatique : on enregistre ~1,5 s après la dernière modification ; ce qui est modifié pendant un enregistrement part juste après.
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const onMenuUpdatedRef = useRef(onMenuUpdated);
  onMenuUpdatedRef.current = onMenuUpdated;
  const dirtyRef = useRef(false);
  const pdfRef = useRef(pdfUrl);
  pdfRef.current = pdfUrl;
  const pdfDirtyRef = useRef(false);
  const uploadingPdfRef = useRef(false);
  const savingRef = useRef(false);
  const savePromiseRef = useRef(null);
  const timerRef = useRef(null);

  const runSave = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (savingRef.current) return savePromiseRef.current;
    if (!dirtyRef.current) return Promise.resolve(true);
    savingRef.current = true;
    const p = (async () => {
      let ok = true;
      while (dirtyRef.current) {
        const snapshot = menuRef.current;
        const sendPdf = pdfDirtyRef.current;
        const pdfSnapshot = pdfRef.current;
        dirtyRef.current = false;
        pdfDirtyRef.current = false;
        setStatus("saving");
        const result = await updatePublicVenue(venue.id, sendPdf ? { menu: snapshot, menuPdfUrl: pdfSnapshot } : { menu: snapshot });
        if (result?.error) {
          dirtyRef.current = true;
          if (sendPdf) pdfDirtyRef.current = true;
          setSaveError(result.error);
          setStatus("error");
          ok = false;
          break;
        }
        onMenuUpdatedRef.current?.(snapshot, sendPdf ? { menuPdfUrl: pdfSnapshot } : undefined);
      }
      if (ok) setStatus("saved");
      savingRef.current = false;
      return ok;
    })();
    savePromiseRef.current = p;
    return p;
  }, [venue.id]);

  const changed = useCallback(() => {
    dirtyRef.current = true;
    setStatus("pending");
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      runSave();
    }, SAVE_DELAY_MS);
  }, [runSave]);

  const mutate = useCallback(
    (updater) => {
      setMenu(updater);
      changed();
    },
    [changed]
  );

  const changePdf = useCallback(
    (url) => {
      setPdfUrl(url);
      pdfRef.current = url;
      pdfDirtyRef.current = true;
      changed();
    },
    [changed]
  );

  const handlePdfPicked = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setPdfError("");
    if (file.type !== "application/pdf") {
      setPdfError("Ce fichier n'est pas un PDF.");
      return;
    }
    if (file.size > MENU_PDF_MAX_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1).replace(".", ",");
      setPdfError(`Ce PDF fait ${sizeMb} Mo : la limite est de ${MENU_PDF_MAX_MB} Mo.`);
      return;
    }
    uploadingPdfRef.current = true;
    setUploadingPdf(true);
    const url = await uploadVenueMenuPdf(venue.id, file);
    uploadingPdfRef.current = false;
    setUploadingPdf(false);
    if (url) changePdf(url);
    else setPdfError("L'envoi du PDF a échoué. Réessaie dans un instant.");
  };

  const removePdf = () => {
    if (window.confirm("Retirer le PDF de la carte ?")) {
      setPdfError("");
      changePdf(null);
    }
  };

  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (dirtyRef.current || savingRef.current || uploadingPdfRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const onResize = () => setWide(window.innerWidth >= 960);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("resize", onResize);
      clearTimeout(timerRef.current);
      clearTimeout(flashTimerRef.current);
    };
  }, []);

  const handleClose = async () => {
    if (uploadingPdfRef.current && !window.confirm("Un PDF est en cours d'envoi. Fermer quand même ?")) return;
    if (dirtyRef.current || savingRef.current) {
      const ok = await runSave();
      if (!ok && !window.confirm("L'enregistrement a échoué. Fermer quand même ?")) return;
    }
    onClose();
  };

  // ---- Données dérivées -------------------------------------------------
  const dirMap = useMemo(() => new Map(directory.map((d) => [d.id, d])), [directory]);
  const dirMapRef = useRef(dirMap);
  dirMapRef.current = dirMap;

  const allEntries = useMemo(
    () =>
      menu.map((raw) => {
        const master = raw.fromDirectory && raw.sourceDrinkId ? dirMap.get(raw.sourceDrinkId) : undefined;
        const resolved = resolveMenuItem(raw, master ? [master] : EMPTY_ARRAY);
        return { raw, master, cat: entryCategoryOf(raw, resolved) };
      }),
    [menu, dirMap]
  );

  const categoryCounts = useMemo(() => {
    const counts = {};
    for (const e of allEntries) counts[e.cat] = (counts[e.cat] || 0) + 1;
    return counts;
  }, [allEntries]);

  const isCleanup = category === "Non classé";
  const currentEntries = useMemo(() => allEntries.filter((e) => e.cat === category), [allEntries, category]);

  // Nombre de fois qu'un produit de la base est déjà sur la carte (toutes catégories : une fiche n'a qu'une catégorie, mais autant ne rien supposer).
  const countMap = useMemo(() => {
    const m = new Map();
    for (const raw of menu) if (raw.fromDirectory && raw.sourceDrinkId) m.set(raw.sourceDrinkId, (m.get(raw.sourceDrinkId) || 0) + 1);
    return m;
  }, [menu]);

  // Base produits de la catégorie, triée par nom, avec les textes de recherche déjà normalisés (fait une seule fois par catégorie).
  const dirIndex = useMemo(() => {
    if (isCleanup) return EMPTY_ARRAY;
    return directory
      .filter((d) => d.type === category)
      .map((d) => ({ d, n: normalizeForSearch(d.name), b: normalizeForSearch(`${producerLabelOf(d, producers)} ${d.brewery || ""}`) }))
      .sort((x, y) => collator.compare(x.d.name, y.d.name));
  }, [directory, category, isCleanup, producers]);

  // Recherche : tous les mots doivent se retrouver dans le nom ou le producteur. Ordre : nom qui commence par la saisie, puis un mot du nom
  // qui commence par la saisie, puis nom qui la contient, puis le reste (brasserie, mots séparés) ; alphabétique à égalité.
  const results = useMemo(() => {
    const q = normalizeForSearch(query.trim());
    let list;
    if (!q) {
      list = dirIndex.map((x) => x.d);
    } else {
      const tokens = q.split(/\s+/).filter(Boolean);
      const scored = [];
      for (const x of dirIndex) {
        const hay = x.n + " " + x.b;
        if (!tokens.every((t) => hay.includes(t))) continue;
        const score = x.n.startsWith(q) ? 0 : x.n.includes(" " + q) ? 1 : x.n.includes(q) ? 2 : 3;
        scored.push([score, x.d]);
      }
      scored.sort((a, b) => a[0] - b[0]); // tri stable : l'ordre alphabétique est conservé à égalité
      list = scored.map((s) => s[1]);
    }
    return hideOnMenu ? list.filter((d) => !countMap.has(d.id)) : list;
  }, [dirIndex, query, hideOnMenu, countMap]);

  const visible = results.slice(0, shown);
  const hiIdx = Math.min(hi, Math.max(results.length - 1, 0));
  const activeId = results[hiIdx]?.id;

  // ---- Ajout d'un produit ------------------------------------------------
  const addProduct = useCallback(
    (source) => {
      // Volume, type de service et prix proposés à l'ajout : ceux encodés sur la fiche dans « Valeurs par défaut » ; à défaut, les anciens champs de la fiche
      // (volume, type de service, prix moyen). Le volume et le type de service sont presque toujours les bons ; le prix varie d'un lieu à l'autre,
      // d'où le cadre rose fluo tant qu'il n'est pas adapté.
      const entryId = nextId();
      const volumeId = nextId();
      const price = positiveOrNull(source.defaultPriceEuro) ?? positiveOrNull(source.averagePrice) ?? 0;
      if (price > 0) setPriceToAdapt((prev) => new Set(prev).add(volumeId));
      const cat = categoryRef.current;
      pendingFocusRef.current = { volumeId, entryId };
      mutate((m) => [
        ...m,
        {
          id: entryId,
          fromDirectory: true,
          sourceDrinkId: source.id,
          menuCategory: cat,
          servingMode: source.defaultServingMode || source.servingMode || "",
          volumes: [{ id: volumeId, cl: positiveOrNull(source.defaultVolumeCl) ?? positiveOrNull(source.volumeCl), price, isDefault: true }],
        },
      ]);
    },
    [mutate]
  );

  // Après un ajout : l'entrée apparaît à droite, défile dans la vue, clignote en vert, et son prix reçoit le curseur (déjà sélectionné).
  useEffect(() => {
    const req = pendingFocusRef.current;
    if (!req) return;
    const input = rightListRef.current?.querySelector(req.field === "volume" ? `[data-volume="${req.volumeId}"]` : `[data-price="${req.volumeId}"]`);
    if (!input) return;
    pendingFocusRef.current = null;
    const row = input.closest("[data-entry]");
    row?.scrollIntoView({ block: "nearest" });
    input.focus({ preventScroll: true });
    input.select();
    if (req.entryId) {
      setFlashId(req.entryId);
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashId(null), 1400);
    }
  });

  const copyEntries = (newEntries) => {
    const toAdapt = [];
    for (const e of newEntries) for (const v of e.volumes) if (v.price > 0) toAdapt.push(v.id);
    if (toAdapt.length) setPriceToAdapt((prev) => new Set([...prev, ...toAdapt]));
    mutate((m) => [...m, ...newEntries]);
  };

  // ---- Actions sur les lignes de la carte (stables : les lignes ne se redessinent que si leur propre entrée change) ----
  const H = useMemo(() => {
    const patchRaw = (rawId, fn) => mutate((m) => m.map((it) => (it.id === rawId ? fn(it) : it)));
    // Point de passage unique pour toute modification des volumes — une entrée à l'ancien format (volumeCl/price posés directement dessus) n'a ce
    // tableau que « synthétisé à la volée » par normalizeVolumes ; dès qu'on le réécrit, on efface les deux anciens champs du même coup.
    const setVolumes = (rawId, fn) => patchRaw(rawId, (it) => ({ ...it, volumes: fn(normalizeVolumes(it)), volumeCl: undefined, price: undefined }));
    // Identifiants des produits de la catégorie ouverte, dans l'ordre de la carte.
    const idsInCurrentCategory = (m) =>
      m
        .filter((raw) => {
          const master = raw.fromDirectory && raw.sourceDrinkId ? dirMapRef.current.get(raw.sourceDrinkId) : undefined;
          return entryCategoryOf(raw, resolveMenuItem(raw, master ? [master] : EMPTY_ARRAY)) === categoryRef.current;
        })
        .map((raw) => raw.id);
    const api = {
      volumeField(rawId, volumeId, patch) {
        // Dès que le prix est modifié, il n'est plus « à adapter » : le cadre rose disparaît.
        if ("price" in patch) {
          setPriceToAdapt((prev) => {
            if (!prev.has(volumeId)) return prev;
            const next = new Set(prev);
            next.delete(volumeId);
            return next;
          });
        }
        setVolumes(rawId, (vs) => vs.map((v) => (v.id === volumeId ? { ...v, ...patch } : v)));
      },
      addVolume(rawId) {
        const id = nextId();
        pendingFocusRef.current = { volumeId: id, field: "volume" };
        setVolumes(rawId, (vs) => [...vs, { id, cl: null, price: 0, isDefault: false }]);
      },
      // Un seul volume peut être « par défaut » à la fois.
      setDefault: (rawId, volumeId) => setVolumes(rawId, (vs) => vs.map((v) => ({ ...v, isDefault: v.id === volumeId }))),
      removeVolume: (rawId, volumeId) =>
        setVolumes(rawId, (vs) => {
          if (vs.length <= 1) return vs; // toujours garder au moins un volume
          const wasDefault = vs.find((v) => v.id === volumeId)?.isDefault;
          const remaining = vs.filter((v) => v.id !== volumeId);
          // Si le volume retiré était le volume par défaut, le premier restant en hérite.
          return wasDefault ? remaining.map((v, i) => (i === 0 ? { ...v, isDefault: true } : v)) : remaining;
        }),
      servingMode: (rawId, servingMode) => patchRaw(rawId, (it) => ({ ...it, servingMode })),
      toggleFold: (rawId) =>
        setFolded((prev) => {
          const next = new Set(prev);
          if (!next.delete(rawId)) next.add(rawId);
          return next;
        }),
      remove: (rawId) => mutate((m) => m.filter((it) => it.id !== rawId)),
      // Classement manuel : échange la position réelle de deux produits de CETTE catégorie dans le tableau global — les autres catégories ne bougent pas.
      move(rawId, direction) {
        mutate((m) => {
          const inCategory = idsInCurrentCategory(m);
          const pos = inCategory.indexOf(rawId);
          const swapPos = direction === "up" ? pos - 1 : pos + 1;
          if (pos < 0 || swapPos < 0 || swapPos >= inCategory.length) return m;
          const iA = m.findIndex((it) => it.id === rawId);
          const iB = m.findIndex((it) => it.id === inCategory[swapPos]);
          const copy = [...m];
          [copy[iA], copy[iB]] = [copy[iB], copy[iA]];
          return copy;
        });
      },
      // Glisser-déposer : le produit va à la place `toIndex` parmi ceux de la catégorie ; les produits de la catégorie se redistribuent sur les mêmes emplacements
      // du tableau global, les autres catégories ne bougent pas.
      reorder(rawId, toIndex) {
        mutate((m) => {
          const inCategory = idsInCurrentCategory(m);
          const from = inCategory.indexOf(rawId);
          if (from < 0 || toIndex === from || toIndex < 0 || toIndex >= inCategory.length) return m;
          const order = [...inCategory];
          order.splice(from, 1);
          order.splice(toIndex, 0, rawId);
          const inSet = new Set(inCategory);
          const byId = new Map(m.map((it) => [it.id, it]));
          const slots = [];
          m.forEach((it, i) => {
            if (inSet.has(it.id)) slots.push(i);
          });
          const copy = [...m];
          slots.forEach((slot, k) => {
            copy[slot] = byId.get(order[k]);
          });
          return copy;
        });
      },
      rowDown(e, rawId) {
        startRowHold(e, {
          container: rightListRef.current,
          rowId: rawId,
          onDrop: (id, to) => {
            api.reorder(id, to);
            setFlashId(id);
            clearTimeout(flashTimerRef.current);
            flashTimerRef.current = setTimeout(() => setFlashId(null), 1400);
          },
        });
      },
      priceEnter() {
        if (searchRef.current) {
          searchRef.current.focus();
          searchRef.current.select();
        } else if (document.activeElement) {
          document.activeElement.blur();
        }
      },
    };
    return api;
  }, [mutate]);

  // ---- Recherche : clavier --------------------------------------------------
  const resetList = () => {
    setHi(0);
    setShown(CHUNK);
    if (leftListRef.current) leftListRef.current.scrollTop = 0;
  };

  const onSearchKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(hiIdx + 1, results.length - 1);
      if (next >= shown) setShown((s) => s + CHUNK);
      setHi(Math.max(next, 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi(Math.max(hiIdx - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = results[hiIdx];
      if (!target) return;
      // Déjà sur la carte : on va sur son prix au lieu de l'ajouter une 2e fois (le bouton + ajoute toujours).
      const existing = menu.find((raw) => raw.fromDirectory && raw.sourceDrinkId === target.id);
      if (existing) {
        const vs = normalizeVolumes(existing);
        const v = vs.find((x) => x.isDefault) || vs[0];
        const input = rightListRef.current?.querySelector(`[data-price="${v.id}"]`);
        if (input) {
          input.closest("[data-entry]")?.scrollIntoView({ block: "nearest" });
          input.focus({ preventScroll: true });
          input.select();
          return;
        }
      }
      addProduct(target);
    } else if (e.key === "Escape") {
      if (query) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
        resetList();
      }
    }
  };

  // La ligne en surbrillance reste visible quand on la déplace au clavier.
  useEffect(() => {
    if (!activeId) return;
    leftListRef.current?.querySelector(`[data-dir="${activeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // Affichage par morceaux : la suite de la liste se charge en approchant de la fin.
  const hasMore = results.length > shown;
  useEffect(() => {
    if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((en) => en.isIntersecting)) setShown((s) => s + CHUNK);
      },
      { root: leftListRef.current, rootMargin: "400px" }
    );
    obs.observe(sentinelRef.current);
    return () => obs.disconnect();
  }, [hasMore, shown]);

  const switchCategory = (cat) => {
    if (cat === category) {
      // Toucher la pastille déjà ouverte ne doit pas retirer le curseur de la recherche.
      if (cat !== "Non classé") searchRef.current?.focus();
      return;
    }
    setCategory(cat);
    setQuery("");
    resetList();
    if (cat !== "Non classé") setTimeout(() => searchRef.current?.focus(), 0);
  };

  const pills = [...MENU_CATEGORIES, ...((categoryCounts["Non classé"] || 0) > 0 || isCleanup ? ["Non classé"] : [])];

  // ---- Affichage --------------------------------------------------------------
  const allFolded = currentEntries.length > 0 && currentEntries.every((e) => folded.has(e.raw.id));
  const carteColumn = (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, flex: 1 }}>
      <div style={{ padding: "0 0 10px 0" }}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px 12px" }}>
          <ColumnTitle count={currentEntries.length}>{isCleanup ? "Produits sans catégorie" : "Carte du lieu"}</ColumnTitle>
          {/* Repli commun, au milieu de la place libre entre le titre et les boutons de droite : replie tous les blocs de la catégorie ouverte, ou les déplie tous quand ils
              sont tous repliés. Sans bouton, la place libre pousse quand même les boutons à droite. */}
          <div data-fold-all-slot style={{ flex: "1 1 0", minWidth: 0, display: "flex", justifyContent: "center" }}>
            {!isCleanup && currentEntries.length > 1 && (
              <button
                onClick={() => {
                  const ids = currentEntries.map((e) => e.raw.id);
                  setFolded((prev) => {
                    const next = new Set(prev);
                    if (ids.every((id) => prev.has(id))) ids.forEach((id) => next.delete(id));
                    else ids.forEach((id) => next.add(id));
                    return next;
                  });
                }}
                aria-label={allFolded ? "Tout déplier" : "Tout replier"}
                title={allFolded ? "Tout déplier" : "Tout replier"}
                style={foldCircle(28)}
              >
                {allFolded ? "▸" : "▾"}
              </button>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", gap: "8px" }}>
            <button onClick={() => setCopyOpen(true)} style={actionBtn}>
              Copier la carte d'un autre lieu
            </button>
            {uploadingPdf ? (
              <span style={{ ...actionBtn, color: "#8792A6", cursor: "default" }}>Envoi du PDF...</span>
            ) : pdfUrl ? (
              <>
                <a href={pdfUrl} target="_blank" rel="noreferrer" style={actionBtn}>
                  Voir le PDF
                </a>
                <label title={`Remplacer le PDF (PDF uniquement, ${MENU_PDF_MAX_MB} Mo maximum)`} aria-label="Remplacer le PDF de la carte" style={pdfIconBtn("#8792A6")}>
                  <NavIcon name="pencil" size={16} color="#8792A6" />
                  <input type="file" accept="application/pdf" onChange={handlePdfPicked} style={{ display: "none" }} />
                </label>
                <button onClick={removePdf} title="Retirer le PDF de la carte" aria-label="Retirer le PDF de la carte" style={pdfIconBtn("#FF3B4E")}>
                  <NavIcon name="x" size={16} color="#FF3B4E" />
                </button>
              </>
            ) : (
              <label title={`PDF uniquement, ${MENU_PDF_MAX_MB} Mo maximum`} style={actionBtn}>
                Ajouter un PDF
                <input type="file" accept="application/pdf" onChange={handlePdfPicked} style={{ display: "none" }} />
              </label>
            )}
          </div>
        </div>
        {pdfError && <p style={{ fontSize: "12px", color: "#FF3B4E", margin: "6px 0 0 0", textAlign: "right" }}>{pdfError}</p>}
        {isCleanup && (
          <p style={{ fontSize: "12.5px", color: "#8792A6", margin: "8px 0 0 0", lineHeight: 1.5 }}>
            Ces produits ne sont rangés dans aucune catégorie : leur fiche a été supprimée, ou elle n'a pas de catégorie reconnue. Les retirer les enlève de la carte du lieu.
          </p>
        )}
      </div>
      <div ref={rightListRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px", paddingRight: "4px" }}>
        {currentEntries.length === 0 && (
          <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", margin: 0 }}>{isCleanup ? "Plus rien à nettoyer." : "Aucun produit dans cette catégorie pour l'instant."}</p>
        )}
        {currentEntries.map(({ raw, master }, idx) => {
          const adapt = normalizeVolumes(raw).some((v) => priceToAdapt.has(v.id)) ? priceToAdapt : EMPTY_SET;
          return <CarteRow key={raw.id} raw={raw} master={master} producers={producers} isFirst={idx === 0} isLast={idx === currentEntries.length - 1} canMove={!isCleanup} adaptSet={adapt} flash={flashId === raw.id} folded={folded.has(raw.id)} H={H} />;
        })}
      </div>
    </div>
  );

  const baseColumn = (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0, flex: 1 }}>
      <div style={{ padding: "0 0 10px 0" }}>
        <ColumnTitle count={results.length}>Base produits</ColumnTitle>
        <input
          ref={searchRef}
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            resetList();
          }}
          onKeyDown={onSearchKeyDown}
          placeholder="Rechercher un produit ou une brasserie..."
          style={{ padding: "9px 12px", borderRadius: "8px", border: "2px solid #28405C", fontSize: "14px", width: "100%", margin: "10px 0 8px 0", background: "#16273D", color: "#F2F2E8", boxSizing: "border-box" }}
        />
        <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#8792A6", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={hideOnMenu}
            onChange={(e) => {
              setHideOnMenu(e.target.checked);
              resetList();
            }}
          />
          Cacher ceux déjà sur la carte
        </label>
      </div>
      <div ref={leftListRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px", paddingRight: "4px" }}>
        {results.length === 0 && (
          <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", margin: 0 }}>{directory.length > 0 ? "Aucun résultat." : "La base produits est vide pour l'instant."}</p>
        )}
        {visible.map((d) => (
          <DirectoryRow key={d.id} d={d} producers={producers} count={countMap.get(d.id) || 0} active={d.id === activeId} onAdd={addProduct} />
        ))}
        {hasMore && (
          <div ref={sentinelRef} style={{ textAlign: "center", padding: "6px 0" }}>
            <button onClick={() => setShown((s) => s + CHUNK)} style={{ background: "none", border: "none", color: "#8792A6", fontSize: "12px", cursor: "pointer" }}>
              Afficher la suite ({results.length - shown})
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", justifyContent: "flex-end", zIndex: 105 }}>
      <div style={{ width: "min(1180px, 100vw)", background: "#0D1B2A", height: "100%", display: "flex", flexDirection: "column", padding: "20px 24px 16px 24px", borderLeft: "2px solid #28405C", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px 16px", marginBottom: "12px" }}>
          <h2 style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", margin: 0, display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <span style={{ width: "4px", height: "18px", background: "#39FF66", borderRadius: "2px", display: "inline-block", flexShrink: 0 }} />
            <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>Carte</span>
            {/* Gros point vert fluo entre « Carte » et le nom du lieu (le nom se raccourcit par « … » si la place manque). */}
            <span aria-hidden="true" data-title-dot style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#39FF66", display: "inline-block", flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{venue.name}</span>
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: "16px", flexShrink: 0 }}>
            <SaveStatus status={status} error={saveError} onRetry={runSave} />
            <button onClick={handleClose} aria-label="Fermer" style={{ background: "none", border: "none", color: "#8792A6", fontSize: "20px", cursor: "pointer", padding: 0 }}>
              ✕
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "14px" }}>
          {pills.map((cat) => {
            const active = cat === category;
            const count = categoryCounts[cat] || 0;
            return (
              <button
                key={cat}
                onClick={() => switchCategory(cat)}
                style={{
                  padding: "5px 12px",
                  borderRadius: "999px",
                  border: `2px solid ${active ? "#39FF66" : "#28405C"}`,
                  background: active ? "#39FF66" : "none",
                  color: active ? "#0D1B2A" : "#F2F2E8",
                  fontWeight: 700,
                  fontSize: "12.5px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "7px",
                }}
              >
                <span>{cat}</span>
                {/* Petite barre entre le nom et le nombre de produits : sur l'onglet ouvert, le texte et le nombre ont la même couleur. */}
                <span aria-hidden="true" data-pill-sep style={{ width: "2px", height: "12px", borderRadius: "1px", flexShrink: 0, background: active ? "rgba(13, 27, 42, 0.35)" : "#28405C" }} />
                <span style={{ fontWeight: 600, color: active ? "#0D1B2A" : "#8792A6" }}>{count}</span>
              </button>
            );
          })}
        </div>

        <div style={{ borderBottom: "1px solid #28405C", marginBottom: "14px" }} />

        {isCleanup ? (
          <div style={{ flex: 1, minHeight: 0, display: "flex", maxWidth: "760px", width: "100%" }}>{carteColumn}</div>
        ) : wide ? (
          <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) 4px minmax(0, 1.15fr)", gap: "10px" }}>
            {baseColumn}
            {/* Grosse barre de séparation entre la base produits et la carte du lieu, sur toute la hauteur des colonnes. */}
            <div data-columns-bar aria-hidden="true" style={{ background: "#28405C", borderRadius: "2px" }} />
            {carteColumn}
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ height: "42%", minHeight: 0, display: "flex" }}>{baseColumn}</div>
            <div style={{ flex: 1, minHeight: 0, display: "flex" }}>{carteColumn}</div>
          </div>
        )}
      </div>

      {copyOpen && (
        <VenueMenuCopyDialog
          currentVenueId={venue.id}
          currentMenu={menu}
          drinksDirectory={directory}
          onCopy={copyEntries}
          onClose={() => setCopyOpen(false)}
        />
      )}
    </div>
  );
}
