# Migration vers le CMS Calas Conseil

## Nom des sessions et suppression des anciennes répétitions — 4 décembre 2026

Déployé sous `5851ae3` (`42718cc4-4cbf-4e2a-8ec9-f24dda604368`). Le GRANT ci-dessous a été appliqué après inspection et le nettoyage des neuf répétitions explicitement sélectionnées a été vérifié ; toutes les autres sessions restent conservées. Preuves dans VALIDATION.md.

Évolution applicative sans nouvelle table ni colonne : le nom utilise `conference_sessions.title`. Le renommage conserve le code, la copie du support, les réponses et le mode réel/répétition ; sa version est incrémentée. La suppression est une opération explicite, jamais exécutée au démarrage ou par la maintenance. Seules les répétitions terminées ou expirées sont admissibles ; les sessions réelles sont refusées côté serveur. Les réponses et références de la session sont supprimées par les FK existantes, tandis que fichiers privés, modèles et journal d’audit restent conservés.

Le rôle applicatif historique ne possède pas DELETE sur `conference_sessions`. Vérifier l’environnement et le rôle puis appliquer explicitement, si nécessaire :

```sql
GRANT DELETE ON conference_sessions TO calas_app;
```

Aucun autre droit de suppression, aucun privilège sur les sauvegardes et aucune migration automatique n’est nécessaire. Le test sous rôle restreint vérifie les cascades. Pour un retour de code, conserver les tables et fichiers ; revenir à l’ancienne version ne restaure pas des tests déjà supprimés. Les sauvegardes suivent leur rétention existante. État de permission, nettoyage et déploiement : VALIDATION.md.

## Confirmation des plaquettes dans le connecteur IA — 4 décembre 2026

Correctif applicatif `81c412f`, déploiement `85bfad31-6701-4cd5-8f46-233aeb814fb6`, vérifié par la recette MCP distante. Aucune migration SQL ni réécriture de contenu : la confirmation existante `pdfDownloadConfirmed` couvre maintenant les téléchargements des cartes de pages, en plus des articles. Les anciens clients peuvent continuer à lire ; une publication de page contenant un PDF autorisé doit fournir cette confirmation explicite.

La référence `BACKUP_SOURCE_REVISION` du job existant est actualisée, redéploiement `22cafd48-8f4f-4219-88c7-a786aefcd469`. Sa planification et ses données sont conservées ; ce redéploiement ne constitue pas une nouvelle preuve de capture ou de restauration. Un retour à la version précédente réintroduirait l’oubli de confirmation des PDF de cartes : suspendre l’usage de cette publication MCP plutôt que retirer les données. Preuves et limites dans VALIDATION.md.

## Support PowerPoint et régie de visioconférence — 4 décembre 2026

**État : déployé et vérifié en production le 4 décembre 2026.** Code `31e1ac9`, déploiement `2f8742e5-b967-4315-af50-cb68fa277e7b`. Le support privé de 30 écrans est disponible dans Conférences. Recette des cinq questions réussie ; détails et limites dans VALIDATION.md.

Aucune migration SQL supplémentaire n’est requise. Les diapositives JSONB et les fichiers privés introduits par `0010` portent la page de participation dynamique, les pages PDF, les questions et les notes. Ne pas modifier les migrations déjà appliquées ni lancer de seed. Le build et le démarrage ne créent aucun modèle, fichier ou session.

Le PowerPoint fourni contient 26 pages. Le plan explicite prépare **Stress au travail : du signal à l’action — support interactif**, avec 30 écrans : 24 références aux pages du PDF privé, une participation Calas à la place de la page Wooclap source 3 et cinq questions (après les pages source 6, 8, 11, 22, puis à la place de la page 23). Les notes extraites du PowerPoint sont conservées dans la régie privée ; les anciennes consignes d’accès sont adaptées à la session Calas. Le PDF source complet reste privé. Le modèle de démarrage à huit diapositives reste distinct et ne remplace aucun modèle existant.

Pour la mise en service : terminer les contrôles du code et du serveur standalone recompilé, conserver une sauvegarde privée vérifiée et la référence déployée, puis déployer le code compatible sur le service Railway existant. Importer explicitement le PDF dans les actifs privés de conférence, vérifier ses octets et le refus d’accès anonyme, puis créer le nouveau modèle préparé sans écraser un modèle ou une session existants. Contrôler le compte des 30 écrans, leur ordre, les cinq questions et l’absence de notes dans la projection et dans l’API mobile. Une répétition séparée vérifie ensuite navigation, fenêtre de partage, vote, révélation et conservation des réponses ; aucune réponse de recette ne doit être injectée dans une session réelle.

Le support conserve sa mise en page PDF, sans édition des objets graphiques ni animations PowerPoint. Questions, choix, explications facultatives et notes du modèle restent modifiables ; créer une nouvelle session pour prendre en compte leurs changements. Les fichiers et nouvelles données sont couverts par la sauvegarde existante, à confirmer par une archive postérieure à l’import. Aucun nouveau service ni abonnement.

Retour applicatif : conserver le PDF, le modèle et les sessions. Une version antérieure qui ne reconnaît pas le type de diapositive `participation` ne doit pas servir les supports concernés ; désactiver leur utilisation le temps de rétablir un code compatible. Ne pas supprimer les données ou transformer les sessions figées pour revenir en arrière. Les preuves de l’import et du déploiement seront consignées dans [VALIDATION.md](VALIDATION.md).

## PDF dans les cartes et remplacement à adresse stable — 4 décembre 2026

**État : déployé et vérifié en production.** Code `e22333f`, déploiement `e94553be-0d7d-4b2c-bea9-6ca3586a5e86`. Plaquette de Sara publiée sur `/equipes/` v10 ; autres champs et historique conservés. Preuves détaillées dans VALIDATION.md et `artifacts/plaquette-20261204/`.

Cette évolution n’ajoute ni table ni colonne : les documents versionnés JSONB et les références de médias existantes portent `sections[].items[].download`. Le champ est facultatif, sans modification automatique des anciens contenus. Les métadonnées JSONB d’un média peuvent conserver `lastReplacement` pour la reprise idempotente ; les sauvegardes conservent cet objet et les clés privées retirées. Aucun seed, import ou publication n’est exécuté au démarrage.

Déployer d’abord le code compatible, puis importer explicitement la plaquette fournie dans la médiathèque privée. Vérifier ses octets et son refus d’accès anonyme avant publication. Relire la dernière version de `/equipes/`, ajouter uniquement le téléchargement à la carte de la conférence et publier avec la version attendue ; préserver tout brouillon concurrent. Le PDF source du 3 décembre, version 2, est autorisé à la publication par la demande de Sara transmise par Paul. Aucun nouvel hébergement ni service n’est créé.

Un retour à l’ancien code masquerait les boutons et refuserait l’accès public à ces PDF de page. Garder les données et le stockage, puis rétablir une version compatible. Ne pas supprimer les champs ou les fichiers pour revenir en arrière. État de validation et déploiement : VALIDATION.md.

## Présentations privées et réponses révélées — 2 décembre 2026

**État : migration 0010 appliquée, déploiement et recette de production réussis.** La demande complémentaire remplace le périmètre initial limité aux votes : diapositives créées ou importées, notes privées, copie figée par session, résultats sur téléphone et explication facultative.

La migration additive `0010_conference_presentations.sql` ajoute trois tables (fichiers et références modèles/sessions), les colonnes de diapositives et de révélation, et autorise un support sans question s’il contient des diapositives. Elle conserve tous les contenus existants. Les seules sessions mises à jour sont celles dont les résultats étaient encore visibles : leur question active est enregistrée comme révélée, leur version incrémentée et un vote ouvert est fermé. Les révélations masquées avant cette migration ne peuvent pas être reconstituées.

Avant la migration : sauvegarde chiffrée vérifiée avec le code et le journal précédents (10 migrations), contrôle de l’absence de conférence réelle en cours et des nombres de contenus/comptes/envois. Appliquer explicitement 0010, vérifier 11 migrations, contraintes et droits des rôles applicatif/sauvegarde, puis déployer le code testé et reconstruire le job de sauvegarde existant. Le nouveau code de sauvegarde exige ces tables ; ne pas l’exécuter contre l’ancien schéma. Aucune migration au démarrage ni nouveau service.

Droits après `0010`, à appliquer aux rôles confirmés dans l’environnement après vérification des privilèges hérités :

```sql
GRANT SELECT, INSERT, DELETE ON conference_assets, conference_template_assets TO calas_app;
GRANT UPDATE(id) ON conference_assets TO calas_app;
GRANT SELECT, INSERT ON conference_session_assets TO calas_app;
GRANT SELECT ON conference_assets, conference_template_assets, conference_session_assets TO calas_cloud_backup;
GRANT MAINTAIN ON conference_assets, media, media_deletions TO calas_cloud_backup;
```

Le rôle applicatif ne peut pas modifier les octets ou les métadonnées d’un fichier ; `UPDATE(id)` permet les verrous de ligne `FOR SHARE` / `FOR KEY SHARE` / `FOR UPDATE`. Le rôle de sauvegarde utilise `MAINTAIN` pour le verrou de table `SHARE`, qui échoue avec `SELECT` seul sous PostgreSQL 17. Pour les deux anciennes tables `media` et `media_deletions`, inspecter les droits puis ajouter uniquement le `MAINTAIN` manquant, sans retirer les droits existants. Pour chaque rôle de sauvegarde déjà présent, vérifier les nouvelles tables sans droits de modification/suppression, puis tester le verrou exact sous `SET LOCAL ROLE` dans un savepoint et rétablir le rôle opérateur par rollback du savepoint. Ces contrôles et les droits des nouvelles tables font partie de la transaction de migration.

Migration appliquée le 2 décembre à 17 h 58 UTC après sauvegarde chiffrée vérifiée de 53 objets. Onze migrations et droits contrôlés, aucune session réelle active, aucun changement des contenus/comptes/envois/questions/réponses existants. Version `c3b90d7a8df66f1fd2f1f582af4136cf7dbbaa0f` déployée à 18 h 24 UTC ; sauvegarde reconstruite avec cette version. Quatre groupes de recette privée et dix contrôles publics réussissent. Les seuls ajouts de recette sont un modèle archivé, une répétition terminée, deux réponses fictives et deux actifs privés. Voir `artifacts/conference-presentations-release/` et VALIDATION.md pour les preuves et limites.

Retour applicatif : garder les tables et fichiers, fermer le module au public pendant le retour, puis rétablir le code compatible avant reprise des votes. L’ancien code ne connaît pas la fermeture définitive après révélation ; il ne doit pas servir des sessions révélées sans garde supplémentaire. Aucune suppression de données pour revenir en arrière.

## Conférences MCP et comparaison — 2 décembre 2026

La demande de Paul ajoute les conférences au connecteur IA et la comparaison de deux à quatre sessions. Les statistiques utilisent les tables existantes, les agrégats conservés et les seuils en place. Aucun nouvel identifiant de participant ni service n’est ajouté.

La migration `0009_conference_mcp_scope.sql` élargit seulement les contraintes `agent_tokens_scopes` et `oauth_grants_scope` pour autoriser le droit explicite `conferences`. Les deux changements sont atomiques. Aucun accès existant ne gagne ce droit : ses scopes, sa session, son expiration et sa révocation sont conservés. Les snapshots et l’historique `0000` à `0008` restent intacts ; aucun nouveau GRANT n’est nécessaire.

Avant déploiement, créer et vérifier une sauvegarde chiffrée récente, confirmer la révision déployée et les neuf migrations existantes, puis appliquer explicitement `0009`. Vérifier dix migrations et la validation des deux contraintes, ainsi que l’absence de modification des contenus et des scopes existants. Déployer ensuite le commit testé et reconstruire le job de sauvegarde avec cette révision et le nouveau journal. Ni compilation ni démarrage ne lancent la migration.

En cas de retour applicatif, conserver les contraintes élargies et les données ; l’ancienne version refuse les accès portant le scope inconnu. Révoquer les seuls accès concernés et en recréer sans ce scope si nécessaire. Ne pas rétrécir les contraintes tant que des accès `conferences` existent. État de validation et preuves de production dans [VALIDATION.md](VALIDATION.md).

Application de production réussie le 2 décembre à 16 h 52 min 53 s UTC, après sauvegarde vérifiée. Le journal contient dix migrations et les scopes des accès existants sont inchangés. Le commit `80f9979ad0f74ff60aee13ff68892d175d2c0e6d` est déployé et testé en ligne sur les deux transports MCP ; le job de sauvegarde est reconstruit avec ce journal. Aucun nouveau service ni abonnement. Preuves : `artifacts/conference-extensions-release/migration.json` et `live-report.json`.

## Conférences et votes — 2 décembre 2026

**État : migration appliquée, déploiement et recette de production réussis.** La demande de Paul porte uniquement sur les questions, votes et résultats ; aucun import de slides n’est ajouté. Les conférences préparées, les sessions réelles et les répétitions sont séparées. Voir [CONFERENCES.md](CONFERENCES.md) pour le fonctionnement et [VALIDATION.md](VALIDATION.md) pour les preuves locales et distantes.

La migration additive `0008_conference_voting.sql` crée les trois tables `conference_templates`, `conference_sessions` et `conference_responses`, leurs contraintes et leurs index. Elle ne modifie aucune table existante, n’ajoute aucune séquence et ne crée aucun contenu ni compte. Le journal et l’instantané Drizzle sont conservés. Après sauvegarde complète chiffrée et vérifiée de PostgreSQL et de 53 objets (7 218 272 octets), l’opérateur applique la migration explicitement via le tunnel privé le 2 décembre à 16 h 11 min 50 s UTC (17 h 11 à Paris). Le journal contient neuf migrations ; les 33 documents, 14 médias, six comptes et quatre envois existants sont conservés.

Procédure d’exploitation à conserver pour les prochaines installations :

1. Conserver une sauvegarde privée complète vérifiée de PostgreSQL et des médias ainsi que la référence du code déployé. Confirmer l’environnement cible ; ne pas lancer de seed sur la base existante.
2. Appliquer explicitement `0008` avec le rôle opérateur via la procédure `pnpm db:migrate --apply --production-approved`. Le démarrage et le build ne doivent jamais appliquer la migration.
3. Vérifier les rôles et les privilèges hérités de l’environnement, puis limiter les droits des nouvelles tables aux besoins applicatifs et de sauvegarde. En production, les anciens droits hérités sont révoqués avant attribution et contrôle des droits suivants :

   ```sql
   GRANT SELECT, INSERT, UPDATE ON conference_templates, conference_sessions TO calas_app;
   GRANT SELECT, INSERT, DELETE ON conference_responses TO calas_app;
   GRANT SELECT ON conference_templates, conference_sessions, conference_responses TO calas_cloud_backup;
   ```

4. Déployer l’application recompilée puis activer `CONFERENCE_RETENTION_ENABLED=true` sur le service web existant, après présence de la migration et des droits. La sonde de disponibilité vérifie aussi la présence des trois nouvelles tables. La création de sessions en production est refusée si ce drapeau est absent. Le lanceur déclenche la maintenance une minute après démarrage puis toutes les heures avec une connexion dédiée au maximum ; aucun nouveau service n’est requis.
5. Vérifier la connexion de l’équipe, les refus anonymes, les routes mobiles et la projection privée, puis créer une répétition explicitement pour une recette contrôlée. Vérifier les cookies, l’ouverture/fermeture, les résultats et l’export sans données personnelles. Ne pas utiliser une session réelle ou des réponses d’un public existant pour cette recette.
6. Vérifier la lecture des trois tables par la sauvegarde, reconstruire son image avec la migration, actualiser la référence de code des prochaines archives et enregistrer les preuves de migration, déploiement et recette distante.

Le commit `851161c3a309a95a5225b401643033cd132fcb72` est en ligne sous le déploiement web `61b8f6df-1b75-4645-b419-e4857b2dc45e`, réussi à 16 h 13 min 57 s UTC (17 h 13 à Paris). `CONFERENCE_RETENTION_ENABLED=true` est activé. Le job de sauvegarde existant est reconstruit sous `3accad6c-9ba2-41e5-bd99-8ee818ba3b5e`, avec `BACKUP_SOURCE_REVISION` égal au commit web et le cron `0 6 * * *` conservé. Cette reconstruction prépare les prochaines archives ; elle ne force pas une nouvelle capture du jour. Aucun service ni abonnement n’est ajouté.

La recette distante passe sept groupes authentifiés et dix contrôles publics. Elle conserve un modèle de recette archivé, une répétition terminée et trois réponses fictives, soumises à la maintenance normale ; aucune conférence réelle, donnée de participant, campagne ni livraison n’est créée. La session opérateur est fermée. Les nombres de documents, médias, comptes et envois restent identiques après recette. Preuves : `artifacts/conferences-release/pre-migration.json`, `migration.json`, `live-report.json`, `post-deployment-database.json`, `public-report.json` et captures associées.

La maintenance agrège puis efface les réponses et leurs empreintes trente jours après l’expiration du lien, au passage suivant. Les données archivées conservent les répartitions masquées sous cinq réponses réelles. Les dumps complets couvrent également les nouvelles tables ; leurs copies suivent la durée de conservation des sauvegardes documentée dans BACKUP.md. Après restauration d’une ancienne archive, réexécuter la maintenance avant d’exposer les sessions.

Retour applicatif : les nouvelles tables peuvent rester en place avec le code précédent ; ne pas les supprimer pour revenir en arrière. Désactiver le module et les nouvelles participations pendant ce retour. Si la maintenance n’est plus exécutée par l’ancienne version, la reprendre explicitement avant réouverture pour respecter la conservation prévue. Les conférences et votes ne modifient ni les contenus éditoriaux ni les envois de prospection.

## IPRP d’Agnès — 12 novembre 2026

Le modèle de personne reçoit un objet facultatif `iprp` contenant `registration`, `authority` et `validUntil`. Il est éditable sur la fiche Équipe et conservé dans les révisions JSON existantes : aucune migration SQL ni seed sur la base existante. La qualification globale de Sara et le numéro RPPS d’Agnès sont conservés. Les encadrés IPRP des profils sont blancs ; les deux enregistrements d’Agnès se répartissent avec retour à la ligne sur les petits écrans. Une date de validité dépassée masque l’encadré IPRP personnel.

La correction distante porte uniquement sur le champ `iprp` d’Agnès, à partir de sa fiche publiée sans brouillon en attente. Un instantané privé, la version attendue et les révisions précédentes permettent de vérifier que les autres champs et personnes restent inchangés. Le PDF est une source de vérification privée, sans autorisation de téléchargement public.

Le code `22b36810657fd1605452ee4670f120695c4be637` est déployé sur le service web existant (`07c8f033-ba57-4512-9dfb-7e540a2d9bea`). La correction publiée fait passer la fiche d’Agnès de v9 à v11 ; seuls numéro, autorité et validité de son objet `iprp` sont ajoutés. Les champs restants, la fiche de Sara et les anciennes révisions sont vérifiés identiques. Les dix contrôles publics distants passent à 390/1440 px, dont quatre audits Axe et les parcours sans JavaScript. Preuves : `artifacts/agnes-iprp-20261112/content-publication.json`, `content-verification.json` et `production/`.

## Administration complète de prospection et suivi technique — 12 novembre 2026

**État : migration `0007`, déploiement web et recette distante réussis.** Les six évolutions demandées sont l’historique paginé/recherchable, le suivi technique, l’aperçu du mail final, les périodes et comparaisons, les modèles de message et la programmation. Les preuves des versions déjà publiées ci-dessous restent historiques et ne valident pas cette évolution.

Le 12 novembre à 03 h 10 (Paris), après sauvegarde chiffrée vérifiée de la base et de 53 objets, l’opérateur applique uniquement `0007` via le tunnel privé PostgreSQL. Les huit migrations sont enregistrées ; la nouvelle table est vide et aucun envoi ancien n’a de date programmée. Les droits du rôle applicatif et de `calas_cloud_backup` sont attribués sur la table ajoutée. L’inventaire préalable est de 33 documents, 14 médias, 6 comptes et 2 envois. Preuves : `artifacts/management-release/pre-migration.json` et `migration.json`.

La version `d6e6981ddf13d8d0ab815d1d05a5901b29f1af16` est en ligne à 03 h 19 (Paris), déploiement `78fa5808-d249-413e-86e6-413b0c7f0227`. La recette distante passe neuf groupes, dont un modèle temporaire créé/modifié/supprimé, sans nouveau contact, campagne ou envoi. La relecture PostgreSQL après recette confirme les mêmes 33 documents, 14 médias, 6 comptes et 2 envois ; les modèles temporaires sont absents et les deux rôles ont les droits attendus. Rapports : `live-report.json` et `post-deployment-database.json` dans le même dossier.

Le job de sauvegarde existant est reconstruit depuis ce commit, avec la migration `0007` et `BACKUP_SOURCE_REVISION` actualisée ; déploiement `137cfc25-10d5-4190-b193-ebdb8f46dbef` prêt. La prochaine capture reste prévue à 06 h UTC. Cette reconstruction n’est pas présentée comme une nouvelle capture : le panneau affichait honnêtement celle du 11 novembre à 06 h 03 UTC lors de la recette. Les six références `STATUS_S3_*` du web pointent vers le bucket de marqueurs du moniteur ; aucune clé d’archive n’a été ajoutée au web.

La migration additive `drizzle/0007_outreach_management.sql` crée la table des modèles réutilisables, ajoute `scheduled_at` nullable aux envois et crée les index d’historique. Les anciens envois conservent leur état ; aucun destinataire n’est rejoué, aucun contenu éditorial n’est publié. Les modèles et dates programmées entreront ensuite dans les sauvegardes PostgreSQL complètes existantes.

Procédure opérateur avant mise en service :

1. Terminer typecheck, lint, compilation et recettes HTTP/standalone sur les services locaux. Les tests ne doivent envoyer aucun message externe.
2. Capturer et vérifier une sauvegarde privée de la base et des médias, avec la référence du code avant changement. Conserver la version précédente pour retour applicatif.
3. Appliquer explicitement les migrations avec le rôle opérateur, l’environnement cible vérifié et `pnpm db:migrate --apply --production-approved` en production. Ne jamais employer la commande de seed pour cette mise à jour. La migration n’est pas exécutée au démarrage.
4. Raccorder la lecture des seuls marqueurs de sauvegarde au service web : `STATUS_S3_ENDPOINT`, `STATUS_S3_BUCKET`, `STATUS_S3_ACCESS_KEY_ID`, `STATUS_S3_SECRET_ACCESS_KEY`, éventuellement `STATUS_S3_REGION` et `STATUS_S3_FORCE_PATH_STYLE`. Utiliser les identifiants du bucket de suivi existant, distinct du bucket des archives. Le code web lit uniquement les deux marqueurs ; il ne faut lui injecter ni la clé de chiffrement ni les identifiants du stockage des archives. Sans raccordement, afficher « non configuré », jamais « sauvegarde réussie ».
5. Déployer sur le service Railway Calas existant. Conserver le transport et les limites de débit autorisés ; la programmation réutilise le worker intégré et n’exige aucun service supplémentaire.
6. Vérifier en lecture la disponibilité, les gardes API/MCP, la pagination, les comparaisons, le CSV, l’aperçu et les états techniques avec les données existantes. La recette distante prévoit aussi un modèle technique temporaire, créé puis modifié et supprimé pour vérifier les versions et les droits ; aucun destinataire, campagne ou envoi n’est créé. Les recettes de mise en file et de programmation restent isolées en simulation locale. Aucun test SMTP réel sans autorisation distincte. Consigner ensuite commit, migration appliquée, déploiement et preuves distantes dans ce document et `VALIDATION.md`.

Retour arrière : la migration est additive et peut rester en place lors d’un retour au code précédent. L’ancien worker respecte déjà `next_attempt_at`, initialisé à la même date future que `scheduled_at` : un simple retour de version ne rend donc pas immédiatement éligible un envoi programmé. Il ne connaît toutefois pas la garde indépendante `scheduled_at`, qui protège aussi la date après les transitions de file. **Par précaution, désactiver le traitement et mettre en pause les campagnes ayant des envois programmés en attente avant ce retour**, puis contrôler leurs dates avant de réactiver le worker. Ne pas supprimer de table ou de colonne en production pour revenir à l’ancienne interface. Une restauration complète reste une opération explicite dans des destinations vides, conformément à `BACKUP.md`.

## Analyse de plusieurs campagnes — 12 novembre 2026

Paul précise que chaque campagne possède un lien différent et doit avoir ses propres statistiques. Le tableau de bord reçoit un filtre de campagne, un sélecteur paginé/recherchable indépendant de la période et une fiche du lien partagé. L’API et MCP filtrent les agrégats en base par l’ID, y compris pour les campagnes anciennes sans activité. Les champs globaux non attribuables (contacts, réponses manuelles, exclusions) deviennent explicitement `null` dans ce périmètre. Le CSV porte le périmètre choisi. Aucun schéma, lien existant, publication ou paramètre SMTP ne change ; aucun envoi n’est nécessaire à la recette.

Déployé depuis `41cf64c0767455ef4dd69eb35081301778c2ba2f` sur le service web existant le 12 novembre à 01 h 56 (Paris), déploiement `745f370d-c7eb-4264-9634-953f6791a0c7`. Les cinq groupes de recette distante passent sur les deux campagnes et leurs liens distincts. Aucune modification de campagne ou courriel ; la référence de code du job de sauvegarde est actualisée.

## Tableau de bord des statistiques — 12 novembre 2026

La demande de Paul complète le tableau de bord avec les résultats de prospection et conserve le suivi éditorial. La nouvelle API privée et l’outil MCP en lecture seule partagent les agrégats SQL sans les limites de pagination des listes. Périodes 7/30/90 jours UTC, séries quotidiennes, résultats réels séparés des simulations/local, files actuelles, contacts disponibles, campagnes/pages et export CSV. Aucun schéma ne change, aucune donnée n’est migrée ou publiée, aucun courriel n’est nécessaire à la recette. Le lien vers une campagne ouvre seulement son détail.

Le tableau de bord est déployé le 12 novembre à 01 h 36 (Paris) depuis `d2783925a9021729e5f8e9a6740ba0195c6a4cc4` sur le service web Calas existant (`b24e5386-ab0b-49e0-a0d2-8bb520cd2ea8`). La recette distante passe sans modification de campagne ou courriel. Le job de sauvegarde conserve son image et reçoit la référence du nouveau code pour les prochaines archives. Aucune migration SQL, service supplémentaire ou publication éditoriale.

## Diagnostic des envois et de la connexion MCP — 11 novembre 2026

La campagne signalée par Paul a un message simulé et aucun envoi en attente : le service utilise encore `OUTREACH_MAIL_TRANSPORT=simulation`. Aucun destinataire n’est rejoué. Un deuxième blocage est constaté lors de `nodemailer.verify()` : OVH refuse l’authentification (`535`, `EAUTH`, `AUTH PLAIN`) depuis Railway et depuis le poste. Les variables enregistrées correspondent au fichier de remise de la boîte, serveur `smtp.mail.ovh.net`, port 465 avec TLS. La session de gestion OVH est déconnectée. Ces éléments ne permettent pas de distinguer un mot de passe changé d’un refus lié à l’état de la boîte ; le transport reste en simulation jusqu’à résolution. Aucun message n’a été envoyé par ces contrôles.

Paul fournit ensuite le mot de passe actuel : l’authentification SMTP réussit depuis le poste puis depuis Railway, ce qui confirme l’obsolescence de l’ancien identifiant. Le secret est remplacé sans affichage dans les deux services qui l’utilisent, site et supervision, ainsi que dans le fichier privé de remise. Le contrôle distant confirme une seule livraison simulée et aucune file à rejouer. L’activation du transport SMTP est préparée pour les futurs envois confirmés, avec la cadence existante de 20/h. Aucun secret n’est inclus dans les preuves ou Git.

Le 12 novembre à 00 h 07 (Paris), `cdd674ec7dff27b2d40a41cba77e4f850e2b21fe` est déployé avec succès sur le service existant (`8dd02fb3-8113-4bec-9dbd-b2700b2e1948`). Le SMTP est actif pour les futurs envois confirmés. L’authentification OVH est revérifiée depuis ce nouveau déploiement, sans message : réussite, traitement intégré actif et cadence 20/h. La recette distante vérifie le site, health/readiness, découverte et refus anonyme OAuth, connexion administrateur, ouverture/annulation de duplication sans écriture et nouveaux textes MCP. La livraison simulée initiale reste seule en base ; aucun envoi réel n’a été effectué par la recette. Typecheck, lint, compilation et les douze vues/accessibilité passent. La supervision reçoit le nouveau secret et son ancien test ponctuel est désactivé ; le job de sauvegarde reçoit la référence du code déployé. Preuve distante : `artifacts/outreach/railway-mail-repair.json`.

La clé personnelle fournie fonctionne par le pont local : le client MCP officiel initialise stdio, liste 31 outils et confirme le rôle administrateur. Cette clé est refusée comme prévu par `/mcp/`, qui exige OAuth. L’administration et le guide expliquent cette distinction. Aucun accès à un compte personnel ChatGPT/Claude n’est déduit de ce test et aucune frontière d’authentification n’est modifiée.

Le détail de campagne propose une duplication en brouillon, limitée au nom, objet, texte et page proposée ; nouveau lien, aucun destinataire ni mise en file automatique. Le mode simulation dit explicitement qu’aucun e-mail n’est envoyé. Aucun changement de schéma, de contenu publié, de droits ou de service d’hébergement n’est requis. Preuves : `artifacts/outreach/connection-diagnostic.json` et `artifacts/outreach-ui/report.json`.

## Prospection et accès des assistants — 11 novembre 2026

La demande de Paul ajoute des campagnes de courriels, des liens ouvrant directement le site et un accès MCP à l’administration. Les précisions du 11 novembre excluent le questionnaire et demandent des fichiers Excel/TXT ainsi que tous les clients IA. Les fiches de contacts conservent leur provenance ; une suggestion ChatGPT n’est pas une vérification. Le périmètre ne comprend pas de facturation ni de CRM externe.

Les migrations explicites `0004_prospection_mcp`, `0005_outreach_pause_retention` et `0006_mcp_oauth` créent les données de prospection et les accès délégués sans toucher aux documents publiés ou aux comptes existants. La deuxième préserve également les anciens liens de désinscription, même après effacement d’une fiche. La troisième ajoute les clients, demandes, autorisations, codes et jetons OAuth. Les contacts opposés ne peuvent pas redevenir actifs par import. Les envois conservent un instantané et une identité campagne/contact ; un résultat SMTP ambigu n’est pas rejoué automatiquement.

La notice de confidentialité se met à jour séparément avec `scripts/content-outreach-notice.ts` : destination et administrateur explicites, simulation puis `--apply --publish`, nouvelles révisions, refus d’écraser des corrections éditoriales incompatibles. Aucun build, démarrage ou SQL de migration ne publie ces textes.

La recette locale du premier lot passe 20 tests métier/PostgreSQL, 12 tests MCP local, 9 tests d’import, le test de migration de notice et huit vues navigateur contrôlées à 390/1440 px. Le parcours HTTP réel vérifie connexion et e-mail via Mailpit, refus d’origine étrangère, lien et statistiques, navigation sans JavaScript, désinscription native et révocation MCP. Un défaut de politique Referrer sur le formulaire natif a été corrigé, puis le parcours a entièrement réussi. Aucun courriel externe n’a été envoyé.

Paul a ensuite confirmé vouloir aussi les clients web ChatGPT et Claude. Le transport MCP distant et son consentement OAuth complètent le connecteur local. La recette HTTP réelle vérifie le consentement navigateur, PKCE, le client SDK officiel sur HTTP, le renouvellement et la révocation. Le traitement de la file est intégré au service web existant et testé en simulation avec le vrai lanceur, pour éviter la création d’un service Railway supplémentaire. L’interface est contrôlée sur dix vues à 390/1440 px, sans erreur Axe ni débordement. Ces essais locaux ne constituent pas une connexion aux comptes personnels ChatGPT/Claude.

Validation finale : 62 tests métier/imports/MCP/connexion/traitement, puis sept tests de configuration/lanceur réussis sans saut ; lint, typecheck (0 erreur, 0 avertissement, 27 indications), compilation et six groupes de recette HTTP réussis. L’image Docker Node 24.19.0 passe les cinq contrôles de démarrage, HTTP, utilisateur non privilégié, Sharp et journalisation. Le premier lancement simultané de toutes les bases de test et de Docker avait provoqué des délais SQL ; les suites ont été relancées une fois séquentiellement sans modifier les délais de l’application. Les deux bases temporaires laissées par ces délais ont été retirées après identification. `test:mcp` exécute désormais ses fichiers séquentiellement tout en conservant les assertions de concurrence à l’intérieur des tests. Rapport récapitulatif : `artifacts/outreach/validation.json`.

Après clarification, Paul a demandé d’ajouter cette version à son projet Calas existant. Aucun service, abonnement ou option payante supplémentaire n’a été ajouté. Le commit applicatif `9383df6b725f6da4eefef4905842de9d421a2bd1` est déployé le 11 novembre à 23 h 27, heure de Paris (`9f5673cf-ec74-4e4f-bb14-6eb75596fc4d`). Les ressources et le nombre de services restent identiques ; la facturation à l’usage de l’hébergement existant n’est pas présentée comme gratuite.

Une sauvegarde chiffrée immédiate de 7 172 968 octets et 53 objets a été authentifiée avant les migrations. Les empreintes des documents, révisions, comptes et médias sont identiques avant/après migration ; les droits limités du rôle applicatif ont été vérifiés. Le secret des liens est conservé dans les variables du service et dans la configuration opérateur privée. La notice de confidentialité a été mise à jour explicitement, en conservant ses autres sections et son historique. Tous les réglages antérieurs, notamment SMTP et authentification, sont préservés.

La recette distante passe 24 contrôles publics et six groupes authentifiés : connexions des trois comptes nominatifs, rubriques réellement affichées, campagne traitée en simulation par le service web, lien et compteurs, révocation du jeton local, puis consentement OAuth/SDK HTTP/rotation/révocation sur le domaine réel. Les 31 outils MCP sont découverts avec les droits administrateur. Le premier script de recette distante avait lu les compteurs au mauvais niveau de la réponse ; l’assertion a été corrigée et la même campagne a été réutilisée, sans changement applicatif ni second envoi. La campagne fictive, son contact et son client OAuth ont ensuite été retirés ; seules les traces d’audit restent. Aucun courriel externe n’a été envoyé. Le job de sauvegarde existant a reçu la nouvelle référence du site pour les prochaines archives et a été redéployé sans nouveau service. Les comptes personnels des clients IA restent à raccorder ; la cadence réelle et les quotas OVH restent à valider avant toute prospection réelle.

Guides : [prospection](PROSPECTION.md), [connexion MCP](MCP.md). Preuves locales : `artifacts/outreach/http.json`, `artifacts/outreach-ui/report.json`. Preuves de production : `artifacts/outreach/railway-public.json`, `railway-authenticated.json` et `railway-deployment.json` dans le même dossier.

## État historique — 2 novembre 2026

**État au 2 novembre 2026 :** le cahier des charges du 31 octobre, les photos fournies pour Sara et une première livraison des corrections du document « CORRECTIONS SITE AU 02-11.pdf » sont appliqués en recette locale et sur la préproduction Railway. La photo de la femme rousse a ensuite été retirée à la demande de Paul. La reprise du lettrage `a49a2fd` est déployée, mais Paul en rejette les contours irréguliers ; sa CI échoue au seuil de performance. Une nouvelle version à courbes lisses est intégrée et vérifiée localement ; son déploiement, sa mesure de performance et sa CI complète restent à confirmer. Le portrait d’Agnès reste attendu. Le journal ci-dessous conserve les opérations antérieures. Voir [la matrice du nouveau brief](EVOLUTIONS-20261101.md) et [les décisions de validation](VALIDATION.md).

## Portrait d’Agnès et fiches de l’équipe — 9 novembre 2026

Les deux pages utilisent le portrait et la fonction publiés de chaque personne. La photo « Portrait chaleureux au jardin fleuri.png », transmise par Paul pour Agnès, passe par la médiathèque privée du CMS. Les cadrages et le texte alternatif restent modifiables sur sa fiche.

Le numéro RPPS d’Agnès est désormais un champ facultatif de sa fiche, indépendant de l’enregistrement IPRP de Sara dans les paramètres du site. Les anciennes révisions sans ce champ restent lisibles. Une fois la version applicative installée, l’opérateur importe la photo, enregistre et publie les nouvelles versions des deux fiches. Les autres contenus, les biographies longues et le portrait de Sara sont conservés dans cette opération.

## Administration éditoriale — 9 novembre 2026

Le tableau de bord utilise les révisions existantes pour montrer les différences entre brouillon et publication. La visibilité de la médiathèque s’applique aussi au compteur et à l’historique. Les nouveaux libellés facultatifs de l’accueil reprennent les textes déjà visibles tant qu’une éditrice ne les modifie pas. Ce déploiement ne demande ni migration SQL ni republication du contenu.

Le guide pratique est accessible aux deux rôles sur `/admin/guide/`. L’éditeur d’articles et le serveur partagent les contrôles éditoriaux avant publication. Le téléchargement d’un PDF reste soumis à l’autorisation explicite de l’éditrice.

## Coordonnées et informations légales — 9 novembre 2026

Après sauvegarde PostgreSQL/S3, l’opération explicite `scripts/content-production-contact-20261109.ts` a publié les quatre documents dans une même transaction sur la base Railway. Paramètres v5 → v6, mentions légales v1 → v2, confidentialité v3 → v4 et contact v3 → v4. Le contrôle public a retrouvé la nouvelle boîte partagée sur l’accueil et les trois pages, les deux SIRET et la directrice de publication dans les mentions, le délai de trois ans dans la confidentialité et les zones d’intervention sur Contact. La seconde simulation ne détecte plus de changement.

La commande accepte `--dry-run` ou `--apply` dans le processus opérateur, avec `DATABASE_URL`, `CALAS_TARGET_DATABASE` et l’identifiant d’un administrateur actif `CALAS_OPERATOR_ID`. Elle conserve l’historique et applique les seuls champs approuvés aux versions publiées et aux brouillons distincts. Un conflit sur un champ ciblé annule toute la transaction. La règle des trois ans est une règle d’exploitation de la boîte OVH, après le dernier échange et sous réserve des obligations liées à une prestation.

## Attestation RPPS d’Agnès — 3 novembre 2026

Paul a fourni `attestation_10009722090.pdf` le 3 novembre 2026 pour compléter la présentation d’Agnès. L’attestation de l’Agence du Numérique en Santé / Ministère, éditée le 23 août 2026, identifie **LOUPIAS AGNES**, profession **Psychologue**, sous le numéro **RPPS 10009722090**. La fonction et la biographie des données de recette reprennent cet enregistrement, sans modifier le reste de la présentation. Le document atteste un enregistrement RPPS ; aucun nouveau diplôme ni statut IPRP n’en est déduit. Le PDF original n’est pas ajouté aux fichiers publics du site.

La fiche d’Agnès a également été mise à jour puis publiée via l’API authentifiée de la préproduction Railway : version 3 → 5. Seuls `role` et `bio` changent ; aucun brouillon préexistant n’était en attente. L’historique est conservé et la fiche de Sara reste identique. Les deux routes publiques `/` et `/qui-sommes-nous/` affichent le numéro RPPS. Aucun redéploiement applicatif ni téléversement du PDF n’est nécessaire pour cette modification éditoriale. Typecheck et lint réussis sous Node 24.19.0 / pnpm 11.25.0. Rapport et capture : `artifacts/agnes-rpps-20261103/`.

## Périmètre et référence

Demande initiale du 25 octobre 2026 : remplacer Sanity par PostgreSQL, Drizzle, Better Auth et une administration React/Tiptap dans Astro. Le design public, les routes, les textes, le contact et l'OCR sont conservés. Le déploiement était initialement exclu ; Paul a ensuite explicitement autorisé une préproduction Railway avec PostgreSQL et stockage privé, sans publication de production.

Base vérifiée : `ece27bda5bcb53219d03c1e44a15e8bc7bc39d9c`, dépôt propre, branche `codex/custom-cms-migration`. Node 24.19.0, pnpm 11.25.0. Aucun Project ID configuré dans les deux applications, aucun contenu distant Sanity identifié. À l’audit initial, aucun projet Railway nommé Calas n’apparaissait et aucune ressource externe n’avait été modifiée. Le projet créé ensuite par Paul a été identifié avant le déploiement de recette ci-dessous.

## Plan suivi

| Phase | Travail | État / preuves |
| --- | --- | --- |
| A | Audit, routes, contrats, référence des tests | Vérifié : typecheck web/Studio, lint, build, 29 tests locaux et 38 scénarios Playwright réussis ; rapports `artifacts/migration-baseline-*.log` |
| B | PostgreSQL, migrations, révisions, reprise idempotente | Migrations Drizzle appliquées sur PostgreSQL 17 local ; 17 ressources reprises, 25 contrôles modèles/persistance réussis |
| C | Lecture Astro et rendu riche indépendants du CMS précédent | Vérifié : contrat public conservé, preview privée, rendu filtré, 38 parcours publics réussis |
| D | Better Auth, rôles, MFA, invitations et sessions | Vérifié en services réels : 9 groupes sécurité, connexion TOTP, expiration et déconnexion |
| E | Administration, édition structurée, aperçu et historique | Vérifié : 53 états responsive et 15 aperçus, zéro défaut axe/console/débordement |
| F | Tiptap, médias S3 privés, PDF/OCR | Vérifié : 20 étapes réelles, 6 cas OCR, médiathèque privée, remplacement et suppression protégée |
| G | Étude des trois enroulements, comparaison et mouvement final | 48 contrôles logo, 26 contrôles éditoriaux et 1 515 états géométriques réussis ; initialisation différée et coût géométrique réduit, contours finaux exacts |
| H | Nettoyage, CI, sauvegarde/restauration, recette et PR | Terminé : sauvegarde/restauration vérifiée, Sanity retiré, CI complète verte sur 48ade34a, mobile 96/100, conteneur vérifié ; PR 1 ouverte en brouillon pour relecture |

## Conservation et correspondance

- `SiteContent` reste le contrat de présentation. Les identifiants deviennent `id`/`key`, les documents riches du JSON Tiptap, les médias des références `mediaId` internes.
- Accueil et pages conservent tous leurs champs et compositions ; les personnes, statistiques, catégories et paramètres gardent leurs données métier.
- Un moteur de documents et de révisions immuables partage le cycle éditorial, avec des tables relationnelles par domaine. Les références publiées et de travail sont distinctes. Une restauration ajoute une révision.
- Les médias demeurent dans un bucket privé. Le serveur décide de leur exposition à partir des références publiées ; un PDF requiert une autorisation de téléchargement explicite.
- La prévisualisation réutilise les pages Astro sous session Better Auth autorisée, avec cache privé désactivé.
- L’ancien Studio a été retiré après vérification de ses remplacements. Les captures et résultats historiques restent identifiés comme historiques.

## Risques et contrôles

Concurrence des sauvegardes : version attendue et transaction. Fuite de brouillons : session, rôle, MFA, cache et accès média testés séparément. Perte de données : seed non destructif, migrations explicites et restauration isolée. Régression graphique : comparaison avec les captures et tests de référence. Aucun mot de passe, lien d'invitation, jeton ou contenu de message dans les journaux.

## Journal

- Audit initial : architecture et brief relus ; versions inchangées, aucune modification locale préalable à protéger. Vérification Astro initiale : 40 fichiers, zéro erreur/avertissement. Suite de référence terminée : 29 tests locaux et 38 scénarios Chromium/Firefox réussis.
- Services de recette locaux : PostgreSQL 17, MinIO privé et Mailpit démarrés dans Docker, ports liés à 127.0.0.1. Images verrouillées par digest ; secrets générés dans les fichiers ignorés, aucun envoi externe.
- Phase B : moteur `content_documents`/`content_revisions` partagé, tables métier et sous-tables de révisions des pages/articles. JSONB strictement validé, clés étrangères, garde SQL d’immutabilité et propriété des pointeurs, concurrence optimiste et transactions. Le seed a repris neuf pages, l’accueil, deux personnes, quatre statistiques et les paramètres ; aucun article inventé. Nouvelle lecture publique depuis PostgreSQL, sans cache applicatif partagé.
- Tests B : 25 contrôles réussis sur modèles et base isolée, dont seed idempotent, brouillon distinct du publié, publication, restauration, refus d’écrasement concurrent, refus de révision étrangère, rôles, références, médias PDF privés, autorisation de téléchargement et dépublication. Une erreur de comparaison liée à l’ordre des clés JSONB a été détectée puis corrigée avec une sérialisation canonique.
- Phase H, sauvegarde : six contrôles réussis, dont dump PostgreSQL et restauration sur deux bases et deux buckets S3 locaux isolés, avec historique, comptes, brouillon plus récent et octets PDF conservés. Archive AES-256-GCM, inventaire SHA-256 et contrôles avant écriture. Aucune restauration distante revendiquée. Procédure et limites dans `docs/BACKUP.md`.

- Phases C–F : tests de données, de services et de navigateurs réellement exécutés. Correction du routage Better Auth, de l’état Tiptap après publication, du cadrage d’image et de l’aperçu mobile. Les anciennes suites CMS ont été remplacées, pas supprimées sans équivalent.
- Phase G : trois variantes comparées ; B retenue, enroulement extérieur vers noyau en 2,2 s, tracé final exact. Firefox a révélé un flash initial, corrigé puis contrôlé dans les deux moteurs. Initialisation différée, ScrollTrigger absent du premier écran d’accueil, reflow supprimé et calcul géométrique réduit d’environ80% dans le microbenchmark. Les mesures Windows78/80/85/46 sont toutes conservées ; un contrôle Lighthouse mobile ≥90 est désormais exécuté sur Ubuntu en CI, séparément de cette série locale variable.
- Exploitation : journalisation filtrée pour retirer secrets et URLs de récupération ; tests dédiés réussis. Contact SQL vérifié sur plusieurs processus et avec un pool limité à une connexion.
- Commits logiques : données et sauvegardes `8223de3`, administration et sécurité `31625cd`, médias/PDF `24b8c8c`, raccordement Astro/retrait Sanity `71dcb69`, logo `183f3ce`.
- CI : l’image MinIO historique n’était plus récupérable ; une construction depuis source officielle vérifiée remplace cette dépendance de recette. Sur Ubuntu, migrations, S3, sauvegarde/restauration,44 tests CMS locaux,15 de domaine,38 d’intégration,38 publics, OCR, authentification et parcours PDF réussissent. Le dernier défaut de contraste concernait un instant de transition dans l’iframe ; l’audit attend maintenant la stabilité sans désactiver l’animation.
- Pull request de migration : https://github.com/Paul-Berdier/Calas/pull/1, branche `codex/custom-cms-migration`, sans fusion ni déploiement.
- Livraison vérifiée : [CI 40186258008](https://github.com/Paul-Berdier/Calas/actions/runs/40186258008), branche `48ade34a` et fusion synthétique GitHub `37d040ec`. Deux jobs réussis ; cinq scénarios de fraîcheur de session ajoutés et réussis. Performance mobile Linux 96, accessibilité 100, TBT 0, CLS 0,00008. Les rapports Windows variables restent disponibles et ne sont pas présentés comme une mesure comparable du runner Linux.
- Le site local reste accessible sur `http://localhost:4321/` et `/admin/`, avec `CONTENT_MODE=database`. Les serveurs temporaires 4336/4338 ont été arrêtés. Restent uniquement les raccordements externes et les validations de production décrits dans `VALIDATION.md` ; aucun déploiement public n’a été effectué.
- Autorisation ultérieure de Paul : déploiement de test dans son nouveau projet Railway **Calas**, administration complète, PostgreSQL et stockage privé, puis compte de recette sans email externe. Le 25 octobre, le déploiement `bc1098b0-5644-48a6-bcfd-a3a0eb7fed71` a réussi sur `https://calas-web-test-production.up.railway.app/`, commit `3de2cd5`. PostgreSQL 17.11 et bucket privé à Amsterdam ; `SITE_ENV=staging`, contact simulé et désindexation. Migrations et seed17 exécutés explicitement par tunnel SSH, rôle applicatif limité ajouté et testé. Compte de recette neuf avec activation privée et TOTP à activer par Paul. Détails, preuves et limites dans `DEPLOYMENT.md` et `artifacts/railway-review/`. Aucune validation de production ni délivrabilité externe revendiquée.
- Recette HTTPS : refus d’origine à la connexion détecté puis corrigé dans `0c4e0b97`, sans réduire les gardes CSRF. Le déploiement final `757213ce-9369-4bcb-abf4-8ef80d20cb3e` est réussi ; **45 contrôles publics et 8 groupes administratifs passent**, incluant nouvelle connexion TOTP, édition et cycle privé des images/PDF S3. Comptes techniques suspendus et sessions révoquées, médias de test supprimés, compte de Paul intact. Trois tests de régression HTTPS et deux tests du rôle PostgreSQL passent, ajoutés à la CI. Les échecs initiaux restent documentés.
- Validation finale Railway : [CI 40201737133](https://github.com/Paul-Berdier/Calas/actions/runs/40201737133) entièrement verte sur `0c4e0b97` (`validate`, `container`). Tunnel SSH opérateur fermé après recette. Aucun secret connu détecté dans les fichiers livrés. Le commit documentaire suivant conserve les preuves sans modifier la version applicative déployée.
- Ajustement demandé ensuite par Paul : connexion identifiant/mot de passe pour son seul compte de recette. Commit `cbe33b8`, exception strictement `staging` avec ID opérateur exact et adresse réservée, gardes email/session/rôle/origine inchangées. Production et autres comptes conservent la MFA. Aucun résultat MFA forgé. Quatre groupes de tests de permissions et routes passent, typecheck/lint réussissent et une revue de sécurité indépendante ne relève pas de point bloquant.
- Déploiement de cet ajustement `cae77967-94b7-421c-a16b-2e4a5bde37fe` réussi. Un enrollment en attente et une ancienne session du compte ciblé ont été retirés ; anciens codes invalidés, mot de passe et email vérifié conservés. Six groupes de recette distante passent, dont vraie connexion sans MFA, Réflexions et formulaire d’article sans QR, refus anonymes/CSRF/routes MFA, aucune mutation de contenu et déconnexion de la seule session de test. Le fichier d’accès privé contient maintenant les instructions simples. Rapports `password-only-*` dans `artifacts/railway-review/`.

## Corrections éditoriales du 26 octobre 2026

Le PDF de corrections fourni par Paul remplace cinq champs de l’accueil : `intro`, `diagnostic.text` et les trois `reasons[].text`. Ces textes sont repris dans le contenu de recette initial. Aucun titre, statistique, bouton, coordonnée ou contenu d’article n’est remplacé. La mention IPRP provient du texte fourni ; le statut de qualification demeure `pending`, sans justificatif ni numéro ajoutés.

Une base déjà initialisée ne relit pas automatiquement `demo.ts`. La commande datée suivante prépare donc une révision ciblée, sans réimporter le site :

```powershell
pnpm --filter @calas/web exec tsx ../../scripts/content-correct-home-20261026.ts --dry-run
# Après examen du rapport, avec l’ID d’un administrateur local actif et vérifié :
pnpm --filter @calas/web exec tsx ../../scripts/content-correct-home-20261026.ts --apply --actor-id=ID_ADMIN_LOCAL
# Ajouter --publish-local uniquement pour rendre cette correction visible en recette locale.
```

Le mode par défaut est une simulation en lecture seule. La commande refuse production, staging, adresses distantes, autres bases et autres ports : seul `calas_development` sur le port local 15432 est accepté avec le site local 4321. Elle compare chaque texte à sa valeur précédente ou à la correction datée, conserve les autres champs, crée une révision via le moteur CMS et respecte la version attendue. `--publish-local` refuse tout autre changement inédit entre brouillon et publication. Réexécuter une correction déjà appliquée ne crée pas de nouvelle révision. Aucun script de démarrage, d’installation ou de compilation n’appelle cette commande ; aucune opération distante n’est incluse.

Les quatre tests `tests/home-correction.test.ts` vérifient la portée locale, les champs préservés, le refus de textes édités depuis et l’idempotence. Une exécution de ces tests ne vaut pas application de la correction en base.

Application locale effectuée le 26 octobre : la simulation a trouvé cinq corrections sur l’accueil en version 1, sans autre brouillon inédit. Après revue du script, l’opération explicite avec un administrateur local actif et vérifié a créé la révision corrigée puis sa publication de recette. La nouvelle simulation constate la version 3 et zéro correction restante. L’historique est conservé. Le site Railway et sa base n’ont pas été modifiés par cette opération.

Le lettrage a été recomposé d’après la carte fournie : capitales fines, deux grands C, espacement resserré et signature en capitales. Les mêmes tracés vectoriels servent au site, à la connexion, à l’administration et aux exports. Il s’agit d’une reproduction typographique de la référence raster, sans identification certaine de sa fonte originale. Le coquillage et son animation conservent leur source et leurs contours. L’introduction respecte les deux paragraphes du PDF ; le logo reste contenu au zoom texte de 200 %.

Vérification locale du 26 octobre : typecheck sans erreur ni avertissement (18 indications de dépréciation préexistantes), lint et build réussis ; quatre tests de correction ciblée, cinq scénarios publics (responsive, zoom, absence de JavaScript, accessibilité et ressources) réussis. Les 48 contrôles du logo passent sous Chromium et Firefox, dont mouvement réduit et absence de JavaScript. Firefox a nécessité une exécution hors sandbox après un arrêt du navigateur dans celle-ci. La page de connexion passe le contrôle de largeur et axe à cinq tailles. Les rapports et captures de cette correction sont dans `artifacts/corrections-20261026/`. Le serveur local 4321 reste disponible en mode base de données ; les serveurs standalone de tests ont été arrêtés après leur recette. Ces vérifications ne constituent pas une validation éditoriale de production.

Paul a ensuite autorisé le push et le déploiement des corrections : commit `6640b991`, [CI complète réussie](https://github.com/Paul-Berdier/Calas/actions/runs/40314502707), déploiement Railway `e52d5014-83ce-4fb7-a98e-c9f95640ea78` réussi après une première erreur interne de build et un ralentissement de stockage Railway. Les cinq champs ont été publiés séparément dans le CMS hébergé, par API authentifiée et versions attendues : accueil version 1 → 2 → 3. Vérification publique exacte sur mobile/ordinateur, historique conservé, aucun autre champ remplacé, session opérateur déconnectée. Le script de correction locale n’a pas été ouvert à des cibles distantes. Rapports `artifacts/corrections-20261026/railway/`, détails dans `DEPLOYMENT.md`.

## Cahier des charges du 31 octobre — reprise locale du 1er novembre 2026

Le nouveau brief remplace le positionnement et les textes précédents : l'accueil suit sept blocs, les trois offres décrivent un chemin du diagnostic à la transformation et une page **Situations sensibles** complète ce parcours. Les biographies de Sara et d'Agnès proviennent du document fourni. Le numéro IPRP `2026.16.004`, explicitement transmis par Paul, est attribué à Sara ; la qualification reste `pending`, sans justificatif déclaré vérifié. Six statistiques sourcées et cinq cartes d'articles LinkedIn remplacent les états incomplets de l'accueil et de Réflexions. Les sources et limites sont détaillées dans [SOURCES.md](SOURCES.md) et [ARTICLES-LINKEDIN.md](ARTICLES-LINKEDIN.md).

Le contrat CMS et l'administration acceptent les blocs `whyNow` et `journey`, les six références de statistiques ordonnées, les images `home.visuals`, les liens LinkedIn des articles et les horaires/délais facultatifs des paramètres. Le champ `externalUrl` d'un article ne permet que les URL LinkedIn d'articles attendues ; un article local conserve l'obligation de texte. Les illustrations par défaut restent disponibles sans import de médias ; une image de remplacement provenant du CMS suit les mêmes contrôles privés, de publication et d'historique que les autres images. Le formulaire ajoute fonction et téléphone facultatifs, un objet Situation sensible et un consentement non précoché contrôlé côté serveur. Les protections d'origine, de débit, d'idempotence et de simulation restent actives.

Une base existante ne reprend pas ces changements depuis le contenu de démonstration. La correction datée utilise deux instantanés éditoriaux figés, `scripts/editorial/brief-20261101-before.json` et `scripts/editorial/brief-20261101-after.json`, puis une comparaison à trois versions pour préserver les champs non ciblés et refuser un champ cible modifié entre-temps.

```powershell
pnpm --filter @calas/web exec tsx ../../scripts/content-correct-brief-20261101.ts --dry-run
# Après examen du rapport, avec l'ID d'un administrateur local actif et vérifié :
pnpm --filter @calas/web exec tsx ../../scripts/content-correct-brief-20261101.ts --apply --actor-id=ID_ADMIN_LOCAL --publish-local
```

La simulation est le mode par défaut. La commande refuse staging, production et cibles distantes ; elle exige `CONTENT_MODE=database`, `SITE_ENV=development`, la base locale `calas_development` sur le port 15432 et le site local sur 4321. Elle examine tous les documents avant mutation. `--publish-local` nécessite `--apply` et refuse de publier d'autres modifications de brouillon. Les écritures utilisent les versions attendues et ajoutent des révisions sans réécrire l'historique. L'import de la nouvelle page structurelle est limité à la page Situations sensibles de l'instantané daté ; l'API générale n'autorise toujours pas la création arbitraire de pages. Aucun démarrage, build, installation ou déploiement n'appelle cette correction.

L'application locale a repris **24 documents concernés par cette correction**, tous publiés explicitement pour la recette : deux personnes, six statistiques, les paramètres, l'accueil, huit pages, une catégorie et cinq articles. Ce nombre n'est pas le total de la base. L'accueil passe de la version 3 à la version 5 ; la nouvelle page Situations sensibles possède son import puis sa publication. La vérification après application confirme zéro correction restante, aucun brouillon inédit sur ces documents et l'idempotence. Les anciennes révisions et les documents non ciblés sont conservés. Preuve : [rapport de contenu local](../artifacts/brief-20261101/local-content-report.json).

Contrôles exécutés pour cette évolution : 49 contrôles CMS locaux, 26 contrôles d'intégration PostgreSQL/S3/sauvegarde et rôle applicatif, 37 scénarios publics distincts (26 Chromium et 11 Firefox), huit tests de correction du brief et un scénario de migration en base, huit tests unitaires de contact, puis deux contrôles en base des nouvelles références d'images. Le premier passage public comptait 36 succès ; le contrôle des images a ensuite été corrigé pour ignorer les éléments volontairement masqués sur mobile, puis a réussi. Les contrôles de marque comptent 1 515 états géométriques du mouvement actuel, 70 états de rubans et 22 mesures d'apparition progressive de l'étude antérieure conservée, tous réussis. Typecheck sans erreur ni avertissement, avec 18 indications de dépréciation préexistantes ; lint et build réussis. Le rendu depuis la base réelle confirme six statistiques, cinq articles, le numéro IPRP, les trois limites de Situations sensibles et le refus anonyme de l'administration. La revue visuelle de l'administration est suivie séparément. Ces résultats sont locaux et ne valent ni recette de l'hébergement distant, ni validation éditoriale de Sara et d'Agnès.

Paul a confirmé que le domaine n'a pas été acheté. La proposition OVHcloud reste à approuver ; la création de `sara@calasconseil.fr`, la réservation du domaine, les DNS et le transport réel du courriel restent à raccorder selon [COURRIEL.md](COURRIEL.md). Aucun achat, message externe ou changement DNS n'a été effectué. Les portraits et photographies réelles, les informations juridiques, la validation finale et l'exploitation définitive restent ouverts. Les tests de sauvegarde/restauration ne signifient pas qu'une sauvegarde quotidienne hors site ou la mesure d'audience sont activées.


## Publication du nouveau brief sur Railway — 2 novembre 2026

Sur demande explicite de Paul, le code applicatif 6b3394e et les 24 documents du brief ont été déployés sur la préproduction existante. L'opération ponctuelle distante conserve le garde local du script versionné, utilise le rôle SQL applicatif, une sauvegarde PostgreSQL chiffrée, un plan figé et des versions attendues. Elle a publié 24 documents après le succès du nouveau déploiement. Les anciennes révisions et les documents hors périmètre sont vérifiés identiques ; aucun reset, changement de schéma, transfert de comptes ni mutation S3. La qualification IPRP reste pending. La base compte désormais 29 documents avec les anciens contenus conservés. Détails et preuves dans [DEPLOYMENT.md](DEPLOYMENT.md#nouveau-cahier-des-charges--2-novembre-2026) et artifacts/brief-20261101/railway/.


## Médias de Sara — 2 novembre 2026

L'archive de photos transmise par Paul a été intégrée au CMS local puis Railway sans nouvelle migration SQL ni déploiement du code. Cinq médias importés, trois utilisés publiquement : portrait Sara, kintsugi, ondes. Deux réserves restent privées. Trois documents seulement ont reçu de nouvelles révisions publiées : Sara v3 → v5, Accueil v5 → v7 et Situations sensibles v2 → v4. Les anciennes révisions et tous les champs non ciblés ont été comparés et conservés ; aucune donnée de compte modifiée. Voir [MEDIA.md](MEDIA.md#photos-fournies-pour-sara--2-novembre-2026) et artifacts/sara-images-20261102/.

## Corrections du 2 novembre 2026 — application locale et Railway

Le nouveau document « CORRECTIONS SITE AU 02-11.pdf » porte sur le fond bleu nuit, le lettrage Calas Conseil, les trois phrases d’ouverture du chemin en gras et italique, la phrase finale de Notre conviction en italique, le signe IPRP fourni et les photographies. Cette intervention est distincte de la publication du brief du 31 octobre et des médias de Sara déjà effectuée le 2 novembre.

Le contrat CMS local accepte désormais les champs facultatifs `journey.cards[].lead`, `conviction.closingQuote` et `home.visuals.calmFace`. L’administration propose les champs de texte séparés et les dix visuels de l’accueil. Le rendu Astro applique la mise en forme sans HTML saisi dans ces textes. Les anciens contenus restent compatibles avec l’absence de ces champs ; une base existante ne reprend pas les valeurs de démonstration automatiquement.

Le script ponctuel `scripts/content-correct-editorial-20261102.ts` prépare la correction de contenu séparément du build et du démarrage. La recette locale passe `home` de v7 à v9 et `settings` de v3 à v5 via les API authentifiées. Les deux photos sont importées privées, puis accessibles seulement après publication de leurs références. Les champs non ciblés et les anciennes révisions sont comparés et préservés. Les sources et licences sont documentées dans [MEDIA.md](MEDIA.md#photographies-dillustration--corrections-du-2-novembre-2026).

Typecheck (0 erreur, 0 avertissement, 18 hints existants), lint et build réussis ; 15 tests ciblés et 3 scénarios navigateur réussis ; 6 audits publics et 4 audits admin à 390/1440 px sans violation Axe ni débordement. Le contrôle admin local utilise une vraie session avec TOTP sans modifier de contenu. Les 26 contrôles du mouvement passent sous Chromium/Firefox, ainsi que le chargement différé à 390/1440 px ; le header est contrôlé à 360/390/768/1440 px avec et sans JavaScript. Rapports : `artifacts/corrections-20261102/`.

Après déploiement du commit `153439e`, l’opérateur API a appliqué les mêmes corrections sur Railway : accueil v7 → v9, paramètres v3 → v5, deux médias privés avant publication, champs hors périmètre et anciennes révisions identiques. Le portrait de Sara, le kintsugi et les ondes sont préservés. La recette distante passe six audits publics et quatre audits admin à 390/1440 px, sans erreur JavaScript, débordement ni violation Axe. Le compte de recette conserve son exception ciblée ; la session opérateur est déconnectée. Le badge attribue le numéro à Sara et conserve le statut `pending`. Aucun email externe n’est envoyé.

La revue visuelle a ensuite conduit à limiter la photo finale à 960 pixels avec son ratio 3/2 pour garder les deux visages complets (`f270ee3`). Ce changement CSS ne nécessite aucune nouvelle publication de contenu. Son build, lint et les six vues locales sont vérifiés ; la clôture de la livraison est consignée dans [DEPLOYMENT.md](DEPLOYMENT.md).

Les contrôles ci-dessus concernent la première livraison. La reprise du lettrage demandée ensuite par Paul (`a49a2fd`) est vérifiée séparément : contours tracés depuis la carte, proportions des deux C et espaces conservés, dorure dégradée. Typecheck, lint, build, géométrie et deux scénarios standalone passent ; huit vues du bandeau et quatre audits Axe sont vérifiés à 360/390/768/1440 px. Preuves : `artifacts/revision-brand-20261102/header/`. Le déploiement et la recette technique de l’en-tête réussissent, mais Paul refuse ensuite l’aspect des lettres, dont les contours ont repris les irrégularités du JPEG.

La [CI 41523388276](https://github.com/Paul-Berdier/Calas/actions/runs/41523388276) de `a49a2fd` échoue uniquement au seuil de performance : score **88**, minimum **90**. Les étapes exécutées avant ce contrôle sont réussies ; aucune réussite de la CI complète n’est revendiquée pour cette version. Le SVG du nom atteint environ 32,4 Ko, contre 3,6 Ko précédemment. Ce constat déclenche la reprise à courbes lisses décrite ci-dessous ; les résultats de `a49a2fd` ne valent pas validation du prochain rendu.

État des raccordements : Paul envisage désormais `calas-conseil.fr`, avec un tiret, et a demandé des explications pour que Sara l’achète. Le domaine n’est pas acheté et aucune boîte mail n’est créée. Plusieurs adresses, notamment pour Sara et Agnès, sont envisagées ; leur nombre et l’offre restent à arrêter. Cela remplace la proposition initiale d’une seule boîte sur `calasconseil.fr`, conservée dans l’historique ci-dessus. Aucun achat, changement DNS ni email externe n’est effectué par cette correction.

## Retrait de la photographie refusée — 2 novembre 2026

Sur demande explicite de Paul, une opération API ponctuelle retire uniquement `home.visuals.calmFace` de l’accueil publié, en local et sur Railway. L’accueil passe de v9 à v11 après enregistrement puis publication. Un instantané privé précède l’opération ; les versions attendues, l’identifiant du média et l’absence de brouillon sont contrôlés. Les autres champs de l’accueil, les autres pages et toutes les anciennes révisions sont comparés et restent identiques.

Le média n’est pas supprimé : il reste privé et référencé par l’historique. Son accès anonyme renvoie désormais 404 ; la photo d’échange finale renvoie toujours 200. Le HTML public ne contient plus la photo ni son conteneur, donc aucun espace photographique vide. Les deux sessions opérateur sont déconnectées et le serveur local 4336 est arrêté. Rapports : `artifacts/revision-brand-20261102/photo-removal/local.json` et `railway.json`. Aucun autre portrait ni remplacement n’est ajouté. Le contrat CMS conserve dix emplacements éditables, dont `calmFace` facultatif et actuellement vide.

## Lettrage à courbes lisses — vérification locale

`scripts/wordmark-lettering.mjs` remplace l’ancien script de tracé du JPEG. Il utilise les contours natifs de Cormorant Garamond 400 (SIL OFL 1.1) pour « ALAS CONSEIL », ajustés aux boîtes mesurées sur la carte ; le grand C initial et son prolongement sont construits avec dix Béziers cubiques. Le résultat reste dans `assets/brand/wordmark-contours.json`. Cette adaptation reprend les proportions de la référence sans prétendre identifier sa police exacte. Le remplissage `nonzero` évite l’encoche au contact C/O. Aucun flou, filtre, Potrace ou Jimp ; signature EB Garamond et coquillage inchangés. Le SVG natif du nom représente d’abord 10 849 octets, contre 32 375 pour le tracé du JPEG.

La mesure Lighthouse locale de cette version avant compactage restait à 89. Le générateur utilise désormais SVGO 4.1.0, auparavant transitif et ajouté comme dépendance de développement directe, uniquement avec `convertPathData` et `floatPrecision: 2`. Aucun appel de cet export n’est ajouté au build ou au démarrage. Le SVG clair passe à **5 666 octets** et le sombre à **5 664 octets** ; les rendus avant/après sont strictement identiques pixel par pixel aux largeurs 208 et 1 040. La seconde mesure locale varie à 83 avec un coût CPU accru sur l’ensemble du chargement ; elle ne constitue pas une mesure réussie. La CI isolée finale 41528238307 mesure 93/100, accessibilité 100, LCP 2,94 s, TBT 0 et CLS 0, sans relance ni seuil abaissé.

La vérification locale de cette version passe huit vues à 360/390/768/1440 px avec et sans JavaScript, en mouvement réduit, ainsi que quatre audits Axe sans violation. Typecheck : 0 erreur, 0 avertissement et 18 hints existants ; lint, build et `brand-verify` réussis. Preuves : `artifacts/revision-brand-20261102/clean-header/`. Le commit ed90d0e est déployé sur Railway (6e7507cd-2ddc-4252-84ae-3a4dbda355c0). La recette publique et la CI complète 41528238307 passent ; preuves distinctes dans `artifacts/revision-brand-20261102/clean-railway/`. Aucun contenu CMS supplémentaire n’est modifié par cette reprise et aucune approbation graphique de Paul, Sara ou Agnès n’est déduite des contrôles techniques.
## Connexion nominative du 9 novembre 2026

La politique de connexion par mot de passe vise trois comptes de production déjà existants. Une transition opérateur explicite retire leurs enrôlements et défis TOTP et révoque leurs anciennes sessions, sans modifier leur mot de passe, leur rôle, leurs liens de vérification d’adresse ou les autres utilisateurs. Une répétition de l’opération conserve les sessions ordinaires ouvertes depuis la transition. Les tests d’intégration vérifient aussi le parcours d’un autre éditeur soumis au TOTP.
