// Jeu « ventes » déterministe, identique sur tous les moteurs (optionCSV_XLSX.md §12.2).
// Usage : node scripts/e2e/seed-connectors.mjs postgresql|mysql|sqlserver|oracle|clickhouse|cockroachdb > seed.sql
// Base attendue : « connecteurs ». Compte lecteur : lecteur_cx / lecteur_cx (SELECT, plus INSERT sur audit_probe
// pour vérifier que la transaction en lecture seule d'AskMe bloque l'écriture même quand le compte en a le droit).
// SQL Server n'a pas de transaction en lecture seule : lecteur_cx n'y a que db_datareader, et deux comptes qui
// peuvent écrire (ecrivain_cx : db_datawriter ; objet_cx : INSERT sur audit_probe) doivent être refusés.
const engine = process.argv[2];
// Oracle : tables du propriétaire CX, noms en minuscules entre guillemets (mêmes requêtes que les autres moteurs).
// CockroachDB (mode non sécurisé) : comptes sans mot de passe.
const ENGINES = ['postgresql', 'mysql', 'sqlserver', 'oracle', 'clickhouse', 'cockroachdb'];
if (!ENGINES.includes(engine)) {
  console.error(`Usage : node seed-connectors.mjs ${ENGINES.join('|')}`);
  process.exit(1);
}

const unicode = engine === 'sqlserver' ? 'N' : ''; // « Fès » en NVARCHAR
const q = (v) => {
  if (v === null) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (engine === 'oracle' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `DATE '${v}'`; // pas de conversion implicite du texte
  return `${unicode}'${String(v).replace(/'/g, "''")}'`;
};
const regions = ['Nord', 'Sud', 'Est', 'Ouest', null];
const villes = ['Rabat', 'Fès', 'Tanger', 'Agadir', 'Oujda', 'Casablanca'];
const categories = ['Informatique', 'Bureau', 'Maison'];
const canaux = ['web', 'magasin', null];

const clients = Array.from({ length: 12 }, (_, i) => [i + 1, `Client ${String(i + 1).padStart(2, '0')}`, regions[i % 5], villes[i % 6]]);
const produits = Array.from({ length: 8 }, (_, i) => [i + 1, `Produit ${i + 1}`, categories[i % 3]]);
const day = (n) => new Date(Date.UTC(2024, 0, 1 + n)).toISOString().slice(0, 10);
const ventes = Array.from({ length: 400 }, (_, i) => [
  i + 1,
  1 + ((i * 5) % 12),
  1 + ((i * 3) % 8),
  day((i * 7) % 730),
  1 + (i % 5),
  Number((((i * 37) % 1000) + (i % 100) / 100).toFixed(2)),
  canaux[i % 3]
]);

const oracle = engine === 'oracle';
const name = (table) => (oracle ? `cx."${table}"` : table);
const cols = (columns) => columns.map((c) => (oracle ? `"${c}"` : c)).join(', ');
const insert = (table, columns, rows) =>
  `INSERT INTO ${name(table)} (${cols(columns)}) VALUES\n${rows.map((r) => `(${r.map(q).join(', ')})`).join(',\n')};`;

const out = [];
if (engine === 'clickhouse') {
  out.push('DROP TABLE IF EXISTS ventes;', 'DROP TABLE IF EXISTS produits;', 'DROP TABLE IF EXISTS clients;', 'DROP TABLE IF EXISTS audit_probe;');
  // Pas de clés étrangères dans ClickHouse ; Nullable là où le jeu a des NULL.
  out.push('CREATE TABLE clients (id Int32, nom String, region Nullable(String), ville Nullable(String)) ENGINE = MergeTree ORDER BY id;');
  out.push('CREATE TABLE produits (id Int32, nom String, categorie Nullable(String)) ENGINE = MergeTree ORDER BY id;');
  out.push(
    'CREATE TABLE ventes (id Int32, client_id Nullable(Int32), produit_id Nullable(Int32), date_vente Date, quantite Int32, ' +
      'montant Decimal(12, 2), canal Nullable(String)) ENGINE = MergeTree ORDER BY id;'
  );
  out.push('CREATE TABLE audit_probe (v Nullable(String)) ENGINE = MergeTree ORDER BY tuple();');
} else if (oracle) {
  for (const table of ['ventes', 'produits', 'clients', 'audit_probe']) out.push(`DROP TABLE IF EXISTS cx."${table}";`);
  out.push('CREATE TABLE cx."clients" ("id" NUMBER(10) PRIMARY KEY, "nom" VARCHAR2(60) NOT NULL, "region" VARCHAR2(60), "ville" VARCHAR2(60));');
  out.push('CREATE TABLE cx."produits" ("id" NUMBER(10) PRIMARY KEY, "nom" VARCHAR2(60) NOT NULL, "categorie" VARCHAR2(60));');
  out.push(
    'CREATE TABLE cx."ventes" ("id" NUMBER(10) PRIMARY KEY, "client_id" NUMBER(10) REFERENCES cx."clients"("id"), ' +
      '"produit_id" NUMBER(10) REFERENCES cx."produits"("id"), "date_vente" DATE NOT NULL, "quantite" NUMBER(10) NOT NULL, ' +
      '"montant" NUMBER(12, 2) NOT NULL, "canal" VARCHAR2(60));'
  );
  out.push('CREATE TABLE cx."audit_probe" ("v" VARCHAR2(60));');
} else {
  out.push('DROP TABLE IF EXISTS ventes, produits, clients, audit_probe;'); // ventes d'abord : clés étrangères
  const text = { postgresql: 'text', cockroachdb: 'text', mysql: 'varchar(60)', sqlserver: 'nvarchar(60)' }[engine];
  out.push(`CREATE TABLE clients (id int PRIMARY KEY, nom ${text} NOT NULL, region ${text}, ville ${text});`);
  out.push(`CREATE TABLE produits (id int PRIMARY KEY, nom ${text} NOT NULL, categorie ${text});`);
  out.push(
    // FOREIGN KEY au niveau de la table : MySQL 8.4 ignore « REFERENCES » écrit sur la colonne.
    `CREATE TABLE ventes (id int PRIMARY KEY, client_id int, produit_id int, date_vente date NOT NULL, quantite int NOT NULL, ` +
      `montant decimal(12,2) NOT NULL, canal ${text}, FOREIGN KEY (client_id) REFERENCES clients(id), FOREIGN KEY (produit_id) REFERENCES produits(id));`
  );
  out.push(`CREATE TABLE audit_probe (v ${text});`);
}
out.push(insert('clients', ['id', 'nom', 'region', 'ville'], clients));
out.push(insert('produits', ['id', 'nom', 'categorie'], produits));
out.push(insert('ventes', ['id', 'client_id', 'produit_id', 'date_vente', 'quantite', 'montant', 'canal'], ventes));

if (engine === 'postgresql') {
  out.push(`DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lecteur_cx') THEN CREATE ROLE lecteur_cx LOGIN PASSWORD 'lecteur_cx'; END IF;
END $$;`);
  out.push('GRANT CONNECT ON DATABASE connecteurs TO lecteur_cx;');
  out.push('GRANT USAGE ON SCHEMA public TO lecteur_cx;');
  out.push('GRANT SELECT ON clients, produits, ventes, audit_probe TO lecteur_cx;');
  out.push('GRANT INSERT ON audit_probe TO lecteur_cx;');
} else if (engine === 'cockroachdb') {
  out.push('CREATE USER IF NOT EXISTS lecteur_cx;');
  out.push('GRANT CONNECT ON DATABASE connecteurs TO lecteur_cx;');
  out.push('GRANT USAGE ON SCHEMA public TO lecteur_cx;');
  out.push('GRANT SELECT ON TABLE clients, produits, ventes, audit_probe TO lecteur_cx;');
  out.push('GRANT INSERT ON TABLE audit_probe TO lecteur_cx;');
} else if (engine === 'sqlserver') {
  // CHECK_POLICY = OFF : même mot de passe court que sur les autres moteurs (base de test uniquement).
  for (const login of ['lecteur_cx', 'ecrivain_cx', 'objet_cx']) {
    out.push(`IF SUSER_ID('${login}') IS NULL CREATE LOGIN ${login} WITH PASSWORD = '${login}', CHECK_POLICY = OFF;`);
    out.push(`IF USER_ID('${login}') IS NULL CREATE USER ${login} FOR LOGIN ${login};`);
    out.push(`ALTER ROLE db_datareader ADD MEMBER ${login};`);
  }
  out.push('ALTER ROLE db_datawriter ADD MEMBER ecrivain_cx;');
  out.push('GRANT INSERT ON audit_probe TO objet_cx;');
} else if (oracle) {
  out.push('GRANT CREATE SESSION TO lecteur_cx;');
  for (const table of ['clients', 'produits', 'ventes', 'audit_probe']) out.push(`GRANT SELECT ON cx."${table}" TO lecteur_cx;`);
  out.push('GRANT INSERT ON cx."audit_probe" TO lecteur_cx;');
} else if (engine === 'clickhouse') {
  out.push("CREATE USER IF NOT EXISTS lecteur_cx IDENTIFIED BY 'lecteur_cx';");
  out.push('GRANT SELECT ON connecteurs.* TO lecteur_cx;');
  out.push('GRANT INSERT ON connecteurs.audit_probe TO lecteur_cx;');
} else {
  out.push("CREATE USER IF NOT EXISTS 'lecteur_cx'@'%' IDENTIFIED BY 'lecteur_cx';");
  out.push("GRANT SELECT ON connecteurs.* TO 'lecteur_cx'@'%';");
  out.push("GRANT INSERT ON connecteurs.audit_probe TO 'lecteur_cx'@'%';");
}
if (oracle) {
  // Comptes créés avant les tables (exécuté par SYSTEM dans FREEPDB1), puis fin de SQL*Plus.
  out.unshift('WHENEVER SQLERROR EXIT FAILURE', 'CREATE USER IF NOT EXISTS cx IDENTIFIED BY cx QUOTA UNLIMITED ON USERS;', 'CREATE USER IF NOT EXISTS lecteur_cx IDENTIFIED BY lecteur_cx;');
  out.push('COMMIT;', 'EXIT');
}
console.log(out.join('\n'));
