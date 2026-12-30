import { useEffect, useRef, useState } from 'react';
import { CONTACT_LEGAL } from '../lib/legal.ts';
import { LIEN_SOURCE } from '../lib/instance.ts';
import type { ApiCles, ApiCourts, ApiDomaine, ApiPages, BilanImport, ComptePage, DomaineCourt, PageDuCompte, Reglages } from '../lib/types.ts';
import { DomainePerso } from './DomainePerso.tsx';
import { MesPages } from './MesPages.tsx';
import { DOMAINES_COURTS, adressePartage, sansSchema, urlPage } from '../lib/types.ts';
import { adresseSaisie } from '../lib/valider.ts';
import { redirectionActive } from '../lib/sorties.ts';
import type { Abonnement as EtatAbonnement, Fonction, Plan } from '../lib/abonnement.ts';
import { OFFRES, accesAbonnement, apresOffre, estPaye, estResilie, montant, offerteAuDessus, planHorsEssai, nomOffre as nomPlan } from '../lib/abonnement.ts';
import type { Langue } from '../lib/types.ts';
import { useDevise, useL, useLangue } from '../accueil/langue.ts';
import { BoutonCopier, BoutonPrincipal, BoutonSecondaire, Champ, Feuille, Groupe, IconeLigne, Interrupteur, Ligne, LigneBascule, LigneLien, Menu, PanneauDetail, Segments, SousPage, classeBouton, classeSaisie, useGrandEcran } from './ui.tsx';
import { Facturation, nomAbonnement, nomApres, nomOffre } from './Facturation.tsx';
import { Etiquette, usePermis } from './offre.tsx';
import { ReglerQR } from './CodeQR.tsx';
import { noterPartage } from './BienDemarrer.tsx';
import { focusAuto } from '../lib/clavier';
import { Icone } from '../components/Icone.tsx';
import { ApiEtMcp } from './ApiEtMcp.tsx';
import { LiensCourts } from './LiensCourts.tsx';

// Une destination unique pour la barre latérale, la recherche et les rubriques tactiles.
// La recherche mène à un interrupteur sans en modifier la valeur.
type Rubrique = 'page' | 'partage' | 'compte' | 'offre';
const RUBRIQUE = {
  pages: 'page', langue: 'page', apps: 'page', utm: 'page', redirection: 'page', importer: 'page', apercu: 'page',
  partage: 'partage', adresse: 'partage', domaine: 'partage', qr: 'partage', courts: 'partage',
  resume: 'compte', donnees: 'compte', api: 'compte', abonnement: 'offre',
} satisfies Record<string, Rubrique>;
export type SousReglage = keyof typeof RUBRIQUE;

const dateLongue = (ms: number, langue: Langue = 'fr') => new Date(ms).toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' });

export function OngletReglages({ reglages, compte, onChange, onDeconnexion, urlExport, supprimerMonCompte, abonnement, onOffres, ouvrirPortail, onResilier, cles, courts, importer, domainePerso, surDomaine, pages, demande, demandeLue, surSous }: {
  /** Une sous-page ou une fenêtre demandée d'ailleurs (barre latérale, palette), ouverte une fois. */
  demande?: SousReglage | 'aucune' | null; demandeLue?: () => void;
  /** Ce qui est ouvert, pour que la barre latérale le montre. */
  surSous?: (s: SousReglage | null) => void;
  reglages: Reglages; compte: ComptePage & { email?: string; plan: Plan }; onChange: (r: Reglages) => void; onDeconnexion: () => void;
  urlExport: string | null; supprimerMonCompte: (confirmation: string) => Promise<{ ok: boolean; message: string; aLaMain?: boolean; page?: boolean }>;
  abonnement: EtatAbonnement;
  /** Les pages de la personne (Premium, ou des pages déjà créées) : la liste, la limite, et de quoi en ajouter ou en changer. */
  pages?: { liste: PageDuCompte[]; max: number; api: ApiPages };
  /** Ouvre les offres par-dessus Réglages ; absent quand le compte ne peut pas s'abonner (compte principal, paiement pas branché). */
  onOffres?: (pour?: Fonction) => void;
  ouvrirPortail: () => Promise<string>;
  /** Ouvre les offres sur « Repasser en Gratuit » : la résiliation se fait dans Hopla, pour la fin de la période payée. */
  onResilier?: () => void;
  /** Les clés d'API, pour l'API et le serveur MCP ; absent dans l'aperçu sans serveur. */
  cles?: ApiCles;
  courts?: ApiCourts;
  /** Relier son propre nom de domaine (Premium) ; absent quand l'instance ne les sert pas ou que l'offre ne le comprend pas. */
  domainePerso?: ApiDomaine;
  /** Le nom de domaine qui répond vient de changer (vide : plus aucun) : l'adresse de la page change partout à l'écran. */
  surDomaine?: (hote: string) => void;
  /** Importer sa page Linktree, Beacons… ; absent dans l'aperçu sans serveur. */
  importer?: (url: string) => Promise<BilanImport>;
}) {
  const l = useL();
  const langue = reglages.langue;
  const devise = useDevise();
  const date = (ms: number) => dateLongue(ms, langue);
  // La page vit sur hopla.page ; on partage son nom court s'il en a choisi un.
  const adresse = urlPage(compte);
  const partage = adressePartage(compte, reglages.domaine);
  const [rubrique, setRubrique] = useState<Rubrique>('page');
  const [pagesVisibles, setPagesVisibles] = useState(false);
  const [cible, setCible] = useState<SousReglage | null>(null);
  const [sous, setSous] = useState<'abonnement' | 'api' | 'courts' | 'domaine' | null>(null);
  const [fenetre, setFenetre] = useState<'apercu' | 'supprimer' | 'redirection' | 'domaine' | 'importer' | 'qr' | null>(null);
  const [portail, setPortail] = useState<'' | 'ouverture' | string>('');
  // Ce qui a ouvert la sous-page reprend le focus quand on en revient (la page se redessine : on le retrouve par son id).
  const ouvreur = useRef('');
  const grand = useGrandEcran();
  const ouvrirSous = (id: string, quoi: 'abonnement' | 'api' | 'courts' | 'domaine' = 'abonnement') => () => { ouvreur.current = id; setSous(quoi); if (!grand) scrollTo({ top: 0 }); };
  function changerRubrique(r: Rubrique) {
    ouvreur.current = '';
    setCible(null);
    setSous(null);
    setRubrique(r);
    scrollTo({ top: 0 });
  }
  useEffect(() => {
    if (!demande) return;
    if (demande === 'aucune') { setSous(null); setFenetre(null); }
    else {
      changerRubrique(RUBRIQUE[demande]);
      setFenetre(null);
      switch (demande) {
        case 'pages': setPagesVisibles(true); setCible('pages'); break;
        case 'adresse': setFenetre('domaine'); break;
        case 'qr': case 'importer': case 'apercu': case 'redirection': setFenetre(demande); break;
        case 'api': case 'abonnement': case 'courts': case 'domaine':
          ouvreur.current = 'reglage-' + demande;
          setSous(demande);
          break;
        default: setCible(demande);
      }
    }
    demandeLue?.();
  }, [demande]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cible) return;
    const ligne = document.getElementById('reglage-' + cible);
    const controle = ligne?.matches('button') ? ligne : ligne?.querySelector<HTMLElement>('button:not([tabindex="-1"]), a');
    controle?.focus({ preventScroll: true });
    ligne?.scrollIntoView({ block: 'center' });
    setCible(null);
  }, [cible]);
  useEffect(() => { surSous?.(sous ?? (fenetre === 'qr' || fenetre === 'importer' ? fenetre : null)); }, [sous, fenetre]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => surSous?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (sous || !ouvreur.current) return;
    const bouton = document.getElementById(ouvreur.current);
    bouton?.focus({ preventScroll: true });
    bouton?.scrollIntoView({ block: 'nearest' });
    ouvreur.current = '';
  }, [sous]);

  const offres = !compte.principal && !!onOffres;
  // Le résumé du lundi fait partie des stats : sans elles, la ligne porte le nom de l'offre et mène aux offres.
  const stats = usePermis('stats');
  const utm = usePermis('utm');
  const rediriger = usePermis('redirection');
  const avecApi = usePermis('api');
  const versAilleurs = redirectionActive(reglages.redirection, Date.now(), adresse);
  const seo = (champs: Partial<Reglages['seo']>) => onChange({ ...reglages, seo: { ...reglages.seo, ...champs } });

  async function versPortail() {
    setPortail('ouverture');
    try { location.href = await ouvrirPortail(); }
    catch (error) { setPortail((error as Error).message || l('Creem ne répond pas. Réessaie dans un instant.', 'Creem isn’t responding. Try again in a moment.')); }
  }

  const facturation = <Facturation abonnement={abonnement} onOffres={offres ? () => onOffres?.() : undefined} ouvrirPortail={ouvrirPortail} onResilier={offres ? onResilier : undefined} />;
  if (sous === 'abonnement' && !grand) return (
    <div className="adm-reglages">
      <SousPage nom={l('Mon abonnement', 'My subscription')} retour={() => setSous(null)} />
      {facturation}
    </div>
  );
  if (sous === 'courts' && !grand) return (
    <div className="adm-reglages">
      <SousPage nom={l('Liens courts', 'Short links')} retour={() => setSous(null)} />
      <LiensCourts api={courts} compte={compte} domaine={reglages.domaine} />
    </div>
  );
  const monDomaine = domainePerso && <DomainePerso api={domainePerso} compte={compte} surDomaine={h => surDomaine?.(h)} />;
  if (sous === 'domaine' && monDomaine && !grand) return (
    <div className="adm-reglages">
      <SousPage nom={l('Mon nom de domaine', 'My domain')} retour={() => setSous(null)} />
      {monDomaine}
    </div>
  );
  if (sous === 'api' && !grand) return (
    <div className="adm-reglages">
      <SousPage nom={l('API et MCP', 'API and MCP')} retour={() => setSous(null)} />
      <ApiEtMcp api={cles} />
    </div>
  );

  const paye = abonnement.payee !== 'gratuit';
  // Une page en plus se supprime seule : le compte, son abonnement et ses autres pages restent.
  const pageEnPlus = !!pages && pages.liste.findIndex(p => p.courante) > 0;
  const resilie = paye && estResilie(abonnement.statut);
  const prix = paye && abonnement.periode ? OFFRES[abonnement.payee].prix[abonnement.periode] : null;
  // Une offre offerte depuis Comptes passe devant ce qu'on paie : sa fin se lit, puis l'abonnement s'il y en a un.
  const offerte = offerteAuDessus(abonnement);
  // Gérer son abonnement tant qu'il y en a un ; ses factures dès qu'on a payé une fois, même revenu en Gratuit.
  const acces = accesAbonnement(abonnement);
  const titreSeo = reglages.seo.titre || reglages.profil.nom;
  const descriptionSeo = reglages.seo.description || reglages.profil.bio;

  const identite = (
    <>
      {reglages.profil.avatar && <img src={reglages.profil.avatar} alt="" className="size-10 shrink-0 rounded-full object-cover" />}
      <span className="min-w-0 flex-1">
        <strong className="block truncate" translate="no">{reglages.profil.nom || compte.pseudo}</strong>
        {pages
          ? <span className="flex items-center gap-1 text-[13px] text-bleu">{l('Mes pages', 'My pages')} · {pages.liste.length}/{pages.max}<Icone nom="ui-chevron" taille={14} className={pagesVisibles ? 'rotate-180' : ''} /></span>
          : <span className="block truncate text-[13px] text-white/60" translate="no">{sansSchema(partage)}</span>}
      </span>
    </>
  );
  const rubriques: { id: Rubrique; nom: string }[] = [
    { id: 'page', nom: 'Page' }, { id: 'partage', nom: l('Partage', 'Sharing') }, { id: 'compte', nom: l('Compte', 'Account') },
  ];
  if (offres) rubriques.push({ id: 'offre', nom: l('Offre', 'Plan') });

  return (
    <div className="adm-reglages adm-preferences">
      <div className="adm-rubriques">
        <Segments souple label={l('Rubrique des réglages', 'Settings category')} options={rubriques} valeur={rubrique} onChange={changerRubrique} />
      </div>
      {rubrique === 'page' && (
        <>
          <div className="adm-identite">
            {pages ? (
              <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left" id="reglage-pages"
                aria-expanded={pagesVisibles} onClick={() => setPagesVisibles(v => !v)}>{identite}</button>
            ) : identite}
            <BoutonCopier compact texte={partage} label={l('Copier l’adresse de ta page', 'Copy your page’s address')} onCopie={noterPartage} />
            <button type="button" className={classeBouton.icone} onClick={() => setFenetre('qr')} aria-haspopup="dialog" aria-label={l('Mon QR code', 'My QR code')}>
              <Icone nom="nav-qr" taille={20} />
            </button>
          </div>
          {pages && pagesVisibles && <MesPages pages={pages.liste} max={pages.max} api={pages.api} />}
          <Groupe titre={l('Préférences', 'Preferences')}>
            <Ligne id="reglage-langue" icone="nav-langue" nom={l('Langue', 'Language')}>
              <Segments label="Langue · Language" valeur={reglages.langue} onChange={langue => onChange({ ...reglages, langue })}
                options={[{ id: 'en', nom: 'English' }, { id: 'fr', nom: 'Français' }]} />
            </Ligne>
            <LigneLien icone="nav-seo" nom={l('Référencement et aperçu', 'SEO and link preview')} onClick={() => setFenetre('apercu')}
              valeur={<span title={[titreSeo, descriptionSeo].filter(Boolean).join(' · ') || undefined}>{[titreSeo, descriptionSeo].filter(Boolean).join(' · ') || l('Rien pour l’instant', 'Nothing yet')}</span>} />
            {importer && <LigneLien nom={l('Importer ma page', 'Import my page')} icone="nav-importer"
              onClick={() => setFenetre('importer')} label={l('Importer ma page depuis Linktree, Beacons ou un autre service', 'Import my page from Linktree, Beacons or another service')} />}
          </Groupe>
          <Groupe titre={l('Liens et suivi', 'Links and tracking')}>
            <LigneBascule id="reglage-apps" icone="nav-apps" nom={l('Ouvrir les liens dans leurs apps', 'Open links in their apps')} valeur={l('Instagram, YouTube, Spotify…', 'Instagram, YouTube, Spotify…')} actif={reglages.ouvrirApps} changer={v => onChange({ ...reglages, ouvrirApps: v })} />
            {/* Starter : sans l'offre, pas d'interrupteur qui ne ferait rien, son nom et le chemin vers les offres. */}
            {utm
              ? <LigneBascule id="reglage-utm" icone="nav-utm" nom={l('Suivi UTM', 'UTM tracking')} valeur={l('Identifier les visites depuis Hopla', 'Identify visits from Hopla')} actif={reglages.utm} changer={v => onChange({ ...reglages, utm: v })} />
              : <LigneLien id="reglage-utm" icone="nav-utm" nom={l('Suivi UTM', 'UTM tracking')} apres={<Etiquette fonction="utm" />} onClick={offres ? () => onOffres?.('utm') : undefined}
                  label={offres ? l('Suivi UTM sur mes liens, avec Starter : voir les offres', 'UTM tracking on my links, with Starter: see plans') : undefined} />}
            {rediriger ? (
              <LigneLien icone="nav-redirection" nom={l('Redirection', 'Redirect')} onClick={() => setFenetre('redirection')}
                valeur={versAilleurs ? <span className="font-medium text-bleu">{resumeRedirection(versAilleurs, reglages.redirection.fin, true, langue)}</span> : l('Aucune', 'None')} />
            ) : (
              <LigneLien icone="nav-redirection" nom={l('Redirection', 'Redirect')} apres={<Etiquette fonction="redirection" />} onClick={offres ? () => onOffres?.('redirection') : undefined}
                label={offres ? l('Redirection, avec Starter : voir les offres', 'Redirect, with Starter: see plans') : undefined} />
            )}
          </Groupe>
        </>
      )}

      {rubrique === 'partage' && (
        <>
          <Groupe titre={l('Adresse publique', 'Public address')}>
            <Ligne icone="nav-page" nom={l('Mon lien', 'My link')} valeur={<span translate="no">{sansSchema(partage)}</span>}>
              <BoutonCopier texte={partage} label={l('Copier l’adresse de ta page', 'Copy your page’s address')} onCopie={noterPartage} />
            </Ligne>
            {/* Sur son propre nom de domaine, il n'y a plus de nom court à choisir. */}
            {!compte.domaine && <LigneLien icone="nav-domaine" nom={l('Domaine de partage', 'Sharing domain')} valeur={<span translate="no">{reglages.domaine || sansSchema(adresse).split('/')[0]}</span>}
              onClick={() => setFenetre('domaine')} label={l('Choisir le nom de domaine de mon adresse', 'Choose the domain of my address')} />}
            {domainePerso && <LigneLien id="reglage-domaine" icone="nav-domaine" nom={l('Domaine personnalisé', 'Custom domain')} valeur={compte.domaine ? <span translate="no">{compte.domaine}</span> : l('Utiliser mon propre domaine', 'Use my own domain')}
              courant={sous === 'domaine'} onClick={ouvrirSous('reglage-domaine', 'domaine')} />}
          </Groupe>
          <Groupe titre={l('Outils de partage', 'Sharing tools')}>
            {courts && <LigneLien id="reglage-courts" icone="nav-courts" nom={l('Liens courts', 'Short links')} valeur={l('Créer une adresse et suivre ses clics', 'Create a link and track its clicks')}
              courant={sous === 'courts'} onClick={ouvrirSous('reglage-courts', 'courts')} />}
            <LigneLien id="reglage-qr" icone="nav-qr" nom="QR code" valeur={l('Personnaliser et télécharger', 'Customize and download')} onClick={() => setFenetre('qr')}
              label={l('Régler et télécharger mon QR code', 'Customize and download my QR code')} />
            <LigneBascule id="reglage-partage" icone="nav-partager" nom={l('Bouton Partager sur ma page', 'Share button on my page')} actif={reglages.partage} changer={v => onChange({ ...reglages, partage: v })} />
          </Groupe>
        </>
      )}

      {rubrique === 'compte' && (
        <>
          <Groupe titre={l('Informations et notifications', 'Details and notifications')}>
            {compte.email && <Ligne icone="nav-courriel" nom={l('Adresse de connexion', 'Sign-in email')} valeur={compte.email} />}
            {stats
              ? <LigneBascule id="reglage-resume" icone="nav-resume" nom={l('Résumé du lundi', 'Monday digest')} valeur={l('Recevoir mes statistiques par e-mail', 'Get my analytics by email')} actif={reglages.resumeHebdo} changer={v => onChange({ ...reglages, resumeHebdo: v })} />
              // Réservée : pas d'interrupteur qui ne ferait rien, l'offre qui la débloque à la place, et le chemin vers les offres.
              : <LigneLien id="reglage-resume" icone="nav-resume" nom={l('Résumé du lundi', 'Monday digest')} apres={<Etiquette fonction="stats" />} onClick={offres ? () => onOffres?.('stats') : undefined}
                  label={offres ? l('Mes stats par e-mail chaque lundi, avec Starter : voir les offres', 'My analytics by email every Monday, with Starter: see plans') : undefined} />}
            <Ligne id="reglage-donnees" icone="nav-donnees" nom={l('Mes données', 'My data')} valeur={urlExport ? undefined : l('Pas dans l’aperçu', 'Not in the preview')}>
              {urlExport && <a href={urlExport} download className={classeBouton.secondaire} aria-label={l('Télécharger mes données', 'Download my data')}>{l('Télécharger', 'Download')}</a>}
            </Ligne>
          </Groupe>
          <Groupe titre={l('Accès et assistance', 'Access and support')}>
            {/* L'API et le serveur MCP (28 octobre 2026) : la sous-page s'ouvre aussi sans Pro, pour révoquer une clé déjà créée. Au bureau, la barre latérale y mène. */}
            <LigneLien id="reglage-api" icone="nav-api" nom={l('API et MCP', 'API and MCP')} valeur={l('Gérer mes clés d’accès', 'Manage my access keys')} apres={avecApi ? undefined : <Etiquette fonction="api" />}
              courant={sous === 'api'} onClick={ouvrirSous('reglage-api', 'api')} />
            {/* L'aide et les textes légaux, repliés dans un menu (11 novembre 2026, demandé par Lilian : « condense dans des menus »). */}
            <Menu label={l('Aide et mentions légales', 'Help and legal')} aligne="droite" haut className="adm-ligne adm-ligne-lien w-full" elements={[
              { nom: l('Écrire à Hopla', 'Write to Hopla'), icone: 'nav-courriel', action: () => { location.href = `mailto:${CONTACT_LEGAL}?subject=${encodeURIComponent(l('Hopla : une question', 'Hopla: a question'))}`; } },
              { nom: l('Conditions d’utilisation', 'Terms of use'), icone: 'nav-legal', action: () => { open(l('/legal/cgu', '/legal/terms'), '_blank', 'noopener'); } },
              { nom: l('Confidentialité', 'Privacy'), icone: 'nav-legal', action: () => { open(l('/legal/confidentialite', '/legal/privacy'), '_blank', 'noopener'); } },
              { nom: l('Accord de traitement', 'Data processing agreement'), icone: 'nav-legal', action: () => { open(l('/legal/traitement-des-donnees', '/legal/data-processing'), '_blank', 'noopener'); } },
              ...(LIEN_SOURCE ? [{ nom: l('Code source', 'Source code'), icone: 'nav-source', action: () => { open(LIEN_SOURCE!, '_blank', 'noopener'); } }] : []),
            ]}>
              <IconeLigne nom="nav-aide" />
              <span className="adm-ligne-texte"><span className="adm-ligne-nom">{l('Aide et mentions légales', 'Help and legal')}</span></span>
              <Icone nom="nav-chevron" taille={14} className="shrink-0 rotate-90 text-[#6b6b65] bureau:-mr-1" />
            </Menu>
          </Groupe>
          <BoutonSecondaire onClick={onDeconnexion} className="w-full lg:hidden">{l('Me déconnecter', 'Sign out')}</BoutonSecondaire>
          {!compte.principal && (
            <button type="button" onClick={() => setFenetre('supprimer')} aria-haspopup="dialog"
              className="min-h-11 self-start text-[14px] font-medium text-red-300 hover:underline">
              {pageEnPlus ? l('Supprimer cette page', 'Delete this page') : l('Supprimer mon compte', 'Delete my account')}
            </button>
          )}
        </>
      )}

      {offres && rubrique === 'offre' && (
        <Groupe titre={l('Abonnement', 'Subscription')}>
          <Ligne icone="nav-offre" nom={l('Offre', 'Plan')} valeur={<strong>{nomOffre(abonnement, langue)}</strong>}>
            {!resilie && <BoutonSecondaire onClick={() => onOffres?.()} aria-haspopup="dialog">{paye ? l('Changer d’offre', 'Change plan') : l('Voir les offres', 'See plans')}</BoutonSecondaire>}
          </Ligne>
          {/* L'essai de Pro : sa fin, et ce que la page garde ensuite. */}
          {abonnement.essai && (
            <Ligne icone="nav-essai" nom={l('Fin de l’essai', 'Trial ends')} valeur={<span className="tabular-nums">{`${date(abonnement.essai)}, ${l('puis', 'then')} ${nomPlan(planHorsEssai(abonnement), langue)}`}</span>} />
          )}
          {offerte && (
            <Ligne icone="nav-essai" nom={l('Fin de l’offre', 'Plan ends')} valeur={<span className="tabular-nums">{offerte.jusqu ? `${date(offerte.jusqu)}, ${l('puis', 'then')} ${nomPlan(apresOffre(abonnement), langue)}` : l('Sans limite de durée', 'No end date')}</span>} />
          )}
          {offerte && paye && <Ligne icone="nav-abonnement" nom={l('Abonnement', 'Subscription')} valeur={nomAbonnement(abonnement, langue)} />}
          {paye && abonnement.statut === 'past_due' ? (
            <Ligne icone="nav-alerte" nom={l('Paiement', 'Payment')} valeur={<span data-alerte="">{l('Le dernier paiement n’est pas passé', 'The last payment didn’t go through')}</span>}>
              {abonnement.portail && <BoutonSecondaire onClick={versPortail} disabled={portail === 'ouverture'}>{l('Mettre à jour ma carte', 'Update my card')}</BoutonSecondaire>}
            </Ligne>
          ) : paye && abonnement.finPeriode ? (
            <Ligne icone="nav-echeance" nom={resilie ? (offerte ? l('Fin de l’abonnement', 'Subscription ends') : l('Fin de l’offre', 'Plan ends')) : l('Prochaine échéance', 'Next payment')}
              valeur={<span className="tabular-nums">{resilie ? (offerte ? date(abonnement.finPeriode) : `${date(abonnement.finPeriode)}, ${l('puis', 'then')} ${nomApres(abonnement, abonnement.finPeriode, langue)}`) : `${date(abonnement.finPeriode)}${prix ? ` · ${montant(prix, langue, devise)}` : ''}`}</span>} />
          ) : null}
          {acces.gerer && <LigneLien id="reglage-abonnement" icone="nav-abonnement" nom={l('Gérer mon abonnement', 'Manage my subscription')} courant={sous === 'abonnement'} onClick={ouvrirSous('reglage-abonnement')} />}
          {acces.factures && (
            <LigneLien icone="nav-factures" nom={l('Mes factures', 'My invoices')} externe onClick={versPortail} disabled={portail === 'ouverture'} label={l('Mes factures, chez Creem', 'My invoices, at Creem')} />
          )}
        </Groupe>
      )}
      {portail && portail !== 'ouverture' && <p role="alert" className="-mt-3 text-[13.5px] text-red-300">{portail}</p>}

      {sous === 'abonnement' && (
        <PanneauDetail titre={l('Mon abonnement', 'My subscription')} fermer={() => setSous(null)}>
          <div className="adm-reglages">{facturation}</div>
        </PanneauDetail>
      )}
      {sous === 'courts' && (
        <PanneauDetail titre={l('Liens courts', 'Short links')} fermer={() => setSous(null)}>
          <div className="adm-reglages"><LiensCourts api={courts} compte={compte} domaine={reglages.domaine} /></div>
        </PanneauDetail>
      )}
      {sous === 'domaine' && monDomaine && (
        <PanneauDetail titre={l('Mon nom de domaine', 'My domain')} fermer={() => setSous(null)}>
          <div className="adm-reglages">{monDomaine}</div>
        </PanneauDetail>
      )}
      {sous === 'api' && (
        <PanneauDetail titre={l('API et MCP', 'API and MCP')} fermer={() => setSous(null)}>
          <div className="adm-reglages"><ApiEtMcp api={cles} /></div>
        </PanneauDetail>
      )}
      <Feuille ouverte={fenetre === 'apercu'} onFermer={() => setFenetre(null)} titre={l('Aperçu dans Google et les réseaux', 'Preview in Google and on social media')}
        pied={fermer => <div className="flex justify-end"><BoutonPrincipal onClick={() => fermer()} className="w-full sm:w-auto">{l('Terminé', 'Done')}</BoutonPrincipal></div>}>
        <div className="flex flex-col gap-4">
          {/* Ce que ces deux champs deviennent : la carte qu'affichent Google, WhatsApp ou iMessage quand on partage ta page. */}
          <div className="w-full overflow-hidden rounded-[12px] border border-[#e3e3df] bg-[#fafaf9]" aria-hidden="true">
            {reglages.profil.avatar && <img src={reglages.profil.avatar} alt="" className="aspect-[1.91/1] w-full object-cover" />}
            <div className="px-3.5 py-2.5">
              <span className="block text-[12px] text-white/55" translate="no">{sansSchema(adresse).split('/')[0]}</span>
              <span className="block truncate text-[14.5px] font-semibold text-white">{titreSeo}</span>
              <span className="line-clamp-2 text-[13px] leading-snug text-white/60">{descriptionSeo}</span>
            </div>
          </div>
          <Champ label={l('Titre', 'Title')} aide={l(`${reglages.seo.titre.length}/60 caractères conseillés. Vide : ton nom.`, `${reglages.seo.titre.length}/60 characters recommended. Empty: your name.`)}>
            <input className={classeSaisie} value={reglages.seo.titre} maxLength={80} placeholder={reglages.profil.nom} onChange={e => seo({ titre: e.target.value })} />
          </Champ>
          <Champ label="Description" aide={l(`${reglages.seo.description.length}/160 caractères conseillés. Vide : ta bio.`, `${reglages.seo.description.length}/160 characters recommended. Empty: your bio.`)}>
            <textarea rows={3} className={classeSaisie} value={reglages.seo.description} maxLength={200} placeholder={reglages.profil.bio} onChange={e => seo({ description: e.target.value })} />
          </Champ>
          {compte.principal
            ? <Interrupteur label={l('Page visible par Google', 'Page visible to Google')} actif={reglages.seo.indexable} onChange={v => seo({ indexable: v })} />
            : <p className="text-[13px] leading-snug text-white/60">{l('Pas dans Google pendant la bêta : ces mots servent aux aperçus de ton lien.', 'Not in Google during the beta: these words are for your link’s previews.')}</p>}
        </div>
      </Feuille>

      <Feuille petite ouverte={fenetre === 'domaine'} onFermer={() => setFenetre(null)} titre={l('Domaine', 'Domain')}>
        {fermer => <ChoixDomaine compte={compte} valeur={reglages.domaine} choisir={d => { onChange({ ...reglages, domaine: d }); fermer(); }} />}
      </Feuille>

      <Feuille petite ouverte={fenetre === 'qr'} onFermer={() => setFenetre(null)} titre={l('Mon QR code', 'My QR code')}>
        {() => <ReglerQR adresse={partage} pseudo={compte.pseudo} avatar={reglages.profil.avatar} />}
      </Feuille>

      {importer && (
        <Feuille petite ouverte={fenetre === 'importer'} onFermer={() => setFenetre(null)} titre={l('Importer ma page', 'Import my page')}>
          {fermer => <ImporterPage importer={importer} fermer={() => fermer()} />}
        </Feuille>
      )}

      <Feuille petite ouverte={fenetre === 'redirection'} onFermer={() => setFenetre(null)} titre={l('Rediriger ma page', 'Redirect my page')}>
        {fermer => <Redirection valeur={versAilleurs ? reglages.redirection : { url: '', fin: '' }} ici={adresse}
          poser={r => { onChange({ ...reglages, redirection: r }); fermer(); }} annuler={() => fermer()} />}
      </Feuille>

      {!compte.principal && (
        <Feuille petite ouverte={fenetre === 'supprimer'} onFermer={() => setFenetre(null)} titre={pageEnPlus ? l('Supprimer cette page', 'Delete this page') : l('Supprimer mon compte', 'Delete my account')}>
          {fermer => <SupprimerCompte pseudo={compte.pseudo} autresPages={pageEnPlus ? -1 : (pages?.liste.length ?? 1) - 1}
            abonnement={!pageEnPlus && paye && estPaye(abonnement) ? { nom: nomPlan(abonnement.payee, langue), resilie, fin: abonnement.finPeriode } : null}
            supprimerMonCompte={supprimerMonCompte} annuler={() => fermer()} />}
        </Feuille>
      )}
    </div>
  );
}

/**
 * Le nom de l'adresse à partager (24 octobre 2026, demandé par Lilian) : hopla.page, ou un nom plus court. Toutes les
 * adresses mènent à la même page, et les anciennes continuent de marcher : changer ne casse aucun lien déjà posé.
 */
function ChoixDomaine({ compte, valeur, choisir }: { compte: ComptePage; valeur: DomaineCourt | ''; choisir: (d: DomaineCourt | '') => void }) {
  const l = useL();
  const choix: (DomaineCourt | '')[] = ['', ...DOMAINES_COURTS];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] leading-snug text-white/75">{l('Toutes mènent à ta page, et tes liens déjà partagés marchent toujours.', 'They all lead to your page, and links you’ve shared keep working.')}</p>
      <div role="radiogroup" aria-label={l('Nom de domaine', 'Domain name')} className="flex flex-col">
        {choix.map(d => {
          const pris = d === valeur;
          return (
            <button key={d || 'hopla'} type="button" role="radio" aria-checked={pris} onClick={() => choisir(d)}
              className={`flex min-h-12 items-center justify-between gap-3 border-b border-white/10 text-left text-[15px] last:border-b-0 ${pris ? 'font-medium text-bleu' : 'text-white'}`}>
              <span translate="no">{sansSchema(adressePartage(compte, d))}</span>
              {pris && <Icone nom="ui-ok" taille={16} className="shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** « Vers monsite.fr, jusqu’au 30 octobre » : où part la page, et jusqu'à quand ; `court`, le site seul, pour la ligne de Réglages. */
export function resumeRedirection(url: string, fin: string, court = false, langue: Langue = 'fr') {
  const site = (court ? new URL(url).hostname : sansSchema(url)).replace(/^www\./, '').replace(/\/$/, '');
  const jour = fin ? new Date(fin).toLocaleDateString(langue === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'long' }) : '';
  return langue === 'fr' ? `Vers ${site}${jour ? `, jusqu’au ${jour}` : ''}` : `To ${site}${jour ? `, until ${jour}` : ''}`;
}

/** Une date ISO vers la valeur d'un `<input type="datetime-local">`, en heure locale. */
const versLocal = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * Toute la page renvoie vers une adresse (Starter, rattrapé de Linktree le 24 octobre 2026) : un lancement, une sortie,
 * une vidéo du jour. Jusqu'à une date, ou jusqu'à ce qu'on l'arrête. L'adresse de la page elle-même ferait tourner le
 * visiteur en rond : refusée.
 */
/**
 * Importer sa page d'ailleurs (10 novembre 2026, d'après Taap.it) : on colle son adresse Linktree, Beacons… et ses
 * liens arrivent sous ceux de la page, dans leur ordre, avec ses réseaux, et son nom, sa bio et sa photo si la page
 * n'en a pas encore. Rien n'est remplacé ni effacé.
 */
export function ImporterPage({ importer, fermer }: { importer: (url: string) => Promise<BilanImport>; fermer: () => void }) {
  const l = useL();
  const [url, setUrl] = useState('');
  const [etat, setEtat] = useState<'' | 'lecture' | BilanImport>('');
  const [erreur, setErreur] = useState('');
  async function lancer() {
    const propre = adresseSaisie(url);
    if (!/^https?:/.test(propre)) { setErreur(l('Colle l’adresse de ta page, par exemple linktr.ee/tonnom', 'Paste your page’s address, for example linktr.ee/yourname')); return; }
    setEtat('lecture'); setErreur('');
    try { setEtat(await importer(propre)); }
    catch (e) { setEtat(''); setErreur((e as Error).message || l('Impossible de lire cette page.', 'Couldn’t read this page.')); }
  }
  if (etat && etat !== 'lecture') {
    const parties = [
      etat.liens ? l(`${etat.liens} lien${etat.liens > 1 ? 's' : ''}`, `${etat.liens} link${etat.liens > 1 ? 's' : ''}`) : '',
      etat.reseaux ? l(`${etat.reseaux} réseau${etat.reseaux > 1 ? 'x' : ''}`, `${etat.reseaux} social network${etat.reseaux > 1 ? 's' : ''}`) : '',
      etat.profil ? l('ton profil', 'your profile') : '',
    ].filter(Boolean);
    return (
      <div className="flex flex-col gap-4 pb-1" role="status">
        <p className="text-[15px] font-semibold text-white">{parties.length ? l(`C’est fait : ${parties.join(', ')}.`, `Done: ${parties.join(', ')}.`) : l('Rien de nouveau : ta page avait déjà tout.', 'Nothing new: your page already had everything.')}</p>
        <p className="text-[14px] leading-snug text-white/75">
          {etat.liens ? l('Les liens sont en bas de ta page, dans leur ordre. ', 'The links are at the bottom of your page, in their order. ') : ''}
          {etat.dejaLa ? l(`${etat.dejaLa} étai${etat.dejaLa > 1 ? 'ent' : 't'} déjà sur ta page.`, `${etat.dejaLa} ${etat.dejaLa > 1 ? 'were' : 'was'} already on your page.`) : ''}
        </p>
        <div className="flex justify-end"><BoutonPrincipal onClick={fermer}>{l('Voir ma page', 'See my page')}</BoutonPrincipal></div>
      </div>
    );
  }
  return (
    <form noValidate onSubmit={e => { e.preventDefault(); void lancer(); }} className="flex flex-col gap-4 pb-1">
      <p className="text-[14px] leading-snug text-white/75">{l('Liens, réseaux, nom, bio et photo. Rien n’est effacé.', 'Links, socials, name, bio and photo. Nothing is erased.')}</p>
      <Champ label={l('L’adresse de ta page', 'Your page’s address')} erreur={erreur || undefined}>
        <input className={classeSaisie} type="url" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} placeholder="linktr.ee/…"
          onChange={e => { setUrl(e.target.value); setErreur(''); }} autoFocus={focusAuto()} disabled={etat === 'lecture'} />
      </Champ>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={fermer} className={classeBouton.discret}>{l('Annuler', 'Cancel')}</button>
        <button type="submit" disabled={!url.trim() || etat === 'lecture'} className={classeBouton.principal}>{etat === 'lecture' ? l('Lecture…', 'Reading…') : l('Importer', 'Import')}</button>
      </div>
    </form>
  );
}

function Redirection({ valeur, ici, poser, annuler }: { valeur: Reglages['redirection']; ici: string; poser: (r: Reglages['redirection']) => void; annuler: () => void }) {
  const l = useL();
  const [url, setUrl] = useState(valeur.url);
  const [fin, setFin] = useState(versLocal(valeur.fin));
  const [erreur, setErreur] = useState('');
  const [erreurFin, setErreurFin] = useState('');
  function valider() {
    const propre = adresseSaisie(url);
    if (!/^https?:/.test(propre)) { setErreur(l('Cette adresse n’a pas l’air complète, par exemple monsite.fr/lancement', 'This address doesn’t look complete, for example mysite.com/launch')); return; }
    if (!redirectionActive({ url: propre, fin: '' }, Date.now(), ici)) { setErreur(l('C’est l’adresse de ta page : choisis-en une autre.', 'That’s your page’s address: pick another one.')); return; }
    const iso = fin ? new Date(fin).toISOString() : '';
    if (iso && Date.parse(iso) <= Date.now()) { setErreurFin(l('Cette date est déjà passée.', 'This date has already passed.')); return; }
    poser({ url: propre, fin: iso });
  }
  return (
    // `noValidate` : « monsite.fr » se tape sans https://, Hopla le complète ; le navigateur, lui, le refuserait.
    <form noValidate onSubmit={e => { e.preventDefault(); valider(); }} className="flex flex-col gap-4 pb-1">
      <p className="text-[14px] leading-snug text-white/75">{l('Tes visiteurs partent tout de suite vers cette adresse, sans voir ta page.', 'Your visitors go straight to this address, without seeing your page.')}</p>
      <Champ label={l('URL de destination', 'Destination URL')} erreur={erreur || undefined}>
        <input className={classeSaisie} type="url" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} placeholder={l('monsite.fr/lancement', 'mysite.com/launch')}
          onChange={e => { setUrl(e.target.value); setErreur(''); }} autoFocus={focusAuto()} />
      </Champ>
      <Champ label={l('Jusqu’au (facultatif)', 'Until (optional)')} erreur={erreurFin || undefined} aide={fin ? undefined : l('Vide : jusqu’à ce que tu l’arrêtes.', 'Empty: until you stop it.')}>
        <input className={classeSaisie} type="datetime-local" value={fin} min={versLocal(new Date().toISOString())} onChange={e => { setFin(e.target.value); setErreurFin(''); }} />
      </Champ>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {valeur.url
          ? <button type="button" onClick={() => poser({ url: '', fin: '' })} className={`${classeBouton.discret} mr-auto !text-red-300`}>{l('Arrêter la redirection', 'Stop the redirect')}</button>
          : <button type="button" onClick={annuler} className={classeBouton.discret}>{l('Annuler', 'Cancel')}</button>}
        <button type="submit" disabled={!url.trim()} className={classeBouton.principal}>{valeur.url ? l('Enregistrer', 'Save') : l('Rediriger', 'Redirect')}</button>
      </div>
    </form>
  );
}

/**
 * Tout effacer, pour de bon : le pseudo tapé en entier confirme. Un abonnement en cours est résilié avec, tout de
 * suite (voir `server/suppression.ts`) ; si Creem ne l'a pas confirmé, on le dit avant de quitter le back office.
 */
function SupprimerCompte({ pseudo, abonnement, autresPages, supprimerMonCompte, annuler }: {
  pseudo: string; abonnement: { nom: string; resilie: boolean; fin: number | null } | null;
  /** Les pages en plus du compte, qui partent avec lui ; -1 quand on supprime une page en plus, seule. */
  autresPages: number;
  supprimerMonCompte: (confirmation: string) => Promise<{ ok: boolean; message: string; aLaMain?: boolean; page?: boolean }>; annuler: () => void;
}) {
  const l = useL();
  const langue = useLangue();
  const [saisie, setSaisie] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [fin, setFin] = useState('');
  // Le compte n'existe plus : fermer la fenêtre, d'un geste ou d'un autre, quitte le back office.
  const supprime = useRef(false);
  useEffect(() => () => { if (supprime.current) location.replace('/'); }, []);
  async function supprimer() {
    setEnvoi(true);
    setErreur('');
    try {
      const r = await supprimerMonCompte(saisie);
      if (r.ok && r.aLaMain) { supprime.current = true; setFin(r.message); return; }
      // Une page en plus : le back office revient sur la première page du compte.
      if (r.ok && r.page) { location.assign(location.pathname); return; }
      if (r.ok) { location.replace('/'); return; }
      setErreur(r.message);
    } catch { setErreur(l('Le serveur ne répond pas. Réessaie dans un instant.', 'The server isn’t responding. Try again in a moment.')); }
    setEnvoi(false);
  }
  if (fin) return (
    <div className="flex flex-col gap-4 pb-1">
      <p role="status" className="text-[14px] leading-snug text-white/75">{fin}</p>
      <div className="flex justify-end"><button type="button" onClick={() => location.replace('/')} className={classeBouton.principal}>{l('Terminé', 'Done')}</button></div>
    </div>
  );
  return (
    <form onSubmit={e => { e.preventDefault(); if (saisie.trim().toLowerCase() === pseudo) void supprimer(); }} className="flex flex-col gap-4 pb-1">
      <p className="text-[14px] leading-snug text-white/75">{l('Ta page disparaît tout de suite, avec tes liens, tes images et tes statistiques. Rien ne se récupère.', 'Your page disappears right away, with your links, images and analytics. Nothing can be recovered.')}</p>
      {autresPages < 0 && <p className="text-[14px] leading-snug text-white/75">{l('Ton compte, ton offre et tes autres pages restent.', 'Your account, your plan and your other pages stay.')}</p>}
      {autresPages > 0 && <p className="text-[14px] font-medium leading-snug text-amber-200">{autresPages > 1 ? l(`Tes ${autresPages} autres pages partent avec ton compte.`, `Your ${autresPages} other pages go with your account.`) : l('Ton autre page part avec ton compte.', 'Your other page goes with your account.')}</p>}
      {/* L'abonnement s'arrête avec la page : plus rien n'est prélevé pour une page qui n'existe plus. */}
      {abonnement && (
        <p className="text-[14px] font-medium leading-snug text-amber-200">
          {abonnement.resilie
            ? l(`Ton offre ${abonnement.nom} s’arrête avec, sans attendre ${abonnement.fin ? `le ${dateLongue(abonnement.fin)}` : 'la fin de la période payée'}. Tes factures restent chez Creem.`,
              `Your ${abonnement.nom} plan ends with it, without waiting for ${abonnement.fin ? dateLongue(abonnement.fin, langue) : 'the end of the paid period'}. Your invoices stay at Creem.`)
            : l(`Ton abonnement ${abonnement.nom} est résilié avec, tout de suite : plus aucun prélèvement, sans remboursement automatique des jours déjà payés. Tes factures restent chez Creem.`,
              `Your ${abonnement.nom} subscription is canceled with it, right away: no more charges, and no automatic refund of days already paid. Your invoices stay at Creem.`)}
        </p>
      )}
      <Champ label={l(`Pour confirmer, tape ton pseudo, ${pseudo}`, `To confirm, type your username, ${pseudo}`)} erreur={erreur || undefined}>
        <input className={classeSaisie} value={saisie} onChange={e => setSaisie(e.target.value)} autoFocus={focusAuto()} autoCapitalize="none" autoComplete="off" spellCheck={false} />
      </Champ>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={annuler} className={classeBouton.discret}>{l('Annuler', 'Cancel')}</button>
        <button type="submit" disabled={envoi || saisie.trim().toLowerCase() !== pseudo} className={classeBouton.danger}>{envoi ? l('Suppression…', 'Deleting…') : l('Supprimer définitivement', 'Delete for good')}</button>
      </div>
    </form>
  );
}
