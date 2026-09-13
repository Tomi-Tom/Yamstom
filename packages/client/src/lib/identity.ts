/**
 * Identité locale : pseudo mémorisé, jetons de reconnexion, préférences.
 *
 * Le jeton est un secret. Il ne sert qu'à reprendre sa propre place après un
 * rechargement ou une coupure — ce que le serveur autorise pendant le délai de
 * grâce (R135) — et il ne quitte jamais cette machine autrement que vers le
 * serveur qui l'a émis.
 */

/**
 * L'identifiant du jeu dans le catalogue de la collection (`@tombp/arcade`).
 *
 * C'est lui que le lien de retour met dans l'adresse du hub, pour rouvrir le
 * rack sur cette cartouche et pas sur la première venue. Le pitch, le titre et
 * la palette de la cartouche vivent dans le catalogue, jamais recopiés ici.
 */
export const ARCADE_ID = 'TBP-006';

const NAME_KEY = 'yamstom.name';
const TOKENS_KEY = 'yamstom.tokens';
const NUMERALS_KEY = 'yamstom.diceNumerals';
const THEME_KEY = 'yamstom.theme';

/** Longueur maximale d'un pseudo, alignée sur ce que le serveur conserve. */
export const MAX_NAME_LENGTH = 16;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Navigation privée ou stockage plein : le jeu reste jouable, seules la
    // reprise automatique de la place et les préférences sont perdues.
  }
}

export function loadName(): string {
  const name = read<unknown>(NAME_KEY, '');
  return typeof name === 'string' ? name : '';
}

export function saveName(name: string): void {
  write(NAME_KEY, name);
}

function loadTokens(): Record<string, string> {
  const all = read<unknown>(TOKENS_KEY, {});
  if (typeof all !== 'object' || all === null) return {};
  const out: Record<string, string> = {};
  for (const [code, token] of Object.entries(all)) {
    if (typeof token === 'string') out[code] = token;
  }
  return out;
}

export function loadToken(code: string): string | undefined {
  return loadTokens()[code.toUpperCase()];
}

export function saveToken(code: string, token: string): void {
  const all = loadTokens();
  all[code.toUpperCase()] = token;
  write(TOKENS_KEY, all);
}

/** Oublie une table qu'on vient de quitter volontairement. */
export function forgetToken(code: string): void {
  const all = loadTokens();
  delete all[code.toUpperCase()];
  write(TOKENS_KEY, all);
}

/**
 * Préférence « chiffres sur les dés ».
 *
 * Les constellations de points restent le rendu par défaut : c'est un dé, il
 * doit ressembler à un dé. Mais une constellation de six points à 56 px sur un
 * écran de téléphone, pour qui a une vision basse ou lit mal les motifs, se
 * confond avec un cinq. Le chiffre se surimprime alors au centre. Le réglage
 * est persistant : on ne le repose pas à chaque partie.
 */
export function loadDiceNumerals(): boolean {
  return read<unknown>(NUMERALS_KEY, false) === true;
}

export function saveDiceNumerals(value: boolean): void {
  write(NUMERALS_KEY, value);
}

/* ------------------------------------------------------------------ */
/* Le thème                                                            */
/* ------------------------------------------------------------------ */

export type Theme = 'light' | 'dark';

/**
 * Le thème choisi, ou celui du système tant que rien n'a été choisi.
 *
 * Ne rien stocker par défaut est délibéré : quelqu'un qui bascule son système
 * en sombre le soir doit voir Yamstom suivre, sans avoir à y penser. Le
 * stockage n'apparaît qu'au premier clic sur le bouton, et il gagne à partir de
 * ce moment-là — un choix explicite prime sur une préférence générale.
 */
export function loadTheme(): Theme {
  const stored = read<unknown>(THEME_KEY, null);
  if (stored === 'light' || stored === 'dark') return stored;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function saveTheme(theme: Theme): void {
  write(THEME_KEY, theme);
}

/** Vrai tant que le joueur n'a rien choisi : on suit alors le système. */
export function themeIsAutomatic(): boolean {
  const stored = read<unknown>(THEME_KEY, null);
  return stored !== 'light' && stored !== 'dark';
}

/** Le tapis, dans les deux thèmes : c'est lui que la barre du navigateur prolonge. */
const THEME_COLOR: Record<Theme, string> = { light: '#1f4636', dark: '#0f1a15' };

/** Applique le thème au document. C'est le seul endroit qui touche au DOM. */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  // L'audit relevait le mensonge : `theme-color` restait crème en thème sombre,
  // et la barre du navigateur annonçait une page qui n'existait plus.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

/* ------------------------------------------------------------------ */
/* La mémoire d'une table : le record, et la série                     */
/* ------------------------------------------------------------------ */

/**
 * Ce que cette machine a vu de mieux, et qui gagne d'affilée sur cette table.
 *
 * Par **navigateur**, pas par joueur : le serveur ne garde rien d'une table
 * entre deux parties — les tables vides sont recyclées — et ce plan ne touche
 * pas au serveur. Un vrai classement partagé demanderait un espace que ce jeu
 * n'a pas ; le dire ici vaut mieux que de le laisser croire.
 */
const RECORD_KEY = 'yamstom.record';

const serieKey = (code: string) => `yamstom.serie.${code.toUpperCase()}`;

export interface Serie {
  /** Le nom qui gagne d'affilée. */
  nom: string;
  /** Nombre de victoires consécutives, au moins 1. */
  suite: number;
  /**
   * L'empreinte de la dernière partie comptée.
   *
   * Sans elle, un remontage du composant — le mode strict de React en rend deux
   * — compterait deux fois la même victoire.
   */
  empreinte: string;
}

export function loadRecord(): number {
  const value = read<unknown>(RECORD_KEY, 0);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function saveRecord(total: number): void {
  write(RECORD_KEY, total);
}

export function loadSerie(code: string): Serie | null {
  const value = read<unknown>(serieKey(code), null);
  if (typeof value !== 'object' || value === null) return null;
  const { nom, suite, empreinte } = value as Partial<Serie>;
  if (typeof nom !== 'string' || typeof suite !== 'number' || typeof empreinte !== 'string') {
    return null;
  }
  return { nom, suite, empreinte };
}

export function saveSerie(code: string, serie: Serie): void {
  write(serieKey(code), serie);
}
