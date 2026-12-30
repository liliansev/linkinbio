/**
 * Règle de Lilian (22 octobre 2026) : ouvrir un menu, une feuille ou une fenêtre ne donne jamais la main à un
 * champ de texte sur un écran tactile, car le clavier monte et cache tout. Au bureau, sans clavier à l'écran,
 * le premier champ peut la prendre.
 */
export function clavierALEcran(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** `autoFocus` d'un champ : seulement là où aucun clavier ne monte. */
export function focusAuto(voulu = true): boolean {
  return voulu && !clavierALEcran();
}

/** Donne la main à un champ, sauf sur un écran tactile. */
export function focusSaisie(el: HTMLElement | null | undefined, options?: FocusOptions) {
  if (el && !clavierALEcran()) el.focus(options);
}

/** Sur iOS, le clavier réduit et déplace la partie visible de la fenêtre. Un zoom ne doit pas réduire la feuille. */
export function zoneClavier(hauteur: number, vue: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'> | null) {
  if (!vue || vue.scale > 1.01 || vue.height <= 0 || hauteur - vue.height <= 120) return null;
  // Pendant l'animation, Safari peut encore donner le décalage de la taille précédente.
  return { h: vue.height, haut: Math.max(0, Math.min(vue.offsetTop, hauteur - vue.height)) };
}

/** Défilement minimal du formulaire, sans déplacer la page derrière lui. */
type Limites = Pick<DOMRectReadOnly, 'top' | 'bottom'>;
export function decalageChamp(corps: Limites, champ: Limites, erreur?: Limites) {
  const place = corps.bottom - corps.top;
  const bas = Math.max(champ.bottom, erreur?.bottom ?? champ.bottom);
  const marge = 8;
  // Garder le libellé et le message si la place le permet. Priorité au champ sur un écran très court.
  const fin = bas - champ.top + 2 * marge <= place ? bas : champ.bottom;
  const haut = champ.top - (fin - champ.top + 32 + marge <= place ? 32 : marge);
  if (haut < corps.top) return haut - corps.top;
  return Math.max(0, Math.min(fin + marge - corps.bottom, haut - corps.top));
}

export function montrerChamp(champ: HTMLElement) {
  const corps = champ.closest<HTMLElement>('.adm-feuille-corps');
  if (!corps) return;
  const id = champ.getAttribute('aria-describedby');
  const erreur = id && champ.getAttribute('aria-invalid') === 'true' ? document.getElementById(id) : null;
  const dy = decalageChamp(corps.getBoundingClientRect(), champ.getBoundingClientRect(), erreur?.getBoundingClientRect());
  if (Math.abs(dy) > 0.5) corps.scrollTop += dy;
}
