import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIENCES, basculerPour, composerAudience, composerVisite, enTetePour, provenance, reseauxDePartage } from './provenance.ts';
import type { Bloc } from './types.ts';
import { nouveauBloc, adressePartage } from './types.ts';
import { validerBloc } from './valider.ts';

const IOS_TIKTOK = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_36.0 BytedanceWebview/d8a21c6';
const ANDROID_INSTA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36 Instagram 350.0.0.0 Android';
const THREADS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Barcelona 289.0.0.77.109';

test('la provenance se lit dans le paramètre, puis l’app, puis le site d’origine', () => {
  assert.equal(provenance({ s: 'TT' }), 'tiktok');
  assert.equal(provenance({ s: 'linkedin', ua: IOS_TIKTOK }), 'linkedin', 'le paramètre de la bio l’emporte');
  assert.equal(provenance({ ua: IOS_TIKTOK }), 'tiktok', 'TikTok tait le référent mais se nomme');
  assert.equal(provenance({ ua: ANDROID_INSTA, referent: '' }), 'instagram');
  assert.equal(provenance({ ua: THREADS }), 'threads');
  assert.equal(provenance({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G100 Safari/604.1 MetaIAB Facebook' }), 'facebook', 'le navigateur de Facebook, nouvelle manière');
  assert.equal(provenance({ referent: 'https://www.linkedin.com/feed/' }), 'linkedin');
  assert.equal(provenance({ s: 'inconnu', referent: 'https://exemple.fr' }), '');
});

test('un bloc passe en tête, ou n’apparaît que, pour son public', () => {
  const lien = (id: string, champs = {}) => ({ ...nouveauBloc('lien', id), url: 'https://exemple.fr/', ...champs });
  const blocs = [lien('a'), lien('tiktok', { audience: { sources: ['tiktok'], effet: 'avant' } }), lien('cv', { audience: { sources: ['linkedin'], effet: 'seulement' } })];
  assert.deepEqual(composerAudience(blocs, 'tiktok').map(b => b.id), ['tiktok', 'a']);
  assert.equal(composerAudience(blocs, 'tiktok')[0].vedette, true);
  assert.deepEqual(composerAudience(blocs, 'linkedin').map(b => b.id), ['a', 'tiktok', 'cv']);
  assert.deepEqual(composerAudience(blocs, '').map(b => b.id), ['a', 'tiktok']);
  assert.deepEqual(validerBloc({ audience: { sources: ['tiktok', 'myspace'], effet: 'rien' } }, 'x').audience, { sources: ['tiktok'], effet: 'avant' });
  assert.equal(validerBloc({ audience: { sources: [] } }, 'x').audience, null);
});

test('la vue par réseau : un bloc caché pour Instagram disparaît pour Instagram seulement', () => {
  const b = { ...nouveauBloc('lien', 'a'), url: 'https://exemple.fr', titre: 'A' };
  const cache = { ...b, ...basculerPour(b, 'instagram', false) };
  assert.deepEqual(cache.cache, ['instagram']);
  assert.equal(composerAudience([cache], 'instagram').length, 0);
  assert.equal(composerAudience([cache], 'tiktok').length, 1);
  assert.equal(composerAudience([cache], '').length, 1);
  const remis = { ...cache, ...basculerPour(cache, 'instagram', true) };
  assert.deepEqual(remis.cache, []);
  // Un bloc réservé à TikTok, rendu visible depuis la vue Instagram, s'ouvre aussi à Instagram.
  const reserve = { ...b, audience: { sources: ['tiktok' as const], effet: 'seulement' as const } };
  const ouvert = { ...reserve, ...basculerPour(reserve, 'instagram', true) };
  assert.equal(composerAudience([ouvert], 'instagram').length, 1);
});

test('en tête sur un réseau : le bloc passe premier pour ce réseau seulement', () => {
  const a = { ...nouveauBloc('lien', 'a'), titre: 'A' }, b = { ...nouveauBloc('lien', 'b'), titre: 'B' };
  const cv = { ...b, ...enTetePour(b, 'linkedin', true) };
  assert.deepEqual(composerAudience([a, cv], 'linkedin').map(x => x.id), ['b', 'a']);
  assert.deepEqual(composerAudience([a, cv], 'tiktok').map(x => x.id), ['a', 'b']);
  assert.equal({ ...cv, ...enTetePour(cv, 'linkedin', false) }.audience, null);
});

test('sans choix aux premiers pas, les réseaux les plus connus', () => {
  assert.ok(reseauxDePartage([]).includes('instagram'));
  assert.deepEqual(reseauxDePartage(['tiktok']), ['tiktok']);
});

test('deReseau élide devant une voyelle', async () => {
  const { deReseau } = await import('./provenance.ts');
  assert.equal(deReseau('instagram'), 'd’Instagram');
  assert.equal(deReseau('tiktok'), 'de TikTok');
  assert.equal(deReseau('youtube'), 'de YouTube');
  assert.equal(deReseau('qr'), 'd’un QR code');
});

test('chaque lien copié désigne la provenance choisie, même depuis une autre app', () => {
  const compte = { pseudo: 'camille', principal: false };
  assert.equal(adressePartage(compte), 'https://hopla.page/camille');
  assert.equal(adressePartage(compte, 'hpla.eu', 'qr'), 'https://hpla.eu/camille?s=qr');
  assert.equal(adressePartage({ ...compte, domaine: 'camille.fr' }, 'hpla.eu', 'qr'), 'https://camille.fr?s=qr');
  for (const audience of AUDIENCES) {
    const url = new URL(adressePartage(compte, '', audience));
    assert.equal(url.pathname, '/camille');
    assert.equal(provenance({ s: url.searchParams.get('s') ?? '', ua: IOS_TIKTOK }), audience);
  }
});

test('la visite combine dates, créneaux et réseau sans modifier les blocs de l’éditeur', () => {
  const lundi = Date.parse('2026-10-19T07:30:00Z');
  const lien = (id: string, champs: Partial<Bloc> = {}): Bloc => ({ ...nouveauBloc('lien', id), titre: id, url: 'https://exemple.fr/', ...champs });
  const avant: Bloc['audience'] = { sources: ['instagram'], effet: 'avant' };
  const blocs = [
    lien('normal'), lien('cache', { cache: ['instagram'] }),
    lien('matin', { creneau: { jours: [1], de: '08:00', a: '12:00', fuseau: 'Europe/Paris', effet: 'avant' } }),
    lien('vedette', { audience: avant }),
    lien('reserve', { audience: { sources: ['instagram'], effet: 'seulement' } }),
    lien('prive', { public: false, audience: avant }),
    lien('demain', { debut: '2026-10-20T07:30:00Z', audience: avant }),
  ];
  const original = structuredClone(blocs);
  const visite = composerVisite(blocs, lundi, 'instagram');
  assert.deepEqual(visite.map(b => b.id), ['vedette', 'matin', 'normal', 'reserve']);
  assert.ok(visite[0].vedette && visite[1].vedette);
  assert.deepEqual(composerVisite(blocs, lundi).map(b => b.id), ['matin', 'normal', 'cache', 'vedette']);
  assert.deepEqual(blocs, original);
});
