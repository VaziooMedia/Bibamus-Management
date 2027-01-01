// ============================================================
// Dessin d'une roulette de « The Fortune Wheel » (BibaPlay), pour l'aperçu de la page Roulettes (Fonctionnalités → BibaPlay).
// COPIE de la partie « dessin » de bibamus-web/src/fortuneWheel.js (tranches, couleurs, mise en place des textes) : l'aperçu montre ce que montre l'app.
// Si l'un change, l'autre doit changer (le tirage et l'animation, eux, n'existent que dans l'app).
// ============================================================

// Le point à l'angle `deg` (0 = en haut, sens des aiguilles d'une montre) et à la distance `r` du centre, sur un carré de 200 centré en (100, 100).
const pt = (deg, r) => [100 + r * Math.sin((deg * Math.PI) / 180), 100 - r * Math.cos((deg * Math.PI) / 180)];
const f = (v) => Number(v.toFixed(3));

// La tranche k d'une roue de n tranches, en chemin SVG (rayon 96). Une roue d'une seule tranche n'existe pas (2 au moins).
export function slicePath(k, n, r = 96) {
  const s = 360 / n;
  const [x1, y1] = pt(k * s, r);
  const [x2, y2] = pt((k + 1) * s, r);
  return `M 100 100 L ${f(x1)} ${f(y1)} A ${r} ${r} 0 ${s > 180 ? 1 : 0} 1 ${f(x2)} ${f(y2)} Z`;
}

// Les couleurs des tranches : deux tons de bleu nuit en alternance ; si le nombre de tranches est impair, la dernière prend un troisième ton pour ne
// pas toucher la première avec le même.
export const SLICE_TONES = ["#16304A", "#0D1B2A", "#1E3F5F"];
export function sliceTone(k, n) {
  if (n % 2 === 1 && k === n - 1) return SLICE_TONES[2];
  return SLICE_TONES[k % 2];
}

// Le centre de la roue (un disque qui cache la pointe des tranches) et la zone des textes : du bord du disque (rayon HUB) au bord de la roue (rayon RIM).
export const HUB_R = 11;
const TEXT_FROM = 17; // où commence le texte, depuis le centre
const TEXT_TO = 89; // où il finit, vers le bord
export const TEXT_LEN = TEXT_TO - TEXT_FROM;
const CHAR_W = 0.56; // largeur moyenne d'un caractère, en parts de la taille de la police
const MAX_FONT = 10.5; // la taille de police la plus grande (au-delà de 8 tranches) ; plus grande pour une roue de peu de tranches (voir `maxFontFor`)
const MIN_FONT = 4.6;

// Coupe `text` en au plus `lines` lignes, aux espaces, en équilibrant la longueur des lignes. Un mot plus long que la limite reste entier.
function wrap(text, lines) {
  const words = text.split(/\s+/).filter(Boolean);
  if (lines === 1 || words.length < 2) return [words.join(" ")];
  // On essaie chaque coupure possible et on garde celle dont la plus longue ligne est la plus courte.
  let best = null;
  for (let cut = 1; cut < words.length; cut++) {
    const a = words.slice(0, cut).join(" ");
    const b = words.slice(cut).join(" ");
    const longest = Math.max(a.length, b.length);
    if (!best || longest < best.longest) best = { lines: [a, b], longest };
  }
  return best.lines;
}

// Plus la roue a de tranches, plus la police maximale est petite : 15 jusqu'à 4 tranches, 12,5 jusqu'à 8, 10,5 au-delà.
const maxFontFor = (n) => (n <= 4 ? 15 : n <= 8 ? 12.5 : MAX_FONT);

// La taille du texte d'une roulette, réglée dans la Gestion (colonne `text_scale` de `play_wheels`) : un pourcentage de la taille calculée ci-dessous, de 50 à 100 ; 100 = la taille
// calculée, sans réglage. Elle agit sur tous les textes de la roulette à la fois (courts comme longs) : le texte reste calé sur le bord de la roue.
export const TEXT_SCALE_MIN = 50;
export const TEXT_SCALE_MAX = 100;

// Met en place le texte d'une tranche : { lines: [...], fontSize }. Le texte court dans le sens du rayon (du centre vers le bord). Une ligne, ou deux si la roue a
// peu de tranches (12 au plus) ; la taille de la police est la plus grande qui tienne dans la longueur (TEXT_LEN) et dans la largeur de la tranche ; si même la plus petite
// ne suffit pas, le texte est coupé avec « … » (le texte entier se lit sous la roue, au résultat). `scale` : la taille du texte de la roulette en pourcentage (voir TEXT_SCALE_MIN),
// qui multiplie la taille de police trouvée ; absente ou invalide : 100. Sous 100 %, le texte passe sur une seule ligne dès qu'elle y tient à la taille réglée.
export function labelLayout(text, n, scale = TEXT_SCALE_MAX) {
  const k = (Number.isFinite(scale) ? Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, scale)) : TEXT_SCALE_MAX) / 100;
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const s = 360 / n;
  const midR = (TEXT_FROM + TEXT_TO) / 2;
  const band = 2 * midR * Math.sin((s * Math.PI) / 360) * 0.78; // la largeur utile de la tranche à mi-rayon
  const options = [1];
  if (n <= 12) options.push(2);
  let best = null;
  const fits = []; // pour chaque découpe : ses lignes et la plus grande taille de police qui y tient
  for (const lines of options) {
    const parts = wrap(clean, lines);
    const longest = Math.max(...parts.map((p) => p.length), 1);
    const byLength = TEXT_LEN / (CHAR_W * longest);
    const byBand = band / (parts.length * 1.15);
    const fontSize = Math.min(maxFontFor(n), byLength, byBand);
    fits.push({ lines: parts, fontSize });
    if (!best || fontSize > best.fontSize) best = { lines: parts, fontSize };
  }
  if (best.fontSize >= MIN_FONT) {
    // La taille voulue : la plus grande qui tient, multipliée par le réglage. Avec un réglage sous 100 %, le texte passe sur UNE seule ligne dès qu'elle y tient à cette taille
    // (demandé par Mehdi le 2027-01-02, 00:23 : « tout l'intérêt, c'est de mettre le texte sur une seule ligne si de la place ») ; sinon il garde la découpe qui donne la plus grande police.
    // À 100 % rien ne change : la découpe reste celle de la plus grande police (une seule ligne à égalité).
    const wanted = best.fontSize * k;
    const oneLine = fits[0];
    const layout = oneLine.fontSize >= wanted ? oneLine : best;
    return { lines: layout.lines, fontSize: Number(wanted.toFixed(2)) };
  }
  // Trop long même à la plus petite taille : une seule ligne, coupée pour tenir.
  const fit = Math.max(1, Math.floor(TEXT_LEN / (CHAR_W * MIN_FONT)));
  const cut = clean.length > fit ? `${clean.slice(0, fit - 1).trimEnd()}…` : clean;
  const byBand = band / 1.15;
  return { lines: [cut], fontSize: Number((Math.max(MIN_FONT * 0.8, Math.min(MIN_FONT, byBand)) * k).toFixed(2)) };
}

// Le placement d'un texte sur la roue : l'angle du milieu de la tranche, et de quel côté le texte se lit (à droite : du centre vers le bord ; à gauche : du bord
// vers le centre), pour que le texte ne soit jamais à l'envers.
export function labelPlacement(k, n) {
  const mid = (k + 0.5) * (360 / n);
  const right = mid < 180;
  return right
    ? { rotate: mid - 90, anchor: "end", x: 100 + TEXT_TO }
    : { rotate: mid + 90, anchor: "start", x: 100 - TEXT_TO };
}
