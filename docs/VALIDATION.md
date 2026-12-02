# Revue éditoriale et autorisation de publication

## Présentations privées et réponses sur téléphone — 2 décembre 2026

La demande complémentaire ajoute un éditeur de diapositives titre/texte/image/question, l’import PDF avec sélection des pages, des notes privées et une projection intégrée. Les sessions figent leur support et protègent ses fichiers des suppressions. Révéler les résultats ferme le vote définitivement pour cette question ; les téléphones reçoivent uniquement les résultats agrégés protégés et l’explication facultative de la question active. Les diapositives et notes restent privées. Aucun contenu du diaporama partagé n’a été inventé ou importé automatiquement.

Validation locale : 48 tests de conférences/comparaison/MCP/présentations avec PostgreSQL isolé, plus 7 tests d’actifs privés incluant un véritable dump, archive chiffrée et restauration dans une seconde base isolée. Les reprises simultanées d’import, références, verrous, fichiers invalides et empreintes sont vérifiés. Quatre tests de sauvegarde quotidienne/distante passent ; un test nécessitant le stockage S3 Docker est sauté dans cet environnement. L’aller-retour des nouveaux fichiers utilise un stockage de recette en mémoire, pas une restauration de production.

Les parcours navigateur passent 26 contrôles de diapositives/import, 28 groupes participant avec 12 audits Axe, 20 contrôles administration/projection et 22 comparaisons. Les recettes standalone passent 11 groupes HTTP historiques et 3 groupes supplémentaires : véritable authentification, PostgreSQL isolé, stockage S3 local de protocole pour PDF/image, rendu PDF.js à 1280×720 et 1920×1080, session figée, confidentialité, vote et révélation. Aucun e-mail externe, erreur navigateur ou requête externe dans ces recettes. Preuves : `artifacts/conference-slides-ui/`, `conferences-participant-ui/`, `conferences-admin-ui/`, `conference-comparison-ui/`, `conferences-http/` et `conference-presentations-http/`.

Astro check : 172 fichiers, zéro erreur, zéro avertissement, 35 indications de dépréciation. TypeScript MCP, ESLint, build Astro, lanceur et connecteur local compilent. Les nouvelles suites sont ajoutées aux commandes et à la CI ; cette mention ne revendique pas une exécution GitHub sur la branche courante.

Limites : les pages PDF conservent leur mise en page mais ne deviennent pas éditables par objets ; les textes natifs sont modifiables. Animations et notes du logiciel source ne sont pas importées. L’export officiel du Google Slides fourni répond 401 ; son PDF reste à fournir/importer. Aucun chargement de masse ou événement réel n’est attesté. À ce stade, le déploiement et la migration 0010 restent à effectuer.

## Lisibilité des courriels Outlook — 2 décembre 2026

Le message de prospection comporte désormais deux parties MIME, texte et HTML. Les destinations et le texte historique sont conservés ; la version HTML affiche trois liens nommés, sans ressources externes. Le contenu saisi est échappé. L’aperçu utilise le même formateur, avec les liens retirés et une CSP restrictive, dans un iframe sans permissions. Une bascule permet de relire la version texte. La réécriture Safe Links d’Outlook reste possible ; elle n’est plus affichée comme libellé en mode HTML. Les messages déjà reçus et la lecture forcée en texte brut restent hors de cette correction.

**Validation locale : 47 tests réussis, aucun sauté**, couvrant format/échappement/URLs, vrai multipart Nodemailer capturé par un serveur SMTP uniquement sur `127.0.0.1`, simulation, base isolée, aperçu et permissions MCP, opposition/file/concurrence et programmation. Aucun courriel externe. Les 26 contrôles UI à 390/1440 px passent ; les clics et le clavier dans l’aperçu n’entraînent aucune requête ni navigation. Quatre audits Axe supplémentaires portent sur le HTML/CSP exact dans une page locale de même largeur, les temporisateurs d’Axe étant incompatibles avec le cadre sans scripts ; son isolation réelle est testée séparément. Rapport : `artifacts/outreach-ui/report.json`.

Astro check : 165 fichiers, zéro erreur, zéro avertissement, 35 indications ; TypeScript du pont MCP, lint intégral et compilations web/traitement passent. `pnpm test:outreach-management` inclut les nouveaux tests de mail et reste exécuté en CI. Aucune migration de données. Le script `scripts/outreach-mail-live-check.mjs --check` vérifie la production en lecture seule après connexion, sans créer de campagne ni sélectionner de destinataire. La réception dans les applications Outlook/Gmail n’a pas été testée par un nouvel envoi externe.

Déploiement du commit `01675ae6fbbd2c43cf30187d9a297e56df086093` réussi sous `995765f1-fa16-426c-a0f4-65944cbd44c6` à 17 h 17 min 48 s UTC (18 h 17 Paris). Les quatre groupes de recette authentifiée passent en ligne : accès/origine/no-store, aperçu HTML/texte à 1440 et 390 px, liens inactifs et nombre d’envois inchangé. Session fermée, aucun envoi ni changement de campagne. Dix contrôles publics passent ; les quatre services sont sans anomalie ni opération en attente. L’échantillon des journaux comporte deux entrées et aucune erreur. Rapports : `artifacts/outreach-mail-release/`. La sauvegarde reste sur la révision conférences compatible avec les mêmes dix migrations ; aucun changement de données ou de stockage n’est requis par ce correctif.

## Comparaison des conférences et accès IA — 2 décembre 2026

**État : migration, déploiement et recette de production réussis.** Huit outils conférences sont ajoutés au catalogue MCP. Les mutations exigent le nouveau droit `conferences`, les versions relues et une confirmation pour les sessions, le pilotage et l’archivage. Les lectures retournent uniquement les résultats collectifs protégés. La comparaison refuse les modes mélangés, les questions modifiées ou ambiguës et conserve les masquages dans les écarts et l’export.

Les suites locales passent **73 tests sans saut** : 27 métier/comparaison PostgreSQL, 31 accès/MCP/OAuth/migration et 15 non-régression de connexion nominative, maintenance et gestion MCP. Le test de migration construit `0000..0008`, crée des accès locaux/OAuth réels, applique `0009` puis vérifie leurs lignes inchangées. Les comparaisons restent identiques après archivage et leur instantané reste cohérent face à un vote concurrent.

La recette de comparaison passe 22 contrôles UI dont dix audits Axe sur téléphone et ordinateur, avec CSV identique à l’instantané, pagination, erreurs, réponse tardive ignorée et modes séparés. Rapport et captures : `artifacts/conference-comparison-ui/`. Le serveur recompilé passe neuf groupes HTTP avec vraie connexion, cookies, votes, projection, comparaison/CSV et refus anonymes ; base isolée supprimée après recette. Rapport : `artifacts/conferences-http/report.json`. Aucun message externe ni connexion de production dans ces tests.

Typecheck Astro : 164 fichiers, zéro erreur, zéro avertissement, 35 indications ; TypeScript du pont MCP, lint intégral et compilations web/MCP/traitements passent. Docker local indisponible : les tests PostgreSQL utilisent le cluster natif existant, limité à la boucle locale, avec des bases temporaires isolées. Les preuves locales ne valent pas validation des comptes personnels ChatGPT/Claude/Codex.

Les parcours UI antérieurs sont rejoués : 20 contrôles administration/projection et 12 participation passent. Après sauvegarde complète chiffrée vérifiée à 16 h 49 UTC (53 objets, 7 229 869 octets), `0009` est appliquée explicitement à 16 h 52 min 53 s UTC. Les dix migrations, les droits applicatifs/sauvegarde, les scopes existants et les compteurs métier sont vérifiés. Le web `80f9979ad0f74ff60aee13ff68892d175d2c0e6d` est déployé sous `a87025e1-2d02-4830-8f51-6a5e4f513acd`, réussi à 16 h 56 min 01 s UTC (17 h 56 Paris). Le job de sauvegarde reconstruit avec cette révision et `0009` réussit sous `1339ec99-a4a0-425b-af48-00473d7cb3aa` ; son horaire quotidien reste inchangé.

La recette distante passe six groupes : refus anonymes et anciens droits, connexion OAuth/PKCE avec consentement, création/pilotage par SDK distant et local, refus des confirmations absentes et versions périmées, comparaison de deux répétitions à 100 % et 50 % (écart −50 points), exclusion des questions modifiées, API/CSV et interface mobile/ordinateur, révocation immédiate. Les deux répétitions sont terminées, leur modèle archivé, les accès temporaires révoqués et la session fermée. Quatre votes fictifs restent dans ces répétitions, soumis à la conservation habituelle. Aucun e-mail ni session réelle. Les 33 documents, 14 médias, six comptes et quatre envois préexistants sont inchangés.

Dix contrôles publics HTTPS passent après bascule, dont accueil, Diagnostic, santé PostgreSQL/S3, robots, sitemap et redirection canonique. Les quatre services sont sans anomalie ni opération en attente ; l’échantillon des journaux ne présente aucune erreur. Preuves : `artifacts/conference-extensions-release/`. Ces tests ne garantissent pas le raccordement des comptes IA personnels ni la prochaine sauvegarde quotidienne.

## Conférences : questions et votes — 2 décembre 2026, en production

**État : contrôles locaux, migration et recette distante réussis.** Le code `851161c3a309a95a5225b401643033cd132fcb72` est en production sur le service Railway existant. Le périmètre suit la clarification de Paul : le site gère les questions, les votes et leurs résultats ; les slides restent dans l’outil de présentation habituel. Les modèles et sessions sont privés, le public rejoint uniquement une question active par code ou QR. Aucun nouveau service, envoi d’e-mail, import de slides ou changement de contenu éditorial existant n’est effectué par ces recettes.

| Périmètre | Preuves locales obtenues |
| --- | --- |
| Modèles, API métier et PostgreSQL | 15 tests réussis dans `tests/conferences.test.ts`, avec `RUN_CONFERENCE_INTEGRATION=1` : validations bornées, choix exclusifs, instantanés, versions, rôles, pagination, réponse publique minimale, dédoublonnage, concurrence, séparation des sessions, export et rétention. Cent votes indépendants concurrents sont comptés une seule fois chacun. La rotation de cookies ne contourne pas le plafond partagé par adresse IP. La requête exacte de disponibilité est exécutée avec un rôle limité à SELECT. |
| Maintenance différée | 2 tests réussis dans `tests/conference-retention-runner.test.ts` : activation explicite, absence d’accès base au démarrage, premier passage différé, reprise après erreur, arrêt et fermeture unique du pool. |
| Lanceur standalone | 3 tests réussis dans `tests/outreach-launcher.test.mjs` : arrêt coordonné du serveur et des deux traitements, maintenance non chargée sans activation, erreur de démarrage sans divulgation. |
| Administration et projection | 20 contrôles UI réussis sur mobile et ordinateur : préparation, édition, sessions, pilotage, QR/lien, projection, chiffres masqués absents du DOM, seuil de confidentialité, timeout et reprise. Rapport `artifacts/conferences-admin-ui/report.json`. |
| Participation mobile | 12 groupes de contrôles réussis à 390/1440 px, avec 8 audits Axe sans violation : accueil sans inscription automatique, choix unique/multiple/exclusif, conservation de saisie, erreur et reprise, réponse restaurée au rechargement, clôture, fin, expiration et absence de stockage local des réponses. Aucun débordement ni erreur JavaScript. Rapport `artifacts/conferences-participant-ui/report.json`. |
| Serveur standalone et authentification réelle | 8 groupes HTTP réussis avec PostgreSQL isolé : vrai mot de passe Better Auth, politique de recette nommée, `mfa_verified=false`, contrôles d’origine/rôle/suspension, cookies temporaires, cinq votants séparés, doublons simultanés, vote concurrent à la clôture, seuil de cinq réponses, CSV, routes et hydratation réelles, projection privée, fin et expiration. Rapport `artifacts/conferences-http/report.json`. |

La recette HTTP conserve un schéma éditorial vide : aucun seed, publication, destinataire ou livraison de prospection. Elle utilise un compte `@example.test` vérifié dans sa seule base isolée et la vraie connexion par mot de passe, sans fabriquer de session ni de validation TOTP. Les contextes navigateur et le serveur sont arrêtés et la base de recette est supprimée en fin de parcours. Les captures n’emploient que des données fictives. Le rapport confirme zéro e-mail externe, zéro requête de production et zéro erreur navigateur.

L’ajout de la rubrique Conférences conserve la navigation complète : 14 liens pour l’administrateur, 12 pour une éditrice, sans défilement interne à 1366 × 768, 1280 × 720 et 1024 × 600. À 390 px, le menu mobile restitue le focus au bouton après fermeture. Cette vérification utilise les vraies pages du serveur standalone ; captures dans `artifacts/conferences-http/`.

Les tests de conférences, les deux recettes UI et la recette HTTP après compilation sont ajoutés à la CI, avec `RUN_CONFERENCE_INTEGRATION=1`. Leur présence dans le workflow ne constitue pas la preuve d’une exécution GitHub : le workflow se déclenche sur `main` et les pull requests et n’a pas été déclenché sur cette branche. Les résultats du tableau ci-dessus sont locaux ; la recette de production ci-dessous est distincte et ne constitue pas une conférence réelle ni un test de charge en production.

Limites explicites : un identifiant de navigateur limite les doubles réponses, sans établir l’identité ou le nombre de personnes physiques. Les valeurs sont des réponses par question ; les pourcentages multichoix peuvent dépasser 100 %. Le seuil de cinq réponses réduit l’exposition de petits effectifs, sans garantir l’anonymat selon le contexte ou les observations successives. Aucun résultat individuel, score de santé ou diagnostic RPS n’est produit. L’actualisation toutes les 2,5 secondes dépend du réseau et de PostgreSQL ; cent écritures concurrentes en recette ne prouvent pas la capacité à accueillir mille personnes en production. La migration additive `0008`, les droits applicatifs/sauvegarde, l’activation de `CONFERENCE_RETENTION_ENABLED` et la recette distante sont vérifiés comme décrit dans MIGRATION.md.

La vérification finale du code passe : Astro check sur 162 fichiers donne zéro erreur, zéro avertissement et 35 indications ; TypeScript du connecteur MCP, ESLint intégral, compilation Astro et compilation des traitements passent. La recette HTTP a été rejouée avec le dernier build, après correction de la limite des lectures publiques et du contraste du lien de projection. Les trois tests du lanceur confirment l’arrêt coordonné et l’activation explicite de la maintenance. Preuve synthétique : `artifacts/conferences/validation.json`.

La mise en production est précédée d’une sauvegarde fraîche chiffrée et vérifiée à 16 h 11 UTC : PostgreSQL et 53 objets, archive de 7 218 272 octets. L’application explicite de `0008` via tunnel privé se termine à 16 h 11 min 50 s UTC ; neuf migrations sont enregistrées, les trois nouvelles tables sont initialement vides et les droits minimaux sont vérifiés après révocation des droits hérités trop larges. Les 33 documents, 14 médias, six comptes et quatre envois antérieurs sont conservés. Preuves : `artifacts/conferences-release/pre-migration.json` et `migration.json`.

Le déploiement web `61b8f6df-1b75-4645-b419-e4857b2dc45e` réussit à 16 h 13 min 57 s UTC (17 h 13 à Paris), avec `CONFERENCE_RETENTION_ENABLED=true`. Sept groupes distants passent : vraie connexion nominative de Paul, refus anonyme et origine externe, liens non indexables et cookies Secure, votes de deux navigateurs et accusé restauré, résultats absents du public, projection synchronisée avec révélation/masquage et CSV collectif, choix multiples/exclusifs, fermeture et fin, navigation complète mobile/ordinateur. Le rapport confirme zéro erreur navigateur, zéro e-mail, zéro session réelle et aucune modification de campagne ou contenu éditorial. La répétition est terminée, le modèle archivé et l’opérateur déconnecté. Une répétition et trois réponses fictives restent conservées jusqu’à la maintenance normale ; aucune donnée de participant réel n’a été recueillie. Preuves : `live-report.json`, `post-deployment-database.json` et captures `participant.png`, `projection.png`, `regie.png`, `sidebar.png` dans `artifacts/conferences-release/`.

Les dix contrôles publics distants réussissent : HTTPS accueil, Diagnostic, connexion, participation et confidentialité, santé et disponibilité PostgreSQL/S3, robots, sitemap et redirection canonique de l’ancienne adresse Railway. Rapport `artifacts/conferences-release/public-report.json`. Le job de sauvegarde existant est reconstruit avec `0008` sous `3accad6c-9ba2-41e5-bd99-8ee818ba3b5e`, réussi, avec `BACKUP_SOURCE_REVISION` égal au commit web et cron `0 6 * * *` conservé. Cette reconstruction ne revendique ni nouvelle capture quotidienne ni restauration distante.

Le relevé final à 16 h 17 UTC confirme zéro service en anomalie, zéro opération en attente et aucune erreur de maintenance observée depuis la bascule. Le web et PostgreSQL sont en ligne, la sauvegarde prête et la dernière exécution du moniteur réussie. `artifacts/conferences-release/deployment.json` récapitule la révision, les déploiements, les neuf migrations et les limites de cette vérification ; il ne revendique pas encore une purge arrivée à échéance ou la prochaine capture quotidienne.

## Enregistrement IPRP d’Agnès — 12 novembre 2026

Le récépissé transmis par Paul établit l’enregistrement `2026090231067` auprès de la DREETS Occitanie, valide jusqu’au 2 septembre 2031. Les données sont portées par la fiche de personne, indépendamment du RPPS et de la qualification globale de Sara. Seul le champ `iprp` d’Agnès doit être publié ; le justificatif n’est pas téléversé ni rendu téléchargeable.

Les dix tests du modèle de contenu passent, dont le nouvel objet facultatif/complet, la date ISO et la séparation IPRP/RPPS/Sara. Astro check vérifie 147 fichiers : zéro erreur, zéro avertissement et 30 indications ; lint et compilation standalone passent. La recette publique locale passe dix contrôles : accueil et Qui sommes-nous à 390/1440 px, carré blanc et numéro entier, RPPS distinct, Diagnostic toujours attribué à Sara, absence de débordement et quatre audits Axe sans violation. Six parcours s’exécutent sans JavaScript et en mouvement réduit ; les audits Axe utilisent un contexte JavaScript distinct. Captures inspectées, aucun e-mail, mutation, requête externe ou PDF. Preuves : `artifacts/agnes-iprp-20261112/local/`.

Déploiement réussi de `22b36810657fd1605452ee4670f120695c4be637` (`07c8f033-ba57-4512-9dfb-7e540a2d9bea`) le 12 novembre 2026. La publication ciblée de la fiche d’Agnès passe de v9 à v11, après contrôle de l’absence de brouillon et de la version attendue. Tous les autres champs, la fiche de Sara et l’historique sont conservés ; sessions opérateur fermées, PDF non téléversé. Les dix contrôles de production passent, y compris quatre audits Axe et six parcours sans JavaScript, sans débordement ni erreur navigateur. Preuves : `artifacts/agnes-iprp-20261112/content-publication.json`, `content-verification.json` et `production/`. La CI GitHub ne se déclenche pas sur cette branche ; les contrôles locaux, le build Railway et la recette distante sont les preuves de cette livraison.

## Six évolutions d’administration — 12 novembre 2026, validation et production

**Production validée** depuis `d6e6981ddf13d8d0ab815d1d05a5901b29f1af16` : migration `0007` appliquée, marqueurs privés raccordés, déploiement et recette distante réussis. Les preuves locales et distantes sont distinguées ci-dessous. Aucun courriel externe n’a été envoyé pour cette recette.

| Périmètre | Preuves locales obtenues |
| --- | --- |
| Historique, modèles, aperçu et programmation serveur | 30 tests réussis dans `outreach-management.test.ts`, `outreach.test.ts` et `outreach-database.test.ts` : base isolée, historique au-delà de 1 000 lignes, filtres, versions concurrentes, rendu partagé et attente du worker |
| Contrats MCP de gestion | 7 tests réussis dans `outreach-management-mcp.test.ts` : permissions lecture/écriture/envoi, confirmation, limites, deux transports et base isolée, sans SMTP |
| Dates, comparaisons et CSV | 26 tests réussis dans `dashboard-analytics.test.ts` et `dashboard-export.test.ts`, aucun saut : dates invalides, année bissextile, UTC/changements d’heure, bornes inclusives, plus de 1 000 résultats, périmètres, MCP et export des deux références |
| Programmation côté interface | 4 tests réussis dans `outreach-schedule-ui.test.ts` : hiver/été, heure inexistante et double occurrence à Paris, futur et horizon de 366 jours |
| État technique | 6 tests réussis dans `operations-status.test.ts` : droits, fraîcheur UTC des marqueurs, panne partielle, sonde canonique, absence de fuite et configuration SMTP invalide, sans authentification ou envoi SMTP |
| Tableau de bord navigateur | 47 contrôles réussis dont 30 vues Axe à 390/1440 px : dates personnalisées, conservation du filtre en cas d’erreur, comparaison précédente/deux campagnes, référence nulle, échec de référence, réponse tardive ignorée et CSV. `artifacts/dashboard-ui/report.json` |
| Prospection navigateur | 18 contrôles de rendu/accessibilité à 390/1440 px, sans erreur navigateur ; parcours complémentaires : recherche du 1 002e envoi, pagination/statuts, modèle créé/modifié/supprimé sans modifier les campagnes, sélection sur deux pages, aperçu en échec puis réessayé, confirmation de simulation programmée. Navigateur réglé sur New York : l’heure choisie reste 09 h 30 à Paris. `artifacts/outreach-ui/report.json` |
| État technique navigateur | 26 contrôles Axe/débordement à 390/1440 px : tous les états de sauvegarde, panne partielle, compteurs indisponibles, erreur initiale, nouvelle tentative au clavier, anciens résultats conservés et signalés après échec, récupération. Dates Paris dans un navigateur réglé sur New York ; API fictive en lecture seule. `artifacts/operations-ui/report.json` |

Le contrôle intégré passe ensuite 53 tests sans saut. Astro check vérifie 147 fichiers avec zéro erreur, zéro avertissement et 29 indications ; TypeScript MCP, ESLint, compilation Astro et génération du lanceur passent. Ces exécutions successives recouvrent une partie des tests du tableau ci-dessus : leurs nombres ne doivent pas être additionnés comme des tests distincts.

Les tests SQL utilisent `RUN_OUTREACH_INTEGRATION=1` avec les services locaux et des bases isolées. Les recettes navigateur emploient des données fictives et n’envoient aucun message ; le tableau de bord n’effectue aucune mutation ni mesure de consultation. La CI inclut les nouvelles commandes `pnpm test:outreach-management`, `pnpm test:operations` et `pnpm check:operations-ui`, ainsi que les recettes tableau de bord et prospection déjà présentes.

Limites vérifiées : l’aperçu utilise un lien de désinscription inactif et indique quand la provenance est un exemple ; les dates statistiques sont UTC, la programmation utilise Paris ; une date programmée fixe un début au plus tôt, soumis à disponibilité et cadence ; une référence zéro ne donne pas de faux pourcentage ; les sauvegardes sont déduites de marqueurs, pas d’une restauration effectuée par cet écran ; « SMTP configuré » et « accepté » ne signifient pas livré en boîte principale. La sonde reste dépendante de Railway.

La recette HTTP du serveur recompilé passe dix groupes, avec PostgreSQL/MinIO/Mailpit locaux, authentification réelle, worker simulé et OAuth PKCE/SDK MCP. Le stockage local initialement indisponible a été reconstruit avant cette réussite ; aucune protection n’a été contournée. Le verrouillage des champs pendant l’enregistrement des modèles est vérifié par quatre contrôles supplémentaires avec réponses retardées (création et modification). Preuves : `artifacts/outreach/http.json` et `artifacts/outreach-ui/template-save-report.json`.

La sauvegarde préalable chiffrée et vérifiée couvre la base et 53 objets. La migration additive `0007` est appliquée via tunnel privé le 12 novembre à 03 h 10 (Paris), avec les droits applicatifs et du rôle de sauvegarde. Aucun contenu, compte ou envoi existant n’est modifié. Rapports : `artifacts/management-release/pre-migration.json` et `migration.json`.

Le déploiement Railway `78fa5808-d249-413e-86e6-413b0c7f0227` réussit à 03 h 19 (Paris). Neuf groupes de recette distante passent : connexion nominative sans TOTP, refus anonyme/no-store, résumé/pagination/recherche, dates et campagne, aperçu privé, CRUD d’un modèle temporaire, disponibilité et marqueurs, affichage 390/1440 px, accueil/Diagnostic/readiness. Aucun contact, campagne ou envoi créé ; modèle temporaire supprimé, session fermée, zéro erreur JavaScript. Les 33 documents, 14 médias, 6 comptes et 2 envois sont conservés. Preuves : `artifacts/management-release/live-report.json`, `post-deployment-database.json` et deux captures du panneau technique.

Le job de sauvegarde existant est reconstruit avec la migration et la référence du code, déploiement `137cfc25-10d5-4190-b193-ebdb8f46dbef` prêt ; prochaine exécution à 06 h UTC. La dernière capture affichée à la recette date du 11 novembre, encore à jour avant l’échéance du 12 novembre à 07 h UTC. La recette ne revendique pas une nouvelle sauvegarde distante ni une restauration. Les quatre services Railway sont sains, aucun service ajouté. La CI GitHub n’a pas été déclenchée sur cette branche (déclencheurs : `main` et pull requests) ; les contrôles locaux et le build Railway constituent les validations de cette livraison.

## Barre latérale sans défilement interne — 12 novembre 2026

La navigation conserve ses 13 liens administrateur (11 pour une éditrice), ses libellés à 13 px et les accès au site public et à la déconnexion. Les marges s’adaptent à la hauteur : cibles de 36 px, puis 32 px sur les petits écrans. Aucun lien n’est masqué et la barre n’a plus de zone de défilement propre. Sous 591 px de hauteur sur ordinateur, elle rejoint le flux du document pour préserver tous les accès ; sur mobile, le menu modal conserve son défilement de secours. Sa fermeture restitue désormais le focus au bouton d’ouverture.

La recette du véritable `AdminApp` sur données fictives passe 28 contrôles : les deux rôles à onze résolutions de 1 024 × 591 à 1 920 × 1 080, position fixe pendant le défilement du contenu, clavier, petites hauteurs et menu mobile/zoom. La navigation vers une rubrique conserve le focus sur son titre, y compris après changement de largeur. Tous les liens tiennent notamment à 1 366 × 768, 1 280 × 720 et 1 024 × 600. Aucun débordement interne ni violation Axe de la barre ; aucune écriture de contenu, mesure ou requête externe. Rapport : `artifacts/sidebar-ui/report.json` et trois captures. Astro check (zéro erreur, zéro avertissement, 27 indications préexistantes), TypeScript MCP, ESLint et compilation Astro passent.

Mise en ligne : commit `96ac034a8668e698b7f19fe3e8dabca40508a09d`, déploiement Railway `be24b560-15da-4e0e-bda1-dd115a63eb97` réussi le 12 novembre à 02 h 25 (Paris). La recette authentifiée confirme les 13 liens visibles sans défilement interne à 1 366 × 768, 1 280 × 720 et 1 024 × 600, ainsi que le retour du focus du menu mobile. Accueil, disponibilité et connexion répondent ; aucune erreur navigateur, aucune mutation de contenu ni courriel, session fermée. Preuves : `artifacts/sidebar-ui/live-report.json` et captures limitées à la navigation.

## Statistiques distinctes par campagne — 12 novembre 2026

La demande complémentaire de Paul ajoute une analyse individuelle de chaque campagne et de son lien. La suite finale passe 22 tests : agrégats SQL, pagination/recherche littérale, filtres, campagne inconnue, campagne inactive, null explicites pour les mesures non attribuables, outils MCP des deux transports et huit contrôles CSV. Deux vrais tokens de recette visant la même page sont résolus puis comptés par `recordCampaignVisit` : leurs arrivées et consultations restent distinctes. Aucun SMTP n’est appelé.

La recette navigateur passe 42 contrôles, dont 26 vues à 390/1440 px sans violation Axe ni débordement. Elle couvre la sélection de deux campagnes, leurs liens différents, copie sans navigation ou mesure, période conservant le filtre, export ciblé, réponse réseau tardive ignorée, erreur sans repli global, pagination/recherche et ancienne campagne inactive. Aucune mutation API ni requête de mesure. Rapport : `artifacts/dashboard-ui/report.json`. Astro check, TypeScript MCP, ESLint et compilation standalone passent (27 indications de dépréciation préexistantes).

Mise en ligne : commit `41cf64c0767455ef4dd69eb35081301778c2ba2f`, déploiement `745f370d-c7eb-4264-9634-953f6791a0c7` réussi le 12 novembre à 01 h 56 (Paris). Cinq groupes de recette distante passent avec les deux campagnes existantes : catalogues protégés et paginés, liens distincts, agrégats 7/30/90 séparés, somme égale à la vue d’ensemble, sélecteur et retour global, affichage mobile/ordinateur. Aucune écriture de campagne, aucun mail, aucune erreur navigateur ; session de recette fermée. Rapport : `artifacts/dashboard-ui/campaign-live-report.json`. La sauvegarde existante reçoit la référence du nouveau code sans nouveau service.

## Tableau de bord analytique — 12 novembre 2026

La demande de Paul ajoute les statistiques de prospection à l’administration sans modifier les pages publiques. La recette SQL finale passe dix contrôles sur PostgreSQL isolé : 1 001 envois sans troncature, dates UTC même avec un autre fuseau de connexion, résultats terminaux sans compter les reprises, séparation SMTP/simulation/local, contacts et exclusions, classements plafonnés mais totaux complets, droits et arguments MCP. Cinq tests vérifient l’export CSV et la neutralisation des formules. La régression campagnes/permissions/MCP et les premiers tests du tableau passent 46 contrôles sans saut ; les deux nouveaux contrôles MCP du tableau ont ensuite été exécutés dans la suite SQL finale.

Le navigateur local teste le vrai `AdminApp`, le tableau de bord et la prospection sur des réponses synthétiques : 28 contrôles, dont 18 vues à 390/1440 px sans violation Axe ni débordement. Filtres, actualisation, réponse tardive ignorée, panne statistique indépendante de l’éditorial, absence d’activité, simulations, export, tableaux accessibles et liens vers campagne (y compris 404) sont vérifiés. Les douze contrôles existants de prospection passent également. Rapport : `artifacts/dashboard-ui/report.json` ; campagne : `artifacts/outreach-ui/report.json`. Aucun test de cette évolution n’envoie de courriel externe.

Astro check : zéro erreur, zéro avertissement, 27 indications de dépréciation préexistantes ; TypeScript MCP et ESLint passent. La compilation Astro et le lanceur standalone passent, sans migration, publication ni connexion au SMTP. La commande `pnpm test:dashboard` et la CI incluent les nouveaux contrôles. Les statistiques n’affirment ni visiteurs uniques, ni audience globale, ni remise en boîte principale.

Mise en ligne du tableau de bord : `d2783925a9021729e5f8e9a6740ba0195c6a4cc4`, déploiement Railway `b24e5386-ab0b-49e0-a0d2-8bb520cd2ea8`, terminé le 12 novembre à 01 h 36 (Paris). Les neuf groupes de recette distante passent : refus anonyme, session nominative, agrégats 7/30/90 et séries cohérentes, 422 pour période invalide, absence de cache, suivi éditorial conservé, filtres/actualisation/table quotidienne, vues mobile/ordinateur, navigation campagne et retour après 404. Aucune mutation de campagne, aucun mail, aucune erreur navigateur ; session de recette fermée. Preuve : `artifacts/dashboard-ui/live-report.json`. Les captures distantes masquent les noms de campagnes et pages. Les comptes personnels des clients IA n’ont pas été utilisés dans cette recette.

## Recette demandée après réparation SMTP — 12 novembre 2026

Paul demande les tests après l’activation de l’envoi réel. Une campagne technique dédiée est créée pour sa seule adresse de recette, avec sélection unique et confirmation dans l’administration. Le message « Test Calas — campagne réelle du 12 novembre à 00:31 » est accepté par OVH via le traitement intégré au service Railway : un envoi, aucune erreur ni issue incertaine. Le lien ouvre Diagnostic, son arrivée et sa consultation remontent dans la campagne technique ; aucun cookie ou stockage navigateur de mesure, et l’arrêt de la mesure fonctionne. Cette campagne est ensuite mise en pause, historique conservé. Aucun message à Sara, Agnès ou à un prospect externe. Paul confirme ensuite la réception dans les courriers indésirables de Hotmail. La réception effective est donc vérifiée, mais la délivrabilité en boîte principale reste un point non résolu. Les tests techniques réussis ne valent pas validation du classement antispam ; les en-têtes de ce message n’ont pas été analysés et sa cause de classement n’est pas établie.

Les 64 tests locaux ciblés passent sans saut, ainsi que les 12 contrôles d’interface/accessibilité à 390 et 1440 pixels. Les deux transports MCP sont testés sur le domaine réel avec le SDK officiel : 31 outils sur chacun, identité administrateur, consentement OAuth/PKCE, renouvellement, révocation immédiate et refus des clés croisées. Les accès de recette et leur session sont révoqués ; le client OAuth technique reste enregistré sans autorisation active. Aucun raccordement aux comptes personnels ChatGPT/Claude n’est déduit des tests de protocole. Aucune modification applicative ou nouveau déploiement n’est nécessaire.

Preuves : `artifacts/outreach/campaign-live-20261112.json`, `mcp-live-20261112.json`, `regression-20261112.json` et `artifacts/outreach-ui/report.json`.

## Prospection et connexions IA — 11 novembre 2026

La demande comprend les imports Excel/CSV/TXT, les campagnes, un lien d’arrivée directe sur le site et les accès MCP locaux et distants. Les compteurs représentent des arrivées et consultations, sans déduire un nombre de personnes uniques ou des ouvertures d’e-mails. Les contacts suggérés par une IA doivent conserver une provenance vérifiable.

Les parcours locaux vérifient la connexion réelle, le traitement automatique simulé dans le service web, les oppositions, les permissions et la révocation OAuth. Le rapport navigateur est `artifacts/outreach/http.json` ; les dix vues d’administration sont dans `artifacts/outreach-ui/`. Aucun e-mail externe ni compte IA personnel n’a été utilisé pour ces essais.

- [x] Mise en ligne de cette évolution autorisée par Paul (« ajoute le à mon projet calas »), sans nouveau service ni abonnement ; déploiement `9f5673cf-ec74-4e4f-bb14-6eb75596fc4d` réussi.
- [x] Notice de confidentialité contrôlée puis publiée explicitement ; autres sections et anciennes révisions conservées.
- [ ] Connexion effective aux comptes ChatGPT/Claude/Codex souhaités après déploiement HTTPS.
- [ ] Source, pertinence professionnelle, message et destinataires contrôlés avant la première campagne réelle ; quotas OVH vérifiés.

La première demande d’explication de Paul n’avait pas été traitée comme une autorisation. Sa demande ultérieure d’ajout au projet Calas autorise la solution intégrée au service existant. Aucun achat ni changement d’offre n’a été effectué. Les 24 contrôles publics et six groupes authentifiés distants passent ; les données de recette ont été retirées et les accès temporaires révoqués. Cette recette ne vaut pas raccordement aux comptes personnels ChatGPT/Claude ni autorisation d’une campagne réelle. Les autres décisions historiques ci-dessous sont conservées.

## Lancement autorisé le 9 novembre 2026

Paul a autorisé le lancement sur **www.calas-conseil.fr**, confirmé les identités des deux EI, les responsabilités de Sara, les destinataires du formulaire et la conservation des demandes. Il a autorisé un essai à la boîte partagée. La racine du domaine en HTTPS est hors du périmètre retenu. Les avis et cases de relecture ci-dessous décrivent les versions historiques.

État de départ : développement local. Le 25 octobre 2026, Paul a ensuite autorisé une préproduction publique dans le projet Railway Calas, avec PostgreSQL, stockage privé et compte de recette sans email externe. [Cette adresse](https://calas-web-test-production.up.railway.app/) permet la relecture ; ce n’est pas une validation de production. Le brief exige la validation de l'accueil et de Diagnostic par Sara et Agnès, puis une relecture générale avant lancement définitif. Ce document est une liste de décision ; les résultats réellement exécutés sont consignés séparément dans le compte rendu de tests.

**État au 2 novembre 2026 :** sur demande explicite de Paul, le nouveau cahier des charges du 31 octobre et ses consignes ont été déployés sur la **préproduction Railway**, après la recette locale. Les 24 documents ciblés sont publiés sur cette adresse de test, avec conservation de l'historique. La matrice [Évolutions du 1er novembre](EVOLUTIONS-20261101.md) distingue ce qui est appliqué, les pièces manquantes et les raccordements encore attendus. Les cases ci-dessous restent des décisions de Sara et Agnès ; le déploiement de recette et ses tests techniques ne les cochent pas à leur place.

## Attestation RPPS d’Agnès reçue le 3 novembre 2026

Le justificatif `attestation_10009722090.pdf`, fourni par Paul et édité le 23 août 2026, porte le nom **LOUPIAS AGNES**, la profession **Psychologue** et le numéro **RPPS 10009722090**. La présentation de recette ajoute « Enregistrement RPPS n° 10009722090 » et précise la date de l’attestation dans la biographie. Il s’agit d’un enregistrement professionnel, sans nouveau diplôme ni enregistrement IPRP déduit. Les mentions antérieures du master et de la spécialité clinique restent issues du brief, pas de cette attestation. Le justificatif original n’est pas rendu téléchargeable.

- [x] Révision CMS d’Agnès publiée sur la préproduction Railway (v3 → v5), historique conservé et fiche de Sara inchangée. L’accueil et Qui sommes-nous répondent 200 et affichent l’enregistrement RPPS ; présentation d’Agnès relue visuellement sur ordinateur, sans débordement à 1 280 px. La tentative de contrôle à 390 px n’a pas changé la largeur effective du navigateur : elle ne constitue pas une validation mobile. Typecheck et lint réussis. Preuves : `artifacts/agnes-rpps-20261103/`. Cette vérification technique ne vaut pas validation du lancement définitif.

## Corrections reçues le 2 novembre — appliquées en préproduction

Le document « CORRECTIONS SITE AU 02-11.pdf » demande un fond bleu nuit, une adaptation du lettrage Calas Conseil selon sa référence, trois phrases d’ouverture en gras et italique, la phrase finale de Notre conviction en italique, l’ajout du signe IPRP fourni et les photographies prévues. Les champs éditoriaux `journey.cards[].lead`, `conviction.closingQuote` et `home.visuals.calmFace` sont intégrés au code local et à l’administration. Le guide décrit les dix champs d’images de l’accueil. Deux photographies d’illustration ont d’abord été sélectionnées puis publiées ; leurs licences, sources et le retrait ultérieur de l’une d’elles sont consignés dans [MEDIA.md](MEDIA.md#photographies-dillustration--corrections-du-2-novembre-2026).

La recette de la première livraison est réussie : typecheck, lint, build, 15 tests ciblés, 3 scénarios navigateur et contrôles publics/admin à 390/1440 px. Les deux documents corrigés et les deux photos ont été publiés en local et sur Railway, avec historique préservé. Le site distant et son administration ont également passé les contrôles d’affichage et d’accessibilité, les 26 contrôles du logo sous Chromium/Firefox et les menus sans JavaScript. Résultats : `artifacts/corrections-20261102/`. Ces vérifications techniques ne remplacent pas les décisions éditoriales ci-dessous.

Paul a ensuite demandé de retirer la photo de la femme rousse et a refusé le résultat du lettrage du bandeau. Le retrait de `calmFace` est appliqué en local et sur Railway (accueil v9 → v11) : fichier conservé privé, anciennes révisions et autres contenus inchangés, aucun remplacement ajouté. Le champ reste disponible dans l’administration mais vide. La nouvelle reprise typographique est en cours de vérification ; elle n’est pas déclarée validée par ces résultats historiques.

- [ ] Vérifier les textes corrigés, leur séparation en paragraphes et les mises en forme sur les trois cartes et dans Notre conviction.
- [ ] Relire le fond bleu nuit, le lettrage et le signe IPRP sur ordinateur et téléphone ; le numéro reste attribué à Sara, sans attestation déclarée vérifiée.
- [x] Retirer la photo de la femme rousse conformément à la demande de Paul : vérifié en local et sur Railway, sans cadre vide.
- [ ] Valider le cadrage de l’échange entre collègues, conservé comme photographie d’illustration.
- [x] Confirmer que l’administration permet de modifier les nouveaux champs et conserve les brouillons, publications et versions antérieures : vérifié en local et sur Railway.
- [x] Consigner les résultats de typecheck, lint et des tests adaptés, dont le logo en mouvement réduit et sans JavaScript.

## Revue 1 — Accueil et Diagnostic

À examiner ensemble sur ordinateur et mobile, à partir des captures de recette et du [site de test Railway](https://calas-web-test-production.up.railway.app/) :

- [ ] Le nom comporte un seul s ; la signature, les proportions du coquillage et la dorure sont approuvées.
- [ ] Le nouveau titre « Construire la performance durable par la qualité du lien » et les sept blocs sont approuvés : premier écran, Pourquoi maintenant, chemin en trois temps, conviction, binôme, chiffres, invitation finale.
- [ ] Le diagnostic et la prévention des RPS constituent une porte d'entrée dans l'offre de transformation par la qualité du lien, sans réduire l'identité du cabinet aux RPS.
- [ ] Les trois cartes « Diagnostiquer et sécuriser », « Outiller et réguler », « Transformer et pérenniser » et l'accès aux situations sensibles racontent clairement le parcours.
- [ ] La qualité du lien différencie le cabinet sans réduire les difficultés aux émotions individuelles ; les textes de Notre approche et les biographies fournies sont relus.
- [ ] Les six statistiques ont leurs périmètres, millésimes et sources lisibles ; les remplacements WTW 2026 (4,95 % et 38 jours) et la précision Gallup sur la moyenne glissante sont acceptés, selon [SOURCES.md](SOURCES.md).
- [ ] Diagnostic présente les cinq étapes, les facteurs de risque, les livrables et les règles de confidentialité.
- [ ] Le rôle du binôme et la limite de ce que le diagnostic promet sont exacts.
- [ ] Le numéro d'enregistrement IPRP **2026.16.004**, demandé par Paul, est correctement attribué à Sara. Aucun enregistrement d'Agnès ni contrôle d'attestation n'est déduit de ce numéro.
- [ ] Les cinq formats de Situations sensibles et leurs limites sont relus ; le téléphone n'est pas présenté comme un service d'urgence et les horaires restent à confirmer.
- [ ] Relire les cadrages des portraits de Sara et d’Agnès sur l’accueil et dans Qui sommes-nous. Paul a fourni le portrait de Sara le 2 novembre et celui d’Agnès le 9 novembre. Les éventuelles photos d’atelier restent à fournir.
- [ ] Les cinq cartes Réflexions renvoient aux articles originaux de Sara sur LinkedIn ; leurs titres, dates et aperçus conviennent. Elles ne sont pas présentées comme des articles intégraux hébergés sur Calas.
- [ ] Les CTA sont faciles à trouver sur mobile ; l'objet Diagnostic est présélectionné au contact.
- [ ] Le formulaire et la confidentialité décrivent les nouveaux champs : organisation, fonction et téléphone facultatifs, accord non précoché, objet Situation sensible. Le délai de réponse annoncé est confirmé avant affichage.
- [ ] L’enroulement de l’extérieur vers le noyau est approuvé au début, au milieu et à la fin ; les cinq rubans se courbent progressivement et le bloc reste fixe, sans parallaxe. Le logo complet retrouve exactement sa géométrie finale et reste correct sur fond clair et sombre, sans JavaScript et en mouvement réduit.

Décision à consigner : date, noms des personnes ayant relu, version du code, fichiers des captures, réserves éventuelles. Une approbation visuelle ne valide pas automatiquement les mentions légales, les comptes externes ou la délivrabilité.

## Informations à obtenir

| Élément | Décision attendue | Comportement avant validation |
| --- | --- | --- |
| Portraits Sara et Agnès | Relecture des cadrages sur ordinateur et téléphone | Chaque fiche Personnes alimente les deux rubriques. Le portrait au jardin fourni par Paul le 9 novembre correspond à Agnès. |
| Biographies et diplômes | Relecture finale des textes et intitulés par Sara et Agnès | Biographies détaillées reprises du nouveau brief ; aucune biographie inventée |
| IPRP Sara | Attestation, autorité/région et validité | Numéro **2026.16.004** et formulation « enregistrée auprès de la DREETS » fournis ; numéro affiché et attribué à Sara en préproduction. La qualification structurée reste `pending`, sans preuve marquée vérifiée |
| Articles | Textes intégraux si une lecture sur Calas est souhaitée ; sixième article et composition de série ; droits des images | Cinq cartes éditables avec auteur, date, aperçu et lien original LinkedIn. Aucun texte intégral ni image LinkedIn importé |
| Conférence | Relecture de la durée approximative fournie | « Environ 1 h 30 » repris du nouveau brief |
| Managers et ateliers | Paramètres encore ouverts : durée globale, participants, prérequis et modalités détaillées | Rythme mensuel et trois phases repris du brief ; champs éditables |
| LinkedIn | URL exacte du profil à afficher dans Contact | Les cinq URL d'articles sont connues ; le lien de profil reste masqué tant qu'il n'est pas confirmé |
| Coordonnées et horaires | Domaine, boîte professionnelle, horaires d'appel et délai de réponse | Téléphone et Gmail fournis conservés. Champs horaires/délai laissés vides ; aucune disponibilité immédiate promise |
| Géographie | Implantation et zone d'intervention | Aucune localisation inventée |
| Identité juridique | Nom légal, forme, SIREN/SIRET si applicable, adresse, directeur de publication | Pas de données factices |
| Données personnelles | Responsable, destinataires, base légale, conservation, contact droits, sous-traitants | Revue nécessaire avant collecte réelle |
| Domaine/hébergement | Achat par Sara du domaine envisagé `calas-conseil.fr`, propriété Calas Conseil, fournisseur, budget et administrateur | Domaine non acheté. Le choix avec tiret remplace la proposition initiale sans tiret ; disponibilité et offre à vérifier avant commande. Aucun achat ni changement DNS |
| CMS propriétaire | Adresse du premier responsable, accès Sara, PostgreSQL et S3 de production | Préproduction Railway vérifiée avec compte de recette ; comptes nominatifs et exploitation définitive à configurer |
| Courriel | Nombre et noms des boîtes, par exemple `sara@calas-conseil.fr` et `agnes@calas-conseil.fr`, accès au fournisseur, transport et test autorisé | Aucune boîte créée ; le besoin n’est plus limité à une seule adresse. Simulation ou boîte locale, aucun email envoyé à Sara. Voir [COURRIEL.md](COURRIEL.md) |

## Revue 2 — Avant production

- [ ] Toutes les pages ont été relues, y compris les métadonnées, les pages légales et les états vides.
- [ ] Aucun texte de travail, faux visuel ou faux témoignage n'apparaît ; les qualifications, diplômes et attributions ont fait l'objet de la confirmation requise avant le lancement définitif.
- [ ] Sara possède les accès administratifs ; les rôles correspondent aux responsabilités retenues.
- [ ] Un paragraphe et une image ont été modifiés dans l’administration ; l’affichage public est vérifié après publication.
- [ ] Un article a été créé, prévisualisé, publié puis vérifié dans la recette isolée ; aucun brouillon n'est accessible au visiteur public.
- [ ] Prévisualisation, cookies, iframe, CORS et isolation du cache sont testés dans les navigateurs retenus.
- [ ] Une sauvegarde des documents **et des médias** a été restaurée dans une base et un bucket isolés ; historique, comptes et médias vérifiés.
- [ ] Le SMTP a passé un test autorisé : destinataire, Reply-To, SPF/DKIM/DMARC, réception et indésirables vérifiés.
- [ ] Le formulaire informe sur les traitements réels ; les journaux et copies éventuelles ont une durée de suppression définie.
- [ ] La sauvegarde quotidienne, sa copie hors site, la rétention et le suivi des échecs sont effectivement raccordés ; les tests locaux de restauration ne remplacent pas cette exploitation.
- [ ] Les mesures d'audience et de demandes retenues ont une finalité et une configuration validées ; aucun bandeau cookies n'est ajouté sans traceur le nécessitant.
- [ ] Navigation clavier, zoom, tailles 360/390/768/1280/1440, mouvement réduit et contenus longs ont été revus.
- [ ] Les parcours de contact, indisponibilité, nouvelle tentative, double clic et limite de débit ont été vérifiés.
- [ ] Les mesures de ressources et Lighthouse correspondent au build livré et à un protocole documenté ; aucune mesure de terrain n'est revendiquée sans trafic.
- [ ] HTTPS, domaine, canonicals, sitemap et robots correspondent à l'environnement cible ; les brouillons restent sans indexation.
- [ ] Les accès, sauvegardes, alertes et responsables de maintenance sont remis.
- [ ] Sara et Agnès ont autorisé la mise en production après relecture ; tout achat est approuvé séparément.

Les travaux locaux réversibles peuvent continuer pendant la relecture. Une case non cochée n'est pas un test réussi ; les raccordements externes ne deviennent vérifiés qu'après exécution réelle.

## Historique — corrections reçues le 26 octobre 2026

Le document fourni par Paul, « correction site web 1.pdf », remplace cinq textes d’accueil : introduction, présentation du diagnostic et trois raisons de travailler ensemble. L’introduction conserve ses deux paragraphes. La carte jointe sert de référence au lettrage en capitales ; le nom reste **Calas Conseil**, avec un seul s, et la signature **La voie de la qualité relationnelle** (correction de « la voir » dans l’annotation du PDF).

La mention IPRP est une formulation fournie pour la relecture, et non une attestation d’habilitation. Les données de qualification, les coordonnées, les biographies et le numéro figurant sur la carte ne sont pas modifiés par cette reprise. La validation finale de l’accueil et de Diagnostic reste à consigner.

Cette réserve décrivait l'intervention du 26 octobre. Elle est remplacée pour les textes, biographies et numéro par les informations explicitement transmises le 1er novembre, sans transformer ces informations en attestation vérifiée.
