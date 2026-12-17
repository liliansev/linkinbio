import { BoutonPrincipal, classeBouton } from './ui.tsx';
import { Marque } from './Marque.tsx';
import { useL } from '../accueil/langue.ts';

/*
 * La carte à l'inscription (17 décembre 2026, demandé par Lilian : « on demande la carte directement […] ils ont une
 * semaine gratuite », pour écarter les comptes douteux). Après les CGU, un compte neuf choisit une offre et laisse sa
 * carte chez Creem avant toute chose : sa page n'est pas en ligne d'ici là. Ses premiers jours sont offerts, et il peut
 * résilier avant qu'ils finissent. Un compte dont l'abonnement s'est arrêté revient ici aussi : rien n'est effacé.
 */
export function CarteInscription({ joursOfferts, deja, voirOffres, deconnexion }: {
  /** Les jours offerts que portent les offres (0 : Creem n'en a pas encore, on n'en promet pas). */
  joursOfferts: number;
  /** Le compte a déjà eu un abonnement, arrêté depuis. */
  deja: boolean;
  voirOffres: () => void;
  deconnexion: () => void;
}) {
  const l = useL();
  const offerts = joursOfferts > 0;
  return (
    <main className="adm adm-shell adm-entree grid min-h-dvh place-items-center px-5 py-10 font-sans text-white antialiased">
      <div className="adm-onglet w-full max-w-[420px]">
        <Marque className="mb-8 justify-center" surBleu />
        <div className="adm-card p-6 sm:p-8">
          <h1 className="adm-titre">
            {deja ? l('Ta page attend une offre', 'Your page is waiting for a plan')
              : offerts ? l(`Choisis ton offre, ${joursOfferts} jours offerts`, `Choose your plan, ${joursOfferts} days free`) : l('Choisis ton offre', 'Choose your plan')}
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-white/65">
            {deja
              ? l('Ton abonnement s’est arrêté, et ta page n’est plus en ligne. Rien n’est effacé : reprends une offre et elle revient telle quelle.', 'Your subscription has ended and your page is offline. Nothing is deleted: pick a plan and it comes back as it was.')
              : offerts
                ? l(`Nous demandons une carte à l’inscription pour garder Hopla sans faux comptes. Rien n’est prélevé pendant ${joursOfferts} jours, et tu peux résilier d’ici là sans rien payer.`, `We ask for a card when you sign up to keep Hopla free of fake accounts. Nothing is charged for ${joursOfferts} days, and you can cancel before then at no cost.`)
                : l('Nous demandons une carte à l’inscription pour garder Hopla sans faux comptes. Ta page se met en ligne dès que ton offre est prise.', 'We ask for a card when you sign up to keep Hopla free of fake accounts. Your page goes live as soon as your plan starts.')}
          </p>
          <BoutonPrincipal type="button" className="mt-6 w-full" onClick={voirOffres}>{l('Voir les offres', 'See the plans')}</BoutonPrincipal>
          <button type="button" onClick={deconnexion} className={`${classeBouton.discret} mt-3 w-full`}>{l('Me déconnecter', 'Sign out')}</button>
        </div>
      </div>
    </main>
  );
}
