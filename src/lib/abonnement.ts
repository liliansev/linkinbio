/*
 * Les offres, en un seul endroit : Gratuit, Starter, Pro et Premium (choix de
 * Lilian, 20 octobre 2026), leurs prix (Starter 9 € et Pro 19 € par mois depuis
 * le 21 octobre 2026 ; ceux des produits Creem, que Hopla relit et que « Créer
 * les offres dans Creem » complète), ce que chacune débloque, et la lecture
 * d'un abonnement. Le compte principal (Lilian) a tout, sans abonnement.
 * Gratuit garde l'essentiel pour rester en ligne : cinq blocs, la page selon le
 * réseau du visiteur (la promesse de Hopla), tous les thèmes et la mention Hopla.
 * Depuis le 17 décembre 2026 (`DEBUT_CARTE`), une inscription n'a plus Gratuit :
 * elle choisit une offre, carte demandée chez Creem, avec `ESSAI_CARTE_JOURS` jours
 * offerts. Les comptes d'avant gardent Gratuit et leurs 14 jours de Pro (`ESSAI_JOURS`).
 */

/** Un prix en euros à la française : « 9 € », « 86,40 € » (espace insécable avant le symbole). */
export const euros = (n: number, langue: 'en' | 'fr' = 'fr') => {
  const chiffres = n.toLocaleString(langue === 'en' ? 'en-US' : 'fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  // En anglais, le symbole se pose devant : « €9 », « €86.40 ».
  return langue === 'en' ? `€${chiffres}` : `${chiffres} €`;
};

/**
 * La monnaie des offres (8 novembre 2026, choisi par Lilian) : le dollar hors de France, l'euro en France, aux mêmes
 * chiffres (9 $ ou 9 €). Un abonné garde la monnaie de son abonnement ; sans produits Creem en dollars, tout reste en euros.
 */
export const DEVISES = ['EUR', 'USD'] as const;
export type Devise = (typeof DEVISES)[number];
export const estDevise = (v: unknown): v is Devise => DEVISES.includes(v as Devise);
/** La monnaie d'un visiteur d'après son pays (deux lettres, Cloudflare) : l'euro en France, le dollar ailleurs. Sans pays, la langue décide. */
export const deviseDuPays = (pays: string | null | undefined, langue: 'en' | 'fr' = 'en'): Devise => {
  const p = (pays ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(p) && p !== 'XX' && p !== 'T1') return p === 'FR' ? 'EUR' : 'USD';
  return langue === 'fr' ? 'EUR' : 'USD';
};
/** Un prix d'offre dans sa monnaie : « 9 € », « €9 », « 9 $ », « $9 ». */
export const montant = (n: number, langue: 'en' | 'fr' = 'fr', devise: Devise = 'EUR') => {
  if (devise === 'EUR') return euros(n, langue);
  const chiffres = n.toLocaleString(langue === 'en' ? 'en-US' : 'fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  return langue === 'en' ? '$' + chiffres : chiffres + '\u00a0$';
};

export const PERIODES = ['mois', 'an'] as const;
export type Periode = (typeof PERIODES)[number];
export const PLANS = ['gratuit', 'starter', 'pro', 'premium'] as const;
export type Plan = (typeof PLANS)[number];
export type PlanPayant = Exclude<Plan, 'gratuit'>;
export const PLANS_PAYANTS: readonly PlanPayant[] = ['starter', 'pro', 'premium'];
export const estPlan = (v: unknown): v is Plan => PLANS.includes(v as Plan);
export const estPlanPayant = (v: unknown): v is PlanPayant => PLANS_PAYANTS.includes(v as PlanPayant);

const Mo = 1024 * 1024;

export interface Offre {
  nom: string;
  /** Ce que l'offre change, en une phrase. */
  phrase: string;
  /** Prix TTC en euros, 0 pour Gratuit. L'annuel revient à environ un quart de moins que douze mois. */
  prix: Record<Periode, number>;
  /** Ce qu'elle ajoute à l'offre d'avant, dans l'ordre où on le lit. */
  avantages: string[];
  /**
   * La place pour les images, en octets : un garde-fou contre les abus, qu'on
   * n'annonce pas (seul le message d'un envoi refusé en parle).
   */
  quota: number;
  /** L'historique des statistiques qu'on peut lire, en jours (0 : pas de stats). */
  jours: number;
  /** En vente aujourd'hui. Premium attend son nom de domaine et ses pages. */
  enVente: boolean;
}

export const OFFRES: Record<Plan, Offre> = {
  gratuit: {
    nom: 'Gratuit', phrase: 'Ta page qui s’adapte à chaque réseau, pour toujours.', prix: { mois: 0, an: 0 }, quota: 25 * Mo, jours: 0, enVente: true,
    avantages: ['Cinq blocs sur ta page', 'Ta page selon le réseau du visiteur', 'Les vingt-quatre thèmes'],
  },
  starter: {
    nom: 'Starter', phrase: 'Ta marque : tes couleurs, ta vitrine, tes stats.', prix: { mois: 9, an: 79 }, quota: 100 * Mo, jours: 30, enVente: true,
    avantages: ['Sans la mention Hopla', 'Des blocs sans limite', 'Ta vitrine : produits, rendez-vous, dons', 'Tes couleurs, ta police, ton fond', 'Grande photo, liens en grille', 'Tes liens programmés à l’avance', 'Les avis de tes clients', 'Ton formulaire et tes galeries', 'Tes stats sur 30 jours', 'Redirection, clics suivis jusqu’à ton site'],
  },
  pro: {
    nom: 'Pro', phrase: 'Ta page qui bouge seule : l’heure, les lancements, ta liste.', prix: { mois: 19, an: 169 }, quota: 200 * Mo, jours: 365, enVente: true,
    avantages: ['Ta page selon l’heure et le pays', 'Des liens à code ou à places comptées', 'Ta liste e-mail, vers ta newsletter', 'Un cadeau contre l’e-mail, tes derniers articles', 'Tes stats sur un an', 'Ta page pilotée par tes agents IA : API et MCP'],
  },
  premium: {
    nom: 'Premium', phrase: 'Ta page à ton nom de domaine.', prix: { mois: 29, an: 259 }, quota: 1024 * Mo, jours: 365, enVente: false,
    avantages: ['Ton propre nom de domaine', 'Jusqu’à trois pages'],
  },
};

/**
 * Les offres en anglais (8 novembre 2026, Hopla passe à l'anglais d'abord) : le nom, la phrase, et chaque avantage
 * traduit par son texte français, qui reste la clé (démonstrations, mises en avant).
 */
export const OFFRES_EN: Record<Plan, { nom: string; phrase: string }> = {
  gratuit: { nom: 'Free', phrase: 'Your page that adapts to every network, forever.' },
  starter: { nom: 'Starter', phrase: 'Your brand: your colors, your storefront, your stats.' },
  pro: { nom: 'Pro', phrase: 'Your page that runs itself: time of day, launches, your list.' },
  premium: { nom: 'Premium', phrase: 'Your page on your own domain.' },
};
export const AVANTAGES_EN: Record<string, string> = {
  'Cinq blocs sur ta page': 'Five blocks on your page',
  'Ta page selon le réseau du visiteur': 'Your page adapts to each visitor’s network',
  'Les vingt-quatre thèmes': 'All twenty-four themes',
  'Sans la mention Hopla': 'No Hopla branding',
  'Des blocs sans limite': 'Unlimited blocks',
  'Ta vitrine : produits, rendez-vous, dons': 'Your storefront: products, bookings, tips',
  'Tes couleurs, ta police, ton fond': 'Your colors, your font, your background',
  'Grande photo, liens en grille': 'Large photo, links in a grid',
  'Tes liens programmés à l’avance': 'Links scheduled in advance',
  'Les avis de tes clients': 'Your customer reviews',
  'Ton formulaire et tes galeries': 'Your contact form and galleries',
  'Tes stats sur 30 jours': '30 days of stats',
  'Redirection, clics suivis jusqu’à ton site': 'Redirects, clicks tracked to your site',
  'Ta page selon l’heure et le pays': 'Your page by time of day and country',
  'Des liens à code ou à places comptées': 'Code-locked or limited-spot links',
  'Ta liste e-mail, vers ta newsletter': 'Your email list, synced to your newsletter',
  'Un cadeau contre l’e-mail, tes derniers articles': 'A freebie for an email, your latest posts',
  'Tes stats sur un an': 'One year of stats',
  'Ta page pilotée par tes agents IA : API et MCP': 'Your page run by your AI agents: API and MCP',
  'Ton propre nom de domaine': 'Your own domain name',
  'Jusqu’à trois pages': 'Up to three pages',
};
/** Le nom d'une offre dans une langue (« Free » pour Gratuit). */
export const nomOffre = (p: Plan, langue: 'en' | 'fr' = 'fr') => (langue === 'en' ? OFFRES_EN[p].nom : OFFRES[p].nom);
/** Un avantage dans une langue ; un avantage sans traduction garde son français. */
export const avantage = (g: string, langue: 'en' | 'fr' = 'fr') => (langue === 'en' && AVANTAGES_EN[g]) || g;

/** Le rang d'une offre : chacune contient celles d'avant. */
export const rang = (p: Plan) => PLANS.indexOf(p);

/** Ce que l'annuel fait gagner sur douze mois, en pourcentage arrondi (27 pour Starter, 26 pour Pro). */
export const economie = (p: PlanPayant) => Math.round((1 - OFFRES[p].prix.an / (OFFRES[p].prix.mois * 12)) * 100);
/** Ce que l'annuel fait gagner en un an, en euros : douze mois moins l'année (29 € pour Starter, 59 € pour Pro). */
export const economieAnnuelle = (p: PlanPayant) => Math.round((OFFRES[p].prix.mois * 12 - OFFRES[p].prix.an) * 100) / 100;
/** Les mois entiers que l'annuel offre : trois pour Starter (29 € de moins, plus de trois fois 9 €), trois pour Pro (59 € de moins, plus de trois fois 19 €). */
export const moisOfferts = (p: PlanPayant) => Math.floor(economieAnnuelle(p) / OFFRES[p].prix.mois + 1e-9);
/** Le prix d'une offre par mois quand on la paie à l'année (6,58 € pour Starter, 14,08 € pour Pro). */
export const parMoisAnnuel = (p: PlanPayant) => Math.round((OFFRES[p].prix.an / 12) * 100) / 100;
/** « 169 € par an », « 19 € par mois ». */
export const libellePrix = (p: PlanPayant, periode: Periode) => `${euros(OFFRES[p].prix[periode])} par ${periode === 'an' ? 'an' : 'mois'}`;

/**
 * Les fonctions réservées, et l'offre qui les débloque. Tout le reste est dans
 * Gratuit, dont la page selon le réseau du visiteur (« Selon le réseau ») et la
 * mention « Publicité » d'un lien partenaire, que la loi demande à tous.
 * `programmation` : les dates d'un bloc (début, fin, compte à rebours) ;
 * `heure` : le créneau qui revient chaque semaine ; `stats` : lire ses stats
 * (elles se comptent pour tout le monde, seule leur lecture est réservée) ;
 * `vitrine` : les blocs produit, soutien et réservation, et le code promo d'un
 * lien partenaire (22 octobre 2026) ; `formulaire` : le bloc « Me contacter » ; `galerie` : plus de trois photos dans
 * une galerie (24 octobre 2026) ; `utm` : les liens sortants marqués `utm_source=hopla` ; `redirection` : toute
 * la page renvoyée vers une adresse ; `pays` : un bloc selon le pays du visiteur ; `cadeau` : un cadeau contre l'e-mail
 * dans « Rejoins ma liste » ; `flux` : le bloc des derniers articles d'un flux RSS (24 octobre 2026) ; `blocs` : plus de
 * cinq blocs sur la page (`BLOCS_GRATUITS`, 25 octobre 2026) ; `api` : les clés d'API, pour l'API et le serveur MCP
 * (28 octobre 2026, demandé par Lilian).
 */
export const FONCTIONS = {
  sansMention: 'starter',
  blocs: 'starter',
  vitrine: 'starter',
  couleurs: 'starter',
  programmation: 'starter',
  avis: 'starter',
  stats: 'starter',
  formulaire: 'starter',
  galerie: 'starter',
  utm: 'starter',
  redirection: 'starter',
  fond: 'starter',
  grandePhoto: 'starter',
  grille: 'starter',
  heure: 'pro',
  drops: 'pro',
  listeEmail: 'pro',
  pays: 'pro',
  cadeau: 'pro',
  flux: 'pro',
  api: 'pro',
  domaine: 'premium',
  pages: 'premium',
} as const satisfies Record<string, PlanPayant>;
export type Fonction = keyof typeof FONCTIONS;

/**
 * Chaque fonction réservée en mots, pour les offres : la ligne de son offre qui
 * l'annonce (`avantage`, mot pour mot dans `OFFRES`), et ce pour quoi on vient
 * la prendre, sur l'étiquette de l'offre mise en avant (« Pour tes couleurs »).
 */
export const FONCTIONS_EN_MOTS: Record<Fonction, { avantage: string; pour: string }> = {
  sansMention: { avantage: 'Sans la mention Hopla', pour: 'Pour ôter la mention' },
  blocs: { avantage: 'Des blocs sans limite', pour: 'Pour tous tes blocs' },
  vitrine: { avantage: 'Ta vitrine : produits, rendez-vous, dons', pour: 'Pour ta vitrine' },
  couleurs: { avantage: 'Tes couleurs, ta police, ton fond', pour: 'Pour tes couleurs' },
  programmation: { avantage: 'Tes liens programmés à l’avance', pour: 'Pour programmer' },
  avis: { avantage: 'Les avis de tes clients', pour: 'Pour les avis' },
  stats: { avantage: 'Tes stats sur 30 jours', pour: 'Pour tes stats' },
  formulaire: { avantage: 'Ton formulaire et tes galeries', pour: 'Pour ton formulaire' },
  galerie: { avantage: 'Ton formulaire et tes galeries', pour: 'Pour ta galerie' },
  utm: { avantage: 'Redirection, clics suivis jusqu’à ton site', pour: 'Pour les UTM' },
  redirection: { avantage: 'Redirection, clics suivis jusqu’à ton site', pour: 'Pour la redirection' },
  fond: { avantage: 'Tes couleurs, ta police, ton fond', pour: 'Pour ton fond' },
  grandePhoto: { avantage: 'Grande photo, liens en grille', pour: 'Pour ta grande photo' },
  grille: { avantage: 'Grande photo, liens en grille', pour: 'Pour la grille' },
  heure: { avantage: 'Ta page selon l’heure et le pays', pour: 'Pour tes créneaux' },
  drops: { avantage: 'Des liens à code ou à places comptées', pour: 'Pour les drops' },
  listeEmail: { avantage: 'Ta liste e-mail, vers ta newsletter', pour: 'Pour ta liste e-mail' },
  pays: { avantage: 'Ta page selon l’heure et le pays', pour: 'Pour le pays' },
  cadeau: { avantage: 'Un cadeau contre l’e-mail, tes derniers articles', pour: 'Pour ton cadeau' },
  flux: { avantage: 'Un cadeau contre l’e-mail, tes derniers articles', pour: 'Pour ton flux RSS' },
  api: { avantage: 'Ta page pilotée par tes agents IA : API et MCP', pour: 'Pour l’API' },
  domaine: { avantage: 'Ton propre nom de domaine', pour: 'Pour ton domaine' },
  pages: { avantage: 'Jusqu’à trois pages', pour: 'Pour plus de pages' },
};

/** « Pour tes couleurs » en anglais, sur l'étiquette de l'offre mise en avant. */
export const POUR_EN: Record<Fonction, string> = {
  sansMention: 'To remove branding', blocs: 'For all your blocks', vitrine: 'For your storefront', couleurs: 'For your colors',
  programmation: 'To schedule links', avis: 'For reviews', stats: 'For your stats', formulaire: 'For your form', galerie: 'For your gallery',
  utm: 'For UTM tags', redirection: 'For the redirect', fond: 'For your background', grandePhoto: 'For your large photo', grille: 'For the grid',
  heure: 'For time slots', drops: 'For drops', listeEmail: 'For your email list', pays: 'For countries', cadeau: 'For your freebie',
  flux: 'For your RSS feed', api: 'For the API', domaine: 'For your own domain', pages: 'For more pages',
};
/** Ce pour quoi on vient prendre une fonction, dans une langue. */
export const pourQuoi = (f: Fonction, langue: 'en' | 'fr' = 'fr') => (langue === 'en' ? POUR_EN[f] : FONCTIONS_EN_MOTS[f].pour);

/**
 * L'appel vers l'offre du dessus, en une ligne du back office (Lilian, 21 octobre 2026) : ce que chaque offre
 * apporte de plus parlant, en peu de mots, dans l'ordre où on le propose (« Passer en Starter : sans la mention
 * Hopla »). Une fonction que le compte a déjà (une page d'avant les offres garde presque tout) laisse la place
 * à la suivante ; la dernière de chaque liste ne dépend d'aucune fonction.
 */
export const ACCROCHES: Record<PlanPayant, { texte: string; fonction?: Fonction }[]> = {
  starter: [{ texte: 'sans la mention Hopla', fonction: 'sansMention' }, { texte: 'des blocs sans limite', fonction: 'blocs' }, { texte: 'tes couleurs', fonction: 'couleurs' }, { texte: 'tes stats sur 30 jours' }],
  pro: [{ texte: 'ta page selon l’heure', fonction: 'heure' }, { texte: 'les drops', fonction: 'drops' }, { texte: 'ta liste e-mail', fonction: 'listeEmail' }, { texte: 'tes stats sur un an' }],
  premium: [{ texte: 'ton nom de domaine' }],
};
/** Les accroches en anglais, par leur texte français. */
export const ACCROCHES_EN: Record<string, string> = {
  'sans la mention Hopla': 'no Hopla branding', 'des blocs sans limite': 'unlimited blocks', 'tes couleurs': 'your colors',
  'tes stats sur 30 jours': '30 days of stats', 'ta page selon l’heure': 'your page by time of day', 'les drops': 'drops',
  'ta liste e-mail': 'your email list', 'tes stats sur un an': 'one year of stats', 'ton nom de domaine': 'your own domain',
};
export const accroche = (texte: string, langue: 'en' | 'fr' = 'fr') => (langue === 'en' && ACCROCHES_EN[texte]) || texte;

/** L'offre à proposer au-dessus de celle d'un compte, et ce qu'elle apporte : `fonction` met en avant sa ligne dans les offres. */
export interface OffreSuivante { plan: PlanPayant; texte: string; fonction?: Fonction }

/**
 * La première offre en vente au-dessus de celle du compte, avec son accroche. Rien quand rien n'est en vente
 * au-dessus (Pro : Premium n'est pas en vente ; le compte principal a déjà tout), ni pour une offre résiliée ou
 * impayée : on ne relance pas qui s'en va, ni qui a un souci de carte. `droits` : ce que le compte a déjà.
 */
export function offreSuivante(a: Pick<Abonnement, 'plan' | 'payee' | 'statut'>, droits: Partial<Record<Fonction, boolean>>, enVente: readonly PlanPayant[]): OffreSuivante | null {
  if (a.payee !== 'gratuit' && (estResilie(a.statut) || a.statut === 'past_due')) return null;
  const plan = PLANS_PAYANTS.find(p => rang(p) > rang(a.plan) && OFFRES[p].enVente && enVente.includes(p));
  const accroche = plan && ACCROCHES[plan].find(x => !x.fonction || !droits[x.fonction]);
  return plan && accroche ? { plan, ...accroche } : null;
}

/**
 * Un abonné qui change d'offre paie ou se fait rendre la différence aujourd'hui, au prorata (Creem,
 * `proration-charge-immediately`) : monter la fait payer, descendre la rend sur sa carte. Quand la période
 * change aussi, le sens dépend de ce qui reste de la période en cours : Creem en décide (null).
 */
export function sensDuChangement(avant: { plan: Plan; periode: Periode | null }, apres: { plan: PlanPayant; periode: Periode }): 'facture' | 'rendu' | null {
  if (avant.plan === 'gratuit' || avant.plan === apres.plan || avant.periode !== apres.periode) return null;
  return rang(apres.plan) > rang(avant.plan) ? 'facture' : 'rendu';
}

/** Ce qu'on gagne (ou perd) en passant d'une offre à l'autre : les avantages des offres entre les deux, dans l'ordre où on les lit. */
export function avantagesEntre(depuis: Plan, vers: Plan): string[] {
  const [bas, haut] = rang(depuis) <= rang(vers) ? [depuis, vers] : [vers, depuis];
  return PLANS.slice(rang(bas) + 1, rang(haut) + 1).flatMap(p => OFFRES[p].avantages);
}

/** `mois` mois après `debut`, le même jour, ou le dernier du mois s'il n'existe pas (le 31 janvier donne le 28 février). */
export function plusMois(debut: number, mois: number): number {
  const d = new Date(debut);
  const jour = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + mois);
  d.setDate(Math.min(jour, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

/** La prochaine échéance d'un abonnement pris le jour `debut` : un mois ou un an plus tard. */
export const echeance = (debut: number, periode: Periode) => plusMois(debut, periode === 'an' ? 12 : 1);

/*
 * Une offre offerte (23 octobre 2026, demandé par Lilian : « élever son abonnement ») : depuis l'onglet
 * Comptes, Lilian donne Starter ou Pro à un compte, pour une durée ou sans fin, sans rien facturer ni
 * toucher à Creem. Elle passe devant l'abonnement quand elle est au-dessus, et s'éteint d'elle-même à sa fin.
 */
export interface OffreOfferte { plan: PlanPayant; /** Sa fin (ms), null : sans fin. */ jusqu: number | null }

/** Les durées qu'on offre, en mois (0 : sans fin). */
export const DUREES_OFFERTES = [
  { id: '1m', nom: '1 mois', mois: 1 },
  { id: '3m', nom: '3 mois', mois: 3 },
  { id: '1a', nom: '1 an', mois: 12 },
  { id: 'toujours', nom: 'Sans fin', mois: 0 },
] as const;
export type DureeOfferte = (typeof DUREES_OFFERTES)[number]['id'];
export const estDureeOfferte = (v: unknown): v is DureeOfferte => DUREES_OFFERTES.some(d => d.id === v);

/** La fin d'une offre offerte le jour `debut` pour `duree` ; null : sans fin. */
export function finOfferte(debut: number, duree: DureeOfferte): number | null {
  const mois = DUREES_OFFERTES.find(d => d.id === duree)?.mois ?? 0;
  return mois ? plusMois(debut, mois) : null;
}

/**
 * Ce qu'on peut offrir à un compte : les offres en vente au-dessus de celle qu'il paie (offrir ce qu'il paie
 * déjà ne lui donnerait rien), ou toutes quand son abonnement est résilié : l'offre offerte prendra la suite.
 * Premium attend son nom de domaine et ses pages.
 */
export const offresAOffrir = (a: Pick<Abonnement, 'payee' | 'statut'>): PlanPayant[] =>
  PLANS_PAYANTS.filter(p => OFFRES[p].enVente && (rang(p) > rang(a.payee) || estResilie(a.statut)));

/**
 * Ce que change une offre offerte jusqu'à `jusqu` : `maintenant` au-dessus de ce que le compte paie, `ensuite`
 * quand elle prend la suite d'un abonnement résilié (elle court encore après lui), null quand elle ne donnerait rien.
 */
export function effetOffert(a: Pick<Abonnement, 'payee' | 'statut' | 'finPeriode'>, plan: PlanPayant, jusqu: number | null): 'maintenant' | 'ensuite' | null {
  if (rang(plan) > rang(a.payee)) return 'maintenant';
  if (!estResilie(a.statut)) return null;
  return jusqu === null || a.finPeriode === null || jusqu > a.finPeriode ? 'ensuite' : null;
}

/**
 * Les pages créées avant les quatre offres gardent ce qu'elles faisaient en
 * gratuit (promis par Lilian le 20 octobre 2026) : tout, sauf la page sans mention.
 */
export const BASCULE_OFFRES = Date.UTC(2026, 9, 21);
/** Les jours de stats qu'une page d'avant les offres lisait en gratuit : elle les garde. */
export const JOURS_AVANT_OFFRES = 7;
/** Ce que ces pages ne faisaient pas en gratuit, et ne gardent donc pas : la page sans mention, et ce qui est venu après (la vitrine, le formulaire, la galerie complète, l'UTM, la redirection). */
const PAS_AVANT_OFFRES: readonly Fonction[] = ['sansMention', 'vitrine', 'formulaire', 'galerie', 'utm', 'redirection', 'fond', 'grandePhoto', 'grille', 'pays', 'cadeau', 'flux', 'api', 'domaine', 'pages'];

/**
 * L'essai (25 octobre 2026, choisi par Lilian) : chaque compte créé commence par 14 jours de Pro, sans carte ni
 * abonnement. À sa fin, la page reste en ligne en Gratuit et perd ce que Gratuit ne comprend pas, sans rien effacer.
 * Les pages créées avant `DEBUT_ESSAI` n'ont pas eu d'essai, et gardent leurs blocs sans limite, promis alors.
 */
export const ESSAI_JOURS = 14;
/** Combien de pages un compte peut avoir avec la fonction `pages` (Premium), la première comprise. */
export const MAX_PAGES = 3;
export const DEBUT_ESSAI = Date.UTC(2026, 9, 25, 20, 30);
/** L'offre d'un essai. */
export const PLAN_ESSAI: PlanPayant = 'pro';

/**
 * La carte à l'inscription (17 décembre 2026, demandé par Lilian : « on demande la carte directement […] ils ont une
 * semaine gratuite », pour écarter les comptes douteux). Un compte créé depuis `DEBUT_CARTE` n'a plus d'essai sans carte
 * ni d'offre Gratuite : il choisit une offre, laisse sa carte chez Creem, et ses `ESSAI_CARTE_JOURS` premiers jours sont
 * offerts (l'essai est porté par les produits Creem, `trial_period_days`). Tant qu'il n'a ni abonnement ni offre offerte,
 * sa page n'est pas en ligne et le back office lui demande de choisir. Les comptes d'avant gardent ce qu'ils avaient.
 */
export const DEBUT_CARTE = Date.UTC(2026, 11, 17, 13, 0);
export const ESSAI_CARTE_JOURS = 7;

/** Ce compte peut-il se servir de cette fonction ? `cree` : la création du compte (ms), pour les pages d'avant. */
export function peut(plan: Plan, f: Fonction, cree = Number.POSITIVE_INFINITY): boolean {
  if (rang(plan) >= rang(FONCTIONS[f])) return true;
  if (f === 'blocs' && cree < DEBUT_ESSAI) return true;
  return !PAS_AVANT_OFFRES.includes(f) && cree < BASCULE_OFFRES;
}

/**
 * Les jours de stats qu'un compte peut lire : ceux de son offre, au moins ceux
 * d'une page d'avant les offres quand il a le droit aux stats, aucun sinon.
 */
export const joursStats = (plan: Plan, permis: boolean) => (permis ? Math.max(OFFRES[plan].jours, JOURS_AVANT_OFFRES) : 0);

/**
 * Une offre et une période dans Creem, pour l'onglet Comptes : son prix du jour et le produit qui le vend, s'il existe.
 * Sans produit à ce prix, `prixCreem` dit celui du produit de l'offre tel que Creem le facture (un prix changé là-bas).
 */
export interface EtatOffre { plan: PlanPayant; periode: Periode; prix: number; enVente: boolean; produit: string | null; prixCreem: number | null; devise?: Devise; essai?: number | null }

/** Les statuts d'abonnement Creem qui donnent accès à l'offre payée. Un impayé la garde le temps des relances. */
export const STATUTS_PRO = ['active', 'trialing', 'scheduled_cancel', 'past_due'] as const;
/** Après la fin de la période payée, combien de jours de grâce si aucun webhook n'est venu clore l'abonnement. */
export const GRACE_JOURS = 7;

export interface Abonnement {
  /** L'offre du compte : celle de son abonnement, ou l'offre qu'on lui offre quand elle est au-dessus. */
  plan: Plan;
  /** L'offre de l'abonnement Creem seul (Gratuit sans abonnement) : celle qu'on paie, que les offres changent ou résilient. */
  payee: Plan;
  /** Le statut Creem tel que reçu (`active`, `scheduled_cancel`, `past_due`, `canceled`…), vide sans abonnement. */
  statut: string;
  /** Fin de la période payée en cours (ms), si connue. */
  finPeriode: number | null;
  /** Mensuel ou annuel, si on le sait (d'après le produit Creem). */
  periode: Periode | null;
  /** Vrai si Creem connaît ce client : le portail (carte, résiliation, factures) est ouvert. */
  portail: boolean;
  /** L'offre offerte depuis l'onglet Comptes, tant qu'elle court ; null sinon. */
  offerte: OffreOfferte | null;
  /** La fin (ms) de l'essai de Pro, tant qu'il court et qu'il donne plus que l'abonnement et l'offre offerte ; null sinon. */
  essai?: number | null;
  /** Un compte d'après `DEBUT_CARTE` sans abonnement ni offre offerte : sa page attend qu'il choisisse une offre. */
  carte?: boolean;
  /** Un compte d'après `DEBUT_CARTE` (avec le paiement branché) : il n'a pas d'offre Gratuite, ni à choisir ni pour finir. */
  sansGratuit?: boolean;
}

/** L'offre du compte sans son essai : ce qu'il paie, ou ce qu'on lui offre au-dessus. Ce qui reste à la fin de l'essai. */
export const planHorsEssai = (a: Pick<Abonnement, 'payee' | 'offerte'>): Plan => offerteAuDessus(a)?.plan ?? a.payee;

/** Les jours entiers qui restent à un essai qui finit à `fin` : 14 le jour de l'inscription, 1 le dernier jour. */
export const joursRestants = (fin: number, maintenant = Date.now()) => Math.max(1, Math.ceil((fin - maintenant) / 86_400_000));

/** L'offre offerte quand c'est elle qui donne au compte son offre (au-dessus de ce qu'il paie) ; null sinon. */
export const offerteAuDessus = (a: Pick<Abonnement, 'payee' | 'offerte'>): OffreOfferte | null =>
  (a.offerte && rang(a.offerte.plan) > rang(a.payee) ? a.offerte : null);

/**
 * L'offre de la page une fois l'abonnement arrêté à `fin` : l'offre offerte si elle court encore ce jour-là,
 * Gratuit sinon. Ce que la résiliation dit de la suite, dans les offres comme dans Comptes.
 */
export const apresAbonnement = (a: Pick<Abonnement, 'offerte'>, fin: number | null): Plan =>
  (a.offerte && (a.offerte.jusqu === null || (fin !== null && a.offerte.jusqu > fin)) ? a.offerte.plan : 'gratuit');

/** L'offre de la page une fois l'offre offerte finie : celle qu'elle paie encore ce jour-là, Gratuit sinon. */
export function apresOffre(a: Pick<Abonnement, 'payee' | 'statut' | 'finPeriode' | 'offerte'>): Plan {
  const fin = a.offerte?.jusqu;
  if (a.payee === 'gratuit' || !fin) return a.payee;
  return estResilie(a.statut) && a.finPeriode !== null && a.finPeriode <= fin ? 'gratuit' : a.payee;
}

/**
 * Résilié mais payé jusqu'à la fin de la période : `scheduled_cancel`, ou
 * `canceled` tel que Creem le note quand on résilie depuis son portail.
 */
export const estResilie = (statut: string) => statut === 'scheduled_cancel' || statut === 'canceled';

/** L'abonnement donne-t-il encore accès à son offre, d'après ce que Creem a dit et la date ? Un abonnement résilié s'éteint de lui-même après sa période. */
export function estPaye(a: { statut: string; finPeriode: number | null }, maintenant = Date.now()): boolean {
  // Résilié depuis le portail : l'offre tient jusqu'à la fin payée, sans grâce, et seulement si on la connaît.
  if (a.statut === 'canceled') return !!a.finPeriode && maintenant <= a.finPeriode;
  if (!(STATUTS_PRO as readonly string[]).includes(a.statut)) return false;
  // Une résiliation s'arrête à la fin de la période ; un renouvellement dont on n'a pas eu de nouvelles garde quelques jours de grâce.
  const grace = a.statut === 'scheduled_cancel' ? 0 : GRACE_JOURS * 86_400_000;
  if (a.finPeriode && maintenant > a.finPeriode + grace) return false;
  return true;
}

/**
 * Ce que Réglages montre de l'abonnement, d'un coup d'œil : « Gérer mon abonnement » tant qu'une offre payée
 * court (la changer, la résilier, la carte), et « Mes factures » pour tout compte que Creem connaît, qu'il soit
 * abonné, résilié ou ancien abonné : ses factures restent chez Creem. Une offre offerte ne se gère pas : elle
 * ne se paie pas.
 */
export const accesAbonnement = (a: Pick<Abonnement, 'payee' | 'portail'>) => ({ gerer: a.payee !== 'gratuit', factures: a.portail });
