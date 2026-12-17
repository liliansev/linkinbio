import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { deleteCookie, getCookie, getRequestHeader, getRequestUrl, setCookie } from '@tanstack/react-start/server';
import type { Bloc, CleApi, CompteResume, EtatAdmin, FournisseurListe, ImageApercu, Langue, Liste, ListeFournisseur, Origines, PagePublique, Reglages, NoteAvis, Reservation, Semaine, SignalementResume, Stats } from '../lib/types.ts';
import { FOURNISSEURS_LISTE, langueAcceptee } from '../lib/types.ts';
import * as liste from './liste.ts';
import { requeteSortante } from './sortante.ts';
import { lireNote } from './avis.ts';
import { VERSION_CGU } from '../lib/legal.ts';
import { ARTICLES_FLUX, ORIGINE_ADMIN, ORIGINE_PUBLIQUE, PRINCIPAL, TYPES_PRINCIPAL, urlPage } from '../lib/types.ts';
import { masquerAcces } from '../lib/acces.ts';
import { composerMoment } from '../lib/moments.ts';
import { composerAudience, provenance } from '../lib/provenance.ts';
import { adresse, email, pseudo, validerBloc, validerReglages } from '../lib/valider.ts';
import { apercuSite as lireApercu } from './apercu.ts';
import { articlesDe } from './flux.ts';
import { importerPage as importer } from './importer.ts';
import { enregistrerLienCourt as enregistrerCourt, maxLiensCourts } from './courts.ts';
import type { LienCourt } from '../lib/courts.ts';
import { limiteur, MINUTE } from './limites.ts';
import * as db from './db.ts';
import { MESSAGE_ROBOT, hotesTurnstile, verifierTurnstile } from './turnstile.ts';
import type { ActionTurnstile } from '../lib/turnstile.ts';
import { COOKIE_SESSION, DUREE_SESSION, adresseAdmin, changerSession, compteDeSession, demanderConnexion, fermerSession, inviter, ouvrirSession, renvoyerLienCompte } from './auth.ts';
import { offrirAuCompte, resilierPourLeCompte, retirerAuCompte } from './gestes.ts';
import { changerStatutMotive, signaler, supprimerMotive, traiter } from './moderation.ts';
import { supprimerAvecAbonnement } from './suppression.ts';
import { corrigerAdresse as corriger, creerHopla, inscriptionLibre, inviterReservation, renommerPage as renommer, renvoyerInscription, reserverNom as reserver, verifierNom as verifier } from './attente.ts';
import * as creem from './creem.ts';
import { nouvelleCle } from './api.ts';
import { droits, joursLisibles, pageEnLigne, periodeLisible, verifierDates } from './droits.ts';
import * as domaines from './domaines.ts';
import { compteDeHote, pageDuCompte } from './domaines.ts';
import type { EtatDomainePerso } from '../lib/domaines.ts';
import { lirePeriode } from '../lib/periode.ts';
import { selonDroits } from '../lib/droits.ts';
import { blocsAvecUtm, redirectionActive } from '../lib/sorties.ts';
import { enregistrer, pays } from './analytique.ts';
import { pourPays } from '../lib/pays.ts';
import { MAX_PAGES, estDureeOfferte, estPlanPayant } from '../lib/abonnement.ts';
import type { DureeOfferte, Periode, PlanPayant } from '../lib/abonnement.ts';

/*
 * Les fonctions serveur : les pages publiques en lecture libre, tout le reste
 * derrière la session. Chaque fonction protégée reçoit le compte de la session
 * (middleware) et ne touche qu'à ce qui lui appartient ; la gestion des comptes
 * est réservée au compte principal.
 */

const enProduction = () => process.env.NODE_ENV === 'production';
/** Les pages sur hopla.page, le back office sur app.hopla.page ; en dev, tout sur l'adresse de la requête. */
const origines = (): Origines => (enProduction()
  ? { page: process.env.LIENS_ORIGINE || ORIGINE_PUBLIQUE, admin: process.env.LIENS_ORIGINE_ADMIN || ORIGINE_ADMIN }
  : { page: getRequestUrl().origin, admin: getRequestUrl().origin });

/** Sans `domain`, le cookie reste sur le nom qui l'a posé (app.hopla.page) : les pages publiques ne le reçoivent jamais. */
const cookieSession = () => ({ httpOnly: true, secure: enProduction(), sameSite: 'lax' as const, path: '/' });

/** Une requête qui écrit doit venir de Hopla lui-même. */
function memeOrigine() {
  const recue = getRequestHeader('origin');
  const o = origines();
  if (recue && recue !== o.page && recue !== o.admin && recue !== getRequestUrl().origin) throw new Error('Origine refusée');
}

/** Le jeton Turnstile d'un formulaire public : vrai s'il est bon, ou si Turnstile n'est pas branché (voir turnstile.ts). */
const humain = (jeton: string, action: ActionTurnstile) => verifierTurnstile(process.env, fetch, {
  jeton, action, ip: getRequestHeader('x-real-ip') ?? '', hotes: hotesTurnstile(process.env, getRequestUrl().href),
});
const ROBOT = { ok: false as const, message: MESSAGE_ROBOT };
/** Le même refus pour l'accueil en anglais. */
const robot = (langue: Langue) => (langue === 'en' ? { ok: false as const, message: 'The anti-bot check didn’t go through. Try again.' } : ROBOT);
/** La langue de l'accueil d'où part une demande ; l'ancien accueil n'en envoyait pas, il était en français. */
const langueDe = (o: { langue?: unknown }): Langue => (o.langue === 'en' ? 'en' : 'fr');
/** Le jeton qui accompagne un formulaire public, tel que le navigateur l'envoie ; au-delà de 2048 caractères, ce n'en est pas un. */
const jetonDe = (o: { jeton?: unknown }) => (typeof o.jeton === 'string' && o.jeton.length <= 2048 ? o.jeton : '');

/** Une session ouverte, conditions acceptées ou non : de quoi les accepter, exporter ses données ou partir. */
const sessionBrute = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const compte = compteDeSession(getCookie(COOKIE_SESSION));
  if (!compte) throw new Error('Session expirée : reconnecte-toi.');
  memeOrigine();
  return next({ context: { compte } });
});

/**
 * Les refus du serveur dans la langue du compte (8 novembre 2026, Hopla passe à l'anglais d'abord) : un refus levé
 * par un geste se traduit au passage du middleware `session`, d'après ce dictionnaire ; un message rendu se choisit sur place.
 */
const ERREURS_EN: Record<string, string> = {
  'Accepte les conditions d’utilisation pour continuer.': 'Accept the terms of service to continue.',
  'Ce type de bloc n’est pas encore disponible.': 'This block type isn’t available yet.',
  'Impossible de lire ce site.': 'Couldn’t read this site.',
  'Trop d’essais. Réessaie dans quelques minutes.': 'Too many tries. Try again in a few minutes.',
  'Tes stats demandent Hopla Starter.': 'Your analytics need Hopla Starter.',
  'Ces dates sont plus anciennes que ton historique.': 'These dates are older than your history.',
  'L’API et le serveur MCP demandent Hopla Pro.': 'The API and the MCP server need Hopla Pro.',
  'Programmer un bloc à l’avance demande Hopla Starter.': 'Scheduling a block ahead needs Hopla Starter.',
  'Plus de place pour les images : supprime-en ou réutilise une image déjà envoyée.': 'No more room for images: delete some or reuse an image you already uploaded.',
  [`${db.MAX_CLES_API} clés au plus : révoque celles qui ne servent plus.`]: `${db.MAX_CLES_API} keys at most: revoke the ones you no longer use.`,
  'Deux cents blocs au plus.': 'Two hundred blocks at most.',
  'Bloc introuvable.': 'Block not found.',
  'Image refusée.': 'Image refused.',
  'Adresse refusée.': 'Address refused.',
};
/** La langue de la page d'un compte, celle de son back office ; une page illisible parle français. */
const langueCompte = (compte: string): Langue => { try { return db.lireReglages(compte).langue === 'en' ? 'en' : 'fr'; } catch { return 'fr'; } };
/** `d('français', 'English')` dans la langue du compte. */
const direCompte = (compte: string) => (fr: string, en: string) => (langueCompte(compte) === 'en' ? en : fr);

const cguAJour = (compte: string) => { const c = db.compteParId(compte); return !!c && (db.duPrincipal(c) || c.cgu === VERSION_CGU); };

/** Tout le reste demande aussi d'avoir accepté la version en vigueur des CGU. */
const session = createMiddleware({ type: 'function' }).middleware([sessionBrute]).server(async ({ next, context }) => {
  try {
    if (!cguAJour(context.compte)) throw new Error('Accepte les conditions d’utilisation pour continuer.');
    return await next();
  } catch (error) {
    const en = error instanceof Error && ERREURS_EN[error.message];
    if (en && langueCompte(context.compte) === 'en') throw new Error(en);
    throw error;
  }
});

const proprietaire = createMiddleware({ type: 'function' }).middleware([session]).server(async ({ next, context }) => {
  if (context.compte !== PRINCIPAL) throw new Error('Réservé au compte principal.');
  return next();
});

/**
 * Ce qu'un compte invité n'a pas le droit d'afficher : les blocs branchés sur les outils de Lilian (sa newsletter, sa
 * chaîne YouTube quand « Ma dernière vidéo » n'a pas d'adresse), et le badge vérifié.
 */
function pourCompte<T extends Bloc>(compte: string, blocs: T[]): T[] {
  return compte === PRINCIPAL ? blocs : blocs.filter(b => !TYPES_PRINCIPAL.includes(b.type) && !(b.type === 'derniere-video' && !b.url));
}
/** L'adresse d'un cadeau ne part jamais avec la page : `/api/inscription` la donne, une fois l'e-mail laissé. */
const sansCadeau = (blocs: Bloc[]) => blocs.map(b => (b.cadeau?.url ? { ...b, cadeau: { ...b.cadeau, url: '' } } : b));
function reglagesPourCompte(compte: string, r: Reglages): Reglages {
  return compte === PRINCIPAL ? r : { ...r, profil: { ...r.profil, badge: false } };
}

/** La page de Lilian sans pseudo, celle d'un autre compte avec. Null si elle n'existe pas ou est suspendue. */
/** Le nom de la requête quand ce n'est pas un nom de Hopla : peut-être le nom de domaine d'une page. */
const hoteRequete = () => getRequestUrl().hostname.toLowerCase();

/** Ce qu'une adresse publique rend : la page, ou l'adresse où elle vit en vrai (`ailleurs`). */
export type PageOuAilleurs = PagePublique | { ailleurs: string };

/** La page publique d'un compte, telle que ce visiteur la voit. `s` : le réseau d'où il dit venir. */
function composerPage(compte: db.Compte, s: string): PagePublique {
  const maintenant = Date.now();
  // Ce que l'offre du compte ne comprend pas s'efface avant tout le reste.
  const { reglages, blocs: permis } = selonDroits(reglagesPourCompte(compte.id, db.lireReglages(compte.id)), pourCompte(compte.id, db.lireBlocs(compte.id)), droits(compte, process.env, maintenant));
  // Le référent d'une page qui se recharge elle-même (hopla.page) ne dit rien de la provenance.
  // Le pays du visiteur, que seul Cloudflare peut dire (le serveur retire l'en-tête venu d'ailleurs) : un bloc réservé à
  // quelques pays ne se montre pas à qui n'en a pas.
  const ici = pays(getRequestHeader('cf-ipcountry'));
  const blocs = composerAudience(composerMoment(permis, maintenant), provenance({ s, ua: getRequestHeader('user-agent') ?? '', referent: getRequestHeader('referer') ?? '' }))
    .filter(b => pourPays(b, ici));
  const prises = db.placesParBloc(compte.id);
  const page = pageDuCompte(compte, process.env, maintenant);
  // Une page redirigée envoie son visiteur ailleurs : la vue se compte ici, la page ne s'ouvrira pas pour l'envoyer.
  const vers = redirectionActive(reglages.redirection, maintenant, urlPage(page));
  if (vers) enregistrer({ page: compte.pseudo, type: 'vue', bloc: null, utm: s, referent: getRequestHeader('referer') ?? '' },
    { ip: getRequestHeader('x-real-ip') ?? '', ua: getRequestHeader('user-agent') ?? '', session: null, pays: getRequestHeader('cf-ipcountry') ?? '', langue: getRequestHeader('accept-language') ?? '', ville: getRequestHeader('cf-ipcity') ?? '' }, maintenant);
  return {
    reglages,
    ...(vers ? { redirection: vers } : {}),
    blocs: blocsAvecUtm(reglages, sansCadeau(masquerAcces(blocs, id => prises[id] ?? 0))),
    compte: { ...page, plan: db.abonnement(compte, maintenant).plan },
    maintenant,
  };
}

const court = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');

export const lirePagePublique = createServerFn({ method: 'GET' })
  .validator((data: unknown) => {
    const o = (typeof data === 'string' ? { pseudo: data } : data ?? {}) as { pseudo?: unknown; s?: unknown };
    return { pseudo: court(o.pseudo, 40).toLowerCase(), s: court(o.s, 40) };
  })
  .handler(async ({ data }): Promise<PageOuAilleurs | null> => {
    // Sur le nom de domaine d'une page, `/promo` est un de ses liens courts : il se suit sur hopla.page, qui compte le clic.
    const perso = compteDeHote(hoteRequete());
    if (perso) {
      if (!('page' in perso) || !data.pseudo) return null;
      if (data.pseudo === perso.page.pseudo) return { ailleurs: '/' };
      return db.lienCourtParCode(perso.page.id, data.pseudo) ? { ailleurs: `${origines().page}/${perso.page.pseudo}/${data.pseudo}` } : null;
    }
    const compte = data.pseudo ? db.compteParPseudo(data.pseudo) : db.compteParId(PRINCIPAL);
    if (!pageEnLigne(compte)) return null;
    return composerPage(compte, data.s);
  });

/**
 * La racine d'un nom : l'accueil de Hopla sur ses propres noms (`mode`, comment on s'y inscrit) ; sur le nom de domaine
 * d'une page, cette page ; sur un nom connu qui ne répond pas ou plus (offre perdue, nom pas encore vérifié), l'adresse
 * de la page sur hopla.page.
 */
export const lireRacine = createServerFn({ method: 'GET' })
  .validator((data: unknown) => ({ s: court((data as { s?: unknown } | null)?.s, 40) }))
  .handler(async ({ data }): Promise<{ mode: 'libre' | 'attente'; page?: PagePublique } | { ailleurs: string }> => {
    const perso = compteDeHote(hoteRequete());
    if (perso && 'page' in perso) return { mode: 'libre', page: composerPage(perso.page, data.s) };
    if (perso) return { ailleurs: perso.ailleurs ? `${origines().page}/${perso.ailleurs.pseudo}` : origines().page };
    // Un nom que personne n'a relié, pointé vers Hopla : l'accueil ne se montre que sur les noms de Hopla.
    const o = origines();
    const ici = hoteRequete();
    if (domaines.cibleDomaines() && ![o.page, o.admin].some(u => new URL(u).hostname === ici) && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(ici)) return { ailleurs: o.page };
    return { mode: inscriptionLibre(process.env) ? 'libre' : 'attente' };
  });

/** La monnaie des offres pour un compte : celle de son abonnement, sinon celle du pays d'où il se connecte (voir `deviseAchat`). */
const deviseDuCompte = (c: db.Compte) => creem.deviseAchat(process.env, c, getRequestHeader('cf-ipcountry'), langueCompte(c.id));

function etat(compte: string): EtatAdmin {
  const c = db.compteParId(compte)!;
  const abonnement = db.abonnement(c);
  const d = droits(c);
  return {
    // Les clics de chaque bloc sont des stats : sans elles, l'éditeur n'en montre pas. Leur total, sur tout l'historique que
    // l'offre laisse lire (11 novembre 2026, demandé par Lilian : « le nombre de vues sur chaque lien, total »).
    reglages: db.lireReglages(compte), blocs: db.lireBlocs(compte), clics: d.stats ? db.clicsParBloc(compte, joursLisibles(c)) : {}, places: db.placesParBloc(compte), stockageEphemere: db.stockageEphemere(), dejaVue: db.pageDejaVue(compte),
    compte: { ...pageDuCompte(c), email: c.email, plan: abonnement.plan }, cguAJour: cguAJour(compte),
    domaines: !!domaines.cibleDomaines() && d.domaine,
    pages: db.pagesDe(c).map(p => ({ id: p.id, pseudo: p.pseudo, courante: p.id === c.id, enLigne: pageEnLigne(p) })), pagesMax: d.pages ? MAX_PAGES : 1,
    abonnement, paiement: !db.duPrincipal(c) && !!creem.config(process.env), enVente: creem.offresEnVente(process.env), joursOfferts: creem.joursOfferts(process.env), devise: deviseDuCompte(c), droits: d,
  };
}

export type AccesAdmin = { connecte: true; etat: EtatAdmin } | { connecte: false; langue: Langue };

export const lireAdmin = createServerFn({ method: 'GET' }).handler(async (): Promise<AccesAdmin> => {
  const compte = compteDeSession(getCookie(COOKIE_SESSION));
  // Sans compte, l'écran de connexion parle la langue du navigateur.
  return compte ? { connecte: true, etat: etat(compte) } : { connecte: false, langue: langueAcceptee(getRequestHeader('accept-language')) };
});

/** La langue du navigateur, pour les écrans sans compte (l'arrivée d'un lien de connexion). */
export const langueNavigateur = createServerFn({ method: 'GET' }).handler(async () => ({ langue: langueAcceptee(getRequestHeader('accept-language')) }));

export const chargerEtat = createServerFn({ method: 'GET' }).middleware([sessionBrute]).handler(async ({ context }) => etat(context.compte));

export const demanderLien = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    // Une page restée ouverte d'avant Turnstile envoie l'adresse seule.
    const o = (typeof data === 'string' ? { email: data } : data ?? {}) as { email?: unknown; jeton?: unknown; langue?: unknown };
    return { email: String(o.email ?? '').slice(0, 200), jeton: jetonDe(o), langue: (o.langue === 'en' ? 'en' : 'fr') as Langue };
  })
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(data.jeton, 'connexion'))) return robot(data.langue);
    return demanderConnexion(origines(), process.env, data.email, fetch, Date.now(), getRequestHeader('x-real-ip') ?? '', data.langue);
  });

export const connecter = createServerFn({ method: 'POST' })
  .validator((data: unknown) => String((data as { jeton?: unknown })?.jeton ?? '').slice(0, 100))
  .handler(async ({ data }) => {
    memeOrigine();
    const jeton = ouvrirSession(data);
    if (!jeton) return { ok: false as const, message: 'Ce lien a déjà servi ou a expiré. Demande-en un nouveau.' };
    setCookie(COOKIE_SESSION, jeton, { ...cookieSession(), maxAge: DUREE_SESSION / 1000 });
    return { ok: true as const };
  });

export const deconnecter = createServerFn({ method: 'POST' }).handler(async () => {
  memeOrigine();
  fermerSession(getCookie(COOKIE_SESSION) ?? null);
  deleteCookie(COOKIE_SESSION, cookieSession());
  return { ok: true };
});

export const accepterCgu = createServerFn({ method: 'POST' }).middleware([sessionBrute]).handler(async ({ context }) => {
  db.accepterCgu(context.compte, VERSION_CGU);
  return { ok: true };
});

/**
 * Le droit à l'effacement, en libre-service : il faut retaper son pseudo. Un abonnement en cours est résilié
 * avant, tout de suite (voir `suppression.ts`) : si Creem ne répond pas, rien n'est supprimé et on le dit ; au
 * deuxième échec, le compte part quand même et l'abonnement est résilié à la main.
 */
export const supprimerMonCompte = createServerFn({ method: 'POST' })
  .middleware([sessionBrute])
  .validator((data: unknown) => String(data ?? '').trim().toLowerCase().slice(0, 40))
  .handler(async ({ data, context }): Promise<{ ok: boolean; message: string; aLaMain?: boolean; page?: boolean }> => {
    if (context.compte === PRINCIPAL) return { ok: false, message: 'Le compte principal ne se supprime pas.' };
    const d = direCompte(context.compte);
    const compte = db.compteParId(context.compte);
    if (!compte || data !== compte.pseudo) return { ok: false, message: d('Retape ton pseudo exactement pour confirmer.', 'Type your username exactly to confirm.') };
    // Une page en plus part seule : le compte, son abonnement et ses autres pages restent, et la session revient à la première.
    if (compte.proprietaire) {
      changerSession(getCookie(COOKIE_SESSION), compte.proprietaire);
      await supprimerAvecAbonnement(process.env, fetch, compte);
      return { ok: true, page: true, message: d('Cette page est supprimée.', 'This page is deleted.') };
    }
    const issue = await supprimerAvecAbonnement(process.env, fetch, compte);
    if (!issue.ok) return { ok: false, message: d('Creem n’a pas pu résilier ton abonnement, alors rien n’est supprimé pour l’instant. Réessaie dans un instant.', 'Creem couldn’t cancel your subscription, so nothing is deleted for now. Try again in a moment.') };
    deleteCookie(COOKIE_SESSION, cookieSession());
    if (issue.resiliation === 'a-la-main') {
      return { ok: true, aLaMain: true, message: d('Ton compte est supprimé. Creem n’a pas confirmé la résiliation de ton abonnement : on la fait à la main, et un prélèvement qui partirait d’ici là te serait remboursé.', 'Your account is deleted. Creem didn’t confirm canceling your subscription: we’re doing it by hand, and any charge made in the meantime will be refunded.') };
    }
    return { ok: true, message: d('Ton compte est supprimé.', 'Your account is deleted.') };
  });

export const enregistrerBloc = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const id = String((data as { id?: unknown })?.id ?? '');
    return validerBloc(data, /^[\w-]{1,40}$/.test(id) ? id : db.nouvelId());
  })
  .handler(async ({ data, context }): Promise<Bloc> => {
    if (context.compte !== PRINCIPAL && TYPES_PRINCIPAL.includes(data.type)) throw new Error('Ce type de bloc n’est pas encore disponible.');
    // La page publique tient toujours les dates d'un bloc : sans Starter, on peut les retirer, pas en poser de nouvelles.
    verifierDates(db.compteParId(context.compte)!, data);
    db.enregistrerBloc(context.compte, data);
    return data;
  });

export const supprimerBloc = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data, context }) => { db.supprimerBloc(context.compte, data); return { ok: true }; });

export const ordonner = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => (Array.isArray(data) ? data.slice(0, 300).map(String).filter(id => /^[\w-]{1,40}$/.test(id)) : []))
  .handler(async ({ data, context }) => { db.ordonner(context.compte, data); return { ok: true }; });

export const enregistrerReglages = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }): Promise<Reglages> => {
    const reglages = reglagesPourCompte(context.compte, validerReglages(data, db.lireReglages(context.compte)));
    db.ecrireReglages(context.compte, reglages);
    return reglages;
  });

/** Une image déjà réduite par le navigateur (WebP, ou JPEG sur Safari ; PNG pour le logo d'un site en vignette), 1,5 Mo au plus. */
export const envoyerImage = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(data ?? ''));
    if (!m || m[2].length > 2_000_000) throw new Error('Image refusée.');
    const octets = Buffer.from(m[2], 'base64');
    const webp = octets.subarray(0, 4).toString('latin1') === 'RIFF' && octets.subarray(8, 12).toString('latin1') === 'WEBP';
    const jpeg = octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff;
    const png = octets.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (m[1] === 'webp' ? !webp : m[1] === 'png' ? !png : !jpeg) throw new Error('Image refusée.');
    return { octets, extension: m[1] === 'webp' ? 'webp' as const : m[1] === 'png' ? 'png' as const : 'jpg' as const };
  })
  .handler(async ({ data, context }) => `/media/${db.ajouterMedia(context.compte, new Uint8Array(data.octets), data.extension)}.${data.extension}`);

export const apercuSite = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    // Une adresse seule (les pages déjà ouvertes avant la mise à jour), ou l'adresse et l'envie d'une image.
    const objet = data && typeof data === 'object' ? data as { url?: unknown; image?: unknown } : { url: data, image: true };
    const url = adresse(String(objet.url ?? ''));
    if (!url) throw new Error('Adresse refusée.');
    const image: ImageApercu = objet.image === 'partage' || objet.image === 'logo' || objet.image === 'vignette' ? objet.image : objet.image !== false;
    return { url, image };
  })
  .handler(async ({ data }) => {
    try { return await lireApercu(data.url, { image: data.image }); }
    catch { throw new Error('Impossible de lire ce site.'); }
  });

/** Cinq imports par compte en dix minutes : on reprend sa page une fois, on se reprend au besoin, pas plus. */
const imports = limiteur([5, 10 * MINUTE]);

/** Importer sa page Linktree, Beacons… : ses liens s'ajoutent sous ceux de la page, ses réseaux et son profil là où c'est vide. */
export const importerPage = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const url = adresse(String(data ?? '').trim().replace(/^(?!https?:\/\/)/i, 'https://'));
    if (!/^https:\/\//.test(url)) throw new Error('Adresse refusée.');
    return url;
  })
  .handler(async ({ data, context }) => {
    const d = direCompte(context.compte);
    if (imports(context.compte)) throw new Error(d('Trop d’essais. Réessaie dans quelques minutes.', 'Too many tries. Try again in a few minutes.'));
    const c = db.compteParId(context.compte)!;
    const langue = db.lireReglages(context.compte).langue;
    try { return await importer(context.compte, data, { vitrine: !!droits(c).vitrine, langue }); }
    catch (e) {
      throw new Error((e as Error).message === 'Aucun lien trouvé sur cette page.'
        ? d('Aucun lien trouvé sur cette page. Vérifie qu’elle est publique.', 'No links found on this page. Check that it’s public.')
        : d('Impossible de lire cette page. Vérifie l’adresse et réessaie.', 'Couldn’t read this page. Check the address and try again.'));
    }
  });

/** Trente lectures de flux par compte en dix minutes : de quoi régler un bloc, pas de quoi faire lire le web à Hopla. */
const lecturesFlux = limiteur([30, 10 * MINUTE]);

/** L'aperçu de « Mes derniers articles » et de « Ma dernière vidéo YouTube » dans le back office, avant même l'enregistrement. */
export const lireFlux = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const o = (data && typeof data === 'object' ? data : {}) as { url?: unknown; video?: unknown };
    const url = adresse(String(o.url ?? ''));
    if (!/^https?:/.test(url)) throw new Error('Adresse refusée.');
    return { url, video: o.video === true };
  })
  .handler(async ({ data, context }) => {
    if (lecturesFlux(context.compte)) throw new Error('Trop d’essais. Réessaie dans quelques minutes.');
    try { return (await articlesDe(data.url, { video: data.video })).slice(0, data.video ? 1 : ARTICLES_FLUX); }
    catch { return []; }
  });

export const lireStats = createServerFn({ method: 'GET' })
  .middleware([session])
  // Les derniers jours (7, 14, 30, 90 ou 365), ou des dates choisies dans le calendrier.
  .validator((data: unknown) => lirePeriode(data) ?? 30)
  // L'historique visible suit l'offre (`joursLisibles`) : tout est gardé, changer d'offre le rend visible. Sans historique, rien ne se lit.
  .handler(async ({ data, context }): Promise<Stats> => {
    const compte = db.compteParId(context.compte)!;
    if (!joursLisibles(compte)) throw new Error('Tes stats demandent Hopla Starter.');
    const periode = periodeLisible(compte, data);
    if (periode === null) throw new Error('Ces dates sont plus anciennes que ton historique.');
    return db.stats(context.compte, periode);
  });

/** La note d'une page d'avis (Trustpilot, Avis Vérifiés…), pour remplir un bloc « Avis et preuves » d'un collage. */
export const lireNoteAvis = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => { const url = adresse(String(data ?? '')); if (!/^https?:/.test(url)) throw new Error('Adresse refusée.'); return url; })
  .handler(async ({ data, context }): Promise<NoteAvis | null> => {
    if (lecturesFlux(context.compte)) throw new Error('Trop d’essais. Réessaie dans quelques minutes.');
    return lireNote(data);
  });

/** Les vues de la semaine pour toutes les offres : un chiffre et son écart, rien de plus (le reste attend Starter). */
export const lireSemaine = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }): Promise<Semaine> => {
    const s = db.stats(context.compte, 7);
    return { vues: s.vues, avant: s.precedent.vues, dejaVue: s.dejaVue };
  });

/* ---- Les clés d'API (Réglages, « API et MCP ») ---- */

export const listerClesApi = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }): Promise<CleApi[]> => db.clesApi(context.compte));

/** Une clé neuve, montrée une seule fois : on n'en garde que l'empreinte. Pro seulement (`FONCTIONS.api`). */
export const creerCleApi = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const o = (data && typeof data === 'object' ? data : {}) as { nom?: unknown; ecriture?: unknown };
    return { nom: String(o.nom ?? '').replace(/\s+/g, ' ').trim().slice(0, 60), ecriture: o.ecriture !== false };
  })
  .handler(async ({ data, context }): Promise<{ cle: string; infos: CleApi }> => {
    if (!droits(db.compteParId(context.compte)!).api) throw new Error('L’API et le serveur MCP demandent Hopla Pro.');
    const neuve = nouvelleCle();
    const infos = db.ajouterCleApi(context.compte, { nom: data.nom || 'Ma clé', hash: neuve.hash, debut: neuve.debut, ecriture: data.ecriture });
    return { cle: neuve.cle, infos };
  });

export const revoquerCleApi = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data, context }) => ({ ok: db.revoquerCleApi(context.compte, data) }));

/* ---- Les liens courts (Réglages, « Liens courts ») ---- */

export const listerLiensCourts = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }): Promise<{ liens: LienCourt[]; max: number }> => ({ liens: db.liensCourts(context.compte), max: maxLiensCourts(context.compte) }));

/** Soixante écritures par compte en dix minutes : de quoi préparer une campagne, pas de quoi fabriquer des redirections à la chaîne. */
const ecrituresCourts = limiteur([60, 10 * MINUTE]);

export const enregistrerLienCourt = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    return { id: typeof o.id === 'string' ? o.id.slice(0, 40) : '', code: String(o.code ?? '').slice(0, 80), url: String(o.url ?? '').slice(0, 2000), titre: String(o.titre ?? '').slice(0, 200) };
  })
  .handler(async ({ data, context }): Promise<LienCourt> => {
    const d = direCompte(context.compte);
    if (ecrituresCourts(context.compte)) throw new Error(d('Trop de changements d’un coup. Réessaie dans quelques minutes.', 'Too many changes at once. Try again in a few minutes.'));
    const issue = enregistrerCourt(context.compte, data);
    if (issue.ok) return issue.lien;
    throw new Error({
      adresse: d('Cette adresse ne mène nulle part. Colle une adresse complète, comme https://exemple.fr.', 'This address leads nowhere. Paste a full address, like https://example.com.'),
      code: d('Ce nom ne peut pas servir : 2 à 40 lettres, chiffres ou tirets.', 'This name can’t be used: 2 to 40 letters, digits or hyphens.'),
      pris: d('Tu as déjà un lien court avec ce nom.', 'You already have a short link with this name.'),
      limite: d('Tu as atteint le nombre de liens courts de ton offre.', 'You’ve reached your plan’s number of short links.'),
      inconnu: d('Ce lien court n’existe plus.', 'This short link no longer exists.'),
    }[issue.refus]);
  });

export const supprimerLienCourt = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data, context }) => { db.supprimerLienCourt(context.compte, data); return { ok: true }; });

/* ---- Son propre nom de domaine (Réglages, « Mon nom de domaine », Premium) ---- */

/* ---- Plusieurs pages (Premium) : une personne, jusqu'à trois pages, chacune avec son nom, ses blocs et ses stats ---- */

const creationsPages = limiteur([5, 60 * MINUTE]);

/** Ajoute une page au compte et y passe : la session change de page, on arrive sur ses premiers pas. */
export const creerPage = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 60))
  .handler(async ({ data, context }): Promise<{ ok: boolean; message: string }> => {
    const d = direCompte(context.compte);
    const c = db.compteParId(context.compte)!;
    if (!droits(db.titulaire(c)).pages) return { ok: false, message: d('Plusieurs pages demandent Hopla Premium.', 'Several pages need Hopla Premium.') };
    if (db.pagesDe(c).length >= MAX_PAGES) return { ok: false, message: d('Trois pages au plus.', 'Three pages at most.') };
    const nom = verifier(data);
    if (nom.etat === 'invalide') return { ok: false, message: d('De 3 à 30 lettres, chiffres ou tirets.', '3 to 30 letters, digits or hyphens.') };
    if (nom.etat !== 'libre') return { ok: false, message: d('Ce nom est déjà pris.', 'This name is already taken.') };
    if (creationsPages(c.proprietaire || c.id, Date.now())) return { ok: false, message: d('Trop d’essais. Réessaie dans quelques minutes.', 'Too many tries. Try again in a few minutes.') };
    const page = db.creerPage(c, nom.nom, langueCompte(c.id));
    changerSession(getCookie(COOKIE_SESSION), page.id);
    return { ok: true, message: '' };
  });

/** Passe d'une de ses pages à l'autre. */
export const changerDePage = createServerFn({ method: 'POST' })
  .middleware([sessionBrute])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const c = db.compteParId(context.compte)!;
    const cible = db.pagesDe(c).find(p => p.id === data);
    if (!cible || cible.statut !== 'actif') return { ok: false };
    return { ok: changerSession(getCookie(COOKIE_SESSION), cible.id) };
  });

export const lireDomaine = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }): Promise<{ domaine: EtatDomainePerso | null }> => ({ domaine: domaines.etatDomaine(context.compte) }));

/** Dix gestes par compte en dix minutes : chaque vérification interroge le DNS, et Cloudflare. */
const gestesDomaine = limiteur([10, 10 * MINUTE]);
const tropDeDomaine = (compte: string) => {
  if (gestesDomaine(compte)) throw new Error(direCompte(compte)('Trop d’essais d’un coup. Réessaie dans quelques minutes.', 'Too many tries at once. Try again in a few minutes.'));
};

export const brancherDomaine = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 300))
  .handler(async ({ data, context }): Promise<{ domaine: EtatDomainePerso | null }> => {
    const d = direCompte(context.compte);
    tropDeDomaine(context.compte);
    const issue = await domaines.brancher(db.compteParId(context.compte)!, data);
    if (!issue.ok) throw new Error({
      ferme: d('Les noms de domaine ne sont pas ouverts ici.', 'Custom domains aren’t available here.'),
      offre: d('Ton propre nom de domaine demande Hopla Premium.', 'Your own domain requires Hopla Premium.'),
      nom: d('Ce n’est pas un nom de domaine. Tape-le comme liens.ton-site.fr.', 'That’s not a domain name. Type it like links.your-site.com.'),
      pris: d('Ce nom de domaine est déjà relié à une autre page.', 'This domain is already connected to another page.'),
    }[issue.refus]);
    return { domaine: domaines.etatDomaine(context.compte) };
  });

export const verifierDomaine = createServerFn({ method: 'POST' })
  .middleware([session])
  .handler(async ({ context }): Promise<{ domaine: EtatDomainePerso | null }> => {
    tropDeDomaine(context.compte);
    try { return { domaine: await domaines.verifier(db.compteParId(context.compte)!) }; }
    catch (error) {
      console.error('[liens] domaine', (error as Error).message);
      throw new Error(direCompte(context.compte)('La vérification n’a pas abouti. Réessaie dans un instant.', 'The check didn’t go through. Try again in a moment.'));
    }
  });

export const retirerDomaine = createServerFn({ method: 'POST' })
  .middleware([session])
  .handler(async ({ context }) => { await domaines.retirer(context.compte); return { ok: true }; });

/* ---- « Rejoins ma liste », et où partent ses inscrits (onglet Intégrations) ---- */

export const lireListe = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }): Promise<Liste> => ({ ...db.resumeContacts(context.compte), integration: liste.resumeIntegration(process.env, context.compte) }));

const lireFournisseur = (v: unknown): FournisseurListe => (FOURNISSEURS_LISTE.includes(v as never) ? v as FournisseurListe : 'brevo');
/** Une clé laissée vide garde celle déjà enregistrée pour ce fournisseur (le navigateur ne la connaît pas). */
function cleDuCompte(compte: string, fournisseur: FournisseurListe, collee: string): string {
  if (collee) return collee;
  const avant = db.lireIntegration(compte);
  return avant && avant.fournisseur === fournisseur ? liste.dechiffrer(process.env, avant.cle) : '';
}
/** Brancher demande l'offre de la liste e-mail (débrancher, jamais) ; chaque appel aux fournisseurs compte (`tropDAppels`). */
function refusBranchement(compte: string): string {
  const d = direCompte(compte);
  if (!droits(db.compteParId(compte)!).listeEmail) return d('Ta liste e-mail demande Hopla Pro.', 'Your email list needs Hopla Pro.');
  if (liste.tropDAppels(compte)) return d('Trop d’essais. Réessaie dans quelques minutes.', 'Too many tries. Try again in a few minutes.');
  return '';
}

/** Les listes du compte chez une newsletter, pour en choisir une par son nom. En POST : la clé ne passe pas dans l'adresse. */
export const listesFournisseur = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { fournisseur?: unknown; cle?: unknown };
    return { fournisseur: lireFournisseur(o.fournisseur), cle: String(o.cle ?? '').trim().slice(0, 2000) };
  })
  .handler(async ({ data, context }): Promise<{ ok: boolean; message: string; listes: ListeFournisseur[] }> => {
    const refus = refusBranchement(context.compte);
    if (refus) return { ok: false, message: refus, listes: [] };
    const cle = cleDuCompte(context.compte, data.fournisseur, data.cle);
    const langue = langueCompte(context.compte);
    if (!cle) return { ok: false, message: langue === 'en' ? 'Paste your API key.' : 'Colle ta clé d’API.', listes: [] };
    return liste.listes(data.fournisseur, cle, requeteSortante, langue);
  });

export const brancherListe = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => {
    if (data === null) return null;
    const o = (data ?? {}) as { fournisseur?: unknown; cle?: unknown; liste?: unknown };
    // Une clé MailerLite est longue (un jeton), l'adresse d'un webhook aussi.
    return { fournisseur: lireFournisseur(o.fournisseur), cle: String(o.cle ?? '').trim().slice(0, 2000), liste: String(o.liste ?? '').trim().slice(0, 80) };
  })
  .handler(async ({ data, context }) => {
    const langue = langueCompte(context.compte);
    if (!data) { db.ecrireIntegration(context.compte, null); return { ok: true, message: langue === 'en' ? 'Your list stays on Hopla only.' : 'Ta liste reste chez Hopla seulement.' }; }
    const refus = refusBranchement(context.compte);
    if (refus) return { ok: false, message: refus };
    const cle = cleDuCompte(context.compte, data.fournisseur, data.cle);
    if (!cle) return { ok: false, message: langue === 'en' ? 'Paste your API key.' : 'Colle ta clé d’API.' };
    const v = await liste.verifier(data.fournisseur, cle, data.liste, requeteSortante, liste.adressePage(process.env, context.compte), langue);
    if (!v.ok) return v;
    db.ecrireIntegration(context.compte, { fournisseur: data.fournisseur, cle: liste.chiffrer(process.env, cle), liste: data.liste, nom: v.nom ?? '' });
    return { ok: true, message: v.message };
  });

export const supprimerContact = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data, context }) => { db.supprimerContact(context.compte, data); return { ok: true }; });

export const resynchroniser = createServerFn({ method: 'POST' })
  .middleware([session])
  .handler(async ({ context }) => {
    if (liste.tropDAppels(context.compte)) throw new Error('Trop d’essais. Réessaie dans quelques minutes.');
    let envoyes = 0, erreurs = 0;
    for (const c of db.contactsAEnvoyer(context.compte)) (await liste.pousser(process.env, context.compte, c, requeteSortante)) ? envoyes++ : erreurs++;
    return { envoyes, erreurs };
  });

/** Toutes les adresses des inscrits, à coller dans Substack. */
export const lireAdresses = createServerFn({ method: 'GET' })
  .middleware([session])
  .handler(async ({ context }) => liste.adressesSubstack(context.compte));

/* ---- Les offres payantes (Creem) ---- */

export const ouvrirPaiement = createServerFn({ method: 'POST' })
  .middleware([session])
  .validator((data: unknown): { plan: PlanPayant; periode: Periode } => {
    const o = (data ?? {}) as { plan?: unknown; periode?: unknown };
    return { plan: estPlanPayant(o.plan) ? o.plan : 'pro', periode: o.periode === 'an' ? 'an' : 'mois' };
  })
  .handler(async ({ data, context }) => {
    // Une offre se prend pour le compte, depuis n'importe laquelle de ses pages.
    const c = db.titulaire(db.compteParId(context.compte)!);
    return creem.ouvrirPaiement(process.env, fetch, c, data.plan, data.periode, origines().admin, Date.now(), deviseDuCompte(c));
  });

export const ouvrirPortail = createServerFn({ method: 'POST' })
  .middleware([session])
  .handler(async ({ context }) => creem.ouvrirPortail(process.env, fetch, db.titulaire(db.compteParId(context.compte)!)));

/** Repasser en Gratuit : l'abonnement est résilié pour la fin de la période payée. L'abonnement tel qu'il est ensuite. */
export const resilierAbonnement = createServerFn({ method: 'POST' })
  .middleware([session])
  .handler(async ({ context }) => {
    await creem.resilierEnFinDePeriode(process.env, fetch, db.titulaire(db.compteParId(context.compte)!));
    return db.abonnement(db.compteParId(context.compte)!);
  });

/** Les offres dans Creem, pour le compte principal : l'état, relu dans Creem quand il répond, et la création des produits qui manquent. */
export const lireOffresCreem = createServerFn({ method: 'GET' })
  .middleware([proprietaire])
  .handler(async () => creem.relireCatalogue(process.env, fetch).catch((error: Error) => {
    if (creem.config(process.env)) console.error('[liens] Creem, relecture des produits', error.message);
    return creem.etatOffres(process.env);
  }));

export const creerOffresCreem = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .handler(async () => creem.creerOffres(process.env, fetch));

/* ---- Prendre son nom depuis l'accueil : créer sa page, ou la liste d'attente ---- */

/** La monnaie des prix pour un visiteur sans compte : l'euro en France, le dollar ailleurs, quand les dollars se vendent. */
export const deviseVisiteur = createServerFn({ method: 'GET' })
  .handler(async () => creem.deviseAchat(process.env, null, getRequestHeader('cf-ipcountry'), langueAcceptee(getRequestHeader('accept-language'))));

export const modeInscription = createServerFn({ method: 'GET' })
  .handler(async (): Promise<'libre' | 'attente'> => (inscriptionLibre(process.env) ? 'libre' : 'attente'));

export const verifierNom = createServerFn({ method: 'GET' })
  .validator((data: unknown) => String(data ?? '').slice(0, 60))
  .handler(async ({ data }) => verifier(data));

export const reserverNom = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    const o = (data ?? {}) as { nom?: unknown; email?: unknown; jeton?: unknown; langue?: unknown };
    return { nom: String(o.nom ?? '').slice(0, 40), email: String(o.email ?? '').slice(0, 200), jeton: jetonDe(o), langue: langueDe(o) };
  })
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(data.jeton, 'accueil'))) return robot(data.langue);
    const prendre = inscriptionLibre(process.env) ? creerHopla : reserver;
    return prendre(origines(), process.env, data, fetch, Date.now(), getRequestHeader('x-real-ip') ?? '');
  });

/** « Renvoie-le » sur l'accueil : l'e-mail de bienvenue d'une page pas encore ouverte, sinon un lien de connexion. */
export const renvoyerLien = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    const o = (data ?? {}) as { nom?: unknown; email?: unknown; jeton?: unknown; langue?: unknown };
    return { nom: String(o.nom ?? '').slice(0, 40), email: String(o.email ?? '').slice(0, 200), jeton: jetonDe(o), langue: langueDe(o) };
  })
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(data.jeton, 'accueil'))) return robot(data.langue);
    return renvoyerInscription(origines(), process.env, data, fetch, Date.now(), getRequestHeader('x-real-ip') ?? '');
  });

/** Juste après l'envoi, une adresse mal tapée se corrige tant que la page n'a pas été ouverte. */
export const corrigerAdresse = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    const o = (data ?? {}) as { nom?: unknown; ancienne?: unknown; nouvelle?: unknown; jeton?: unknown; langue?: unknown };
    return { nom: String(o.nom ?? '').slice(0, 40), ancienne: String(o.ancienne ?? '').slice(0, 200), nouvelle: String(o.nouvelle ?? '').slice(0, 200), jeton: jetonDe(o), langue: langueDe(o) };
  })
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(data.jeton, 'accueil'))) return robot(data.langue);
    return corriger(origines(), process.env, data, fetch, Date.now(), getRequestHeader('x-real-ip') ?? '');
  });

/** Juste après l'envoi, un nom mal tapé se change tant que la page n'a pas été ouverte. */
export const renommerPage = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    const o = (data ?? {}) as { ancien?: unknown; nouveau?: unknown; email?: unknown; jeton?: unknown; langue?: unknown };
    return { ancien: String(o.ancien ?? '').slice(0, 40), nouveau: String(o.nouveau ?? '').slice(0, 40), email: String(o.email ?? '').slice(0, 200), jeton: jetonDe(o), langue: langueDe(o) };
  })
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(data.jeton, 'accueil'))) return robot(data.langue);
    return renommer(origines(), process.env, data, fetch, Date.now(), getRequestHeader('x-real-ip') ?? '');
  });

export const listerAttente = createServerFn({ method: 'GET' })
  .middleware([proprietaire])
  .handler(async (): Promise<Reservation[]> => db.listerAttente());

export const inviterAttente = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data }) => inviterReservation(origines(), process.env, data));

export const retirerAttente = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data }) => { db.retirerReservation(data); return { ok: true }; });

/* ---- Les comptes, depuis le back office de Lilian ---- */

export const listerComptes = createServerFn({ method: 'GET' })
  .middleware([proprietaire])
  .handler(async (): Promise<CompteResume[]> => db.listerComptes());

export const inviterCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { email?: unknown; pseudo?: unknown };
    return { email: email(o.email), pseudo: pseudo(o.pseudo) };
  })
  .handler(async ({ data }) => {
    if (!data.email) return { ok: false, message: 'Cette adresse e-mail ne semble pas valide.' };
    if (!data.pseudo) return { ok: false, message: 'Le pseudo fait 3 à 30 caractères : minuscules, chiffres et tirets (et quelques mots sont réservés).' };
    if (data.email === adresseAdmin(process.env).toLowerCase()) return { ok: false, message: 'C’est l’adresse de ton propre compte.' };
    let compte: db.Compte;
    try { compte = db.creerCompte(data.email, data.pseudo); } catch (error) { return { ok: false, message: (error as Error).message }; }
    const r = await inviter(origines(), process.env, compte);
    return r.ok ? r : { ok: false, message: `Compte créé, mais l’invitation n’est pas partie : ${r.message} Renvoie-la depuis la liste.` };
  });

/** « Renvoyer son lien » : le premier e-mail d'une page jamais ouverte, un lien de connexion d'un jour sinon. */
export const renvoyerInvitation = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data }) => {
    const compte = db.compteParId(data);
    if (!compte || compte.id === PRINCIPAL) return { ok: false, message: 'Compte introuvable.' };
    if (compte.statut !== 'actif') return { ok: false, message: 'Réactive le compte avant de lui renvoyer un lien.' };
    return renvoyerLienCompte(origines(), process.env, compte);
  });

const motif = (v: unknown) => String(v ?? '').slice(0, 2000);

export const changerStatutCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { id?: unknown; statut?: unknown; motif?: unknown };
    return { id: String(o.id ?? '').slice(0, 40), statut: o.statut === 'suspendu' ? 'suspendu' as const : 'actif' as const, motif: motif(o.motif) };
  })
  .handler(async ({ data }) => { await changerStatutMotive(process.env, fetch, data.id, data.statut, data.motif); return { ok: true }; });

export const supprimerCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { id?: unknown; motif?: unknown };
    return { id: String(o.id ?? '').slice(0, 40), motif: motif(o.motif) };
  })
  .handler(async ({ data }) => supprimerMotive(process.env, fetch, data.id, data.motif));

/** Résilie l'abonnement d'un compte pour la fin de la période payée ; la personne reçoit un e-mail, avec le mot s'il y en a un. */
export const resilierAbonnementCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { id?: unknown; mot?: unknown };
    return { id: String(o.id ?? '').slice(0, 40), mot: motif(o.mot) };
  })
  .handler(async ({ data }) => resilierPourLeCompte(process.env, fetch, data.id, data.mot));

/** Offre une offre à un compte, sans paiement, pour une durée ou sans fin ; la personne reçoit un e-mail. */
export const offrirOffreCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown): { id: string; plan: PlanPayant; duree: DureeOfferte; mot: string } => {
    const o = (data ?? {}) as { id?: unknown; plan?: unknown; duree?: unknown; mot?: unknown };
    if (!estPlanPayant(o.plan) || !estDureeOfferte(o.duree)) throw new Error('Choisis une offre et une durée.');
    return { id: String(o.id ?? '').slice(0, 40), plan: o.plan, duree: o.duree, mot: motif(o.mot) };
  })
  .handler(async ({ data }) => offrirAuCompte(process.env, fetch, origines(), data.id, data.plan, data.duree, data.mot));

/** Retire l'offre offerte d'un compte : sa page revient tout de suite à ce qu'elle paie. */
export const retirerOffreCompte = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => String(data ?? '').slice(0, 40))
  .handler(async ({ data }) => retirerAuCompte(data));

/* ---- Signalements ---- */

/** Le formulaire « Signaler cette page », ouvert à tous. */
export const envoyerSignalement = createServerFn({ method: 'POST' })
  .validator((data: unknown) => (data ?? {}) as Record<string, unknown>)
  .handler(async ({ data }) => {
    memeOrigine();
    if (!(await humain(jetonDe(data), 'signalement'))) return ROBOT;
    return signaler(process.env, fetch, { page: data.page, motif: data.motif, details: data.details, email: data.email, bonneFoi: data.bonneFoi }, getRequestHeader('x-real-ip') ?? '', origines());
  });

export const listerSignalements = createServerFn({ method: 'GET' })
  .middleware([proprietaire])
  .handler(async (): Promise<SignalementResume[]> => db.listerSignalements().map(({ email: e, traite: _, ...s }) => ({ ...s, contact: !!e })));

export const traiterSignalement = createServerFn({ method: 'POST' })
  .middleware([proprietaire])
  .validator((data: unknown) => {
    const o = (data ?? {}) as { id?: unknown; statut?: unknown; decision?: unknown };
    return { id: String(o.id ?? '').slice(0, 40), statut: o.statut === 'suspendu' ? 'suspendu' as const : 'sans-suite' as const, decision: motif(o.decision) };
  })
  .handler(async ({ data }) => { await traiter(process.env, fetch, data.id, data.statut, data.decision, origines().page); return { ok: true }; });
