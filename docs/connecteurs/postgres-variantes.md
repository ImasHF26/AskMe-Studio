# Variantes de PostgreSQL (préréglages)

Ces préréglages remplissent le formulaire, puis enregistrent une source de type `postgresql`. Ils utilisent le même
pilote, la même transaction en lecture seule et la même requête : seules les valeurs par défaut changent.

| Préréglage | Port | SSL | Vérifié |
|---|---|---|---|
| Supabase, Neon, Aurora / RDS, Azure Database, Cloud SQL | 5432 | imposé | non : aucun service réel testé |
| TimescaleDB | 5432 | facultatif | non (extension PostgreSQL) |
| CockroachDB | 26257 | imposé | oui, CockroachDB 25.2.32 en local sans SSL : 195/195 dans `connectors.e2e.mjs` |
| Amazon Redshift | 5439 | imposé | non, signalé « compatibilité non vérifiée » |
| YugabyteDB (YSQL) | 5433 | facultatif | non, signalé « compatibilité non vérifiée » |

« SSL imposé » : la case est cochée et ne peut pas être décochée. Pour un certificat non reconnu, fournissez
l'autorité en PEM ; n'acceptez un certificat non vérifié qu'en test.

## CockroachDB

- CockroachDB trie les NULL en premier en ordre croissant, contrairement à PostgreSQL. Le connecteur le détecte
  (`version()`) et règle `null_ordered_last = true` sur chaque nouvelle connexion : les résultats mesurés sont alors
  identiques à PostgreSQL.
- Compte lecteur : `CREATE USER askme_lecteur WITH PASSWORD '…'; GRANT SELECT ON TABLE ventes.public.* TO askme_lecteur;`
- Le profilage passe par metadata-service, comme pour PostgreSQL. Ses clés étrangères ne sont pas lues avec un compte
  lecteur (même limite que PostgreSQL).

## Redshift et YugabyteDB

Ni l'un ni l'autre n'a été essayé. Redshift dérive d'une ancienne version de PostgreSQL : `date_trunc`,
`EXTRACT` et la transaction en lecture seule restent à vérifier avant usage. L'interface affiche « Compatibilité non vérifiée. »
