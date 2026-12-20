// Jeu « ventes » déterministe, identique sur tous les moteurs (optionCSV_XLSX.md §12.2).
// Usage : node scripts/e2e/seed-connectors.mjs postgresql|mysql|sqlserver > seed.sql
// Base attendue : « connecteurs ». Compte lecteur : lecteur_cx / lecteur_cx (SELECT, plus INSERT sur audit_probe
// pour vérifier que la transaction en lecture seule d'AskMe bloque l'écriture même quand le compte en a le droit).
// SQL Server n'a pas de transaction en lecture seule : lecteur_cx n'y a que db_datareader, et deux comptes qui
// peuvent écrire (ecrivain_cx : db_datawriter ; objet_cx : INSERT sur audit_probe) doivent être refusés.
const engine = process.argv[2];
if (!['postgresql', 'mysql', 'sqlserver'].includes(engine)) {
  console.error('Usage : node seed-connectors.mjs postgresql|mysql|sqlserver');
  process.exit(1);
}

const unicode = engine === 'sqlserver' ? 'N' : ''; // « Fès » en NVARCHAR
const q = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `${unicode}'${String(v).replace(/'/g, "''")}'`);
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

const insert = (table, columns, rows) =>
  `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${rows.map((r) => `(${r.map(q).join(', ')})`).join(',\n')};`;

const out = [];
out.push('DROP TABLE IF EXISTS ventes, produits, clients, audit_probe;'); // ventes d'abord : clés étrangères
const text = { postgresql: 'text', mysql: 'varchar(60)', sqlserver: 'nvarchar(60)' }[engine];
out.push(`CREATE TABLE clients (id int PRIMARY KEY, nom ${text} NOT NULL, region ${text}, ville ${text});`);
out.push(`CREATE TABLE produits (id int PRIMARY KEY, nom ${text} NOT NULL, categorie ${text});`);
out.push(
  // FOREIGN KEY au niveau de la table : MySQL 8.4 ignore « REFERENCES » écrit sur la colonne.
  `CREATE TABLE ventes (id int PRIMARY KEY, client_id int, produit_id int, date_vente date NOT NULL, quantite int NOT NULL, ` +
    `montant decimal(12,2) NOT NULL, canal ${text}, FOREIGN KEY (client_id) REFERENCES clients(id), FOREIGN KEY (produit_id) REFERENCES produits(id));`
);
out.push(`CREATE TABLE audit_probe (v ${text});`);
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
} else if (engine === 'sqlserver') {
  // CHECK_POLICY = OFF : même mot de passe court que sur les autres moteurs (base de test uniquement).
  for (const login of ['lecteur_cx', 'ecrivain_cx', 'objet_cx']) {
    out.push(`IF SUSER_ID('${login}') IS NULL CREATE LOGIN ${login} WITH PASSWORD = '${login}', CHECK_POLICY = OFF;`);
    out.push(`IF USER_ID('${login}') IS NULL CREATE USER ${login} FOR LOGIN ${login};`);
    out.push(`ALTER ROLE db_datareader ADD MEMBER ${login};`);
  }
  out.push('ALTER ROLE db_datawriter ADD MEMBER ecrivain_cx;');
  out.push('GRANT INSERT ON audit_probe TO objet_cx;');
} else {
  out.push("CREATE USER IF NOT EXISTS 'lecteur_cx'@'%' IDENTIFIED BY 'lecteur_cx';");
  out.push("GRANT SELECT ON connecteurs.* TO 'lecteur_cx'@'%';");
  out.push("GRANT INSERT ON connecteurs.audit_probe TO 'lecteur_cx'@'%';");
}
console.log(out.join('\n'));
