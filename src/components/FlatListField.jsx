import React, { useMemo } from "react";
import { FlatListEditor } from "./FlatListEditor.jsx";
import { SelectedListChips } from "./SelectedListChips.jsx";
import { useCustomListItems } from "./useCustomListItems.js";
import { useCustomListOrder } from "./useCustomListOrder.js";
import { orderedItems } from "../data/customLists.js";
import {
  createCustomListItem,
  saveCustomListItem,
  countDrinksWithListItem,
  deleteCustomListItem,
  countVenuesWithListItem,
  deleteVenueListItem,
  countProducersWithListItem,
  deleteProducerListItem,
  countBrandsWithListItem,
  deleteBrandListItem,
  countShopsWithListItem,
  deleteShopListItem,
  countEventsWithListItem,
  deleteEventListItem,
  countDrinksWithSoftStyle,
  deleteSoftStyle,
  countDrinksWithWineStyle,
  deleteWineStyle,
  countDrinksWithSpiritStyle,
  deleteSpiritStyle,
  countDrinksWithHotStyle,
  deleteHotStyle,
  countDrinksWithCocktailStyle,
  deleteCocktailStyle,
  countDrinksWithSoftCharacteristic,
  deleteSoftCharacteristic,
  countDrinksWithCocktailCharacteristic,
  deleteCocktailCharacteristic,
  countDrinksWithHotCharacteristic,
  deleteHotCharacteristic,
  countDrinksWithSnackCharacteristic,
  deleteSnackCharacteristic,
  countDrinksWithDerivative,
  deleteDerivative,
  saveCustomListOrder,
} from "../data/sharedDirectories.js";

// Où une liste compte et supprime ses éléments : dans les lieux, dans les producteurs, dans les marques, dans les shops, dans les événements, dans les softs, dans les vins, dans les spiritueux, dans les boissons chaudes, dans les cocktails / mocktails, dans les caractéristiques des softs, dans les caractéristiques des cocktails / mocktails, dans les caractéristiques des boissons chaudes, dans les caractéristiques des snacks, dans les dérivés des bières, ou (par défaut) dans les produits.
const SOURCES = {
  venues: { count: countVenuesWithListItem, remove: deleteVenueListItem },
  producers: { count: countProducersWithListItem, remove: deleteProducerListItem },
  brands: { count: countBrandsWithListItem, remove: deleteBrandListItem },
  shops: { count: countShopsWithListItem, remove: deleteShopListItem },
  events: { count: countEventsWithListItem, remove: deleteEventListItem },
  soft_styles: { count: countDrinksWithSoftStyle, remove: deleteSoftStyle },
  wine_styles: { count: countDrinksWithWineStyle, remove: deleteWineStyle },
  spirit_styles: { count: countDrinksWithSpiritStyle, remove: deleteSpiritStyle },
  hot_styles: { count: countDrinksWithHotStyle, remove: deleteHotStyle },
  cocktail_styles: { count: countDrinksWithCocktailStyle, remove: deleteCocktailStyle },
  soft_characteristics: { count: countDrinksWithSoftCharacteristic, remove: deleteSoftCharacteristic },
  cocktail_characteristics: { count: countDrinksWithCocktailCharacteristic, remove: deleteCocktailCharacteristic },
  hot_characteristics: { count: countDrinksWithHotCharacteristic, remove: deleteHotCharacteristic },
  snack_characteristics: { count: countDrinksWithSnackCharacteristic, remove: deleteSnackCharacteristic },
  // Dérivés des bières (« beer_derivative »), des spiritueux (« spirit_derivative ») et des thés / infusions (« tea_derivative ») : même colonne, mêmes fonctions SQL (la liste est un paramètre).
  derivatives: { count: countDrinksWithDerivative, remove: deleteDerivative },
};
const PRODUCT_SOURCE = { count: countDrinksWithListItem, remove: deleteCustomListItem };
// La source d'une liste (aussi lue par GroupedListField, pour les listes à groupes).
export const listSource = (list) => SOURCES[list.source] || PRODUCT_SOURCE;

// Un champ dont la liste se modifie depuis la gestion : accords alimentaires (étiquettes, plusieurs choix), moment /
// occasion et verre recommandé (liste déroulante, un seul choix) de la fiche produit ; moyens de paiement et types
// d'établissement (étiquettes), aménités (cases à cocher) de la fiche lieu ; type et profil du producteur (étiquettes) de la
// fiche producteur ; classification et type de marque (étiquettes) de la fiche marque. Les modifications de la liste et son ordre sont lus à l'ouverture de la section. Une liste de la fiche
// lieu (`list.source === "venues"`) compte et supprime dans les lieux, une liste de la fiche producteur (`"producers"`) dans les
// producteurs, une liste de la fiche marque (`"brands"`) dans les marques, une autre dans les produits.
//   list         : la liste (FOOD_PAIRING_LIST, PAYMENT_LIST, AMENITY_LIST…, voir customLists.js)
//   label        : le titre du champ (facultatif : la section qui l'entoure peut déjà le porter)
//   variant      : "pills" (étiquettes, `selected` = tableau de codes, `onToggle`), "rows" (tableau : une case, le nom et,
//                  pour une liste avec `energy`, sa valeur d'énergie ; mêmes propriétés), "checkboxes" (cases à cocher, mêmes
//                  propriétés) ou "select" (`value` = un code, `onChange`)
//   compact      : faux pour les étiquettes de la fiche lieu (voir FlatListEditor)
//   onAdded(item): un élément vient d'être ajouté (le parent le sélectionne pour ce produit)
//   onDeleted(code): un élément vient d'être supprimé (le parent le retire de ce produit)
//   onSelectedReorder(codes) : (variante "rows", liste avec `productOrder`, les dérivés) le nouvel ordre des codes cochés du produit (flèches du tableau)
//   rowValues    : (variante "rows", liste avec `volume`) { values: { code: texte }, onChange(code, texte) } — une saisie PAR PRODUIT sur chaque
//                  ligne cochée du tableau (le volume du verre d'un dérivé de spiritueux) ; facultatif
//   rowKcal      : (variante "rows", liste avec `kcal`) { values: { code: texte }, onChange(code, texte) } — l'énergie (kcal/100ml) d'un dérivé, une saisie PAR
//                  PRODUIT sur chaque ligne cochée du tableau ; facultatif
//   chips        : { codes, ariaLabel } pour montrer les éléments cochés sur une ligne au-dessus du champ (facultatif)
//   framed       : encadre le champ lui-même (les étiquettes cochées restent au-dessus du cadre)
//   labelStyle, fieldStyle : styles de la fiche
export function FlatListField({ list, label, variant, compact, value, selected, onChange, onToggle, onSelectedReorder, onAdded, onDeleted, rowValues, rowKcal, chips, framed, labelStyle, fieldStyle }) {
  const [custom, setCustom, loaded] = useCustomListItems(list.key);
  const [order, setOrder] = useCustomListOrder(list.key, !!list.orderable);
  const items = useMemo(() => orderedItems(list, custom, order), [list, custom, order]);
  const source = listSource(list);
  const isSelect = variant === "select";
  const unknownValue = isSelect && value && !items.some((t) => t.code === value);

  const field = (
    <>
      {isSelect && (
        <select value={value} onChange={(e) => onChange(e.target.value)} style={fieldStyle}>
          <option value="">—</option>
          {items.map((t) => (
            <option key={t.code} value={t.code}>
              {t.fr}
            </option>
          ))}
          {unknownValue && <option value={value}>{loaded ? `${value} (inconnu)` : "…"}</option>}
        </select>
      )}
      <FlatListEditor
        list={list}
        custom={custom}
        onCustomChange={setCustom}
        order={order}
        onOrderChange={setOrder}
        onReorder={list.orderable ? (codes) => saveCustomListOrder(list.key, codes) : undefined}
        pills={variant === "pills"}
        rows={variant === "rows"}
        checkboxes={variant === "checkboxes"}
        compact={compact}
        selected={isSelect ? (value ? [value] : []) : selected}
        rowValues={rowValues}
        rowKcal={rowKcal}
        onToggle={onToggle}
        onSelectedReorder={onSelectedReorder}
        onAdded={onAdded}
        onDeleted={onDeleted}
        onCreate={(item) => createCustomListItem(list.key, item)}
        onSave={(item) => saveCustomListItem(list.key, item)}
        onCount={(code) => source.count(list.key, code)}
        onDelete={(item) => source.remove(list.key, item)}
      />
    </>
  );

  return (
    <div>
      {label && <label style={labelStyle}>{label}</label>}
      {chips && <SelectedListChips list={list} custom={custom} ready={loaded} codes={chips.codes} ariaLabel={chips.ariaLabel} />}
      {framed ? <div style={{ border: "2px solid #28405C", borderRadius: "8px", padding: "12px" }}>{field}</div> : field}
    </div>
  );
}
