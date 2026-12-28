import React, { useState, useEffect } from "react";
import { loadPublicVenues, loadDrinksDirectory, loadPendingReportEntityIds } from "../data/sharedDirectories.js";
import { DataTable, StatusBadge, VisibilityDot } from "./DataTable.jsx";
import { VenueDetailPanel } from "./VenueDetailPanel.jsx";
import { DetailedStatsCounterBar, applyStatFilter } from "./DetailedStatsCounterBar.jsx";
import { alternateNameSearchFields } from "./AlternateNamesFields.jsx";
import { PageTitle } from "./PageTitle.jsx";
import { COUNTRIES } from "../constants.js";
import { CertificationIcon } from "./CertificationIcon.jsx";

// Les données stockent désormais des codes techniques (ex. "belgique") — le tableau doit
// résoudre le libellé français pour l'affichage.
const countryMap = {};
COUNTRIES.forEach((c) => (countryMap[c.code] = c.fr));
const countryLabel = (code) => countryMap[code] || code || "—";

const allColumns = [
  { key: "name", label: "Nom" },
  { key: "country", label: "Pays", render: (v) => countryLabel(v.country) },
  { key: "city", label: "Commune" },
  { key: "status", label: "Statut", render: (v) => <StatusBadge status={v.status} /> },
  { key: "visible", label: "Visible", render: (v) => <VisibilityDot status={v.status} /> },
  { key: "certificationLevel", label: "Certification", render: (v) => <CertificationIcon level={v.certificationLevel} /> },
];

export function VenuesScreen({ initialVenueId, onInitialVenueOpened, myUserId } = {}) {
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [drinksDirectory, setDrinksDirectory] = useState([]);
  const [activeFilter, setActiveFilter] = useState("total");
  const [pendingReportIds, setPendingReportIds] = useState(new Set());

  const refresh = async () => {
    setLoading(true);
    const [loadedVenues, reportIds] = await Promise.all([loadPublicVenues(), loadPendingReportEntityIds("venue")]);
    setVenues(loadedVenues);
    setPendingReportIds(reportIds);
    setLoading(false);
  };

  useEffect(() => {
    refresh();
    loadDrinksDirectory().then(setDrinksDirectory);
  }, []);

  // Ouvre directement la vraie fiche visée (ex. depuis une revendication cliquée) une fois le
  // vrai répertoire chargé.
  useEffect(() => {
    if (initialVenueId && venues.length > 0) {
      const v = venues.find((x) => x.id === initialVenueId);
      if (v) {
        setSelected(v);
        onInitialVenueOpened?.();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVenueId, venues]);

  // Vraie fiche marquée hasPendingReport dès qu'elle a au moins un vrai signalement (suggestion
  // de modification, erreur signalée, ou toute autre raison) encore en attente — alimente le
  // bloc "Modifications suggérées" et son vrai filtre cliquable.
  const venuesWithReports = venues.map((v) => ({ ...v, hasPendingReport: pendingReportIds.has(v.id) }));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <PageTitle>Lieux</PageTitle>
        <button onClick={refresh} title="Rafraîchir" aria-label="Rafraîchir" style={{ background: "none", border: "2px solid #28405C", borderRadius: "8px", padding: "8px 14px", color: "#F2F2E8", cursor: "pointer", fontSize: "26px", lineHeight: 1, display: "flex", alignItems: "center" }}>
          ⟳
        </button>
      </div>
      {loading ? (
        <p style={{ color: "#8792A6" }}>Chargement...</p>
      ) : (
        <>
          <DetailedStatsCounterBar items={venuesWithReports} activeFilter={activeFilter} onFilterChange={setActiveFilter} getCountry={(v) => countryLabel(v.country)} />
          <DataTable
            items={applyStatFilter(venuesWithReports, activeFilter, (v) => countryLabel(v.country))}
            allColumns={allColumns}
            forcedKeys={["name", "status"]}
            defaultVisibleKeys={["name", "country", "city", "status", "visible", "certificationLevel"]}
            storageKey="etablissements"
            onRowClick={setSelected}
            onAdd={() => setCreating(true)}
            addLabel="Nouveau lieu"
            searchPlaceholder="Rechercher Lieux"
            extraSearchFields={alternateNameSearchFields}
            filterKey={activeFilter}
          />
        </>
      )}
      {(selected || creating) && (
        <VenueDetailPanel
          venue={selected}
          drinksDirectory={drinksDirectory}
          myUserId={myUserId}
          onClose={() => {
            setSelected(null);
            setCreating(false);
          }}
          onMenuSaved={(id, menu, pdfPatch) => setVenues((prev) => prev.map((v) => (v.id === id ? { ...v, menu, ...(pdfPatch || {}) } : v)))}
          onSaved={(updated) => {
            const wasCreating = creating;
            setSelected(null);
            setCreating(false);
            if (updated) setVenues((prev) => (wasCreating ? [...prev, updated] : prev.map((v) => (v.id === updated.id ? updated : v))));
            else setVenues((prev) => prev.filter((v) => v.id !== selected.id));
          }}
        />
      )}
    </div>
  );
}
