/**
 * Inventory of the backend error codes and their French default wording.
 *
 * `code` is the stable contract exposed by the Rust backend (`AppError.code`);
 * the message below documents the wording the backend currently sends, so the
 * French interface stays byte-identical to the backend text. `en.ts` mirrors
 * this key set exactly: a code without an English entry breaks the build
 * instead of silently falling back to French.
 *
 * `{name}` placeholders follow the translation runtime convention and stand
 * for the values the backend formats into its message. A few codes carry a
 * single summary line because the backend emits several variants for them
 * (`resource.not_found`, `confirmation.required`, `tls.ca_invalid`,
 * `*.invalid_url`, `*.configuration`).
 */

import type { ErrorCopy } from './types'

const errors = {
  // Generic and IPC.
  'op.cancelled': { message: "L'opération a été annulée." },
  'input.invalid': { message: 'Les données fournies sont invalides.' },
  'resource.not_found': { message: 'La ressource demandée est introuvable.' },
  'app.internal': { message: 'Une erreur interne est survenue.' },
  'ipc.unavailable': { message: 'Le backend est indisponible.' },

  // Git failures classified from the command output (crates/core/src/error.rs).
  'repo.safe_directory': {
    message: "Git refuse ce dossier parce qu'il appartient à un autre compte.",
    remediation:
      'Si vous faites confiance à ce dossier, ajoutez-le explicitement à safe.directory. La commande est dans les détails.',
  },
  'repo.busy': {
    message: 'Un autre programme Git utilise ce dépôt.',
    remediation:
      "Attendez qu'il se termine, puis réessayez. Le fichier de verrou n'est jamais supprimé automatiquement.",
  },
  'repo.bare': {
    message: "Cette opération a besoin d'une copie de travail.",
    remediation: 'Ouvrez un dossier de travail lié à ce dépôt.',
  },
  'repo.not_git': {
    message: "Ce dossier n'est pas un dépôt Git.",
    remediation: 'Vérifiez le chemin, ou créez un dépôt.',
  },
  'auth.host_key': {
    message: "Ce serveur SSH n'est pas encore reconnu.",
    remediation: 'Vérifiez son empreinte, puis acceptez-la une première fois.',
  },
  'auth.ssh_key': {
    message: 'La clé SSH a été refusée.',
    remediation:
      "Déverrouillez la clé ou ajoutez-la à l'agent, puis réessayez. Les commandes sont dans les détails.",
  },
  'auth.failed': {
    message: "L'authentification Git a échoué.",
    remediation: "Vérifiez le jeton ou l'identifiant enregistré pour cet hôte.",
  },
  'git.untracked_collision': {
    message: 'Des fichiers non suivis seraient écrasés.',
    remediation: 'Déplacez ou renommez ces fichiers, puis réessayez.',
  },
  'git.dirty_worktree': {
    message: 'Des fichiers modifiés seraient écrasés.',
    remediation: 'Enregistrez-les dans un commit ou un remisage, puis recommencez.',
  },
  'git.unrelated_histories': {
    message: "Ces historiques n'ont aucun commit en commun.",
    remediation:
      "Ne les fusionnez que si vous le décidez explicitement. L'option Git est dans les détails.",
  },
  'git.pull_not_fast_forward': {
    message: 'La branche locale et la branche distante ont divergé.',
    remediation: 'Intégrez les commits distants, puis réessayez.',
  },
  'git.pull_strategy_missing': {
    message: 'Git ne sait pas comment réunir ces branches divergentes.',
    remediation: 'Choisissez une stratégie de pull dans BeeBranch.',
  },
  'git.non_fast_forward': {
    message: "La branche distante a des commits que vous n'avez pas.",
    remediation: 'Récupérez-les, puis renvoyez votre branche.',
  },
  'git.push_lease_stale': {
    message: "Quelqu'un a modifié la branche distante pendant l'envoi.",
    remediation: "Relancez l'envoi : la référence distante est relue juste avant.",
  },
  'git.push_rejected': {
    message: "Le serveur a refusé l'envoi.",
    remediation:
      "Lisez le motif dans les détails : une branche protégée ou un hook peut bloquer l'envoi.",
  },
  'history.preview_outdated': { message: 'Les branches ont changé depuis l’aperçu.' },
  'git.pull_preview_outdated': { message: 'Le dépôt a changé depuis l’aperçu du pull.', remediation: 'Relancez le pull pour revoir les changements.' },
  'git.pull_stash_restore_failed': {
    message: 'Pull terminé, mais les modifications locales restent dans le stash {sha}.',
    remediation: 'Résolvez les conflits ou terminez l’opération en cours, puis vérifiez le stash avant de le réappliquer.',
  },
  'git.pull_stash_retained': {
    message: 'Pull interrompu. Les modifications locales sont conservées dans le stash {sha}.',
    remediation: 'Résolvez les conflits ou terminez l’opération en cours, puis vérifiez le stash avant de le réappliquer.',
  },
  'git.unresolved_conflicts': {
    message: 'Il reste des conflits à résoudre.',
    remediation: "Corrigez les fichiers signalés, puis continuez l'opération.",
  },
  'git.conflict': {
    message: "L'opération s'est arrêtée sur un conflit.",
    remediation: "Résolvez les conflits, puis continuez ou abandonnez l'opération.",
  },
  'git.identity_missing': {
    message: 'Git ne connaît pas votre nom ou votre e-mail.',
    remediation: 'Renseignez-les dans les profils, puis recommencez.',
  },
  'git.signing_failed': {
    message: 'La signature du commit a échoué.',
    remediation: "Vérifiez la clé de signature et l'agent qui la détient.",
  },
  'git.remote_missing': {
    message: "Ce dépôt distant n'existe pas.",
    remediation: 'Vérifiez le nom du remote dans la configuration.',
  },
  'git.pathspec': {
    message: 'Ce chemin ne correspond à aucun fichier.',
    remediation: 'Vérifiez le chemin, y compris les caractères spéciaux.',
  },
  'git.detached': {
    message: "Vous n'êtes sur aucune branche.",
    remediation: 'Créez une branche, puis recommencez.',
  },
  'git.bad_ref': {
    message: 'Cette référence est inconnue.',
    remediation: 'Vérifiez le nom de la branche, du tag ou du commit.',
  },
  'git.shallow_unsupported': {
    message: "Ce dépôt n'a qu'une partie de l'historique.",
    remediation:
      "Récupérez l'historique complet, puis recommencez. La commande est dans les détails.",
  },
  'git.exit_unknown': {
    message: "L'opération Git a échoué.",
    remediation: 'Le message de Git est dans les détails.',
  },

  // Git process layer (crates/git/src/error.rs).
  'git.program_not_found': {
    message: "Git est introuvable ou n'est pas exécutable.",
    remediation: 'Installez Git 2.34 ou supérieur et vérifiez PATH.',
  },
  'git.unavailable': {
    message: 'Git est introuvable sur cette machine.',
    remediation: "Installez Git puis redémarrez l'application.",
  },
  'git.spawn_failed': {
    message: 'Impossible de lancer le processus Git.',
    remediation: 'Vérifiez que Git est installé et exécutable, puis redémarrez BeeBranch.',
  },
  'git.invalid_argument': {
    message: 'Argument Git refusé.',
  },
  'git.invalid_environment': {
    message: "Variable d'environnement Git refusée.",
  },
  'git.io': {
    message: "Erreur d'entrée/sortie pendant l'exécution de Git.",
  },
  'git.timeout': {
    message: 'Git a été interrompu après {seconds} s.',
    remediation: 'Vérifiez le réseau ou le dépôt, puis réessayez.',
  },
  'git.exit_failure': {
    message: "L'opération Git a échoué.",
    remediation: 'Le message de Git est dans les détails.',
  },
  'git.version_unsupported': {
    message: 'Version de Git non prise en charge (minimum 2.34).',
    remediation: 'Mettez Git à jour vers la version 2.34 minimum.',
  },
  'git.version_unparsable': {
    message: "La version de Git n'a pas pu être déterminée.",
  },
  'git.internal': {
    message: 'Erreur interne du moteur Git.',
  },

  // Repository, branches, tags, remotes and worktrees.
  'repo.not_open': {
    message: "Le dépôt n'est pas ouvert.",
    remediation: "Ouvrez le dépôt avant de lire son état.",
  },
  'branch.current_delete': {
    message: 'La branche courante ne peut pas être supprimée.',
  },
  'tag.missing': {
    message: 'Le tag est introuvable.',
    remediation: 'Rafraîchissez la liste des tags : il a peut-être été supprimé.',
  },
  'push.remote_ref_missing': {
    message: 'La branche distante est introuvable pour --force-with-lease.',
    remediation: 'Fetchez la branche distante et vérifiez le remote.',
  },
  'workspace.no_remote': {
    message: "Ce dépôt n'a aucun remote.",
  },
  'workspace.detached': {
    message: 'Le pull exige une branche avec upstream.',
  },
  'workspace.no_upstream': {
    message: "La branche n'a pas d'upstream.",
  },
  'worktree.dirty': {
    message: 'Ce worktree contient des modifications non commitées.',
    remediation:
      'Committez ou supprimez les modifications, ou utilisez la suppression forcée après confirmation.',
  },

  // Undo and redo.
  'undo.empty': {
    message: 'Aucune opération annulable.',
  },
  'undo.precondition': {
    message: 'Le dépôt a changé depuis cette opération.',
  },
  'undo.verify_failed': {
    message: "L'état restauré ne correspond pas à l'état attendu.",
  },
  'undo.worktree_dirty': {
    message: 'Des modifications locales non commitées seraient écrasées.',
    remediation:
      "Committez ou remisez (stash) vos modifications, puis réessayez. Aucune modification n'a été appliquée.",
  },
  'undo.stale': {
    message: "Cette opération n'est plus la dernière de la pile.",
    remediation: "Aucune modification n'a été appliquée.",
  },
  'undo.stash_missing': {
    message: 'Le stash enregistré pour cette opération est introuvable.',
    remediation: "Aucune modification n'a été appliquée. Inspectez `git stash list`.",
  },
  'undo.object_missing': {
    message: "L'objet Git de ce tag n'existe plus.",
  },
  'redo.empty': {
    message: 'Aucune opération à rétablir.',
  },
  'redo.unsupported': {
    message: "Cette opération n'est pas rétablissable.",
  },

  // External tools, patches and updates.
  'tool.missing': {
    message: 'L\'outil {tool} est introuvable.',
    remediation: "Installez l'outil ou indiquez son chemin absolu.",
  },
  'tool.spawn_failed': {
    message: 'Impossible de lancer {program}.',
  },
  'patch.too_large': {
    message: 'Le patch dépasse la limite de 16 Mio.',
  },
  'patch.exists': {
    message: "Le fichier d'export existe déjà ; choisissez un autre nom.",
  },
  'patch.write_failed': {
    message: "Le patch n'a pas pu être exporté.",
  },
  'update.invalid_endpoint': {
    message: "L'endpoint de mise à jour est invalide.",
  },
  'update.rollback_unconfigured': {
    message: "Aucun endpoint de rollback n'est configuré.",
  },
  'update.signature_invalid': {
    message: 'La signature de la mise à jour est invalide.',
    remediation:
      "Aucun fichier n'a été installé. Téléchargez la version depuis la page officielle.",
  },
  'update.tls': {
    message: 'La connexion sécurisée vers le serveur de mise à jour a échoué.',
    remediation: 'Vérifiez le réseau et le certificat, puis réessayez.',
  },
  'update.timeout': {
    message: "Le serveur de mise à jour n'a pas répondu à temps.",
    remediation: 'Vérifiez le réseau, puis réessayez.',
  },
  'update.failed': {
    message: "La mise à jour n'a pas pu être installée.",
    remediation:
      "Aucun fichier n'a été modifié. Réessayez, ou installez la version depuis la page officielle.",
  },
  'update.none': {
    message: "Aucune mise à jour n'est disponible.",
  },
  'update.rollback_unavailable': {
    message: 'Aucune version antérieure signée n\'est disponible.',
  },

  // Local store and keychain.
  'store.database': {
    message: "Les données de l'application n'ont pas pu être lues.",
    remediation: 'Fermez les autres fenêtres de BeeBranch, puis réessayez.',
  },
  'store.io': {
    message: "Un fichier de l'application n'a pas pu être lu ou écrit.",
    remediation: 'Vérifiez que le dossier de données est accessible, puis réessayez.',
  },
  'store.keychain': {
    message: "Le trousseau du système a refusé l'accès au secret.",
    remediation: 'Déverrouillez le trousseau, ou autorisez BeeBranch à l\'utiliser.',
  },
  'store.invalid': {
    message: 'Des données enregistrées sont illisibles.',
    remediation: 'Le détail technique précise ce qui est en cause.',
  },

  // Profiles.
  'profile.no_repo': {
    message: "Aucun dépôt n'est ouvert.",
  },
  'profile.gitlab_unconfigured': {
    message: "Ce profil n'est associé à aucune instance GitLab.",
  },

  // Explicit confirmation of a destructive action.
  'confirmation.required': {
    message: 'Confirmation explicite requise.',
    remediation: "Confirmez explicitement l'action et ses conséquences.",
  },

  // Authentication, network and TLS, shared by Git, GitLab and GitHub.
  'tls.ca_required': {
    message: 'La connexion sécurisée a échoué.',
    remediation: "Importez le certificat de l'autorité dans les réglages, puis réessayez.",
  },
  'tls.ca_invalid': {
    message: 'Le certificat CA importé est invalide.',
    remediation: "Importez le certificat PEM de l'autorité interne de l'instance.",
  },
  'network.unreachable': {
    message: 'Le serveur est injoignable.',
    remediation: "Vérifiez l'adresse, le proxy et la connexion, puis réessayez.",
  },

  // GitLab client and commands.
  'gitlab.not_configured': {
    message: "Aucune instance GitLab n'est configurée.",
    remediation:
      "Renseignez l'URL de l'instance et un Personal Access Token.",
  },
  'gitlab.invalid_url': {
    message: "L'adresse de l'instance GitLab est invalide.",
  },
  'gitlab.insecure_url': {
    message: 'Le schéma http est refusé. Utilisez https pour joindre GitLab.',
  },
  'gitlab.url_credentials': {
    message: "L'adresse GitLab ne doit pas contenir d'identifiants.",
  },
  'gitlab.configuration': {
    message: 'La configuration du client GitLab est invalide.',
  },
  'gitlab.invalid_response': {
    message: 'La réponse de GitLab est illisible.',
  },
  'gitlab.forbidden': {
    message: "Accès refusé par GitLab : le jeton n'a pas les droits nécessaires.",
  },
  'gitlab.not_found': {
    message: 'La ressource GitLab demandée est introuvable.',
  },
  'gitlab.conflict': {
    message: "Conflit avec l'état actuel de la ressource GitLab.",
  },
  'gitlab.validation': {
    message: 'GitLab a refusé la requête : un champ est invalide.',
  },
  'gitlab.rate_limited': {
    message: 'GitLab limite temporairement les requêtes.',
    remediation: 'Patientez avant de relancer la requête.',
  },
  'gitlab.server': {
    message: 'Le serveur GitLab a rencontré une erreur.',
  },
  'gitlab.request_failed': {
    message: 'La requête GitLab a échoué.',
  },
  'gitlab.auth_failed': {
    message: "GitLab a refusé le jeton.",
    remediation:
      "Vérifiez le jeton d'accès personnel, ses droits (api, read_user) et sa date d'expiration.",
  },
  'gitlab.git_credential_rejected': {
    message: 'Le jeton trouvé via {source} a été refusé.',
    remediation:
      "Mettez à jour les identifiants Git, ou saisissez un jeton d'accès personnel.",
  },
  'gitlab.no_git_credential': {
    message: "Aucun identifiant Git n'est configuré pour {host}.",
    remediation:
      'Authentifiez-vous une fois avec Git pour cet hôte, ou saisissez un Personal Access Token.',
  },
  'gitlab.no_remote': {
    message: 'Aucun remote Git exploitable n\'est configuré.',
    remediation: "Ajoutez un remote SSH ou HTTPS vers l'instance GitLab.",
  },
  'gitlab.project_not_found': {
    message: 'Aucun projet GitLab ne correspond aux remotes du dépôt.',
    remediation:
      "Vérifiez l'URL du remote ou effectuez une association manuelle.",
  },
  'gitlab.project_not_linked': {
    message: "Aucun projet GitLab n'est associé au dépôt.",
  },
  'gitlab.branch_not_pushed': {
    message: "La branche {branch} n'est pas présente sur le remote {remote}.",
    remediation: 'Poussez la branche avant de créer la merge request.',
  },
  'gitlab.discussion_invalid': {
    message: 'GitLab a refusé la discussion (422).',
    remediation:
      'Vérifiez que les SHA de `diff_refs` et la ligne ciblée existent encore dans la merge request.',
  },
  'gitlab.merge_not_allowed': {
    message: "La merge request ne peut pas être fusionnée dans son état actuel.",
    remediation:
      'Vérifiez les checks requis, les conflits, le statut de draft et vos droits sur le projet.',
  },
  'gitlab.merge_conflict': {
    message: 'GitLab signale que la branche ne peut pas être fusionnée (406).',
    remediation: 'Mettez la branche à jour et résolvez les conflits.',
  },
  'gitlab.merge_stale': {
    message: 'La merge request a changé depuis votre lecture (409).',
    remediation: 'Rechargez la merge request puis relancez la fusion.',
  },
  'gitlab.token_missing': {
    message: "Aucun token n'est disponible pour cette instance.",
  },

  // GitHub client and commands.
  'github.auth_failed': {
    message: 'GitHub a refusé le jeton.',
    remediation:
      "Vérifiez le jeton d'accès personnel, ses droits (repo, read:user) et sa date d'expiration.",
  },
  'github.git_credential_rejected': {
    message: 'Le jeton trouvé via {source} a été refusé.',
    remediation:
      "Mettez à jour les identifiants Git, ou saisissez un jeton d'accès personnel.",
  },
  'github.not_configured': {
    message: "Aucune instance GitHub n'est configurée.",
    remediation:
      "Renseignez l'URL de l'instance et un Personal Access Token.",
  },
  'github.invalid_url': {
    message: "L'adresse de l'instance GitHub est invalide.",
  },
  'github.insecure_url': {
    message: 'Le schéma http est refusé. Utilisez https pour joindre GitHub.',
  },
  'github.url_credentials': {
    message: "L'adresse GitHub ne doit pas contenir d'identifiants.",
  },
  'github.configuration': {
    message: 'La configuration du client GitHub est invalide.',
  },
  'github.invalid_response': {
    message: 'La réponse de GitHub est illisible.',
  },
  'github.forbidden': {
    message: "Accès refusé par GitHub : le jeton n'a pas les droits nécessaires.",
  },
  'github.not_found': {
    message: 'La ressource GitHub demandée est introuvable.',
  },
  'github.conflict': {
    message: "Conflit avec l'état actuel de la ressource GitHub.",
  },
  'github.validation': {
    message: 'GitHub a refusé la requête : un champ est invalide.',
  },
  'github.rate_limited': {
    message: 'GitHub limite temporairement les requêtes.',
    remediation: 'Patientez avant de relancer la requête.',
  },
  'github.server': {
    message: 'Le serveur GitHub a rencontré une erreur.',
  },
  'github.request_failed': {
    message: 'La requête GitHub a échoué.',
  },
  'github.not_allowed': {
    message: "GitHub refuse cette opération dans l'état actuel de la ressource.",
  },
  'github.no_git_credential': {
    message: "Aucun identifiant Git n'est configuré pour {host}.",
    remediation:
      'Authentifiez-vous une fois avec Git pour cet hôte, ou saisissez un Personal Access Token.',
  },
  'github.no_remote': {
    message: 'Aucun remote Git exploitable n\'est configuré.',
    remediation: 'Ajoutez un remote SSH ou HTTPS vers GitHub.',
  },
  'github.project_not_found': {
    message: "Aucun dépôt GitHub ne correspond aux remotes du dépôt.",
    remediation:
      "Vérifiez l'URL du remote ou effectuez une association manuelle.",
  },
  'github.project_not_linked': {
    message: "Aucun dépôt GitHub n'est associé au dépôt.",
  },
  'github.branch_not_pushed': {
    message: "La branche {branch} n'est pas présente sur le remote {remote}.",
    remediation: 'Poussez la branche avant de créer la pull request.',
  },
  'github.discussion_invalid': {
    message: 'GitHub a refusé le commentaire (422).',
    remediation:
      'Vérifiez que le commit, le chemin et la ligne ciblés existent encore dans la pull request.',
  },
  'github.merge_not_allowed': {
    message: "La pull request ne peut pas être fusionnée dans son état actuel.",
    remediation:
      'Vérifiez les checks requis, les conflits, le statut de brouillon et vos droits sur le dépôt.',
  },
  'github.merge_stale': {
    message: 'La pull request a changé depuis votre lecture (409).',
    remediation: 'Rechargez la pull request puis relancez la fusion.',
  },
  'github.merge_conflict': {
    message: 'GitHub signale que la branche ne peut pas être fusionnée (422).',
    remediation: 'Mettez la branche à jour et résolvez les conflits.',
  },
  'github.unsupported': {
    message: "La résolution d'un thread n'est pas exposée par l'API REST GitHub.",
    remediation: "Résolvez le thread depuis l'interface GitHub.",
  },
  'github.auto_merge_unsupported': {
    message: "GitHub n'expose pas l'auto-merge via l'API REST utilisée.",
    remediation: 'Fusionnez manuellement ou activez l\'auto-merge dans GitHub.',
  },
  'github.remove_branch_unsupported': {
    message:
      'GitHub supprime la branche source selon les réglages du dépôt, pas au moment du merge.',
    remediation:
      'Configurez la suppression automatique dans les réglages du dépôt GitHub.',
  },
  'github.device_flow_unavailable': {
    message: 'La connexion OAuth intégrée ne couvre que github.com.',
  },
  'github.device_flow_missing': {
    message: "Aucune connexion OAuth GitHub n'est en cours.",
  },
  'github.device_flow_expired': {
    message: 'Le code de connexion GitHub a expiré. Relancez la connexion.',
  },
  'github.device_flow_denied': {
    message: 'La connexion GitHub a été refusée.',
  },
  'github.device_flow_disabled': {
    message: "Le device flow n'est pas activé pour cette OAuth App GitHub.",
  },
  'github.oauth_not_configured': {
    message:
      "La connexion OAuth GitHub n'est pas configurée dans cette compilation.",
  },
  'github.oauth_configuration': {
    message: 'La configuration OAuth GitHub est invalide.',
  },
  'blame.binary': { message: 'Le blame n’est pas disponible pour un fichier binaire.' },
  'blame.failed': { message: 'Le blame a échoué.' },
  'blame.too_large': { message: 'Le fichier est trop volumineux pour le blame.' },
  'branch.integration_blocked': { message: 'L’intégration ne peut pas démarrer.', remediation: 'Résolvez la condition signalée puis relancez l’aperçu.' },
  'branch.invalid_name': { message: 'Le nom de branche est invalide.', remediation: 'Choisissez un nom sans espace, sans `..` ni caractères spéciaux (~ ^ : ? * [), qui ne commence pas par « - ».' },
  'branch.not_merged': { message: 'La branche n’est pas mergée dans HEAD.', remediation: 'Utilisez la suppression forcée avec confirmation explicite.' },
  'branch.source_missing': { message: 'La branche source {source} n’existe pas.', remediation: 'Rafraîchissez la liste des branches : elle a peut-être été renommée ou supprimée.' },
  'branch.target_missing': { message: 'La branche cible {target} n’existe pas.', remediation: 'Rafraîchissez la liste des branches : elle a peut-être été renommée ou supprimée.' },
  'clone.askpass_failed': { message: 'Impossible de préparer l’authentification HTTPS du clone.' },
  'clone.destination_exists': { message: 'La destination existe déjà.', remediation: 'Choisissez un dossier inexistant pour éviter d’écraser des fichiers.' },
  'clone.destination_missing': { message: 'Le clone s’est terminé sans worktree lisible.' },
  'clone.host_key': { message: 'La clé d’hôte SSH du serveur n’est pas vérifiée.', remediation: 'Ajoutez l’empreinte de l’hôte à known_hosts, ou clonez en HTTPS avec la connexion GitLab.' },
  'clone.https_auth': { message: 'L’authentification HTTPS du dépôt a échoué.', remediation: 'Connectez l’instance GitLab pour utiliser son token, ou choisissez SSH avec une clé déclarée.' },
  'clone.not_a_repository': { message: 'Le dossier cloné n’est pas un worktree.' },
  'clone.ssh_auth': { message: 'Le serveur SSH a refusé la clé publique.', remediation: 'Chargez la clé dans l’agent SSH, vérifiez que la clé publique est déclarée dans GitLab, ou utilisez HTTPS.' },
  'commit.empty': { message: 'Aucune modification indexée à committer.', remediation: 'Indexez des fichiers ou autorisez explicitement un commit vide.' },
  'commit.empty_message': { message: 'Le message de commit est vide.', remediation: 'Saisissez un message ou utilisez --allow-empty-message explicitement.' },
  'commit.failed': { message: 'Le commit a échoué.', remediation: 'Corrigez la cause affichée (hook, identité, signature) puis recommencez.' },
  'conflict.markers_remaining': { message: 'La résolution contient encore des marqueurs de conflit.' },
  'conflict.too_large': { message: 'La résolution dépasse la limite de 8 Mio.' },
  'conflict.write_failed': { message: 'La résolution n’a pas pu être écrite.' },
  'discard.stale': { message: 'Le fichier a changé depuis l’affichage du diff.', remediation: 'Rechargez le diff et recommencez le discard.' },
  'discard.untracked': { message: 'Un fichier non suivi n’est jamais supprimé par l’application.', remediation: 'Ajoutez-le au .gitignore ou supprimez-le explicitement dans votre gestionnaire de fichiers.' },
  'git.merge_not_fast_forward': { message: 'L’avance rapide est impossible : la cible possède des commits absents de la source.', remediation: 'Choisissez un commit de fusion, ou rebasez la branche source sur la cible.' },
  'git.operation_failed': { message: 'L’opération Git a échoué.', remediation: 'Lisez la sortie, vérifiez l’état du dépôt, puis réessayez.' },
  'git.revision_missing': { message: 'La révision est introuvable.', remediation: 'Le commit a peut-être été supprimé par un nettoyage de Git ; cette action ne peut plus être annulée automatiquement.' },
  'history.failed': { message: 'L’historique du fichier n’a pas pu être lu.' },
  'hooks.unresolved': { message: 'Impossible de résoudre le répertoire des hooks Git.', remediation: 'Vérifiez core.hooksPath et l’état du dépôt.' },
  'ignore.symlink': { message: 'Le .gitignore du dépôt est un lien symbolique.', remediation: 'Modifiez le fichier cible explicitement ; l’application n’écrit pas à travers un lien.' },
  'index.mixed_selection': { message: 'Une requête ne peut pas mélanger fichiers entiers et hunks.', remediation: 'Effectuez les deux actions séparément pour garder un index cohérent.' },
  'index.newline_partial': { message: 'Un hunk sans newline final ne peut pas être stageé partiellement.', remediation: 'Sélectionnez le hunk entier ou le fichier entier.' },
  'index.patch_conflict': { message: 'Le patch ne s’applique plus au contenu actuel.', remediation: 'Rafraîchissez le status puis recommencez ; aucune modification n’a été appliquée.' },
  'index.patch_too_large': { message: 'Le patch dépasse le plafond de sécurité.', remediation: 'Stagez le fichier entier ou par hunks plus petits.' },
  'index.path_not_changed': { message: 'Le chemin sélectionné n’apparaît pas dans le diff.', remediation: 'Stagez le fichier entier pour préserver le renommage.' },
  'index.rename_unsupported': { message: 'Le staging partiel d’un renommage n’est pas supporté.', remediation: 'Stagez le fichier entier pour préserver le renommage.' },
  'init.already_repository': { message: 'Ce dossier contient déjà un dépôt Git.', remediation: 'Ouvrez ce dépôt au lieu de le réinitialiser.' },
  'init.destination_missing': { message: 'La création du dépôt s’est terminée sans dossier lisible.' },
  'init.destination_not_directory': { message: 'La destination existe mais n’est pas un dossier.', remediation: 'Choisissez un autre emplacement.' },
  'init.not_a_repository': { message: 'Le dossier créé n’est pas un dépôt Git.' },
  'init.parent_missing': { message: 'Le dossier parent n’existe pas.', remediation: 'Créez le dossier parent ou choisissez un autre emplacement.' },
  'operation.abort_failed': { message: 'L’opération n’a pas pu être abandonnée.', remediation: 'Inspectez l’état du dépôt avant toute autre action.' },
  'operation.in_progress': { message: 'Une opération Git est déjà en cours.', remediation: 'Terminez-la (continue/abort) avant d’en démarrer une autre.' },
  'operation.none': { message: 'Aucune opération Git n’est en cours.' },
  'operation.skip_unsupported': { message: 'Cette opération ne peut pas être sautée.' },
  'patch.apply_failed': { message: 'Le patch a passé la vérification mais n’a pas pu être appliqué.' },
  'patch.binary_unsupported': { message: 'Les patchs binaires ne sont pas supportés.', remediation: 'Copiez le fichier explicitement ou commitez-le : BeeBranch ne transporte pas de binaire dans un patch.' },
  'patch.conflict': { message: 'Le patch ne s’applique pas sur l’état actuel ; le worktree est inchangé.' },
  'patch.create_failed': { message: 'Le patch n’a pas pu être généré.' },
  'patch.empty': { message: 'Aucune modification ne correspond à cette source.' },
  'rebase.candidates_failed': { message: 'La liste des commits à rebaser n’a pas pu être lue.' },
  'rebase.message_failed': { message: 'Le message du commit n’a pas pu être lu.' },
  'rebase.nothing_to_do': { message: 'Aucun commit ne peut être rebasé sur cette base.', remediation: 'La branche contient déjà cette base : choisissez une autre base.' },
  'rebase.plan_invalid': { message: 'Plan de rebase invalide ({what}) : {reason}.' },
  'remote.add_failed': { message: 'Le remote n’a pas pu être ajouté.' },
  'remote.prune_failed': { message: 'Le prune du remote a échoué.' },
  'remote.remove_failed': { message: 'Le remote n’a pas pu être supprimé.' },
  'remote.set_url_failed': { message: 'L’URL du remote n’a pas pu être modifiée.' },
  'remote.url_has_credentials': { message: 'L’URL du remote ne doit pas contenir de mot de passe.', remediation: 'Utilisez un credential helper ou une clé SSH ; aucun secret n’est stocké dans l’URL.' },
  'repo.closed': { message: 'La session de dépôt est fermée.', remediation: 'Rouvrez le dépôt depuis l’écran d’accueil.' },
  'search.content_failed': { message: 'La recherche de contenu a échoué.' },
  'stash.file_collision': { message: 'Le fichier {path} contient des modifications locales.' },
  'stash.apply_failed': { message: 'Le stash n’a pas pu être appliqué.', remediation: 'Résolvez l’état du dépôt puis réessayez.' },
  'submodule.url_has_credentials': { message: 'L’URL du sous-module ne doit pas contenir de mot de passe.' },
  'tag.create_failed': { message: 'Le tag n’a pas pu être créé.', remediation: 'Vérifiez que le nom est valide et n’existe pas déjà ; le détail contient la sortie Git.' },
  'tag.delete_failed': { message: 'Le tag n’a pas pu être supprimé.', remediation: 'Rafraîchissez la liste des tags puis réessayez ; le détail contient la sortie Git.' },
  'tag.identity_missing': { message: 'Aucune identité Git n’est configurée pour signer le tag.', remediation: 'Configurez user.name et user.email dans un profil, ou avec `git config`.' },
  'tag.push_failed': { message: 'Le push du tag a échoué.', remediation: 'Vérifiez la connexion et vos droits sur le remote ; un tag déjà présent sur le remote n’est pas écrasé.' },
  'undo.file_unreadable': { message: 'Un fichier affecté n’a pas pu être lu.' },
  'undo.index_unmerged': { message: 'L’index contient des conflits non résolus.' },
  'undo.locked': { message: 'Un verrou Git empêche l’annulation.', remediation: 'Attendez la fin du processus Git, puis réessayez.' },
  'undo.operation_in_progress': { message: 'Une opération Git est en cours.', remediation: 'Terminez ou abandonnez explicitement l’opération avant d’annuler.' },
  'undo.remote_missing': { message: 'Le remote est introuvable.' },
  'undo.stash_not_exact': { message: 'Le stash appliqué ne correspond pas exactement à l’état attendu ; il n’a pas été supprimé.' },
  'undo.untracked_conflict': { message: 'Des fichiers non suivis seraient écrasés par la restauration.', remediation: 'Déplacez, renommez ou committez ces fichiers, puis réessayez. Aucune modification n’a été appliquée.' },
  'undo.unsupported': { message: 'L’abandon d’un bisect n’est pas annulable.' },
  'worktree.missing': { message: 'Le worktree n’est plus présent sur le disque.', remediation: 'Nettoyez les worktrees pour retirer l’entrée, ou réparez-les si le dossier a été déplacé.' },
  'worktree.path_exists': { message: 'Le chemin du nouveau worktree existe déjà.', remediation: 'Choisissez un dossier qui n’existe pas encore.' },
  'worktree.unknown': { message: 'Ce worktree n’appartient pas à ce dépôt.', remediation: 'Rafraîchissez la liste des worktrees.' },
  'file.changed_on_disk': { message: 'Le fichier a changé sur le disque depuis son ouverture.', remediation: 'Rechargez le fichier avant de l’enregistrer.' },
  'file.encoding_unsupported': { message: 'Le caractère `{character}` n’existe pas en Windows-1252.' },
  'squash.invalid_selection': { message: 'Squash impossible : {reason}.' },
  'squash.unknown_commit': { message: 'Les commits de la sélection n’ont pas pu être lus.', remediation: 'Rafraîchissez l’historique puis refaites la sélection.' },
  'sync.fetch_all_failed': { message: 'Aucun remote n’a pu être récupéré.', remediation: 'Vérifiez la connexion réseau et l’authentification de chaque remote.' },
  'tag.delete_remote_failed': { message: 'Le tag n’a pas pu être supprimé du remote.', remediation: 'Vérifiez la connexion et vos droits de suppression sur le remote.' },
  'tag.not_fast_forward': { message: 'Un tag ne peut avancer que vers un commit descendant.' },
  'tag.unknown_target': { message: 'La cible du tag est introuvable.', remediation: 'Vérifiez la révision saisie (SHA, branche ou tag).' },
  'worktree.detached_with_branch': { message: 'Un worktree détaché ne peut pas créer de branche : choisissez l’un ou l’autre.' },
  'github.created_with_warnings': { message: 'Pull request #{number} créée, mais {failures}.' },
  'github.graphql': { message: '{message}' },
  'github.run_finished': { message: 'L’exécution est déjà terminée : annulation impossible.' },
  'github.run_not_finished': { message: 'L’exécution n’est pas terminée : relance impossible.' },
  'gitlab.device_flow_denied': { message: 'La connexion GitLab a été refusée.' },
  'gitlab.device_flow_disabled': { message: 'Le device flow n’est pas activé sur l’application OAuth GitLab.', remediation: 'Cochez « Device authorization grant » dans les réglages de l’application sur gitlab.com.' },
  'gitlab.device_flow_expired': { message: 'Le code de connexion GitLab a expiré. Relancez la connexion.' },
  'gitlab.device_flow_missing': { message: 'Aucune connexion OAuth GitLab n’est en cours.', remediation: 'Relancez la connexion GitLab.' },
  'gitlab.device_flow_unavailable': { message: 'La connexion OAuth intégrée ne couvre que gitlab.com.', remediation: 'Pour une instance auto-hébergée, créez une application OAuth sur l’instance ou utilisez un Personal Access Token.' },
  'gitlab.oauth_configuration': { message: 'La configuration OAuth GitLab est invalide.' },
  'gitlab.oauth_not_configured': { message: 'La connexion OAuth GitLab.com n’est pas configurée.', remediation: 'Créez une application OAuth sur gitlab.com (scopes api, read_user, read_repository ; client public) puis renseignez BEEBRANCH_GITLAB_CLIENT_ID.' },
  'gitlab.oauth_refresh_failed': { message: 'La session GitLab a expiré. Reconnectez l’instance.' },
  'gitlab.oauth_scope': { message: 'L’application OAuth GitLab n’autorise pas les scopes demandés (api, read_user, read_repository).' },
  'gitlab.unsupported': { message: 'GitLab ne prend pas en charge la demande de modifications.', remediation: 'Commentez la merge request ou retirez votre approbation.' },
  'profile.name_empty': { message: 'Le nom du profil est vide.' },
  'profile.name_control': { message: 'Le nom du profil contient un caractère de contrôle.' },
  'profile.name_too_long': { message: 'Le nom du profil dépasse 80 caractères.' },
  'profile.git_name_empty': { message: 'Le nom Git est vide.' },
  'profile.git_name_control': { message: 'Le nom Git contient un caractère de contrôle.' },
  'profile.git_name_too_long': { message: 'Le nom Git dépasse 120 caractères.' },
  'profile.email_empty': { message: 'L’email Git est vide.' },
  'profile.email_control': { message: 'L’email Git contient un caractère de contrôle.' },
  'profile.email_too_long': { message: 'L’email Git dépasse 200 caractères.' },
  'profile.email_invalid': { message: 'L’email Git ne contient pas de `@`.' },
  'profile.pull_invalid': { message: 'La stratégie de pull doit être `merge`, `rebase` ou `ffOnly`.' },
  'profile.gitlab_empty': { message: 'L’identifiant d’instance GitLab est vide.' },
  'profile.github_invalid': { message: 'Le compte GitHub est invalide.' },
  'profile.name_taken': { message: 'Un profil porte déjà ce nom.' },
  'profile.limit': { message: 'Le nombre maximal de profils (20) est atteint.' },
  'profile.not_found': { message: 'Profil introuvable.' },
  'profile.gitlab_taken': { message: 'Cette instance GitLab est déjà associée à un autre profil.' },
  'profile.github_taken': { message: 'Ce compte GitHub est déjà associé à un autre profil.' },
  'notify.send_failed': {
    message: 'La notification n’a pas pu être affichée.',
    remediation: 'Sur Mac, autorisez BeeBranch dans Réglages Système → Notifications. Sous Windows, lancez l’application installée : le raccourci du menu Démarrer enregistre l’identité des toasts.',
  },
  'azure.auth_failed': {
    message: 'Azure DevOps a refusé le jeton.',
    remediation:
      "Vérifiez le jeton d'accès personnel, ses droits (Code, Build, Project and team) et sa date d'expiration.",
  },
  'azure.git_credential_rejected': {
    message: 'Le jeton trouvé via {source} a été refusé.',
    remediation:
      "Mettez à jour les identifiants Git, ou saisissez un jeton d'accès personnel.",
  },
  'azure.not_configured': {
    message: "Aucune organisation Azure DevOps n'est configurée.",
    remediation: "Renseignez l'URL de l'organisation et un jeton d'accès personnel.",
  },
  'azure.no_git_credential': {
    message: "Aucun identifiant Git n'est configuré pour {host}.",
    remediation:
      'Authentifiez-vous une fois avec Git pour cet hôte, ou saisissez un jeton d\'accès personnel.',
  },
  'azure.invalid_url': { message: "L'adresse de l'organisation Azure DevOps est invalide." },
  'azure.insecure_url': { message: 'Le schéma http est refusé. Utilisez https pour joindre Azure DevOps.' },
  'azure.url_credentials': { message: "L'adresse Azure DevOps ne doit pas contenir d'identifiants." },
  'azure.forbidden': {
    message: "Accès refusé par Azure DevOps : le jeton n'a pas les droits nécessaires.",
  },
  'azure.not_found': { message: 'La ressource Azure DevOps demandée est introuvable.' },
  'azure.conflict': { message: "Conflit avec l'état actuel de la ressource Azure DevOps." },
  'azure.validation': { message: 'Azure DevOps a refusé la requête : un champ est invalide.' },
  'azure.rate_limited': { message: 'Azure DevOps limite temporairement les requêtes.' },
  'azure.unsupported': { message: 'Azure DevOps ne prend pas en charge cette opération.' },
} satisfies Record<string, ErrorCopy>

export default errors
