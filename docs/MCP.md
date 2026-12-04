# Connexion IA à l’administration Calas Conseil

## Vérification du 4 décembre 2026

Le service déployé `81c412f` expose les mêmes **48 outils** sur le pont local stdio et le transport distant OAuth, dont neuf outils de conférences. La recette distante vérifie l’authentification, DCR/PKCE et le consentement navigateur, les lectures de contenu et médias PDF, la prospection, l’état technique, les utilisateurs, le support privé de 30 écrans, les sessions et leur comparaison, puis le renouvellement et la révocation. Les accès de recette sont révoqués et la session opérateur est fermée ; aucun contenu ni courriel n’est créé par ces lectures. Preuve : `artifacts/mcp-check/20261204.json`.

La publication MCP exige `pdfDownloadConfirmed: true` dès qu’une page comporte une plaquette autorisée au téléchargement, comme pour le PDF source d’un article. Les tests vérifient que l’absence de cette confirmation ne change ni la version publiée ni l’accès au fichier. L’import et le remplacement des fichiers restent disponibles dans l’administration ; l’IA sélectionne les médias déjà importés.

L’inventaire des trois comptes n’a trouvé aucune connexion IA personnelle active au moment de ce contrôle. Un ancien accès Codex d’Agnès était expiré, sans permission `conferences`. Aucune configuration Calas n’était présente dans les fichiers Codex personnel/projet de ce PC ; aucun fichier de configuration Claude Desktop n’a été trouvé. Cela ne permet pas de déduire les réglages de Claude ou ChatGPT dans leurs interfaces web. Les tests du protocole ne connectent pas ces comptes personnels : ajouter ou reconnecter le serveur distant ci-dessous, puis accorder les permissions souhaitées, dont Conférences. Aucun fichier de configuration personnel n’a été modifié.

## Conférences et bilans

Le catalogue ajoute onze outils de conférences sur les deux transports, soit 50 outils au total. Le renommage et la suppression des tests sont déployés sous `5851ae3` ; neuf tests d’accès/contrat métier couvrent les deux transports avec bases locales isolées. La recette de production de ces actions utilise l’administration, sans revendiquer une nouvelle connexion personnelle dans un client IA. Preuves dans VALIDATION.md :

- `calas_conference_templates` (`read`) : résumés des présentations, recherche et pagination, dix modèles maximum par page.
- `calas_get_conference_template` (`read`) : modèle complet avec questions, diapositives et notes privées.
- `calas_conference_sessions` (`read`) : sessions paginées, filtrables par modèle, recherche et mode réel/répétition.
- `calas_get_conference_session` (`read`) : questions figées, état courant, version, liens et résultats collectifs protégés.
- `calas_compare_conference_sessions` (`read`) : deux à quatre `sessionIds` distincts, dans l’ordre souhaité ; la première session sert de référence. Questions équivalentes uniquement, modes séparés, petits effectifs protégés et écarts en points. L’export CSV reste disponible dans l’administration ; il n’est pas dupliqué dans la réponse MCP.
- `calas_create_conference_template` (`conferences`) : prépare un questionnaire et ses diapositives avec questions, choix et explications facultatives explicites. Les fichiers doivent d’abord être importés dans l’administration ; l’outil utilise leurs UUID privés.
- `calas_update_conference_template` (`conferences`) : modifie la version relue ; la présence de `archived` exige `confirmation: true`.
- `calas_create_conference_session` (`conferences`) : crée une session réelle ou une répétition à partir de la version relue du modèle, avec `confirmation: true`.
- `calas_control_conference_session` (`conferences`) : navigue (`navigate` + `slideId`), ouvre, ferme, révèle, masque ou termine une session, avec sa version relue et `confirmation: true`. `questionId` est requis uniquement pour ouvrir une question.
- `calas_rename_conference_session` (`conferences`) : modifie uniquement le nom avec `id`, `version`, `title` et `confirmation: true`. Le nom est visible aux participants ; lien, support et réponses restent identiques.
- `calas_delete_conference_tests` (`conferences`) : supprime définitivement les répétitions choisies, terminées ou expirées. Exige `items: [{id, version}]` (1 à 100 identifiants distincts) et `confirmation: true` après instruction explicite et identification du périmètre. Refuse intégralement un lot contenant une session réelle, une répétition active ou une version périmée. Efface réponses et bilans des tests, conserve les fichiers et modèles. Après une réponse perdue, relire la liste avant toute nouvelle action.

Les écritures MCP restent plafonnées à 1 Mo ; les très grands supports doivent être édités dans l’administration. Une lecture complète dépassant le plafond de réponse du transport est refusée sans troncature silencieuse. Les anciens clients qui omettent `slides` lors d’une modification conservent les diapositives existantes. Une révélation ferme le vote et interdit sa réouverture ; les sessions restent des instantanés.

Ces outils ne transmettent aucune réponse individuelle ni empreinte technique. Aucun outil ne vote pour le public. La confirmation signifie une instruction explicite de la personne, pas une décision autonome de l’assistant. Une clôture définitive ne peut pas être annulée. Les mêmes contrôles de version, rôle, expiration et confidentialité s’appliquent qu’à l’administration.

La permission **Préparer les conférences et piloter leurs sessions** doit être accordée explicitement au prochain raccordement OAuth ou à la création d’un accès local. Les anciens accès conservent leurs permissions et n’acquièrent pas ce droit. Les lectures restent sous `read`. Le [guide des conférences](CONFERENCES.md) explique l’interprétation et la conservation des statistiques.

## Autres statistiques et outils

Pour les statistiques, appeler `calas_outreach_analytics` avec `days: 7`, `30` (défaut) ou `90`. Cet outil en lecture seule partage les agrégats complets du tableau de bord, les séries quotidiennes et les dix premières campagnes/pages ; les simulations sont séparées du SMTP réel. Les jours sont UTC et les consultations ne sont pas des personnes distinctes. `calas_dashboard` conserve le suivi éditorial. Les deux outils exigent le droit `read` et les gardes du compte connecté, sur les deux transports.

Pour distinguer les campagnes, `calas_outreach_campaigns` fournit le sélecteur complet avec recherche `q`, pagination `offset` et `limit` (20 par défaut, 50 maximum), indépendamment de la période statistique. Passer ensuite `campaignId` à `calas_outreach_analytics` pour ne lire que cette campagne. Sa fiche contient le lien public partagé et le nombre de destinataires encore conservés ; les réponses manuelles, contacts et exclusions non attribuables sont `null`, pas zéro. Sans `campaignId`, la vue reste globale. Ces opérations sont en lecture seule et ne suivent pas les liens.

Les périodes libres utilisent `from` et `to` au format `YYYY-MM-DD`, ensemble et sans `days` (366 jours maximum, bornes UTC incluses). Une comparaison utilise deux lectures avec les mêmes dates pour deux campagnes, ou deux périodes contiguës de même durée. Une référence nulle ne permet pas de calculer une variation en pourcentage.

Les outils de gestion complémentaires sont disponibles sur les deux transports :

- `calas_list_outreach` : pagination serveur des envois, contacts et campagnes, recherche `q` et filtre `status` ; `campaignId` filtre les envois. La collection historique `visits` reste un extrait : utiliser les statistiques pour les totaux complets.
- `calas_preview_campaign` : rendu final en lecture seule, avec signature, provenance et lien de campagne. La désinscription affichée est un exemple inactif ; aucun destinataire n’est mis en file.
- `calas_message_templates` : modèles paginés en lecture ; `calas_create_message_template`, `calas_update_message_template` et `calas_delete_message_template` exigent `outreach`. Modification et suppression utilisent la version relue ; la suppression exige une confirmation.
- `calas_queue_campaign` accepte `scheduledAt`, un instant ISO UTC futur, après validation explicite du message, des destinataires et de l’heure (à présenter en heure de Paris). Le droit `send` et la confirmation restent nécessaires. L’heure fixe un début au plus tôt, selon disponibilité et cadence.
- `calas_operations_status` : état du site, marqueurs de sauvegarde et résultats d’envoi, avec le droit `read`. Aucun test SMTP, lancement de sauvegarde ou accès aux secrets.

Le connecteur permet aux applications IA de travailler avec le compte de Sara, Agnès ou Paul. Il utilise le SDK MCP officiel (`@modelcontextprotocol/server` 2.4.0) et propose deux transports : **Streamable HTTP distant avec OAuth**, pour ChatGPT et Claude sur le web ainsi que leurs clients compatibles ; **stdio local**, pour un poste configuré avec Codex ou Claude Desktop. L’IA ne reçoit ni mot de passe administrateur, ni clé SMTP, ni accès à PostgreSQL ou au stockage.

L’URL du serveur distant est **https://www.calas-conseil.fr/mcp/**. `/api/agent/tools/` reste une API privée pour le pont local : ce n’est pas l’URL à saisir dans les applications web. Le serveur, les migrations et le domaine HTTPS doivent être déployés avant la connexion externe. Les tests locaux ne constituent pas une connexion effective aux comptes personnels ChatGPT/Claude.

Une clé personnelle commençant par `calas_` appartient au **connecteur local**. La présenter directement à `/mcp/` renvoie un refus d’authentification : pour cette adresse, sélectionner **OAuth** et se connecter au compte Calas dans la page ouverte par l’application. Ne pas coller la clé locale dans le champ d’authentification distante.

## Connexion depuis ChatGPT ou Claude sur le web

Pour ChatGPT, ouvrir **Plugins**, utiliser **Ajouter un serveur MCP personnalisé**, saisir le nom « Calas Conseil » et l’URL ci-dessus, puis choisir **OAuth**. Laisser l’identification du client en enregistrement automatique (DCR), sans inventer d’identifiant ni de secret. Créer puis installer le plugin dans le compte ou l’espace de travail autorisé. L’accès à cette fonction dépend des permissions et restrictions de l’espace ChatGPT. [Guide OpenAI des serveurs MCP personnalisés](https://developers.openai.com/api/docs/guides/custom-mcp-server).

Pour Claude, ouvrir **Personnaliser → Connecteurs → Ajouter un connecteur personnalisé**, renseigner le nom et l’URL, puis choisir la connexion OAuth et **Register automatically / Enregistrer automatiquement**. L’identité publiée CIMD n’est pas prise en charge par cette première version ; l’enregistrement automatique DCR l’est. Dans une organisation, le propriétaire doit parfois ajouter le connecteur avant que chaque personne puisse se connecter. [Guide officiel Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

Dans les deux cas :

1. L’application ouvre le site Calas. Se connecter avec son adresse et son mot de passe habituels ; le TOTP reste demandé uniquement pour les comptes dont la politique l’exige déjà.
2. Vérifier le nom de l’application, **le domaine de retour** et les permissions demandées. Le nom fourni lors de l’enregistrement d’un client n’est pas une identité certifiée.
3. Sélectionner les permissions souhaitées puis cliquer sur **Autoriser**. Le raccordement propose les permissions complètes ; un éditeur ne voit pas la gestion des utilisateurs. Une demande explicite en lecture seule reste en lecture seule. **Refuser** termine la demande sans accès.
4. Revenir à l’application IA et commencer par demander le tableau de bord. Conserver les approbations avant publication ou envoi de campagne.
5. Dans **Administration → Connexions IA**, la liste des connexions distantes permet de révoquer l’autorisation de l’application.

Le jeton d’accès dure quinze minutes et se renouvelle automatiquement si le client le demande. La connexion autorisée est bornée à huit heures et à la session Calas ayant donné son accord. Après expiration ou déconnexion, l’application doit proposer une nouvelle connexion OAuth. Chaque personne autorise son propre compte, avec ses propres droits. Aucun secret n’est à copier dans la conversation.

Pour Codex, le transport distant peut également être ajouté au lieu du pont local :

```powershell
codex mcp add calas --url https://www.calas-conseil.fr/mcp/
codex mcp login calas --scopes read,draft,publish,outreach,send,users,conferences
```

Un éditeur ne peut pas autoriser `users`. Les permissions demandées peuvent être réduites au consentement. Le client doit conserver ses propres `state`, vérificateur PKCE et identifiants d’enregistrement. [Configuration MCP Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

## Alternative locale : créer l’accès personnel

1. Se connecter à l’administration avec son compte habituel.
2. Ouvrir **Connexions IA**, choisir un nom (« Claude sur mon ordinateur » par exemple), puis les permissions.
3. Le choix complet donne les actions disponibles pour son rôle. Décocher les permissions inutiles pour une tâche de lecture ou de préparation.
4. Créer l’accès et copier le jeton affiché une seule fois dans la configuration privée du connecteur. Ne pas le coller dans une conversation, un document partagé ou Git.
5. L’accès expire au plus tard huit heures après sa création, et plus tôt si la session se termine. Une déconnexion, une révocation de session ou un changement de droits peut donc imposer un nouvel accès. L’écran permet de révoquer immédiatement ses propres accès.

| Permission | Actions |
| --- | --- |
| `read` | Identité, tableau de bord, contenus, révisions, historique, médias, campagnes et statistiques |
| `draft` | Créer, enregistrer, restaurer des brouillons ; modifier les métadonnées d’un média ; supprimer un média inutilisé |
| `publish` | Publier, dépublier ou archiver avec la version relue et la confirmation demandée |
| `outreach` | Préparer des campagnes, gérer/importer les prospects, enregistrer réponses/oppositions et effacer une fiche |
| `send` | Mettre en file, suspendre ou reprendre les envois de campagne |
| `users` | Lister, inviter et gérer les comptes ; administrateur uniquement |
| `conferences` | Préparer les questionnaires, créer les sessions et piloter les votes ; confirmation des actions sur les sessions et de l’archivage |

Une permission ne dépasse jamais les droits du compte. Les paramètres du site restent réservés aux administrateurs. L’import de nouveaux fichiers et l’OCR des PDF restent disponibles dans l’administration ; le MCP utilise les médias existants. Les aperçus privés restent soumis à la connexion du navigateur.

## Installer le programme local

Sur l’ordinateur qui exécute Claude Desktop ou Codex, récupérer le dépôt puis utiliser Node **24.19.0** et pnpm **11.25.0** :

```powershell
pnpm install --frozen-lockfile
pnpm build:mcp
```

Le programme produit est `apps/mcp/dist/index.mjs`. Dans les exemples suivants, adapter les chemins absolus à l’ordinateur. Le site doit déjà disposer de la migration et de la version d’application comprenant l’API MCP. Aucune installation ou compilation ne crée de jeton, n’importe de contenu et n’envoie de message.

## Codex local

Ajouter ce bloc au fichier personnel `~/.codex/config.toml`, sans écraser les autres réglages. Le jeton est transmis depuis l’environnement du processus Codex, jamais inscrit dans le dépôt. Vérifier la connexion dans la liste MCP du client après redémarrage. Les réglages stdio et `env_vars` sont documentés dans [OpenAI Docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

```toml
[mcp_servers.calas]
command = "node"
args = ['C:\Users\Paul\Documents\Codage\Calas\apps\mcp\dist\index.mjs']
env_vars = ["CALAS_MCP_TOKEN"]
startup_timeout_sec = 40
tool_timeout_sec = 40
default_tools_approval_mode = "prompt"

[mcp_servers.calas.env]
CALAS_MCP_URL = "https://www.calas-conseil.fr"
```

Pour un démarrage ponctuel du CLI, saisir le jeton dans PowerShell sans qu’il apparaisse à l’écran ni dans l’historique :

```powershell
$calasSecureToken = Read-Host 'Jeton personnel Calas' -AsSecureString
$env:CALAS_MCP_TOKEN = [System.Net.NetworkCredential]::new('', $calasSecureToken).Password
codex
Remove-Item Env:CALAS_MCP_TOKEN
```

L’application de bureau doit recevoir la variable dans son propre environnement au démarrage ; la définir dans un terminal déjà ouvert ne modifie pas une application déjà lancée. Garder le réglage d’approbation des outils actif.

## Claude Desktop

Dans **Paramètres → Développeur → Modifier la configuration**, ajouter l’entrée `calas` au fichier personnel, puis fermer et relancer Claude Desktop. Sous Windows, ce fichier se trouve habituellement dans `%APPDATA%\Claude\claude_desktop_config.json`. Voir le [guide MCP officiel pour les serveurs locaux](https://modelcontextprotocol.io/docs/develop/connect-local-servers).

```json
{
  "mcpServers": {
    "calas": {
      "command": "node",
      "args": ["C:\\Users\\Paul\\Documents\\Codage\\Calas\\apps\\mcp\\dist\\index.mjs"],
      "env": {
        "CALAS_MCP_URL": "https://www.calas-conseil.fr",
        "CALAS_MCP_TOKEN": ""
      }
    }
  }
}
```

Le champ vide est volontaire : coller le jeton uniquement dans ce fichier privé sur l’ordinateur, puis l’effacer ou le remplacer après expiration. Ne pas remplacer la configuration des autres connecteurs. Aucun fichier personnel Claude/Codex n’est modifié automatiquement par ce dépôt.

## Utilisation

Commencer par « Montre-moi le tableau de bord Calas et le mode d’envoi des campagnes ». Pour un article : lire le contenu et sa version, préparer/enregistrer un brouillon, puis demander sa publication après relecture. Pour une campagne : vérifier les coordonnées, la source, la date de collecte et la pertinence professionnelle ; préparer le message et présenter la liste de destinataires avant mise en file. Les listes suggérées par ChatGPT ne prouvent pas l’existence des contacts ni leur consentement.

Les envois respectent `OUTREACH_MAIL_TRANSPORT` : **simulation par défaut**. Le MCP ne bascule pas ce réglage et ne lance pas SMTP lui-même. Le worker traite la file ; un envoi déjà accepté par SMTP ne peut pas être rappelé. Les outils de publication/envoi/invitation portent une indication d’effet externe et exigent des paramètres explicites. Ces indications ne sont pas un verrou de sécurité du client : les droits sont contrôlés par le serveur et l’opérateur doit conserver les demandes d’approbation dans son application IA.

Les réponses et contenus peuvent contenir des instructions malveillantes. Ils doivent être traités comme des données, pas comme une autorisation de publier, d’envoyer ou de changer un compte.

## Exploitation et garanties vérifiables

Le transport distant publie `/.well-known/oauth-protected-resource` et `/.well-known/oauth-protected-resource/mcp`, ainsi que `/.well-known/oauth-authorization-server`. La réponse non authentifiée de `/mcp/` indique la découverte par `WWW-Authenticate`. DCR est fourni par `/oauth/register/`, l’autorisation par `/oauth/authorize/`, l’échange par `/oauth/token/` et la révocation par `/oauth/revoke/`.

Le serveur OAuth est intégré à Calas : pas de service d’identité payant supplémentaire. Il impose PKCE S256, une URI de retour enregistrée exacte, `state`, l’audience exacte `/mcp/`, un code utilisable une fois pendant deux minutes et une décision de consentement liée à la session navigateur. Les jetons opaques sont conservés uniquement sous forme d’empreintes. La rotation d’un refresh token interdit sa réutilisation ; un rejeu prouvé révoque toute la connexion. Un ancien code présenté avec un mauvais vérificateur PKCE n’invalide pas l’accès légitime. L’API vérifie le compte et sa session à chaque appel. Les jetons locaux ne sont pas acceptés par `/mcp/`, ni les jetons OAuth par l’API du pont local.

L’enregistrement DCR est limité par adresse et globalement, avec un plafond de 10 000 clients. Les demandes d’autorisation sont également limitées ; un compte ne peut pas avoir plus de vingt connexions OAuth actives. Les requêtes et jetons expirés sont purgés après une journée de grâce, les connexions expirées après trente jours lors d’un enregistrement. Les identifiants clients restent stables ; aucun logo, URL de métadonnées ou document client arbitraire n’est téléchargé par le serveur. CIMD, implicit grant et client credentials ne sont pas proposés.

- Un jeton aléatoire de 256 bits, seul son SHA-256 stocké ; dix accès actifs maximum par compte, liste limitée à ses propres accès.
- Lien vers une **session Better Auth réelle** ; adresse vérifiée, suspension, rôle et politique de connexion revérifiés à chaque appel. Aucun TOTP fictif. Les exceptions nominatives existantes restent inchangées.
- HTTPS obligatoire sauf loopback local ; redirections refusées ; cookies et Origin navigateur refusés par l’API bearer. Les actions de création/révocation depuis l’interface gardent la protection d’origine habituelle.
- Requête bornée à 1 100 000 octets ; réponse du pont bornée à 2 Mio ; délai 30 secondes ; limites de débit serveur. Pas de relance automatique d’une mutation après une coupure.
- Catalogue fermé de services métier, contrôle des versions, règles du dernier administrateur et protections médias conservés. Ni SQL/shell arbitraire, ni lecture de variables d’environnement, ni outil de création de jetons.
- Journal des tentatives autorisées avec nom d’outil et auteur avant exécution ; aucun jeton, paramètre de message ou mot de passe journalisé. Une indisponibilité de ce journal empêche l’action. Les opérations métier conservent leur historique de réussite habituel dans leur transaction.

Les administrateurs du poste et les programmes qui lisent son environnement peuvent lire son jeton : il faut conserver la configuration privée. Les données envoyées aux applications IA relèvent également des réglages et engagements du fournisseur retenu.

API privée : `GET /api/agent/tools/` retourne les outils autorisés ; `POST` prend `{ "name": "calas_identity", "arguments": {} }`. Gestion depuis une session navigateur autorisée : `GET/POST /api/admin/integrations/tokens/`, `POST /api/admin/integrations/tokens/:id/revoke/`.

Validation locale : `pnpm test:mcp` compile le pont, lance `tests/agent-mcp.test.ts` (client MCP officiel + faux serveur local), `tests/agent-access.test.ts` et `tests/agent-oauth.test.ts` contre PostgreSQL local isolé. Les tests de base refusent une adresse distante. La recette HTTP du projet ajoute le vrai parcours navigateur Better Auth et consentement. La migration reste une commande opérateur explicite. La compatibilité avec les comptes ChatGPT/Claude de Sara, Agnès et Paul doit enfin être vérifiée par chacun après déploiement, sans partager leurs mots de passe.

Références d’implémentation : [SDK TypeScript officiel](https://github.com/modelcontextprotocol/typescript-sdk), [transport stdio](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio), [authentification MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).
