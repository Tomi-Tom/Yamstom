/**
 * Les deux endroits où le client décide seul, et où il s'est trompé.
 *
 * Le reste de `actions.ts` n'est qu'un passe-plat vers `request` : le tester
 * reviendrait à tester le socket. Ces deux-là portent une logique propre — une
 * course et un rattrapage d'échec — et c'est exactement celle qui avait cassé.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GameView, RoomOptions } from '@yamstom/engine';

// Le magasin lit les préférences au chargement du module : sans stockage, son
// simple import jette. Les tests tournent sous Node, pas sous jsdom.
const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});

const sent: { event: string; payload: unknown }[] = [];
let reply: (event: string) => unknown = () => null;

vi.mock('./socket.js', () => ({
  request: (event: string, payload: unknown) => {
    sent.push({ event, payload });
    return Promise.resolve(reply(event));
  },
}));

vi.mock('./router.js', () => ({ goHome: () => undefined, goToTable: () => undefined }));

const { autoFirstRoll, forgetAutoRoll, updateOptions } = await import('./actions.js');
const { useStore } = await import('./store.js');

const OPTIONS: RoomOptions = {
  bonusSuperieur: true,
  yamsJoker: false,
  grilleRapide: false,
  ordreLibre: false,
  brelanCarreFrancais: false,
  yamsSec: false,
  mulligan: false,
  departageEgalites: false,
  tempsParTour: 45,
};

/** Une vue minimale : seuls les champs que `autoFirstRoll` regarde comptent. */
function view(over: Partial<GameView> = {}): GameView {
  return {
    seat: 0,
    myTurn: true,
    rolls: 0,
    turn: 1,
    over: false,
    ...over,
  } as GameView;
}

beforeEach(() => {
  sent.length = 0;
  reply = () => null;
  forgetAutoRoll();
  useStore.getState().reset();
});

describe('autoFirstRoll', () => {
  it('lance une fois, et une seule, pour un tour donné', async () => {
    expect(await autoFirstRoll(view())).toBe(true);
    expect(await autoFirstRoll(view())).toBe(false);
    expect(sent.filter((call) => call.event === 'game:roll')).toHaveLength(1);
  });

  it('ne lance rien quand ce n’est pas notre tour', async () => {
    expect(await autoFirstRoll(view({ myTurn: false }))).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('ne relance pas un tour déjà entamé', async () => {
    expect(await autoFirstRoll(view({ rolls: 2 }))).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('réessaie après un échec, au lieu de laisser le tour mort', async () => {
    reply = () => {
      throw new Error('réseau coupé');
    };
    expect(await autoFirstRoll(view())).toBe(false);
    expect(useStore.getState().firstRollStuck).toBe(true);

    // C'est tout l'enjeu : l'empreinte du tour a été effacée, donc une seconde
    // passe de l'effet renvoie le lancer. Sans cela, la table restait à zéro dé
    // sans aucun bouton jusqu'au minuteur du serveur.
    reply = () => null;
    expect(await autoFirstRoll(view())).toBe(true);
    expect(useStore.getState().firstRollStuck).toBe(false);
  });

  it('repart à zéro pour la partie suivante', async () => {
    await autoFirstRoll(view());
    forgetAutoRoll();
    expect(await autoFirstRoll(view())).toBe(true);
    expect(sent.filter((call) => call.event === 'game:roll')).toHaveLength(2);
  });
});

describe('updateOptions', () => {
  it('empile deux bascules rapides au lieu d’en perdre une', async () => {
    useStore.setState({
      room: { code: 'ABCD', options: OPTIONS } as never,
    });

    // Les deux partent sans attendre la réponse de la première, exactement comme
    // deux clics enchaînés. Le second doit porter la première.
    await Promise.all([
      updateOptions({ yamsJoker: true }),
      updateOptions({ mulligan: true }),
    ]);

    const last = sent.at(-1)?.payload as { options: RoomOptions };
    expect(last.options.yamsJoker).toBe(true);
    expect(last.options.mulligan).toBe(true);
    // Et rien d'autre n'a bougé au passage.
    expect(last.options.bonusSuperieur).toBe(true);
    expect(last.options.grilleRapide).toBe(false);
  });

  it('revient à la vérité du serveur quand plus rien n’est en vol', async () => {
    useStore.setState({ room: { code: 'ABCD', options: OPTIONS } as never });
    await updateOptions({ yamsJoker: true });

    // Le serveur a refusé, ou l'hôte a changé d'avis : le brouillon ne doit pas
    // survivre, sinon il ressusciterait une option que la table n'a plus.
    useStore.setState({
      room: { code: 'ABCD', options: { ...OPTIONS, yamsJoker: false } } as never,
    });
    await updateOptions({ mulligan: true });

    const last = sent.at(-1)?.payload as { options: RoomOptions };
    expect(last.options.yamsJoker).toBe(false);
    expect(last.options.mulligan).toBe(true);
  });
});
