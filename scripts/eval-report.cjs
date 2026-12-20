// Calculs du rapport d'évaluation (V3-4) : tables d'un SQL, tables retrouvées par la recherche, rappel et précision.

/** Tables citées après FROM / JOIN (dernier segment du nom, sans guillemets). Les chaînes sont ignorées. */
function sqlTables(sql) {
  const text = String(sql || '').replace(/'(?:[^']|'')*'/g, "''");
  const found = new Set();
  const pattern = /\b(?:from|join)\s+((?:"[^"]+"|[a-zA-Z_][\w$]*)(?:\s*\.\s*(?:"[^"]+"|[a-zA-Z_][\w$]*))*)/gi;
  for (const match of text.matchAll(pattern)) {
    const last = match[1].split('.').pop().trim().replace(/^"|"$/g, '');
    if (last) found.add(last.toLowerCase());
  }
  return [...found];
}

/** Tables désignées par les résultats de la recherche sémantique (les KPI et synonymes n'en désignent pas). */
function hitTables(hits) {
  const found = new Set();
  for (const hit of hits || []) {
    const name = hit.entityType === 'table' ? hit.metadata?.technicalName : hit.metadata?.tableTechnicalName;
    if (name) found.add(String(name).toLowerCase());
  }
  return [...found];
}

/** Rappel = attendues trouvées / attendues ; précision = trouvées attendues / trouvées (null si rien trouvé). */
function recallPrecision(expected, found) {
  if (!expected || !expected.length) return null;
  const want = new Set(expected.map((t) => String(t).toLowerCase()));
  const hit = found.filter((t) => want.has(t)).length;
  return { recall: hit / want.size, precision: found.length ? hit / found.length : null };
}

module.exports = { sqlTables, hitTables, recallPrecision };
