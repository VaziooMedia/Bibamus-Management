import React, { useState, useEffect } from "react";
import { PageTitle } from "./PageTitle.jsx";
import { BibaName } from "./BibaName.jsx";
import { NavIcon } from "./icons.jsx";
import { FortuneWheelGamePage } from "./FortuneWheelGamePage.jsx";
import { FizzSettingsPage, FizzToken, WalletName } from "./FizzSettingsPage.jsx";
import { PlayGameGroupsSection } from "./PlayGameGroupsSection.jsx";
import {
  PLAY_GAMES,
  PLAY_GAME_STATUSES,
  PLAY_GAME_NAME_MAX,
  PLAY_GAME_SUBTITLE_MAX,
  loadPlayGames,
  savePlayGameStatus,
  savePlayGameName,
  savePlayGameSubtitle,
  savePlayGamePlayers,
  reorderPlayGames,
  loadPlayGameGroups,
  groupedGameKeys,
  gameGroupId,
  hasGroupColumn,
  keysAfterDrop,
  keysAfterMove,
  gameName,
  gameSubtitle,
  gamePlayersText,
  parsePlayers,
  formatPlayers,
} from "../data/playGames.js";

// Fonctionnalités → BibaPlay : la liste des jeux de BibaPlay dans l'app (Predict, The Coin Flip, The Lucky Spin, The Dice Roll, The Number Draw, The Fortune Wheel, The Checkers Game, BibaNox, BarLife).
// Cette page ne porte que les réglages communs à tous les jeux. Un jeu qui a des réglages à lui (`page: true` dans PLAY_GAMES) a un petit crayon sur son bloc, qui ouvre la page du jeu
// (PLAY_GAME_PAGES) ; elle remplace cet écran tant qu'elle est ouverte et y ramène à la fermeture. Aujourd'hui : The Fortune Wheel (ses roulettes, FortuneWheelGamePage).
// Même fonctionnement que Fonctionnalités → Affichage. Pour chaque jeu : son état (Actif, Grisé avec le badge « Soon » et non cliquable, ou Masqué), sa place dans la liste
// (glisser-déposer), son nom, son texte explicatif et le nombre de joueurs possible (« 4 » ou « 1-12 »), pour tous les pays à la fois. Tout est dans la table `play_games`
// (voir bibamus-web/docs/DATABASE.md, « Liste des jeux de BibaPlay »). Les états et les places s'enregistrent tout de suite (au clic, ou au lâcher du bloc glissé) ;
// le nom, le texte et le nombre de joueurs avec « Enregistrer » (ou Entrée). L'app voit les changements à sa prochaine ouverture de la liste. Le nombre de joueurs n'est pas
// encore utilisé par l'app (il sera construit après).
// En haut, comme dans l'app, la ligne « FizzWallet » (elle ne se déplace pas) : son crayon ouvre les montants des Fizz (FizzSettingsPage).
// LES CATÉGORIES (script SQL 11) : en haut, la section « Catégories » (PlayGameGroupsSection : les onglets de la liste de l'app, leur ordre, leur nom) ; puis les jeux, rangés par catégorie dans l'ordre des onglets
// (une catégorie = un titre et ses jeux ; « Autres » = les jeux sans catégorie, seulement s'il y en a). Un jeu se glisse-dépose à l'intérieur de SA catégorie (son ordre dans l'onglet de l'app) ; le choix « Catégorie »
// de son bloc le change de catégorie (il se met en dernier dans la nouvelle). Tant que le script SQL 11 n'a pas été lancé (table ou colonne absente), la page reste la liste à plat d'avant, avec le problème écrit en rouge.
// L'aperçu montre les onglets comme l'app (la rangée n'apparaît qu'avec deux onglets ou plus ; un onglet sans jeu visible n'existe pas).

// Les pages des jeux qui ont des réglages à eux : clé du jeu → son écran (reçoit `title`, le nom du jeu, et `onBack`). Un nouveau jeu avec sa page : son écran ici et `page: true` dans PLAY_GAMES.
const PLAY_GAME_PAGES = { fortune: FortuneWheelGamePage };

const CARD = "#16273D";
const BORDER = "#28405C";
const INK = "#F2F2E8";
const MUTED = "#8792A6";
const GREEN = "#39FF66";
const RED = "#FF3B4E";
const BG = "#0D1B2A";
const PAPER = "#08131F";

const inputStyle = { boxSizing: "border-box", padding: "7px 10px", borderRadius: "8px", border: `2px solid ${BORDER}`, background: BG, color: INK, fontSize: "13px" };
const primaryButton = { background: GREEN, border: "none", borderRadius: "8px", padding: "7px 12px", fontWeight: 700, fontSize: "12px", color: BG, cursor: "pointer", flexShrink: 0 };

// État d'un jeu : celui de la table, sinon celui que l'app affiche par défaut quand la ligne manque.
const statusOf = (games, key) => (games[key] && games[key].status) || (PLAY_GAMES.find((g) => g.key === key) || {}).fallback || "active";

// Aperçu en petit de la liste des jeux de l'app, dans l'état réglé : jeux masqués absents, jeux grisés assombris avec « Soon », et les onglets (catégories) comme dans l'app : un onglet par catégorie qui a
// au moins un jeu visible, « Autres » pour les jeux sans catégorie, pas de rangée avec un seul onglet ; un toucher sur un onglet montre ses jeux.
function PhonePreview({ games, groups }) {
  const [tab, setTab] = useState(null);
  const blocks = groupedGameKeys(games, groups)
    .map((b) => ({ ...b, id: b.group ? b.group.id : "autres", label: b.group ? b.group.name : "Autres", keys: b.keys.filter((k) => statusOf(games, k) !== "hidden") }))
    .filter((b) => b.keys.length > 0);
  const tabbed = blocks.length > 1;
  const active = blocks.find((b) => b.id === tab) || blocks[0];
  const shown = (tabbed ? active.keys : blocks.flatMap((b) => b.keys)).map((k) => PLAY_GAMES.find((g) => g.key === k));
  const cardStyle = { background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "14px 16px", boxSizing: "border-box" };
  return (
    <div>
      <div style={{ fontSize: "12.5px", color: MUTED, fontWeight: 600, marginBottom: "6px" }}>Aperçu de la liste (téléphone)</div>
      <div style={{ width: "100%", maxWidth: "390px", boxSizing: "border-box", background: PAPER, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "20px" }}>
        <div style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "22px", marginBottom: "6px" }}>
          <span style={{ color: INK }}>Biba</span>
          <span style={{ color: GREEN }}>Play</span>
        </div>
        <p style={{ margin: "0 0 16px", fontSize: "12px", color: MUTED }}>Jeux et défis autour d'un verre, entre amis.</p>
        {tabbed && (
          <div data-preview-tabs style={{ display: "flex", gap: "6px", overflowX: "auto", margin: "0 0 16px", paddingBottom: "2px" }}>
            {blocks.map((b) => {
              const on = b.id === active.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  data-preview-tab={b.id}
                  data-active={on ? "1" : "0"}
                  onClick={() => setTab(b.id)}
                  style={{ flexShrink: 0, cursor: "pointer", borderRadius: "999px", padding: "5px 12px", fontWeight: 700, fontSize: "11.5px", border: `2px solid ${on ? GREEN : BORDER}`, background: on ? GREEN : "transparent", color: on ? BG : INK }}
                >
                  {b.label}
                </button>
              );
            })}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {shown.map((g) => {
            const grey = statusOf(games, g.key) !== "active";
            return (
              <div key={g.key} data-preview-game={g.key} data-grey={grey ? "1" : "0"} style={{ position: "relative" }}>
                <div style={{ ...cardStyle, opacity: grey ? 0.55 : 1 }}>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: INK }}>{gameName(games, g.key)}</div>
                  <div style={{ fontSize: "12px", color: MUTED, marginTop: "2px" }}>{gameSubtitle(games, g.key)}</div>
                </div>
                {grey && (
                  <span style={{ position: "absolute", top: "-7px", right: "12px", background: BORDER, color: "#ef007c", fontSize: "9px", fontWeight: 700, letterSpacing: "0.04em", padding: "3px 8px", borderRadius: "999px" }}>Soon</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Les trois états d'un jeu : un choix à la fois.
function StatusChoice({ game, current, busy, onPick }) {
  return (
    <div role="radiogroup" aria-label={`État de ${game.name}`} style={{ display: "inline-flex", border: `2px solid ${BORDER}`, borderRadius: "10px", overflow: "hidden", flexShrink: 0 }}>
      {PLAY_GAME_STATUSES.map((s) => {
        const selected = current === s.value;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={busy}
            title={s.help}
            onClick={() => !selected && onPick(s.value)}
            style={{
              border: "none",
              padding: "8px 14px",
              fontWeight: 700,
              fontSize: "12.5px",
              cursor: busy ? "wait" : selected ? "default" : "pointer",
              background: selected ? s.color : "transparent",
              color: selected ? BG : INK,
            }}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

// La poignée de glisser-déposer d'un bloc : on l'attrape pour le déplacer dans la liste (l'image glissée est le bloc entier).
function DragHandle({ game, disabled, onStart, onEnd }) {
  return (
    <span
      data-drag-handle={game.key}
      role="img"
      aria-label={`Déplacer ${game.name}`}
      title={disabled ? undefined : "Glisser pour changer la place"}
      draggable={!disabled}
      onDragStart={(e) => onStart(e, game)}
      onDragEnd={onEnd}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "26px", height: "40px", flexShrink: 0, cursor: disabled ? "default" : "grab", opacity: disabled ? 0.35 : 1, touchAction: "none" }}
    >
      <svg width="14" height="22" viewBox="0 0 14 22" aria-hidden="true">
        {[3, 11, 19].map((y) => (
          <g key={y} fill={MUTED}>
            <circle cx="3.5" cy={y} r="2" />
            <circle cx="10.5" cy={y} r="2" />
          </g>
        ))}
      </svg>
    </span>
  );
}

// Le nom d'un jeu : un champ qui montre le nom en cours (celui d'origine tant qu'on n'en a pas mis un autre), écrit comme un titre ; sa largeur suit son contenu. « Enregistrer »
// n'apparaît que si le nom a changé ; Entrée enregistre, Échap annule. Vider le champ (ou remettre le nom d'origine) rend le nom d'origine.
function NameField({ game, games, busy, onSave }) {
  const current = gameName(games, game.key);
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const dirty = draft.trim() !== current;
  const save = async () => {
    if (!dirty || busy) return;
    // Champ vidé alors que le nom d'origine est déjà en place : rien à écrire, on remet seulement le nom.
    const target = draft.trim() || game.name;
    if (target === current) {
      setDraft(current);
      return;
    }
    const result = await onSave(game, draft);
    if (result && result.game) setDraft(gameName({ [game.key]: result.game }, game.key));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setDraft(current);
        }}
        maxLength={PLAY_GAME_NAME_MAX}
        aria-label={`Nom de ${game.name}`}
        style={{ ...inputStyle, width: `${Math.max(draft.length, 6) + 3}ch`, maxWidth: "100%", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", padding: "4px 10px" }}
      />
      {dirty && (
        <button type="button" onClick={save} disabled={busy} style={primaryButton}>
          Enregistrer
        </button>
      )}
    </div>
  );
}

// Le texte explicatif d'un jeu : un champ qui montre le texte en cours (celui d'origine tant qu'on n'en a pas mis un autre). « Enregistrer » n'apparaît que
// si le texte a changé ; Entrée enregistre, Échap annule. Vider le champ (ou remettre le texte d'origine) rend le texte d'origine.
function SubtitleField({ game, games, busy, onSave }) {
  const current = gameSubtitle(games, game.key);
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const dirty = draft.trim() !== current;
  const save = async () => {
    if (!dirty || busy) return;
    // Champ vidé alors que le texte d'origine est déjà en place : rien à écrire, on remet seulement le texte.
    const target = draft.trim() || game.subtitle;
    if (target === current) {
      setDraft(current);
      return;
    }
    const result = await onSave(game, draft);
    if (result && result.game) setDraft(gameSubtitle({ [game.key]: result.game }, game.key));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", minWidth: 0, maxWidth: "400px" }}>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setDraft(current);
        }}
        maxLength={PLAY_GAME_SUBTITLE_MAX}
        placeholder={game.subtitle}
        aria-label={`Texte explicatif de ${game.name}`}
        style={{ ...inputStyle, flex: "1 1 auto", minWidth: 0 }}
      />
      {dirty && (
        <button type="button" onClick={save} disabled={busy} style={primaryButton}>
          Enregistrer
        </button>
      )}
    </div>
  );
}

// Le nombre de joueurs possible : « 4 » (nombre fixe) ou « 1-12 » (de 1 à 12) ; vide = non précisé. La largeur du champ suit son contenu. « Enregistrer » n'apparaît que si
// la valeur a changé ; Entrée enregistre, Échap annule ; une valeur illisible est refusée avec une courte phrase.
function PlayersField({ game, games, busy, onSave }) {
  const current = gamePlayersText(games, game.key);
  const [draft, setDraft] = useState(current);
  const [problem, setProblem] = useState(null);
  useEffect(() => {
    setDraft(current);
    setProblem(null);
  }, [current]);
  const dirty = draft.trim() !== current;
  const save = async () => {
    if (!dirty || busy) return;
    const parsed = parsePlayers(draft);
    if (parsed.error) {
      setProblem(parsed.error);
      return;
    }
    // Ex. « 1 - 12 » alors que « 1-12 » est déjà en place : rien à écrire, on remet seulement le texte.
    if (formatPlayers(parsed.min, parsed.max) === current) {
      setDraft(current);
      setProblem(null);
      return;
    }
    setProblem(null);
    const result = await onSave(game, draft);
    if (result && result.game) setDraft(gamePlayersText({ [game.key]: result.game }, game.key));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
      <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>
        Joueurs
        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setDraft(current);
              setProblem(null);
            }
          }}
          maxLength={7}
          inputMode="numeric"
          aria-label={`Nombre de joueurs de ${game.name}`}
          style={{ ...inputStyle, width: `${Math.max(draft.length, 3) + 3}ch`, textAlign: "center" }}
        />
      </label>
      {dirty && (
        <button type="button" onClick={save} disabled={busy} style={primaryButton}>
          Enregistrer
        </button>
      )}
      {problem && (
        <span role="alert" style={{ color: RED, fontSize: "12px" }}>
          {problem}
        </span>
      )}
    </div>
  );
}

// La catégorie d'un jeu (son onglet dans l'app) : un choix parmi les catégories, ou « Autres » (pas de catégorie). Changer de catégorie met le jeu en dernier dans la nouvelle ; c'est enregistré tout de suite.
function CategoryField({ game, groups, value, busy, onPick }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: MUTED, fontWeight: 600 }}>
      Catégorie
      <select
        data-game-category={game.key}
        value={value}
        disabled={busy}
        onChange={(e) => onPick(e.target.value)}
        aria-label={`Catégorie de ${game.name}`}
        style={{ ...inputStyle, padding: "5px 8px", fontSize: "13px", maxWidth: "100%", cursor: busy ? "wait" : "pointer" }}
      >
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
        <option value="">Autres</option>
      </select>
    </label>
  );
}

// Le petit triangle vert fluo (pointe vers la droite) devant le titre d'une catégorie dans la liste des jeux.
function GroupArrow() {
  return (
    <svg data-group-arrow width="8" height="10" viewBox="0 0 8 10" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M1.2 1.2 L6.8 5 L1.2 8.8 Z" fill={GREEN} stroke={GREEN} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function PlayGamesScreen() {
  const [games, setGames] = useState(null); // { [clé]: ligne } | null
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [savedKey, setSavedKey] = useState(null);
  const [moving, setMoving] = useState(false);
  const [dragKey, setDragKey] = useState(null); // bloc en cours de glissement
  const [overKey, setOverKey] = useState(null); // bloc survolé : le trait vert montre où il ira
  const [gamePage, setGamePage] = useState(null); // la page d'un jeu ouverte (clé du jeu) | null
  const [walletPage, setWalletPage] = useState(false); // la page des montants des Fizz
  const [lastGamePage, setLastGamePage] = useState(null); // le jeu dont on revient : son bloc est remis à l'écran
  const [groups, setGroups] = useState(null); // les catégories [lignes dans l'ordre] | null tant qu'elles ne sont pas lues (ou illisibles : voir groupsError)
  const [groupsError, setGroupsError] = useState(null);

  useEffect(() => {
    loadPlayGames().then((r) => {
      if (r.error) setLoadError(r.error);
      else setGames(r.games);
    });
  }, []);
  useEffect(() => {
    loadPlayGameGroups().then((r) => {
      if (r.error) setGroupsError(r.error);
      else setGroups(r.groups);
    });
  }, []);

  // Une écriture d'une ligne : renvoie le résultat pour que le champ se remette au texte enregistré.
  const run = async (game, write, what) => {
    setBusyKey(game.key);
    setActionError(null);
    setSavedKey(null);
    const result = await write();
    setBusyKey(null);
    if (result.error) {
      setActionError(`Impossible d'enregistrer ${what} de « ${gameName(games, game.key)} » : ${result.error}`);
      return result;
    }
    setGames((prev) => ({ ...prev, [game.key]: result.game }));
    setSavedKey(game.key);
    return result;
  };
  const pick = (game, status) => run(game, () => savePlayGameStatus(game.key, status), "l'état");
  const saveName = (game, text) => run(game, () => savePlayGameName(game.key, text), "le nom");
  const saveSubtitle = (game, text) => run(game, () => savePlayGameSubtitle(game.key, text), "le texte");
  const savePlayers = (game, text) => run(game, () => savePlayGamePlayers(game.key, text), "le nombre de joueurs");

  // Glisser-déposer : le bloc lâché prend la place du bloc survolé (les autres se décalent). Si une des écritures échoue alors que d'autres sont passées,
  // on relit la table pour afficher l'état réel.
  const startDrag = (e, game) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", game.key); // Firefox ne lance le glissement qu'avec une donnée
    const rowEl = e.currentTarget.closest("[data-game-row]");
    if (rowEl) e.dataTransfer.setDragImage(rowEl, 20, 20);
    setDragKey(game.key);
    setActionError(null);
    setSavedKey(null);
  };
  const endDrag = () => {
    setDragKey(null);
    setOverKey(null);
  };
  // Écrit un nouvel ordre de tous les jeux (et, si `groupChange`, la nouvelle catégorie d'un jeu) ; met la page à jour, ou relit la table si une écriture a échoué alors que d'autres sont passées.
  const applyOrder = async (keys, movedKey, groupChange, what) => {
    setMoving(true);
    const result = await reorderPlayGames(games, keys, groupChange);
    if (result.error) {
      setActionError(`Impossible de ${what} « ${gameName(games, movedKey)} » : ${result.error}`);
      if (result.partial) {
        const fresh = await loadPlayGames();
        if (fresh.games) setGames(fresh.games);
      }
      setMoving(false);
      return;
    }
    setGames((prev) => {
      const next = { ...prev };
      result.games.forEach((row) => {
        next[row.game_key] = row;
      });
      return next;
    });
    setSavedKey(movedKey);
    setMoving(false);
  };
  const dropOn = async (targetKey) => {
    const fromKey = dragKey;
    endDrag();
    if (!fromKey || fromKey === targetKey) return;
    const keys = keysAfterDrop(games, categoriesOn ? groups : null, fromKey, targetKey); // null : pas la même catégorie (le lâcher n'est pas permis)
    if (!keys) return;
    await applyOrder(keys, fromKey, null, "déplacer");
  };
  // Le choix « Catégorie » d'un jeu : il passe dans la nouvelle catégorie, en dernière place.
  const changeGroup = async (game, groupId) => {
    if (groupId === (gameGroupId(games, game.key, groups) || "")) return;
    setActionError(null);
    setSavedKey(null);
    await applyOrder(keysAfterMove(games, groups, game.key, groupId || null), game.key, { key: game.key, groupId: groupId || null }, "changer la catégorie de");
  };
  // Une catégorie supprimée : ses jeux n'ont plus de catégorie (la base le fait d'elle-même), la page en fait autant.
  const groupDeleted = (id) => {
    setGames((prev) => Object.fromEntries(Object.entries(prev).map(([k, row]) => [k, row && row.group_id === id ? { ...row, group_id: null } : row])));
  };

  const missing = games ? PLAY_GAMES.filter((g) => !games[g.key]) : [];
  const categoriesOn = Boolean(games && groups !== null && hasGroupColumn(games)); // les catégories sont là (script SQL 11 lancé) : sinon, la liste à plat d'avant
  const sections = games ? groupedGameKeys(games, categoriesOn ? groups : null) : [];

  // Au retour d'une page de jeu : le bloc du jeu est remis à l'écran.
  useEffect(() => {
    if (gamePage || !lastGamePage) return;
    const el = document.querySelector(`[data-game-row="${lastGamePage}"]`);
    if (el) el.scrollIntoView({ block: "center" });
  }, [gamePage, lastGamePage]);

  if (walletPage) return <FizzSettingsPage onBack={() => setWalletPage(false)} />;

  if (gamePage && PLAY_GAME_PAGES[gamePage]) {
    const GamePage = PLAY_GAME_PAGES[gamePage];
    return (
      <GamePage
        key={gamePage}
        title={gameName(games, gamePage)}
        onBack={() => {
          setLastGamePage(gamePage);
          setGamePage(null);
        }}
      />
    );
  }

  // La ligne « FizzWallet » (fixe, elle ne se déplace pas) et un bloc de jeu ; `blockKeys` : les jeux de la même catégorie, dans l'ordre (pour le trait vert du glisser-déposer).
  const walletRow = (
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: "12px", background: CARD, border: `2px solid ${GREEN}`, borderRadius: "12px", padding: "12px 16px" }}>
        <FizzToken size={24} />
        <span style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "17px", color: INK }}><WalletName /></span>
        <button type="button" data-open-wallet onClick={() => setWalletPage(true)} disabled={moving || busyKey !== null} aria-label="Régler les montants des Fizz" title="Régler les montants" style={{ position: "absolute", top: "8px", right: "10px", background: "none", border: "none", cursor: "pointer", padding: "4px 6px", display: "inline-flex" }}>
          <NavIcon name="pencil" size={17} color={MUTED} />
        </button>
      </div>
  );
  const renderRow = (g, index, blockKeys) => {
    // Le trait vert (hors du bloc, sans décaler la liste) : au-dessus si le bloc glissé vient d'en dessous, en dessous s'il vient d'au-dessus.
    const dragIndex = dragKey ? blockKeys.indexOf(dragKey) : -1;
    const showLine = dragKey && overKey === g.key && dragKey !== g.key;
    const line = showLine ? (index < dragIndex ? `0 -4px 0 0 ${GREEN}` : `0 4px 0 0 ${GREEN}`) : "none";
    const busy = busyKey === g.key || moving;
    return (
      <div
        key={g.key}
        data-game-row={g.key}
        onDragOver={(e) => {
          if (!dragKey || dragKey === g.key || !blockKeys.includes(dragKey)) return; // un jeu ne se lâche que dans sa propre catégorie
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          if (overKey !== g.key) setOverKey(g.key);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dropOn(g.key);
        }}
        style={{ position: "relative", display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", background: CARD, border: `2px solid ${BORDER}`, borderRadius: "12px", padding: "12px 16px 12px 10px", opacity: dragKey === g.key ? 0.45 : 1, boxShadow: line }}
      >
        <DragHandle game={g} disabled={moving || busyKey !== null} onStart={startDrag} onEnd={endDrag} />
        <div style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
          <NameField game={g} games={games} busy={busy} onSave={saveName} />
          <SubtitleField game={g} games={games} busy={busy} onSave={saveSubtitle} />
          <PlayersField game={g} games={games} busy={busy} onSave={savePlayers} />
          {categoriesOn && <CategoryField game={g} groups={groups} value={gameGroupId(games, g.key, groups) || ""} busy={busy} onPick={(id) => changeGroup(g, id)} />}
          {savedKey === g.key && <div role="status" style={{ fontSize: "12px", color: GREEN, fontWeight: 700 }}>Enregistré</div>}
        </div>
        <StatusChoice game={g} current={statusOf(games, g.key)} busy={busy} onPick={(status) => pick(g, status)} />
        {g.page && PLAY_GAME_PAGES[g.key] && (
          <button
            type="button"
            data-open-game={g.key}
            onClick={() => setGamePage(g.key)}
            disabled={moving || busyKey !== null}
            aria-label={`Ouvrir la page de ${gameName(games, g.key)}`}
            title="Ouvrir la page du jeu"
            // dans le coin du bloc : le reste du bloc (état, champs) reste aligné sur celui des autres jeux
            style={{ position: "absolute", top: "8px", right: "10px", background: "none", border: "none", cursor: "pointer", padding: "4px 6px", display: "inline-flex" }}
          >
            <NavIcon name="pencil" size={17} color={MUTED} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div>
      <PageTitle><BibaName name="BibaPlay" /></PageTitle>

      <div style={{ marginTop: "22px" }}>
        {loadError ? (
          <p role="alert" style={{ color: RED, fontSize: "13px" }}>Impossible de charger les jeux : {loadError}</p>
        ) : !games || (groups === null && !groupsError) ? (
          <p style={{ color: MUTED }}>Chargement...</p>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "28px", alignItems: "flex-start", maxWidth: "1100px" }}>
            <div style={{ flex: "1 1 560px", minWidth: 0 }}>
              {missing.length > 0 && (
                <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>
                  Jeux introuvables dans la table play_games : {missing.map((g) => g.name).join(", ")}. L'app les affiche dans leur état d'origine.
                </p>
              )}
              {groupsError && (
                <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>Impossible de charger les catégories : {groupsError}</p>
              )}
              {actionError && (
                <p role="alert" style={{ color: RED, fontSize: "13px", margin: "0 0 12px" }}>{actionError}</p>
              )}
              {!categoriesOn ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {walletRow}
                  {sections[0].keys.map((k, index) => renderRow(PLAY_GAMES.find((g) => g.key === k), index, sections[0].keys))}
                </div>
              ) : (
                <>
                  <div style={{ marginBottom: "34px" }}>{walletRow}</div>
                  <PlayGameGroupsSection groups={groups} setGroups={setGroups} onDeleted={groupDeleted} />
                  <h2 style={{ margin: "0 0 14px", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "20px", color: INK }}>Jeux</h2>
                  {sections.map((sec) => {
                    const id = sec.group ? sec.group.id : "autres";
                    return (
                      <section key={id} data-games-group={id} style={{ marginBottom: "26px" }}>
                        <h3 style={{ display: "flex", alignItems: "center", gap: "8px", margin: "0 0 10px", fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "16px", color: INK }}>
                          <GroupArrow />
                          {sec.group ? sec.group.name : "Autres"}
                        </h3>
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          {sec.keys.length === 0 && <p style={{ color: MUTED, fontSize: "13px", margin: 0 }}>Aucun jeu.</p>}
                          {sec.keys.map((k, index) => renderRow(PLAY_GAMES.find((g) => g.key === k), index, sec.keys))}
                        </div>
                      </section>
                    );
                  })}
                </>
              )}
            </div>
            <PhonePreview games={games} groups={categoriesOn ? groups : null} />
          </div>
        )}
      </div>
    </div>
  );
}
