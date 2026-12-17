import type { ExtensionFichier } from '../lib/fichiers.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Bloc, CleApi, CompteResume, Contact, FournisseurListe, Langue, Reglages, Reservation, Stats } from '../lib/types.ts';
import { PRINCIPAL } from '../lib/types.ts';
import { EST_HOPLA_PAGE } from '../lib/instance.ts';
import { REGLAGES_DEFAUT, blocsDefaut, reglagesNouveauCompte } from '../lib/defauts.ts';
import { pseudo, validerBloc, validerReglages } from '../lib/valider.ts';
import type { Abonnement, Periode, Plan, PlanPayant } from '../lib/abonnement.ts';
import { DEBUT_CARTE, OFFRES, PLAN_ESSAI, estPaye, estPlanPayant, rang } from '../lib/abonnement.ts';
import { appDe } from '../lib/ouvrirApp.ts';
import type { LienCourt } from '../lib/courts.ts';
import type { PeriodeStats } from '../lib/periode.ts';
import { ajouterJours, jourDe, longueur, plageDe } from '../lib/periode.ts';
import { chiffrer, dechiffrer, empreinte, estChiffre, repereCle } from './coffre.ts';

/*
 * Toutes les pages tiennent dans un fichier SQLite (`node:sqlite`, rien à
 * installer). En production il vit sur le volume `/data` du conteneur. Si le
 * dossier n'est pas inscriptible (volume pas encore branché, ou contrôle avant
 * déploiement), la base s'ouvre en mémoire et le back office le signale : rien
 * n'y survivrait à un redémarrage.
 *
 * Plusieurs comptes : chaque page, bloc, média, événement et jeton porte le
 * `compte` qui le possède, et chaque fonction ci-dessous le prend en premier
 * argument. Le compte `principal` est celui de Lilian ; chaque page est servie
 * sur hopla.page/<pseudo> (la sienne sur /lilian).
 */

let db: DatabaseSync | null = null;
let ephemere = false;

export const nouvelId = () => randomUUID().replace(/-/g, '').slice(0, 12);

const MAX_BLOCS = 200;

function chemin() {
  if (process.env.LIENS_DB) return process.env.LIENS_DB;
  return process.env.NODE_ENV === 'production' ? '/data/liens.db' : resolve(process.cwd(), '.data/liens.db');
}

/** Ajoute une colonne à une table qui date d'avant les comptes. */
function colonne(d: DatabaseSync, table: string, nom: string, definition: string) {
  const colonnes = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!colonnes.some(c => c.name === nom)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${nom} ${definition}`);
}

export function base(): DatabaseSync {
  if (db) return db;
  const fichier = chemin();
  try {
    if (fichier === ':memory:') throw new Error('mémoire demandée');
    mkdirSync(dirname(fichier), { recursive: true });
    db = new DatabaseSync(fichier);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  } catch (error) {
    if (fichier !== ':memory:') console.error('[liens] base en mémoire :', (error as Error).message);
    db = new DatabaseSync(':memory:');
    ephemere = true;
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS comptes (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, pseudo TEXT NOT NULL UNIQUE, statut TEXT NOT NULL DEFAULT 'actif',
      cree INTEGER NOT NULL, connexion INTEGER
    );
    CREATE TABLE IF NOT EXISTS pages (compte TEXT PRIMARY KEY, valeur TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS blocs (id TEXT PRIMARY KEY, position INTEGER NOT NULL, donnees TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS medias (id TEXT PRIMARY KEY, extension TEXT NOT NULL, octets BLOB NOT NULL, cree INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS evenements (
      id INTEGER PRIMARY KEY, type TEXT NOT NULL, bloc TEXT, jour TEXT NOT NULL, ts INTEGER NOT NULL,
      visiteur TEXT NOT NULL, source TEXT NOT NULL, appareil TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jetons (hash TEXT PRIMARY KEY, type TEXT NOT NULL, expire INTEGER NOT NULL, cree INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS webhooks (id TEXT PRIMARY KEY, recu INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY, compte TEXT NOT NULL, email TEXT NOT NULL, prenom TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT '', bloc TEXT NOT NULL DEFAULT '', synchro TEXT NOT NULL DEFAULT '', UNIQUE (compte, email)
    );
    CREATE TABLE IF NOT EXISTS acces (bloc TEXT NOT NULL, compte TEXT NOT NULL, visiteur TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (bloc, visiteur));
    CREATE TABLE IF NOT EXISTS resumes (compte TEXT NOT NULL, semaine TEXT NOT NULL, envoye INTEGER NOT NULL, PRIMARY KEY (compte, semaine));
    CREATE TABLE IF NOT EXISTS integrations (
      compte TEXT PRIMARY KEY, fournisseur TEXT NOT NULL, cle TEXT NOT NULL, liste TEXT NOT NULL, nom TEXT NOT NULL DEFAULT '', maj INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signalements (
      id TEXT PRIMARY KEY, compte TEXT NOT NULL, motif TEXT NOT NULL, details TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
      ts INTEGER NOT NULL, statut TEXT NOT NULL DEFAULT 'ouvert', decision TEXT NOT NULL DEFAULT '', traite INTEGER
    );
    CREATE TABLE IF NOT EXISTS vignettes_avant (bloc TEXT PRIMARY KEY, compte TEXT NOT NULL, image TEXT NOT NULL, favicon TEXT NOT NULL, ts INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS attente (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, pseudo TEXT NOT NULL UNIQUE, ts INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS liens_courts (
      id TEXT PRIMARY KEY, compte TEXT NOT NULL, code TEXT NOT NULL, url TEXT NOT NULL, titre TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL,
      UNIQUE (compte, code)
    );
    CREATE TABLE IF NOT EXISTS clics_courts (lien TEXT NOT NULL, compte TEXT NOT NULL, jour TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (lien, jour));
    CREATE TABLE IF NOT EXISTS cles_api (
      id TEXT PRIMARY KEY, compte TEXT NOT NULL, nom TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, debut TEXT NOT NULL,
      ecriture INTEGER NOT NULL, cree INTEGER NOT NULL, utilisee INTEGER
    );
    CREATE TABLE IF NOT EXISTS domaines (
      hote TEXT PRIMARY KEY, compte TEXT NOT NULL UNIQUE, etat TEXT NOT NULL DEFAULT 'attente', cf TEXT NOT NULL DEFAULT '',
      cree INTEGER NOT NULL, verifie INTEGER
    );
  `);
  // Les tables d'avant les comptes : tout ce qu'elles contiennent est à Lilian.
  for (const table of ['blocs', 'medias', 'evenements', 'jetons']) colonne(db, table, 'compte', `TEXT NOT NULL DEFAULT '${PRINCIPAL}'`);
  // Les conditions acceptées : leur version (une date) et le moment.
  colonne(db, 'comptes', 'cgu', "TEXT NOT NULL DEFAULT ''");
  colonne(db, 'comptes', 'cgu_le', 'INTEGER');
  // L'abonnement Pro, tel que Creem le décrit dans ses webhooks.
  colonne(db, 'comptes', 'creem_client', "TEXT NOT NULL DEFAULT ''");
  colonne(db, 'comptes', 'creem_abonnement', "TEXT NOT NULL DEFAULT ''");
  colonne(db, 'comptes', 'abonnement_statut', "TEXT NOT NULL DEFAULT ''");
  colonne(db, 'comptes', 'fin_periode', 'INTEGER');
  colonne(db, 'comptes', 'abonnement_maj', 'INTEGER NOT NULL DEFAULT 0');
  // Le produit Creem de l'abonnement, qui dit l'offre (Starter, Pro, Premium) ; vide pour les abonnements Pro d'avant les quatre offres.
  colonne(db, 'comptes', 'abonnement_produit', "TEXT NOT NULL DEFAULT ''");
  // L'offre offerte depuis l'onglet Comptes (23 octobre 2026) : son offre, sa fin (vide : sans fin) et le jour où elle l'a été.
  colonne(db, 'comptes', 'offerte', "TEXT NOT NULL DEFAULT ''");
  colonne(db, 'comptes', 'offerte_jusqu', 'INTEGER');
  colonne(db, 'comptes', 'offerte_le', 'INTEGER');
  // L'essai de Pro d'un compte neuf (25 octobre 2026) : sa fin (vide : pas d'essai, compte d'avant), et les e-mails partis
  // (1 : « plus que 3 jours », 2 : « c'est fini »).
  colonne(db, 'comptes', 'essai_jusqu', 'INTEGER');
  colonne(db, 'comptes', 'essai_rappel', 'INTEGER NOT NULL DEFAULT 0');
  // Une page en plus (10 novembre 2026) : le compte à qui elle est. Vide pour un compte, qui est sa propre première page.
  colonne(db, 'comptes', 'proprietaire', "TEXT NOT NULL DEFAULT ''");
  // Vu depuis le navigateur intégré d'une app (Instagram, TikTok…), et pour un clic, ouvert dans l'app visée.
  colonne(db, 'evenements', 'integre', 'INTEGER NOT NULL DEFAULT 0');
  colonne(db, 'evenements', 'app', 'INTEGER NOT NULL DEFAULT 0');
  // Le pays du visiteur, lu chez Cloudflare (24 octobre 2026) ; vide avant, ou quand il ne le sait pas.
  colonne(db, 'evenements', 'pays', "TEXT NOT NULL DEFAULT ''");
  // Le système, le navigateur, la langue et la ville du visiteur (10 novembre 2026) ; vides avant.
  for (const c of ['systeme', 'navigateur', 'langue', 'ville']) colonne(db, 'evenements', c, "TEXT NOT NULL DEFAULT ''");
  // L'empreinte de l'e-mail d'un inscrit (25 octobre 2026) : l'adresse est chiffrée, l'empreinte évite les doublons.
  colonne(db, 'contacts', 'empreinte', "TEXT NOT NULL DEFAULT ''");
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS comptes_email ON comptes (email);
    CREATE INDEX IF NOT EXISTS blocs_compte ON blocs (compte, position);
    CREATE INDEX IF NOT EXISTS medias_compte ON medias (compte);
    DROP INDEX IF EXISTS evenements_jour;
    CREATE INDEX IF NOT EXISTS evenements_compte ON evenements (compte, jour, type);
    CREATE INDEX IF NOT EXISTS evenements_ts ON evenements (ts);
    CREATE INDEX IF NOT EXISTS signalements_statut ON signalements (statut, ts);
    CREATE INDEX IF NOT EXISTS cles_api_compte ON cles_api (compte);
    CREATE UNIQUE INDEX IF NOT EXISTS contacts_empreinte ON contacts (compte, empreinte) WHERE empreinte != '';
  `);
  if (!db.prepare('SELECT 1 FROM comptes WHERE id = ?').get(PRINCIPAL)) {
    // L'adresse du compte principal vient de l'environnement (voir auth.ts) : on n'en garde qu'un repère.
    db.prepare('INSERT INTO comptes (id, email, pseudo, cree) VALUES (?, ?, ?, ?)').run(PRINCIPAL, '', pseudoPrincipal(), Date.now());
  }
  const ancienne = db.prepare('SELECT valeur FROM reglages WHERE cle = ?').get('page') as { valeur: string } | undefined;
  if (ancienne) {
    db.prepare('INSERT OR IGNORE INTO pages (compte, valeur) VALUES (?, ?)').run(PRINCIPAL, ancienne.valeur);
    db.prepare('DELETE FROM reglages WHERE cle = ?').run('page');
  }
  if (!db.prepare('SELECT 1 FROM pages WHERE compte = ?').get(PRINCIPAL)) {
    // La page de Lilian sur hopla.page ; ailleurs, celle d'un compte neuf, que l'administrateur remplit lui-même.
    const reglages = EST_HOPLA_PAGE ? REGLAGES_DEFAUT : reglagesNouveauCompte(pseudoPrincipal());
    db.prepare('INSERT INTO pages (compte, valeur) VALUES (?, ?)').run(PRINCIPAL, JSON.stringify(reglages));
    const inserer = db.prepare('INSERT INTO blocs (id, position, donnees, compte) VALUES (?, ?, ?, ?)');
    if (EST_HOPLA_PAGE) blocsDefaut(nouvelId).forEach((bloc, i) => inserer.run(bloc.id, i, JSON.stringify(bloc), PRINCIPAL));
  }
  // Le passage sur hopla.page (18 octobre 2026) : l'app quitte /liens, les images aussi. Sans effet ensuite.
  for (const [table, col] of [['blocs', 'donnees'], ['pages', 'valeur']]) {
    db.prepare(`UPDATE ${table} SET ${col} = REPLACE(REPLACE(${col}, '"/liens/media/', '"/media/'), '"/liens/avatar.webp"', '"/avatar.webp"') WHERE ${col} LIKE '%"/liens/%'`).run();
  }
  purger(Date.now(), db);
  rechiffrer(db);
  return db;
}

/**
 * Chiffre ce qui ne l'est pas encore (les inscrits d'avant le 25 octobre 2026), et repasse tout sous la clé du serveur
 * quand elle a changé (`LIENS_CLE_INTEGRATIONS` posée dans les variables du serveur) : au démarrage, une fois. Ce qu'aucune clé
 * n'ouvre reste tel quel.
 */
export function rechiffrer(d = base(), env: Record<string, string | undefined> = process.env) {
  const repere = repereCle(env);
  const garde = (d.prepare('SELECT valeur FROM reglages WHERE cle = ?').get('repere-cle') as { valeur: string } | undefined)?.valeur;
  const enClair = d.prepare("SELECT 1 FROM contacts WHERE empreinte = '' LIMIT 1").get();
  if (garde === repere && !enClair) return;
  const lire = (v: string) => (estChiffre(v) ? dechiffrer(env, v) : v);
  d.exec('BEGIN');
  try {
    const maj = d.prepare('UPDATE contacts SET email = ?, prenom = ?, empreinte = ? WHERE id = ?');
    for (const c of d.prepare('SELECT id, compte, email, prenom FROM contacts').all() as { id: string; compte: string; email: string; prenom: string }[]) {
      const email = lire(c.email);
      if (!email) continue;
      const prenom = lire(c.prenom);
      maj.run(chiffrer(env, email), prenom ? chiffrer(env, prenom) : '', empreinte(env, c.compte, email), c.id);
    }
    const cle = d.prepare('UPDATE integrations SET cle = ? WHERE compte = ?');
    for (const i of d.prepare('SELECT compte, cle FROM integrations').all() as { compte: string; cle: string }[]) {
      const clair = dechiffrer(env, i.cle);
      if (clair) cle.run(chiffrer(env, clair), i.compte);
    }
    d.prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur').run('repere-cle', repere);
    d.exec('COMMIT');
  } catch (error) {
    d.exec('ROLLBACK');
    console.error('[liens] rechiffrement :', (error as Error).message);
  }
}

/** Ce qu'on garde, annoncé dans la politique de confidentialité (`lib/legal.ts`). */
export const CONSERVATION = { statistiquesJours: 395, signalementsJours: 365, attenteJours: 365, pagesNonOuvertesJours: 30 };
let derniere = 0;

/**
 * Efface ce qui a passé sa durée de conservation : les statistiques de plus de
 * treize mois, les jetons expirés, les signalements traités depuis un an, les
 * noms réservés depuis un an sans invitation, et les pages jamais ouvertes un
 * mois après leur création. Au
 * démarrage, puis au plus une fois toutes les six heures (voir `ajouterEvenement`).
 */
export function purger(maintenant = Date.now(), d = base()) {
  derniere = maintenant;
  d.prepare('DELETE FROM evenements WHERE ts < ?').run(maintenant - CONSERVATION.statistiquesJours * 86_400_000);
  d.prepare('DELETE FROM jetons WHERE expire < ?').run(maintenant);
  d.prepare("DELETE FROM signalements WHERE statut != 'ouvert' AND traite < ?").run(maintenant - CONSERVATION.signalementsJours * 86_400_000);
  d.prepare('DELETE FROM webhooks WHERE recu < ?').run(maintenant - 30 * 86_400_000);
  d.prepare('DELETE FROM resumes WHERE envoye < ?').run(maintenant - 60 * 86_400_000);
  d.prepare('DELETE FROM acces WHERE ts < ?').run(maintenant - CONSERVATION.statistiquesJours * 86_400_000);
  d.prepare('DELETE FROM attente WHERE ts < ?').run(maintenant - CONSERVATION.attenteJours * 86_400_000);
  // Une page où personne n'est jamais entré (aucun lien de connexion utilisé) libère son nom et son adresse.
  // Jamais tant qu'un lien envoyé marche encore, qu'elle a des liens, un client ou un abonnement Creem, une offre offerte
  // qui court, un signalement ouvert, ou qu'elle est suspendue. Prendre une offre demande d'être entré : la purge ne touche
  // donc jamais un compte qui paie, et n'a aucun abonnement à résilier (voir `suppression.ts`).
  const oubliees = d.prepare(`SELECT id FROM comptes c WHERE id != ? AND connexion IS NULL AND statut = 'actif' AND creem_client = '' AND creem_abonnement = '' AND cree < ?
    AND (offerte = '' OR offerte_jusqu <= ?3)
    AND NOT EXISTS (SELECT 1 FROM jetons j WHERE j.compte = c.id AND j.expire > ?3)
    AND NOT EXISTS (SELECT 1 FROM blocs b WHERE b.compte = c.id)
    AND NOT EXISTS (SELECT 1 FROM signalements s WHERE s.compte = c.id AND s.statut = 'ouvert')`)
    .all(PRINCIPAL, maintenant - CONSERVATION.pagesNonOuvertesJours * 86_400_000, maintenant) as { id: string }[];
  for (const { id } of oubliees) supprimerCompte(id, d);
}

export const stockageEphemere = () => (base(), ephemere);

/** Le secret du serveur (signature des visiteurs anonymes), créé au premier lancement. */
export function secret(): string {
  const ligne = base().prepare('SELECT valeur FROM reglages WHERE cle = ?').get('secret') as { valeur: string } | undefined;
  if (ligne) return ligne.valeur;
  const valeur = randomBytes(32).toString('base64url');
  base().prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?)').run('secret', valeur);
  return valeur;
}

/* ---- Comptes ---- */

export interface Compte {
  id: string; email: string; pseudo: string; statut: 'actif' | 'suspendu'; cree: number; connexion: number | null; cgu: string; cgu_le: number | null;
  creem_client: string; creem_abonnement: string; abonnement_statut: string; fin_periode: number | null; abonnement_maj: number; abonnement_produit: string;
  offerte: string; offerte_jusqu: number | null; offerte_le: number | null; essai_jusqu: number | null; essai_rappel: number;
  /** Une page en plus : l'id du compte à qui elle est (voir « Plusieurs pages »). Vide pour un compte. */
  proprietaire: string;
}

const COLONNES_COMPTE = 'id, email, pseudo, statut, cree, connexion, cgu, cgu_le, creem_client, creem_abonnement, abonnement_statut, fin_periode, abonnement_maj, abonnement_produit, offerte, offerte_jusqu, offerte_le, essai_jusqu, essai_rappel, proprietaire';
const LIRE_COMPTE = `SELECT ${COLONNES_COMPTE} FROM comptes`;
const compteBrut = (id: string) => base().prepare(`${LIRE_COMPTE} WHERE id = ?`).get(id) as Compte | undefined;
/**
 * Une page en plus se lit avec l'adresse e-mail et les conditions acceptées de son propriétaire : c'est la même
 * personne. Son abonnement, lui, reste celui du propriétaire seul (`titulaire`, `abonnement`) : rien de ce qui touche à
 * Creem ne se lit sur une page en plus.
 */
function vue(c: Compte | undefined): Compte | undefined {
  if (!c?.proprietaire) return c;
  const p = compteBrut(c.proprietaire);
  return p ? { ...c, email: p.email, cgu: p.cgu, cgu_le: p.cgu_le } : c;
}
export const compteParId = (id: string) => vue(compteBrut(id));
export const compteParPseudo = (pseudo: string) => vue(base().prepare(`${LIRE_COMPTE} WHERE pseudo = ?`).get(pseudo.toLowerCase()) as Compte | undefined);
/** Jamais le compte principal : son adresse se lit dans l'environnement. */
export const compteParEmail = (email: string) => base().prepare(`${LIRE_COMPTE} WHERE email = ? AND id != ?`).get(email.toLowerCase(), PRINCIPAL) as Compte | undefined;

/**
 * Le nom du compte principal à la création de la base : `lilian` sur hopla.page, `LIENS_PSEUDO_PRINCIPAL` sur une
 * instance auto-hébergée (`moi` à défaut). Lu une seule fois : une base existante garde le sien.
 */
export function pseudoPrincipal(env: Record<string, string | undefined> = process.env): string {
  if (EST_HOPLA_PAGE) return 'lilian';
  return pseudo(env.LIENS_PSEUDO_PRINCIPAL ?? '') || 'moi';
}

export function creerCompte(email: string, pseudo: string, maintenant = Date.now(), langue: Langue = 'fr'): Compte {
  const d = base();
  const e = email.toLowerCase(), p = pseudo.toLowerCase();
  if (d.prepare('SELECT 1 FROM comptes WHERE email = ? AND id != ?').get(e, PRINCIPAL)) throw new Error('Cette adresse a déjà un compte.');
  if (d.prepare('SELECT 1 FROM comptes WHERE pseudo = ?').get(p)) throw new Error('Ce pseudo est déjà pris.');
  if (d.prepare('SELECT 1 FROM attente WHERE pseudo = ? AND email != ?').get(p, e)) throw new Error('Ce pseudo est réservé par quelqu’un de la liste d’attente.');
  const id = nouvelId();
  d.exec('BEGIN');
  try {
    // Une personne de la liste d'attente qui reçoit son compte la quitte.
    d.prepare('DELETE FROM attente WHERE email = ?').run(e);
    // Depuis le 17 décembre 2026, plus d'essai sans carte : l'essai vient de l'abonnement Creem (`DEBUT_CARTE`).
    // Une instance sans paiement n'en a pas besoin non plus : chaque compte y a tout.
    d.prepare('INSERT INTO comptes (id, email, pseudo, cree) VALUES (?, ?, ?, ?)').run(id, e, p, maintenant);
    d.prepare('INSERT INTO pages (compte, valeur) VALUES (?, ?)').run(id, JSON.stringify(reglagesNouveauCompte(p, langue)));
    d.exec('COMMIT');
  } catch (error) { d.exec('ROLLBACK'); throw error; }
  return compteParId(id)!;
}

export function changerStatut(id: string, statut: Compte['statut']) {
  if (id === PRINCIPAL) throw new Error('Le compte principal ne se suspend pas.');
  base().prepare('UPDATE comptes SET statut = ? WHERE id = ?').run(statut, id);
  // Suspendre ferme aussi les sessions ouvertes.
  if (statut === 'suspendu') base().prepare('DELETE FROM jetons WHERE compte = ?').run(id);
}

/** Supprime un compte et tout ce qu'il possède. Ne touche pas à Creem : un abonnement se résilie avant (voir `suppression.ts`). */
export function supprimerCompte(id: string, d = base()) {
  if (id === PRINCIPAL) throw new Error('Le compte principal ne se supprime pas.');
  // Ses pages en plus partent avec lui.
  const ids = [id, ...(d.prepare('SELECT id FROM comptes WHERE proprietaire = ?').all(id) as { id: string }[]).map(l => l.id)];
  d.exec('BEGIN');
  try {
    for (const un of ids) {
      for (const table of ['blocs', 'medias', 'evenements', 'jetons', 'signalements', 'contacts', 'integrations', 'resumes', 'acces', 'vignettes_avant', 'cles_api', 'liens_courts', 'clics_courts', 'domaines']) d.prepare(`DELETE FROM ${table} WHERE compte = ?`).run(un);
      d.prepare('DELETE FROM pages WHERE compte = ?').run(un);
      d.prepare('DELETE FROM comptes WHERE id = ?').run(un);
    }
    d.exec('COMMIT');
  } catch (error) { d.exec('ROLLBACK'); throw error; }
}

/** Un nom mal tapé, changé juste après l'inscription : les liens partis sous l'ancien nom ne servent plus. */
export function changerPseudo(id: string, pseudo: string) {
  if (id === PRINCIPAL) throw new Error('Le compte principal garde son adresse.');
  const d = base();
  d.exec('BEGIN');
  try {
    d.prepare('UPDATE comptes SET pseudo = ? WHERE id = ?').run(pseudo.toLowerCase(), id);
    d.prepare('DELETE FROM jetons WHERE compte = ?').run(id);
    d.exec('COMMIT');
  } catch (error) { d.exec('ROLLBACK'); throw error; }
}

/** Une adresse mal tapée, corrigée juste après l'inscription : les liens partis à l'ancienne ne servent plus. */
export function changerEmail(id: string, email: string) {
  if (id === PRINCIPAL) throw new Error('L’adresse du compte principal se lit dans l’environnement.');
  const d = base();
  if (compteBrut(id)?.proprietaire) throw new Error('Une page en plus n’a pas d’adresse à elle.');
  d.exec('BEGIN');
  try {
    d.prepare('UPDATE comptes SET email = ? WHERE id = ?').run(email.toLowerCase(), id);
    d.prepare('DELETE FROM jetons WHERE compte = ?').run(id);
    d.exec('COMMIT');
  } catch (error) { d.exec('ROLLBACK'); throw error; }
}

/* ---- La liste d'attente ----
 * Depuis l'accueil, on réserve son nom (hopla.page/<pseudo>) avec son adresse ;
 * Lilian invite ensuite depuis l'onglet Comptes, et `creerCompte` retire la
 * réservation. Un nom réservé ne se donne à personne d'autre.
 */

/** Pris par une page ou par une réservation. */
export const nomPris = (pseudo: string) => !!base().prepare('SELECT 1 FROM comptes WHERE pseudo = ?1 UNION ALL SELECT 1 FROM attente WHERE pseudo = ?1').get(pseudo.toLowerCase());

/** Ce que l'adresse a déjà : une page, une réservation, ou rien. */
export function dejaInscrit(email: string): { compte: string } | { reservation: string } | null {
  const e = email.toLowerCase();
  const c = base().prepare('SELECT pseudo FROM comptes WHERE email = ? AND id != ?').get(e, PRINCIPAL) as { pseudo: string } | undefined;
  if (c) return { compte: c.pseudo };
  const r = base().prepare('SELECT pseudo FROM attente WHERE email = ?').get(e) as { pseudo: string } | undefined;
  return r ? { reservation: r.pseudo } : null;
}

/** Réserve un nom libre pour une adresse qui n'a encore rien ; null si le nom ou l'adresse est déjà pris. */
export function reserver(email: string, pseudo: string, maintenant = Date.now()): Reservation | null {
  const r = { id: nouvelId(), email: email.toLowerCase(), pseudo: pseudo.toLowerCase(), ts: maintenant };
  if (nomPris(r.pseudo) || dejaInscrit(r.email)) return null;
  try { base().prepare('INSERT INTO attente (id, email, pseudo, ts) VALUES (?, ?, ?, ?)').run(r.id, r.email, r.pseudo, r.ts); }
  catch { return null; }
  return r;
}

export const listerAttente = () => base().prepare('SELECT id, email, pseudo, ts FROM attente ORDER BY ts').all() as unknown as Reservation[];
export const reservationParId = (id: string) => base().prepare('SELECT id, email, pseudo, ts FROM attente WHERE id = ?').get(id) as Reservation | undefined;
export const retirerReservation = (id: string) => base().prepare('DELETE FROM attente WHERE id = ?').run(id);
export const reservationsDepuis = (depuis: number) => (base().prepare('SELECT COUNT(*) AS n FROM attente WHERE ts > ?').get(depuis) as { n: number }).n;
export const reservationParEmail = (email: string) => base().prepare('SELECT id, email, pseudo, ts FROM attente WHERE email = ?').get(email.toLowerCase()) as Reservation | undefined;
export const changerEmailReservation = (id: string, email: string) => base().prepare('UPDATE attente SET email = ? WHERE id = ?').run(email.toLowerCase(), id);
export const changerPseudoReservation = (id: string, pseudo: string) => base().prepare('UPDATE attente SET pseudo = ? WHERE id = ?').run(pseudo.toLowerCase(), id);
/** Les pages créées depuis `depuis` (le plafond du jour de l'inscription directe). */
export const comptesDepuis = (depuis: number) => (base().prepare('SELECT COUNT(*) AS n FROM comptes WHERE cree > ? AND id != ?').get(depuis, PRINCIPAL) as { n: number }).n;

/* ---- Plusieurs pages (10 novembre 2026, lot 6 d'après Taap.it, Premium) ---- */

/*
 * Une page en plus est un compte à part entière (son nom, ses réglages, ses blocs, ses stats, son nom de domaine), que
 * `proprietaire` rattache au compte de la personne. Elle n'a ni adresse e-mail à elle (un repère unique en tient lieu
 * dans la base, jamais lu), ni abonnement, ni essai : on y entre par le compte, et ses droits sont ceux du compte.
 */

/** Le compte qui paie et qui se connecte : lui-même, ou le propriétaire d'une page en plus. */
export const titulaire = (c: Compte): Compte => (c.proprietaire && compteBrut(c.proprietaire)) || c;
/** Le compte principal ou l'une de ses pages : tout leur est ouvert, sans abonnement. */
export const duPrincipal = (c: Compte) => c.id === PRINCIPAL || c.proprietaire === PRINCIPAL;

/** Les pages d'une personne, la première d'abord, à partir de n'importe laquelle. */
export function pagesDe(c: Compte): Compte[] {
  const racine = c.proprietaire || c.id;
  const premiere = compteBrut(racine);
  const autres = base().prepare(`${LIRE_COMPTE} WHERE proprietaire = ? ORDER BY cree, id`).all(racine) as unknown as Compte[];
  return [...(premiere ? [premiere] : []), ...autres].map(p => vue(p)!);
}

/** Ajoute une page au compte de `c`. Le nom se vérifie avant (`verifierNom`) ; ici, seulement qu'il est libre. */
export function creerPage(c: Compte, pseudo: string, langue: Langue = 'fr', maintenant = Date.now()): Compte {
  const d = base();
  const racine = c.proprietaire || c.id, p = pseudo.toLowerCase();
  if (nomPris(p)) throw new Error('Ce pseudo est déjà pris.');
  const id = nouvelId();
  d.exec('BEGIN');
  try {
    // `connexion` posée : la purge des pages jamais ouvertes ne la concerne pas, on y entre par le compte.
    d.prepare('INSERT INTO comptes (id, email, pseudo, cree, connexion, proprietaire) VALUES (?, ?, ?, ?, ?, ?)').run(id, `page:${id}`, p, maintenant, maintenant, racine);
    d.prepare('INSERT INTO pages (compte, valeur) VALUES (?, ?)').run(id, JSON.stringify(reglagesNouveauCompte(p, langue)));
    d.exec('COMMIT');
  } catch (error) { d.exec('ROLLBACK'); throw error; }
  return compteParId(id)!;
}

/** Fait passer une session d'une page à l'autre : le jeton change de compte, rien d'autre. */
export const deplacerJeton = (hash: string, compte: string) => Number(base().prepare("UPDATE jetons SET compte = ? WHERE hash = ? AND type = 'session'").run(compte, hash).changes) === 1;

/* ---- Offres et abonnement ---- */

/** Un produit créé dans Creem pour une offre et une période. Les anciens restent : leurs abonnés gardent leur offre. */
/** `devise` : 'USD' pour un produit en dollars (8 novembre 2026) ; absente, l'euro. */
/** `essai` : les jours offerts que le produit porte chez Creem (`trial_period_days`), absent sans essai. */
export interface ProduitCreem { id: string; plan: PlanPayant; periode: Periode; prix: number; actuel: boolean; devise?: 'USD'; essai?: number }

/** Les produits Creem connus de Hopla, tenus par « Créer les offres dans Creem » (onglet Comptes). */
export function lireCatalogue(): ProduitCreem[] {
  const ligne = base().prepare('SELECT valeur FROM reglages WHERE cle = ?').get('creem-produits') as { valeur: string } | undefined;
  try { return ligne ? (JSON.parse(ligne.valeur) as ProduitCreem[]) : []; } catch { return []; }
}
export const ecrireCatalogue = (produits: ProduitCreem[]) =>
  base().prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur').run('creem-produits', JSON.stringify(produits));

/** L'offre d'un produit Creem. Un produit inconnu est un Pro d'avant les quatre offres (les webhooks des autres produits sont écartés avant). */
export function produitConnu(id: string): ProduitCreem | undefined {
  return id ? lireCatalogue().find(p => p.id === id) : undefined;
}

/**
 * Une instance auto-hébergée sans Creem (29 octobre 2026, demandé par Lilian : « les users open source pourront aussi
 * générer des clés API ») : rien ne s'y vend, chaque compte a tout, comme le compte principal, API et MCP compris.
 * Avec `CREEM_API_KEY` et `CREEM_WEBHOOK_SECRET`, l'instance retrouve les offres, l'essai et leurs limites.
 */
export const sansPaiement = (env: Record<string, string | undefined> = process.env) =>
  !EST_HOPLA_PAGE && !(env.CREEM_API_KEY?.trim() && env.CREEM_WEBHOOK_SECRET?.trim());

/** Creem est branché : on peut vendre, et donc demander la carte à un compte neuf. */
const paiementBranche = (env: Record<string, string | undefined> = process.env) => !!(env.CREEM_API_KEY?.trim() && env.CREEM_WEBHOOK_SECRET?.trim());

/**
 * Où en est l'abonnement d'un compte : l'offre qu'il paie (celle de son produit, Pro pour un abonnement d'avant
 * les quatre offres), celle qu'on lui offre tant qu'elle court, et la plus haute des deux, qui est la sienne.
 * Le compte principal a tout, sans abonnement, comme chaque compte d'une instance sans paiement.
 */
function abonnementSelon(c: Compte, catalogue: ProduitCreem[], maintenant: number): Abonnement {
  if (duPrincipal(c) || sansPaiement()) return { plan: 'premium', payee: 'gratuit', statut: '', finPeriode: null, periode: null, portail: false, offerte: null, essai: null };
  const produit = c.abonnement_produit ? catalogue.find(p => p.id === c.abonnement_produit) : undefined;
  const payee: Plan = estPaye({ statut: c.abonnement_statut, finPeriode: c.fin_periode }, maintenant) ? produit?.plan ?? 'pro' : 'gratuit';
  const offerte = estPlanPayant(c.offerte) && (c.offerte_jusqu === null || maintenant < c.offerte_jusqu) ? { plan: c.offerte, jusqu: c.offerte_jusqu } : null;
  const sansEssai: Plan = offerte && rang(offerte.plan) > rang(payee) ? offerte.plan : payee;
  // L'essai passe devant tant qu'il court et qu'il donne plus : un abonné à Pro pendant son essai n'en a plus besoin.
  const essai = c.essai_jusqu !== null && maintenant < c.essai_jusqu && rang(PLAN_ESSAI) > rang(sansEssai) ? c.essai_jusqu : null;
  // Un compte d'après la carte à l'inscription sans rien qui le porte : pas de Gratuit, sa page attend une offre.
  const sansGratuit = c.cree >= DEBUT_CARTE && paiementBranche();
  const carte = sansGratuit && !essai && sansEssai === 'gratuit';
  return {
    plan: essai ? PLAN_ESSAI : sansEssai, payee,
    statut: c.abonnement_statut, finPeriode: c.fin_periode, periode: produit?.periode ?? null, portail: !!c.creem_client, offerte, essai,
    ...(sansGratuit ? { sansGratuit } : {}), ...(carte ? { carte } : {}),
  };
}
/** L'abonnement d'une page en plus est celui de son propriétaire. */
export const abonnement = (c: Compte, maintenant = Date.now()): Abonnement => abonnementSelon(titulaire(c), lireCatalogue(), maintenant);

export const planDuCompte = (id: string, maintenant = Date.now()): Plan => {
  const c = compteParId(id);
  return c ? abonnement(c, maintenant).plan : 'gratuit';
};

export const compteParAbonnement = (id: string) => (id ? base().prepare(`${LIRE_COMPTE} WHERE creem_abonnement = ?`).get(id) as Compte | undefined : undefined);
export const compteParClientCreem = (id: string) => (id ? base().prepare(`${LIRE_COMPTE} WHERE creem_client = ? AND id != ?`).get(id, PRINCIPAL) as Compte | undefined : undefined);

/**
 * Inscrit ce que Creem dit de l'abonnement. Les webhooks peuvent arriver dans
 * le désordre : un événement plus ancien que le dernier appliqué est ignoré.
 * Un nouvel abonnement repart de sa propre fin de période, jamais de celle de
 * l'ancien. Vrai si l'état a changé.
 */
export function appliquerAbonnement(id: string, a: { client: string; abonnement: string; statut: string; finPeriode: number | null; maj: number; produit?: string }): boolean {
  if (id === PRINCIPAL) return false;
  const r = base().prepare(`UPDATE comptes SET
      creem_client = CASE WHEN $client != '' THEN $client ELSE creem_client END,
      abonnement_produit = CASE WHEN $produit != '' THEN $produit WHEN $abonnement != '' AND $abonnement != creem_abonnement THEN '' ELSE abonnement_produit END,
      fin_periode = CASE WHEN $abonnement != '' AND $abonnement != creem_abonnement THEN $fin ELSE COALESCE($fin, fin_periode) END,
      creem_abonnement = CASE WHEN $abonnement != '' THEN $abonnement ELSE creem_abonnement END,
      abonnement_statut = $statut, abonnement_maj = $maj
    WHERE id = $id AND abonnement_maj <= $maj`).run({ client: a.client, abonnement: a.abonnement, fin: a.finPeriode, statut: a.statut, maj: a.maj, produit: a.produit ?? '', id });
  return Number(r.changes) > 0;
}

/** Un webhook déjà traité (Creem peut l'envoyer plusieurs fois) ; sinon il est noté. */
export function webhookDejaRecu(idEvenement: string, maintenant = Date.now()): boolean {
  const r = base().prepare('INSERT OR IGNORE INTO webhooks (id, recu) VALUES (?, ?)').run(idEvenement, maintenant);
  return Number(r.changes) === 0;
}
export const oublierWebhook = (idEvenement: string) => base().prepare('DELETE FROM webhooks WHERE id = ?').run(idEvenement);

/** Les conditions s'acceptent une fois pour toutes ses pages : elles se notent sur le compte. */
export const accepterCgu = (id: string, version: string, maintenant = Date.now()) => base().prepare('UPDATE comptes SET cgu = ?, cgu_le = ? WHERE id = ?').run(version, maintenant, compteBrut(id)?.proprietaire || id);

export const noterConnexion = (id: string, maintenant = Date.now()) => base().prepare('UPDATE comptes SET connexion = ? WHERE id = ?').run(maintenant, id);

/** La liste du back office de Lilian, avec de quoi juger l'activité de chaque page, et son abonnement tel que la fiche du compte le montre. */
export function listerComptes(maintenant = Date.now()): CompteResume[] {
  const lignes = base().prepare(`
    SELECT ${COLONNES_COMPTE},
      (SELECT COUNT(*) FROM blocs b WHERE b.compte = c.id) AS blocs,
      (SELECT COUNT(*) FROM evenements e WHERE e.compte = c.id AND e.type = 'vue' AND e.ts > ?) AS vues
    FROM comptes c ORDER BY c.id = ? DESC, c.cree DESC`).all(maintenant - 30 * 86_400_000, PRINCIPAL) as unknown as (Compte & { blocs: number; vues: number })[];
  const catalogue = lireCatalogue();
  const parId = new Map(lignes.map(c => [c.id, c]));
  return lignes.map(c => {
    // Une page en plus : l'adresse et l'abonnement de son propriétaire.
    const t = (c.proprietaire && parId.get(c.proprietaire)) || c;
    const a = abonnementSelon(t, catalogue, maintenant);
    return { id: c.id, email: t.email, pseudo: c.pseudo, statut: c.statut, cree: c.cree, connexion: c.connexion, blocs: c.blocs, vues: c.vues, principal: c.id === PRINCIPAL, plan: a.plan, abonnement: a, ...(c.proprietaire ? { pageDe: t.pseudo } : {}) };
  });
}

/**
 * Offre une offre à un compte, sans paiement, jusqu'à `jusqu` (null : sans fin). Elle remplace celle d'avant ;
 * l'abonnement Creem, s'il y en a un, n'est pas touché.
 */
export function offrir(id: string, plan: PlanPayant, jusqu: number | null, maintenant = Date.now()) {
  if (id === PRINCIPAL) throw new Error('Le compte principal a déjà tout.');
  base().prepare('UPDATE comptes SET offerte = ?, offerte_jusqu = ?, offerte_le = ? WHERE id = ?').run(plan, jusqu, maintenant, id);
}
/**
 * Les comptes dont l'essai finit dans `avant` ms ou a fini depuis moins de `apres` ms, et dont il reste un e-mail
 * à envoyer (`essai_rappel` sous `etape`) : ceux qui le prolongent par un abonnement ou une offre se trient ensuite.
 */
export const comptesEnFinDEssai = (etape: number, de: number, a: number) =>
  base().prepare(`${LIRE_COMPTE} WHERE essai_jusqu IS NOT NULL AND essai_jusqu > ? AND essai_jusqu <= ? AND essai_rappel < ? AND statut = 'actif' AND id != ?`)
    .all(de, a, etape, PRINCIPAL) as unknown as Compte[];
/** Réserve l'e-mail d'une étape de l'essai : vrai une seule fois par compte et par étape. */
export const reserverRappelEssai = (id: string, etape: number) =>
  Number(base().prepare('UPDATE comptes SET essai_rappel = ? WHERE id = ? AND essai_rappel < ?').run(etape, id, etape).changes) === 1;

/** Retire l'essai d'un compte : sa page passe tout de suite à ce qu'elle paie, ou à Gratuit. */
export const retirerEssai = (id: string) => base().prepare('UPDATE comptes SET essai_jusqu = NULL WHERE id = ?').run(id);
export const retirerOffre = (id: string) => base().prepare("UPDATE comptes SET offerte = '', offerte_jusqu = NULL, offerte_le = NULL WHERE id = ?").run(id);

/* ---- Pages et blocs ---- */

export function lireReglages(compte: string): Reglages {
  const ligne = base().prepare('SELECT valeur FROM pages WHERE compte = ?').get(compte) as { valeur: string } | undefined;
  if (!ligne) throw new Error('Compte inconnu.');
  return validerReglages(JSON.parse(ligne.valeur), REGLAGES_DEFAUT);
}

export function ecrireReglages(compte: string, reglages: Reglages) {
  base().prepare('UPDATE pages SET valeur = ? WHERE compte = ?').run(JSON.stringify(reglages), compte);
}

export function lireBlocs(compte: string): Bloc[] {
  const lignes = base().prepare('SELECT id, donnees FROM blocs WHERE compte = ? ORDER BY position, rowid').all(compte) as { id: string; donnees: string }[];
  return lignes.map(ligne => validerBloc(JSON.parse(ligne.donnees), ligne.id));
}

/** Un bloc nouveau s'ajoute en tête, comme on l'attend d'une page de liens. */
export function enregistrerBloc(compte: string, bloc: Bloc) {
  const d = base();
  const proprietaire = d.prepare('SELECT compte FROM blocs WHERE id = ?').get(bloc.id) as { compte: string } | undefined;
  if (proprietaire && proprietaire.compte !== compte) throw new Error('Bloc introuvable.');
  // Un seul bloc mis en avant à la fois (11 novembre 2026, demandé par Lilian) : celui qu'on allume éteint les autres.
  // Seulement quand il s'allume : une page qui en avait plusieurs avant les garde tant qu'on n'en allume pas un nouveau.
  const avant = proprietaire && (JSON.parse((d.prepare('SELECT donnees FROM blocs WHERE id = ?').get(bloc.id) as { donnees: string }).donnees) as Partial<Bloc>);
  if (bloc.vedette && !(avant && avant.vedette)) {
    const eteindre = d.prepare('UPDATE blocs SET donnees = ? WHERE id = ? AND compte = ?');
    for (const l of d.prepare('SELECT id, donnees FROM blocs WHERE compte = ? AND id != ?').all(compte, bloc.id) as { id: string; donnees: string }[]) {
      const autre = JSON.parse(l.donnees) as Bloc;
      if (autre.vedette) eteindre.run(JSON.stringify({ ...autre, vedette: false }), l.id, compte);
    }
  }
  if (proprietaire) {
    d.prepare('UPDATE blocs SET donnees = ? WHERE id = ? AND compte = ?').run(JSON.stringify(bloc), bloc.id, compte);
  } else {
    if ((d.prepare('SELECT COUNT(*) AS n FROM blocs WHERE compte = ?').get(compte) as { n: number }).n >= MAX_BLOCS) throw new Error('Deux cents blocs au plus.');
    const { min } = d.prepare('SELECT COALESCE(MIN(position), 0) AS min FROM blocs WHERE compte = ?').get(compte) as { min: number };
    d.prepare('INSERT INTO blocs (id, position, donnees, compte) VALUES (?, ?, ?, ?)').run(bloc.id, min - 1, JSON.stringify(bloc), compte);
  }
}

export function supprimerBloc(compte: string, id: string) {
  base().prepare('DELETE FROM blocs WHERE id = ? AND compte = ?').run(id, compte);
}

export function ordonner(compte: string, ids: string[]) {
  const d = base();
  const maj = d.prepare('UPDATE blocs SET position = ? WHERE id = ? AND compte = ?');
  d.exec('BEGIN');
  try { ids.forEach((id, i) => maj.run(i, id, compte)); d.exec('COMMIT'); } catch (error) { d.exec('ROLLBACK'); throw error; }
}

/* ---- Liens courts ---- */

/** Les liens courts d'un compte, le plus récent d'abord, avec leurs clics depuis toujours et sur sept jours. */
export function liensCourts(compte: string, maintenant = Date.now()): LienCourt[] {
  const depuis = jourDe(maintenant - 6 * 86_400_000);
  return base().prepare(`SELECT l.id, l.code, l.url, l.titre, l.cree,
      COALESCE((SELECT SUM(n) FROM clics_courts c WHERE c.lien = l.id), 0) AS clics,
      COALESCE((SELECT SUM(n) FROM clics_courts c WHERE c.lien = l.id AND c.jour >= ?), 0) AS semaine
    FROM liens_courts l WHERE l.compte = ? ORDER BY l.cree DESC, l.rowid DESC`).all(depuis, compte) as unknown as LienCourt[];
}

export const nombreLiensCourts = (compte: string) => (base().prepare('SELECT COUNT(*) AS n FROM liens_courts WHERE compte = ?').get(compte) as { n: number }).n;

/** Pose un lien court, ou change la destination et le nom de celui qui porte déjà cet `id`. Faux si le code est déjà pris sur cette page. */
export function ecrireLienCourt(compte: string, l: { id: string; code: string; url: string; titre: string }, maintenant = Date.now()): boolean {
  const d = base();
  const pris = d.prepare('SELECT id FROM liens_courts WHERE compte = ? AND code = ?').get(compte, l.code) as { id: string } | undefined;
  if (pris && pris.id !== l.id) return false;
  const existe = d.prepare('SELECT 1 FROM liens_courts WHERE id = ? AND compte = ?').get(l.id, compte);
  if (existe) d.prepare('UPDATE liens_courts SET code = ?, url = ?, titre = ? WHERE id = ? AND compte = ?').run(l.code, l.url, l.titre, l.id, compte);
  else d.prepare('INSERT INTO liens_courts (id, compte, code, url, titre, cree) VALUES (?, ?, ?, ?, ?, ?)').run(l.id, compte, l.code, l.url, l.titre, maintenant);
  return true;
}

export function supprimerLienCourt(compte: string, id: string) {
  const d = base();
  if (d.prepare('DELETE FROM liens_courts WHERE id = ? AND compte = ?').run(id, compte).changes) d.prepare('DELETE FROM clics_courts WHERE lien = ? AND compte = ?').run(id, compte);
}

export const lienCourtParCode = (compte: string, code: string) =>
  base().prepare('SELECT id, url FROM liens_courts WHERE compte = ? AND code = ?').get(compte, code) as { id: string; url: string } | undefined;

/** Un clic de plus aujourd'hui sur ce lien : un compteur par jour, rien du visiteur. */
export const compterClicCourt = (compte: string, lien: string, maintenant = Date.now()) =>
  base().prepare('INSERT INTO clics_courts (lien, compte, jour, n) VALUES (?, ?, ?, 1) ON CONFLICT (lien, jour) DO UPDATE SET n = n + 1').run(lien, compte, jourDe(maintenant));

/* ---- Le nom de domaine d'une page (10 novembre 2026, lot 6 d'après Taap.it) : un seul par compte, à personne d'autre ---- */

/** `attente` : posé, ses enregistrements DNS pas encore vus ; `certificat` : vus, le certificat arrive ; `actif` : la page y répond. */
export type EtatDomaine = 'attente' | 'certificat' | 'actif';
export interface Domaine { hote: string; compte: string; etat: EtatDomaine; cf: string; cree: number; verifie: number | null }
const LIRE_DOMAINE = 'SELECT hote, compte, etat, cf, cree, verifie FROM domaines';
export const domaineDuCompte = (compte: string) => base().prepare(`${LIRE_DOMAINE} WHERE compte = ?`).get(compte) as Domaine | undefined;
export const domaineParHote = (hote: string) => base().prepare(`${LIRE_DOMAINE} WHERE hote = ?`).get(hote.toLowerCase()) as Domaine | undefined;
/** Pose le nom d'un compte, à la place de celui qu'il avait ; faux quand un autre compte l'a déjà. */
export function poserDomaine(compte: string, hote: string, maintenant = Date.now()): boolean {
  const d = base();
  if (d.prepare('SELECT 1 FROM domaines WHERE hote = ? AND compte != ?').get(hote, compte)) return false;
  d.prepare('DELETE FROM domaines WHERE compte = ?').run(compte);
  d.prepare("INSERT INTO domaines (hote, compte, etat, cf, cree) VALUES (?, ?, 'attente', '', ?)").run(hote, compte, maintenant);
  return true;
}
export const noterDomaine = (compte: string, etat: EtatDomaine, cf: string, maintenant = Date.now()) =>
  base().prepare('UPDATE domaines SET etat = ?1, cf = ?2, verifie = CASE WHEN ?1 = \'attente\' THEN verifie ELSE COALESCE(verifie, ?3) END WHERE compte = ?4').run(etat, cf, maintenant, compte);
export const retirerDomaine = (compte: string) => base().prepare('DELETE FROM domaines WHERE compte = ?').run(compte);

/* ---- Médias ---- */

/** Ce qu'on garde : les images du back office (WebP, JPEG), les favicons des sites, tels quels (PNG), et depuis le 10 novembre 2026 un PDF ou un son (`lib/fichiers.ts`). */
export type ExtensionMedia = 'webp' | 'jpg' | 'png' | ExtensionFichier;

export function ajouterMedia(compte: string, octets: Uint8Array, extension: ExtensionMedia): string {
  const d = base();
  if (compte !== PRINCIPAL) {
    const quota = OFFRES[planDuCompte(compte)].quota;
    const { total } = d.prepare('SELECT COALESCE(SUM(LENGTH(octets)), 0) AS total FROM medias WHERE compte = ?').get(compte) as { total: number };
    if (total + octets.length > quota) throw new Error(/^(webp|jpg|png)$/.test(extension) ? 'Plus de place pour les images : supprime-en ou réutilise une image déjà envoyée.' : 'Plus de place pour ce fichier : choisis-en un plus léger.');
  }
  const id = nouvelId();
  d.prepare('INSERT INTO medias (id, extension, octets, cree, compte) VALUES (?, ?, ?, ?, ?)').run(id, extension, octets, Date.now(), compte);
  return id;
}

/**
 * Les images sont publiques (elles s'affichent sur les pages) : leur identifiant suffit à les lire. Celles d'un
 * compte suspendu ne se lisent plus, comme sa page : une image signalée ne reste pas en ligne par son adresse.
 */
export function lireMedia(id: string, extension: string): Uint8Array | null {
  const ligne = base().prepare(`SELECT m.octets FROM medias m JOIN comptes c ON c.id = m.compte
    WHERE m.id = ? AND m.extension = ? AND c.statut = 'actif'`).get(id, extension) as { octets: Uint8Array } | undefined;
  return ligne?.octets ?? null;
}

/* ---- Vignettes passées au favicon (voir favicons.ts) ---- */

export function garderVignette(compte: string, bloc: string, image: string, favicon: string, maintenant = Date.now()) {
  base().prepare('INSERT OR IGNORE INTO vignettes_avant (bloc, compte, image, favicon, ts) VALUES (?, ?, ?, ?, ?)').run(bloc, compte, image, favicon, maintenant);
}

export const vignettesGardees = () => base().prepare('SELECT bloc, compte, image, favicon FROM vignettes_avant').all() as { bloc: string; compte: string; image: string; favicon: string }[];

/** Un repère posé une fois pour toutes dans les réglages du serveur (une reprise déjà faite). */
export const repere = (cle: string) => !!base().prepare('SELECT 1 FROM reglages WHERE cle = ?').get(`repere:${cle}`);
export function poserRepere(cle: string, maintenant = Date.now()) {
  base().prepare('INSERT OR REPLACE INTO reglages (cle, valeur) VALUES (?, ?)').run(`repere:${cle}`, new Date(maintenant).toISOString());
}

/* ---- Clés d'API ---- */

/**
 * Les clés d'API d'un compte (28 octobre 2026) : pour l'API et le serveur MCP (voir `api.ts`). On ne garde que
 * l'empreinte de la clé et ses premiers caractères, de quoi la reconnaître dans Réglages ; la clé elle-même ne se
 * montre qu'une fois, à sa création.
 */
export const MAX_CLES_API = 10;

export const clesApi = (compte: string): CleApi[] => (base().prepare('SELECT id, nom, debut, ecriture, cree, utilisee FROM cles_api WHERE compte = ? ORDER BY cree DESC')
  .all(compte) as unknown as (Omit<CleApi, 'ecriture'> & { ecriture: number })[]).map(c => ({ ...c, ecriture: c.ecriture === 1 }));

export function ajouterCleApi(compte: string, c: { nom: string; hash: string; debut: string; ecriture: boolean }, maintenant = Date.now()): CleApi {
  const d = base();
  if ((d.prepare('SELECT COUNT(*) AS n FROM cles_api WHERE compte = ?').get(compte) as { n: number }).n >= MAX_CLES_API) {
    throw new Error(`${MAX_CLES_API} clés au plus : révoque celles qui ne servent plus.`);
  }
  const id = nouvelId();
  d.prepare('INSERT INTO cles_api (id, compte, nom, hash, debut, ecriture, cree) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, compte, c.nom, c.hash, c.debut, c.ecriture ? 1 : 0, maintenant);
  return { id, nom: c.nom, debut: c.debut, ecriture: c.ecriture, cree: maintenant, utilisee: null };
}

export const cleApiParEmpreinte = (hash: string) => base().prepare('SELECT id, compte, ecriture, utilisee FROM cles_api WHERE hash = ?').get(hash) as
  { id: string; compte: string; ecriture: number; utilisee: number | null } | undefined;

/** La dernière fois qu'une clé a servi, à la minute près : pas une écriture par appel. */
export const noterUsageCleApi = (id: string, maintenant = Date.now()) =>
  base().prepare('UPDATE cles_api SET utilisee = ?1 WHERE id = ?2 AND (utilisee IS NULL OR utilisee < ?1 - 60000)').run(maintenant, id);

export const revoquerCleApi = (compte: string, id: string) => base().prepare('DELETE FROM cles_api WHERE id = ? AND compte = ?').run(id, compte).changes > 0;

/* ---- Jetons de connexion et sessions (on ne garde que leur empreinte) ---- */

export function ajouterJeton(hash: string, type: 'connexion' | 'session', dureeMs: number, compte: string, maintenant = Date.now()) {
  // Une seule heure pour les deux colonnes : `expire - cree` vaut exactement la durée, que `jetonsRecents` sait trier.
  base().prepare('INSERT INTO jetons (hash, type, expire, cree, compte) VALUES (?, ?, ?, ?, ?)').run(hash, type, maintenant + dureeMs, maintenant, compte);
}

/**
 * Le compte d'un jeton valide (bon type, pas expiré, compte actif), ou null.
 * `consommer` l'efface.
 */
export function verifierJeton(hash: string, type: 'connexion' | 'session', consommer = false): string | null {
  const d = base();
  const ligne = d.prepare(`SELECT j.compte FROM jetons j JOIN comptes c ON c.id = j.compte
    WHERE j.hash = ? AND j.type = ? AND j.expire > ? AND c.statut = 'actif'
      AND NOT EXISTS (SELECT 1 FROM comptes p WHERE p.id = c.proprietaire AND p.statut != 'actif')`).get(hash, type, Date.now()) as { compte: string } | undefined;
  if (ligne && consommer) d.prepare('DELETE FROM jetons WHERE hash = ?').run(hash);
  return ligne?.compte ?? null;
}

export const supprimerJeton = (hash: string) => base().prepare('DELETE FROM jetons WHERE hash = ?').run(hash);

/**
 * Combien de liens de connexion envoyés depuis `depuis`, pour un compte ou pour tous (limites anti-abus).
 * `dureeMax` ne compte que les liens valables au plus ce temps-là (les liens de 15 minutes, pas les invitations d'une semaine).
 */
export function jetonsRecents(depuis: number, compte?: string, dureeMax?: number): { n: number; dernier: number } {
  const filtres = `${compte ? ' AND compte = ?' : ''}${dureeMax ? ' AND expire - cree <= ?' : ''}`;
  return base().prepare(`SELECT COUNT(*) AS n, COALESCE(MAX(cree), 0) AS dernier FROM jetons WHERE type = 'connexion' AND cree > ?${filtres}`)
    .get(depuis, ...(compte ? [compte] : []), ...(dureeMax ? [dureeMax] : [])) as { n: number; dernier: number };
}

/* ---- Statistiques ---- */

/** Le jour de Paris d'un instant (`2026-10-22`), le même que celui du calendrier des stats (`lib/periode.ts`). */
export { jourDe };

/**
 * Les événements du jour, pour un compte ou pour tout le serveur. Pour tout le serveur, la date seule obligerait
 * à parcourir toute la table à chaque visite : on ne lit que les dernières 26 heures (index sur `ts`), le plus
 * long des jours, changement d'heure compris.
 */
export function evenementsDuJour(maintenant = Date.now(), compte?: string): number {
  const d = base();
  const ligne = compte
    ? d.prepare('SELECT COUNT(*) AS n FROM evenements WHERE jour = ? AND compte = ?').get(jourDe(maintenant), compte)
    : d.prepare('SELECT COUNT(*) AS n FROM evenements WHERE jour = ? AND ts > ?').get(jourDe(maintenant), maintenant - 26 * 3_600_000);
  return (ligne as { n: number }).n;
}

export function ajouterEvenement(e: { compte: string; type: 'vue' | 'clic'; bloc: string | null; visiteur: string; source: string; appareil: string; ts?: number; integre?: boolean; app?: boolean; pays?: string; systeme?: string; navigateur?: string; langue?: string; ville?: string }) {
  const ts = e.ts ?? Date.now();
  if (Date.now() - derniere > 6 * 3_600_000) purger();
  base().prepare('INSERT INTO evenements (compte, type, bloc, jour, ts, visiteur, source, appareil, integre, app, pays, systeme, navigateur, langue, ville) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.compte, e.type, e.bloc, jourDe(ts), ts, e.visiteur, e.source, e.appareil, e.integre ? 1 : 0, e.app ? 1 : 0, e.pays ?? '', e.systeme ?? '', e.navigateur ?? '', e.langue ?? '', e.ville ?? '');
}

export function clicsParBloc(compte: string, jours = 30): Record<string, number> {
  const lignes = base().prepare("SELECT bloc, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'clic' AND ts > ? GROUP BY bloc").all(compte, Date.now() - jours * 86_400_000) as { bloc: string; n: number }[];
  return Object.fromEntries(lignes.map(l => [l.bloc, l.n]));
}

/** Quelqu'un a-t-il déjà vu la page (sur toute la durée de conservation) ? Une page vue a commencé : « Bien démarrer » se tait. */
export const pageDejaVue = (compte: string) => !!base().prepare("SELECT 1 FROM evenements WHERE compte = ? AND type = 'vue' LIMIT 1").get(compte);

/**
 * Les stats d'une période : les derniers jours jusqu'à aujourd'hui (`7`), ou des dates choisies
 * (`{ du, au }`, déjà ramenées à l'historique de l'offre par `lireStats`). Chaque chiffre se compare
 * à la période d'avant, de même longueur, qui finit la veille du premier jour.
 */
export function stats(compte: string, periode: PeriodeStats, maintenant = Date.now()): Stats {
  const d = base();
  const { du: debut, au: fin } = plageDe(periode, jourDe(maintenant));
  const jours = longueur({ du: debut, au: fin });
  const jourListe = Array.from({ length: jours }, (_, i) => ajouterJours(debut, i));
  const debutPrecedent = ajouterJours(debut, -jours), finPrecedent = ajouterJours(debut, -1);
  const totaux = (de: string, a: string) => d.prepare(`
    SELECT SUM(type = 'vue') AS vues, SUM(type = 'clic') AS clics, COUNT(DISTINCT CASE WHEN type = 'vue' THEN visiteur END) AS visiteurs
    FROM evenements WHERE compte = ? AND jour BETWEEN ? AND ?`).get(compte, de, a) as { vues: number | null; clics: number | null; visiteurs: number };
  const actuel = totaux(debut, fin);
  const avant = totaux(debutPrecedent, finPrecedent);
  const parJour = new Map((d.prepare(`SELECT jour, SUM(type = 'vue') AS vues, SUM(type = 'clic') AS clics, COUNT(DISTINCT CASE WHEN type = 'vue' THEN visiteur END) AS visiteurs
    FROM evenements WHERE compte = ? AND jour BETWEEN ? AND ? GROUP BY jour`).all(compte, debut, fin) as { jour: string; vues: number; clics: number; visiteurs: number }[]).map(l => [l.jour, l]));
  const titres = new Map(lireBlocs(compte).map(b => [b.id, b.titre || b.url]));
  // La période d'avant, pour dire ce qui monte : « ton lien YouTube a fait +40 % ».
  const avantPar = (sql: string) => new Map((d.prepare(sql).all(compte, debutPrecedent, finPrecedent) as { cle: string; n: number }[]).map(l => [l.cle, l.n]));
  const clicsAvant = avantPar(`SELECT bloc AS cle, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'clic' AND jour BETWEEN ? AND ? GROUP BY bloc`);
  const vuesAvant = avantPar(`SELECT source AS cle, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND jour BETWEEN ? AND ? GROUP BY source`);
  const paysAvant = avantPar(`SELECT pays AS cle, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND jour BETWEEN ? AND ? GROUP BY pays`);
  const blocs = (d.prepare(`SELECT bloc, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'clic' AND jour BETWEEN ? AND ? GROUP BY bloc ORDER BY n DESC LIMIT 20`).all(compte, debut, fin) as { bloc: string; n: number }[])
    .map(l => ({ id: l.bloc, titre: titres.get(l.bloc) ?? 'Bloc supprimé', clics: l.n, avant: clicsAvant.get(l.bloc) ?? 0 }));
  // Les clics venus du navigateur intégré d'une app : vers un lien qui a son app, et ouverts dedans.
  const urls = new Map(lireBlocs(compte).map(b => [b.id, b.url]));
  const integres = d.prepare(`SELECT bloc, SUM(app) AS ouverts, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'clic' AND integre = 1 AND jour BETWEEN ? AND ? GROUP BY bloc`).all(compte, debut, fin) as { bloc: string; ouverts: number; n: number }[];
  const apps = { integres: 0, versApp: 0, ouverts: 0 };
  for (const l of integres) {
    apps.integres += l.n;
    apps.ouverts += l.ouverts;
    if (appDe(urls.get(l.bloc) ?? '')) apps.versApp += l.n;
  }
  // Une page que personne n'a jamais vue n'a pas de courbe à montrer : sans vue sur les deux périodes, on regarde plus loin.
  const dejaVue = !!(actuel.vues || avant.vues) || pageDejaVue(compte);
  const groupe = (colonne: 'source' | 'appareil') => (d.prepare(`SELECT ${colonne} AS nom, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND jour BETWEEN ? AND ? GROUP BY ${colonne} ORDER BY n DESC LIMIT 8`).all(compte, debut, fin) as { nom: string; n: number }[])
    .map(l => ({ nom: l.nom, vues: l.n, avant: colonne === 'source' ? vuesAvant.get(l.nom) ?? 0 : 0 }));
  // Ce qu'on sait du visiteur depuis le 10 novembre 2026 : les vues d'avant, sans valeur, ne font pas une ligne « inconnu ».
  const detail = (colonne: 'systeme' | 'navigateur' | 'langue') => (d.prepare(`SELECT ${colonne} AS nom, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND ${colonne} != '' AND jour BETWEEN ? AND ? GROUP BY ${colonne} ORDER BY n DESC LIMIT 30`).all(compte, debut, fin) as { nom: string; n: number }[])
    .map(l => ({ nom: l.nom, vues: l.n }));
  return {
    jours, plage: typeof periode !== 'number',
    vues: actuel.vues ?? 0, visiteurs: actuel.visiteurs ?? 0, clics: actuel.clics ?? 0,
    serie: jourListe.map(jour => ({ jour, vues: parJour.get(jour)?.vues ?? 0, visiteurs: parJour.get(jour)?.visiteurs ?? 0, clics: parJour.get(jour)?.clics ?? 0 })),
    blocs, sources: groupe('source'), appareils: groupe('appareil'), apps,
    // Tous les pays de la période : la carte en montre huit, puis « Tout voir ».
    pays: (d.prepare(`SELECT pays, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND jour BETWEEN ? AND ? GROUP BY pays ORDER BY n DESC LIMIT 60`).all(compte, debut, fin) as { pays: string; n: number }[])
      .map(l => ({ code: l.pays, vues: l.n, avant: paysAvant.get(l.pays) ?? 0 })),
    villes: (d.prepare(`SELECT ville, pays, COUNT(*) AS n FROM evenements WHERE compte = ? AND type = 'vue' AND ville != '' AND jour BETWEEN ? AND ? GROUP BY ville, pays ORDER BY n DESC LIMIT 60`).all(compte, debut, fin) as { ville: string; pays: string; n: number }[])
      .map(l => ({ nom: l.ville, code: l.pays, vues: l.n })),
    systemes: detail('systeme'), navigateurs: detail('navigateur'), langues: detail('langue'),
    precedent: { vues: avant.vues ?? 0, visiteurs: avant.visiteurs ?? 0, clics: avant.clics ?? 0 },
    dejaVue,
  };
}

/* ---- « Rejoins ma liste » : les inscrits et le fournisseur branché ---- */

/** Ce qui part chez le fournisseur pour un inscrit (un webhook reçoit aussi sa date et sa provenance). */
export interface ContactAEnvoyer { id: string; email: string; prenom: string; ts: number; source: string }

/** Un nouvel inscrit, ou null s'il l'était déjà. */
export function ajouterContact(compte: string, c: { email: string; prenom: string; source: string; bloc: string }, maintenant = Date.now()): ContactAEnvoyer | null {
  const id = nouvelId();
  const email = c.email.toLowerCase();
  // L'adresse et le prénom sont chiffrés ; l'empreinte dit si l'adresse est déjà là.
  const r = base().prepare('INSERT OR IGNORE INTO contacts (id, compte, email, prenom, ts, source, bloc, empreinte) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, compte, chiffrer(process.env, email), c.prenom ? chiffrer(process.env, c.prenom) : '', maintenant, c.source, c.bloc, empreinte(process.env, compte, email));
  return Number(r.changes) ? { id, email, prenom: c.prenom, ts: maintenant, source: c.source } : null;
}

/** Un inscrit lu dans la base : son adresse et son prénom déchiffrés. */
const ouvrir = <T extends { email: string; prenom: string }>(c: T): T => ({ ...c, email: estChiffre(c.email) ? dechiffrer(process.env, c.email) : c.email, prenom: estChiffre(c.prenom) ? dechiffrer(process.env, c.prenom) : c.prenom });

export const contactsDuJour = (compte: string, maintenant = Date.now()) => (base().prepare('SELECT COUNT(*) AS n FROM contacts WHERE compte = ? AND ts > ?').get(compte, maintenant - 86_400_000) as { n: number }).n;
export const noterSynchro = (id: string, etat: 'ok' | 'erreur') => base().prepare('UPDATE contacts SET synchro = ? WHERE id = ?').run(etat, id);
export const supprimerContact = (compte: string, id: string) => base().prepare('DELETE FROM contacts WHERE id = ? AND compte = ?').run(id, compte);

const LIRE_CONTACT = 'SELECT id, email, prenom, ts, source, synchro FROM contacts WHERE compte = ?';
export const tousLesContacts = (compte: string) => (base().prepare(`${LIRE_CONTACT} ORDER BY ts DESC`).all(compte) as unknown as Contact[]).map(ouvrir);

export function resumeContacts(compte: string, maintenant = Date.now()) {
  const d = base();
  const { total, semaine, attente } = d.prepare(`SELECT COUNT(*) AS total, SUM(ts > ?) AS semaine, SUM(synchro != 'ok') AS attente FROM contacts WHERE compte = ?`).get(maintenant - 7 * 86_400_000, compte) as { total: number; semaine: number | null; attente: number | null };
  return { total, semaine: semaine ?? 0, enAttente: attente ?? 0, derniers: (d.prepare(`${LIRE_CONTACT} ORDER BY ts DESC LIMIT 50`).all(compte) as unknown as Contact[]).map(ouvrir) };
}

/** Les inscrits pas encore chez le fournisseur, du plus ancien au plus récent. */
export const contactsAEnvoyer = (compte: string, limite = 200) => (base().prepare(`SELECT id, email, prenom, ts, source FROM contacts WHERE compte = ? AND synchro != 'ok' ORDER BY ts LIMIT ?`).all(compte, limite) as unknown as ContactAEnvoyer[]).map(ouvrir);

export interface Integration { fournisseur: FournisseurListe; cle: string; liste: string; nom: string }
export const lireIntegration = (compte: string) => base().prepare('SELECT fournisseur, cle, liste, nom FROM integrations WHERE compte = ?').get(compte) as Integration | undefined;
export function ecrireIntegration(compte: string, i: Integration | null, maintenant = Date.now()) {
  const d = base();
  if (!i) { d.prepare('DELETE FROM integrations WHERE compte = ?').run(compte); return; }
  d.prepare('INSERT INTO integrations (compte, fournisseur, cle, liste, nom, maj) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (compte) DO UPDATE SET fournisseur = excluded.fournisseur, cle = excluded.cle, liste = excluded.liste, nom = excluded.nom, maj = excluded.maj')
    .run(compte, i.fournisseur, i.cle, i.liste, i.nom, maintenant);
  // Une autre liste : tous les inscrits sont à y envoyer.
  d.prepare("UPDATE contacts SET synchro = '' WHERE compte = ?").run(compte);
}

/** Réserve le résumé de la semaine d'un compte : faux s'il est déjà parti. */
export const reserverResume = (compte: string, semaine: string, maintenant = Date.now()) =>
  Number(base().prepare('INSERT OR IGNORE INTO resumes (compte, semaine, envoye) VALUES (?, ?, ?)').run(compte, semaine, maintenant).changes) > 0;

/* ---- Export (droit d'accès et de portabilité) ---- */

/**
 * Tout ce que le serveur garde d'un compte, lisible par un humain et par une
 * machine. Les événements sortent sans l'empreinte du visiteur, qui ne dit
 * rien à personne.
 */
export function exporter(compte: string) {
  const d = base();
  const c = compteParId(compte);
  if (!c) throw new Error('Compte inconnu.');
  const evenements = d.prepare('SELECT ts, type, bloc, source, appareil, pays, ville, systeme, navigateur, langue FROM evenements WHERE compte = ? ORDER BY ts').all(compte) as { ts: number; type: string; bloc: string | null; source: string; appareil: string; pays: string; ville: string; systeme: string; navigateur: string; langue: string }[];
  return {
    exporte: new Date().toISOString(),
    compte: {
      pseudo: c.pseudo, email: c.email || null, statut: c.statut, cree: new Date(c.cree).toISOString(),
      derniereConnexion: c.connexion ? new Date(c.connexion).toISOString() : null,
      conditionsAcceptees: c.cgu ? { version: c.cgu, le: c.cgu_le ? new Date(c.cgu_le).toISOString() : null } : null,
      abonnement: c.creem_abonnement ? { statut: c.abonnement_statut, finPeriode: c.fin_periode ? new Date(c.fin_periode).toISOString() : null, creemClient: c.creem_client, creemAbonnement: c.creem_abonnement } : null,
      essai: c.essai_jusqu ? { offre: PLAN_ESSAI, jusqu: new Date(c.essai_jusqu).toISOString() } : null,
      offreOfferte: c.offerte ? { offre: c.offerte, le: c.offerte_le ? new Date(c.offerte_le).toISOString() : null, jusqu: c.offerte_jusqu ? new Date(c.offerte_jusqu).toISOString() : null } : null,
    },
    reglages: lireReglages(compte),
    blocs: lireBlocs(compte),
    statistiques: evenements.map(e => ({ ...e, ts: new Date(e.ts).toISOString() })),
    inscrits: tousLesContacts(compte).map(c => ({ ...c, ts: new Date(c.ts).toISOString() })),
    domaine: domaineDuCompte(compte) ? { nom: domaineDuCompte(compte)!.hote, etat: domaineDuCompte(compte)!.etat, cree: new Date(domaineDuCompte(compte)!.cree).toISOString() } : null,
    liensCourts: liensCourts(compte).map(l => ({ code: l.code, url: l.url, titre: l.titre, cree: new Date(l.cree).toISOString(), clics: l.clics })),
    clesApi: clesApi(compte).map(c => ({ nom: c.nom, debut: c.debut, ecriture: c.ecriture, cree: new Date(c.cree).toISOString(), utilisee: c.utilisee ? new Date(c.utilisee).toISOString() : null })),
    listeBranchee: lireIntegration(compte) ? { fournisseur: lireIntegration(compte)!.fournisseur, liste: lireIntegration(compte)!.liste } : null,
  };
}

/**
 * Les images d'un compte pour l'export, une à la fois : un compte Pro peut en
 * garder 200 Mo, que le conteneur (256 Mo) ne tiendrait pas en une seule chaîne.
 */
export function* imagesExportees(compte: string): Generator<{ fichier: string; cree: string; donnees: string }> {
  const ids = base().prepare('SELECT id FROM medias WHERE compte = ? ORDER BY cree').all(compte) as { id: string }[];
  const une = base().prepare('SELECT id, extension, octets, cree FROM medias WHERE id = ?');
  for (const { id } of ids) {
    const m = une.get(id) as { id: string; extension: string; octets: Uint8Array; cree: number } | undefined;
    if (m) yield { fichier: `${m.id}.${m.extension}`, cree: new Date(m.cree).toISOString(), donnees: `data:image/${m.extension === 'jpg' ? 'jpeg' : m.extension};base64,${Buffer.from(m.octets).toString('base64')}` };
  }
}

/* ---- Signalements (DSA, article 16) ---- */

export interface Signalement { id: string; compte: string; pseudo: string; motif: string; details: string; email: string; ts: number; statut: 'ouvert' | 'sans-suite' | 'suspendu'; decision: string; traite: number | null }

export function ajouterSignalement(s: { compte: string; motif: string; details: string; email: string }, maintenant = Date.now()): string {
  const id = nouvelId();
  base().prepare('INSERT INTO signalements (id, compte, motif, details, email, ts) VALUES (?, ?, ?, ?, ?, ?)').run(id, s.compte, s.motif, s.details, s.email, maintenant);
  return id;
}

export const signalementsDepuis = (depuis: number) => (base().prepare('SELECT COUNT(*) AS n FROM signalements WHERE ts > ?').get(depuis) as { n: number }).n;

/** Les signalements ouverts d'abord, puis les derniers traités. */
export function listerSignalements(): Signalement[] {
  return base().prepare(`SELECT s.id, s.compte, COALESCE(c.pseudo, '') AS pseudo, s.motif, s.details, s.email, s.ts, s.statut, s.decision, s.traite
    FROM signalements s LEFT JOIN comptes c ON c.id = s.compte ORDER BY s.statut = 'ouvert' DESC, s.ts DESC LIMIT 100`).all() as unknown as Signalement[];
}

export const signalementParId = (id: string) => base().prepare(`SELECT s.*, COALESCE(c.pseudo, '') AS pseudo FROM signalements s LEFT JOIN comptes c ON c.id = s.compte WHERE s.id = ?`).get(id) as Signalement | undefined;

export function traiterSignalement(id: string, statut: 'sans-suite' | 'suspendu', decision: string, maintenant = Date.now()) {
  base().prepare("UPDATE signalements SET statut = ?, decision = ?, traite = ? WHERE id = ? AND statut = 'ouvert'").run(statut, decision, maintenant, id);
}

/** Pour les tests : repartir d'une base neuve. */
export function fermer() { db?.close(); db = null; ephemere = false; derniere = 0; }

/* Le mode drop : une place par visiteur (une empreinte propre au bloc, voir `server/acces.ts`). */
export function placesParBloc(compte: string): Record<string, number> {
  const lignes = base().prepare('SELECT bloc, COUNT(*) AS n FROM acces WHERE compte = ? GROUP BY bloc').all(compte) as { bloc: string; n: number }[];
  return Object.fromEntries(lignes.map(l => [l.bloc, l.n]));
}

export function prendrePlace(compte: string, bloc: string, visiteur: string, places: number, maintenant = Date.now()): 'ok' | 'deja' | 'complet' {
  const d = base();
  if (d.prepare('SELECT 1 FROM acces WHERE bloc = ? AND visiteur = ?').get(bloc, visiteur)) return 'deja';
  if (places) {
    const { n } = d.prepare('SELECT COUNT(*) AS n FROM acces WHERE bloc = ?').get(bloc) as { n: number };
    if (n >= places) return 'complet';
  }
  d.prepare('INSERT OR IGNORE INTO acces (bloc, compte, visiteur, ts) VALUES (?, ?, ?, ?)').run(bloc, compte, visiteur, maintenant);
  return 'ok';
}

export const remettrePlaces = (compte: string, bloc: string) => base().prepare('DELETE FROM acces WHERE compte = ? AND bloc = ?').run(compte, bloc);
