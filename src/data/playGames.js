import { supabase } from "../supabaseClient.js";

/* ---------------- JEUX DE BIBAPLAY (Predict, The Coin Flip, The Lucky Spin, The Dice Roll, The Number Draw, The Fortune Wheel, The Checkers Game, BibaNox, BarLife) ----------------
   Table `play_games` (voir docs/DATABASE.md de bibamus-web, « Liste des jeux de BibaPlay ») : une ligne par jeu. Lecture : tout compte connecté
   (l'app l'utilise pour dessiner la liste des jeux) ; modification : rôles admin et super_admin seulement (règle `play_games_admin_update`).
   Chaque ligne règle l'état du jeu (`status`), sa place dans la liste (`sort_order`, 1 = en haut ; changé par glisser-déposer dans la page), son nom (`name`, vide = celui
   d'origine), son texte explicatif (`subtitle`, vide = celui d'origine) et le nombre de joueurs possible (`players_min` et `players_max`, vides = non précisé).
   Tout est identique pour tous les pays. */

// Le champ `name` est le nom d'origine du jeu (celui de l'app tant qu'un autre n'est pas réglé). Le champ `fallback` est l'état que l'app affiche tant que la table ne dit rien de ce jeu
// (même valeur que PLAY_GAME_DEFAULTS côté app, bibamus-web/src/data/playGames.js). Le champ `subtitle` est le texte explicatif d'origine (celui de l'app).
export const PLAY_GAMES = [
  { key: "predict", name: "Predict", subtitle: "Pronostics sportifs entre amis, sans argent réel", fallback: "active" },
  { key: "coin", name: "The Coin Flip", subtitle: "Lance une pièce, le hasard décide", fallback: "active" },
  { key: "spin", name: "The Lucky Spin", subtitle: "La flèche ou la bouteille choisit au hasard", fallback: "active" },
  { key: "dice", name: "The Dice Roll", subtitle: "Lance jusqu'à 9 dés, le total s'affiche", fallback: "active" },
  { key: "numbers", name: "The Number Draw", subtitle: "Tire jusqu'à 9 numéros au hasard", fallback: "active" },
  // The Fortune Wheel : masqué tant que la table ne le dit pas actif (il a besoin de roulettes, créées sur la page du jeu, table `play_wheels`).
  // `page: true` : le jeu a sa propre page de réglages (un crayon sur son bloc l'ouvre ; voir PLAY_GAME_PAGES dans PlayGamesScreen.jsx).
  { key: "fortune", name: "The Fortune Wheel", subtitle: "Choisis un thème, la roue décide", fallback: "hidden", page: true },
  // The Checkers Game : masqué tant que la table ne le dit pas actif (Mehdi le rend actif ici quand il le décide). Il n'a pas de réglage propre : pas de `page`.
  { key: "checkers", name: "The Checkers Game", subtitle: "Jeu de dames, à deux ou contre BibAI", fallback: "hidden" },
  { key: "nox", name: "BibaNox", subtitle: "Tiens ton bar, soirée après soirée", fallback: "active" },
  { key: "barLife", name: "BarLife", subtitle: "Fais grandir ton bar, jour après jour", fallback: "active" },
];

export const PLAY_GAME_STATUSES = [
  { value: "active", label: "Actif", help: "Le jeu est cliquable.", color: "#39FF66" },
  { value: "soon", label: "Grisé", help: "Assombri avec le badge « Soon », non cliquable.", color: "#FFB020" },
  { value: "hidden", label: "Masqué", help: "N'apparaît pas dans la liste.", color: "#8792A6" },
];

// Nombre de caractères permis dans un nom de jeu (une ligne de la carte de l'app) ; même limite dans la base et dans l'app.
export const PLAY_GAME_NAME_MAX = 30;
// Nombre de caractères permis dans un texte explicatif (la carte de l'app passe à la ligne au-delà d'une ligne et demie) ; même limite dans la base et dans l'app.
export const PLAY_GAME_SUBTITLE_MAX = 60;
// Nombre de joueurs : de 1 à 99.
export const PLAY_GAME_PLAYERS_MAX = 99;

const NOT_FOUND = "modification refusée (droits insuffisants ou jeu introuvable).";

// Les jeux : { [game_key]: ligne } ou { error }.
export async function loadPlayGames() {
  const { data, error } = await supabase.from("play_games").select("*");
  if (error) {
    console.error("loadPlayGames:", error);
    return { error: error.message };
  }
  const games = {};
  (data || []).forEach((row) => {
    games[row.game_key] = row;
  });
  return { games };
}

// Écrit des colonnes d'un jeu : { game } ou { error }. Une modification refusée par la règle d'accès (compte non admin) ne renvoie aucune ligne : `.single()` répond alors PGRST116.
async function updateGame(gameKey, fields, label) {
  const { data, error } = await supabase.from("play_games").update({ ...fields, updated_at: new Date().toISOString() }).eq("game_key", gameKey).select().single();
  if (error) {
    console.error(`${label}:`, error);
    if (error.code === "PGRST116") return { error: NOT_FOUND };
    return { error: error.message };
  }
  return { game: data };
}

// Change l'état d'un jeu : { game } ou { error }.
export async function savePlayGameStatus(gameKey, status) {
  if (!PLAY_GAMES.some((g) => g.key === gameKey)) return { error: "Jeu inconnu." };
  if (!PLAY_GAME_STATUSES.some((s) => s.value === status)) return { error: "État inconnu." };
  return updateGame(gameKey, { status }, "savePlayGameStatus");
}

// Ordre des jeux selon `sort_order` (entier positif) ; à égalité, ou sans valeur, l'ordre d'origine de PLAY_GAMES. Même règle que l'app.
export function orderedGameKeys(games) {
  const defaults = PLAY_GAMES.map((g) => g.key);
  const rank = (k) => {
    const v = games && games[k] && games[k].sort_order;
    return Number.isInteger(v) && v > 0 ? v : defaults.indexOf(k) + 1;
  };
  return [...defaults].sort((a, b) => rank(a) - rank(b) || defaults.indexOf(a) - defaults.indexOf(b));
}

// Nom affiché dans l'app pour un jeu : celui de la ligne s'il y en a un, sinon le nom d'origine.
export function gameName(games, gameKey) {
  const meta = PLAY_GAMES.find((g) => g.key === gameKey);
  const custom = games && games[gameKey] && typeof games[gameKey].name === "string" ? games[gameKey].name.trim() : "";
  return custom || (meta ? meta.name : "");
}

// Change le nom d'un jeu : { game } ou { error }. Un nom vide, ou identique à celui d'origine, remet le nom d'origine (colonne vidée).
export async function savePlayGameName(gameKey, name) {
  const meta = PLAY_GAMES.find((g) => g.key === gameKey);
  if (!meta) return { error: "Jeu inconnu." };
  let text = typeof name === "string" ? name.trim() : "";
  if (text === meta.name) text = "";
  if (text.length > PLAY_GAME_NAME_MAX) return { error: `Le nom fait ${PLAY_GAME_NAME_MAX} caractères au plus.` };
  return updateGame(gameKey, { name: text || null }, "savePlayGameName");
}

// Texte explicatif affiché dans l'app pour un jeu : celui de la ligne s'il y en a un, sinon celui d'origine.
export function gameSubtitle(games, gameKey) {
  const meta = PLAY_GAMES.find((g) => g.key === gameKey);
  const custom = games && games[gameKey] && typeof games[gameKey].subtitle === "string" ? games[gameKey].subtitle.trim() : "";
  return custom || (meta ? meta.subtitle : "");
}

// Change le texte explicatif d'un jeu : { game } ou { error }. Un texte vide, ou identique à celui d'origine, remet le texte d'origine (colonne vidée).
export async function savePlayGameSubtitle(gameKey, subtitle) {
  const meta = PLAY_GAMES.find((g) => g.key === gameKey);
  if (!meta) return { error: "Jeu inconnu." };
  let text = typeof subtitle === "string" ? subtitle.trim() : "";
  if (text === meta.subtitle) text = "";
  if (text.length > PLAY_GAME_SUBTITLE_MAX) return { error: `Le texte fait ${PLAY_GAME_SUBTITLE_MAX} caractères au plus.` };
  return updateGame(gameKey, { subtitle: text || null }, "savePlayGameSubtitle");
}

// Lit le nombre de joueurs tapé : « 4 » (nombre fixe), « 1-12 » (de 1 à 12) ou vide (non précisé). Renvoie { min, max } (tous deux nuls si vide) ou { error }.
// « 4-4 » vaut « 4 ». Le premier nombre ne dépasse pas le second ; de 1 à 99.
export function parsePlayers(text) {
  const raw = typeof text === "string" ? text.trim() : "";
  if (!raw) return { min: null, max: null };
  const m = /^(\d{1,3})\s*(?:[-–]\s*(\d{1,3}))?$/.exec(raw);
  if (!m) return { error: "Un nombre (4) ou une plage (1-12)." };
  const min = Number(m[1]);
  const max = m[2] === undefined ? min : Number(m[2]);
  if (min < 1 || max > PLAY_GAME_PLAYERS_MAX) return { error: `De 1 à ${PLAY_GAME_PLAYERS_MAX} joueurs.` };
  if (min > max) return { error: "Le premier nombre doit être le plus petit." };
  return { min, max };
}

// Écrit le nombre de joueurs en une seule chaîne : « 4 » si fixe, « 1-12 » sinon, « » si non précisé.
export function formatPlayers(min, max) {
  if (!Number.isInteger(min) || !Number.isInteger(max)) return "";
  return min === max ? String(min) : `${min}-${max}`;
}

// Nombre de joueurs d'un jeu, en texte, d'après sa ligne.
export function gamePlayersText(games, gameKey) {
  const row = games && games[gameKey];
  return row ? formatPlayers(row.players_min, row.players_max) : "";
}

// Change le nombre de joueurs d'un jeu : { game } ou { error }. Texte vide = non précisé (deux colonnes vidées).
export async function savePlayGamePlayers(gameKey, text) {
  if (!PLAY_GAMES.some((g) => g.key === gameKey)) return { error: "Jeu inconnu." };
  const parsed = parsePlayers(text);
  if (parsed.error) return { error: parsed.error };
  return updateGame(gameKey, { players_min: parsed.min, players_max: parsed.max }, "savePlayGamePlayers");
}

// Enregistre un nouvel ordre des jeux (`newKeys` : toutes les clés dans l'ordre voulu, de la première place à la dernière). Les places sont renumérotées de 1 au
// nombre de jeux ; seules les lignes dont la place change sont écrites. Renvoie { games: [lignes modifiées] } ou { error, partial } (`partial` vrai si au moins une
// écriture est passée alors qu'une autre a échoué : l'appelant relit alors la table pour afficher l'état réel).
export async function reorderPlayGames(games, newKeys) {
  const valid = Array.isArray(newKeys) && newKeys.length === PLAY_GAMES.length && PLAY_GAMES.every((g) => newKeys.includes(g.key));
  if (!valid) return { error: "Ordre invalide." };
  const changed = newKeys.map((k, index) => ({ k, order: index + 1 })).filter(({ k, order }) => !games[k] || games[k].sort_order !== order);
  if (changed.length === 0) return { games: [] };
  const now = new Date().toISOString();
  const results = await Promise.all(
    changed.map(({ k, order }) => supabase.from("play_games").update({ sort_order: order, updated_at: now }).eq("game_key", k).select().single())
  );
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("reorderPlayGames:", failed.error);
    const message = failed.error.code === "PGRST116" ? NOT_FOUND : failed.error.message;
    return { error: message, partial: results.some((r) => !r.error) };
  }
  return { games: results.map((r) => r.data) };
}
