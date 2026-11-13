/**
 * La banque de sons : charger les fichiers, les décoder, les jouer.
 *
 * Même moteur que Belotom. Tout passe par le contexte et le bus du cadre commun
 * (`@tombp/arcade`) : le bouton de son et le volume partagé de la collection
 * s'appliquent donc sans rien faire ici. La banque est une fabrique dont on
 * injecte les dépendances (contexte, chargement, horloge, hasard) : c'est ce qui
 * permet de la tester avec un faux contexte, sans navigateur ni oreille.
 *
 * Les règles, dans l'ordre où elles s'appliquent :
 *
 * 1. **Rien avant le premier geste.** `precharger()` est appelé au premier
 *    appui ; l'accueil ne coûte aucun octet audio. Les sons de dés passent
 *    d'abord (ils servent dans la seconde), le reste suit en tâche de fond,
 *    l'ambiance en dernier.
 * 2. **Opus d'abord, AAC sinon.** Si un `.ogg` ne se décode pas (Safari avant
 *    18.4), la banque bascule une fois pour toutes sur les `.m4a`.
 * 3. **Pas prêt, pas de son.** Un son en retard sur son geste est pire qu'un
 *    silence : un fichier pas encore décodé ne joue pas.
 * 4. **Jamais deux fois de suite la même prise**, hauteur ±3 à 4 %, volume
 *    −2…0 dB : cinq dés qui s'arrêtent ne sonnent pas comme une mitraillette.
 * 5. **Anti-rafale** : un même moment ne se pose pas à moins de 40 ms d'un
 *    autre, comptés à l'heure où il *sonne* (un jet programme ses cinq dés
 *    d'un coup, chacun à son heure).
 */

import { CATALOGUE, PRIORITAIRES, type Moment } from './catalogue.js';

export type Format = 'ogg' | 'm4a';

export interface Dependances {
  /** Le contexte audio s'il est ouvert, sans l'ouvrir. */
  contexte: () => AudioContext | null;
  /** Le nœud où brancher les sons (le bus de volume de l'arcade). */
  sortie: () => AudioNode | null;
  /** Récupère les octets d'un fichier. */
  charger: (url: string) => Promise<ArrayBuffer>;
  /** Le dossier des sons, avec sa barre finale. */
  base: string;
  /** Horloge en millisecondes. */
  maintenant: () => number;
  /** Un nombre dans [0, 1). */
  aleatoire: () => number;
  /** Repousse un travail de fond à un moment calme. */
  differer: (travail: () => void) => void;
  /** Prévenu à chaque son joué (journal de vérification). */
  journal?: (entree: EntreeJournal) => void;
}

export interface EntreeJournal {
  moment: Moment;
  fichier: string;
  /** Instant de la demande, en millisecondes (horloge `maintenant`). */
  t: number;
  pan: number;
  /** Attente avant le son, en secondes. */
  retard: number;
  /** Début de lecture dans le fichier, en secondes (silence de tête compris). */
  depuis: number;
  /** Ce que l'appelant veut retrouver dans le journal (le dé d'un « roule »). */
  marque?: string;
}

export interface OptionsJeu {
  /** Panoramique, de −1 (gauche) à 1 (droite). */
  pan?: number;
  /** Décalage de hauteur fixe, en cents ; remplace la variation aléatoire. */
  cents?: number;
  /** Attente avant de jouer, en secondes. */
  retard?: number;
  /** Gain ajouté, en dB. */
  gainDb?: number;
  /** Recopiée telle quelle dans le journal. */
  marque?: string;
  /**
   * Choisit la position de lecture une fois la prise tirée : rend l'attente et
   * le début dans le fichier (secondes). Sert à caler la *fin* d'un son — l'arrêt
   * d'un dé — sur une image.
   */
  caler?: (prise: { nom: string; arretS: number | undefined; duree: number }) => {
    retard: number;
    depuis: number;
    /** L'instant qui compte pour l'anti-rafale (s) : l'arrêt du dé, pas le début du son. */
    repere?: number;
  };
}

/** Un même moment ne sonne pas deux fois à moins de ça. */
export const ANTI_RAFALE_MS = 40;

/** Seuil du silence de tête qu'on saute (≈ −50 dBFS) et durée maximale examinée. */
const SEUIL_SILENCE = 0.003;
const TETE_MAX_S = 0.12;

interface Tampon {
  buffer: AudioBuffer;
  /** Silence de tête à sauter (délai d'amorce de l'AAC notamment), en secondes. */
  debut: number;
}

interface EnCours {
  source: AudioBufferSourceNode;
  gain: GainNode;
  fin: number;
}

const dbVersGain = (db: number): number => 10 ** (db / 20);

/** Le premier échantillon audible, pour démarrer pile sur l'attaque. */
export function silenceDeTete(buffer: AudioBuffer): number {
  const donnees = buffer.getChannelData(0);
  const fin = Math.min(donnees.length, Math.round(buffer.sampleRate * TETE_MAX_S));
  for (let i = 0; i < fin; i += 1) {
    if (Math.abs(donnees[i]!) > SEUIL_SILENCE) return Math.max(0, i / buffer.sampleRate - 0.002);
  }
  return 0;
}

function decoder(ctx: AudioContext, octets: ArrayBuffer): Promise<AudioBuffer> {
  // Les vieux Safari ne connaissent que la forme à rappels.
  return new Promise((resoudre, rejeter) => {
    const promesse = ctx.decodeAudioData(octets, resoudre, rejeter) as Promise<AudioBuffer> | undefined;
    promesse?.then?.(resoudre, rejeter);
  });
}

export function creerBanque(dep: Dependances) {
  const tampons = new Map<string, Tampon>();
  const enCours = new Map<string, Promise<void>>();
  const dernierePrise = new Map<Moment, string>();
  /** Heures (ms) auxquelles chaque moment est programmé, pour l'anti-rafale. */
  const programmes = new Map<Moment, number[]>();
  /** Ce qui sonne encore, par moment : de quoi le couper (le gobelet quand les dés partent). */
  const vivants = new Map<Moment, EnCours[]>();
  let format: Format = 'ogg';
  let lance = false;

  let boucle: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  let ambianceVoulue = false;

  async function chargerFichier(ctx: AudioContext, nom: string): Promise<void> {
    if (tampons.has(nom)) return;
    const essayer = async (f: Format): Promise<AudioBuffer> =>
      decoder(ctx, await dep.charger(`${dep.base}${nom}.${f}`));
    let buffer: AudioBuffer;
    if (format === 'ogg') {
      try {
        buffer = await essayer('ogg');
      } catch {
        // Pas d'Opus ici : tous les fichiers suivants partiront en AAC.
        format = 'm4a';
        buffer = await essayer('m4a');
      }
    } else {
      buffer = await essayer('m4a');
    }
    tampons.set(nom, { buffer, debut: silenceDeTete(buffer) });
  }

  function chargerMoment(moment: Moment): Promise<void> {
    const ctx = dep.contexte();
    if (!ctx) return Promise.resolve();
    return Promise.all(
      CATALOGUE[moment].fichiers.map(([nom]) => {
        let promesse = enCours.get(nom);
        if (!promesse) {
          // Un fichier introuvable reste muet ; il ne bloque pas les autres.
          promesse = chargerFichier(ctx, nom).catch(() => undefined);
          enCours.set(nom, promesse);
        }
        return promesse;
      }),
    ).then(() => undefined);
  }

  /**
   * Charge tout, dans l'ordre utile. À appeler au premier geste, une fois le
   * contexte ouvert ; les appels suivants ne refont rien.
   */
  async function precharger(): Promise<void> {
    if (lance || !dep.contexte()) return;
    lance = true;
    await Promise.all(PRIORITAIRES.map(chargerMoment));
    const reste = (Object.keys(CATALOGUE) as Moment[]).filter(
      (moment) => !PRIORITAIRES.includes(moment) && moment !== 'ambiance',
    );
    await new Promise<void>((fini) =>
      dep.differer(() => {
        void Promise.all(reste.map(chargerMoment)).then(() => fini());
      }),
    );
    // L'ambiance ferme la marche : 75 Ko qui ne servent qu'à l'arrière-plan.
    await chargerMoment('ambiance');
    if (ambianceVoulue) demarrerAmbiance();
  }

  function prets(moment: Moment): string[] {
    return CATALOGUE[moment].fichiers.map(([nom]) => nom).filter((nom) => tampons.has(nom));
  }

  /** Tire une prise prête, jamais la même que la précédente quand on a le choix. */
  function choisir(moment: Moment): string | null {
    const disponibles = prets(moment);
    if (disponibles.length === 0) return null;
    const precedente = dernierePrise.get(moment);
    const candidats = disponibles.length > 1 ? disponibles.filter((nom) => nom !== precedente) : disponibles;
    const nom = candidats[Math.min(candidats.length - 1, Math.floor(dep.aleatoire() * candidats.length))]!;
    dernierePrise.set(moment, nom);
    return nom;
  }

  function brancher(ctx: AudioContext, sortie: AudioNode, source: AudioNode, gain: GainNode, pan: number): void {
    source.connect(gain);
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panoramique = ctx.createStereoPanner();
      panoramique.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panoramique);
      panoramique.connect(sortie);
    } else {
      gain.connect(sortie);
    }
  }

  /** Vrai si le moment a déjà un son programmé à moins de 40 ms de `quand`. */
  function enRafale(moment: Moment, quand: number): boolean {
    const liste = (programmes.get(moment) ?? []).filter((t) => t > quand - 2000);
    programmes.set(moment, liste);
    return liste.some((t) => Math.abs(t - quand) < ANTI_RAFALE_MS);
  }

  /** Joue un moment. Renvoie le nom de la prise jouée, ou `null` (silence). */
  function jouer(moment: Moment, options: OptionsJeu = {}): string | null {
    const ctx = dep.contexte();
    const sortie = dep.sortie();
    if (!ctx || !sortie || ctx.state !== 'running') return null;
    const t = dep.maintenant();
    const quandDemande = t + Math.max(0, options.retard ?? 0) * 1000;
    if (options.caler === undefined && enRafale(moment, quandDemande)) return null;
    const nom = choisir(moment);
    if (!nom) return null;

    const fiche = CATALOGUE[moment];
    const prise = fiche.fichiers.find(([n]) => n === nom)!;
    const { buffer, debut } = tampons.get(nom)!;
    let retard = Math.max(0, options.retard ?? 0);
    let depuis = 0;
    let repere = retard;
    if (options.caler) {
      const cale = options.caler({ nom, arretS: prise[2], duree: buffer.duration });
      retard = Math.max(0, cale.retard);
      depuis = Math.max(0, cale.depuis);
      repere = cale.repere ?? retard;
      if (enRafale(moment, t + repere * 1000)) return null;
    }
    programmes.get(moment)!.push(t + repere * 1000);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    let vitesse = 1;
    if (options.cents !== undefined) {
      vitesse = 2 ** (options.cents / 1200);
    } else if (fiche.hauteurPct > 0) {
      vitesse = 1 + ((dep.aleatoire() * 2 - 1) * fiche.hauteurPct) / 100;
    }
    source.playbackRate.value = vitesse;
    const gain = ctx.createGain();
    gain.gain.value = dbVersGain(prise[1] - 2 * dep.aleatoire() + (options.gainDb ?? 0));
    const pan = options.pan ?? 0;
    brancher(ctx, sortie, source, gain, pan);
    // Le silence de tête (amorce de l'AAC) décale tout le fichier : un départ
    // en plein fichier se compte à partir de là, lui aussi.
    const position = debut + depuis;
    const quand = ctx.currentTime + retard;
    source.start(quand, position);
    const vivant: EnCours = { source, gain, fin: quand + (buffer.duration - position) / vitesse };
    const liste = (vivants.get(moment) ?? []).filter((v) => v.fin > ctx.currentTime);
    liste.push(vivant);
    vivants.set(moment, liste);
    dep.journal?.({
      moment,
      fichier: nom,
      t,
      pan,
      retard,
      depuis: position,
      ...(options.marque === undefined ? {} : { marque: options.marque }),
    });
    return nom;
  }

  /** Coupe en douceur (60 ms) ce qui sonne encore d'un moment : le gobelet quand les dés partent. */
  function couper(moment: Moment): void {
    const ctx = dep.contexte();
    const liste = vivants.get(moment);
    vivants.delete(moment);
    if (!ctx || !liste) return;
    for (const { source, gain, fin } of liste) {
      if (fin <= ctx.currentTime) continue;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      try {
        source.stop(ctx.currentTime + 0.12);
      } catch {
        /* déjà arrêtée */
      }
    }
  }

  function demarrerAmbiance(): void {
    if (boucle) return;
    const ctx = dep.contexte();
    const sortie = dep.sortie();
    const tampon = tampons.get('ambiance');
    if (!ctx || !sortie || !tampon) return;
    const source = ctx.createBufferSource();
    source.buffer = tampon.buffer;
    source.loop = true;
    // La boucle repart après l'éventuelle amorce de l'AAC : pas de trou au raccord.
    source.loopStart = tampon.debut;
    source.loopEnd = tampon.buffer.duration;
    const gain = ctx.createGain();
    // Entrée en fondu : l'ambiance arrive, elle ne s'allume pas.
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(dbVersGain(CATALOGUE.ambiance.fichiers[0]![1]), ctx.currentTime, 0.6);
    brancher(ctx, sortie, source, gain, 0);
    source.start(ctx.currentTime, tampon.debut);
    boucle = { source, gain };
    dep.journal?.({ moment: 'ambiance', fichier: 'ambiance', t: dep.maintenant(), pan: 0, retard: 0, depuis: tampon.debut });
  }

  function arreterAmbiance(): void {
    const ctx = dep.contexte();
    if (!boucle || !ctx) {
      boucle = null;
      return;
    }
    const { source, gain } = boucle;
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    source.stop(ctx.currentTime + 1.5);
    boucle = null;
  }

  /** Veut-on l'ambiance ? Elle démarre dès que son fichier est prêt. */
  function ambiance(active: boolean): void {
    ambianceVoulue = active;
    if (active) demarrerAmbiance();
    else arreterAmbiance();
  }

  /** La salle se tait un instant (Yams) : l'ambiance baisse puis revient. */
  function assourdirAmbiance(db: number, dureeS: number): void {
    const ctx = dep.contexte();
    if (!boucle || !ctx) return;
    const normal = dbVersGain(CATALOGUE.ambiance.fichiers[0]![1]);
    const { gain } = boucle;
    gain.gain.setTargetAtTime(normal * dbVersGain(db), ctx.currentTime, 0.08);
    gain.gain.setTargetAtTime(normal, ctx.currentTime + dureeS, 0.5);
  }

  return {
    precharger,
    chargerMoment,
    jouer,
    couper,
    ambiance,
    assourdirAmbiance,
    /** Pour les tests et le journal. */
    etat: () => ({ format, prets: [...tampons.keys()], ambiance: boucle !== null }),
  };
}

export type Banque = ReturnType<typeof creerBanque>;
