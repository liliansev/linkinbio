import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrerComptes, quand, statutCompte, trouve } from './comptes.ts';

test('la dernière connexion en mots', () => {
  // Midi, pour qu'aucun fuseau ne change le jour.
  const maintenant = new Date(2026, 9, 20, 12).getTime();
  assert.equal(quand(null, maintenant), 'Jamais');
  assert.equal(quand(new Date(2026, 9, 20, 0, 5).getTime(), maintenant), 'Aujourd’hui');
  assert.equal(quand(new Date(2026, 9, 19, 23, 50).getTime(), maintenant), 'Hier');
  assert.equal(quand(new Date(2026, 9, 11, 9).getTime(), maintenant), '11 oct.');
  assert.equal(quand(new Date(2025, 11, 3, 9).getTime(), maintenant), '3 déc. 2025');
  // Une horloge un peu en avance ne fait pas une connexion « demain ».
  assert.equal(quand(maintenant + 60_000, maintenant), 'Aujourd’hui');
});

test('le statut d’un compte : suspendu, signalé, actif', () => {
  const ouvert = { compte: 'a', statut: 'ouvert' as const };
  const classe = { compte: 'b', statut: 'sans-suite' as const };
  assert.equal(statutCompte({ id: 'a', statut: 'actif' }, [ouvert, classe]), 'signale');
  assert.equal(statutCompte({ id: 'b', statut: 'actif' }, [ouvert, classe]), 'actif');
  assert.equal(statutCompte({ id: 'a', statut: 'suspendu' }, [ouvert]), 'suspendu');
  assert.equal(statutCompte({ id: 'c', statut: 'actif' }, []), 'actif');
});

test('la recherche, sans accents ni majuscules, mot par mot', () => {
  assert.equal(trouve('lea', 'léa-ceramique', 'lea@exemple.fr'), true);
  assert.equal(trouve('CAMILLE', 'camille-studio', 'camille@exemple.fr'), true);
  assert.equal(trouve('exemple hugo', 'hugo-podcast', 'hugo@exemple.fr'), true);
  assert.equal(trouve('hugo sarah', 'hugo-podcast', 'hugo@exemple.fr'), false);
  assert.equal(trouve('  ', 'tout'), true);
});

const exemple = [
  { id: 'a', pseudo: 'art10', email: 'a@exemple.fr', statut: 'actif', plan: 'gratuit', vues: 1, cree: 2, connexion: null },
  { id: 'b', pseudo: 'art2', pageDe: 'Léa', email: 'b@exemple.fr', statut: 'actif', plan: 'pro', vues: 3, cree: 1, connexion: 2 },
  { id: 'c', pseudo: 'art3', email: 'c@exemple.fr', statut: 'suspendu', plan: 'pro', vues: 5, cree: 3, connexion: 1 },
] as const;
const alertes = [{ compte: 'b', statut: 'ouvert' }, { compte: 'c', statut: 'ouvert' }] as const;
test('comptes : croiser le titulaire, le statut et l’offre, en distinguant suspension et signalement', () => {
  assert.deepEqual(filtrerComptes([...exemple], [...alertes], 'LEA art', 'signale', 'pro', 'defaut'), [exemple[1]]);
  assert.deepEqual(filtrerComptes([...exemple], [...alertes], '', 'actif', 'pro', 'defaut'), []);
  assert.deepEqual(filtrerComptes([...exemple], [...alertes], '', 'suspendu', '', 'defaut'), [exemple[2]]);
});

test('comptes : trier sans perdre l’ordre d’origine, les comptes jamais ouverts en dernier', () => {
  const comptes = [...exemple];
  const ordre = (tri: Parameters<typeof filtrerComptes>[5]) => filtrerComptes(comptes, [], '', '', '', tri).map(c => c.id).join('');
  assert.equal(ordre('vues'), 'cba');
  assert.equal(ordre('connexion'), 'bca');
  assert.equal(ordre('inscription'), 'cab');
  assert.equal(ordre('nom'), 'bca');
  assert.equal(ordre('defaut'), 'abc');
});
