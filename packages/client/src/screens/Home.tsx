/**
 * Accueil : choisir un pseudo, puis ouvrir une table ou en rejoindre une.
 *
 * Aucune variante ne se règle ici. Les huit cases à cocher vivent au salon, une
 * fois la table ouverte : c'est là qu'on discute des règles de la maison, et
 * c'est là que les autres joueurs peuvent les lire avant que ça commence.
 */

import { BoutonSon, LienArcade } from '@tombp/arcade';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

import { DEFAULT_OPTIONS } from '@yamstom/engine';

import { SPRING } from '../anim/tokens.js';
import { Signature } from '../components/Signature.js';
import { ThemeToggle } from '../components/ThemeToggle.js';
import { createTable, joinTable } from '../lib/actions.js';
import { ARCADE_ID, loadName, MAX_NAME_LENGTH } from '../lib/identity.js';
import { CODE_LENGTH } from '../lib/router.js';

/** Position des points d'une face, en cases d'une grille 3×3 numérotée de 1 à 9. */
const PIPS: Record<number, readonly number[]> = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

export function Home({ initialCode }: { initialCode: string }) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(initialCode);
  const [mode, setMode] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');

  // Un lien d'invitation ouvert dans un onglet déjà sur l'accueil ne recharge
  // pas la page : seul le `#` change. Le formulaire restait alors sur « Ouvrir
  // une table », sans le code (audit de la table, § 7).
  useEffect(() => {
    if (initialCode === '') return;
    setCode(initialCode);
    setMode('join');
  }, [initialCode]);
  const [busy, setBusy] = useState(false);

  const trimmed = name.trim();
  const ready =
    trimmed.length > 0 && (mode === 'create' || code.trim().length === CODE_LENGTH) && !busy;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    // Les actions signalent elles-mêmes leurs échecs au joueur.
    if (mode === 'create') await createTable(trimmed, DEFAULT_OPTIONS);
    else await joinTable(code, trimmed);
    setBusy(false);
  };

  return (
    /*
      Le tapis plein cadre, la lampe au-dessus : la feuille est posée sur
      quelque chose. Le dégradé n'est pas écrit ici — il vit dans `.desk`
      depuis la tâche 10, et il vaut pour les trois écrans, pas seulement pour
      celui-ci. Ne change que le fond : la carte garde sa largeur et le
      formulaire sa disposition, au doigt comme à la souris.
    */
    <div
      data-testid="tapis-accueil"
      className="desk grid min-h-full place-items-center overflow-auto p-5"
    >
      <motion.main
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={SPRING.panel}
        className="sheet ruled margin-rule relative z-(--z-page) w-[min(27rem,100%)] p-7 pl-9"
      >
        {/* Le lien de retour à gauche — c'est sa place dans toute la
            collection — et le son et le thème à droite, en flux : posées en
            `absolute`, les commandes passaient par-dessus les dés. */}
        <div className="flex items-center justify-between gap-3">
          <LienArcade id={ARCADE_ID} className="shrink-0" />
          {/* Le son en haut à droite, à côté du thème : c'est la place que le
              cadre commun lui donne dans les onze jeux, et il partage sa clé
              `tombp.volume` avec le hub. */}
          <div className="flex shrink-0 items-center gap-2">
            <BoutonSon />
            <ThemeToggle />
          </div>
        </div>

        {/* Les cinq dés ont leur ligne : sur la barre des commandes, deux sur
            cinq sortaient du cadre à tous les formats (audit de la table, § 3). */}
        <div className="mt-5">
          <Hand />
        </div>

        <h1 className="font-serif-carnet mt-5 text-[2.9rem] leading-none font-bold tracking-tight">
          Yams<span style={{ color: 'var(--crayon)' }}>tom</span>
        </h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--ink-mid)' }}>
          Cinq dés, trois lancers, treize cases. De deux à six joueurs, avec vos règles de
          maison.
        </p>

        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          <Field label="Votre pseudo" htmlFor="pseudo">
            <input
              id="pseudo"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={MAX_NAME_LENGTH}
              autoFocus
              placeholder="Jean-Mi"
              /* `text-base` et pas `text-sm` : sous seize pixels, Safari iOS
                 zoome sur le champ à la mise au point et n'en revient pas. */
              className="field w-full px-3.5 py-3 text-base"
            />
          </Field>

          <div className="card-sunk flex gap-1 p-1">
            <Tab active={mode === 'create'} onClick={() => setMode('create')}>
              Ouvrir une table
            </Tab>
            <Tab active={mode === 'join'} onClick={() => setMode('join')}>
              Rejoindre
            </Tab>
          </div>

          {mode === 'join' ? (
            <Field label="Code de la table" htmlFor="code">
              <input
                id="code"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().slice(0, CODE_LENGTH))
                }
                placeholder="ABCD"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                className="field stamp tnum w-full px-3 py-3 text-center text-3xl font-bold"
              />
            </Field>
          ) : (
            <p className="card-sunk px-3.5 py-3 text-xs leading-relaxed" style={{ color: 'var(--ink-mid)' }}>
              Vous serez l’hôte : c’est vous qui choisirez les variantes, ajouterez des
              robots et lancerez la partie.
            </p>
          )}

          <button type="submit" disabled={!ready} className="btn-ink px-4 py-3.5 text-base font-bold">
            {mode === 'create' ? 'Ouvrir la table' : 'Rejoindre la table'}
          </button>
        </form>

        {/* En bas de la feuille, là où on signe. La partie commencée, plus
            personne ne cherche le nom de l'auteur. */}
        <Signature className="mt-6 text-right" />
      </motion.main>
    </div>
  );
}

/**
 * Cinq dés posés sur la feuille : la main du premier lancer.
 *
 * Statique et sans logique. Le vrai dé — celui qui roule, qu'on garde d'un clic
 * et qui porte l'accessibilité — vit sur la table de jeu ; celui-ci n'est qu'un
 * dessin, et il ne doit surtout pas donner envie d'être cliqué.
 */
function Hand() {
  const faces = [4, 2, 6, 3, 4];
  return (
    /* Les dés cèdent la place, jamais les commandes : sur un écran étroit, le
       dernier dé sort du cadre plutôt que de recouvrir « Arcade ». */
    <div className="flex min-w-0 items-end gap-2 overflow-hidden" aria-hidden="true">
      {faces.map((face, index) => (
        <motion.span
          key={index}
          initial={{ y: -10, opacity: 0, rotate: 0 }}
          animate={{ y: 0, opacity: 1, rotate: (index - 2) * 3 }}
          transition={{ ...SPRING.badge, delay: 0.05 * index }}
          // `shrink-0` : un dé se coupe, il ne s'aplatit pas. Sans lui, la
          // ligne rétrécissait les cinq cubes en lamelles plutôt que d'en
          // laisser un sortir du cadre.
          className="grid size-8 shrink-0 grid-cols-3 grid-rows-3 gap-px rounded-[5px] p-1.5"
          style={{
            background: 'linear-gradient(160deg, var(--paper-mine) 0%, var(--color-paper-200) 100%)',
            border: '1px solid var(--color-paper-400)',
            boxShadow: 'var(--lift-2)',
          }}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((cell) => (
            <span
              key={cell}
              className="block rounded-full"
              style={{
                background: (PIPS[face] ?? []).includes(cell) ? 'var(--ink-hi)' : 'transparent',
              }}
            />
          ))}
        </motion.span>
      ))}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-[11px] font-bold tracking-[0.12em] uppercase"
        style={{ color: 'var(--ink-lo)' }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="relative flex-1 rounded-lg py-2.5 text-xs font-bold transition"
      style={{ color: active ? 'var(--ink-hi)' : 'var(--ink-lo)' }}
    >
      {active && (
        <motion.span
          layoutId="home-tab"
          className="absolute inset-0 rounded-lg"
          style={{ background: 'var(--paper-mine)', boxShadow: 'var(--lift-1)' }}
          transition={SPRING.toggle}
        />
      )}
      <span className="relative">{children}</span>
    </button>
  );
}
