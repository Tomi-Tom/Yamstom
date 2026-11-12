/**
 * La ligne des 63 : une jauge, pas un nombre.
 *
 * C'est la règle la plus mal comprise du Yams, et « 41 / 63 » n'y change rien —
 * le joueur ne sait toujours pas s'il est en avance. R56 dit que 63 correspond à
 * trois dés de chaque face : trois quatre valent 12, et 12 est exactement la
 * part des quatre dans les 63. Un joueur qui inscrit 16 aux quatre est donc à
 * `+4`, un joueur qui en inscrit 8 à `−4`.
 *
 * L'écart au rythme est une **soustraction**, celle que n'importe qui pose sur
 * le coin de sa feuille. Ce n'est pas un conseil : on ne dit jamais dans quelle
 * case aller chercher les points manquants, ni s'il faut renoncer au bonus. On
 * dit ce que la grille contient déjà, et ce qui manque au seuil.
 *
 * La jauge est aussi la seule chose de l'écran qui a droit à une fête quand elle
 * se franchit (`bonus-earned`, 900 ms) — parce que c'est le seul évènement du
 * Yams qu'on ne voit pas venir quand on ne connaît pas la règle.
 */

import { motion } from 'motion/react';
import type { JSX } from 'react';

import { UPPER_BONUS_POINTS } from '@yamstom/engine';

import { SPRING } from '../anim/tokens.js';
import { formatPace, type UpperPace } from '../lib/store.js';
import { bonusOutlook, gaugeRatio } from '../lib/table.js';

export interface BonusGaugeProps {
  pace: UpperPace;
  /** Le bonus est déjà inscrit dans la grille affichée. */
  earned: boolean;
  /** Teinte du siège : la jauge appartient à une colonne, pas à la table. */
  color: string;
  shade: string;
  /** La file joue en ce moment le franchissement des 63. */
  celebrating: boolean;
  /** La partie est finie : la jauge constate, elle ne donne plus de consigne. */
  over?: boolean;
}

export function BonusGauge({
  pace,
  earned,
  color,
  shade,
  celebrating,
  over = false,
}: BonusGaugeProps): JSX.Element {
  const ratio = gaugeRatio(pace);
  const ahead = pace.pace > 0;

  return (
    <section
      aria-label="Marche vers le bonus supérieur"
      className="card relative flex flex-col gap-1.5 px-3.5 py-3"
      style={{
        boxShadow: celebrating ? `inset 0 0 0 2px var(--or)` : undefined,
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="tnum text-sm font-bold" style={{ color: shade }}>
          {pace.total} / {pace.threshold}
        </span>
        <span
          className="text-[11px] font-bold"
          style={{
            // Le rouge du crayon est l'alerte : il ne vaut que pour un retard.
            // « Pile au rythme » n'en est pas un (audit de la table, § 2).
            color: earned
              ? 'var(--ink-mid)'
              : pace.filled === 0 || pace.pace === 0 || over
                ? 'var(--ink-mid)'
                : ahead
                  ? 'var(--feutre)'
                  : 'var(--crayon)',
          }}
        >
          {earned
            ? `+${String(UPPER_BONUS_POINTS)} acquis`
            : over
              ? 'bonus manqué'
              : formatPace(pace)}
        </span>
      </div>

      {/* La barre. Le repère à 100 % est le seuil, pas un maximum : dépasser 63 ne
          rapporte rien de plus, et la barre s'arrête donc là. */}
      <div
        className="relative h-2 overflow-hidden rounded-full"
        style={{ background: 'rgb(60 44 20 / 0.12)', boxShadow: 'var(--press)' }}
      >
        <motion.div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ background: earned ? 'var(--or)' : color }}
          animate={{ width: `${String(Math.round(ratio * 100))}%` }}
          transition={SPRING.total}
        />
      </div>

      {/* La partie finie, plus de consigne : « −13, le bonus s'éloigne » ne
          s'adresse plus à personne. */}
      <p className="text-[11px]" style={{ color: 'var(--ink-lo)' }}>
        {bonusOutlook(pace, earned)}
        {!earned && !over && pace.filled > 0 && (
          <span> · le rythme est de trois dés par face</span>
        )}
      </p>
    </section>
  );
}
