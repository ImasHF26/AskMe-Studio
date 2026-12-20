# Source ClickHouse

Moteur testé : ClickHouse 25.8 (`scripts/e2e/connectors.e2e.mjs`). La gateway passe par l'interface HTTP avec le
client `@clickhouse/client` : port 8443 en HTTPS, 8123 sans chiffrement. Base par défaut : `default`.

## Compte lecteur

AskMe envoie avec chaque requête les réglages `readonly = 2`, `max_execution_time`, `join_use_nulls = 1` et
`session_timezone = 'UTC'`. Le serveur refuse donc toute écriture, même si le compte en a le droit. En revanche,
un compte en `readonly = 1` ne peut pas recevoir ces réglages : le test de connexion le refuse et demande
`readonly = 2`.

```sql
CREATE USER askme_lecteur IDENTIFIED BY '<mot de passe fort>' SETTINGS readonly = 2;
GRANT SELECT ON ventes.* TO askme_lecteur;
```

## Chiffrement

Cocher « Connexion chiffrée (SSL/TLS) » fait passer la connexion en HTTPS (ClickHouse Cloud n'accepte que HTTPS, sur le port 8443).

## Différences connues avec PostgreSQL

La traduction est faite dans `backend/api-gateway/src/connectors/dialect/clickhouse.ts`.
- La division donne toujours un `Float64` : `7 / 2` vaut 3,5.
- `SUM` sur zéro ligne renvoie 0, pas NULL.
- `date_trunc` devient `toDate`, `toMonday`, `toStartOfMonth`, `toStartOfQuarter` ou `toStartOfYear` ;
  `EXTRACT` devient `toYear`, `toISOWeek`, etc.
- Une jointure externe complète les colonnes absentes par NULL (`join_use_nulls = 1`, comme PostgreSQL).
- Pas de clés étrangères : le profilage n'en trouve aucune, il faut déclarer les relations dans la couche sémantique.
- Les colonnes `Int64` et `Decimal` sont renvoyées en nombres. Un entier qui dépasse 2^53 reste une chaîne, pour ne
  pas perdre de précision.
- Les autres refus sont les mêmes que pour les autres moteurs (barre oblique inverse, sous-requêtes, `WITH`, `UNION`,
  fenêtres, `FULL JOIN`).
