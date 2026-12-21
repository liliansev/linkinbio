import { useMemo, useState } from 'react';
import { useL } from '../accueil/langue.ts';
import { Icone } from '../components/Icone.tsx';
import { AUDIENCES, NOMS_AUDIENCES, composerVisite } from '../lib/provenance.ts';
import type { Audience } from '../lib/provenance.ts';
import { adressePartage, sansSchema } from '../lib/types.ts';
import type { PagePublique } from '../lib/types.ts';
import { noterPartage } from './BienDemarrer.tsx';
import { BoutonCopier } from './ui.tsx';

/** La vue d'édition garde les brouillons. Une provenance ne modifie que l'aperçu. */
export function useVisite(page: PagePublique, totalEdition?: number) {
  const l = useL();
  const [choix, choisir] = useState<Audience | '' | 'edition'>(totalEdition !== undefined ? 'edition' : '');
  const source = choix === 'edition' ? '' : choix;
  const adresse = adressePartage(page.compte, page.reglages.domaine, source);
  const visite = useMemo(() => {
    const maintenant = Date.now();
    return { ...page, maintenant, blocs: composerVisite(page.blocs, maintenant, source) };
  }, [page, source]);
  const nombre = visite.blocs.length;
  const nom = source ? NOMS_AUDIENCES[source] : l('Accès direct', 'Direct');
  const compteur = (n: number) => l(`${n} bloc${n > 1 ? 's' : ''}`, `${n} block${n === 1 ? '' : 's'}`);
  const outils = (modifiable: boolean) => (
    <div className="adm-provenance">
      <div className="flex items-center gap-2">
        <label className="adm-button-outline relative flex min-w-0 flex-1 items-center">
          <span className="sr-only">{l('Provenance du visiteur', 'Visitor source')}</span>
          <select value={modifiable ? choix : source} onChange={e => choisir(e.target.value as typeof choix)}
            className="h-11 w-full min-w-0 cursor-pointer appearance-none rounded-[inherit] bg-transparent pr-8 pl-3 text-[16px] font-medium bureau:h-9 bureau:text-[13.5px]">
            {modifiable && <option value="edition">{l('Tous les blocs', 'All blocks')}</option>}
            <option value="">{l('Accès direct', 'Direct')}</option>
            {AUDIENCES.map(a => <option key={a} value={a}>{NOMS_AUDIENCES[a]}</option>)}
          </select>
          <Icone nom="ui-chevron" taille={15} className="pointer-events-none absolute right-3" />
        </label>
        {modifiable
          ? <span role="status" className="shrink-0 text-[13px] text-white/65">{compteur(choix === 'edition' ? totalEdition ?? nombre : nombre)}</span>
          : <BoutonCopier key={adresse} texte={adresse} label={l(`Copier le lien pour ${nom}`, `Copy link for ${nom}`)} onCopie={noterPartage} />}
      </div>
      {!modifiable && (
        <p role="status" className="mt-1 flex items-center justify-between gap-2 text-[12px] text-white/65">
          <span className="truncate" translate="no">{sansSchema(adresse)}</span>
          <span className="shrink-0">{compteur(nombre)}</span>
        </p>
      )}
    </div>
  );
  return { visite, adresse, outils, tous: choix === 'edition', source };
}
