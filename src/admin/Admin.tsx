import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Api, Bloc, EtatAdmin, IntegrationListe, PagePublique, Reglages, TypeBloc, TypeVitrine } from '../lib/types.ts';
import { BLOCS_GRATUITS, TYPES_PRINCIPAL, adressePartage, nouveauBloc, urlPage } from '../lib/types.ts';
import { composerMoment } from '../lib/moments.ts';
import type { TypeAdresse } from '../lib/detection.ts';
import { EN_FAIRE, typeDe } from '../lib/catalogue.ts';
import { adresseSaisie } from '../lib/valider.ts';
import type { BlocCommence } from '../lib/editionBloc.ts';
import { cleBlocCommence, placerBloc, relireBlocCommence } from '../lib/editionBloc.ts';
import { useVisite } from './ApercuVisiteur.tsx';
import { PageLiens } from '../components/PageLiens.tsx';
import { SourceFlux } from '../components/BlocsPlus.tsx';
import { ApercuOnglet, MaPage, nomBloc } from './MaPage.tsx';
import type { Tiroir } from './OngletApparence.tsx';
import { EditeurBloc } from './EditeurBloc.tsx';
import { RegleAOuvrir } from './ReglesBloc.tsx';
import type { OptionsEnregistrement } from './EditeurBloc.tsx';
import { OngletStats } from './OngletStats.tsx';
import { MaListe } from './MaListe.tsx';
import { FenetreListe, ListeBranchee, OngletIntegrations } from './OngletIntegrations.tsx';
import { OngletReglages, resumeRedirection } from './OngletReglages.tsx';
import type { SousReglage } from './OngletReglages.tsx';
import { ICONES } from '../lib/icones.ts';
import { Palette, usePaletteRaccourci, useToucheK } from './Palette.tsx';
import type { Commande } from './Palette.tsx';
import { DeviseSite, LangueSite, choix, useL } from '../accueil/langue.ts';
import type { Choix } from '../accueil/langue.ts';
import { redirectionActive } from '../lib/sorties.ts';
import { OngletComptes } from './OngletComptes.tsx';
import { AccepterCgu } from './AccepterCgu.tsx';
import { PremiersPas, premiersPasFaits } from './PremiersPas.tsx';
import { pageNeuve } from '../lib/demarrage.ts';
import { sansSchema } from '../lib/types.ts';
import { Icone } from '../components/Icone.tsx';
import { BoutonCopier, COULEUR_NAVIGATEUR, EmplacementEntete, Menu, PoserFil, classeBouton, copierTexte, useGrandEcran, vibrer } from './ui.tsx';
import type { Fil } from './ui.tsx';
import { Marque } from './Marque.tsx';
import { useCouche } from './couches.ts';
import { AnneauDemarrage, noterPartage, useDemarrage } from './BienDemarrer.tsx';
import { AppelEssai, AppelOffre, FournisseurOffre } from './offre.tsx';
import { FenetreOffres, RetourPaiement } from './Offres.tsx';
import { CarteInscription } from './CarteInscription.tsx';
import { nomApres } from './Facturation.tsx';
import type { Fonction, PlanPayant } from '../lib/abonnement.ts';
import { FONCTIONS, OFFRES, joursStats, nomOffre as nomOffreDe, offreSuivante, peut } from '../lib/abonnement.ts';
import type { Droits } from '../lib/droits.ts';
import { REFUS_PROGRAMMATION, avecEssai, enEssai, horsLimite, nouvellesDates, sansEssai, selonDroits } from '../lib/droits.ts';
import type { Achat, EtapeRetour, SuiteAchat } from '../lib/achat.ts';
import { CLE_ACHAT, achatDeRetour, delaiAvantEssai, etapeRetour } from '../lib/achat.ts';
import type { PeriodeStats } from '../lib/periode.ts';

/*
 * Le back office. Tout s'enregistre tout seul : un bloc une fraction de
 * seconde après la dernière frappe dans sa rangée dépliée (au bureau) ou quand
 * on valide sa feuille (au téléphone), l'ordre dès qu'on lâche, l'apparence et
 * les réglages une fraction de seconde après la dernière frappe. La page
 * qu'on modifie est la vraie page, rendue avec l'état en cours.
 */

type Onglet = 'page' | 'stats' | 'integrations' | 'reglages' | 'comptes';
type Sauvegarde = 'ok' | 'encours' | 'erreur';

// Les mêmes pictos pleins que partout ailleurs dans le back office. Comptes, l'outil de Lilian, vient en dernier, à part.
const ONGLETS = (l: Choix): { id: Onglet; nom: string; icone: string }[] => [
  { id: 'page', nom: l('Ma page', 'My page'), icone: 'nav-page' },
  { id: 'stats', nom: l('Stats', 'Analytics'), icone: 'nav-stats' },
  { id: 'integrations', nom: l('Intégrations', 'Integrations'), icone: 'nav-integrations' },
  { id: 'reglages', nom: l('Réglages', 'Settings'), icone: 'nav-reglages' },
  // Comptes reste en français : seul le compte principal, celui de Lilian, le voit.
  { id: 'comptes', nom: 'Comptes', icone: 'nav-comptes' },
];

/** La barre du bas : une colonne par onglet (cinq avec Comptes, l'outil de Lilian ; sous 360 px, leurs noms un peu plus petits pour qu'« Intégrations » tienne). */
const COLONNES: Record<number, string> = { 4: 'grid-cols-4', 5: 'grid-cols-5' };

const nouvelId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** Les fonctions qui se règlent dans un bloc (ses dates, son créneau, son drop). */
const FONCTIONS_DE_BLOC: Fonction[] = ['programmation', 'heure', 'drops', 'vitrine'];
/** Après l'achat de la vitrine, le geste qui pose le bloc qu'on voulait, ou ramène à celui d'où l'on venait. */
const AJOUTER = (l: Choix): Record<TypeVitrine, string> => ({ reservation: l('Ajouter ta prise de rendez-vous', 'Add your booking'), soutien: l('Ajouter ton bouton «\u202fMe soutenir\u202f»', 'Add your “Support me” button'), produit: l('Ajouter ton produit', 'Add your product') });
const RETROUVER = (l: Choix): Partial<Record<TypeBloc, string>> => ({ reservation: l('Retrouver ta prise de rendez-vous', 'Back to your booking'), soutien: l('Retrouver ton bouton «\u202fMe soutenir\u202f»', 'Back to your “Support me” button'), produit: l('Retrouver ton produit', 'Back to your product') });
/** Le bloc que touche le geste d'après l'achat, pour qu'on le reconnaisse : son texte, puis son adresse, l'un et l'autre raccourcis. */
function nommerBloc({ titre, url }: Pick<Bloc, 'titre' | 'url'>): string {
  const court = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
  const t = court(titre.trim().replace(/\s+/g, ' '), 40);
  const a = court(adresseSaisie(url) ? sansSchema(adresseSaisie(url)).replace(/\/$/, '') : '', 42);
  return [t && `«\u202f${t}\u202f»`, a].filter(Boolean).join(', ');
}

/**
 * Le retour de Creem, lu une fois : l'adresse (`?paiement=pro`) et la note posée avant de partir. L'adresse
 * redevient propre et la note s'efface, pour qu'un rechargement ne rejoue rien. Ce retour n'accorde rien.
 */
function lireRetour(): Achat | null {
  const recherche = location.search;
  if (!new URLSearchParams(recherche).has('paiement')) return null;
  let note: unknown = null;
  try { note = JSON.parse(sessionStorage.getItem(CLE_ACHAT) ?? 'null'); sessionStorage.removeItem(CLE_ACHAT); } catch { /* onglet privé : le retour dira seulement l'offre */ }
  history.replaceState(null, '', location.pathname + location.hash);
  return achatDeRetour(recherche, note);
}

export function Admin({ api, initial, demo = false }: { api: Api; initial: EtatAdmin; demo?: boolean }) {
  const [blocs, setBlocs] = useState(initial.blocs);
  const [reglages, setReglages] = useState(initial.reglages);
  // Le back office parle la langue du compte, la même que sa page (8 novembre 2026).
  const l = choix(reglages.langue);
  // La langue change dans Réglages : le document la suit sans attendre un rechargement.
  useEffect(() => { document.documentElement.lang = reglages.langue; }, [reglages.langue]);
  const [clics] = useState(initial.clics);
  const [onglet, setOnglet] = useState<Onglet>('page');
  // Après avoir modifié un lien depuis ses stats, on retrouve la même période.
  const [periodeStats, setPeriodeStats] = useState<PeriodeStats>(30);
  // Les offres, par-dessus l'écran en cours : `pour`, la fonction réservée d'où l'on vient ; `vers`, l'offre à mettre en avant sans fonction ;
  // `suite`, ce à quoi l'on revient après l'achat (le bloc d'où l'on vient, le bloc de la vitrine qu'on voulait) ; `resilier`, ouvertes
  // droit sur « Repasser en Gratuit ».
  const [offres, setOffres] = useState<{ pour?: Fonction; vers?: PlanPayant; suite?: SuiteAchat; resilier?: boolean } | null>(null);
  // Au retour de Creem : ce qu'on vient de prendre, et où en est l'offre (voir `lib/achat.ts`).
  const [retour, setRetour] = useState<{ achat: Achat; etape: EtapeRetour } | null>(null);
  // « Essayer tes couleurs » : Ma page ouvre le design sur ses couleurs.
  const [demandeDesign, setDemandeDesign] = useState<Tiroir | null>(null);
  // « Programmer ce bloc », au retour de Creem : le bloc s'ouvre sur la règle que l'offre vient de débloquer.
  const [regleOuverte, setRegleOuverte] = useState<{ bloc: string; regle: 'moment' | 'acces' } | null>(null);
  // `choisi` : un bloc neuf pris dans la liste avec une adresse déjà tapée, qui reste ce qu'on a choisi. `repris` : un bloc neuf
  // rouvert avec ce qui y était tapé, déjà commencé (voir `EditeurBloc`). `enFaire` : au retour d'un achat, le bloc de la vitrine
  // que le lien ouvert devient.
  const [edition, setEdition] = useState<{ bloc: Bloc; nouveau: boolean; enBas?: boolean; choisi?: boolean; repris?: boolean; enFaire?: TypeAdresse } | null>(null);
  // Un bloc ouvert depuis Intégrations (« Produit », « Liste e-mail »…) : refermé, par sa croix, Annuler, Enregistrer ou le retour
  // du téléphone, on revient à Intégrations, sur la sous-page d'où l'on venait (22 octobre 2026, Lilian : la croix ramenait à Ma page).
  // Revenu d'un bloc de « Sur ta page », le focus reprend sa ligne (`raccourci`).
  const depuisIntegrations = useRef<{ bloc: string; outil: string | null; type: TypeBloc } | null>(null);
  const [sousIntegration, setSousIntegration] = useState<string | null>(null);
  const [raccourci, setRaccourci] = useState<TypeBloc | null>(null);
  // Où partent les inscrits (`undefined` tant que ce n'est pas lu), et la feuille du parcours pour brancher sa newsletter.
  const [integration, setIntegration] = useState<IntegrationListe | null | undefined>(undefined);
  const [fenetreListe, setFenetreListe] = useState(false);
  useEffect(() => {
    const d = depuisIntegrations.current;
    if (!d || edition?.bloc.id === d.bloc) return;
    depuisIntegrations.current = null;
    if (edition || onglet !== 'page') return;
    setSousIntegration(d.outil);
    if (!d.outil) setRaccourci(d.type);
    setOnglet('integrations');
    scrollTo({ top: 0 });
  }, [edition, onglet]);
  // Une seule fois : le bloc refermé (ou un autre ouvert), sa règle ne s'ouvre plus d'elle-même.
  useEffect(() => { if (regleOuverte && edition?.bloc.id !== regleOuverte.bloc) setRegleOuverte(null); }, [edition, regleOuverte]);
  // Le bloc tel qu'il se tape dans l'éditeur : la page le redessine à chaque frappe, avant même qu'il soit écrit.
  const [brouillon, setBrouillon] = useState<Bloc | null>(null);
  // Un bloc neuf commencé se garde sur l'appareil à chaque frappe, et s'efface quand il est ajouté, annulé, rendu à la liste
  // par sa flèche ou laissé vide : une page rechargée ou refermée le retrouve (23 octobre 2026, voir la reprise plus bas).
  const cleCommence = cleBlocCommence(initial.compte.pseudo);
  const avaitNeuf = useRef(false);
  useEffect(() => {
    const neuf = edition?.nouveau ? edition : null;
    if (!neuf && !avaitNeuf.current) return;
    avaitNeuf.current = !!neuf;
    const tape = neuf && brouillon?.id === neuf.bloc.id ? brouillon : null;
    try {
      if (neuf && tape) localStorage.setItem(cleCommence, JSON.stringify({ bloc: tape, enBas: !!neuf.enBas, choisi: !!neuf.choisi, quand: Date.now() } satisfies BlocCommence));
      else localStorage.removeItem(cleCommence);
    } catch { /* stockage refusé : rien ne se garde */ }
  }, [edition, brouillon, cleCommence]);
  // Ce que l'éditeur ouvert fait avant qu'on passe à autre chose : écrire ce qui est valable, ou retenir (voir `EditeurBloc`).
  const garde = useRef<(() => boolean) | null>(null);
  // La forme suit la largeur : au bureau, les réglages d'un bloc se déplient dans sa rangée, à gauche de la page.
  const grand = useGrandEcran();
  const [sauvegarde, setSauvegarde] = useState<Sauvegarde>('ok');
  const [toast, setToast] = useState<{ texte: string; annuler?: () => void; action?: string; genre?: 'ok' | 'info'; long?: boolean } | null>(null);
  // Le doigt ou le focus sur le message le garde affiché : « Annuler » ne file pas pendant qu'on le vise.
  const [toastTenu, setToastTenu] = useState(false);
  const [apercu, setApercu] = useState(false);
  // Le retour du téléphone ferme l'aperçu plein écran, comme son bouton.
  useCouche(apercu, () => { setApercu(false); return true; });
  // Au téléphone, la flèche d'un bloc neuf ramène au choix du bloc : Ma page rouvre sa liste (en bas si le bloc venait du bas),
  // avec ce qui était tapé (`brouillon`).
  const [demandeAjout, setDemandeAjout] = useState<{ enBas: boolean; brouillon?: Bloc } | null>(null);
  // La barre latérale et la palette ouvrent droit une sous-page de Réglages ; Réglages dit en retour ce qui est ouvert.
  const [demandeReglage, setDemandeReglage] = useState<SousReglage | 'aucune' | null>(null);
  const [sousReglage, setSousReglage] = useState<SousReglage | null>(null);
  const [demandeBloc, setDemandeBloc] = useState<string | null>(null);
  const [planOuvert, setPlanOuvert] = useState(true);
  const [palette, setPalette] = useState(false);
  // L'endroit de l'en-tête du bureau où l'onglet ouvert pose son geste (voir `ActionEntete`).
  const [emplacement, setEmplacement] = useState<HTMLDivElement | null>(null);
  // Une sous-page ouverte (Réglages, puis Les offres) : l'en-tête montre son fil, qui ramène en arrière (voir `SousPage`).
  const [fil, setFil] = useState<Fil | null>(null);
  // En entrant dans une sous-page, le focus va au retour visible (celui de l'en-tête au bureau, du titre au téléphone).
  const dansSousPage = !!fil;
  useEffect(() => {
    if (!dansSousPage) return;
    [...document.querySelectorAll<HTMLElement>('.adm-fil-retour')].find(b => b.offsetParent)?.focus({ preventScroll: true });
  }, [dansSousPage]);
  // « Bien démarrer » au téléphone : l'anneau de l'en-tête ouvre sa liste dans une feuille.
  const [demarrageOuvert, setDemarrageOuvert] = useState(false);
  const [cguAJour, setCguAJour] = useState(initial.cguAJour);
  const [abonnement, setAbonnement] = useState(initial.abonnement);
  const devise = initial.devise ?? 'EUR';
  const [droits, setDroits] = useState(initial.droits);
  // Lu une fois, avec l'offre de la liste : la liste e-mail ouverte dit où partent ses inscrits.
  useEffect(() => {
    if (!droits.listeEmail) { setIntegration(undefined); return; }
    api.liste().then(l => setIntegration(l.integration)).catch(() => {});
  }, [droits.listeEmail, api]);
  // Un compte neuf arrive sur ses premiers pas, une seule fois, et seulement tant que sa page est vide.
  const [premiersPas, setPremiersPas] = useState(() => !initial.compte.principal && pageNeuve(initial.reglages, initial.blocs));
  // Remis à plus tard sur cet appareil : lu après l'hydratation, le serveur n'en sait rien.
  useEffect(() => { if (premiersPasFaits()) setPremiersPas(false); }, []);
  const enCours = useRef(0);
  // La liste à jour entre deux rendus : deux gestes dans le même instant (écrire le bloc ouvert, puis en ouvrir un autre) partent de la même.
  const blocsRef = useRef(blocs);
  blocsRef.current = blocs;
  const poserListe = (liste: Bloc[]) => { blocsRef.current = liste; setBlocs(liste); };
  /** Un ordre de blocs appliqué à la liste d'aujourd'hui : un bloc modifié entre-temps garde sa dernière version. */
  const selonOrdre = (ids: string[]) => {
    const l = blocsRef.current;
    return [...l.filter(b => !ids.includes(b.id)), ...ids.map(id => l.find(b => b.id === id)).filter((b): b is Bloc => !!b)];
  };
  // Ses autres pages (Premium), dans le menu du compte : un toucher y passe, le back office se recharge sur elle.
  const autresPages = (api.pages ? initial.pages ?? [] : []).filter(p => !p.courante).map(p => ({
    nom: p.pseudo, icone: 'ui-fleche', action: () => { void api.pages!.changer(p.id).then(r => { if (r.ok) location.assign(location.pathname); }, () => {}); },
  }));
  // Son propre nom de domaine, quand il répond : relié ou retiré dans Réglages, l'adresse de la page change partout à l'écran.
  const [domainePerso, setDomainePerso] = useState(initial.compte.domaine ?? '');
  const compte = useMemo(() => ({ ...initial.compte, plan: abonnement.plan, domaine: domainePerso || undefined }), [initial.compte, abonnement.plan, domainePerso]);
  // L'onglet Comptes n'existe que pour Lilian.
  const onglets = ONGLETS(l).filter(o => o.id !== 'comptes' || api.comptes);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Chaque écriture passe ici : l'indicateur suit les requêtes en vol. */
  const ecrire = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    enCours.current++;
    setSauvegarde('encours');
    try {
      const r = await action();
      if (--enCours.current === 0) setSauvegarde('ok');
      return r;
    } catch (error) {
      enCours.current--;
      setSauvegarde('erreur');
      // Un échec se rejoue d'un toucher : la même écriture repart. Un refus de l'offre, lui, se dit tel quel, avec le chemin vers les offres,
      // et la page revient à ce que le serveur a gardé (une copie ou un retour en arrière refusés ne restent pas affichés).
      const message = (error as Error).message ?? '';
      // La feuille ouverte sur un bloc que le serveur n'a pas gardé se ferme avec lui.
      if (message === REFUS_PROGRAMMATION) api.charger().then(e => { setBlocs(e.blocs); setDroits(e.droits); setAbonnement(e.abonnement); setEdition(ed => (ed && !ed.nouveau && !e.blocs.some(b => b.id === ed.bloc.id) ? null : ed)); if (enCours.current === 0) setSauvegarde('ok'); }).catch(() => {});
      setToast(message.includes('Session')
        ? { texte: l('Ta session a expiré. Recharge la page pour te reconnecter.', 'Your session has expired. Reload the page to sign in again.') }
        : message === REFUS_PROGRAMMATION
          ? refusProgrammation()
          : { texte: l('Pas enregistré. Vérifie ta connexion.', 'Not saved. Check your connection.'), action: l('Réessayer', 'Retry'), annuler: () => { setToast(null); void ecrireRef.current(action); } });
      return undefined;
    }
  }, [api]);

  const ecrireRef = useRef(ecrire);
  ecrireRef.current = ecrire;
  // Le compte peut-il prendre une offre : le paiement est branché, et ce n'est pas le compte principal, qui a tout.
  const peutAcheter = initial.paiement && !initial.compte.principal;
  // Arrivé sans offre (la carte à l'inscription) : l'écran du choix tient jusqu'à ce que le retour de Creem soit lu.
  const porteCarte = useRef(!!initial.abonnement.carte);
  const ouvrirOffres = (pour?: Fonction, vers?: PlanPayant, suite?: SuiteAchat) => setOffres({ pour, vers, suite });
  // L'offre du dessus, en une ligne : rien pour le compte principal, ni au-dessus de Pro, ni pendant une résiliation ou un impayé,
  // ni juste après un achat (24 octobre 2026) : on vient de prendre Starter, Pro ne se propose pas aussitôt.
  const [vientDAcheter, setVientDAcheter] = useState(false);
  const suivante = peutAcheter && !vientDAcheter ? offreSuivante(abonnement, droits, initial.enVente) : null;
  // Pendant l'essai de Pro, ses jours qui restent prennent la place de l'offre du dessus : les offres s'ouvrent sur Starter.
  const essai = peutAcheter && !vientDAcheter ? abonnement.essai ?? null : null;
  const appel = (className = '') => (essai
    ? <AppelEssai fin={essai} className={className} onClick={() => ouvrirOffres()} />
    : suivante && <AppelOffre suivante={suivante} className={className} onClick={() => ouvrirOffres(suivante.fonction, suivante.fonction ? undefined : suivante.plan)} />);
  /** Repasser en Gratuit : Creem résilie pour la fin de la période payée, l'abonnement relu le dit aussitôt (avec l'année : un annuel finit l'an prochain). */
  async function resilier() {
    const a = await api.resilierAbonnement();
    setAbonnement(a);
    const nom = nomOffreDe(abonnement.payee, l('fr', 'en'));
    const apres = nomApres(a, a.finPeriode, l('fr', 'en'));
    const date = a.finPeriode ? new Date(a.finPeriode).toLocaleDateString(l('fr-FR', 'en-US'), { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    setToast({ texte: a.finPeriode ? l(`C’est noté : ${nom} jusqu’au ${date}, puis ${apres}`, `Noted: ${nom} until ${date}, then ${apres}`) : l(`C’est noté : ${nom} jusqu’à la fin de la période payée, puis ${apres}`, `Noted: ${nom} until the end of the paid period, then ${apres}`), long: true });
  }
  // Le chemin vers les offres, pour un refus du serveur (absent quand le compte ne peut pas s'abonner) : elles s'ouvrent par-dessus.
  const versOffres = useRef<(() => void) | undefined>(undefined);
  versOffres.current = peutAcheter ? () => ouvrirOffres('programmation') : undefined;
  const refusProgrammation = () => ({ texte: REFUS_PROGRAMMATION, long: true, ...(versOffres.current ? { action: l('Voir les offres', 'See plans'), annuler: () => { setToast(null); versOffres.current?.(); } } : {}) });
  // Un nouveau message part à son heure : la tenue du précédent ne le retient pas (Annuler, mis au point par le code, disparaît
  // avec le toast sans qu'on le quitte). Déclaré avant l'effet qui met « Annuler » au point : celui-ci a le dernier mot.
  useEffect(() => { setToastTenu(false); }, [toast]);
  // Après un retrait, le bloc qui avait le focus n'existe plus : le focus va à « Annuler » plutôt qu'au vide.
  const actionToast = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (toast?.annuler && (document.activeElement === document.body || !document.activeElement)) actionToast.current?.focus({ preventScroll: true }); }, [toast]);
  // L'aperçu plein écran se comporte en fenêtre : Échap le ferme, le focus va au bouton puis revient.
  const fermerApercu = useRef<HTMLButtonElement>(null);
  const fenetreApercu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!apercu) return;
    const avant = document.activeElement as HTMLElement | null;
    const corps = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    fermerApercu.current?.focus({ preventScroll: true });
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return setApercu(false);
      if (e.key !== 'Tab' || !fenetreApercu.current) return;
      // Tab tourne dans la fenêtre : rien derrière l'aperçu ne prend le focus.
      const f = [...fenetreApercu.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, textarea, select, [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const [premier, dernier] = [f[0], f[f.length - 1]];
      const dedans = fenetreApercu.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === premier || !dedans)) { e.preventDefault(); dernier.focus(); }
      else if (!e.shiftKey && (document.activeElement === dernier || !dedans)) { e.preventDefault(); premier.focus(); }
    };
    document.addEventListener('keydown', touche);
    return () => { document.removeEventListener('keydown', touche); document.body.style.overflow = corps; avant?.focus({ preventScroll: true }); };
  }, [apercu]);
  /*
   * Un message s'en va seul : 4 secondes, 8 pour une phrase longue ; le doigt, la souris ou le focus dessus le retiennent.
   * Celui qui offre un geste (Annuler, Afficher, Réessayer) reste jusqu'au geste suivant, fait ailleurs (24 octobre 2026) :
   * le temps de le lire et de l'atteindre, au doigt comme au clavier, sans compte à rebours. Les offres ouvertes par-dessus
   * le font attendre : il n'y est pas montré.
   */
  const fenetreOuverte = !!offres || !!retour;
  useEffect(() => {
    if (!toast || fenetreOuverte) return;
    if (!toast.annuler) {
      if (toastTenu) return;
      const t = setTimeout(() => setToast(null), toast.long ? 8000 : 4000);
      return () => clearTimeout(t);
    }
    const pose = Date.now();
    const geste = (e: Event) => {
      // Ni le geste qui vient de poser le message, ni un geste sur lui, ni le seul passage du focus (Tab, Maj) ne le retirent.
      if (Date.now() - pose < 400 || (e.target as Element | null)?.closest?.('.adm-toast')) return;
      if (e instanceof KeyboardEvent && ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
      setToast(null);
    };
    document.addEventListener('pointerdown', geste, true);
    document.addEventListener('keydown', geste, true);
    return () => { document.removeEventListener('pointerdown', geste, true); document.removeEventListener('keydown', geste, true); };
  }, [toast, toastTenu, fenetreOuverte]);
  /** Quand rien n'a pris la main, elle revient au contenu de l'onglet, jamais au début du document. */
  function rendreLaMain() {
    const ici = document.activeElement;
    const main = document.getElementById('contenu-admin');
    if ((ici && ici !== document.body) || !main) return;
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  }
  /** Le geste du message part avec lui, et la main revient au contenu. */
  function agirToast(action: () => void) {
    action();
    requestAnimationFrame(rendreLaMain);
  }
  useEffect(() => () => clearTimeout(minuteur.current), []);

  /*
   * Au retour de Creem (ou d'un changement d'offre) : l'offre n'arrive qu'avec le webhook signé, que le serveur écrit,
   * quelques secondes plus tard. On relit l'abonnement jusqu'à la voir, sans jamais l'accorder ici : « On active ton
   * offre… », puis « C'est fait ». Fermée avant, la fenêtre laisse la relecture finir et un message le dira.
   */
  const retourLu = useRef<Achat | null | undefined>(undefined);
  const retourFerme = useRef(false);
  // La fenêtre du retour refermée (ouverte au chargement, elle n'a pas d'ouvreur où rendre le focus) : la main revient au
  // contenu, après la feuille que son geste a pu ouvrir, qui la garde (le bloc à rouvrir, le Design).
  const mainApresRetour = useRef(false);
  useEffect(() => {
    if (retour || !mainApresRetour.current) return;
    mainApresRetour.current = false;
    rendreLaMain();
  });
  useEffect(() => {
    // Lu une seule fois, même si l'effet est rejoué (mode strict) : l'adresse est déjà nettoyée au deuxième passage.
    if (retourLu.current === undefined) retourLu.current = lireRetour();
    const achat = retourLu.current;
    if (!achat) return;
    setVientDAcheter(true);
    let essais = 0;
    let fini = false;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const dire = (etape: EtapeRetour) => { if (!retourFerme.current) setRetour({ achat, etape }); };
    if (etapeRetour(achat, initial.abonnement, 0) === 'fait') { dire('fait'); return; }
    dire('activation');
    const relire = () => {
      const delai = delaiAvantEssai(essais);
      if (delai === null) return;
      minuterie = setTimeout(async () => {
        essais++;
        try {
          const e = await api.charger();
          if (fini) return;
          const etape = etapeRetour(achat, e.abonnement, essais);
          if (etape === 'fait' || delaiAvantEssai(essais) === null) { setAbonnement(e.abonnement); setDroits(e.droits); }
          if (etape === 'fait') {
            if (retourFerme.current) setToast({ texte: l(`C’est fait, tu es en ${OFFRES[achat.plan].nom}`, `Done, you’re on ${OFFRES[achat.plan].nom}`) });
            dire('fait');
            return;
          }
          dire(etape);
        } catch { if (fini) return; }
        relire();
      }, delai);
    };
    relire();
    return () => { fini = true; clearTimeout(minuterie); };
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un bloc neuf laissé en route (la page rechargée, l'onglet refermé) se rouvre une fois, tel qu'on l'avait laissé, sur
  // Ma page : pas pendant les premiers pas, les CGU à accepter ou un retour de Creem. Déjà ajouté ou trop vieux, il s'efface.
  const reprise = useRef(false);
  useEffect(() => {
    if (reprise.current || premiersPas || !cguAJour) return;
    reprise.current = true;
    if (retourLu.current) return;
    let texte: string | null = null;
    try { texte = localStorage.getItem(cleCommence); } catch { return; }
    const d = relireBlocCommence(texte, blocsRef.current.map(b => b.id));
    if (!d) {
      if (texte) try { localStorage.removeItem(cleCommence); } catch { /* stockage refusé */ }
      return;
    }
    if (edition || onglet !== 'page') return;
    ajouterBloc(d.bloc, d.enBas, d.choisi, true);
    setToast({ texte: l('Repris là où tu l’avais laissé', 'Picked up where you left off'), genre: 'info' });
  }, [premiersPas, cguAJour]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Avant un autre geste : ce que l'éditeur ouvert a de valable s'écrit ; un champ faux le retient (faux). */
  const libererEdition = () => !garde.current || garde.current();
  /** Ferme l'éditeur ouvert, après avoir écrit ce qui est valable. */
  function fermerEdition() {
    if (!edition) return true;
    if (!libererEdition()) return false;
    setEdition(null);
    return true;
  }
  function choisirOnglet(o: Onglet) {
    if (!fermerEdition()) return false;
    setOnglet(o);
    scrollTo({ top: 0 });
    return true;
  }
  function allerAuBloc(id: string) {
    if (onglet === 'page' || choisirOnglet('page')) setDemandeBloc(id);
  }
  function naviguer(o: Onglet) {
    if (o !== onglet) { vibrer(5); choisirOnglet(o); return; }
    if (o === 'reglages' && sousReglage) { setDemandeReglage('aucune'); return; }
    if (fil) { fil.retour(); return; }
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  /** Une sous-page de Réglages, d'où qu'on vienne. */
  function versReglage(quoi: SousReglage) {
    if (onglet !== 'reglages' && !choisirOnglet('reglages')) return;
    setDemandeReglage(quoi);
  }
  usePaletteRaccourci(() => setPalette(true));
  const toucheK = useToucheK();
  // Le retour du téléphone, depuis Stats, Intégrations, Réglages ou Comptes, ramène à Ma page au lieu de quitter le back office.
  useCouche(onglet !== 'page', () => choisirOnglet('page'));

  /** Avant de partir chez Creem : les réglages qui attendaient leur envoi partent, le bloc ouvert s'écrit, et on attend que tout soit gardé (4 secondes au plus). */
  async function avantDePartir() {
    if (reglagesEnAttente.current) {
      clearTimeout(minuteur.current);
      const r = reglagesEnAttente.current;
      reglagesEnAttente.current = null;
      void ecrire(() => api.enregistrerReglages(r));
    }
    libererEdition();
    for (let i = 0; i < 40 && enCours.current > 0; i++) await new Promise(r => setTimeout(r, 100));
  }

  /** La page telle qu'elle sera avec une offre, pour le récapitulatif : ce que l'offre ouvre s'y montre, sans la mention dès Starter. */
  function apercuAvec(plan: PlanPayant): PagePublique {
    const d = Object.fromEntries((Object.keys(FONCTIONS) as Fonction[]).map(f => [f, droits[f] || peut(plan, f)])) as Droits;
    const permis = selonDroits(reglages, blocs.filter(b => !TYPES_PRINCIPAL.includes(b.type)), d);
    const maintenant = Date.now();
    return { reglages: permis.reglages, blocs: composerMoment(permis.blocs, maintenant), compte: { ...compte, plan }, maintenant };
  }

  /**
   * Après « C'est fait » : le geste qui mène à ce qu'on était venu chercher, et le bloc qu'il touche, nommé (`detail`) pour
   * qu'on le reconnaisse. Un bloc parti masqué avant d'être ajouté (`neuf`) se rouvre à ajouter, tel qu'on l'avait laissé ;
   * venu d'Intégrations (`integrations`), le bloc refermé y ramène.
   */
  function actionApres({ pour, bloc, type, url, neuf, integrations }: Achat): { texte: string; detail?: string; faire: () => void } | undefined {
    const depuis = (b: Bloc) => { if (integrations) depuisIntegrations.current = { bloc: b.id, outil: null, type: b.type }; };
    const poser = (b: Bloc, choisi = false) => { if (!choisirOnglet('page')) return; depuis(b); ajouterBloc(b, false, choisi); };
    const rouvrir = (b: Bloc, enFaire?: TypeAdresse) => {
      if (!choisirOnglet('page')) return;
      depuis(b);
      if (!neuf || b.public) return ouvrirBloc(b, enFaire);
      if (libererEdition()) setEdition({ bloc: { ...b, public: true }, nouveau: true, repris: true, ...(enFaire ? { enFaire } : {}) });
    };
    if (pour === 'couleurs') return { texte: l('Essayer tes couleurs', 'Try your colors'), faire: () => { choisirOnglet('page'); setDemandeDesign('couleurs'); } };
    if (pour === 'stats') return { texte: l('Voir tes stats', 'See your analytics'), faire: () => choisirOnglet('stats') };
    if (pour === 'avis') return { texte: l('Ajouter un avis', 'Add a review'), faire: () => poser(nouveauBloc('preuve', nouvelId())) };
    if (pour === 'listeEmail') return { texte: l('Ajouter ta liste e-mail', 'Add your email list'), faire: () => poser(nouveauBloc('inscription', nouvelId())) };
    /*
     * La vitrine (24 octobre 2026) : on revient à ce qu'on voulait en faire. Le lien d'où l'on était parti prend le bloc que son
     * adresse appelle, du même geste que dans le bloc (« En faire une prise de rendez-vous ») ; un lien partenaire, son code
     * promo ; un bloc de la vitrine choisi dans Ajouter ou Intégrations se pose, avec l'adresse collée. Sans rien de tout cela,
     * Intégrations, sur la ligne de la vitrine : le choix des blocs ne la montre plus, elle vient des adresses.
     */
    if (pour === 'vitrine') {
      const b = bloc ? blocs.find(x => x.id === bloc) : undefined;
      if (b && b.type === 'lien' && !b.partenariat && type && adresseSaisie(b.url)) return { texte: EN_FAIRE[type], detail: `${l('Ton lien', 'Your link')} ${nommerBloc(b)}`, faire: () => rouvrir(b, type) };
      if (b?.partenariat) return { texte: l('Ajouter ton code promo', 'Add your promo code'), detail: `${l('Ton lien', 'Your link')} ${nommerBloc(b)}`, faire: () => rouvrir(b) };
      if (b) return { texte: RETROUVER(l)[b.type] ?? l('Retrouver ton bloc', 'Back to your block'), detail: nommerBloc(b), faire: () => rouvrir(b) };
      if (type) {
        const neufAvecAdresse = { ...nouveauBloc(type, nouvelId()), ...(url ? { url } : {}) };
        return { texte: AJOUTER(l)[type], ...(url ? { detail: `${l('Avec', 'With')} ${nommerBloc({ titre: '', url })}` } : {}), faire: () => poser(neufAvecAdresse, !!url) };
      }
      return { texte: l('Remplir ta vitrine', 'Fill your storefront'), faire: () => { if (choisirOnglet('integrations')) setRaccourci('reservation'); } };
    }
    // Une règle de bloc (dates, créneau, drop) : on revient au bloc d'où l'on était parti, s'il est toujours là.
    const b = pour && FONCTIONS_DE_BLOC.includes(pour) && bloc ? blocs.find(x => x.id === bloc) : undefined;
    if (b) return {
      texte: pour === 'programmation' ? l('Programmer ce bloc', 'Schedule this block') : pour === 'heure' ? l('Choisir son créneau', 'Choose its time slot') : l('Régler ce drop', 'Set up this drop'),
      ...(nommerBloc(b) ? { detail: nommerBloc(b) } : {}),
      faire: () => { setRegleOuverte({ bloc: b.id, regle: pour === 'drops' ? 'acces' : 'moment' }); rouvrir(b); },
    };
    return undefined;
  }

  /** Un clic sur un bloc l'ouvre ; au bureau, l'éditeur passe d'une rangée à l'autre en écrivant le précédent. `enFaire` : le bloc qu'il devient en s'ouvrant. */
  function ouvrirBloc(bloc: Bloc, enFaire?: TypeAdresse) {
    if (edition && !edition.nouveau && edition.bloc.id === bloc.id && !enFaire) return;
    if (!libererEdition()) return;
    setEdition({ bloc: blocsRef.current.find(b => b.id === bloc.id) ?? bloc, nouveau: false, ...(enFaire ? { enFaire } : {}) });
  }
  function ajouterBloc(bloc: Bloc, enBas?: boolean, choisi?: boolean, repris?: boolean) {
    if (!libererEdition()) return;
    setEdition({ bloc, nouveau: true, enBas, choisi, repris });
  }
  // Au téléphone, la feuille du bloc couvre le bas de l'écran : le bloc ouvert remonte juste sous l'en-tête, au-dessus d'elle (voir `EditeurBloc`).
  const idOuvert = edition && !edition.nouveau ? edition.bloc.id : null;

  // Les réglages tapés qui attendent leur envoi : ils partent tout de suite si l'on quitte la page pour Creem.
  const reglagesEnAttente = useRef<Reglages | null>(null);
  function changerReglages(r: Reglages) {
    setReglages(r);
    clearTimeout(minuteur.current);
    setSauvegarde('encours');
    reglagesEnAttente.current = r;
    minuteur.current = setTimeout(() => { reglagesEnAttente.current = null; ecrire(() => api.enregistrerReglages(r)); }, 650);
  }

  /**
   * Un bloc qui vient d'arriver se montre et s'éclaire un instant. Au téléphone, la page défile jusqu'à lui ; au bureau,
   * sa rangée (que la liste montre déjà, ouverte) et son bloc sur la page à droite s'éclairent ensemble.
   */
  function montrer(id: string) {
    setTimeout(() => {
      const els = [...document.querySelectorAll<HTMLElement>(`:is(.adm-toile, .adm-liste-blocs, .adm-tel-ecran) [data-id="${CSS.escape(id)}"]`)];
      if (!els.length) return;
      if (!grand && !document.querySelector('.adm-feuille-bloc')) els[0].scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      for (const el of els) { el.setAttribute('data-neuf', ''); setTimeout(() => el.removeAttribute('data-neuf'), 1800); }
    }, 260);
  }

  /**
   * Écrit un bloc. `garder` : l'éditeur reste ouvert sur lui (sa rangée dépliée, au bureau). `discret` : enregistré en route,
   * sans message ni défilement ; l'état de l'en-tête dit que c'est gardé.
   */
  /** Le dernier bloc mis en avant à la place d'autres, le temps que sa rangée se referme. */
  const remplacement = useRef<{ id: string; eteints: Bloc[]; nom: string } | null>(null);
  const texteRemplace = (nom: string) => (nom ? l(`Mis en avant à la place de « ${nom} »`, `Featured instead of “${nom}”`) : l('Mis en avant, à la place des autres', 'Featured, instead of the others'));
  function enregistrerBloc(bloc: Bloc, options: OptionsEnregistrement = {}) {
    const avant = blocsRef.current;
    const ancien = avant.find(b => b.id === bloc.id);
    // Neuf : pas encore sur la page, ou gardé masqué en route et rouvert pour être ajouté (au retour d'un achat).
    const nouveau = !ancien || (!!edition?.nouveau && edition.bloc.id === bloc.id);
    const enBas = !ancien && (options.enBas ?? !!edition?.enBas);
    // Un seul bloc mis en avant à la fois : l'allumer éteint les autres, ici comme sur le serveur (11 novembre 2026).
    const eteints = bloc.vedette && !ancien?.vedette ? avant.filter(b => b.id !== bloc.id && b.vedette) : [];
    const sansAutre = (l: Bloc[]) => (eteints.length ? l.map(b => (eteints.some(e => e.id === b.id) ? { ...b, vedette: false } : b)) : l);
    const liste = sansAutre(ancien ? avant.map(b => (b.id === bloc.id ? bloc : b)) : enBas ? [...avant, bloc] : [bloc, ...avant]);
    poserListe(liste);
    // Enregistré en route (l'interrupteur à peine touché), le message le dit tout de suite, puis le redit en refermant.
    if (eteints.length) {
      remplacement.current = { id: bloc.id, eteints, nom: eteints.length === 1 ? nomBloc(eteints[0], reglages.langue) : '' };
      if (options.discret) setToast({ texte: texteRemplace(remplacement.current.nom), genre: 'info' });
    }
    // Gardé ouvert, l'éditeur reste le même (sa clé tient compte de `enFaire`) : on continue d'y taper.
    setEdition(e => (e && e.bloc.id === bloc.id ? (options.garder ? { bloc, nouveau: false, ...(e.enFaire ? { enFaire: e.enFaire } : {}) } : null) : e));
    // Le serveur pose un bloc neuf en tête : ajouté par le bas, il est rangé à la fin juste après.
    ecrire(async () => { await api.enregistrerBloc(bloc); if (enBas) await api.ordonner(liste.map(b => b.id)); });
    if (options.masque) {
      // Un bloc neuf refermé sans « Ajouter à ma page » : gardé, masqué ; le message reste jusqu'au geste suivant, avec « Afficher ».
      setToast({ texte: l('Gardé, masqué de ta page', 'Kept, hidden from your page'), action: l('Afficher', 'Show'), annuler: () => afficher(bloc.id) });
      if (!options.discret) montrer(bloc.id);
    } else if (nouveau) {
      // Une liste e-mail posée sans newsletter branchée : ses inscrits ne partiraient nulle part. Le parcours s'ouvre de lui-même.
      if (bloc.type === 'inscription' && integration === null) setTimeout(() => setFenetreListe(true), 420);
      const rang = liste.findIndex(b => b.id === bloc.id);
      const ou = ancien ? (rang === 0 ? l('en haut de ta page', 'to the top of your page') : rang === liste.length - 1 ? l('en bas de ta page', 'to the bottom of your page') : l('à ta page', 'to your page')) : enBas ? l('en bas de ta page', 'to the bottom of your page') : l('en haut de ta page', 'to the top of your page');
      setToast({ texte: `${l('Ajouté', 'Added')} ${ou}`, annuler: () => {
        // Gardé masqué avant d'être ajouté, il le redevient ; sinon, il s'en va.
        poserListe(ancien ? blocsRef.current.map(b => (b.id === bloc.id ? ancien : b)) : blocsRef.current.filter(b => b.id !== bloc.id));
        setEdition(e => (e?.bloc.id === bloc.id ? null : e));
        // La feuille « Où vont tes inscrits ? » ouverte pour ce bloc n'a plus lieu d'être.
        if (bloc.type === 'inscription') setFenetreListe(false);
        setToast({ texte: l('Ajout annulé', 'Add undone'), genre: 'info' });
        ecrire(async () => { if (ancien) await api.enregistrerBloc(ancien); else await api.supprimerBloc(bloc.id); });
      } });
      if (!options.discret) montrer(bloc.id);
    } else if (!options.discret) {
      // Une modification se défait aussi, le temps du message : le bloc revient tel qu'il était.
      const ancien = avant.find(b => b.id === bloc.id);
      // Allumé à la place d'un autre, ici ou en route, le message le nomme ; Annuler rend aussi à l'autre sa mise en avant.
      const r = remplacement.current?.id === bloc.id && bloc.vedette ? remplacement.current : null;
      remplacement.current = null;
      const rendre = r?.eteints ?? [];
      if (ancien && JSON.stringify(ancien) !== JSON.stringify(bloc)) setToast({ texte: r ? texteRemplace(r.nom) : l('Modifications enregistrées', 'Changes saved'), annuler: () => {
        // Rendre sa mise en avant à l'autre éteint celle-ci : on revient à la page d'avant, où il était seul en avant.
        const rendu = rendre.length ? { ...ancien, vedette: false } : ancien;
        poserListe(blocsRef.current.map(b => (b.id === rendu.id ? rendu : rendre.find(e => e.id === b.id) ?? b))); setToast({ texte: l('Changements annulés', 'Changes undone'), genre: 'info' });
        ecrire(async () => { await api.enregistrerBloc(rendu); for (const e of rendre) await api.enregistrerBloc(e); });
      } });
    }
  }

  /** « Afficher », dans le message d'un bloc neuf gardé masqué : il se montre sur la page (l'éditeur resté ouvert sur lui suit). */
  function afficher(id: string) {
    const vrai = blocsRef.current.find(b => b.id === id);
    if (!vrai) { setToast(null); return; }
    const montre = { ...vrai, public: true };
    poserListe(blocsRef.current.map(b => (b.id === id ? montre : b)));
    setEdition(e => (e && !e.nouveau && e.bloc.id === id ? { ...e, bloc: montre } : e));
    ecrire(() => api.enregistrerBloc(montre));
    setToast({ texte: l('Montré sur ta page', 'Shown on your page'), annuler: () => {
      poserListe(blocsRef.current.map(b => (b.id === id ? { ...b, public: false } : b)));
      setEdition(e => (e && !e.nouveau && e.bloc.id === id ? { ...e, bloc: { ...e.bloc, public: false } } : e));
      setToast({ texte: l('Masqué de ta page', 'Hidden from your page'), genre: 'info' });
      ecrire(() => api.enregistrerBloc({ ...montre, public: false }));
    } });
    montrer(id);
  }

  /** Au bureau, une rangée changée puis repliée : le message le dit, et Annuler remet le bloc tel qu'il était à son ouverture. */
  function replier(avant: Bloc) {
    // Retiré entre-temps, il a son propre message.
    if (!blocsRef.current.some(b => b.id === avant.id)) return;
    // Mis en avant en route à la place d'un autre : le message le nomme, et Annuler lui rend sa mise en avant.
    const r = remplacement.current?.id === avant.id && blocsRef.current.find(b => b.id === avant.id)?.vedette ? remplacement.current : null;
    remplacement.current = null;
    const rendre = r?.eteints ?? [];
    setToast({ texte: r ? texteRemplace(r.nom) : l('Modifications enregistrées', 'Changes saved'), annuler: () => {
      if (!blocsRef.current.some(b => b.id === avant.id)) return;
      poserListe(blocsRef.current.map(b => (b.id === avant.id ? avant : rendre.find(e => e.id === b.id) ?? b)));
      setToast({ texte: l('Changements annulés', 'Changes undone'), genre: 'info' });
      ecrire(async () => { await api.enregistrerBloc(avant); for (const e of rendre) await api.enregistrerBloc(e); });
    } });
  }

  /** L'œil d'une rangée, au bureau : montrer ou masquer le bloc sans l'ouvrir. */
  function basculer(bloc: Bloc) {
    const vrai = blocsRef.current.find(b => b.id === bloc.id);
    if (!vrai || edition?.bloc.id === bloc.id) return;
    const change = { ...vrai, public: !vrai.public };
    poserListe(blocsRef.current.map(b => (b.id === vrai.id ? change : b)));
    ecrire(() => api.enregistrerBloc(change));
    setToast({ texte: change.public ? l('Montré sur ta page', 'Shown on your page') : l('Masqué de ta page', 'Hidden from your page'), annuler: () => {
      poserListe(blocsRef.current.map(b => (b.id === vrai.id ? { ...b, public: vrai.public } : b)));
      setToast({ texte: l('Changements annulés', 'Changes undone'), genre: 'info' });
      ecrire(() => api.enregistrerBloc({ ...change, public: vrai.public }));
    } });
  }

  /** Plusieurs liens d'un coup (les premiers pas) : les nouveaux en tête, dans l'ordre donné ; les autres mis à jour sur place. */
  function poserBlocs(liste: Bloc[]) {
    const nouveaux = liste.filter(b => !blocs.some(x => x.id === b.id));
    // Les premiers pas montrent leurs blocs dans l'ordre de la liste, en tête de page : revenu à l'étape pour en
    // ajouter, les nouveaux se rangent après ceux déjà posés, comme dans la miniature.
    const ordre = [...liste.map(b => b.id), ...blocs.filter(b => !liste.some(x => x.id === b.id)).map(b => b.id)];
    const remettre = nouveaux.length > 0 && nouveaux.length < liste.length;
    setBlocs(l => {
      const tous = [...nouveaux, ...l.map(b => liste.find(x => x.id === b.id) ?? b)];
      return remettre ? [...ordre.flatMap(id => tous.filter(b => b.id === id)), ...tous.filter(b => !ordre.includes(b.id))] : tous;
    });
    // Le serveur pose chaque nouveau bloc en tête : on les envoie du dernier au premier.
    ecrire(async () => {
      for (const b of [...liste].reverse()) await api.enregistrerBloc(b);
      if (remettre) await api.ordonner(ordre);
    });
  }

  /** Un nouvel ordre : seuls les identifiants comptent, la page peut montrer un bloc en cours de saisie. */
  function ordonner(liste: Bloc[], texte = l('Bloc déplacé', 'Block moved')) {
    const avant = blocsRef.current.map(b => b.id);
    const nouvelle = selonOrdre(liste.map(b => b.id));
    poserListe(nouvelle);
    ecrire(() => api.ordonner(nouvelle.map(b => b.id)));
    setToast({ texte, annuler: () => { const remise = selonOrdre(avant); poserListe(remise); setToast({ texte: l('Remis à sa place', 'Put back in place'), genre: 'info' }); ecrire(() => api.ordonner(remise.map(b => b.id))); } });
  }

  function deplacer(bloc: Bloc, rang: number) {
    const avant = blocsRef.current;
    const liste = placerBloc(avant, bloc.id, rang);
    if (liste !== avant) ordonner(liste, l(`Bloc déplacé en position ${rang + 1}`, `Block moved to position ${rang + 1}`));
  }

  function supprimer(bloc: Bloc) {
    const avant = blocsRef.current;
    const i = avant.findIndex(b => b.id === bloc.id);
    if (i < 0) return;
    // La version enregistrée revient avec Annuler, jamais un champ à moitié tapé.
    const vrai = avant[i];
    poserListe(avant.filter(b => b.id !== bloc.id));
    // Retiré depuis sa rangée, un autre bloc ouvert le reste.
    setEdition(e => (e?.bloc.id === bloc.id ? null : e));
    ecrire(() => api.supprimerBloc(bloc.id));
    setToast({
      texte: l('Retiré de ta page', 'Removed from your page'),
      // Retirer ne demande pas de confirmation : l'annulation reste offerte plus longtemps.
      long: true,
      annuler: () => {
        // À sa place d'avant : juste après le bloc qui le précédait.
        const reste = blocsRef.current.filter(b => b.id !== vrai.id);
        const precedent = avant[i - 1]?.id;
        const k = precedent ? reste.findIndex(b => b.id === precedent) + 1 : 0;
        const remise = [...reste.slice(0, k), vrai, ...reste.slice(k)];
        poserListe(remise);
        setToast({ texte: l('Remis sur ta page', 'Back on your page'), genre: 'info' });
        ecrire(async () => { await api.enregistrerBloc(vrai); await api.ordonner(remise.map(b => b.id)); });
      },
    });
  }

  function dupliquer(bloc: Bloc) {
    // L'éditeur ouvert écrit d'abord ce qui est tapé : la copie s'ouvre à sa place.
    if (!libererEdition()) return;
    const blocs = blocsRef.current;
    const source = blocs.find(b => b.id === bloc.id) ?? bloc;
    // Dupliquer une vedette ne lui retire pas sa mise en avant.
    const copie = { ...source, id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, vedette: false, titre: source.titre ? `${source.titre} ${l('(copie)', '(copy)')}` : '' };
    // Sans Starter, une copie ne reprend pas des dates : le serveur la refuserait. Rien n'est créé, le message le dit tout de suite.
    if (!droits.programmation && nouvellesDates(undefined, copie)) { setToast(refusProgrammation()); return; }
    const i = blocs.findIndex(b => b.id === bloc.id);
    const liste = [...blocs.slice(0, i + 1), copie, ...blocs.slice(i + 1)];
    poserListe(liste);
    setEdition({ bloc: copie, nouveau: false });
    montrer(copie.id);
    ecrire(async () => { await api.enregistrerBloc(copie); await api.ordonner(liste.map(b => b.id)); });
  }

  async function deconnexion() {
    await api.deconnexion();
    location.reload();
  }

  // Le bloc en cours de saisie, à sa place sur la page.
  const brouillonVu = brouillon && edition && !edition.nouveau && brouillon.id === edition.bloc.id ? brouillon : null;
  const blocsAffiches = useMemo(() => (brouillonVu ? blocs.map(b => (b.id === brouillonVu.id ? brouillonVu : b)) : blocs), [blocs, brouillonVu]);
  // L'aperçu (plein écran au téléphone, sur ordinateur au bureau) est la page telle que les visiteurs la voient :
  // ce que l'offre ne comprend pas s'en efface, comme sur le serveur. Seul le design à l'essai s'y montre, le bandeau de Ma page le dit.
  const page = useMemo(() => {
    const permis = selonDroits(reglages, blocsAffiches.filter(b => compte.principal || !TYPES_PRINCIPAL.includes(b.type)), peutAcheter ? avecEssai(droits) : droits);
    return { ...permis, compte };
  }, [reglages, blocsAffiches, compte, droits, peutAcheter]);
  const mobile = useVisite(page);
  const chargerStats = useCallback((periode: PeriodeStats) => api.stats(periode), [api]);
  // La page éditée lit les flux par le back office : un bloc pas encore enregistré se lit déjà.
  const lireFlux = useCallback((b: Bloc) => api.flux(b.url, b.type === 'derniere-video'), [api]);
  const demarrage = useDemarrage(reglages, blocs, { principal: compte.principal, dejaVue: !!initial.dejaVue });
  useEffect(() => { if (!demarrage.actif) setDemarrageOuvert(false); }, [demarrage.actif]);
  // La barre du navigateur au téléphone suit le haut de l'écran : le bleu de l'en-tête et des CGU, le papier crème des premiers pas.
  const cremeEnHaut = cguAJour && premiersPas;
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = cremeEnHaut ? '#f3eee5' : COULEUR_NAVIGATEUR;
  }, [cremeEnHaut]);

  if (!cguAJour) return <LangueSite.Provider value={reglages.langue}><DeviseSite.Provider value={devise}><AccepterCgu accepter={async () => { await api.accepterCgu(); setCguAJour(true); }} deconnexion={deconnexion} /></DeviseSite.Provider></LangueSite.Provider>;

  // La carte à l'inscription (17 décembre 2026) : un compte neuf sans abonnement choisit son offre avant tout. Au retour
  // de Creem, l'écran reste le temps que le webhook arrive et que la fenêtre du retour se ferme.
  if (peutAcheter && (abonnement.carte || (porteCarte.current && retour))) return (
    <LangueSite.Provider value={reglages.langue}><DeviseSite.Provider value={devise}>
      {/* Les fenêtres des offres et du retour prennent les couleurs du back office depuis `.adm`. */}
      <div className="adm font-sans text-white antialiased">
      <CarteInscription joursOfferts={initial.joursOfferts ?? 0} deja={!!abonnement.statut} voirOffres={() => ouvrirOffres()} deconnexion={deconnexion} />
      {offres && !retour && (
        <FenetreOffres onFermer={() => setOffres(null)} abonnement={abonnement} enVente={initial.enVente} ouvrirPaiement={api.ouvrirPaiement}
          joursOfferts={initial.joursOfferts ?? 0} sansGratuit />
      )}
      {retour && (
        <RetourPaiement achat={retour.achat} etape={retour.etape}
          onFermer={() => { retourFerme.current = true; setRetour(null); }} />
      )}
      </div>
    </DeviseSite.Provider></LangueSite.Provider>
  );

  // Au bureau, le message se pose en bas à droite (`.adm-toast` dans admin.css), hors de la liste des blocs : il ne couvre
  // jamais la rangée qu'on règle.
  const bulle = toast && (
    <div role="status" onPointerEnter={() => setToastTenu(true)} onPointerLeave={() => setToastTenu(false)} onFocus={e => { if (e.target.matches(':focus-visible')) setToastTenu(true); }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setToastTenu(false); }} className={`adm-toast fixed inset-x-4 ${onglet === 'page' && !premiersPas ? 'bottom-[calc(134px+env(safe-area-inset-bottom))]' : 'bottom-[calc(76px+env(safe-area-inset-bottom))]'} z-[60] mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-[14.5px] font-medium text-nuit shadow-2xl lg:bottom-6`}>
      <span className="flex items-center gap-2">{/* La coche confirme ; une simple information n'en a pas. */}{!toast.annuler && toast.genre !== 'info' && sauvegarde !== 'erreur' && <span aria-hidden="true" className="text-citron"><Icone nom="ui-ok" taille={18} /></span>}{toast.texte}</span>
      {toast.annuler && <button ref={actionToast} type="button" onClick={() => agirToast(toast.annuler!)} className="-my-2 min-h-11 rounded-lg px-3 font-semibold text-nuit underline decoration-nuit/30 underline-offset-4 hover:bg-nuit/10">{toast.action ?? l('Annuler', 'Undo')}</button>}
    </div>
  );

  // Ouvertes depuis un bloc, les offres retiennent ce bloc, et le bloc de la vitrine qu'on voulait : au retour de Creem, on y revient d'un geste.
  const offre = { droits, voirOffres: peutAcheter ? (pour?: Fonction, suite?: SuiteAchat) => {
    const base = suite ?? (pour && FONCTIONS_DE_BLOC.includes(pour) && edition && !edition.nouveau ? { bloc: edition.bloc.id } : undefined);
    // Un bloc ouvert depuis Intégrations : après l'achat, refermé, il y ramène encore.
    const depuis = !!edition && depuisIntegrations.current?.bloc === edition.bloc.id;
    ouvrirOffres(pour, undefined, depuis ? { ...base, integrations: true } : base);
  } : undefined };

  // Importer sa page d'ailleurs : elle a changé côté serveur, on la relit, les liens importés et le profil arrivent d'un coup.
  const importer = api.importerPage && (async (url: string) => {
    const bilan = await api.importerPage!(url);
    const e = await api.charger();
    poserListe(e.blocs); setReglages(e.reglages);
    return bilan;
  });

  if (premiersPas) {
    // Les premiers pas n'ont aucune fonction réservée : pas de chemin vers les offres.
    return (
      <LangueSite.Provider value={reglages.langue}><DeviseSite.Provider value={devise}>
      <FournisseurOffre value={{ droits }}>
      <SourceFlux.Provider value={lireFlux}>
        <PremiersPas compte={compte} reglages={reglages} blocs={blocs} onReglages={changerReglages} onPoserBlocs={poserBlocs}
          envoyerImage={d => api.envoyerImage(d)} apercuSite={(u, i) => api.apercuSite(u, i)} importer={importer} onFin={suite => {
            setPremiersPas(false); setOnglet('page'); scrollTo({ top: 0 });
            // « Ajouter mon premier lien » : l'éditeur s'ouvre déjà sur un lien neuf.
            if (suite === 'lien') setEdition({ bloc: nouveauBloc('lien', nouvelId()), nouveau: true });
          }} />
        {bulle}
      </SourceFlux.Provider>
      </FournisseurOffre>
      </DeviseSite.Provider></LangueSite.Provider>
    );
  }

  // Un éditeur par bloc (la clé) : passer d'un bloc à l'autre repart de la version enregistrée du suivant.
  const editeur = edition && (
    <RegleAOuvrir.Provider value={regleOuverte?.bloc === edition.bloc.id ? regleOuverte.regle : null}>
    <EditeurBloc key={`${edition.bloc.id}${edition.enFaire ?? ''}`} enFaire={edition.enFaire} bureau={grand} garde={garde} onBrouillon={setBrouillon}
      adressePage={urlPage(compte)} principal={compte.principal} bloc={edition.bloc} reglages={reglages} nouveau={edition.nouveau} clics={clics[edition.bloc.id] ?? 0} prises={initial.places?.[edition.bloc.id] ?? 0} onFermer={() => setEdition(null)}
      onRetour={edition.nouveau && !grand && depuisIntegrations.current?.bloc !== edition.bloc.id && !blocs.some(b => b.id === edition.bloc.id) ? b => { setEdition(null); setDemandeAjout({ enBas: !!edition.enBas, brouillon: b ?? undefined }); } : undefined}
      onReplier={replier} suitAdresse={!edition.choisi} repris={edition.repris}
      onEnregistrer={enregistrerBloc} onSupprimer={supprimer} onDupliquer={dupliquer} onDeplacer={deplacer} place={{ rang: blocs.findIndex(b => b.id === edition.bloc.id), total: blocs.length }} envoyerImage={d => api.envoyerImage(d)} envoyerFichier={f => api.envoyerFichier(f)} apercuSite={(u, i) => api.apercuSite(u, i)} noteAvis={api.noteAvis} />
    </RegleAOuvrir.Provider>
  );
  const indicateur = sauvegarde === 'encours' ? l('Enregistrement…', 'Saving…') : sauvegarde === 'erreur' ? l('Non enregistré', 'Not saved') : l('Enregistré', 'Saved');
  // Le même signe au téléphone et au bureau : une coche quand tout est gardé, un point qui bat pendant l'envoi, du rouge seulement en cas d'échec.
  // Le point prend la couleur de l'état, sur le bleu de l'en-tête au téléphone comme sur le blanc au bureau.
  const signe = sauvegarde === 'ok'
    ? <Icone nom="ui-ok" taille={14} className="shrink-0" />
    : <span aria-hidden="true" className={`mx-1 h-1.5 w-1.5 shrink-0 rounded-full bg-current ${sauvegarde === 'encours' ? 'animate-pulse opacity-50 motion-reduce:animate-none' : ''}`} />;
  const adresse = adressePartage(compte, reglages.domaine);
  const courte = sansSchema(adresse);

  // La tête de la zone de droite, au bureau : l'adresse à copier et « Voir ma page ».
  const teteApercu = (lien: string) => {
    const libelle = sansSchema(lien);
    const coupe = libelle.lastIndexOf('/') + 1;
    return (
      <>
        <div className="adm-adresse-entete h-9 min-w-0">
          <span className="min-w-0 self-center truncate px-2.5 text-[13px] text-white/55" title={libelle} translate="no">{libelle.slice(0, coupe)}<span className="font-medium text-white">{libelle.slice(coupe)}</span></span>
          <BoutonAdresse key={lien} adresse={lien} />
        </div>
        <a href={demo ? '#page' : lien} target={demo ? undefined : '_blank'} rel={demo ? undefined : 'noopener'} className={classeBouton.secondaire}><Icone nom="ui-ouvrir" taille={15} className="shrink-0" />{l('Voir ma page', 'View my page')}</a>
      </>
    );
  };
  const titre = onglets.find(o => o.id === onglet)!.nom;
  const surReglage = (q: SousReglage) => onglet === 'reglages' && sousReglage === q;
  const pages = api.pages && initial.pages && (initial.pages.length > 1 || (initial.pagesMax ?? 1) > 1) ? { liste: initial.pages, max: initial.pagesMax ?? 1, api: api.pages } : undefined;
  const sousMenus: { nom: string; elements: { id: string; nom: string; icone: string; courant: boolean; faire: () => void }[] }[] = [
    { nom: l('Partager', 'Share'), elements: [
      ...(api.courts ? [{ id: 'courts', nom: l('Liens courts', 'Short links'), icone: 'nav-courts', courant: surReglage('courts'), faire: () => versReglage('courts') }] : []),
      { id: 'qr', nom: 'QR code', icone: 'nav-qr', courant: surReglage('qr'), faire: () => versReglage('qr') },
      ...(initial.domaines && api.domaine ? [{ id: 'domaine', nom: l('Domaine personnalisé', 'Custom domain'), icone: 'nav-domaine', courant: surReglage('domaine'), faire: () => versReglage('domaine') }] : []),
    ] },
    { nom: l('Compte', 'Account'), elements: [
      ...(peutAcheter ? [{ id: 'abonnement', nom: l('Abonnement', 'Subscription'), icone: 'nav-abonnement', courant: surReglage('abonnement'), faire: () => versReglage('abonnement') }] : []),
      ...(api.cles ? [{ id: 'api', nom: l('API et MCP', 'API and MCP'), icone: 'nav-api', courant: surReglage('api'), faire: () => versReglage('api') }] : []),
      // Comptes (le compte principal seul) rejoint ce groupe : un titre de plus pour une seule entrée chargeait la barre.
      ...(api.comptes ? [{ id: 'comptes', nom: 'Comptes', icone: 'nav-comptes', courant: onglet === 'comptes', faire: () => { if (onglet !== 'comptes') choisirOnglet('comptes'); else fil?.retour(); } }] : []),
    ] },
  ].filter(g => g.elements.length);
  const plan = blocs.filter(b => compte.principal || !TYPES_PRINCIPAL.includes(b.type));
  const iconeBloc = (b: Bloc) => b.icone && ICONES[b.icone] ? b.icone : typeDe(b, reglages.langue).picto;
  // La palette : tout ce que la barre et les écrans savent faire, au clavier.
  const gAller = l('Aller à', 'Go to'), gPage = l('Actions', 'Actions'), gReglages = l('Réglages', 'Settings'), gCompte = l('Compte', 'Account');
  const commandes: Commande[] = [
    { id: 'ajouter', nom: l('Ajouter un bloc', 'Add a block'), icone: 'nav-ajouter', groupe: gPage, mots: l('nouveau lien', 'new link'), touche: 'A', faire: () => { if (choisirOnglet('page')) setDemandeAjout({ enBas: false }); } },
    { id: 'design', nom: l('Changer le design', 'Change the design'), icone: 'nav-design', groupe: gPage, mots: l('thème couleurs police fond', 'theme colors font background'), faire: () => { if (choisirOnglet('page')) setDemandeDesign('theme'); } },
    { id: 'copier', nom: l('Copier l’adresse de ma page', 'Copy my page’s address'), icone: 'nav-copier', groupe: gPage, mots: l('lien partager', 'link share'), faire: () => { void copierTexte(adresse).then(ok => { if (ok) { noterPartage(); setToast({ texte: l('Adresse copiée', 'Address copied'), genre: 'info' }); } }); } },
    ...(demo ? [] : [{ id: 'voir', nom: l('Voir ma page', 'View my page'), icone: 'nav-voir', groupe: gPage, faire: () => { open(adresse, '_blank', 'noopener'); } }]),
    ...onglets.map(o => ({ id: `aller-${o.id}`, nom: o.nom, icone: o.icone, groupe: gAller, faire: () => { if (o.id !== onglet) choisirOnglet(o.id); } })),
    ...sousMenus.flatMap(g => g.elements.filter(e => e.id !== 'comptes').map(e => ({ id: `sous-${e.id}`, nom: e.nom, icone: e.icone, groupe: g.nom, faire: e.faire }))),
    ...(importer ? [{ id: 'importer', nom: l('Importer ma page', 'Import my page'), icone: 'nav-importer', groupe: gReglages, mots: 'Linktree Beacons Bento', faire: () => versReglage('importer') }] : []),
    ...(pages ? [{ id: 'pages', nom: l('Mes pages', 'My pages'), icone: 'nav-pages', groupe: gReglages, mots: 'ajouter créer nouvelle add create switch changer', recherche: true, faire: () => versReglage('pages') }] : []),
    ...(!compte.domaine ? [{ id: 'adresse', nom: l('Domaine de partage', 'Sharing domain'), icone: 'nav-domaine', groupe: gReglages, mots: 'adresse hpla', recherche: true, faire: () => versReglage('adresse') }] : []),
    { id: 'langue', nom: 'Langue · Language', icone: 'nav-langue', groupe: gReglages, mots: 'français english anglais french', recherche: true, faire: () => versReglage('langue') },
    { id: 'apps', nom: l('Ouvrir les liens dans leurs apps', 'Open links in their apps'), icone: 'nav-apps', groupe: gReglages, mots: 'instagram youtube spotify applications', recherche: true, faire: () => versReglage('apps') },
    { id: 'utm', nom: l('Suivi UTM', 'UTM tracking'), icone: 'nav-utm', groupe: gReglages, mots: 'tracking utm_source', recherche: true, faire: () => versReglage('utm') },
    { id: 'partage', nom: l('Bouton Partager sur ma page', 'Share button on my page'), icone: 'nav-partager', groupe: gReglages, recherche: true, faire: () => versReglage('partage') },
    { id: 'resume', nom: l('Résumé du lundi', 'Monday digest'), icone: 'nav-resume', groupe: gReglages, mots: 'stats statistiques e-mail email hebdomadaire notifications weekly analytics', recherche: true, faire: () => versReglage('resume') },
    ...(api.urlExport ? [{ id: 'donnees', nom: l('Mes données', 'My data'), icone: 'nav-donnees', groupe: gReglages, mots: 'télécharger export download', recherche: true, faire: () => versReglage('donnees') }] : []),
    { id: 'seo', nom: l('Référencement', 'SEO'), icone: 'nav-seo', groupe: gReglages, mots: 'Google SEO aperçu description', faire: () => versReglage('apercu') },
    { id: 'redirection', nom: l('Redirection', 'Redirect'), icone: 'nav-redirection', groupe: gReglages, faire: () => !droits.redirection && peutAcheter ? ouvrirOffres('redirection') : versReglage('redirection') },
    ...(peutAcheter ? [{ id: 'offres', nom: l('Voir les offres', 'See plans'), icone: 'nav-offre', groupe: gCompte, mots: 'Starter Pro Premium', faire: () => ouvrirOffres() }] : []),
    // Les blocs de la page se trouvent aussi par leur nom ou leur adresse : Entrée ouvre leur rangée dans Ma page.
    ...plan.map(b => ({ id: `bloc-${b.id}`, nom: nomBloc(b, reglages.langue), icone: iconeBloc(b), groupe: l('Blocs', 'Blocks'),
      mots: [b.url, b.sousTitre, b.description, typeDe(b, reglages.langue).nom, b.preuve?.source,
        !b.public && l('masqué', 'hidden'), (b.debut || b.fin || b.creneau) && l('programmé', 'scheduled'),
        ...(b.cache ?? []), ...(b.audience?.sources ?? [])].filter(Boolean).join(' '),
      recherche: true, faire: () => allerAuBloc(b.id) })),
    ...autresPages.map((p, i) => ({ id: `page-${i}-${p.nom}`, nom: l(`Passer sur ${p.nom}`, `Switch to ${p.nom}`), icone: 'nav-pages', groupe: gCompte, faire: p.action })),
    { id: 'sortir', nom: l('Me déconnecter', 'Sign out'), icone: 'nav-sortir', groupe: gCompte, faire: deconnexion },
  ];
  // Sans photo, l'icône seule à sa place, en blanc sur le bleu : jamais de rond derrière une icône.
  const avatar = (taille: string, icone: number) => reglages.profil.avatar
    ? <img src={reglages.profil.avatar} alt="" className={`${taille} shrink-0 rounded-full object-cover`} />
    : <span className={`${taille} adm-avatar-vide grid shrink-0 place-items-center`}><Icone nom="utilisateur" taille={icone} /></span>;

  // Les bandeaux de Ma page. Une page redirigée ne se voit plus : Ma page le dit, avec le geste pour la rendre à ses visiteurs.
  // Le design à l'essai ne se voit que d'ici : Ma page le dit, avec Starter pour le montrer, ou le thème pour revenir.
  // Le texte prend la ligne, et les boutons passent dessous, à droite, quand la place manque.
  const bandeaux = (() => {
    if (onglet !== 'page') return null;
    const vers = redirectionActive(reglages.redirection, Date.now(), urlPage(compte));
    const essais = peutAcheter ? enEssai(reglages, droits) : [];
    // Au-delà de cinq blocs, une page Gratuit montre les cinq premiers : Ma page dit combien attendent Starter.
    const attente = peutAcheter ? horsLimite(reglages, blocs, droits).size : 0;
    if (!vers && !essais.length && !attente) return null;
    const perso = Object.values(reglages.couleurs).some(Boolean);
    const noms: Partial<Record<Fonction, string>> = {
      couleurs: perso && reglages.police ? l('tes couleurs et ta police', 'your colors and font') : perso ? l('tes couleurs', 'your colors') : l('ta police', 'your font'),
      fond: l('ton image de fond', 'your background image'), grandePhoto: l('ta grande photo', 'your large photo'),
    };
    const liste = essais.map(f => noms[f]).join(', ').replace(/, ([^,]*)$/, l(' et $1', ' and $1'));
    const plusieurs = essais.length > 1 || (essais[0] === 'couleurs' && perso);
    return (
      <>
        {vers && (
          <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-amber-400/15 py-1.5 pr-1.5 pl-3.5 text-[13.5px] leading-snug text-amber-100">
            <span className="min-w-[14rem] flex-1 text-pretty">{l('Ta page renvoie ses visiteurs', 'Your page sends its visitors')} {resumeRedirection(vers, reglages.redirection.fin, false, reglages.langue).replace(/^Vers/, 'vers').replace(/^To /, 'to ')}.</span>
            <button type="button" onClick={() => changerReglages({ ...reglages, redirection: { url: '', fin: '' } })} className={`ml-auto ${classeBouton.secondaire}`}>{l('Arrêter', 'Stop')}</button>
          </p>
        )}
        {attente > 0 && (
          <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--adm-citron)] py-2 pr-2 pl-3.5 text-[13.5px] leading-snug text-[var(--adm-citron-encre)] sm:py-1.5">
            <span className="min-w-[14rem] flex-1 text-pretty">{l(`Ta page montre ses ${BLOCS_GRATUITS} premiers blocs. ${attente === 1 ? 'Un autre attend' : `Les ${attente} autres attendent`} Starter.`, `Your page shows its first ${BLOCS_GRATUITS} blocks. ${attente === 1 ? 'One more is waiting' : `${attente} more are waiting`} for Starter.`)}</span>
            <button type="button" onClick={() => ouvrirOffres('blocs')} className={`ml-auto ${classeBouton.principal}`}>{l('Passer en Starter', 'Upgrade to Starter')}</button>
          </p>
        )}
        {essais.length > 0 && (
          <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--adm-citron)] py-2 pr-2 pl-3.5 text-[13.5px] leading-snug text-[var(--adm-citron-encre)] sm:py-1.5">
            <span className="min-w-[14rem] flex-1 text-pretty">{l(`À l’essai : ${liste}. Tes visiteurs ${plusieurs ? 'les' : 'la'} verront avec Starter.`, `On trial: ${liste}. Your visitors will see ${plusieurs ? 'them' : 'it'} with Starter.`)}</span>
            <span className="ml-auto flex gap-1.5">
              <button type="button" onClick={() => changerReglages(sansEssai(reglages, droits))} className={classeBouton.discret}>{l('Retirer', 'Remove')}</button>
              <button type="button" onClick={() => ouvrirOffres(essais[0])} className={classeBouton.principal}>{l('Passer en Starter', 'Upgrade to Starter')}</button>
            </span>
          </p>
        )}
      </>
    );
  })();

  return (
    <LangueSite.Provider value={reglages.langue}><DeviseSite.Provider value={devise}>
    <FournisseurOffre value={offre}>
    <ListeBranchee.Provider value={{ integration, brancher: () => setFenetreListe(true) }}>
    <SourceFlux.Provider value={lireFlux}>
    <div className="adm adm-shell min-h-dvh font-sans text-white antialiased" data-onglet={onglet} data-sous={fil ? '' : undefined}>
      {/* Au clavier, le premier arrêt passe la navigation et l'en-tête : il mène droit au contenu de l'onglet (critique série 2). */}
      <a href="#contenu-admin" className={`${classeBouton.principal} sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70]`}>{l('Aller au contenu', 'Skip to content')}</a>
      {/* Au bureau, une barre latérale fine : la marque, les sections, et le compte en bas, qui s'ouvre sur « Me déconnecter ». */}
      <aside className="adm-sidebar fixed inset-y-0 left-0 z-30 hidden w-(--adm-barre) flex-col lg:flex" aria-label={l('Navigation', 'Navigation')}>
        {/* En tête, la marque et la loupe de la palette (⌘K) ; puis les écrans, et sous eux, par groupe, les réglages qu'on
            cherche le plus, chacun son picto (10 novembre 2026, refonte à la Linear : « pas assez de menus, pas assez d'icônes »). */}
        <div className="flex h-14 shrink-0 items-center gap-1">
          <Marque petite surBleu className="min-w-0 flex-1 px-2" />
        </div>
        <nav className="adm-nav flex min-h-0 flex-1 flex-col overflow-y-auto pb-3" aria-label={l('Sections', 'Sections')}>
          <button type="button" onClick={() => setPalette(true)} className="adm-nav-recherche">
            <Icone nom="nav-recherche" taille={15} className="shrink-0" /><span className="flex-1">{l('Rechercher', 'Search')}</span><kbd>{toucheK}</kbd>
          </button>
          {onglets.filter(o => o.id !== 'comptes').map(o => (
            <button key={o.id} type="button" onClick={() => naviguer(o.id)}
              aria-current={onglet === o.id && !(o.id === 'reglages' && sousReglage) ? 'page' : undefined} className="adm-nav-item">
              <Icone nom={o.icone} taille={17} className="shrink-0" />{o.nom}
            </button>
          ))}
          {grand && onglet === 'page' && plan.length > 0 && (
            <div className="adm-nav-groupe adm-plan">
              <button type="button" className="adm-nav-titre flex items-center gap-2" aria-expanded={planOuvert} aria-controls="plan-page" onClick={() => setPlanOuvert(!planOuvert)}>
                {l('Mes blocs', 'My blocks')} <span>{plan.length}</span>
                <Icone nom="ui-chevron" taille={13} className={`ml-auto ${planOuvert ? '' : '-rotate-90'}`} />
              </button>
              <div id="plan-page" hidden={!planOuvert}>
                {plan.map(b => (
                  <button type="button" key={b.id} className="adm-nav-item w-full" aria-current={idOuvert === b.id || undefined}
                    title={nomBloc(b, reglages.langue)} onClick={() => setDemandeBloc(b.id)}>
                    <Icone nom={iconeBloc(b)} taille={16} className="shrink-0" />
                    <span className="flex-1 truncate">{nomBloc(b, reglages.langue)}</span>
                    {!b.public && <><Icone nom="masque" taille={14} /><span className="sr-only">{l('Masqué', 'Hidden')}</span></>}
                  </button>
                ))}
              </div>
            </div>
          )}
          {sousMenus.map(g => (
            <div key={g.nom} className="adm-nav-groupe" role="group" aria-label={g.nom}>
              <p className="adm-nav-titre" aria-hidden="true">{g.nom}</p>
              {g.elements.map(e => (
                <button key={e.id} type="button" onClick={e.faire} aria-current={e.courant ? 'page' : undefined} className="adm-nav-item">
                  <Icone nom={e.icone} taille={17} className="shrink-0" />{e.nom}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto">
          {appel('mb-1')}
          <Menu label={l('Ton compte', 'Your account')} haut aligne="largeur" className="adm-compte" titre={`${reglages.profil.nom || compte.pseudo}, ${l('ton compte', 'your account')}`}
            entete={<p className="truncate px-2.5 pb-1.5 pt-2 text-[12px] text-white/55">{compte.email ? `${compte.email} · ` : ''}{compte.principal ? l('Compte principal', 'Main account') : `Hopla ${OFFRES[compte.plan].nom}`}</p>}
            elements={[...autresPages, { nom: l('Me déconnecter', 'Sign out'), icone: 'ui-sortir', action: deconnexion }]}>
            {avatar('h-6 w-6', 18)}
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{reglages.profil.nom || compte.pseudo}</span>
            <Icone nom="ui-chevrons" taille={14} className="shrink-0 text-white/55" />
          </Menu>
        </div>
      </aside>

      {/* L'en-tête et l'écran en cours ; au bureau, à droite de la barre latérale, dans une colonne centrée (voir admin.css). */}
      <div className="adm-travail">
      <header className="adm-topbar sticky top-0 z-30">
        {/* Au téléphone, l'en-tête porte l'adresse de la page et son état : la copier ne prend plus une ligne au-dessus de la page. */}
        <div className="mx-auto flex min-h-[64px] max-w-[1120px] items-center gap-1 px-3 sm:gap-3 sm:px-4 lg:hidden">
          {/* Tant que la page n'est pas prête, l'anneau de « Bien démarrer » prend la place de la photo : la liste ne passe plus avant la page. */}
          {onglet === 'page' && demarrage.actif
            ? <AnneauDemarrage faites={demarrage.faites} total={demarrage.etapes.length} onClick={() => setDemarrageOuvert(true)} />
            : avatar('h-9 w-9', 24)}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold leading-tight" title={courte} translate="no"><span className="max-[359px]:hidden">{courte}</span><span className="min-[360px]:hidden">{compte.domaine || `@${compte.pseudo}`}</span></p>
            <p className="adm-topbar-etat flex items-center gap-1 text-[12px] leading-tight" data-erreur={sauvegarde === 'erreur' || undefined} aria-live="polite">
              {signe}{indicateur}
            </p>
          </div>
          {/* La loupe ouvre la palette au téléphone aussi : la même recherche qu'au bureau, sans clavier à monter d'office. */}
          <button type="button" onClick={() => setPalette(true)} className="adm-topbar-loupe grid h-11 w-11 shrink-0 place-items-center" aria-label={l('Rechercher', 'Search')}><Icone nom="nav-recherche" taille={20} /></button>
          <BoutonCopier compact texte={adresse} label={l('Copier l’adresse de ta page', 'Copy your page’s address')} onCopie={noterPartage} />
          {/* Sous 460 px, l'œil seul, sans cadre : l'adresse garde la place d'être lue. */}
          <button type="button" onClick={() => setApercu(true)} className="adm-button-outline adm-apercu-bouton flex min-h-11 items-center justify-center gap-1.5 px-3.5 text-[13px] font-medium max-[459px]:w-11 max-[459px]:px-0"><Icone nom="ui-oeil" taille={17} className="shrink-0" /><span className="max-[459px]:sr-only">{l('Aperçu', 'Preview')}</span></button>
        </div>
        {/* Au bureau, une seule rangée, d'un bord à l'autre de la zone : le nom de l'écran, puis ce qui sert ici. Pas de barre vide, pas de deuxième titre.
            Sur Ma page, elle ne couvre que l'édition : l'adresse et « Voir ma page » sont en tête de l'aperçu (24 octobre 2026, trois zones). */}
        <div className="adm-entete-bureau hidden h-14 items-center gap-2 lg:flex">
          {fil ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <button type="button" onClick={fil.retour} className="adm-fil-retour -ml-2"><Icone nom="ui-chevron" taille={14} className="rotate-90" />{titre}</button>
              <span aria-hidden="true" className="text-[#b5b5ae]">/</span>
              <h1 className="adm-entete-titre ml-1.5 min-w-0 truncate">{fil.nom}</h1>
            </div>
          ) : <h1 className="adm-entete-titre flex min-w-0 flex-1 items-center gap-2 truncate"><Icone nom={onglets.find(o => o.id === onglet)!.icone} taille={17} className="shrink-0 text-[#6b6b65]" />{titre}</h1>}
          {/* L'état ne se montre que là où l'on écrit, ou quand il a quelque chose à dire. */}
          {(onglet === 'page' || onglet === 'reglages' || sauvegarde !== 'ok') && (
            <p className="adm-etat mr-1.5" data-erreur={sauvegarde === 'erreur' || undefined} role="status">{signe}{indicateur}</p>
          )}
          <div ref={setEmplacement} className="flex items-center gap-2 empty:hidden" />
        </div>
      </header>

      {initial.stockageEphemere && !demo && (
        <p className="mx-auto mt-3 max-w-6xl px-4"><span className="block rounded-xl bg-amber-400/15 px-3.5 py-2.5 text-[13.5px] text-amber-100">{l('Le stockage n’est pas encore branché sur le serveur : tes changements seront perdus au prochain redémarrage.', 'Storage isn’t connected on the server yet: your changes will be lost at the next restart.')}</span></p>
      )}

      {/* Les bandeaux de Ma page : au téléphone sous l'en-tête, au bureau dans la colonne de l'édition, au-dessus des onglets (`bandeaux` de MaPage). */}
      {!grand && bandeaux && <div className="mx-auto mt-3 flex max-w-6xl flex-col gap-2 px-4">{bandeaux}</div>}

      <EmplacementEntete.Provider value={emplacement}>
      <PoserFil.Provider value={setFil}>
      {/* Au bureau, la colonne de l'onglet prend toute sa zone : à gauche de la page sur Ma page, Intégrations et Réglages, d'un bord à l'autre ailleurs. */}
      <div className="mx-auto max-w-[1120px] px-4 lg:max-w-none lg:px-0">
        <main id="contenu-admin" tabIndex={-1} className={`outline-none adm-colonne mx-auto w-full pb-28 ${onglet === 'page' ? 'pt-4 lg:p-0' : onglet === 'comptes' ? 'pt-6 lg:pb-12 lg:pt-0' : 'pt-6 lg:pb-12 lg:pt-7'}`}>
          <div key={onglet} className="adm-onglet">
          {/* Au téléphone, le titre de l'écran ouvre le contenu (Ma page n'affiche pas le sien : l'en-tête et la barre du bas disent déjà où l'on est,
              il reste pour les lecteurs d'écran). Au bureau, il est dans l'en-tête. */}
          <div className={`adm-page-heading lg:hidden ${onglet === 'page' ? 'sr-only' : ''}`}>
            {fil && <button type="button" onClick={fil.retour} className="adm-fil-retour -ml-2 mb-1"><Icone nom="ui-chevron" taille={16} className="rotate-90" />{titre}</button>}
            <h1>{fil?.nom ?? titre}</h1>
          </div>
          {onglet === 'page' && <MaPage compte={compte} reglages={reglages} blocs={blocsAffiches} clics={clics} visiteurs={page} grand={grand}
            choisi={idOuvert} editeur={grand ? editeur : null} neuf={edition?.nouveau ? { bloc: brouillon?.id === edition.bloc.id ? brouillon : edition.bloc, enBas: !!edition.enBas } : null}
            onReglages={changerReglages} onOrdonner={l => ordonner(l)}
            onOuvrir={ouvrirBloc} onAjouter={ajouterBloc} onPoser={(b, enBas) => enregistrerBloc({ ...b, public: false }, { enBas, masque: true })} liberer={libererEdition} fermerEdition={fermerEdition} gestes={{ basculer, dupliquer, supprimer }}
            envoyerImage={d => api.envoyerImage(d)} annoncer={t => setToast(t)}
            demarrage={demarrage} demarrageOuvert={demarrageOuvert} fermerDemarrage={() => setDemarrageOuvert(false)} demandeDesign={demandeDesign} designOuvert={() => setDemandeDesign(null)}
            demandeAjout={demandeAjout} ajoutOuvert={() => setDemandeAjout(null)}
            appel={grand ? null : appel()} bandeaux={grand ? bandeaux : null}
            demandeBloc={demandeBloc} blocDemandeTraite={() => setDemandeBloc(null)} teteApercu={teteApercu} />}
          {onglet === 'stats' && <OngletStats charger={chargerStats} adresse={adressePartage(compte, reglages.domaine)} pseudo={compte.pseudo} joursMax={initial.paiement ? joursStats(compte.plan, droits.stats) : 365} onOffres={peutAcheter ? ouvrirOffres : undefined}
            choisie={periodeStats} setChoix={setPeriodeStats} modifierBloc={allerAuBloc}
            ouvrirApps={reglages.ouvrirApps} onActiverApps={() => changerReglages({ ...reglages, ouvrirApps: true })} liste={<MaListe api={api} onIntegrations={() => choisirOnglet('integrations')} />} blocs={plan} semaine={api.semaine} urlExport={api.urlStats} />}
          {onglet === 'integrations' && <OngletIntegrations api={api} blocs={blocs} sousOuverte={sousIntegration} sousLue={() => setSousIntegration(null)}
            raccourci={raccourci} raccourciVu={() => setRaccourci(null)}
            onAjouter={(t, outil) => { const b = nouveauBloc(t, nouvelId()); choisirOnglet('page'); depuisIntegrations.current = { bloc: b.id, outil, type: t }; ajouterBloc(b); }}
            onOuvrir={b => { choisirOnglet('page'); depuisIntegrations.current = { bloc: b.id, outil: null, type: b.type }; ouvrirBloc(b); }}
            onOffres={peutAcheter ? (pour?: Fonction, suite?: SuiteAchat) => ouvrirOffres(pour, undefined, { ...suite, integrations: true }) : undefined}
            onListe={l => setIntegration(droits.listeEmail ? l.integration : undefined)} />}
          {onglet === 'reglages' && <OngletReglages reglages={reglages} compte={compte} onChange={changerReglages} onDeconnexion={deconnexion} urlExport={api.urlExport} supprimerMonCompte={api.supprimerMonCompte}
            abonnement={abonnement} onOffres={peutAcheter ? (pour?: Fonction) => ouvrirOffres(pour) : undefined} ouvrirPortail={api.ouvrirPortail}
            onResilier={peutAcheter ? () => setOffres({ resilier: true }) : undefined} cles={api.cles} courts={api.courts}
            domainePerso={initial.domaines ? api.domaine : undefined} surDomaine={setDomainePerso}
            pages={pages}
            importer={importer} demande={demandeReglage} demandeLue={() => setDemandeReglage(null)} surSous={setSousReglage} />}
          {onglet === 'comptes' && api.comptes && <OngletComptes api={api.comptes} avatar={reglages.profil.avatar} />}
          </div>
          {/* Au bureau, Intégrations et Réglages gardent la page à droite, comme Ma page (25 octobre 2026, demandé par Lilian) :
              ce qu'on y règle s'y voit, et un clic sur un bloc l'ouvre dans Ma page. Un détail ouvert prend sa place. */}
          {grand && (onglet === 'integrations' || onglet === 'reglages') && (
            <ApercuOnglet compte={compte} reglages={reglages} blocs={blocs} visiteurs={page} tete={teteApercu} ouvrir={b => { choisirOnglet('page'); ouvrirBloc(b); }} />
          )}
        </main>

      </div>
      </PoserFil.Provider>
      </EmplacementEntete.Provider>

      </div>

      <nav className="adm-mobile-nav fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label={l('Sections', 'Sections')}>
        <ul className={`mx-auto grid max-w-md ${COLONNES[onglets.length] ?? 'grid-cols-4'}`}>
          {onglets.map(o => (
            <li key={o.id}>
              <button key={o.id} type="button" onClick={() => naviguer(o.id)} aria-current={onglet === o.id ? 'page' : undefined}
                className={`flex h-14 w-full flex-col items-center justify-center gap-0.5 text-[11.5px] font-medium transition-colors duration-200 ${onglets.length > 4 ? 'max-[359px]:text-[10.5px]' : ''} ${onglet === o.id ? 'font-semibold text-white' : 'text-white/55'}`}>
                <span className="grid h-7 w-12 place-items-center"><Icone nom={o.icone} taille={21} /></span>{o.nom}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {apercu && (
        <div ref={fenetreApercu} className="adm-fondu fixed inset-0 z-40 flex flex-col bg-black/80 backdrop-blur-sm lg:hidden" role="dialog" aria-modal="true" aria-label={l('Aperçu de ta page', 'Preview of your page')}>
          <div key={mobile.source} className="adm-apercu relative min-h-0 flex-1 overflow-y-auto"><PageLiens page={mobile.visite} apercu adresseApercu={mobile.adresse} /></div>
          {/* Sous la page, pas par-dessus : le bouton ne cache jamais le bas de la page. */}
          <div className="flex shrink-0 flex-col items-center gap-2 border-t border-white/[0.08] bg-nuit px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {mobile.outils(false)}
            <button ref={fermerApercu} type="button" onClick={() => setApercu(false)} className={`${classeBouton.principal} w-full max-w-sm`}>{l('Fermer l’aperçu', 'Close preview')}</button>
          </div>
        </div>
      )}

      <Palette ouverte={palette} fermer={() => setPalette(false)} commandes={commandes} />

      {/* Au téléphone, l'éditeur est une feuille du bas ; au bureau, il se déplie dans la rangée du bloc (voir MaPage). */}
      {!grand && editeur}

      {/* Les offres et le retour de Creem s'ouvrent par-dessus l'écran en cours, qu'on retrouve en les fermant. Le message attend
          qu'ils se ferment : posé dessus, il n'aurait pas la main (le focus tourne dans la fenêtre). */}
      {offres && (
        <FenetreOffres onFermer={() => setOffres(null)} abonnement={abonnement} enVente={initial.enVente} pour={offres.pour} vers={offres.vers} apresAchat={offres.suite} joursOfferts={initial.joursOfferts ?? 0} sansGratuit={!!abonnement.sansGratuit}
          ouvrirPaiement={api.ouvrirPaiement} avantDePartir={avantDePartir} apercu={apercuAvec}
          resilier={resilier} ouvrirPortail={api.ouvrirPortail} resiliation={offres.resilier} />
      )}
      {retour && (
        <RetourPaiement achat={retour.achat} etape={retour.etape} action={actionApres(retour.achat)}
          onFermer={() => { retourFerme.current = true; mainApresRetour.current = true; setRetour(null); }} />
      )}

      {fenetreListe && <FenetreListe api={api} onFermer={() => setFenetreListe(false)} onListe={l => setIntegration(l.integration)} />}

      {!offres && !retour && bulle}
    </div>
    </SourceFlux.Provider>
    </ListeBranchee.Provider>
    </FournisseurOffre>
    </DeviseSite.Provider></LangueSite.Provider>
  );
}

/** Copier, collé à l'adresse dans l'en-tête du bureau : « Copié » un instant, et l'étape « Partage ta page » se coche. */
function BoutonAdresse({ adresse }: { adresse: string }) {
  const l = useL();
  const [copie, setCopie] = useState(false);
  async function copier() {
    if (!(await copierTexte(adresse))) return;
    vibrer(8); noterPartage(); setCopie(true); setTimeout(() => setCopie(false), 1800);
  }
  return (
    <button type="button" onClick={copier} aria-label={copie ? l('Adresse copiée', 'Address copied') : l('Copier l’adresse de ta page', 'Copy your page’s address')} className="flex shrink-0 items-center gap-1.5 px-3 text-[13px] font-medium whitespace-nowrap text-white">
      <Icone nom={copie ? 'ui-ok' : 'ui-copier'} taille={15} className="shrink-0" />{copie ? l('Copié', 'Copied') : l('Copier', 'Copy')}
    </button>
  );
}
