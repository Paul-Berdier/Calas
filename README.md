# Calas Conseil

Site éditorial Astro SSR avec administration propriétaire sous `/admin`, PostgreSQL/Drizzle, Better Auth, Tiptap, médias S3 privés et OCR local. Le site public reprend le cahier des charges du 31 octobre 2026 et les illustrations fournies par Sara. Sanity a été remplacé ; aucun compte Sanity n’est nécessaire.

Le site et l’administration sont hébergés dans le projet Railway **Calas**, avec PostgreSQL et un stockage privé. L’adresse canonique de production est [www.calas-conseil.fr](https://www.calas-conseil.fr/). Le formulaire adresse les demandes à la boîte OVH partagée `contact@calas-conseil.fr`. Voir [l’exploitation de la messagerie](docs/COURRIEL.md) et [les déploiements](docs/DEPLOYMENT.md).

## Reprendre le site existant

Le dépôt contient les sources du site et de l’administration, les migrations SQL, le logo, les ressources statiques, les tests et les services de sauvegarde et de surveillance. Pour travailler en local avec les contenus initiaux de recette, suivre « Démarrage local » ci-dessous.

Pour retrouver les textes publiés, les brouillons, les portraits, les PDF et les comptes du cabinet, restaurer la dernière archive privée de PostgreSQL et des médias dans une base et un bucket vides. L’opérateur récupère les secrets par un canal privé. Le guide indique où trouver l’archive et sa clé depuis un nouveau poste. [Récupérer et restaurer les données](docs/BACKUP.md#reprendre-une-archive-depuis-un-autre-poste) · [Transférer le site vers OVH](docs/DEPLOYMENT.md#passage-de-railway-au-vps-ovh)

## Démarrage local

Prérequis : Node **24.19.0**, pnpm **11.25.0**, Docker Desktop démarré. Depuis la racine :

```powershell
pnpm install --frozen-lockfile
pnpm cms:prepare
docker compose up -d --wait
pnpm db:migrate --apply
node scripts/media-storage-setup.mjs --local
pnpm content:seed --dry-run
pnpm content:seed --apply --publish-initial
```

`cms:prepare` complète les fichiers `.env` ignorés sans remplacer les valeurs existantes et génère des secrets aléatoires. Aucun compte n’est créé. Le seed ci-dessus publie explicitement les contenus initiaux **dans la recette locale seulement** ; il ne modifie jamais les documents déjà présents. Sans `--publish-initial`, il crée des brouillons.

Le premier démarrage compile le stockage MinIO depuis une source officielle épinglée ; prévoir plusieurs minutes et un accès Internet. Cette image est réservée à la recette locale/CI : voir [son origine et ses limites](docs/DEPLOYMENT.md#stockage-s3-de-recette). Les volumes existants sont conservés.

Dans `apps/web/.env`, choisir `CONTENT_MODE=database`, `SITE_ENV=development`, et garder `SITE_URL` et `BETTER_AUTH_URL` identiques, normalement `http://localhost:4321`. Puis :

```powershell
pnpm cms:check --services
pnpm dev
```

Ouvrir [le site](http://localhost:4321/) et [l’administration](http://localhost:4321/admin/). Ne pas alterner `localhost` et `127.0.0.1` pour la connexion : une session est liée à son origine.

Le mode `CONTENT_MODE=demo` reste disponible pour une revue du frontend sans services. Il est explicite, interdit en production et ne sert jamais de repli silencieux en cas de panne PostgreSQL.

## Premier administrateur

Suivre [la procédure CMS](docs/CMS.md). La commande `pnpm auth:bootstrap` lit `INIT_ADMIN_EMAIL`, `INIT_ADMIN_NAME` et `INIT_ADMIN_PASSWORD` dans l’environnement privé du processus, refuse si un compte existe déjà, puis exige vérification de l’adresse et activation TOTP. Aucun mot de passe par défaut et aucune inscription publique.

En production, Sara, Agnès et Paul utilisent leur e-mail vérifié et leur mot de passe pour entrer dans l’administration. Cette politique concerne uniquement leurs trois comptes nominatifs. Les nouveaux comptes utilisent le TOTP par défaut. La dérogation historique de recette reste distincte et limitée à un compte réservé en `staging`. Voir [la procédure d’accès](docs/CMS.md#sessions-et-récupération).

Les courriels de développement arrivent dans [Mailpit local](http://localhost:18025/). Les autres collaborateurs sont invités depuis l’administration. Le [guide de Sara illustré](docs/GUIDE-SARA.md) présente la connexion, les pages, les images, l’import PDF, les brouillons, la publication et l’historique.

Les écrans **Prospection** et **Connexions IA** ajoutent les contacts professionnels, les campagnes et l’accès délégué aux assistants. La simulation reste le mode par défaut d’une nouvelle installation ; la production existante utilise le SMTP OVH après raccordement explicite. Son [guide d’exploitation](docs/PROSPECTION.md) décrit les imports Excel/CSV/TXT, la file persistante, les statistiques agrégées et son traitement intégré au service web. Le [guide MCP](docs/MCP.md) explique le raccordement distant avec OAuth pour ChatGPT, Claude et Codex, ainsi que le connecteur local, avec les droits du compte connecté. Les tests de protocole ne prouvent pas un raccordement aux comptes personnels des clients IA.

### Évolutions de l’administration du 12 novembre — en production

La version déployée ajoute l’historique des envois paginé et recherchable, l’état du site et des sauvegardes, l’aperçu du texte final des courriels, les dates et comparaisons statistiques, les modèles réutilisables et la programmation des envois. La migration additive `0007_outreach_management.sql` est appliquée ; l’état des sauvegardes lit les marqueurs privés de supervision. La recette distante passe sur mobile et ordinateur, sans courriel de prospection. [État de validation](docs/VALIDATION.md) · [Procédure de migration](docs/MIGRATION.md). Aucun nouveau service ni abonnement n’est ajouté.

### Conférences interactives — en production depuis le 2 décembre

La rubrique **Conférences** prépare des questionnaires et crée des sessions réelles ou de répétition. Les participants rejoignent `/participer/` par code ou QR sans compte ; l’équipe pilote les questions et projette une fenêtre privée de résultats. Les présentations peuvent désormais être créées dans Calas ou importées en PDF, avec des questions intercalées et des notes privées. Les résultats et une explication facultative sont révélés aussi sur les téléphones. Voir VALIDATION.md pour l’état vérifié de cette évolution. Le modèle « Stress et émotions au travail » reprend les cinq questions fournies, sur choix explicite de l’éditrice. Aucune conférence ni session n’est créée pendant l’installation. Voir [le guide des conférences](docs/CONFERENCES.md).

L’onglet **Comparer les sessions** rapproche deux à quatre interventions sur leurs questions identiques, avec effectifs, pourcentages, écarts et export CSV. Les répétitions restent séparées et les petits effectifs protégés. Le connecteur IA peut lire les bilans et, avec la permission explicite `conferences`, préparer les questionnaires et piloter les votes. La migration `0009` autorise ce nouveau droit sans élargir les accès existants ; les personnes doivent reconnecter l’assistant pour le lui accorder. [Validation de cette évolution](docs/VALIDATION.md).

Le déploiement des présentations du 2 décembre, `c3b90d7a8df66f1fd2f1f582af4136cf7dbbaa0f`, a été vérifié avec les onze migrations jusqu’à `0010` et le job de sauvegarde actualisé. Quatre groupes de recette authentifiée et dix contrôles publics ont réussi. Aucun e-mail, campagne ou contenu éditorial existant n’a été modifié, aucun service ni abonnement ajouté. [Migration et exploitation](docs/MIGRATION.md) · [Preuves et limites](docs/VALIDATION.md).

### Support PowerPoint et partage Zoom/Teams — en ligne le 4 décembre

Le PowerPoint **Stress et émotions au travail** fourni par Paul est converti en un support préparé de 30 écrans : 24 pages PDF privées conservant leur graphisme, une page de participation au code dynamique et cinq questions interactives modifiables. Les notes extraites restent dans la régie. Les objets des pages PDF ne sont pas éditables dans Calas et les animations PowerPoint ne sont pas conservées ; modifier la source puis réimporter son PDF pour changer ces pages.

La régie rapproche les commandes et le compteur de la question courante des boutons Précédent/Suivant. La présentation s’ouvre dans une fenêtre dédiée à partager dans Zoom ou Teams, avec un lien de secours si le navigateur bloque l’ouverture ; la régie et ses notes restent privées. **Support importé en privé et vérifié en production : 30 écrans et cinq questions fonctionnelles.** Les contrôles locaux disponibles et leur portée figurent dans [VALIDATION.md](docs/VALIDATION.md) ; le [guide des conférences](docs/CONFERENCES.md#partager-dans-zoom-ou-teams) décrit les étapes de partage.

Une évolution en vérification locale ajoute le pilotage directement dans la fenêtre partagée : navigation au clavier ou avec les boutons, ouverture/fermeture du vote et révélation/masquage des résultats, y compris en plein écran. Les notes restent réservées à la régie. Dans l’éditeur, ajouter une question crée aussi sa diapositive lorsque le support en contient déjà ; les anciennes questions non placées sont signalées avant création d’une session et peuvent rester en réserve. **Le déploiement de ces nouveaux contrôles n’est pas encore attesté.** Leur état est distinct du support déjà en ligne et figure dans [VALIDATION.md](docs/VALIDATION.md).

## Commandes principales

Le sélecteur **Campagne analysée** permet de consulter les résultats de chaque lien séparément, avec recherche et pagination. Le graphique, les pages, la file et l’export suivent la sélection ; **Toutes les campagnes** restaure la vue d’ensemble.

Le **Tableau de bord** réunit le suivi éditorial et les résultats de prospection sur 7, 30 ou 90 jours, ou sur des dates UTC personnalisées (366 jours maximum). La comparaison porte sur la période précédente de même durée ou sur une autre campagne durant les mêmes dates. Un export CSV reprend les deux périmètres quand une comparaison est affichée. Les consultations ne mesurent ni des personnes distinctes, ni toute l’audience du site ; une acceptation SMTP ne prouve pas une réception en boîte principale. [Comprendre les indicateurs](docs/PROSPECTION.md#tableau-de-bord).

| Commande | Effet |
| --- | --- |
| `pnpm dev` | Astro local et préparation des fichiers OCR locaux |
| `pnpm build` / `pnpm start` | Compilation / serveur Node standalone |
| `pnpm typecheck` / `pnpm lint` | Contrôles Astro, TypeScript et ESLint |
| `pnpm test:cms-local` | Configuration, contenu initial, preview, rendu riche, médias/PDF |
| `pnpm test:domain` | Modèles métier et validation des médias |
| `pnpm test:integration` | PostgreSQL, médias S3, contact partagé et sauvegarde selon les variables de recette |
| `pnpm test:dashboard` | Agrégats SQL, dates, comparaisons, export et interface du tableau de bord |
| `pnpm test:outreach-management` | Courriels HTML/texte et SMTP local, historique, modèles, aperçu, programmation et contrats MCP ; `RUN_OUTREACH_INTEGRATION=1` pour les scénarios PostgreSQL isolés |
| `pnpm test:operations` | États techniques, fraîcheur des sauvegardes, accès et absence de fuite de secrets |
| `pnpm check:operations-ui` | États techniques dans le navigateur : erreurs, nouvelle tentative, dates Paris et accessibilité mobile/ordinateur |
| `pnpm test:conferences` | Questions, votes concurrents, accès, résultats et rétention ; `RUN_CONFERENCE_INTEGRATION=1` pour PostgreSQL isolé |
| `pnpm check:conferences-ui` | Participation mobile, régie et projection privée : parcours et accessibilité |
| `pnpm test` | Parcours publics Chromium/Firefox, accessibilité et budgets |
| `pnpm db:generate` / `pnpm db:migrate --apply` | Générer / appliquer explicitement les migrations |
| `pnpm cms:prepare` / `pnpm cms:check --services` | Configuration locale / vérification sans afficher les secrets |
| `pnpm content:seed --dry-run` | Inventaire des contenus initiaux, aucune écriture |
| `pnpm content:export` / `pnpm content:import … --confirm-empty` | Sauvegarde chiffrée complète / restauration isolée |

La compilation, le démarrage et le déploiement ne lancent ni migration, ni seed, ni publication. Les tests PostgreSQL de prospection et du tableau de bord exigent `RUN_OUTREACH_INTEGRATION=1` et les services locaux ; sans ce drapeau, leurs cas d’intégration sont sautés. La CI l’active. `node scripts/outreach-ui-check.mjs` complète les tests de gestion par une recette navigateur sur données fictives, sans SMTP. Les ports 4322/4324/4325 servent aux tests publics ; 4336 à la recette authentifiée. Ne pas reconstruire `dist` pendant qu’un test utilise ses chunks.

## Architecture et exploitation

Le public utilise uniquement les versions publiées. Les brouillons nécessitent une session autorisée selon la politique du compte et ne sont pas mis en cache. Publier est une opération distincte d’enregistrer ; restaurer ajoute une version sans réécrire l’historique. L’administration et le moteur PDF/OCR ne sont pas chargés sur les pages publiques.

Les images et PDF restent dans un bucket privé, servis par une route qui contrôle les droits. Un PDF devient téléchargeable seulement après publication et autorisation explicite. L’OCR français/anglais s’exécute dans le navigateur ; aucun fichier n’est téléversé avant confirmation de création.

Le contact conserve validation, contrôle d’origine, honeypot, simulation et SMTP. En mode base de données, limitation et idempotence sont partagées via PostgreSQL ; les messages ne sont pas journalisés. Un SMTP externe exige configuration et autorisation. Les services locaux sont liés à `127.0.0.1`.

- [Architecture et sécurité](docs/ARCHITECTURE.md)
- [CMS et accès](docs/CMS.md)
- [Médias et PDF](docs/MEDIA.md)
- [Sauvegarde quotidienne hébergée, alertes par e-mail et restauration](docs/BACKUP.md#sauvegarde-hébergée-et-alertes)
- [Déploiement Railway et transfert vers OVH](docs/DEPLOYMENT.md)
- [Guide de Sara](docs/GUIDE-SARA.md)
- [Migration et référence conservée](docs/MIGRATION.md)
- [Recette et limites](docs/RECETTE.md)
- [Validation éditoriale](docs/VALIDATION.md)
- [Évolutions du 1er novembre et éléments restant à fournir](docs/EVOLUTIONS-20261101.md)
- [Boîte de contact et alertes du formulaire](docs/COURRIEL.md)
- [Sources métier](docs/SOURCES.md), [logo](docs/LOGO.md), [prestation et maintenance](docs/PROPOSITION.md)

Les résultats historiques et les résultats de cette migration sont distingués dans la recette. Un succès local ne vaut ni validation éditoriale ni test de l’infrastructure de production.
