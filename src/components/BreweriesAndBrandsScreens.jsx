import React, { useState, useEffect, useMemo } from "react";
import { loadBreweriesDirectory, loadBrandsDirectory, loadPendingReportEntityIds, loadCustomListItems } from "../data/sharedDirectories.js";
import { PRODUCER_TYPE_LIST, PRODUCER_PROFILE_LIST, BRAND_CLASSIFICATION_LIST, BRAND_TYPE_LIST, itemLabelResolver } from "../data/customLists.js";
import { DataTable, StatusBadge, VisibilityDot } from "./DataTable.jsx";
import { BreweryDetailPanel } from "./BreweryDetailPanel.jsx";
import { BrandDetailPanel } from "./BrandDetailPanel.jsx";
import { alternateNameSearchFields } from "./AlternateNamesFields.jsx";
import { DetailedStatsCounterBar, applyStatFilter } from "./DetailedStatsCounterBar.jsx";
import { PageTitle } from "./PageTitle.jsx";
import { COUNTRIES } from "../constants.js";
import { CertificationIcon } from "./CertificationIcon.jsx";

// Les données stockent désormais des codes techniques — les tableaux doivent résoudre le
// libellé français pour l'affichage.
const labelFromList = (list) => {
  const map = {};
  list.forEach((o) => (map[o.code] = o.fr));
  return (code) => map[code] || code || "—";
};
const countryLabel = labelFromList(COUNTRIES);

// Les noms du type et du profil viennent de la liste de départ complétée par la gestion (élément renommé ou ajouté à la main).
const getBreweryColumns = (producerTypeLabel, producerProfileLabel) => [
  { key: "name", label: "Nom" },
  { key: "country", label: "Pays", render: (b) => countryLabel(b.country) },
  { key: "city", label: "Ville" },
  { key: "producerTypes", label: "Type", render: (b) => (b.producerTypes || []).map(producerTypeLabel).join(", ") },
  { key: "producerProfiles", label: "Profil du Producteur", render: (b) => (b.producerProfiles || []).map(producerProfileLabel).join(", ") },
  { key: "status", label: "Statut", render: (b) => <StatusBadge status={b.status} /> },
  { key: "visible", label: "Visible", render: (b) => <VisibilityDot status={b.status} /> },
  { key: "certificationLevel", label: "Certification", render: (b) => <CertificationIcon level={b.certificationLevel} /> },
];

// Les noms de la classification et du type de marque viennent de la liste de départ complétée par la gestion (élément renommé ou ajouté à la main).
const getBrandColumns = (breweriesDirectory, classificationLabel, brandTypeLabel) => {
  return [
    { key: "name", label: "Nom" },
    { key: "originCountry", label: "Origine", render: (b) => countryLabel(b.originCountry) },
    { key: "classifications", label: "Classification", render: (b) => (b.classifications || []).map(classificationLabel).join(", ") },
    { key: "brandTypes", label: "Type de marque", render: (b) => (b.brandTypes || []).map(brandTypeLabel).join(", ") },
    {
      key: "producerIds",
      label: "Producteur(s)",
      render: (b) => ((b.producerIds || []).length > 0 ? b.producerIds.map((id) => breweriesDirectory.find((br) => br.id === id)?.name).filter(Boolean).join(", ") : "—"),
    },
    { key: "status", label: "Statut", render: (b) => <StatusBadge status={b.status} /> },
    { key: "visible", label: "Visible", render: (b) => <VisibilityDot status={b.status} /> },
    { key: "certificationLevel", label: "Certification", render: (b) => <CertificationIcon level={b.certificationLevel} /> },
  ];
};

export function BreweriesScreen({ initialBreweryId, onInitialBreweryOpened, myUserId } = {}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [activeFilter, setActiveFilter] = useState("total");
  const [pendingReportIds, setPendingReportIds] = useState(new Set());
  // Les modifications des listes « type » et « profil » (noms renommés, éléments ajoutés), pour afficher les bons noms.
  const [listChanges, setListChanges] = useState({ types: [], profiles: [] });

  const loadListChanges = async () => {
    const [types, profiles] = await Promise.all([loadCustomListItems(PRODUCER_TYPE_LIST.key), loadCustomListItems(PRODUCER_PROFILE_LIST.key)]);
    setListChanges({ types, profiles });
  };

  const refresh = async () => {
    setLoading(true);
    const [loadedItems, reportIds] = await Promise.all([loadBreweriesDirectory(), loadPendingReportEntityIds("producer"), loadListChanges()]);
    setItems(loadedItems);
    setPendingReportIds(reportIds);
    setLoading(false);
  };

  const breweryColumns = useMemo(
    () => getBreweryColumns(itemLabelResolver(PRODUCER_TYPE_LIST, listChanges.types), itemLabelResolver(PRODUCER_PROFILE_LIST, listChanges.profiles)),
    [listChanges]
  );

  useEffect(() => {
    refresh();
  }, []);

  // Ouvre directement la vraie fiche visée (ex. depuis une revendication cliquée) une fois le
  // vrai répertoire chargé.
  useEffect(() => {
    if (initialBreweryId && items.length > 0) {
      const b = items.find((x) => x.id === initialBreweryId);
      if (b) {
        setSelected(b);
        onInitialBreweryOpened?.();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBreweryId, items]);

  const itemsWithReports = items.map((i) => ({ ...i, hasPendingReport: pendingReportIds.has(i.id) }));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <PageTitle>Producteurs</PageTitle>
        <button onClick={refresh} title="Rafraîchir" aria-label="Rafraîchir" style={{ background: "none", border: "2px solid #28405C", borderRadius: "8px", padding: "8px 14px", color: "#F2F2E8", cursor: "pointer", fontSize: "26px", lineHeight: 1, display: "flex", alignItems: "center" }}>
          ⟳
        </button>
      </div>
      {loading ? (
        <p style={{ color: "#8792A6" }}>Chargement...</p>
      ) : (
        <>
          <DetailedStatsCounterBar items={itemsWithReports} activeFilter={activeFilter} onFilterChange={setActiveFilter} getCountry={(b) => countryLabel(b.country)} />
          <DataTable
            items={applyStatFilter(itemsWithReports, activeFilter, (b) => countryLabel(b.country))}
            allColumns={breweryColumns}
            forcedKeys={["name", "status"]}
            defaultVisibleKeys={["name", "country", "city", "producerTypes", "producerProfiles", "status", "visible", "certificationLevel"]}
            storageKey="producteurs"
            onRowClick={setSelected}
            onAdd={() => setCreating(true)}
            addLabel="Nouveau producteur"
            searchPlaceholder="Rechercher Producteurs"
            extraSearchFields={alternateNameSearchFields}
            filterKey={activeFilter}
          />
        </>
      )}
      {(selected || creating) && (
        <BreweryDetailPanel
          brewery={selected}
          myUserId={myUserId}
          onClose={() => {
            setSelected(null);
            setCreating(false);
            loadListChanges();
          }}
          onSaved={(updated) => {
            const wasCreating = creating;
            setSelected(null);
            setCreating(false);
            loadListChanges();
            if (updated) setItems((prev) => (wasCreating ? [...prev, updated] : prev.map((i) => (i.id === updated.id ? updated : i))));
            else setItems((prev) => prev.filter((i) => i.id !== selected.id));
          }}
        />
      )}
    </div>
  );
}

export function BrandsScreen({ initialBrandId, onInitialBrandOpened, myUserId } = {}) {
  const [items, setItems] = useState([]);
  const [breweriesDirectory, setBreweriesDirectory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [activeFilter, setActiveFilter] = useState("total");
  const [pendingReportIds, setPendingReportIds] = useState(new Set());
  // Les modifications des listes « classification » et « type de marque » (noms renommés, éléments ajoutés), pour afficher les bons noms.
  const [listChanges, setListChanges] = useState({ classifications: [], types: [] });

  const loadListChanges = async () => {
    const [classifications, types] = await Promise.all([loadCustomListItems(BRAND_CLASSIFICATION_LIST.key), loadCustomListItems(BRAND_TYPE_LIST.key)]);
    setListChanges({ classifications, types });
  };

  const refresh = async () => {
    setLoading(true);
    const [loadedItems, reportIds] = await Promise.all([loadBrandsDirectory(), loadPendingReportEntityIds("brand"), loadListChanges()]);
    setItems(loadedItems);
    setPendingReportIds(reportIds);
    setLoading(false);
  };

  const brandColumns = useMemo(
    () => getBrandColumns(breweriesDirectory, itemLabelResolver(BRAND_CLASSIFICATION_LIST, listChanges.classifications), itemLabelResolver(BRAND_TYPE_LIST, listChanges.types)),
    [breweriesDirectory, listChanges]
  );

  useEffect(() => {
    refresh();
    loadBreweriesDirectory().then(setBreweriesDirectory);
  }, []);

  useEffect(() => {
    if (initialBrandId && items.length > 0) {
      const b = items.find((x) => x.id === initialBrandId);
      if (b) {
        setSelected(b);
        onInitialBrandOpened?.();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBrandId, items]);

  const itemsWithReports = items.map((i) => ({ ...i, hasPendingReport: pendingReportIds.has(i.id) }));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <PageTitle>Marques</PageTitle>
        <button onClick={refresh} title="Rafraîchir" aria-label="Rafraîchir" style={{ background: "none", border: "2px solid #28405C", borderRadius: "8px", padding: "8px 14px", color: "#F2F2E8", cursor: "pointer", fontSize: "26px", lineHeight: 1, display: "flex", alignItems: "center" }}>
          ⟳
        </button>
      </div>
      {loading ? (
        <p style={{ color: "#8792A6" }}>Chargement...</p>
      ) : (
        <>
          <DetailedStatsCounterBar items={itemsWithReports} activeFilter={activeFilter} onFilterChange={setActiveFilter} getCountry={(b) => countryLabel(b.originCountry)} />
          <DataTable
            items={applyStatFilter(itemsWithReports, activeFilter, (b) => countryLabel(b.originCountry))}
            allColumns={brandColumns}
            forcedKeys={["name", "status"]}
            defaultVisibleKeys={["name", "originCountry", "brandTypes", "producerIds", "status", "visible", "certificationLevel"]}
            storageKey="marques"
            onRowClick={setSelected}
            onAdd={() => setCreating(true)}
            addLabel="Nouvelle marque"
            searchPlaceholder="Rechercher Marques"
            extraSearchFields={alternateNameSearchFields}
            filterKey={activeFilter}
          />
        </>
      )}
      {(selected || creating) && (
        <BrandDetailPanel
          brand={selected}
          myUserId={myUserId}
          onClose={() => {
            setSelected(null);
            setCreating(false);
            loadListChanges();
          }}
          onSaved={(updated) => {
            const wasCreating = creating;
            setSelected(null);
            setCreating(false);
            loadListChanges();
            if (updated) setItems((prev) => (wasCreating ? [...prev, updated] : prev.map((i) => (i.id === updated.id ? updated : i))));
            else setItems((prev) => prev.filter((i) => i.id !== selected.id));
          }}
        />
      )}
    </div>
  );
}
