/*
 * Les textes légaux de Hopla, servis sur hopla.page/legal/<document>. Toute
 * modification des CGU ou de l'accord de traitement change `VERSION_CGU` : les
 * comptes invités les acceptent à nouveau à leur prochaine connexion.
 *
 * Ce ne sont pas des textes d'avocat : ils décrivent fidèlement ce que fait le
 * code (durées dans `server/db.ts`, `CONSERVATION`). Une relecture par un
 * professionnel est prévue avant l'ouverture publique.
 */

import { OFFRES, euros, montant } from './abonnement.ts';
import { EST_HOPLA_PAGE, INSTANCE, NOM_EDITEUR } from './instance.ts';
import { NOM_ADMIN, NOM_PUBLIC } from './types.ts';

/** « 9 € par mois ou 79 € par an (9 $ et 79 $ hors de France) » : le prix d'une offre, tel que Creem le facture, dans ses deux monnaies (8 novembre 2026). */
const prixDe = (p: 'starter' | 'pro' | 'premium') => `${euros(OFFRES[p].prix.mois)} par mois ou ${euros(OFFRES[p].prix.an)} par an (${montant(OFFRES[p].prix.mois, 'fr', 'USD')} et ${montant(OFFRES[p].prix.an, 'fr', 'USD')} hors de France)`;

export const VERSION_CGU = '2026-12-17.1';
/** L'adresse de contact : celle de hopla.page, ou `LIENS_CONTACT_LEGAL` pour une instance auto-hébergée (`lib/instance.ts`). */
export const CONTACT_LEGAL = INSTANCE.contact;

export interface DocumentLegal { titre: string; resume: string; sections: { titre: string; texte: string[] }[] }

export const DOCUMENTS = ['cgu', 'traitement-des-donnees', 'confidentialite', 'sous-traitants', 'mentions-legales'] as const;
export type NomDocument = (typeof DOCUMENTS)[number];

/** L'éditeur de Hopla, d'après son avis de situation au répertoire Sirene du 25 octobre 2026, ou celui de l'instance. */
const EDITEUR = INSTANCE.editeur;

const HEBERGEUR = INSTANCE.hebergeur;

export const LEGAL: Record<NomDocument, DocumentLegal> = {
  cgu: {
    titre: 'Conditions générales d’utilisation',
    resume: `Les règles du service Hopla, en vigueur depuis le 10 novembre 2026 (version ${VERSION_CGU}).`,
    sections: [
      { titre: 'Le service', texte: [
        'Hopla permet de publier une page de liens personnelle à l’adresse ' + NOM_PUBLIC + '/<pseudo>, et de la gérer depuis un back office, sur ' + NOM_ADMIN + '. Le service est édité par ' + (EST_HOPLA_PAGE ? 'la société ' : '') + NOM_EDITEUR + ' (voir les mentions légales).',
        'Hopla existe en offres payantes (voir « Les offres payantes et leur paiement »), et en version gratuite pour les pages créées avant le 17 décembre 2026. Il peut évoluer, s’interrompre pour maintenance ou s’arrêter : dans ce dernier cas, tu es prévenu par e-mail au moins 30 jours avant, et tu peux exporter tes données jusqu’au dernier jour.',
      ] },
      { titre: 'Ton compte', texte: [
        'Tu te connectes avec ton adresse e-mail, par un lien à usage unique. Tu es responsable de l’accès à ta boîte mail : quiconque y accède peut ouvrir ton back office.',
        'Tu peux télécharger toutes tes données et supprimer ton compte à tout moment, depuis l’onglet Réglages. La suppression est immédiate et définitive. Si tu as un abonnement, elle le résilie au même moment : plus aucun paiement ne part, et la période en cours n’est pas remboursée, sauf dans les 14 jours qui suivent ton premier paiement (voir « Les offres payantes et leur paiement »).',
      ] },
      { titre: 'Les offres payantes et leur paiement', texte: [
        'Depuis le 17 décembre 2026, une nouvelle page demande une offre payante pour être en ligne. Les pages créées avant cette date gardent la version gratuite, pour toujours : ta page, avec cinq blocs (les titres de section et les textes n’en font pas partie), dont tes liens partenaires avec leur mention « Publicité », tes vidéos et ta musique lues dans la page, ta dernière vidéo YouTube toujours à jour, tes questions fréquentes, ta carte de visite, ton adresse, des galeries de trois photos, tes liens réservés aux plus de 18 ans, l’ordre de tes liens selon le réseau d’où arrive le visiteur, et les vingt thèmes. Trois offres payantes s’y ajoutent, chacune avec tout ce que comprend la précédente.',
        'Chaque offre commence par 7 jours offerts. Ta carte bancaire est demandée par Creem quand tu choisis ton offre, pour garder Hopla sans faux comptes ; rien n’est prélevé pendant ces 7 jours, et si tu résilies avant leur fin depuis l’onglet Réglages, tu ne paies rien. Sinon, ton abonnement commence au huitième jour. Sans offre, ta page n’est pas en ligne, mais rien n’est effacé : prendre une offre la remet en place.',
        'Les comptes ouverts avant le 17 décembre 2026 avec 14 jours de Pro offerts sans carte les gardent jusqu’à leur terme ; à leur fin, rien n’est prélevé et la page reste en ligne en version gratuite.',
        `Starter, à ${prixDe('starter')} : ta page sans la mention Hopla, des blocs sans limite, ta vitrine (tes produits et leur prix, ta prise de rendez-vous, un bouton pour te soutenir, le code promo de tes liens partenaires), ton formulaire de contact, des galeries jusqu’à douze photos, tes couleurs et ta police, ton image de fond, ta photo de profil en grand, tes liens en grille sous un titre, tes liens programmés à l’avance, les avis de tes clients, tes statistiques détaillées sur 30 jours, le suivi UTM de tes liens et la redirection de ta page vers une autre adresse. Pro, à ${prixDe('pro')} : ta page selon l’heure et selon le pays du visiteur, les drops, ta liste e-mail, que tu peux brancher sur ta newsletter ou ton outil d’automatisation, avec un cadeau contre l’inscription, tes derniers articles lus dans ton flux RSS, et tes statistiques sur un an. Premium, à ${prixDe('premium')}, ajoutera ton propre nom de domaine et jusqu’à trois pages ; il n’est pas encore en vente.`,
        'Les visites de ta page sont comptées dans toutes les versions, mais seules les offres payantes te montrent tes statistiques : en prendre une te donne aussi celles d’avant, dans la limite de son historique.',
        'Les prix sont toutes taxes comprises. L’abonnement se renouvelle automatiquement à la fin de chaque période, au mois ou à l’an selon ton choix.',
        'Le paiement passe par Creem (creem.io), service de la société Armitage Labs OÜ (registre estonien n° 16977866, Rotermanni 14, 10111 Tallinn, Estonie), revendeur officiel de l’abonnement : c’est Creem qui te le vend, encaisse le paiement, t’envoie la facture et reverse la TVA. Ses conditions de vente s’ajoutent à celles-ci pour le paiement. Hopla ne voit ni ne garde jamais ton numéro de carte.',
        'Tu peux changer d’offre à tout moment depuis l’onglet Réglages : le changement s’applique tout de suite, et Creem facture ou rembourse la différence au prorata de la période en cours.',
        'Tu peux résilier à tout moment, sans frais, depuis l’onglet Réglages (« Résilier mon abonnement ») : ton offre reste active jusqu’à la fin de la période déjà payée, puis ta page repasse en gratuit si elle a été créée avant le 17 décembre 2026, ou n’est plus en ligne sinon, sans rien effacer. Ce que la version gratuite ne comprend pas (tes blocs au-delà des cinq premiers, tes couleurs, un compte à rebours, un avis, ta vitrine et tes codes promo, une règle selon l’heure ou le pays, un drop, un formulaire de liste et son cadeau, tes derniers articles, tes statistiques) cesse de s’afficher, mais rien n’est effacé : reprendre une offre le remet en place. Les dates déjà posées sur un bloc continuent de s’appliquer ; en poser de nouvelles demande une offre.',
        'Les pages créées avant le 21 octobre 2026 gardent, sans abonnement, tout ce que la version gratuite comprenait alors : toutes les fonctions sauf la page sans mention, et leurs statistiques sur sept jours. La vitrine, venue après, demande Starter. Les pages créées avant le 25 octobre 2026 gardent aussi des blocs sans limite.',
        'Tu disposes de 14 jours après ton premier paiement pour changer d’avis : écris à ' + CONTACT_LEGAL + ' et tu es remboursé en entier. Si le prix change, tu es prévenu par e-mail au moins 30 jours avant ; le nouveau prix ne s’applique qu’au renouvellement suivant, et tu peux résilier d’ici là.',
      ] },
      { titre: 'Ce que tu publies', texte: [
        'Tu restes propriétaire de ce que tu publies (textes, images, liens) et seul responsable de son contenu. Tu nous autorises à l’héberger et à l’afficher sur ta page, le temps que ton compte existe.',
        'Hopla ne vend rien, ne réserve rien et n’encaisse rien pour toi : un produit, une prise de rendez-vous ou un bouton de soutien mènent au site qui vend, réserve ou reçoit le paiement (ta boutique, Calendly, PayPal…), dont les conditions s’appliquent. Tu restes seul responsable de ce que tu proposes, du prix affiché et de tes obligations de vendeur.',
        'Un lien publié contre une rémunération ou un avantage (affiliation, partenariat, produit offert) porte la mention « Publicité » ou « Collaboration commerciale », comme le demande la loi du 9 juin 2023 sur l’influence commerciale : le bloc « Lien partenaire » l’affiche pour toi, dans toutes les versions.',
        'Sont interdits : les contenus illégaux, les arnaques et le hameçonnage, les liens vers des logiciels malveillants, l’incitation à la haine ou à la violence, le harcèlement, les contenus pornographiques ou impliquant des mineurs, l’usurpation d’identité, les faux avis, les témoignages inventés et les chiffres trompeurs (bloc « Avis et preuves »), et la reproduction d’œuvres ou d’images sans en avoir les droits.',
        'Un lien vers ce que la loi réserve aux adultes (l’alcool, les jeux d’argent, un contenu pour public averti) porte la mention « Réservé aux plus de 18 ans » : ta page demande alors au visiteur de confirmer son âge avant de l’ouvrir. Cette mention n’autorise aucun des contenus interdits ci-dessus.',
      ] },
      { titre: 'Signalements et modération', texte: [
        'Chaque page porte un lien « Signaler ». Tout signalement est lu par une personne, pas par un algorithme, et traité dans les meilleurs délais.',
        'Si une page enfreint ces règles ou la loi, elle peut être suspendue. Tu reçois alors un e-mail qui explique la décision, les faits et la règle en cause, et comment la contester : il suffit de répondre à ce message. La personne qui a signalé la page est informée de la décision si elle a laissé son adresse.',
        'En cas de contenu laissant craindre une infraction menaçant la vie ou la sécurité de quelqu’un, les autorités compétentes sont prévenues.',
      ] },
      { titre: 'Données personnelles', texte: [
        'Pour les données de ton compte, Hopla est responsable de traitement (voir la politique de confidentialité). Pour les statistiques de visite de ta page, Hopla agit pour ton compte, comme sous-traitant : l’accord de traitement des données fait partie de ces conditions.',
      ] },
      { titre: 'Responsabilité', texte: [
        'Le service est fourni tel quel, avec soin mais sans garantie de disponibilité permanente. Hopla n’est pas responsable des sites vers lesquels pointent les liens publiés par les utilisateurs.',
      ] },
      { titre: 'Modifications et droit applicable', texte: [
        'Si ces conditions changent, tu es prévenu et tu les acceptes à nouveau à ta connexion suivante ; tu peux aussi supprimer ton compte.',
        'Ces conditions sont régies par le droit français. En cas de litige, une solution amiable est recherchée d’abord, en écrivant à ' + CONTACT_LEGAL + '.',
      ] },
    ],
  },

  'traitement-des-donnees': {
    titre: 'Accord de traitement des données',
    resume: `L’accord de sous-traitance prévu par l’article 28 du RGPD, entre toi (responsable de traitement) et Hopla (sous-traitant), pour les données des visiteurs de ta page. Version ${VERSION_CGU}.`,
    sections: [
      { titre: 'Objet', texte: [
        'Hopla mesure l’audience de ta page pour toi : nombre de vues, de visiteurs et de clics, provenance, pays, ville, langue, type d’appareil, système et navigateur. Si tu ajoutes le bloc « Rejoins ma liste », Hopla recueille aussi pour toi les adresses des personnes qui s’y inscrivent. Si tu ajoutes « Me contacter », Hopla transmet à ta boîte e-mail les messages que tes visiteurs t’y laissent. Il ne fait rien d’autre de ces données et ne les utilise pas pour son propre compte.',
      ] },
      { titre: 'Données traitées', texte: [
        'Pour chaque visite ou clic : la date, le lien cliqué, la provenance (site d’origine ou paramètre de campagne), le type d’appareil (mobile, ordinateur, tablette), son système et la famille de son navigateur, sans leur version, la première langue du navigateur, le pays et la ville tels que Cloudflare les déduit de la connexion, jamais plus précis que la ville, et une empreinte anonyme du visiteur, recalculée chaque jour à partir d’un secret du serveur, de l’adresse IP et du navigateur. L’adresse IP elle-même n’est jamais enregistrée, aucun cookie n’est déposé chez le visiteur, et l’empreinte ne permet pas de le suivre d’un jour à l’autre ni d’un site à l’autre.',
        'Pour le bloc « Rejoins ma liste » : l’adresse e-mail, le prénom s’il est demandé, la date d’inscription et la provenance. Ces inscrits sont gardés tant que tu ne les retires pas, ou que ton compte existe. Si tu branches un outil dans l’onglet Intégrations (une newsletter comme Brevo, Mailchimp, Kit, MailerLite, beehiiv ou Systeme.io, ou un webhook Make, Zapier ou n8n), chaque inscrit lui est transmis sur ton instruction : cet outil, que tu choisis, agit alors pour toi, sous ton propre contrat avec lui. Ta clé d’API, ou l’adresse de ton webhook, est chiffrée sur le serveur. Substack n’a pas d’API : tes inscrits n’y vont que si tu les y importes toi-même.',
        'Pour « Me contacter » : le nom s’il est donné, l’adresse e-mail et le message du visiteur, transmis aussitôt par e-mail à l’adresse de ton compte, avec son adresse pour lui répondre. Hopla n’en garde aucune copie.',
      ] },
      { titre: 'Durée', texte: [
        'Les données sont gardées 13 mois au plus, puis effacées automatiquement. Elles sont effacées immédiatement si tu supprimes ton compte.',
      ] },
      { titre: 'Engagements de Hopla', texte: [
        'Traiter les données uniquement sur tes instructions, c’est-à-dire pour afficher tes statistiques. Garantir la confidentialité des personnes qui y ont accès. Mettre en œuvre des mesures de sécurité adaptées : connexion sans mot de passe par lien à usage unique, sessions protégées, limites anti-abus. N’employer que les sous-traitants listés sur la page « Sous-traitants », et te prévenir de tout changement. T’aider à répondre aux demandes des personnes concernées. Te prévenir sans délai, et au plus tard sous 48 heures, de toute violation de données touchant ta page. Effacer les données à la fin du service, et te permettre de les exporter avant.',
      ] },
      { titre: 'Tes engagements', texte: [
        'Informer les visiteurs de ta page de la mesure d’audience (le lien « Confidentialité » en bas de ta page le fait pour toi), et ne pas ajouter à ta page de données personnelles de tiers sans base légale. Pour une liste d’inscrits : n’écrire aux personnes que pour ce qu’annonce ton bloc, et permettre la désinscription dans chaque e-mail.',
      ] },
    ],
  },

  confidentialite: {
    titre: 'Politique de confidentialité',
    resume: 'Ce que Hopla sait de toi, pourquoi, combien de temps, et comment exercer tes droits.',
    sections: [
      { titre: 'Qui est responsable', texte: [
        `${NOM_EDITEUR}, éditeur de Hopla (voir les mentions légales). Pour toute question ou demande : ${CONTACT_LEGAL}.`,
      ] },
      { titre: 'Si tu visites une page', texte: [
        'Aucun cookie n’est déposé, aucune publicité, aucun traceur d’un site à l’autre. Le serveur compte les vues et les clics de la page pour son propriétaire, avec une empreinte anonyme renouvelée chaque jour, ton pays et ta ville, que Cloudflare déduit de ta connexion, la langue, le système et la famille de ton navigateur ; ton adresse IP n’est pas enregistrée, et rien n’est plus précis que la ville. Ton pays sert aussi, le temps de la visite, à montrer ou non les liens que le propriétaire réserve à certains pays. Ces statistiques sont gardées 13 mois. C’est une mesure d’audience strictement limitée, qui entre dans l’exemption de consentement prévue par la CNIL.',
        'Le lecteur d’une vidéo (YouTube, Vimeo, TikTok) ou d’une musique (Spotify, Apple Music, Apple Podcasts, Deezer, SoundCloud), la carte d’une adresse (Google Maps), comme l’agenda d’une prise de rendez-vous (Calendly, Cal.com, Google Agenda), ne se charge dans la page que si tu le touches : ce service applique alors ses propres règles, cookies compris. Les derniers articles d’un blog ou d’un podcast, et la dernière vidéo d’une chaîne, sont lus par le serveur de Hopla : ton navigateur ne contacte ce site que si tu ouvres un article. Un produit, un bouton de soutien ou un lien te mène sur un autre site, qui a les siennes ; si le propriétaire de la page l’a choisi, ce lien dit au site d’arrivée que tu viens de Hopla (utm_source=hopla), sans rien dire de toi.',
        'Tu peux t’y opposer : un navigateur qui bloque les requêtes vers ' + NOM_PUBLIC + '/api/evenement (la plupart des bloqueurs de contenus le permettent) n’est pas compté, sans que la page cesse de fonctionner. Le propriétaire de la page est responsable de ces statistiques ; Hopla les traite pour lui.',
        'Si tu t’inscris à la liste d’une page (« Rejoins ma liste »), ton adresse et, s’il est demandé, ton prénom vont à son propriétaire, qui seul décide des e-mails qu’il t’envoie ; il peut les transmettre à son outil d’envoi ou d’automatisation (Brevo, Mailchimp, Kit, Substack ou Make, par exemple). Si la page offre un cadeau à l’inscription, son lien s’ouvre une fois ton adresse donnée, sur le site où le propriétaire l’a déposé. Pour te désinscrire ou faire effacer ton adresse, écris-lui, ou à ' + CONTACT_LEGAL + '.',
        'Si tu écris par « Me contacter », ton nom, ton adresse et ton message partent par e-mail au propriétaire de la page, qui te répond à cette adresse ; Hopla ne les garde pas. Enregistrer une carte de visite dans tes contacts ne dit rien de toi à Hopla.',
        'Pour un lien à accès réservé (mode drop), Hopla garde, pour compter les places, une empreinte chiffrée propre à ce lien, tirée de ton adresse IP et de ton navigateur : elle ne sert qu’à ça, ne permet pas de te suivre d’un lien à l’autre, et s’efface au bout de treize mois.',
      ] },
      { titre: 'Si tu réserves ton nom', texte: [
        'Ton adresse e-mail et le nom choisi, pour te garder ce nom, te confirmer la réservation et t’envoyer ton invitation. Base légale : ta demande (mesures précontractuelles). Gardés jusqu’à ton invitation, et effacés au bout d’un an au plus. Pour les effacer avant, réponds à l’e-mail de confirmation ou écris à ' + CONTACT_LEGAL + '.',
      ] },
      { titre: 'Si tu as un compte', texte: [
        'Ton adresse e-mail, ton pseudo, la date de création et de dernière connexion, la version des conditions acceptées, et ce que tu publies (réglages, blocs, images). Base légale : l’exécution du contrat (les CGU). Ces données sont gardées tant que ton compte existe, et effacées dès que tu le supprimes. Une page où tu n’entres jamais (aucun lien de connexion utilisé) est effacée avec ton adresse un mois après sa création, une fois expirés les liens qu’on t’a envoyés et l’offre qu’on t’a offerte : son nom redevient libre.',
        'Si tu prends une offre payante : l’identifiant de client, d’abonnement et de produit que Creem nous transmet, le statut de l’abonnement et sa date de renouvellement, pour savoir quelle offre a ta page. Ton nom, ton adresse de facturation, ta carte et tes factures restent chez Creem, qui en est responsable pour le paiement et la facturation. Supprimer ton compte résilie ton abonnement chez Creem ; si Creem ne le confirme pas, l’éditeur reçoit par e-mail ton pseudo et ces identifiants, le temps de le résilier à la main.',
        'Si l’éditeur t’offre une offre : laquelle, le jour où il te l’a offerte et sa fin, pour savoir quelle offre a ta page.',
        'Les liens de connexion et les sessions ne sont gardés que sous forme d’empreinte, et effacés à leur expiration (15 minutes, 24 heures pour un lien que l’éditeur t’envoie, 7 jours pour une invitation, 90 jours pour une session).',
      ] },
      { titre: 'Si tu signales une page', texte: [
        'Le motif, ton explication et, si tu la donnes, ton adresse e-mail, pour te tenir informé de la décision. Base légale : l’obligation légale de traiter les signalements (règlement sur les services numériques). Gardés un an après la décision.',
      ] },
      { titre: 'Protection contre les attaques', texte: [
        'Les visites de ' + NOM_PUBLIC + ' et du back office passent par Cloudflare, qui arrête les attaques et les robots avant le serveur. Cloudflare voit alors ton adresse IP, ton navigateur et l’adresse demandée, le temps d’acheminer la requête ; il ne dépose pas de cookie. Base légale : l’intérêt légitime de Hopla à protéger le service et ceux qui s’en servent.',
        'Les formulaires publics (connexion, création de page, signalement, « Rejoins ma liste », « Me contacter ») passent aussi par Turnstile, la vérification anti-robot de Cloudflare. Elle ne se charge que lorsque tu te sers de l’un d’eux, et ne montre une case à cocher qu’à un visiteur jugé suspect.',
      ] },
      { titre: 'Où vont les données', texte: [
        'Nulle part ailleurs que chez les sous-traitants listés sur la page dédiée : l’hébergeur, le service d’envoi des e-mails, et Cloudflare, qui protège le service. Pour un abonnement, Creem reçoit ton adresse e-mail au moment du paiement. Rien n’est vendu ni partagé à des fins publicitaires.',
      ] },
      { titre: 'Tes droits', texte: [
        'Tu peux accéder à tes données, les corriger, les effacer, les récupérer dans un format lisible par une machine, t’opposer à un traitement ou en demander la limitation. Avec un compte, l’export et la suppression se font en un clic dans l’onglet Réglages. Pour le reste, écris à ' + CONTACT_LEGAL + ' : réponse sous un mois.',
        'Tu peux aussi saisir la CNIL (cnil.fr) si tu estimes que tes droits ne sont pas respectés.',
      ] },
    ],
  },

  'sous-traitants': {
    titre: 'Sous-traitants',
    resume: 'Les seules sociétés qui traitent des données pour Hopla. Tout ajout est annoncé par e-mail aux comptes avant d’entrer en vigueur.',
    sections: [
      { titre: 'Hostinger', texte: [
        `Hébergement du serveur et de la base de données. ${HEBERGEUR} : société établie dans l’Union européenne.`,
      ] },
      { titre: 'Resend', texte: [
        'Envoi des e-mails : liens de connexion, réservations de nom, invitations, décisions de modération, messages laissés par « Me contacter ». Ne reçoit que l’adresse du destinataire et le contenu du message. Resend, Inc., États-Unis ; le transfert est encadré par l’accord de traitement de Resend et les clauses contractuelles types de la Commission européenne.',
      ] },
      { titre: 'Cloudflare', texte: [
        'Protection et acheminement du trafic de ' + NOM_PUBLIC + ' et ' + NOM_ADMIN + ', et vérification anti-robot des formulaires publics (Turnstile). Voit l’adresse IP, le navigateur et l’adresse demandée de chaque visite, le temps de l’acheminer ; ne dépose pas de cookie. Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, États-Unis ; le transfert est encadré par l’accord de traitement de Cloudflare et les clauses contractuelles types de la Commission européenne.',
      ] },
      { titre: 'Creem', texte: [
        'Paiement des offres payantes (creem.io), par Armitage Labs OÜ, Rotermanni 14, 10111 Tallinn, Estonie. Creem n’est pas un sous-traitant au sens strict : revendeur officiel de l’abonnement, il est responsable des données de paiement et de facturation qu’il collecte. Hopla lui transmet ton adresse e-mail et l’identifiant de ton compte au moment du paiement, et reçoit en retour l’état de l’abonnement.',
      ] },
    ],
  },

  'mentions-legales': {
    titre: 'Mentions légales',
    resume: 'Qui édite et héberge Hopla.',
    sections: [
      { titre: 'Éditeur', texte: [
        ...(EST_HOPLA_PAGE ? [
          `${EDITEUR}. SIREN 991 735 036, RCS Créteil, SIRET du siège 991 735 036 00014, TVA intracommunautaire FR71991735036.`,
          `Contact : ${CONTACT_LEGAL}, 06 67 03 66 74. Directeur de la publication : ${INSTANCE.directeur}.`,
        ] : [`${EDITEUR}.`, `Contact : ${CONTACT_LEGAL}. Directeur de la publication : ${INSTANCE.directeur}.`]),
      ] },
      { titre: 'Hébergeur', texte: [EST_HOPLA_PAGE ? HEBERGEUR + ', www.hostinger.com.' : HEBERGEUR + '.'] },
      { titre: 'Contenus des utilisateurs', texte: [
        'Les pages publiées sur ' + NOM_PUBLIC + '/<pseudo> sont écrites par leurs auteurs, sous leur responsabilité. Pour signaler un contenu, utilise le lien « Signaler » en bas de la page concernée, ou écris à ' + CONTACT_LEGAL + '. Ce point de contact vaut aussi pour les autorités (règlement sur les services numériques, articles 11 et 12), en français ou en anglais.',
      ] },
    ],
  },
};

/** Les motifs proposés dans le formulaire de signalement. */
export const MOTIFS_SIGNALEMENT = [
  ['illegal', 'Contenu illégal'],
  ['arnaque', 'Arnaque, hameçonnage ou logiciel malveillant'],
  ['haine', 'Haine, violence ou harcèlement'],
  ['droits', 'Atteinte à mes droits (droit d’auteur, image, marque)'],
  ['usurpation', 'Usurpation d’identité'],
  ['mineurs', 'Contenu impliquant des mineurs'],
  ['autre', 'Autre'],
] as const;
export type MotifSignalement = (typeof MOTIFS_SIGNALEMENT)[number][0];
export const nomMotif = (m: string) => MOTIFS_SIGNALEMENT.find(([id]) => id === m)?.[1] ?? 'Autre';
