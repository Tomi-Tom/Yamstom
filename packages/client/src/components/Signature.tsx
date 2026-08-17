/**
 * La signature de l'auteur, en bas de la feuille.
 *
 * On signe une feuille en bas à droite, pas en travers du tableau : le crédit
 * reprend l'échelle et le gris d'encre du retour au hub, et ne dispute rien aux
 * chiffres de la grille.
 *
 * Le site s'ouvre à côté : une table en cours ne se referme pas pour aller lire
 * une page perso. `noreferrer` par principe, la partie n'a pas à se présenter au
 * site d'arrivée.
 */

const SITE_URL = 'https://www.tombp.fr';

export function Signature({ className = '' }: { className?: string }) {
  return (
    <p className={`text-[11px] ${className}`} style={{ color: 'var(--ink-lo)' }}>
      fait par{' '}
      <a
        href={SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="signature-nom font-bold"
      >
        Tomi-Tom
        <span className="sr-only"> (nouvel onglet)</span>
      </a>
    </p>
  );
}
