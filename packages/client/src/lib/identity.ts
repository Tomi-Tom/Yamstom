/**
 * Identité locale : pseudo mémorisé, jetons de reconnexion, préférences.
 *
 * Le jeton est un secret. Il ne sert qu'à reprendre sa propre place après un
 * rechargement ou une coupure — ce que le serveur autorise pendant le délai de
 * grâce (R135) — et il ne quitte jamais cette machine autrement que vers le
 * serveur qui l'a émis.
 */

const NAME_KEY = 'yamstom.name';
const TOKENS_KEY = 'yamstom.tokens';
const NUMERALS_KEY = 'yamstom.diceNumerals';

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
