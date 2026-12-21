/**
 * Quatre domaines sans rapport entre eux, en données synthétiques déterministes (setseed).
 * Colonne : [nom technique, nom métier, type sémantique, type SQL, expression de remplissage].
 * Question : [question, SQL de référence, type de graphique attendu].
 */
const pick = (...values) => `(ARRAY[${values.map((v) => `'${v}'`).join(',')}])[1 + (g * 7 + g / 3) % ${values.length}]`;
const mod = (n) => `1 + (g * 13 + g / 5) % ${n}`;

module.exports = {
  vente: {
    tables: {
      fact_sales: { label: 'Facture Ventes', type: 'fact', rows: 900, columns: [
        ['sale_id', 'Vente Id', 'identifier', 'integer', 'g'], ['product_id', 'Produit Id', 'identifier', 'integer', mod(24)],
        ['store_id', 'Magasin Id', 'identifier', 'integer', mod(5)], ['sale_date', 'Date de vente', 'date', 'date', "DATE '2025-01-05' + (g * 17) % 540"],
        ['quantity', 'Quantité', 'measure', 'integer', '1 + g % 6'], ['total_amount', "Chiffre d'affaires", 'measure', 'numeric', '20 + (g * 37) % 480'],
        ['discount_amount', 'Remise', 'measure', 'numeric', '((g * 37) % 97) / 3.0'] ] },
      dim_product: { label: 'Référentiel Produits', type: 'dimension', rows: 24, columns: [
        ['product_id', 'Produit Id', 'identifier', 'integer', 'g'], ['product_name', 'Nom du produit', 'dimension', 'text', "'Produit ' || g"],
        ['brand', 'Marque', 'dimension', 'text', pick('Atlas', 'Nova', 'Orion', 'Zenith', 'Lumo')],
        ['category', 'Categorie', 'dimension', 'text', "(ARRAY['Mobilier','Mode','Culture'])[1 + g % 3]"] ] },
      dim_store: { label: 'Points de Vente', type: 'dimension', rows: 5, columns: [
        ['store_id', 'Magasin Id', 'identifier', 'integer', 'g'], ['store_name', 'Nom du magasin', 'dimension', 'text', "'Magasin ' || g"], ['region', 'Région', 'dimension', 'text', "(ARRAY['Nord','Sud','Est'])[1 + g % 3]"] ] }
    },
    kpis: [["Chiffre d'affaires", 'SUM(total_amount)'], ['Panier moyen', 'AVG(total_amount)']],
    synonyms: [['ventes', "Chiffre d'affaires"], ['ca', "Chiffre d'affaires"], ['famille', 'category']],
    joins: [['fact_sales', 'product_id', 'dim_product'], ['fact_sales', 'store_id', 'dim_store']],
    questions: [
      ['je veux la répartition des ventes par brand empilé par category', 'SELECT brand, category, SUM(total_amount) FROM fact_sales JOIN dim_product USING (product_id) GROUP BY 1,2', 'stacked_bar'],
      ["évolution mensuelle du chiffre d'affaires en 2025", "SELECT SUM(total_amount) FROM fact_sales WHERE sale_date >= '2025-01-01' AND sale_date < '2026-01-01' GROUP BY date_trunc('month', sale_date)", 'line'],
      ['top 3 des produits par remise accordée', 'SELECT product_name, SUM(discount_amount) FROM fact_sales JOIN dim_product USING (product_id) GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 3', 'bar']
    ]
  },
  hopital: {
    tables: {
      admissions: { label: 'Hospitalisations', type: 'fact', rows: 800, columns: [
        ['admission_id', 'Admission Id', 'identifier', 'integer', 'g'], ['service_id', 'Service Id', 'identifier', 'integer', mod(6)], ['patient_id', 'Patient Id', 'identifier', 'integer', mod(150)],
        ['date_entree', "Date d'entrée", 'date', 'date', "DATE '2024-02-01' + (g * 19) % 700"], ['duree_sejour', 'Durée de séjour (jours)', 'measure', 'integer', '1 + (g * 5) % 17'],
        ['cout_soins', 'Coût des soins', 'measure', 'numeric', '100 + (g * 53) % 2900'], ['mode_entree', "Mode d'entrée", 'dimension', 'text', "(ARRAY['Urgences','Programmée','Transfert'])[1 + (g / 2) % 3]"] ] },
      dim_service: { label: 'Services', type: 'dimension', rows: 6, columns: [
        ['service_id', 'Service Id', 'identifier', 'integer', 'g'], ['nom_service', 'Nom du service', 'dimension', 'text', "(ARRAY['Cardiologie','Neurologie','Pédiatrie','Oncologie','Chirurgie','Gériatrie'])[g]"], ['pole', 'Pôle', 'dimension', 'text', "(ARRAY['Médecine','Chirurgie'])[1 + g % 2]"] ] },
      dim_patient: { label: 'Patients', type: 'dimension', rows: 150, columns: [
        ['patient_id', 'Patient Id', 'identifier', 'integer', 'g'], ['sexe', 'Sexe', 'dimension', 'text', "(ARRAY['F','H'])[1 + g % 2]"], ['tranche_age', "Tranche d'âge", 'dimension', 'text', "(ARRAY['0-17','18-39','40-64','65+'])[1 + g % 4]"] ] }
    },
    kpis: [['Durée moyenne de séjour', 'AVG(duree_sejour)']],
    synonyms: [['DMS', 'Durée moyenne de séjour'], ['filière', 'pole']],
    joins: [['admissions', 'service_id', 'dim_service'], ['admissions', 'patient_id', 'dim_patient']],
    questions: [
      ['quelle est la DMS par service ?', 'SELECT nom_service, AVG(duree_sejour) FROM admissions JOIN dim_service USING (service_id) GROUP BY 1', 'bar'],
      ["nombre d'hospitalisations par tranche d'âge et par sexe", 'SELECT tranche_age, sexe, COUNT(*) FROM admissions JOIN dim_patient USING (patient_id) GROUP BY 1,2', 'grouped_bar'],
      ['coût total des soins des entrées par les urgences en 2025', "SELECT SUM(cout_soins) FROM admissions WHERE mode_entree = 'Urgences' AND date_entree >= '2025-01-01' AND date_entree < '2026-01-01'", 'kpi']
    ]
  },
  rh: {
    tables: {
      employes: { label: 'Employés', type: 'fact', rows: 400, columns: [
        ['matricule', 'Matricule', 'identifier', 'integer', 'g'], ['departement_id', 'Département Id', 'identifier', 'integer', mod(5)], ['genre', 'Genre', 'dimension', 'text', "(ARRAY['Femme','Homme'])[1 + (g / 3) % 2]"],
        ['contrat', 'Type de contrat', 'dimension', 'text', "(ARRAY['CDI','CDD','Alternance'])[1 + (g * 3 / 2) % 3]"], ['salaire_annuel', 'Salaire annuel', 'measure', 'numeric', '24000 + (g * 997) % 52000'],
        ['jours_absence', "Jours d'absence", 'measure', 'integer', '(g * 7) % 23'], ['date_embauche', "Date d'embauche", 'date', 'date', "DATE '2015-03-01' + (g * 31) % 3900"] ] },
      dim_departement: { label: 'Départements', type: 'dimension', rows: 5, columns: [
        ['departement_id', 'Département Id', 'identifier', 'integer', 'g'], ['nom_departement', 'Nom du département', 'dimension', 'text', "(ARRAY['Informatique','Finance','Juridique','Production','Logistique'])[g]"], ['site', 'Site', 'dimension', 'text', "(ARRAY['Rabat','Fès'])[1 + g % 2]"] ] }
    },
    kpis: [['Effectif', 'COUNT(*)']],
    synonyms: [['absentéisme', 'jours_absence'], ['rémunération', 'salaire_annuel']],
    joins: [['employes', 'departement_id', 'dim_departement']],
    questions: [
      ['salaire moyen par département et par genre', 'SELECT nom_departement, genre, AVG(salaire_annuel) FROM employes JOIN dim_departement USING (departement_id) GROUP BY 1,2', 'grouped_bar'],
      ['quels départements dépassent 800 jours d’absence au total ?', 'SELECT nom_departement, SUM(jours_absence) FROM employes JOIN dim_departement USING (departement_id) GROUP BY 1 HAVING SUM(jours_absence) > 800', 'bar'],
      ["nombre d'embauches par année", "SELECT COUNT(*) FROM employes GROUP BY EXTRACT(YEAR FROM date_embauche)", 'line']
    ]
  },
  universite: {
    tables: {
      inscriptions: { label: 'Inscriptions', type: 'fact', rows: 700, columns: [
        ['inscription_id', 'Inscription Id', 'identifier', 'integer', 'g'], ['cours_id', 'Cours Id', 'identifier', 'integer', mod(12)], ['etudiant_id', 'Etudiant Id', 'identifier', 'integer', mod(200)],
        ['annee_universitaire', 'Année universitaire', 'dimension', 'text', "(ARRAY['2023-2024','2024-2025','2025-2026'])[1 + (g / 4) % 3]"], ['note_finale', 'Note finale', 'measure', 'numeric', '4 + ((g * 29) % 160) / 10.0'], ['heures_suivies', 'Heures suivies', 'measure', 'integer', '10 + (g * 3) % 40'] ] },
      dim_cours: { label: 'Cours', type: 'dimension', rows: 12, columns: [
        ['cours_id', 'Cours Id', 'identifier', 'integer', 'g'], ['intitule', 'Intitulé du cours', 'dimension', 'text', "'Cours ' || g"], ['faculte', 'Faculté', 'dimension', 'text', "(ARRAY['Sciences','Lettres','Droit'])[1 + g % 3]"], ['niveau', 'Niveau', 'dimension', 'text', "(ARRAY['Licence','Master'])[1 + (g / 2) % 2]"] ] }
    },
    kpis: [['Moyenne générale', 'AVG(note_finale)']],
    synonyms: [['matière', 'intitule']],
    joins: [['inscriptions', 'cours_id', 'dim_cours']],
    questions: [
      ['les 5 matières avec la meilleure moyenne', 'SELECT intitule, AVG(note_finale) FROM inscriptions JOIN dim_cours USING (cours_id) GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5', 'bar'],
      ['répartition des inscriptions par niveau', 'SELECT niveau, COUNT(*) FROM inscriptions JOIN dim_cours USING (cours_id) GROUP BY 1', 'pie'],
      ["combien d'étudiants différents sont inscrits en faculté de droit ?", "SELECT COUNT(DISTINCT etudiant_id) FROM inscriptions JOIN dim_cours USING (cours_id) WHERE faculte = 'Droit'", 'kpi']
    ]
  }
};

/** Expressions absentes des noms de colonnes : la recherche doit retrouver la bonne colonne par le sens. */
module.exports.paraphrases = [
  ['enseigne du fabricant', 'brand'], ['territoire commercial', 'region'], ['rabais consenti au client', 'discount_amount'], ['recettes encaissées', 'total_amount'],
  ['nombre de nuits passées à l’hôpital', 'duree_sejour'], ['dépenses médicales', 'cout_soins'], ['homme ou femme parmi les malades', 'sexe'], ['comment le malade est arrivé', 'mode_entree'],
  ['paie des collaborateurs', 'salaire_annuel'], ['congés maladie', 'jours_absence'], ['quand la personne a été recrutée', 'date_embauche'], ['CDI ou CDD', 'contrat'],
  ['résultat à l’examen', 'note_finale'], ['temps passé en classe', 'heures_suivies'], ['licence ou master', 'niveau'], ['teacher subject title', 'intitule'],
  ['age group of patients', 'tranche_age'], ['units sold', 'quantity'], ['hospital department', 'nom_service'], ['المنطقة', 'region']
];
