/**
 * Racine du client : branchement du socket, choix de l'écran, messages.
 *
 * Tout ce qui vient du serveur passe par la file d'affichage (`queue.ts`) et
 * jamais directement par le magasin : c'est elle qui décide du rythme, et elle
 * doit rester le seul chemin, sans quoi une charge utile appliquée en direct
 * ferait apparaître un chiffre dans une case avant que les dés ne se posent.
 */

import { LienArcade } from '@tombp/arcade';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';

import type { NoticePayload, SyncPayload } from '@yamstom/engine';

import {
  ANNOUNCEMENT_MS,
  NOTICE_MS,
  prefersReducedMotion,
  REDUCED_TEMPO,
  seatOf,
  SPRING,
} from './anim/tokens.js';
import { autoFirstRoll, forgetAutoRoll, joinTable } from './lib/actions.js';
import { ARCADE_ID, loadName, loadToken } from './lib/identity.js';
import { createSyncQueue } from './lib/queue.js';
import { brancherTableLocale, fermerIci, reprendreIci, tableLocale } from './local/index.js';
import { partieGardee } from './local/memoire.js';
import { Accueil } from './poche/Accueil.js';
import { Autour } from './poche/Autour.js';
import { usePoche } from './poche/telephone.js';
import { useRoute } from './lib/router.js';
import { socket } from './lib/socket.js';
import { useStore, type Announcement, type Notice } from './lib/store.js';
import { Home } from './screens/Home.js';
import { Lobby } from './screens/Lobby.js';
import { Table } from './screens/Table.js';

export function App() {
  const route = useRoute();
  const room = useStore((state) => state.room);
  const game = useStore((state) => state.game);
  const connected = useStore((state) => state.connected);
  const local = useStore((state) => state.local);
  const ici = route.name === 'ici';
  const poche = usePoche() || ici || local;

  // Une seule file pour toute la vie de l'application : elle porte l'horloge
  // des animations, la recréer ramènerait la table au présent d'un coup.
  const queue = useMemo(() => {
    const store = useStore.getState();
    return createSyncQueue(
      {
        applyState: store.applyState,
        playBeat: store.playBeat,
        setSyncing: store.setSyncing,
      },
      { tempo: prefersReducedMotion() ? REDUCED_TEMPO : 1 },
    );
  }, []);

  // Un seul téléphone : même file, mais c'est l'appareil qui tient la table.
  // L'adresse `#/ici` la retrouve après un rechargement, la quitter la ferme.
  useEffect(() => {
    brancherTableLocale(queue);
  }, [queue]);
  useEffect(() => {
    if (ici && !tableLocale.enCours) {
      const gardee = partieGardee();
      if (gardee !== null) reprendreIci(gardee);
    } else if (!ici && tableLocale.enCours) fermerIci();
  }, [ici]);

  // Chaque reconnexion ouvre un socket neuf, que le serveur ne rattache à
  // personne : il faut se réinscrire à la table, sinon on reste connecté sans
  // plus rien recevoir. `epoch` déclenche cette reprise.
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    const store = useStore.getState();
    const onSync = (payload: SyncPayload) => queue.push(payload);
    const onNotice = ({ message, tone }: NoticePayload) => store.pushNotice(message, tone);
    const onConnect = () => {
      store.setConnected(true);
      setEpoch((value) => value + 1);
    };
    const onDisconnect = () => {
      store.setConnected(false);
      // Ce qui restait à jouer décrit un état qu'on ne peut plus confirmer :
      // on le jette plutôt que d'animer dans le vide.
      queue.clear();
    };

    socket.on('sync', onSync);
    socket.on('notice', onNotice);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    store.setConnected(socket.connected);
    return () => {
      socket.off('sync', onSync);
      socket.off('notice', onNotice);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [queue]);

  // Reprise automatique, au chargement comme après une coupure : on ne rejoint
  // tout seul que si l'on a déjà une place à cette table et un pseudo connu.
  const code = route.name === 'table' ? route.code : '';
  useEffect(() => {
    if (!connected || code === '') return;
    const name = loadName();
    if (name === '' || loadToken(code) === undefined) return;
    void joinTable(code, name);
  }, [connected, code, epoch]);

  /**
   * Le premier lancer, envoyé sans attendre de clic.
   *
   * R20 interdit de garder le moindre dé au premier lancer : ce clic ne porte
   * aucune décision. À six joueurs et treize tours, c'est 78 clics vides par
   * partie, chacun avec son aller-retour réseau — le seul poste de dépense
   * qu'on puisse supprimer sans rien retirer au jeu.
   *
   * Il vit ici et non dans la table : c'est une propriété du client, pas de
   * l'écran, et il doit tenir à travers un remontage de composant. `autoRolled`
   * garde l'empreinte du tour déjà servi, ce qui le rend insensible au double
   * montage de `StrictMode` comme à un `sync` qui repasse.
   */
  useEffect(() => {
    // Autour d'un seul téléphone, on se le passe : les dés attendent qu'on les lance.
    if (!local) void autoFirstRoll(game);
  }, [game, local]);

  // Une revanche vide les grilles et remet les compteurs à zéro : le premier
  // lancer de la partie suivante doit pouvoir repartir.
  const status = room?.status ?? null;
  useEffect(() => {
    if (status !== 'playing') forgetAutoRoll();
  }, [status]);

  const screen =
    room === null ? (
      ici ? <Autour /> : poche ? <Accueil initialCode={code} /> : <Home initialCode={code} />
    ) : room.status === 'lobby' ? (
      <Lobby room={room} />
    ) : (
      <Table room={room} />
    );

  // Une partie finie doit pouvoir se quitter sans passer par la barre
  // d'adresse : le retour au hub apparaît au moment où l'on cherche la sortie,
  // et nulle part ailleurs pendant la partie.
  //
  // Dès que le panneau de fin est à l'écran, la sortie vit dedans, avec les deux
  // autres. Flottante, elle se posait au bas de l'écran sans savoir ce qu'il y
  // avait dessous — et il y avait « Revanche » sur un téléphone, la ligne des
  // totaux sur un écran de bureau. Ce flotteur ne sert plus qu'au cas où la
  // table s'est terminée sans que la grille soit là pour le dire.
  const over = room !== null && room.status === 'finished' && game?.over !== true;

  return (
    <div className="relative h-full" data-poche={poche ? 'oui' : undefined}>
      {screen}

      <LiveRegion />
      <Announcements />
      <Notices />

      {over && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-(--z-toast) flex justify-center">
          <div className="pointer-events-auto anim-rise">
            <LienArcade id={ARCADE_ID} />
          </div>
        </div>
      )}

      <AnimatePresence>
        {/* Au téléphone, la coupure se dit dans l'écran lui-même : ce bandeau le couvrirait. */}
        {!connected && !poche && (
          <motion.div
            initial={{ y: -30 }}
            animate={{ y: 0 }}
            exit={{ y: -30 }}
            transition={SPRING.panel}
            aria-hidden="true"
            className="fixed inset-x-0 top-0 z-(--z-system) py-1.5 text-center font-mono text-xs font-bold"
            style={{ background: 'var(--crayon)', color: '#fdf3ec' }}
          >
            Liaison perdue — reconnexion en cours…
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * L'unique région vocale de l'application.
 *
 * Elle est alimentée par la **file d'affichage**, jamais par le `sync` brut.
 * C'est toute la différence entre entendre « Marie lance 3, 3, 5, 1, 6 ; Marie
 * inscrit 24 au carré ; Marie décroche le bonus ; à vous de jouer » dans
 * l'ordre où les choses se passent à l'écran, et entendre les quatre phrases
 * empilées au moment où le paquet arrive, avant que le premier dé ne soit posé.
 *
 * Il n'y en a qu'une. Les bannières visibles et les messages d'erreur sont
 * `aria-hidden` : ils redisent ce qui est déjà annoncé ici, et deux régions
 * vives qui se répondent sont pires qu'aucune.
 */
function LiveRegion() {
  const live = useStore((state) => state.live);
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {live?.text ?? ''}
    </div>
  );
}

function Notices() {
  const notices = useStore((state) => state.notices);
  const dismiss = useStore((state) => state.dismissNotice);
  return (
    <div
      aria-hidden="true"
      className="messages pointer-events-none fixed inset-x-0 bottom-4 z-(--z-announce) flex flex-col items-center gap-2 px-4"
    >
      <AnimatePresence initial={false}>
        {notices.map((notice) => (
          <NoticeCard key={notice.id} notice={notice} onDone={() => dismiss(notice.id)} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function NoticeCard({ notice, onDone }: { notice: Notice; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [onDone]);

  const error = notice.tone === 'error';

  return (
    <motion.div
      layout
      initial={{ y: 12, opacity: 0, scale: 0.97 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 6, opacity: 0, scale: 0.97 }}
      transition={SPRING.badge}
      className="pointer-events-auto rounded-lg px-4 py-2.5 text-sm font-semibold"
      style={{
        background: error ? 'var(--crayon)' : '#fffdf7',
        color: error ? '#fdf3ec' : 'var(--ink-hi)',
        boxShadow: 'var(--lift-3)',
        border: error ? 'none' : '1px solid var(--rule-firm)',
      }}
    >
      {notice.message}
    </motion.div>
  );
}

function Announcements() {
  const announcements = useStore((state) => state.announcements);
  const dismiss = useStore((state) => state.dismissAnnouncement);
  return (
    <div
      aria-hidden="true"
      className="annonces pointer-events-none fixed inset-x-0 top-4 z-(--z-announce) flex flex-col items-center gap-2 px-4"
    >
      <AnimatePresence initial={false}>
        {announcements.map((announcement) => (
          <AnnouncementCard
            key={announcement.id}
            announcement={announcement}
            onDone={() => dismiss(announcement.id)}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

function AnnouncementCard({
  announcement,
  onDone,
}: {
  announcement: Announcement;
  onDone: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, ANNOUNCEMENT_MS);
    return () => clearTimeout(timer);
  }, [onDone]);

  const accent =
    announcement.tone === 'bad'
      ? 'var(--crayon)'
      : announcement.tone === 'good'
        ? 'var(--or)'
        : 'var(--bille)';
  const identity = announcement.seat === null ? null : seatOf(announcement.seat);

  return (
    <motion.div
      layout
      initial={{ y: -12, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -8, opacity: 0, scale: 0.96 }}
      transition={SPRING.badge}
      className="flex items-center gap-3 rounded-lg px-4 py-2.5"
      style={{
        background: '#fffdf7',
        boxShadow: `var(--lift-3), inset 0 0 0 1px ${accent}`,
      }}
    >
      {identity !== null && (
        <span
          className={`motif motif-${identity.motif} grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold`}
          style={{ background: identity.color, color: identity.ink }}
        >
          <span className="relative z-(--z-mark)">{identity.mark}</span>
        </span>
      )}
      <span className="text-sm font-bold" style={{ color: accent }}>
        {announcement.text}
      </span>
      {announcement.detail !== null && (
        <span className="tnum text-xs" style={{ color: 'var(--ink-lo)' }}>
          {announcement.detail}
        </span>
      )}
    </motion.div>
  );
}
