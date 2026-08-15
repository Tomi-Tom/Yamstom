/**
 * Le chemin du retour vers le hub des mini-jeux.
 *
 * Un jeu dont on ne sort pas est un cul-de-sac : la partie finie, on doit
 * pouvoir aller en choisir un autre sans passer par la barre d'adresse. Il est
 * volontairement discret — une étiquette collée dans un coin de la feuille — et
 * ne doit jamais concurrencer les actions de jeu.
 */

const HUB_URL = 'https://arcade.tombp.fr';

export function BackToHub({ className = '' }: { className?: string }) {
  return (
    <a
      href={HUB_URL}
      className={`group inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold tracking-wide transition ${className}`}
      style={{
        background: 'color-mix(in srgb, var(--paper-mine) 80%, transparent)',
        color: 'var(--ink-mid)',
        borderColor: 'var(--rule-firm)',
      }}
      title="Retour au hub des mini-jeux"
    >
      <span
        aria-hidden="true"
        className="transition-transform duration-200 group-hover:-translate-x-0.5"
        style={{ color: 'var(--crayon)' }}
      >
        ←
      </span>
      Arcade
    </a>
  );
}
