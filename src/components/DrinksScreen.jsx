import React, { useState, useEffect, useCallback } from "react";
import { loadDrinksPage, countDrinks, countDrinksByType, loadDrinkById } from "../data/sharedDirectories.js";
import { ServerDataTable } from "./ServerDataTable.jsx";
import { StatusBadge, VisibilityDot } from "./DataTable.jsx";
import { DrinkDetailPanel, DRINK_TYPES, BEER_CIDER_SUBTYPES, WINE_SUBTYPES, SPIRIT_SUBTYPES, SOFT_SUBTYPES, HOT_SUBTYPES, COCKTAIL_SUBTYPES, SNACK_SUBTYPES } from "./DrinkDetailPanel.jsx";
import { DetailedStatsCounterBar, applyStatFilter, COUNTRY_BLOCKS, CONTINENT_BLOCKS, COUNTRY_TO_CONTINENT } from "./DetailedStatsCounterBar.jsx";
import { STATUSES } from "./StatusSelector.jsx";
import { ProductCategoryBar } from "./ProductCategoryBar.jsx";
import { DerivativeSettingsScreen } from "./DerivativeSettingsScreen.jsx";
import { COUNTRIES } from "../constants.js";
import { BEER_CIDER_COMMERCIAL_STATUSES } from "../data/beerCiderStyles.js";
import { CertificationIcon } from "./CertificationIcon.jsx";

// Les données stockent désormais des codes techniques (ex. "bieres_cidres") — le tableau doit
// résoudre le libellé français pour l'affichage, la fiche détaillée s'en charge déjà elle-même.
const labelFromList = (list) => {
  const map = {};
  list.forEach((o) => (map[o.code] = o.fr));
  return (code) => map[code] || code || "—";
};
const typeLabel = labelFromList(DRINK_TYPES);
// "Sous-Catégorie" affiche à la fois "Bière/Cidre", "Wine/Sparkling Wine" ET les spiritueux — le
// repli sur BEER_CIDER_SUBTYPES seul affichait le code brut ("vin", "vin_effervescent") pour un vin.
const subtypeLabel = labelFromList([...BEER_CIDER_SUBTYPES, ...WINE_SUBTYPES, ...SPIRIT_SUBTYPES, ...SOFT_SUBTYPES, ...HOT_SUBTYPES, ...COCKTAIL_SUBTYPES, ...SNACK_SUBTYPES]);
const countryLabel = labelFromList(COUNTRIES);
const productStatusLabel = labelFromList(BEER_CIDER_COMMERCIAL_STATUSES);

// nationality est stocké en code technique (ex. "belgique"), alors que les blocs Pays/Continents
// travaillent avec le vrai libellé français ("Belgique") — même logique que les 3 autres
// répertoires, résolution en sens inverse ici.
const countryCodeByLabel = {};
COUNTRIES.forEach((c) => (countryCodeByLabel[c.fr] = c.code));
const codesForContinent = (continent) =>
  Object.keys(COUNTRY_TO_CONTINENT)
    .filter((label) => COUNTRY_TO_CONTINENT[label] === continent)
    .map((label) => countryCodeByLabel[label])
    .filter(Boolean);

const allColumns = [
  { key: "name", label: "Nom" },
  { key: "type", label: "Catégorie", render: (d) => typeLabel(d.type) },
  { key: "beverageSubtype", label: "Sous-Catégorie", render: (d) => subtypeLabel(d.beverageSubtype) },
  { key: "brandName", label: "Marque" },
  { key: "producerName", label: "Producteur" },
  { key: "nationality", label: "Origine", render: (d) => countryLabel(d.nationality) },
  { key: "abv", label: "Degré", render: (d) => (d.abv != null ? `${d.abv}%` : "—") },
  { key: "kcalPer100ml", label: "Kcal/100ml" },
  { key: "productStatus", label: "Statut produit", render: (d) => productStatusLabel(d.productStatus) },
  { key: "status", label: "Statut", render: (d) => <StatusBadge status={d.status} /> },
  { key: "visible", label: "Visible", render: (d) => <VisibilityDot status={d.status} /> },
  { key: "certificationLevel", label: "Certification", render: (d) => <CertificationIcon level={d.certificationLevel} /> },
];

// Traduit la clé de filtre générique (partagée avec les répertoires chargés entièrement) vers
// les paramètres attendus par countDrinks/loadDrinksPage, qui filtrent côté serveur — le
// répertoire produits est trop volumineux pour être chargé entièrement puis filtré en mémoire.
function filterKeyToParams(filterKey) {
  if (!filterKey || filterKey === "total") return {};
  if (filterKey === "newContributions") return { newEntries: true };
  if (filterKey === "suggestedEdits") return { hasPendingContributions: true };
  if (filterKey.startsWith("status:")) return { status: filterKey.slice("status:".length) };
  if (filterKey.startsWith("cert:")) return { certificationLevel: filterKey.slice("cert:".length) };
  if (filterKey.startsWith("country:")) return { nationalityCodes: [countryCodeByLabel[filterKey.slice("country:".length)]].filter(Boolean) };
  if (filterKey.startsWith("continent:")) return { nationalityCodes: codesForContinent(filterKey.slice("continent:".length)) };
  return {};
}

// Titre cliquable de la page : « Produits » ou « Paramétrages » (le titre ouvert a la petite barre verte, l'autre est grisé).
function ViewTab({ active, onClick, children }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      style={{ background: "none", border: "none", padding: 0, cursor: active ? "default" : "pointer", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "26px", color: active ? "#F2F2E8" : "#8792A6", display: "flex", alignItems: "center", gap: "10px" }}
    >
      {/* La barre garde sa place (transparente) sur l'onglet fermé : les titres ne bougent pas d'un onglet à l'autre. */}
      <span style={{ width: "4px", height: "22px", background: active ? "#39FF66" : "transparent", borderRadius: "2px", display: "inline-block", flexShrink: 0 }} />
      {children}
    </button>
  );
}

export function DrinksScreen({ initialDrinkId, onInitialDrinkOpened, myUserId } = {}) {
  // Deux vues dans la même page : la liste des produits et leurs « Paramétrages » (dérivés par sous-catégorie). La vue Paramétrages n'est montée qu'à sa première ouverture, puis gardée (brouillons conservés en passant d'un onglet à l'autre).
  const [view, setView] = useState("list");
  const [settingsOpened, setSettingsOpened] = useState(false);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [selectedType, setSelectedType] = useState(null);
  const [activeFilter, setActiveFilter] = useState("total");
  const [statCounts, setStatCounts] = useState(null);
  const [categoryCounts, setCategoryCounts] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Ouvre directement la vraie fiche visée (ex. depuis une revendication cliquée) — chargée
  // directement par id plutôt que cherchée dans une vraie page déjà en mémoire, vu que les
  // produits sont paginés côté serveur (jamais tous chargés en même temps).
  useEffect(() => {
    if (!initialDrinkId) return;
    setView("list");
    loadDrinkById(initialDrinkId).then((d) => {
      if (d) {
        setSelected(d);
        onInitialDrinkOpened?.();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDrinkId]);

  // Les statistiques (7 statuts + certification + contributions/suggestions) et la répartition
  // par catégorie utilisent de simples comptages côté serveur — jamais un chargement complet du
  // répertoire, qui pourrait représenter des dizaines ou centaines de milliers de lignes.
  const refreshCounts = useCallback(async () => {
    const type = selectedType === "__other__" ? "__other__" : selectedType;
    const [total, newContributions, suggestedEdits, statusResults, certResults, byType, countryResults, continentResults] = await Promise.all([
      countDrinks({ type }),
      countDrinks({ type, newEntries: true }),
      countDrinks({ type, hasPendingContributions: true }),
      Promise.all(STATUSES.map((s) => countDrinks({ type, status: s.key }))),
      Promise.all(["utilisateur", "bibamus", "producteur"].map((c) => countDrinks({ type, certificationLevel: c }))),
      countDrinksByType(),
      Promise.all(COUNTRY_BLOCKS.map((c) => countDrinks({ type, nationalityCodes: [countryCodeByLabel[c]].filter(Boolean) }))),
      Promise.all(CONTINENT_BLOCKS.map((c) => countDrinks({ type, nationalityCodes: codesForContinent(c) }))),
    ]);
    const byStatus = {};
    STATUSES.forEach((s, i) => (byStatus[s.key] = statusResults[i]));
    const byCertification = { utilisateur: certResults[0], bibamus: certResults[1], producteur: certResults[2] };
    const byCountry = {};
    COUNTRY_BLOCKS.forEach((c, i) => (byCountry[c] = countryResults[i]));
    const byContinent = {};
    CONTINENT_BLOCKS.forEach((c, i) => (byContinent[c] = continentResults[i]));
    setStatCounts({ total, newContributions, suggestedEdits, byStatus, byCertification, byCountry, byContinent });
    setCategoryCounts(byType);
  }, [selectedType]);

  useEffect(() => {
    refreshCounts();
  }, [refreshCounts, refreshKey]);

  const fetchPage = useCallback(
    (params) => loadDrinksPage({ ...params, type: selectedType === "__other__" ? "__other__" : selectedType, ...filterKeyToParams(activeFilter) }),
    [selectedType, activeFilter]
  );

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", minHeight: "46px" }}>
        <div role="tablist" style={{ display: "flex", alignItems: "center", gap: "28px" }}>
          <ViewTab active={view === "list"} onClick={() => setView("list")}>
            Produits
          </ViewTab>
          <ViewTab
            active={view === "settings"}
            onClick={() => {
              setSettingsOpened(true);
              setView("settings");
            }}
          >
            Paramétrages
          </ViewTab>
        </div>
        {view === "list" && <button onClick={triggerRefresh} title="Rafraîchir" aria-label="Rafraîchir" style={{ background: "none", border: "2px solid #28405C", borderRadius: "8px", padding: "8px 14px", color: "#F2F2E8", cursor: "pointer", fontSize: "26px", lineHeight: 1, display: "flex", alignItems: "center" }}>
          ⟳
        </button>}
      </div>

      {/* Vue « Produits » : cachée (et non démontée) quand on est sur « Paramétrages », pour garder la recherche, la page et les filtres. */}
      <div style={{ display: view === "list" ? "block" : "none" }}>
        {statCounts ? (
          <DetailedStatsCounterBar counts={statCounts} activeFilter={activeFilter} onFilterChange={setActiveFilter} />
        ) : (
          <p style={{ color: "#8792A6" }}>Chargement des statistiques...</p>
        )}
        <ProductCategoryBar counts={categoryCounts} selectedType={selectedType} onSelect={setSelectedType} />

        <ServerDataTable
          allColumns={allColumns}
          forcedKeys={["name", "status"]}
          defaultVisibleKeys={["name", "type", "brandName", "producerName", "status", "visible", "certificationLevel"]}
          storageKey="produits"
          fetchPage={fetchPage}
          onRowClick={setSelected}
          onAdd={() => setCreating(true)}
          addLabel="Nouveau produit"
          searchPlaceholder="Rechercher Produits"
          refreshKey={refreshKey}
          filterKey={`${selectedType}-${activeFilter}`}
        />

        {(selected || creating) && (
          <DrinkDetailPanel
            drink={selected}
            myUserId={myUserId}
            onClose={() => {
              setSelected(null);
              setCreating(false);
            }}
            onSaved={() => {
              setSelected(null);
              setCreating(false);
              triggerRefresh();
            }}
          />
        )}
      </div>
      {settingsOpened && (
        <div style={{ display: view === "settings" ? "block" : "none" }}>
          <DerivativeSettingsScreen embedded />
        </div>
      )}
    </div>
  );
}
