/**
 * Yamstom dans un Durable Object.
 *
 * Raison d'être : **supprimer le plafond de 300 s**. Une connexion n'était
 * bornée que parce qu'elle vivait dans une invocation de fonction Vercel ; un
 * Durable Object n'a pas d'invocation, donc pas de plafond. Le serveur reste
 * autoritaire, et rien n'est concédé à la triche.
 *
 * ## Un objet par jeu, pas un par table
 *
 * Un Durable Object par table serait le dessin canonique — un salon, un
 * écrivain, aucune concurrence. Mais le client se connecte **avant** de savoir
 * à quelle table il va : il faudrait alors revoir tout le flux d'accueil pour
 * n'ouvrir la connexion qu'une fois le code connu.
 *
 * Un objet unique évite ce détour : le serveur y tourne tel quel, avec son
 * gestionnaire multi-tables, et le client n'a rien à apprendre. L'objet est
 * monofilaire, donc deux actions ne s'y croisent jamais — la file d'attente et
 * les versions du magasin n'ont plus rien à arbitrer, elles restent pour les
 * autres hébergements.
 *
 * Si un jeu devenait populaire au point que cet objet sature, la sortie est
 * connue et sans douleur : répartir sur plusieurs objets selon la première
 * lettre du code, ce que `create` sait déjà faire depuis qu'il accepte un code
 * imposé.
 *
 * ## Ce qui reste à faire
 *
 * L'**hibernation** n'est pas activée. Tant qu'une connexion est ouverte,
 * l'objet reste éveillé et sa durée est comptée : le palier gratuit offre
 * ~28 heures d'objet éveillé par jour, ce qui couvre largement le trafic
 * actuel, mais pas un onglet oublié ouvert pendant des semaines. L'activer
 * demande de reconstruire le concentrateur après chaque éviction et de sortir
 * toutes les échéances dans l'état ; c'est le prochain chantier, et il ne
 * touchera ni le protocole ni le client.
 */

import { CHANNEL_PATH } from '@yamstom/engine';
import { Hub, RoomManager } from '@yamstom/server';

import { Debit, FERMETURE_DEBIT, origineAdmise } from './porte.js';
import { DurableRoomStore } from './store.js';

export interface Env {
  SALON: DurableObjectNamespace;
  /** Les pages admises à ouvrir le canal (voir `porte.ts`). */
  ORIGINES?: string;
}

/**
 * Le nom de l'unique objet.
 *
 * `idFromName` est déterministe : toutes les connexions du monde entier
 * atterrissent sur le même objet, où qu'elles soient parties.
 */
const SINGLETON = 'salon';

export class Salon implements DurableObject {
  private readonly hub = new Hub();

  constructor(state: DurableObjectState) {
    this.hub.serve(new RoomManager(this.hub, new DurableRoomStore(state.storage)));
  }

  fetch(request: Request): Response {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Ce point d’entrée attend une connexion WebSocket', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const session = this.hub.attach(
      {
        send: (data) => {
          // Une socket qui se ferme pendant qu'on lui parle n'est pas une erreur.
          try {
            server.send(data);
          } catch {
            /* la fermeture suit, elle fera le ménage */
          }
        },
        close: () => {
          server.close();
        },
      },
      // L'adresse réelle du client, telle que Cloudflare la connaît. Elle ne
      // sert qu'au bridage des créations de table.
      request.headers.get('CF-Connecting-IP') ?? '',
    );

    // Une connexion ne se termine qu'une fois, qu'on la coupe ou qu'elle parte.
    let fini = false;
    const bye = (): void => {
      if (fini) return;
      fini = true;
      void session.close();
    };

    // Le seau de jetons de cette connexion (voir `porte.ts`).
    const debit = new Debit();
    server.addEventListener('message', (event: MessageEvent) => {
      if (fini) return;
      if (!debit.accepter()) {
        server.close(FERMETURE_DEBIT, 'debit');
        bye();
        return;
      }
      void session.receive(String(event.data));
    });

    server.addEventListener('close', bye);
    server.addEventListener('error', bye);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({ ok: true });
    }

    if (url.pathname !== CHANNEL_PATH) {
      return new Response('Rien ici', { status: 404 });
    }

    if (!origineAdmise(request.headers.get('Origin'), env.ORIGINES)) {
      return new Response('Origine refusée', { status: 403 });
    }

    return env.SALON.get(env.SALON.idFromName(SINGLETON)).fetch(request);
  },
};
