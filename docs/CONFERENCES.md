# Conférences : présentations, questions et votes

## Périmètre

La demande complémentaire de Paul du 2 décembre 2026 ajoute les diapositives aux questions et votes. L’administration prépare, importe et modifie les présentations ; la projection reste privée. Les téléphones affichent la question active, puis ses résultats et une explication facultative après révélation. La visioconférence reste dans l’outil choisi par les intervenantes ; aucun enregistrement vidéo, replay ou diagnostic individuel n’est ajouté.

Les comptes actuels de Sara, Agnès et Paul utilisent leurs droits existants. La rubrique Conférences est partagée entre les éditeurs et administrateurs ; le public ne peut accéder ni aux modèles, ni aux archives, ni à la régie. Une page de projection privée peut être partagée à l’écran, sans partager l’administration entière.

## Support fourni le 4 décembre 2026

**État : déployé et vérifié en production le 4 décembre 2026.** Code `31e1ac9`, déploiement `2f8742e5-b967-4315-af50-cb68fa277e7b`. Le support privé de 30 écrans est disponible dans Conférences. Recette des cinq questions réussie ; détails et limites dans VALIDATION.md.

Le fichier fourni **Stress et émotions au travail.pptx** contient 26 pages. Le plan du support **Stress au travail : du signal à l’action — support interactif** comprend 30 écrans : 24 pages du PDF privé issu du PowerPoint, une page de participation dynamique et cinq questions modifiables dans Calas. La page source 3, consacrée à Wooclap, est remplacée par la participation Calas ; les quatre premières questions s’insèrent après les pages source 6, 8, 11 et 22 ; la cinquième remplace la page source 23. Le PDF source complet est conservé dans le stockage privé, sans téléchargement public.

Les notes des 26 pages sont extraites du PowerPoint et intégrées dans la régie. Les consignes d’accès sont adaptées au code Calas de chaque session. Les notes ne sont ni imprimées dans les images projetées ni envoyées aux téléphones. Ce support importé est distinct du modèle de démarrage à huit diapositives décrit plus bas ; aucune installation ne l’importe automatiquement.

Les pages PDF préservent les graphiques et la mise en page, mais ne permettent pas de modifier chaque texte, forme ou objet dans Calas et ne conservent pas les animations PowerPoint. Pour changer ces pages, modifier le PowerPoint puis réimporter son PDF. Les cinq questions, leurs choix, leurs explications facultatives et les notes de régie restent éditables dans le modèle Calas. Créer ensuite une nouvelle session pour utiliser les modifications : les sessions déjà créées gardent leur copie d’origine.

Le pilotage direct en plein écran et l’ajout automatique des diapositives de question sont déployés sous `143c2a0` le 4 décembre 2026. Une nouvelle répétition a vérifié les 30 écrans en vrai plein écran et les cinq questions depuis cette fenêtre, avec deux participants fictifs ; voir [VALIDATION.md](VALIDATION.md). Recharger une fenêtre de présentation déjà ouverte pour recevoir ces commandes.

## Préparer puis animer

1. Dans **Conférences**, choisir **Stress au travail : du signal à l’action — support interactif** pour utiliser le PowerPoint fourni avec ses 30 écrans. On peut aussi créer une présentation ou utiliser le modèle générique de démarrage **Stress et émotions au travail**. Relire le titre, les questions et les choix. « Aucun » et « Nulle part » excluent les autres choix lorsque la case d’exclusivité est cochée. Ajouter éventuellement une explication à révéler après chaque question.
2. Enregistrer. Les modèles se modifient, se dupliquent et s’archivent ; archiver un modèle conserve ses sessions.
3. Créer une **répétition** pour tester avec les téléphones. Son lien expire après 24 h et ses résultats sont distincts. Aucune réponse fictive n’est créée automatiquement.
4. Pour l’intervention, créer une **session réelle**, avec un titre visible par les participants. Le lien expire après sept jours à compter de la création ; le préparer durant la semaine de la conférence. Chaque session fige une copie des questions, diapositives, notes et explications : modifier le modèle ne change pas une session déjà créée.
5. Ouvrir la fenêtre de présentation, puis afficher son QR code ou son code à douze caractères. Les participants peuvent aussi ouvrir `/participer/` et saisir le code. Leur bouton « Participer » initialise un cookie technique temporaire ; aucun compte, nom ou e-mail n’est demandé. Si le navigateur bloque la fenêtre, utiliser le lien de secours proposé pour ouvrir la présentation dans un onglet.
6. Naviguer et ouvrir le vote depuis la fenêtre de présentation ou depuis la régie. Dans la régie, le panneau **Question en cours**, juste sous Précédent/Suivant et avant l’aperçu, réunit l’état, le compteur de réponses et les boutons pour ouvrir, fermer, révéler ou masquer. Les téléphones se mettent à jour toutes les 2,5 secondes environ, sous réserve de la connexion. **Révéler les résultats** ferme automatiquement le vote et affiche les résultats ainsi que l’explication facultative sur la projection et les téléphones. Une question révélée ne peut plus être rouverte dans cette session. Masquer les résultats ou changer de diapositive les retire des téléphones. Revenir à une question conserve ses réponses. En cas de perte de connexion, les commandes sont désactivées et le compteur est indisponible jusqu’à réception d’un état frais.
7. Terminer la session après l’intervention. Cette action est confirmée et définitive ; pour une nouvelle intervention, créer une nouvelle session. Les bilans restent consultables et exportables en CSV.

Partager uniquement la **fenêtre de présentation** dans l’outil de visioconférence. Les notes restent dans la régie et n’apparaissent ni sur cette fenêtre ni sur les téléphones. Les résultats occupent les diapositives de question ; ils ne sont pas incrustés dans un PDF importé.

### Partager dans Zoom ou Teams

1. Garder la régie ouverte dans sa fenêtre privée. Le bouton de présentation demande une nouvelle fenêtre de 1 280 × 720, que le navigateur peut adapter à l’écran disponible.
2. Dans Zoom ou Teams, lancer le partage d’écran et sélectionner **uniquement la fenêtre de présentation Calas**. Vérifier l’aperçu du partage pour ne montrer ni la régie ni ses notes. Le site ne lance pas lui-même la réunion ou le partage.
3. Afficher la page de participation et copier le lien de cette session dans la discussion de la réunion : les personnes sur ordinateur peuvent ainsi voter depuis le même appareil, et les autres scanner le QR avec leur téléphone.
4. Utiliser **Plein écran** si souhaité. Les boutons **Précédent** et **Suivant** de cette fenêtre changent directement les diapositives. Sur une question, ouvrir/fermer le vote puis révéler/masquer les résultats depuis cette même fenêtre ; revenir à la régie reste possible. Si la présentation commence par une question, **Ouvrir le vote** est disponible dès l’arrivée ; la révélation devient disponible une fois la question activée.
5. Pour masquer les boutons visibles pendant le partage, utiliser **Masquer les commandes**. Le petit bouton **Commandes** permet de les retrouver. Les touches **Flèche droite**, **Page suivante** et **Espace** avancent ; **Flèche gauche** et **Page précédente** reculent, même lorsque les commandes sont masquées. Après un clic sur une commande de présentation, le clavier reste utilisable. Les raccourcis n’agissent pas quand le focus est dans un champ, un lien, un bouton ou un texte éditable ; cliquer sur la présentation si nécessaire. **Quitter le plein écran** ou **Échap** quitte le plein écran.
6. Le panneau QR temporaire se ferme à chaque changement de diapositive, depuis la projection ou la régie. Les commandes se bloquent pendant une action, lors d’une coupure ou lorsque l’état est trop ancien, ainsi qu’après fin/expiration. Une erreur réaffiche les commandes et relit l’état sans répéter automatiquement le vote ou la navigation demandée. Les notes et le bouton définitif **Terminer la session** restent dans la régie privée.
7. Avant l’intervention, faire une répétition avec au moins un téléphone et vérifier ce que voit une personne connectée à la réunion. Aucun résultat de test n’est ajouté aux sessions réelles.

## Créer, importer et modifier les diapositives

Dans l’éditeur, ajouter des diapositives de titre, texte, image ou question. Réordonner les éléments avec leurs commandes, dupliquer un modèle avant de le décliner, et enregistrer avant de créer une session. Un support peut contenir jusqu’à 80 diapositives et 30 questions. Un questionnaire sans diapositives conserve son pilotage habituel.

Quand une présentation contient déjà des diapositives, **Ajouter une question** ajoute aussi sa diapositive à la fin ; la déplacer ensuite à l’endroit souhaité. Le bouton **Créer une nouvelle question avec sa diapositive** produit le même ensemble. Dans un ancien questionnaire sans diapositives, **Ajouter une question** conserve ce fonctionnement sans créer de présentation.

Les questions existantes sans diapositive liée restent conservées comme réserve. Un avertissement les liste dans l’éditeur et avant de créer une session : elles ne seront pas posées dans cette présentation. Depuis la fenêtre de création de session, **Placer les questions dans la présentation** ouvre l’éditeur ; utiliser ensuite **Insérer la question** pour chacune, enregistrer puis créer la session. Cette réserve n’interdit pas de créer une session volontairement limitée aux questions déjà placées. À 80 diapositives, retirer une diapositive avant d’ajouter une nouvelle question avec sa page.

Le choix **Préparer « Stress et émotions »** propose huit diapositives modifiables : accueil, consignes de participation, les cinq questions fournies et clôture. Ce support de départ ne contient pas les diapositives pédagogiques de Sara ni des explications ajoutées automatiquement. Compléter ou importer le support avant l’intervention, puis placer chaque question à son emplacement. Les codes et liens de participation proviennent de la session créée ; aucun ancien code Wooclap n’est figé dans le modèle. Ce choix n’enregistre rien tant que l’éditrice ne confirme pas l’enregistrement ; il ne modifie aucun modèle ou session existant.

Le bouton **Participation** ajoute une diapositive avec titre et consignes modifiables. Son QR code, son lien et son code sont calculés pour la session en cours : une duplication ou une nouvelle intervention ne réutilise pas le code d’un autre événement. Aucun code à saisir manuellement dans le modèle. Elle peut remplacer la page d’accès à un ancien outil de vote dans un support importé.

Pour Google Slides ou PowerPoint, exporter le document en **PDF**, puis l’importer dans Calas : 20 Mo et 40 pages maximum par fichier. L’aperçu permet de sélectionner les pages à insérer, puis d’intercaler les questions à leur emplacement. Le PDF garde sa mise en page ; ses mots et objets ne deviennent pas éditables dans Calas. Modifier le document original puis importer sa nouvelle version, ou recréer une page avec les blocs titre/texte natifs pour en modifier le contenu directement. Les animations PowerPoint/Google Slides ne sont pas conservées dans le PDF. Les images importées sont limitées à 12 Mo et validées côté serveur.

Les fichiers sont privés, partagés entre les éditrices et administrateurs. Les sessions conservent leurs fichiers d’origine, même après une modification du modèle ; les supports référencés ne peuvent pas être supprimés. Aucun lien Google externe n’est chargé sur le téléphone des participants. Une coupure réseau masque les résultats jusqu’à réception d’un état frais ; la présentation et les votes exigent une connexion au site.

## Nommer, retrouver et supprimer les tests

Déployé et vérifié sous `5851ae3` le 4 décembre 2026. Les neuf anciennes répétitions désignées par Paul ont été supprimées ; les autres sessions et leurs statistiques sont conservées.

À chaque création, renseigner un **Nom de la session**, par exemple « Entreprise X — 12 décembre ». Le titre du support reste affiché séparément ; le nom de session n’est plus rempli automatiquement. Ce nom est visible sur les téléphones et la projection, donc ne pas y placer une note confidentielle. Deux noms identiques restent possibles ; date et code distinguent leurs sessions.

Dans **Sessions et bilans**, rechercher par nom et filtrer **Sessions réelles** ou **Répétitions de test**. **Renommer** change le nom sans modifier le lien, les questions ou les réponses. Les liens expirés sont signalés ; les filtres restent sélectionnés au retour du bilan.

Pour retirer les tests inutiles, utiliser **Supprimer ce test**, ou cocher les répétitions puis **Supprimer les tests sélectionnés**. La sélection porte uniquement sur la page affichée. La confirmation liste les noms, codes et dates ; la suppression efface définitivement leurs réponses et bilans, mais conserve les conférences préparées et les PDF. Seules les répétitions terminées ou expirées peuvent être supprimées. Les sessions réelles sont protégées côté serveur. Si un élément a changé depuis la sélection, aucun élément du lot n’est supprimé : relire la liste avant de confirmer à nouveau.

Pour refaire un test, créer une nouvelle répétition depuis la conférence préparée avec un nouveau nom. Une session terminée n’est jamais remise à zéro ni rouverte.

## Comparer plusieurs sessions

Dans **Conférences → Comparer les sessions**, choisir le mode réel ou répétition, rechercher les sessions puis en sélectionner deux à quatre. La première sert de référence. Lancer explicitement la comparaison pour obtenir un instantané daté ; changer la sélection ne modifie pas les chiffres déjà affichés avant une nouvelle comparaison.

Le tableau rapproche uniquement les questions dont le texte, le type, les choix ordonnés et les exclusivités sont identiques, après normalisation Unicode et retrait des espaces aux extrémités. Les UUID peuvent différer, notamment après duplication d’un modèle. Une question présente plusieurs fois dans une session reste ambiguë et est exclue ; les questions absentes ou modifiées sont signalées, jamais assimilées automatiquement par une IA.

Chaque colonne indique les réponses enregistrées, les effectifs et pourcentages par choix. L’écart par rapport à la première session s’exprime en **points de pourcentage**, pas en variation relative ni en score de santé. Les choix multiples peuvent dépasser 100 % au total. Les petites répartitions restent masquées et aucun cumul ne permet de les reconstituer. Les répétitions ne peuvent pas être mélangées aux sessions réelles. Un bilan ne mesure ni les mêmes personnes d’une session à l’autre ni un effet causal de l’intervention.

L’export CSV du tableau reprend exactement l’instantané affiché, y compris ses dates, exclusions et valeurs protégées. Les résultats archivés après nettoyage des empreintes restent comparables. L’API d’export direct produit, elle, un nouvel instantané au moment de son appel.

## Utiliser un assistant IA

Les connexions MCP locales et distantes peuvent lire les questionnaires, sessions et bilans collectifs avec le droit `read`. La permission distincte **Préparer les conférences et piloter leurs sessions** (`conferences`) permet de créer ou modifier un questionnaire, créer une session, naviguer entre les diapositives et ouvrir, fermer, révéler, masquer ou terminer un vote. Les créations de sessions, le pilotage et l’archivage nécessitent une demande explicite ; les versions protègent des modifications concurrentes.

Un ancien accès IA ne reçoit pas automatiquement cette permission : le reconnecter et l’accorder dans **Connexions IA**. L’assistant n’accède à aucune réponse individuelle ou empreinte, et ne peut pas voter pour un participant. Les mêmes seuils et règles de comparaison que dans l’administration s’appliquent. Voir [le guide MCP](MCP.md).

## Mesures et confidentialité

Les nombres correspondent à des réponses enregistrées par question. Un identifiant de navigateur limite les doublons, mais ne garantit pas une personne physique distincte : changer de navigateur, effacer le cookie ou partager un appareil modifie cette correspondance. Aucun taux de présence ni nombre de salariés uniques n’est déduit.

Pour les questions à choix multiples, chaque pourcentage utilise le nombre de réponses à la question ; leur somme peut dépasser 100 %. Les valeurs ne sont pas des scores de santé ou un diagnostic RPS.

En session réelle, les répartitions sont masquées sous cinq réponses dans les API administratives, la projection et le CSV. Le total de réponses reste affiché. Une répétition permet de voir les répartitions dès une réponse. Ce seuil est une précaution, pas une garantie d’anonymat : le contexte d’une petite équipe, des catégories rares ou des observations successives peuvent permettre des déductions. L’équipe doit relire le bilan avant de le remettre à une direction ou un CSE et ne pas créer de questions identifiantes.

L’API mobile ne retourne que le titre, l’état, la question active et la propre réponse du navigateur. Après participation et révélation, elle ajoute uniquement les résultats agrégés protégés et l’explication de la question active. Elle ne retourne ni réponses d’autres personnes, ni questions futures, ni diapositives ou notes privées. Les réponses sont associées à des empreintes HMAC distinctes par session **et par question**, sans nom, e-mail, adresse IP ni horodatage individuel dans la table des réponses. Les compteurs de sécurité sont séparés, hachés et conservés temporairement. Aucun lien avec les contacts de prospection. Seuls les bilans collectifs peuvent être transmis à un assistant IA sur demande de l’équipe, via son accès autorisé ; les réponses individuelles et empreintes ne sont jamais exposées par le connecteur.

La maintenance conserve uniquement les agrégats et supprime les réponses et leurs empreintes trente jours après l’expiration du lien (au passage horaire suivant). Les petites répartitions masquées restent masquées dans les archives. Les copies de sauvegarde suivent leur propre rétention documentée dans BACKUP.md ; une restauration ancienne doit réexécuter la maintenance avant ouverture du service. Les pages sont sans cache, sans référencement et sans transmission du code par Referer.

## Installation et exploitation

La migration additive `0010_conference_presentations.sql` ajoute les diapositives, la mémoire des révélations et les fichiers privés avec leurs références aux modèles et sessions. Appliquer cette migration explicitement après sauvegarde, puis attribuer les droits applicatifs précis indiqués dans [MIGRATION.md](MIGRATION.md). Le rôle de sauvegarde exige `SELECT` sur `conference_assets`, `conference_template_assets` et `conference_session_assets`, ainsi que `MAINTAIN` sur `conference_assets` pour son verrou de table `SHARE`. Vérifier aussi ce droit sur `media` et `media_deletions`, et ajouter uniquement ce qui manque : `GRANT MAINTAIN ON conference_assets, media, media_deletions TO calas_cloud_backup;` (et aux autres rôles de sauvegarde confirmés). Aucun droit de modification des nouvelles données n’est nécessaire à la sauvegarde. Recompiler le job de sauvegarde : il vérifie la présence et les empreintes des fichiers. Les sessions existantes gardent leurs questions ; les résultats encore visibles au moment de la migration sont enregistrés comme révélés et leur vote est fermé. L’ancien schéma ne permet pas de reconstituer des révélations précédemment masquées.

Appliquer explicitement la migration additive `0008_conference_voting.sql` après sauvegarde. Accorder les droits de données sur `conference_templates`, `conference_sessions` et `conference_responses` au rôle applicatif ; le rôle de sauvegarde a besoin de SELECT. Aucune séquence ajoutée, aucune table existante modifiée. Les dumps PostgreSQL complets incluent ces tables.

Configurer `CONFERENCE_RETENTION_ENABLED=true` sur le service web après migration. Le lanceur standalone démarre une maintenance différée d’une minute puis horaire avec un pool séparé limité à une connexion ; il n’applique jamais de migration et ne crée aucun contenu. Sans ce drapeau, aucune purge n’est exécutée. Le job ne nécessite pas de nouveau service ni d’abonnement. Contrôler ses erreurs génériques dans les logs ; aucune réponse ni clé n’y est affichée.

Les mutations sont contrôlées côté serveur : session/rôle pour la régie, origine et taille de corps, limites de cadence, code de session aléatoire et cookie HttpOnly pour les votes. Le verrou de session et la contrainte SQL empêchent les doubles enregistrements et assurent un ordre cohérent entre vote et fermeture. Une version obsolète du pilotage donne un conflit plutôt qu’un écrasement silencieux. Le site et PostgreSQL restent requis pendant l’intervention ; aucune promesse de mode hors ligne.

La première version utilise une actualisation HTTP bornée, sans infrastructure temps réel supplémentaire. La reprise après une coupure garde les réponses confirmées dans PostgreSQL. Un second envoi identique renvoie l’accusé déjà enregistré ; une tentative de changer sa réponse est refusée. La capacité réelle doit être vérifiée pour le volume de l’événement ; cent écritures concurrentes en recette ne constituent pas une garantie de mille participants en production.

## Source du modèle

Les cinq questions proviennent du document partagé par Paul : [Les 5 questions Wooclap – Conférence stress et émotions](https://docs.google.com/document/d/1rscsZg-mHpUIQJSqxd0VH2_YtIWy1VT6L2fDMfSwc0k/edit), consulté le 2 décembre 2026. Deux questions à choix multiples, trois à choix unique. Le code d’événement Wooclap n’est pas repris : chaque session Calas possède son propre code. L’export automatique du Google Slides fourni le 2 décembre n’avait pas abouti. Le PowerPoint transmis le 4 décembre fournit désormais les 26 pages et leurs notes pour le support préparé ci-dessus ; son import est une opération explicite, jamais une étape du démarrage ou de l’installation.

## Contrôles

- `pnpm test:conferences` : validation, dédoublonnage, résultats, versions et maintenance. `RUN_CONFERENCE_INTEGRATION=1` active la base PostgreSQL isolée, la concurrence et les tests de rétention.
- `pnpm check:conferences-ui` : vrais composants avec réponses synthétiques, accessibilité et parcours sur téléphone/ordinateur.
- `scripts/conference-fullscreen-ui-check.mjs` (inclus ci-dessus) : plein écran natif Chromium, raccourcis et focus, pilotage des votes, synchronisation régie/téléphone, conflits, coupures et reprise après confirmation perdue.
- `scripts/conference-presentations-http-check.ts` : import PDF/image privé, instantané de session, rendu PDF.js réel, révélation et protection des fichiers, avec PostgreSQL isolé et stockage local de recette.
- Après `pnpm build`, `pnpm --filter @calas/web exec tsx ../../scripts/conferences-http-check.ts` : vraie base locale isolée, connexion, cookies, API et navigation du serveur standalone ; aucun courriel externe.

Les preuves effectivement obtenues et l’état de publication sont consignés dans VALIDATION.md. Une recette locale n’atteste pas un déploiement ni une conférence réelle.
