/**
 * Le salon : qui joue, avec quelles règles.
 *
 * C'est l'écran qui décide de la partie. Les huit variantes y sont écrites en
 * toutes lettres, groupées par ce qu'elles touchent, avec une phrase disant ce
 * qu'elles changent réellement — pas un intitulé énigmatique à cocher au
 * hasard. L'hôte les règle ; les autres les lisent, en lecture seule mais sans
 * rien perdre de l'explication. Arriver à une table sans savoir à quoi on joue
 * est le meilleur moyen de se croire volé au premier coup surprenant, et au
 * Yams les coups surprenants sont exactement ce que règlent ces huit cases.
 */

import { BoutonSon, LienArcade } from '@tombp/arcade';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';

import {
  DEFAULT_OPTIONS,
  slotsFor,
  type PlayerInfo,
  type RoomOptions,
  type RoomView,
} from '@yamstom/engine';

import {
  OPTION_GROUPS,
  OPTION_LIST,
  seatOf,
  SPRING,
  TEMPS_CHOICES,
  type ToggleKey,
} from '../anim/tokens.js';
import { useAtelier } from '../atelier/Etabli.js';
import { SalonAtelier } from '../atelier/SalonAtelier.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { addBot, leaveTable, removeBot, startGame, updateOptions } from '../lib/actions.js';
import { ARCADE_ID } from '../lib/identity.js';
import { invitationLink } from '../lib/router.js';
import { selectMe, useStore } from '../lib/store.js';
import { Salon } from '../poche/Salon.js';
import { usePoche } from '../poche/telephone.js';

export function Lobby({ room }: { room: RoomView }) {
  const playerId = useStore((state) => state.playerId);
  const pushNotice = useStore((state) => state.pushNotice);
  const me = selectMe({ room, playerId });
  const isHost = me?.isHost ?? false;

  const count = room.players.length;
  const canStart = count >= room.minPlayers && count <= room.maxPlayers;
  const taken = [...room.players].sort((a, b) => a.seat - b.seat);
  const free = Array.from({ length: room.maxPlayers }, (_, seat) => seat).filter(
    (seat) => !room.players.some((player) => player.seat === seat),
  );
  const cells = slotsFor(room.options).length;

  /*
    Le pli des variantes : ouvert d'emblée là où la place existe (40 rem), replié
    sur un téléphone. Lu une fois au montage, sans écouteur de redimensionnement
    — on ne fait pas tourner son téléphone pour régler une partie de Yams, et un
    pli qui se rouvre tout seul sous le doigt serait pire que le défaut.
  */
  const [variantesOuvertes, setVariantesOuvertes] = useState(
    () => globalThis.matchMedia?.('(min-width: 40rem)').matches === true,
  );

  // L'écart au défaut, dit comme la table le dit en cours de partie.
  const ecarts = OPTION_LIST.filter(
    (option) => room.options[option.id] !== DEFAULT_OPTIONS[option.id],
  ).map((option) => (room.options[option.id] ? option.label : `sans ${option.label.toLowerCase()}`));
  const resume = ecarts.length > 0 ? ecarts.join(' · ') : 'réglages par défaut';

  const copyLink = async () => {
    const link = invitationLink(room.code, location.origin);
    try {
      await navigator.clipboard.writeText(link);
      pushNotice('Lien d’invitation copié');
    } catch {
      pushNotice(`Partagez le code ${room.code}`);
    }
  };

  // En 16:9, le salon se tient sur l'établi même de la partie.
  const atelier = useAtelier();
  const poche = usePoche();
  if (poche) {
    return <Salon room={room} isHost={isHost} playerId={playerId} canStart={canStart} resume={resume} onCopy={copyLink} />;
  }
  if (atelier) {
    return (
      <SalonAtelier
        room={room}
        isHost={isHost}
        playerId={playerId}
        canStart={canStart}
        count={count}
        taken={taken}
        free={free}
        cells={cells}
        resume={resume}
        onCopy={() => void copyLink()}
      />
    );
  }

  return (
    <div className="desk min-h-full overflow-auto p-4 sm:p-6">
      <motion.main
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={SPRING.panel}
        className="relative z-(--z-page) mx-auto flex w-[min(54rem,100%)] flex-col gap-4"
      >
        {/* --- L'en-tête de la feuille : le code, et comment le partager --- */}
        <header className="sheet flex flex-wrap items-center justify-between gap-3 p-4 sm:gap-4 sm:p-5">
          {/* Le retour à l'arcade ouvre l'en-tête, à gauche : c'est sa place
              dans les onze jeux, et le salon est un écran où l'on peut encore
              partir sans rien perdre. */}
          <div className="flex items-center gap-4">
            <LienArcade id={ARCADE_ID} className="shrink-0" />
            <div>
              <p
                className="text-[11px] font-bold tracking-[0.14em] uppercase"
                style={{ color: 'var(--ink-lo)' }}
              >
                Code de la table
              </p>
              <p className="stamp tnum text-[2.5rem] leading-none font-bold">{room.code}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <BoutonSon />
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void copyLink()}
              className="btn-quiet px-4 py-2.5 text-sm font-semibold"
            >
              Copier l’invitation
            </button>
            <button
              type="button"
              onClick={() => void leaveTable()}
              className="btn-quiet px-4 py-2.5 text-sm font-semibold"
            >
              Quitter
            </button>
          </div>
        </header>

        {/* --- Les sièges --- */}
        <section className="sheet p-4 sm:p-5">
          <SectionTitle
            title="À la table"
            aside={`${String(count)} joueur${count > 1 ? 's' : ''} sur ${String(room.maxPlayers)} · ${String(cells)} cases, donc ${String(cells)} tours`}
          >
            {isHost && count < room.maxPlayers && (
              <button
                type="button"
                onClick={() => void addBot(count)}
                className="btn-quiet px-3 py-1.5 text-xs font-bold"
              >
                + Robot
              </button>
            )}
          </SectionTitle>

          {/*
            Les sièges occupés en cartes, les libres en une seule bande comptée.
            Six « Place libre » identiques tenaient six cartes, soit les deux
            tiers d'un écran de téléphone pour une information qui tient en
            trois mots. La bande garde les pastilles des sièges restants : on y
            lit toujours quelle couleur attend qui arrive.
          */}
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {taken.map((player) => (
              <SeatRow
                key={player.seat}
                seat={player.seat}
                player={player}
                isMe={player.id === playerId}
                isHost={isHost}
              />
            ))}
            {free.length > 0 && <FreeSeats seats={free} />}
          </ul>

          <p className="mt-3 text-xs max-sm:sr-only" style={{ color: 'var(--ink-lo)' }}>
            Les sièges sont attribués dans l’ordre d’arrivée, et ils fixent l’ordre de jeu
            pour toute la partie. Un joueur qui part en cours de route est remplacé par un
            robot : la partie des autres n’a pas à s’arrêter.
          </p>
        </section>

        {/* --- Les huit variantes, repliées derrière ce qu'elles changent --- */}
        <section className="sheet p-4 sm:p-5">
          {/*
            Dépliées, les huit cases et leurs phrases d'explication faisaient à
            elles seules un écran et demi de téléphone — et neuf fois sur dix
            on n'y touche pas. Le résumé dit l'écart au défaut en une ligne ;
            qui veut régler ouvre. Sur un écran large, le pli s'ouvre de
            lui-même au premier rendu : la place existe, et l'hôte y règle la
            partie sans clic supplémentaire.
          */}
          <details
            data-testid="repli-variantes"
            open={variantesOuvertes}
            onToggle={(event) => setVariantesOuvertes(event.currentTarget.open)}
          >
            <summary className="cursor-pointer list-none">
              <SectionTitle
                title="Les règles de la maison"
                aside={isHost ? 'vous décidez' : 'réglées par l’hôte'}
              >
                <span className="text-[11px] font-bold" style={{ color: 'var(--bille)' }}>
                  {variantesOuvertes ? 'replier' : 'déplier'}
                </span>
              </SectionTitle>
              <p className="pt-2 text-xs" style={{ color: 'var(--ink-lo)' }}>
                {resume}
              </p>
            </summary>

          <div className="mt-4 flex flex-col gap-5">
            {OPTION_GROUPS.map((group) => (
              <fieldset key={group.id} className="border-0 p-0">
                <legend className="flex items-baseline gap-2 pb-2">
                  <span className="text-sm font-bold">{group.title}</span>
                  <span className="text-xs" style={{ color: 'var(--ink-lo)' }}>
                    {group.lead}
                  </span>
                </legend>
                <div className="grid gap-2 lg:grid-cols-2">
                  {group.options.map((copy) => (
                    <VariantToggle
                      key={copy.id}
                      id={copy.id}
                      label={copy.label}
                      hint={copy.hint}
                      options={room.options}
                      editable={isHost}
                    />
                  ))}
                </div>
              </fieldset>
            ))}

            <TurnClockPicker options={room.options} editable={isHost} />
          </div>

          {!isHost && (
            <p className="mt-4 text-xs" style={{ color: 'var(--ink-lo)' }}>
              Seul l’hôte peut modifier les variantes. Elles se figent au lancement de la
              partie et ne bougent plus jusqu’à la fin.
            </p>
          )}
          </details>
        </section>

        {/* --- Le réglage personnel, séparé des variantes de la table --- */}
        <section className="sheet p-4 sm:p-5">
          <SectionTitle title="Votre confort" aside="ne concerne que votre écran" />
          <div className="mt-3">
            <DiceNumeralsToggle />
          </div>
        </section>

        {/*
          Le lancement reste sous le pouce. En flux, il tombait au bas d'un
          document de trois écrans : l'hôte devait redescendre tout le salon
          pour lancer, chaque fois qu'il ajoutait un robot. Amarré, il ne bouge
          plus ; là où la place existe, il reprend sa position en flux.
        */}
        <div
          className="lobby-launch-dock sticky bottom-0 -mx-4 flex flex-col border-t bg-[var(--paper-desk)] px-4 pt-3 pb-[calc(0.9rem+env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0"
          style={{ borderColor: 'var(--rule-firm)' }}
        >
          {isHost ? (
            <button
              type="button"
              onClick={() => void startGame()}
              disabled={!canStart}
              className="btn-ink px-4 py-4 text-lg font-bold"
            >
              {canStart
                ? 'Lancer la partie'
                : `Il faut au moins ${String(room.minPlayers)} joueurs (${String(count)} sur ${String(room.maxPlayers)})`}
            </button>
          ) : (
            <p className="py-3 text-center text-sm" style={{ color: 'var(--ink-mid)' }}>
              {canStart
                ? 'Tout est prêt — l’hôte peut lancer la partie.'
                : `En attente de joueurs (${String(count)} sur ${String(room.maxPlayers)})`}
            </p>
          )}
        </div>
      </motion.main>
    </div>
  );
}

function SectionTitle({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b pb-2" style={{ borderColor: 'var(--rule)' }}>
      <h2 className="text-base font-bold tracking-tight">{title}</h2>
      <span className="flex items-center gap-3">
        {aside !== undefined && (
          <span className="text-[11px] font-semibold" style={{ color: 'var(--ink-lo)' }}>
            {aside}
          </span>
        )}
        {children}
      </span>
    </div>
  );
}

/**
 * Une place à la table.
 *
 * La pastille porte les trois clés d'identité du siège d'un coup : la couleur
 * du feutre, l'initiale, et le motif. C'est ici qu'on les apprend, avant que la
 * partie ne s'en serve dans une grille où l'on n'aura plus le temps de lire.
 *
 * On ne propose pas de changer de place : le protocole déclare bien un
 * `room:seat`, mais aucun gestionnaire ne l'écoute côté serveur. Un bouton qui
 * expire au bout de huit secondes vaut moins que pas de bouton du tout.
 */
export function SeatRow({
  seat,
  player,
  isMe,
  isHost,
}: {
  seat: number;
  player: PlayerInfo;
  isMe: boolean;
  isHost: boolean;
}) {
  const identity = seatOf(seat);

  return (
    <motion.li
      layout
      transition={SPRING.badge}
      className="card flex items-center gap-3 px-3 py-2.5"
      style={{
        background: isMe ? identity.wash : undefined,
        boxShadow: isMe ? `inset 0 0 0 2px ${identity.color}` : undefined,
      }}
    >
      <span
        className={`motif motif-${identity.motif} grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold`}
        style={{ background: identity.color, color: identity.ink }}
      >
        <span className="relative z-(--z-mark)">{identity.mark}</span>
      </span>

      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-bold">
          {player.name}
          {isMe && <span style={{ color: 'var(--ink-lo)' }}> (vous)</span>}
        </span>
        <span className="text-[11px] font-semibold" style={{ color: identity.shade }}>
          {identity.name} · siège {seat + 1}
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-1.5">
        {player.isHost && <Badge tone="ink">Hôte</Badge>}
        {player.isBot && <Badge tone="mute">Robot</Badge>}
        {player.standIn && <Badge tone="alert">Remplacé</Badge>}
        {!player.connected && !player.isBot && <Badge tone="alert">Absent</Badge>}
        {player.isBot && isHost && (
          <button
            type="button"
            onClick={() => void removeBot(seat)}
            /* La pastille reste petite — on ne retire pas un robot deux fois par
               minute — mais la cible fait ses 44 px : le retrait négatif étend la
               zone touchable au-delà du disque sans écarter la ligne du siège.
               Elle faisait 24 × 24, coincée au bord droit d'une rangée. */
            className="-m-2.5 grid size-11 place-items-center rounded-full text-sm transition hover:brightness-95"
            style={{
              background:
                'radial-gradient(circle, var(--color-paper-200) 0 0.75rem, transparent 0.75rem)',
              color: 'var(--ink-mid)',
            }}
          >
            <span aria-hidden="true">×</span>
            <span className="sr-only">Retirer le robot {player.name}</span>
          </button>
        )}
      </span>
    </motion.li>
  );
}

function Badge({ tone, children }: { tone: 'ink' | 'mute' | 'alert'; children: ReactNode }) {
  const color =
    tone === 'ink' ? 'var(--bille)' : tone === 'alert' ? 'var(--crayon)' : 'var(--ink-lo)';
  return (
    <span
      className="rounded px-1.5 py-0.5 text-[10px] font-bold tracking-[0.06em] uppercase"
      style={{ color, background: 'color-mix(in srgb, var(--paper-mine) 90%, transparent)', border: '1px solid var(--rule)' }}
    >
      {children}
    </span>
  );
}

/**
 * Une variante, sa phrase d'explication, et son interrupteur.
 *
 * Les huit sont indépendantes : aucune n'en exclut une autre, donc aucune n'est
 * jamais grisée pour cause d'incompatibilité. Le seul motif de grisage est
 * « vous n'êtes pas l'hôte », et il est dit en toutes lettres au bas de la
 * section plutôt que répété huit fois.
 */
export function VariantToggle({
  id,
  label,
  hint,
  options,
  editable,
  onChange = (patch) => void updateOptions(patch),
}: {
  id: ToggleKey;
  label: string;
  hint: string;
  options: RoomOptions;
  editable: boolean;
  /** Sur un seul téléphone, la règle se change sans table en ligne. */
  onChange?: (patch: Partial<RoomOptions>) => void;
}) {
  const checked = options[id];

  return (
    <label
      className="flex gap-3 rounded-lg p-3 transition"
      style={{
        cursor: editable ? 'pointer' : 'default',
        background: checked ? 'rgb(47 107 79 / 0.08)' : 'color-mix(in srgb, var(--paper-mine) 60%, transparent)',
        boxShadow: checked
          ? 'inset 0 0 0 1px rgb(47 107 79 / 0.4)'
          : 'inset 0 0 0 1px var(--rule)',
        opacity: editable ? 1 : 0.86,
      }}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={!editable}
        onChange={() => {
          if (!editable) return;
          onChange({ [id]: !checked });
        }}
        aria-describedby={`${id}-hint`}
      />

      <Switch checked={checked} muted={!editable} />

      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-bold">{label}</span>
        <span id={`${id}-hint`} className="text-xs leading-snug" style={{ color: 'var(--ink-mid)' }}>
          {hint}
        </span>
      </span>
    </label>
  );
}

/**
 * Le temps laissé à chacun pour jouer son tour.
 *
 * Seule variante qui ne soit pas un interrupteur, et seule qui ne change pas
 * les règles du Yams — uniquement le rythme de la table. D'où une rangée de
 * pastilles plutôt qu'une case à cocher : on choisit une durée, on n'active
 * pas une option.
 *
 * « Aucun » vient en premier parce que c'est le réglage qu'on cherche quand on
 * joue avec quelqu'un qui découvre, et que le mettre au bout serait le cacher.
 */
export function TurnClockPicker({ options, editable }: { options: RoomOptions; editable: boolean }) {
  const current = options.tempsParTour;

  return (
    <fieldset className="border-0 p-0">
      <legend className="flex items-baseline gap-2 pb-2">
        <span className="text-sm font-bold">Le rythme</span>
        <span className="text-xs" style={{ color: 'var(--ink-lo)' }}>
          Combien de temps pour jouer son tour.
        </span>
      </legend>

      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Temps par tour">
        {TEMPS_CHOICES.map((choice) => {
          const active = choice.value === current;
          return (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!editable}
              onClick={() => {
                if (!editable || active) return;
                void updateOptions({ tempsParTour: choice.value });
              }}
              /* Six pastilles serrées sur deux lignes : elles faisaient 62 × 36
                 et l'on décalait d'un cran sans le vouloir. Le plancher tactile
                 s'applique aux réglages comme au reste — c'est même là qu'on le
                 rate le plus, parce qu'ils ont l'air secondaires. */
              className="tnum inline-flex min-h-11 items-center rounded-lg px-3 py-1.5 text-sm font-bold transition"
              style={{
                cursor: editable ? 'pointer' : 'default',
                background: active
                  ? 'rgb(47 107 79 / 0.14)'
                  : 'color-mix(in srgb, var(--paper-mine) 60%, transparent)',
                boxShadow: active
                  ? 'inset 0 0 0 1px rgb(47 107 79 / 0.5)'
                  : 'inset 0 0 0 1px var(--rule)',
                opacity: editable ? 1 : 0.86,
              }}
            >
              {choice.label}
            </button>
          );
        })}
      </div>

      <p className="pt-2 text-xs leading-snug" style={{ color: 'var(--ink-mid)' }}>
        {current === 0
          ? 'Personne n’est pressé : le tour ne passe jamais tout seul.'
          : 'Passé le délai, le serveur lance ce qu’il faut puis inscrit la meilleure case possible. On ne barre jamais au hasard.'}
      </p>
    </fieldset>
  );
}

/**
 * Le réglage personnel : des chiffres sur les dés, en plus des constellations.
 *
 * Il est délibérément hors de la section des variantes, et signalé comme tel :
 * cocher une variante change la partie de tout le monde, cocher celui-ci ne
 * change que son propre écran. Confondre les deux ferait croire à l'hôte qu'il
 * impose quelque chose, et aux invités qu'ils n'ont pas le droit d'y toucher.
 */
export function DiceNumeralsToggle() {
  const value = useStore((state) => state.diceNumerals);
  const setValue = useStore((state) => state.setDiceNumerals);

  return (
    <label className="flex cursor-pointer gap-3 rounded-lg p-3" style={{ boxShadow: 'inset 0 0 0 1px var(--rule)' }}>
      <input
        type="checkbox"
        className="sr-only"
        checked={value}
        onChange={() => setValue(!value)}
        aria-describedby="numerals-hint"
      />
      <Switch checked={value} muted={false} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-bold">Chiffres sur les dés</span>
        <span
          id="numerals-hint"
          className="text-xs leading-snug max-sm:sr-only"
          style={{ color: 'var(--ink-mid)' }}
        >
          Surimprime la valeur au centre du dé, en plus des points. Le réglage est mémorisé
          sur cette machine et ne concerne personne d’autre.
        </span>
      </span>
    </label>
  );
}

/** Interrupteur : une glissière creusée dans le papier, un jeton qui coulisse. */
function Switch({ checked, muted }: { checked: boolean; muted: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative mt-0.5 block h-6 w-11 shrink-0 rounded-full transition-colors"
      style={{
        background: checked ? 'var(--feutre)' : 'var(--color-paper-300)',
        boxShadow: 'inset 0 1px 3px rgb(60 44 20 / 0.3)',
        filter: muted ? 'saturate(0.4)' : undefined,
      }}
    >
      <motion.span
        className="absolute top-0.5 size-5 rounded-full"
        style={{
          background: 'var(--paper-mine)',
          boxShadow: '0 1px 2px rgb(60 44 20 / 0.4)',
        }}
        animate={{ left: checked ? 22 : 2 }}
        transition={SPRING.toggle}
      />
    </span>
  );
}

/**
 * Les places encore libres, en une seule bande.
 *
 * Les pastilles disent quelles couleurs attendent : c'est la seule chose qu'un
 * siège vide ait à dire, et elle se lit d'un coup d'œil au lieu de descendre sur
 * quatre cartes identiques.
 */
export function FreeSeats({ seats }: { seats: readonly number[] }) {
  return (
    <li
      className="card-sunk flex items-center gap-3 px-3 py-2.5 text-sm sm:col-span-2"
      style={{ color: 'var(--ink-lo)' }}
    >
      <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
        {seats.map((seat) => {
          const identity = seatOf(seat);
          return (
            <span
              key={seat}
              className="grid size-7 place-items-center rounded-full text-[10px] font-bold"
              style={{
                border: `1px dashed ${identity.color}`,
                color: identity.color,
                opacity: 0.6,
              }}
            >
              {identity.mark}
            </span>
          );
        })}
      </span>
      {seats.length} place{seats.length > 1 ? 's' : ''} libre{seats.length > 1 ? 's' : ''}
    </li>
  );
}
