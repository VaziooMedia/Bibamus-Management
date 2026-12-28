// ============================================================
// « Copier la carte d'un autre lieu » : ajoute à la carte du lieu
// courant les produits de la carte d'un autre lieu (jamais de
// remplacement). Les produits déjà présents (même fiche, même
// catégorie), dont la fiche a été supprimée ou saisis librement
// sont ignorés. Les prix copiés restent « à adapter » (rose).
// ============================================================
import React, { useState, useEffect, useMemo, useRef } from "react";
import { MENU_CATEGORIES } from "../constants.js";
import { loadPublicVenues } from "../data/sharedDirectories.js";
import { resolveMenuItem, nextId, normalizeForSearch } from "../utils.js";
import { entryCategoryOf, isGhostEntry, normalizeVolumes } from "./venueMenuHelpers.js";

const EMPTY = [];

export function VenueMenuCopyDialog({ currentVenueId, currentMenu, drinksDirectory, onCopy, onClose }) {
  const [venues, setVenues] = useState(null); // null = chargement
  const [query, setQuery] = useState("");
  const [source, setSource] = useState(null);
  const [checked, setChecked] = useState(() => new Set());
  const [result, setResult] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    let alive = true;
    loadPublicVenues().then((list) => {
      if (alive) setVenues(list.filter((v) => v.id !== currentVenueId && Array.isArray(v.menu) && v.menu.length > 0));
    });
    return () => {
      alive = false;
    };
  }, [currentVenueId]);

  const dirMap = useMemo(() => new Map(drinksDirectory.map((d) => [d.id, d])), [drinksDirectory]);

  // Déjà sur la carte courante : « fiche + catégorie ».
  const alreadyOn = useMemo(() => {
    const set = new Set();
    for (const raw of currentMenu) {
      if (!raw.fromDirectory || !raw.sourceDrinkId) continue;
      const master = dirMap.get(raw.sourceDrinkId);
      set.add(`${raw.sourceDrinkId}|${entryCategoryOf(raw, resolveMenuItem(raw, master ? [master] : EMPTY))}`);
    }
    return set;
  }, [currentMenu, dirMap]);

  // Ce que la carte du lieu choisi apporte, par catégorie, et ce qui sera ignoré.
  const analysis = useMemo(() => {
    if (!source) return null;
    const byCategory = {};
    let skipped = 0;
    for (const raw of source.menu) {
      if (!raw.fromDirectory || !raw.sourceDrinkId) {
        skipped++;
        continue;
      }
      const master = dirMap.get(raw.sourceDrinkId);
      const resolved = resolveMenuItem(raw, master ? [master] : EMPTY);
      if (!master || isGhostEntry(raw, resolved)) {
        skipped++;
        continue;
      }
      const cat = entryCategoryOf(raw, resolved);
      if (!MENU_CATEGORIES.includes(cat) || alreadyOn.has(`${raw.sourceDrinkId}|${cat}`)) {
        skipped++;
        continue;
      }
      (byCategory[cat] ||= []).push(raw);
    }
    return { byCategory, skipped };
  }, [source, dirMap, alreadyOn]);

  const chooseSource = (v) => {
    setSource(v);
    setResult(null);
  };
  // Toutes les catégories sont cochées d'office dès qu'un lieu est choisi.
  useEffect(() => {
    if (analysis) setChecked(new Set(Object.keys(analysis.byCategory)));
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedCount = analysis ? [...checked].reduce((n, cat) => n + (analysis.byCategory[cat]?.length || 0), 0) : 0;

  const doCopy = () => {
    const entries = [];
    for (const cat of MENU_CATEGORIES) {
      if (!checked.has(cat)) continue;
      for (const raw of analysis.byCategory[cat] || []) {
        let volumes = normalizeVolumes(raw).map((v) => ({ id: nextId(), cl: v.cl ?? null, price: v.price || 0, isDefault: !!v.isDefault }));
        if (volumes.length > 0 && !volumes.some((v) => v.isDefault)) volumes = volumes.map((v, i) => (i === 0 ? { ...v, isDefault: true } : v));
        entries.push({ id: nextId(), fromDirectory: true, sourceDrinkId: raw.sourceDrinkId, menuCategory: cat, servingMode: raw.servingMode || "", volumes });
      }
    }
    onCopy(entries);
    setResult({ added: entries.length, skipped: analysis.skipped });
  };

  const q = normalizeForSearch(query.trim());
  const filtered = (venues || []).filter((v) => !q || normalizeForSearch(v.name).includes(q) || normalizeForSearch(v.city).includes(q) || normalizeForSearch(v.village).includes(q));

  const linkBtn = { background: "none", border: "none", color: "#8792A6", fontSize: "12px", cursor: "pointer", padding: 0 };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 110 }}>
      <div style={{ width: "min(520px, 94vw)", maxHeight: "80vh", display: "flex", flexDirection: "column", background: "#0D1B2A", border: "2px solid #28405C", borderRadius: "12px", padding: "18px 20px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", fontWeight: 800, fontSize: "16px", fontFamily: "'Urbanist', sans-serif" }}>
            <span style={{ width: "4px", height: "16px", background: "#39FF66", borderRadius: "2px", display: "inline-block" }} />
            Copier la carte d'un autre lieu
          </div>
          <button onClick={onClose} aria-label="Fermer" style={{ background: "none", border: "none", color: "#8792A6", fontSize: "18px", cursor: "pointer", padding: 0 }}>
            ✕
          </button>
        </div>

        {result ? (
          <div>
            <p style={{ fontSize: "13px", color: "#F2F2E8", margin: "0 0 6px 0" }}>
              {result.added} produit{result.added !== 1 ? "s" : ""} ajouté{result.added !== 1 ? "s" : ""} à la carte.
            </p>
            {result.skipped > 0 && (
              <p style={{ fontSize: "12.5px", color: "#8792A6", margin: "0 0 14px 0" }}>
                {result.skipped} ignoré{result.skipped !== 1 ? "s" : ""} (déjà sur la carte, fiche supprimée ou saisie libre).
              </p>
            )}
            <button onClick={onClose} style={{ background: "#39FF66", border: "none", borderRadius: "8px", padding: "8px 16px", fontWeight: 700, fontSize: "13px", color: "#0D1B2A", cursor: "pointer" }}>
              Terminé
            </button>
          </div>
        ) : !source ? (
          <>
            <input
              ref={searchRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un lieu (nom ou commune)..."
              style={{ padding: "9px 12px", borderRadius: "8px", border: "2px solid #28405C", fontSize: "14px", width: "100%", marginBottom: "10px", background: "#16273D", color: "#F2F2E8", boxSizing: "border-box" }}
            />
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
              {venues === null && <p style={{ fontSize: "12.5px", color: "#8792A6", margin: 0 }}>Chargement...</p>}
              {venues !== null && filtered.length === 0 && <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", margin: 0 }}>{venues.length === 0 ? "Aucun autre lieu n'a de carte pour l'instant." : "Aucun résultat."}</p>}
              {filtered.map((v) => (
                <button
                  key={v.id}
                  onClick={() => chooseSource(v)}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", textAlign: "left", background: "#16273D", border: "2px solid #28405C", borderRadius: "8px", padding: "9px 12px", color: "#F2F2E8", cursor: "pointer", fontSize: "13px" }}
                >
                  <span style={{ minWidth: 0 }}>
                    <span style={{ fontWeight: 700 }}>{v.name}</span>
                    {(v.city || v.village) && <span style={{ color: "#8792A6", marginLeft: "8px", fontSize: "12px" }}>{v.village || v.city}</span>}
                  </span>
                  <span style={{ color: "#8792A6", fontSize: "12px", flexShrink: 0 }}>
                    {v.menu.length} produit{v.menu.length !== 1 ? "s" : ""}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <span style={{ fontWeight: 700, fontSize: "14px" }}>{source.name}</span>
              <button onClick={() => setSource(null)} style={linkBtn}>
                ← Autre lieu
              </button>
            </div>
            {Object.keys(analysis.byCategory).length === 0 ? (
              <p style={{ fontSize: "12.5px", color: "#8792A6", fontStyle: "italic", margin: 0 }}>Rien à copier : tous les produits de cette carte sont déjà sur celle-ci (ou n'ont plus de fiche).</p>
            ) : (
              <>
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", marginBottom: "12px" }}>
                  {MENU_CATEGORIES.filter((cat) => analysis.byCategory[cat]).map((cat) => (
                    <label key={cat} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={checked.has(cat)}
                        onChange={(e) =>
                          setChecked((prev) => {
                            const next = new Set(prev);
                            e.target.checked ? next.add(cat) : next.delete(cat);
                            return next;
                          })
                        }
                      />
                      <span style={{ flex: 1 }}>{cat}</span>
                      <span style={{ color: "#8792A6", fontSize: "12px" }}>{analysis.byCategory[cat].length}</span>
                    </label>
                  ))}
                </div>
                <p style={{ fontSize: "12px", color: "#8792A6", margin: "0 0 12px 0" }}>
                  Les prix sont repris tels quels, en rose : à adapter.
                  {analysis.skipped > 0 && ` ${analysis.skipped} produit${analysis.skipped !== 1 ? "s" : ""} ignoré${analysis.skipped !== 1 ? "s" : ""} (déjà sur la carte, fiche supprimée ou saisie libre).`}
                </p>
                <div>
                  <button
                    onClick={doCopy}
                    disabled={selectedCount === 0}
                    style={{ background: "#39FF66", border: "none", borderRadius: "8px", padding: "9px 16px", fontWeight: 700, fontSize: "13px", color: "#0D1B2A", cursor: "pointer", opacity: selectedCount === 0 ? 0.5 : 1 }}
                  >
                    Ajouter {selectedCount} produit{selectedCount !== 1 ? "s" : ""}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
