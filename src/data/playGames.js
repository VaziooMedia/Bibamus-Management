import { supabase } from "../supabaseClient.js";
import { sortedThemes, themeTranslations, WHEEL_TRANSLATION_LANGUAGES } from "./playWheels.js";

/* ---------------- JEUX DE BIBAPLAY (Predict, The Coin Flip, The Lucky Spin, The Dice Roll, The Number Draw, The Fortune Wheel, The Checkers Game, BibaNox, BarLife) ----------------
   Table `play_games` (voir docs/DATABASE.md de bibamus-web, « Liste des jeux de BibaPlay ») : une ligne par jeu. Lecture : tout compte connecté
   (l'app l'utilise pour dessiner la liste des jeux) ; modification : rôles admin et super_admin seulement (règle `play_games_admin_update`).
   Chaque ligne règle l'état du jeu (`status`), sa place dans la liste (`sort_order`, 1 = en haut ; changé par glisser-déposer dans la page), son nom (`name`, vide = celui
   d'origine), son texte explicatif (`subtitle`, vide = celui d'origine) et le nombre de joueurs possible (`players_min` et `players_max`, vides = non précisé).
   Tout est identique pour tous les pays.
   LES CATÉGORIES (script SQL 11) : table `play_game_groups` (`name` en français, 1 à 30 caractères, unique aux majuscules près ; `name_i18n` : les sept autres langues, comme les thèmes des roulettes ;
   `sort_order` : la place de l'onglet dans l'app) et colonne `play_games.group_id` (la catégorie du jeu ; vide = l'onglet « Autres » de l'app ; supprimer une catégorie ne supprime pas ses jeux).
   Une catégorie est un onglet de la liste des jeux de l'app (Bibamus, Hasard, Classiques au départ). L'ordre des jeux DANS une catégorie est leur `sort_order`. Le nom « Autres » est réservé.
   Mêmes droits que les jeux (lecture par tout compte connecté ; ajout, modification et suppression des catégories par les rôles admin et super_admin). */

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
  // Le jeu de la carte : masqué tant que la table ne le dit pas actif (script bibamus-sql-jeux-16-quest.sql).
  { key: "quest", name: "GlowMap", subtitle: "Découvre des lieux, allume tes communes", fallback: "hidden" },
  // Les fléchettes : masquées tant que la table ne les dit pas actives (script bibamus-sql-jeux-20-dart-fever.sql).
  { key: "darts", name: "Dart Fever", subtitle: "301, 501, Cricket, Around the World", fallback: "hidden" },
  // Le billard : masqué tant que la table ne le dit pas actif (script bibamus-sql-jeux-23-the-pool-game.sql).
  { key: "pool", name: "The Pool Game", subtitle: "Billard, à deux ou contre BibAI", fallback: "hidden" },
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
// nombre de jeux ; seules les lignes dont la place change sont écrites. `groupChange` (facultatif) : { key, groupId } = le jeu `key` change de catégorie (`groupId` : l'identifiant, ou null = « Autres »),
// écrit en même temps que sa place, même si elle ne change pas. Renvoie { games: [lignes modifiées] } ou { error, partial } (`partial` vrai si au moins une
// écriture est passée alors qu'une autre a échoué : l'appelant relit alors la table pour afficher l'état réel).
export async function reorderPlayGames(games, newKeys, groupChange = null) {
  const valid = Array.isArray(newKeys) && newKeys.length === PLAY_GAMES.length && PLAY_GAMES.every((g) => newKeys.includes(g.key));
  if (!valid) return { error: "Ordre invalide." };
  const changed = newKeys
    .map((k, index) => ({ k, order: index + 1 }))
    .filter(({ k, order }) => !games[k] || games[k].sort_order !== order || (groupChange && groupChange.key === k));
  if (changed.length === 0) return { games: [] };
  const now = new Date().toISOString();
  const results = await Promise.all(
    changed.map(({ k, order }) => {
      const fields = { sort_order: order, updated_at: now };
      if (groupChange && groupChange.key === k) fields.group_id = groupChange.groupId || null;
      return supabase.from("play_games").update(fields).eq("game_key", k).select().single();
    })
  );
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("reorderPlayGames:", failed.error);
    const message = failed.error.code === "PGRST116" ? NOT_FOUND : groupErrorMessage(failed.error);
    return { error: message, partial: results.some((r) => !r.error) };
  }
  return { games: results.map((r) => r.data) };
}

/* ---------------- LES CATÉGORIES DES JEUX (script SQL 11) ---------------- */

export const PLAY_GAME_GROUP_NAME_MAX = 30;
// L'onglet « Autres » de l'app (les jeux sans catégorie) n'est pas une catégorie : son nom ne peut pas servir.
export const RESERVED_GROUP_NAMES = ["Autres"];
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function groupErrorMessage(error) {
  const text = error.message || "";
  if (error.code === "PGRST116" || error.code === "42501") return "modification refusée (droits insuffisants ou catégorie introuvable).";
  if (error.code === "23505" && /play_game_groups_name_key/.test(text)) return "une catégorie porte déjà ce nom.";
  if (error.code === "23503" && /group_id/.test(text)) return "cette catégorie n'existe plus (relis la page).";
  if ((error.code === "PGRST205" || error.code === "42P01") && /play_game_groups/.test(text)) return "les catégories ne peuvent pas encore être enregistrées (la table manque dans la base : script SQL 11).";
  if ((error.code === "PGRST204" || error.code === "42703") && /group_id/.test(text)) return "la catégorie ne peut pas encore être enregistrée (la colonne manque dans la base : script SQL 11).";
  return text;
}

// Les traductions du nom d'une catégorie lue dans la table : { code: "texte" } pour les sept langues, "" quand la langue n'a pas de texte.
export const groupTranslations = (group) => themeTranslations(group);

// Vérifie et nettoie une catégorie tapée : { name, translations } propres (seules les langues qui ont un texte), ou { error } (une courte phrase).
// `groups` : les catégories déjà là (pour refuser un nom pris) ; `ownId` : la catégorie qu'on modifie (son propre nom reste permis).
export function checkGroup({ name, translations }, groups = [], ownId = null) {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { error: "Il faut un nom." };
  if (n.length > PLAY_GAME_GROUP_NAME_MAX) return { error: `Le nom fait ${PLAY_GAME_GROUP_NAME_MAX} caractères au plus.` };
  if (RESERVED_GROUP_NAMES.some((r) => sameName(r, n))) return { error: `« ${n} » est un onglet de l'app, pas une catégorie : choisis un autre nom.` };
  if (groups.some((g) => g.id !== ownId && sameName(g.name, n))) return { error: "Une catégorie porte déjà ce nom." };
  const clean = {};
  for (const { code } of WHEEL_TRANSLATION_LANGUAGES) {
    const x = translations && typeof translations[code] === "string" ? translations[code].trim() : "";
    if (x.length > PLAY_GAME_GROUP_NAME_MAX) return { error: `Une traduction fait ${PLAY_GAME_GROUP_NAME_MAX} caractères au plus.` };
    if (x) clean[code] = x;
  }
  return { name: n, translations: clean };
}

// Les catégories : { groups: [lignes dans l'ordre] } ou { error }.
export async function loadPlayGameGroups() {
  const { data, error } = await supabase.from("play_game_groups").select("*");
  if (error) {
    console.error("loadPlayGameGroups:", error);
    if (error.code === "PGRST205" || error.code === "42P01") return { error: "la table des catégories n'existe pas encore (script SQL 11 à lancer)." };
    return { error: groupErrorMessage(error) };
  }
  return { groups: sortedThemes(data || []) };
}

// Crée une catégorie (en dernière place) : { group } ou { error }.
export async function createPlayGameGroup(groups, data) {
  const checked = checkGroup(data, groups);
  if (checked.error) return { error: checked.error };
  const last = groups.reduce((m, g) => Math.max(m, Number.isInteger(g.sort_order) ? g.sort_order : 0), 0);
  const { data: row, error } = await supabase.from("play_game_groups").insert({ name: checked.name, name_i18n: checked.translations, sort_order: last + 1 }).select().single();
  if (error) {
    console.error("createPlayGameGroup:", error);
    return { error: groupErrorMessage(error) };
  }
  return { group: row };
}

// Change le nom et les traductions d'une catégorie : { group } ou { error }.
export async function savePlayGameGroup(groups, id, data) {
  const checked = checkGroup(data, groups, id);
  if (checked.error) return { error: checked.error };
  const { data: row, error } = await supabase.from("play_game_groups").update({ name: checked.name, name_i18n: checked.translations, updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) {
    console.error("savePlayGameGroup:", error);
    return { error: groupErrorMessage(error) };
  }
  return { group: row };
}

// Supprime une catégorie : { ok: true } ou { error }. Ses jeux restent, sans catégorie (« Autres » dans l'app). Une suppression refusée par la règle d'accès ne supprime aucune ligne : on le voit à la réponse vide.
export async function deletePlayGameGroup(id) {
  const { data, error } = await supabase.from("play_game_groups").delete().eq("id", id).select();
  if (error) {
    console.error("deletePlayGameGroup:", error);
    return { error: groupErrorMessage(error) };
  }
  if (!data || data.length === 0) return { error: "modification refusée (droits insuffisants ou catégorie introuvable)." };
  return { ok: true };
}

// Enregistre un nouvel ordre des catégories (`newIds` : tous les identifiants dans l'ordre voulu) : { groups: [lignes modifiées] } ou { error, partial }.
export async function reorderPlayGameGroups(groups, newIds) {
  const valid = Array.isArray(newIds) && newIds.length === groups.length && groups.every((g) => newIds.includes(g.id));
  if (!valid) return { error: "Ordre invalide." };
  const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
  const changed = newIds.map((id, index) => ({ id, order: index + 1 })).filter(({ id, order }) => byId[id].sort_order !== order);
  if (changed.length === 0) return { groups: [] };
  const now = new Date().toISOString();
  const results = await Promise.all(changed.map(({ id, order }) => supabase.from("play_game_groups").update({ sort_order: order, updated_at: now }).eq("id", id).select().single()));
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("reorderPlayGameGroups:", failed.error);
    return { error: groupErrorMessage(failed.error), partial: results.some((r) => !r.error) };
  }
  return { groups: results.map((r) => r.data) };
}

/* ---------------- LE RANGEMENT DES JEUX PAR CATÉGORIE ---------------- */

// La colonne `group_id` existe-t-elle (les lignes lues la portent, vide ou non) ? Sinon le script SQL 11 n'a pas été lancé : la page garde la liste à plat d'avant.
export const hasGroupColumn = (games) => Object.values(games || {}).some((r) => r && "group_id" in r);

// La catégorie d'un jeu : son identifiant, ou null (« Autres ») s'il n'en a pas, si elle est inconnue, ou si les catégories ne sont pas disponibles (`groups` vide ou colonne absente : tout est « à plat »).
export function gameGroupId(games, gameKey, groups) {
  if (!Array.isArray(groups) || !hasGroupColumn(games)) return null;
  const id = games && games[gameKey] && games[gameKey].group_id;
  return typeof id === "string" && groups.some((g) => g.id === id) ? id : null;
}

// Les jeux rangés par catégorie, dans l'ordre des onglets : [{ group: ligne | null (« Autres »), keys: [clés dans l'ordre de la liste] }]. « Autres » n'est là que s'il a des jeux ;
// une catégorie sans jeu est là, vide. Sans catégories disponibles : un seul bloc `{ group: null, flat: true, keys }` avec tous les jeux.
export function groupedGameKeys(games, groups) {
  const keys = orderedGameKeys(games);
  if (!Array.isArray(groups) || !hasGroupColumn(games)) return [{ group: null, flat: true, keys }];
  const blocks = groups.map((g) => ({ group: g, keys: keys.filter((k) => gameGroupId(games, k, groups) === g.id) }));
  const others = keys.filter((k) => gameGroupId(games, k, groups) === null);
  return others.length > 0 ? [...blocks, { group: null, keys: others }] : blocks;
}

// L'ordre de tous les jeux après qu'un jeu (`fromKey`) a été glissé sur un autre (`toKey`) de la MÊME catégorie : les jeux de cette catégorie se réarrangent entre eux, sur les places
// qu'ils occupaient ; les autres ne bougent pas. Renvoie null si les deux jeux ne sont pas dans la même catégorie.
export function keysAfterDrop(games, groups, fromKey, toKey) {
  const keys = orderedGameKeys(games);
  const gid = gameGroupId(games, fromKey, groups);
  if (gid !== gameGroupId(games, toKey, groups)) return null;
  const members = keys.filter((k) => gameGroupId(games, k, groups) === gid);
  const positions = keys.map((k, i) => (members.includes(k) ? i : -1)).filter((i) => i >= 0);
  members.splice(members.indexOf(toKey), 0, members.splice(members.indexOf(fromKey), 1)[0]);
  const out = [...keys];
  positions.forEach((pos, i) => {
    out[pos] = members[i];
  });
  return out;
}

// L'ordre de tous les jeux après qu'un jeu change de catégorie (`groupId`, ou null = « Autres ») : il se met en dernier dans sa nouvelle catégorie (juste après son dernier jeu ; à la fin de la liste si elle est vide).
export function keysAfterMove(games, groups, gameKey, groupId) {
  const keys = orderedGameKeys(games).filter((k) => k !== gameKey);
  let last = -1;
  keys.forEach((k, i) => {
    if (gameGroupId(games, k, groups) === groupId) last = i;
  });
  keys.splice(last >= 0 ? last + 1 : keys.length, 0, gameKey);
  return keys;
}
