/**
 * Un son ne se juge pas dans un test : il se juge à l'oreille, et Tom l'a fait.
 * Ce qu'on vérifie ici, c'est la mécanique autour — quelle prise part, quand,
 * d'où, depuis où dans le fichier, et ce qui se passe quand un fichier manque
 * ou ne se décode pas — avec un faux contexte audio qui note tout ce qu'on lui
 * demande.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DICE_COUNT, type GameEvent } from '@yamstom/engine';

import { FIRST_CONTACT, landingRank } from '../anim/throw.js';
import { SCOOP_MS, TUMBLE_MS, TUMBLE_STAGGER_MS } from '../anim/tokens.js';
import { ANTI_RAFALE_MS, creerBanque, silenceDeTete, type Dependances, type EntreeJournal } from './banque.js';
import { CATALOGUE, RELACHE_CENTS } from './catalogue.js';

interface FauxSource {
  buffer: FauxTampon | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  playbackRate: { value: number };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface FauxTampon {
  url: string;
  sampleRate: number;
  length: number;
  duration: number;
  getChannelData: () => Float32Array;
}

interface FauxGain {
  gain: { value: number; setTargetAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
}

const texte = (octets: ArrayBuffer): string => new TextDecoder().decode(octets);

/** Un tampon d'une seconde dont l'attaque arrive après `teteS` secondes de silence. */
function tampon(url: string, teteS = 0): FauxTampon {
  const sampleRate = 48_000;
  const donnees = new Float32Array(sampleRate);
  donnees.fill(0.5, Math.round(teteS * sampleRate));
  return { url, sampleRate, length: donnees.length, duration: 1, getChannelData: () => donnees };
}

function fauxContexte(options: { opus?: boolean; teteS?: number } = {}) {
  const sources: FauxSource[] = [];
  const panoramiques: { pan: { value: number } }[] = [];
  const gains: FauxGain[] = [];
  const ctx = {
    state: 'running',
    currentTime: 10,
    sampleRate: 48_000,
    createBufferSource: () => {
      const source: FauxSource = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source;
    },
    createGain: () => {
      const gain: FauxGain = { gain: { value: 1, setTargetAtTime: vi.fn() }, connect: vi.fn() };
      gains.push(gain);
      return gain;
    },
    createStereoPanner: () => {
      const panoramique = { pan: { value: 0 }, connect: vi.fn() };
      panoramiques.push(panoramique);
      return panoramique;
    },
    decodeAudioData: (octets: ArrayBuffer) => {
      const url = texte(octets);
      if (url.endsWith('.ogg') && options.opus === false) {
        return Promise.reject(new DOMException('Opus inconnu', 'EncodingError'));
      }
      return Promise.resolve(tampon(url, options.teteS));
    },
  };
  return { ctx: ctx as unknown as AudioContext, sources, panoramiques, gains };
}

function banqueDeTest(options: { opus?: boolean; teteS?: number; absents?: string[] } = {}) {
  const faux = fauxContexte(options);
  const charges: string[] = [];
  const journal: EntreeJournal[] = [];
  let horloge = 1000;
  let hasard = 0;
  const dep: Dependances = {
    contexte: () => faux.ctx,
    sortie: () => ({}) as AudioNode,
    charger: (url) => {
      charges.push(url);
      if (options.absents?.some((nom) => url.includes(nom))) return Promise.reject(new Error('404'));
      return Promise.resolve(new TextEncoder().encode(url).buffer as ArrayBuffer);
    },
    base: '/sounds/',
    maintenant: () => horloge,
    aleatoire: () => hasard,
    differer: (travail) => travail(),
    journal: (entree) => journal.push(entree),
  };
  return {
    banque: creerBanque(dep),
    faux,
    charges,
    journal,
    avancer: (ms: number) => (horloge += ms),
    hasard: (valeur: number) => (hasard = valeur),
  };
}

const gainDb = (gain: number): number => 20 * Math.log10(gain);

describe('banque de sons — chargement', () => {
  it('ne charge rien tant que personne ne l’a demandé', () => {
    const { charges } = banqueDeTest();
    expect(charges).toHaveLength(0);
  });

  it('charge les sons de dés avant tout le reste, l’ambiance en dernier', async () => {
    const { banque, charges } = banqueDeTest();
    await banque.precharger();
    const des = ['gobelet', 'jet', 'roule', 'garde'];
    const nbDes = des.reduce((n, m) => n + CATALOGUE[m as 'jet'].fichiers.length, 0);
    const premiers = charges.slice(0, nbDes).map((url) => url.replace(/^\/sounds\/|-\d\.ogg$/g, ''));
    expect(new Set(premiers)).toEqual(new Set(des));
    expect(charges[charges.length - 1]).toBe('/sounds/ambiance.ogg');
    expect(charges.every((url) => url.endsWith('.ogg'))).toBe(true);
  });

  it('se rabat sur le .m4a quand l’Opus ne se décode pas (vieux Safari)', async () => {
    const { banque, charges, journal } = banqueDeTest({ opus: false });
    await banque.precharger();
    expect(banque.etat().format).toBe('m4a');
    expect(charges).toContain('/sounds/prime.m4a');
    expect(charges).not.toContain('/sounds/prime.ogg');
    expect(banque.jouer('prime')).toBe('prime');
    expect(journal[0]?.fichier).toBe('prime');
  });

  it('un fichier introuvable reste muet sans empêcher les autres', async () => {
    const { banque } = banqueDeTest({ absents: ['grande-suite'] });
    await banque.precharger();
    expect(banque.jouer('grande-suite')).toBeNull();
    expect(banque.jouer('prime')).toBe('prime');
  });

  it('saute le silence de tête (délai d’amorce de l’AAC)', () => {
    expect(silenceDeTete(tampon('x', 0.045) as unknown as AudioBuffer)).toBeCloseTo(0.043, 3);
    expect(silenceDeTete(tampon('x', 0) as unknown as AudioBuffer)).toBe(0);
  });
});

describe('banque de sons — jeu', () => {
  it('se tait quand le son n’est pas encore prêt', () => {
    const { banque, faux } = banqueDeTest();
    expect(banque.jouer('jet')).toBeNull();
    expect(faux.sources).toHaveLength(0);
  });

  it('se tait tant que le contexte n’est pas ouvert', async () => {
    const { banque, faux } = banqueDeTest();
    await banque.precharger();
    (faux.ctx as unknown as { state: string }).state = 'suspended';
    expect(banque.jouer('jet')).toBeNull();
  });

  it('ne rejoue jamais la même prise deux fois de suite', async () => {
    const { banque, avancer, hasard } = banqueDeTest();
    await banque.precharger();
    const tirages: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      hasard((i * 0.37) % 1);
      avancer(100);
      tirages.push(banque.jouer('roule')!);
    }
    for (let i = 1; i < tirages.length; i += 1) expect(tirages[i]).not.toBe(tirages[i - 1]);
    expect(new Set(tirages).size).toBe(CATALOGUE.roule.fichiers.length);
  });

  it('anti-rafale : compté à l’heure où le son sonne, pas à celle où on le demande', async () => {
    const { banque, avancer } = banqueDeTest();
    await banque.precharger();
    expect(banque.jouer('crayon')).not.toBeNull();
    avancer(ANTI_RAFALE_MS - 1);
    expect(banque.jouer('crayon')).toBeNull();
    // Un autre moment n'est pas concerné.
    expect(banque.jouer('rayer')).not.toBeNull();
    avancer(1);
    expect(banque.jouer('crayon')).not.toBeNull();
    // Cinq dés programmés d'un coup, à 65 ms d'écart : tous sonnent.
    avancer(1000);
    for (let i = 0; i < 5; i += 1) expect(banque.jouer('garde', { retard: 0.2 + i * 0.065 })).not.toBeNull();
    // Deux sons programmés au même instant : un seul.
    expect(banque.jouer('garde', { retard: 0.2 })).toBeNull();
  });

  it('varie la hauteur de ±4 % et le volume de −2 à 0 dB', async () => {
    const { banque, faux, avancer, hasard } = banqueDeTest();
    await banque.precharger();
    hasard(0);
    banque.jouer('jet');
    avancer(100);
    hasard(0.999_999);
    banque.jouer('jet');
    const [grave, aigu] = faux.sources.slice(-2).map((source) => source.playbackRate.value);
    expect(grave).toBeCloseTo(0.96, 4);
    expect(aigu).toBeCloseTo(1.04, 4);
    expect(gainDb(faux.gains.at(-2)!.gain.value)).toBeCloseTo(CATALOGUE.jet.fichiers[0]![1], 3);
    expect(gainDb(faux.gains.at(-1)!.gain.value)).toBeCloseTo(CATALOGUE.jet.fichiers[4]![1] - 2, 3);
  });

  it('ne fait pas varier les sons musicaux (Yams, grande suite, fin)', async () => {
    const { banque, faux, hasard } = banqueDeTest();
    await banque.precharger();
    hasard(0.9);
    banque.jouer('yams-jingle');
    expect(faux.sources.at(-1)!.playbackRate.value).toBe(1);
  });

  it('dé relâché : la prise de garde 280 cents plus bas, sans hasard', async () => {
    const { banque, faux, hasard } = banqueDeTest();
    await banque.precharger();
    hasard(0.9);
    banque.jouer('garde', { cents: RELACHE_CENTS });
    expect(faux.sources.at(-1)!.playbackRate.value).toBeCloseTo(2 ** (-280 / 1200), 4);
  });

  it('place le son selon le siège, et démarre après le silence de tête', async () => {
    const { banque, faux } = banqueDeTest({ teteS: 0.045 });
    await banque.precharger();
    banque.jouer('jet', { pan: -0.4, retard: 0.2 });
    expect(faux.panoramiques.at(-1)!.pan.value).toBe(-0.4);
    const [quand, depuis] = faux.sources.at(-1)!.start.mock.calls[0]!;
    expect(quand).toBeCloseTo(10.2, 6);
    expect(depuis).toBeCloseTo(0.043, 3);
  });

  it('cale un son par sa fin : l’arrêt de la prise tombe à l’heure demandée', async () => {
    const { banque, faux, journal } = banqueDeTest();
    await banque.precharger();
    const nom = banque.jouer('roule', {
      caler: ({ arretS }) => ({ retard: 0.5 - arretS!, depuis: 0 }),
    })!;
    const arret = CATALOGUE.roule.fichiers.find(([n]) => n === nom)![2]!;
    const [quand] = faux.sources.at(-1)!.start.mock.calls[0]!;
    expect((quand as number) - 10 + arret).toBeCloseTo(0.5, 6);
    expect(journal.at(-1)!.retard).toBeCloseTo(0.5 - arret, 6);
  });

  it('coupe le gobelet en douceur', async () => {
    const { banque, faux } = banqueDeTest();
    await banque.precharger();
    banque.jouer('gobelet');
    const source = faux.sources.at(-1)!;
    banque.couper('gobelet');
    expect(faux.gains.at(-1)!.gain.setTargetAtTime).toHaveBeenCalledWith(0, 10, 0.02);
    expect(source.stop).toHaveBeenCalled();
  });

  it('ambiance : en boucle sans l’amorce, à −22 dB, démarrée dès que son fichier arrive', async () => {
    const { banque, faux } = banqueDeTest({ teteS: 0.02 });
    banque.ambiance(true);
    expect(faux.sources).toHaveLength(0);
    await banque.precharger();
    const boucle = faux.sources.find((source) => source.buffer?.url.includes('ambiance'))!;
    expect(boucle.loop).toBe(true);
    expect(boucle.loopStart).toBeCloseTo(0.018, 3);
    expect(boucle.loopEnd).toBe(1);
    const cible = faux.gains.at(-1)!.gain.setTargetAtTime.mock.calls[0]![0] as number;
    expect(gainDb(cible)).toBeCloseTo(-22, 3);
    banque.ambiance(false);
    expect(boucle.stop).toHaveBeenCalled();
    expect(banque.etat().ambiance).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Les déclencheurs, de bout en bout                                   */
/* ------------------------------------------------------------------ */

/*
 * Un état du magasin change, un fichier sort du faux contexte. Le cadre commun
 * est remplacé par ce faux contexte.
 */
const faux = vi.hoisted(() => ({
  ctx: null as AudioContext | null,
  sources: [] as FauxSource[],
}));
vi.mock('@tombp/arcade', () => ({
  contexte: () => faux.ctx,
  bus: () => (faux.ctx ? {} : null),
  deverrouiller: () => faux.ctx,
}));

type Etat = Record<string, unknown>;

const JOUEURS = [0, 1, 2, 3].map((seat) => ({ seat }));

function etatDeBase(): Etat {
  return {
    game: { seat: 0, current: 0, players: JOUEURS, over: false },
    rollId: 0,
    settledRollId: 0,
    shownDice: [],
    shownKept: [false, false, false, false, false],
    rollingSeat: 0,
    staging: false,
    beat: null,
    landing: null,
  };
}

describe('déclencheurs — le magasin fait sonner la table', () => {
  let journal: (EntreeJournal & { horodatage: number })[];
  let etat: Etat;
  let ecouteur: ((etat: Etat, avant: Etat) => void) | null;
  let horloge: number;

  async function brancher() {
    const { brancherSons, oublierEnvol } = await import('./declencheurs.js');
    oublierEnvol();
    brancherSons(
      {
        subscribe: (rappel) => {
          ecouteur = rappel as unknown as (etat: Etat, avant: Etat) => void;
          return () => undefined;
        },
      },
      () => horloge,
      (travail) => travail(),
    );
  }

  /** Applique un changement d'état, comme le ferait la file d'affichage. */
  function changer(patch: Etat): void {
    const avant = etat;
    etat = { ...etat, ...patch };
    ecouteur!(etat, avant);
  }

  const moments = () => journal.map((entree) => entree.moment);

  beforeEach(async () => {
    vi.resetModules();
    const contexte = fauxContexte();
    faux.ctx = contexte.ctx;
    faux.sources = contexte.sources;
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new TextEncoder().encode(url).buffer) }),
    );
    vi.stubGlobal('requestIdleCallback', (travail: () => void) => travail());
    // La banque et les déclencheurs lisent la même horloge, celle du test.
    horloge = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => horloge);
    window.__yamstomSons = [];
    journal = window.__yamstomSons;
    const sons = await import('./bruitages.js');
    sons.eveillerSons();
    // Laisse le chargement (promesses enchaînées) aller au bout.
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    await new Promise((fini) => setTimeout(fini, 0));
    etat = etatDeBase();
    ecouteur = null;
    horloge = 5000;
    await brancher();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete window.__yamstomSons;
  });

  it('le plan d’un jet suit l’horloge de Die.tsx : vol, rang, premier contact', async () => {
    const { planDuJet } = await import('./declencheurs.js');
    const plan = planDuJet(7, [true, true, true, true, true]);
    expect(plan).toHaveLength(DICE_COUNT);
    for (const { index, contactMs, arretMs } of plan) {
      const vol = TUMBLE_MS + landingRank(7, index) * TUMBLE_STAGGER_MS;
      expect(arretMs).toBe(vol);
      expect(contactMs).toBeCloseTo(FIRST_CONTACT * vol, 6);
    }
    // Un reste de ramassage est pris sur le vol, pas ajouté : l'arrêt ne bouge pas.
    const tard = planDuJet(7, [true, false, true, false, false], 100);
    expect(tard.map((p) => p.index)).toEqual([0, 2]);
    for (const p of tard) {
      expect(p.arretMs).toBe(TUMBLE_MS + landingRank(7, p.index) * TUMBLE_STAGGER_MS);
      expect(p.contactMs).toBeCloseTo(100 + FIRST_CONTACT * (p.arretMs - 100), 6);
    }
  });

  it('premier lancer : un jet à t = 0, puis un roulis par dé, chacun fini sur son arrêt', () => {
    changer({ rollId: 1, shownDice: [1, 2, 3, 4, 5] });
    expect(moments()).toEqual(['jet', 'roule', 'roule', 'roule', 'roule', 'roule']);
    expect(journal[0]!.retard).toBe(0);
    const arrets = [0, 1, 2, 3, 4].map((i) => (TUMBLE_MS + landingRank(1, i) * TUMBLE_STAGGER_MS) / 1000);
    journal.slice(1).forEach((entree, n) => {
      const arretPrise = CATALOGUE.roule.fichiers.find(([nom]) => nom === entree.fichier)![2]!;
      // Fin du son dans le temps : départ + (arrêt de la prise − position de départ).
      const fin = entree.retard + arretPrise - entree.depuis;
      expect(fin).toBeCloseTo(arrets[n]!, 6);
      // Jamais avant que le dé touche le tapis.
      expect(entree.retard).toBeGreaterThanOrEqual(FIRST_CONTACT * arrets[n]! - 1e-9);
    });
  });

  it('une relance : seuls les dés relancés roulent, et le reste du ramassage retarde le jet', async () => {
    const { auLancer } = await import('./declencheurs.js');
    changer({ rollId: 1, shownDice: [1, 2, 3, 4, 5] });
    journal.length = 0;
    horloge += 3000; // le joueur choisit ses dés
    auLancer(horloge);
    expect(moments()).toEqual(['gobelet']);
    horloge += 50; // le serveur répond 50 ms après le clic
    changer({ rollId: 2, shownDice: [6, 2, 6, 4, 6], shownKept: [false, true, false, true, false] });
    expect(moments()).toEqual(['gobelet', 'jet', 'roule', 'roule', 'roule']);
    expect(journal[1]!.retard).toBeCloseTo((SCOOP_MS - 50) / 1000, 6);
  });

  it('la garde d’un adversaire : gobelet et dé gardé, depuis sa place', () => {
    changer({ rollId: 1, shownDice: [1, 2, 3, 4, 5], rollingSeat: 2, game: { ...(etat.game as object), current: 2 } });
    journal.length = 0;
    changer({ staging: true, shownKept: [true, false, false, false, false] });
    expect(moments()).toEqual(['gobelet', 'garde']);
    // Siège 2 à quatre joueurs, vu du siège 0 : en face, au milieu de l'arc.
    expect(journal[0]!.pan).toBeCloseTo(0, 6);
  });

  it('le crayon, la case rayée, la prime', () => {
    const battement = (event: GameEvent, id: number) => changer({ beat: { id, event } });
    battement({ type: 'slot-scored', seat: 1, slot: 'chance', points: 22, dice: [] }, 1);
    battement({ type: 'slot-scored', seat: 0, slot: 'yams', points: 0, dice: [] }, 2);
    battement({ type: 'bonus-earned', seat: 0, points: 35 }, 3);
    expect(moments()).toEqual(['crayon', 'rayer', 'prime']);
    // Siège 1 : premier à ma gauche.
    expect(journal[0]!.pan).toBeCloseTo(-0.4, 6);
  });

  it('le Yams sonne en couches quand le dernier dé s’arrête ; la grande suite aussi', () => {
    changer({
      rollId: 1,
      shownDice: [6, 6, 6, 6, 6],
      landing: { rollId: 1, landsAtMs: 760, combo: 'yams', celebrateMs: 900 },
    });
    journal.length = 0;
    changer({ settledRollId: 1 });
    expect(moments()).toEqual(['yams-bois', 'yams-jingle', 'yams-bravo']);
    expect(journal.map((e) => e.retard)).toEqual([0, 0.1, 0.3]);

    changer({
      rollId: 2,
      shownDice: [2, 3, 4, 5, 6],
      landing: { rollId: 2, landsAtMs: 760, combo: 'grandeSuite', celebrateMs: 700 },
    });
    journal.length = 0;
    changer({ settledRollId: 2 });
    expect(moments()).toEqual(['grande-suite']);
  });

  it('une main sans fête ne sonne pas à l’arrêt', () => {
    changer({ rollId: 1, shownDice: [1, 1, 2, 3, 5], landing: { rollId: 1, landsAtMs: 760, combo: null, celebrateMs: 0 } });
    journal.length = 0;
    changer({ settledRollId: 1 });
    expect(moments()).toEqual([]);
  });

  it('la fin de partie sonne une fois, pas au retour sur une partie déjà finie', () => {
    changer({ game: { ...(etat.game as object), over: true } });
    changer({ game: { ...(etat.game as object), over: true } });
    expect(moments()).toEqual(['fin']);
    journal.length = 0;
    etat = { ...etatDeBase(), game: null };
    changer({ game: { seat: 0, current: 0, players: JOUEURS, over: true } });
    expect(moments()).toEqual([]);
  });
});

describe('panoramique des sièges', () => {
  it('moi au centre, les autres de gauche à droite dans l’ordre du jeu', async () => {
    const { panDuSiege } = await import('./declencheurs.js');
    const six = { seat: 3, players: new Array(6).fill(null) } as never;
    expect(panDuSiege(3, six)).toBe(0);
    expect(panDuSiege(4, six)).toBeCloseTo(-0.4, 6);
    expect(panDuSiege(2, six)).toBeCloseTo(0.4, 6);
    expect(panDuSiege(1, { seat: 0, players: [null, null] } as never)).toBe(0);
    expect(panDuSiege(1, null)).toBe(0);
  });
});
