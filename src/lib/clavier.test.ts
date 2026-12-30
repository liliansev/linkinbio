import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decalageChamp, zoneClavier } from './clavier.ts';

test('la feuille suit le clavier et le décalage vertical, y compris pendant une rotation', () => {
  const vue = { height: 462, offsetTop: 115, scale: 1 };
  assert.deepEqual(zoneClavier(874, vue), { h: 462, haut: 115 });
  assert.deepEqual(zoneClavier(874, { ...vue, offsetTop: -8 }), { h: 462, haut: 0 });
  assert.deepEqual(zoneClavier(620, { ...vue, offsetTop: 270 }), { h: 462, haut: 158 });
});

test('le zoom, la barre du navigateur et une fenêtre déjà réduite ne déduisent pas un clavier', () => {
  const vue = { height: 462, offsetTop: 0, scale: 1 };
  assert.equal(zoneClavier(874, null), null);
  assert.equal(zoneClavier(874, { ...vue, height: 0 }), null);
  assert.equal(zoneClavier(874, { ...vue, scale: 2 }), null);
  assert.equal(zoneClavier(542, vue), null);
  assert.equal(zoneClavier(462, vue), null);
});

test('le champ actif remonte au-dessus du pied sans déplacer un champ déjà lisible', () => {
  const corps = { top: 175, bottom: 332 };
  assert.equal(decalageChamp(corps, { top: 359, bottom: 407 }), 83);
  assert.equal(decalageChamp(corps, { top: 276, bottom: 324 }), 0);
  assert.equal(decalageChamp(corps, { top: 40, bottom: 88 }), -167);
});

test('le message reste avec le champ en erreur sauf si la place manque pour les deux', () => {
  const champ = { top: 270, bottom: 318 }, erreur = { top: 324, bottom: 345 };
  assert.equal(decalageChamp({ top: 175, bottom: 332 }, champ, erreur), 21);
  assert.equal(decalageChamp({ top: 260, bottom: 326 }, champ, erreur), 0);
});

function composants(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap(e => {
    const chemin = join(dossier, e.name);
    return e.isDirectory() ? composants(chemin) : e.name.endsWith('.tsx') ? [chemin] : [];
  });
}

test("aucun champ ne prend la main tout seul sur un écran tactile : un autoFocus passe par focusAuto (un bouton excepté)", () => {
  const racine = fileURLToPath(new URL('..', import.meta.url));
  const fautifs: string[] = [];
  for (const fichier of composants(racine)) {
    readFileSync(fichier, 'utf8').split('\n').forEach((ligne, i) => {
      if (/\bautoFocus\b(?!=\{focusAuto\()/.test(ligne) && !/<button\b/.test(ligne) && !/^\s*(\/\/|\*|\{\/\*)/.test(ligne))
        fautifs.push(`${fichier.slice(racine.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(fautifs, []);
});
