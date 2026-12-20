# Source BigQuery

**Non testé sur un projet BigQuery réel.** Seuls le traducteur (`test/dialect-render.spec.ts`) et la conversion des
valeurs (`test/connector-helpers.spec.ts`) sont vérifiés. Faites un essai sur un projet de test avant toute mise en
service.

Pilote : `@google-cloud/bigquery`. Paramètres : projet, dataset, localisation (facultative), plafond d'octets facturés,
et la clé JSON d'un compte de service (champ secret, chiffré comme les mots de passe).

## Compte de service

Donnez au compte de service deux rôles seulement :
- **BigQuery Data Viewer** sur le dataset ;
- **BigQuery Job User** sur le projet.

BigQuery n'a pas de transaction en lecture seule, et AskMe ne vérifie pas les rôles : la lecture seule ne repose que
sur ces deux rôles. Un compte avec BigQuery Data Editor ou Admin pourrait écrire.

## Coûts et délais

- Chaque requête porte `maximumBytesBilled` : 1 Go par défaut, réglable dans la source. Une requête qui lirait davantage
  est refusée par BigQuery avant de s'exécuter.
- La validation à blanc utilise `dryRun`, qui n'est pas facturé ; le délai maximal est passé dans `jobTimeoutMs`.

## Différences connues avec PostgreSQL

Le traducteur est `backend/api-gateway/src/connectors/dialect/bigquery.ts`.
- Les identifiants sont entre accents graves, les apostrophes des chaînes deviennent `\'`, et `%` devient `MOD`.
- `date_trunc` devient `TIMESTAMP_TRUNC(…, DAY|ISOWEEK|MONTH|QUARTER|YEAR)` ; les semaines sont ISO.
- `NUMERIC` est renvoyé en nombre (avec un risque de perte au-delà de 15 à 17 chiffres significatifs). `DATE` et
  `DATETIME` sont renvoyés en dates UTC.
- Pas de clés primaires ni étrangères contraintes : déclarez les relations dans la couche sémantique.
