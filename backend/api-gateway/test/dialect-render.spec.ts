import { DialectError } from '../src/connectors/connector';
import { renderSql } from '../src/connectors/dialect/render';

// Tests « golden » du traducteur (optionCSV_XLSX.md §12.1) : AskMe-SQL → SQL attendu par moteur.
const mysql = (sql: string) => renderSql(sql, 'mysql');

describe('Traducteur de dialecte — PostgreSQL', () => {
  it('rend l’AskMe-SQL à l’identique', () => {
    const sql = `SELECT date_trunc('month', "d") AS period, SUM("x") AS "t" FROM "s"."t" WHERE "c" ILIKE 'a' GROUP BY period ORDER BY period DESC LIMIT 24;`;
    expect(renderSql(sql, 'postgresql')).toBe(sql);
  });
});

describe('Traducteur de dialecte — MySQL / MariaDB', () => {
  it('agrégat simple, identifiants entre accents graves', () => {
    expect(mysql('SELECT SUM("total_amount") AS "revenue" FROM "orders" LIMIT 1;')).toBe(
      'SELECT SUM(`total_amount`) AS `revenue` FROM `orders` LIMIT 1'
    );
  });

  it('GROUP BY sur une dimension, tri avec les NULL placés comme en PostgreSQL', () => {
    expect(mysql('SELECT "status" AS "status", SUM("a") AS "revenue" FROM "orders" GROUP BY "status" ORDER BY "revenue" DESC LIMIT 20')).toBe(
      'SELECT `status` AS `status`, SUM(`a`) AS `revenue` FROM `orders` GROUP BY `status` ORDER BY (SUM(`a`) IS NULL) DESC, `revenue` DESC LIMIT 20'
    );
    expect(mysql('SELECT "a" AS "a" FROM "t" ORDER BY "a" ASC NULLS FIRST LIMIT 5')).toBe(
      'SELECT `a` AS `a` FROM `t` ORDER BY (`a` IS NULL) DESC, `a` ASC LIMIT 5'
    );
    expect(mysql('SELECT "a" AS "a" FROM "t" ORDER BY 1 LIMIT 5')).toBe('SELECT `a` AS `a` FROM `t` ORDER BY (`a` IS NULL) ASC, 1 ASC LIMIT 5');
    expect(mysql('SELECT * FROM "t" ORDER BY 1 LIMIT 5')).toBe('SELECT * FROM `t` ORDER BY 1 ASC LIMIT 5');
  });

  it.each([
    ['day', 'DATE(`d`)'],
    ['week', 'DATE_SUB(DATE(`d`), INTERVAL WEEKDAY(`d`) DAY)'],
    ['month', "CAST(DATE_FORMAT(`d`, '%Y-%m-01') AS DATE)"],
    ['quarter', '(MAKEDATE(YEAR(`d`), 1) + INTERVAL (QUARTER(`d`) - 1) QUARTER)'],
    ['year', 'MAKEDATE(YEAR(`d`), 1)']
  ])('série temporelle : date_trunc(%s)', (unit, expected) => {
    expect(mysql(`SELECT date_trunc('${unit}', "d") AS period, COUNT(*) AS n FROM "t" GROUP BY period ORDER BY period DESC LIMIT 24`)).toBe(
      `SELECT ${expected} AS \`period\`, COUNT(*) AS \`n\` FROM \`t\` GROUP BY \`period\` ORDER BY (\`period\` IS NULL) DESC, \`period\` DESC LIMIT 24`
    );
  });

  it('ILIKE et NOT ILIKE → LOWER(…) LIKE LOWER(…)', () => {
    expect(mysql(`SELECT COUNT(*) AS n FROM "t" WHERE "t"."c" ILIKE '%Mai%' AND "d" NOT ILIKE 'x' LIMIT 1`)).toBe(
      "SELECT COUNT(*) AS `n` FROM `t` WHERE ((LOWER(`t`.`c`) LIKE LOWER('%Mai%')) AND (LOWER(`d`) NOT LIKE LOWER('x'))) LIMIT 1"
    );
  });

  it('jointure qualifiée par schéma', () => {
    expect(
      mysql(
        'SELECT "dw"."p"."nom" AS "nom", SUM("dw"."f"."q") AS "q" FROM "dw"."f" JOIN "dw"."p" ON "dw"."f"."sk" = "dw"."p"."sk" LEFT JOIN "dw"."c" AS c ON c.id = "dw"."f"."cid" GROUP BY "dw"."p"."nom" LIMIT 10'
      )
    ).toBe(
      'SELECT `dw`.`p`.`nom` AS `nom`, SUM(`dw`.`f`.`q`) AS `q` FROM `dw`.`f` INNER JOIN `dw`.`p` ON (`dw`.`f`.`sk` = `dw`.`p`.`sk`) LEFT JOIN `dw`.`c` AS `c` ON (`c`.`id` = `dw`.`f`.`cid`) GROUP BY `dw`.`p`.`nom` LIMIT 10'
    );
  });

  it('HAVING, ROUND à 1 argument, CAST, COUNT(DISTINCT), CASE, COALESCE/NULLIF', () => {
    expect(
      mysql(
        `SELECT ROUND(AVG(CAST("a" AS numeric))) AS r, COUNT(DISTINCT "b") AS n, CASE WHEN "a" > 1 THEN 'x' ELSE 'y' END AS k, COALESCE(NULLIF("b", 0), 1) AS z, "a"::integer AS i FROM "t" GROUP BY k HAVING SUM("a") > 10 LIMIT 5`
      )
    ).toBe(
      "SELECT ROUND(AVG(CAST(`a` AS DECIMAL(38, 10)))) AS `r`, COUNT(DISTINCT `b`) AS `n`, (CASE WHEN (`a` > 1) THEN 'x' ELSE 'y' END) AS `k`, COALESCE(NULLIF(`b`, 0), 1) AS `z`, CAST(`a` AS SIGNED) AS `i` FROM `t` GROUP BY `k` HAVING (SUM(`a`) > 10) LIMIT 5"
    );
  });

  it('EXTRACT, BETWEEN, IN, IS NOT NULL, NOT, concaténation, OFFSET', () => {
    expect(
      mysql(
        `SELECT EXTRACT(YEAR FROM "d") AS y, EXTRACT(WEEK FROM "d") AS w, "a" || "b" AS s FROM "t" WHERE "d" BETWEEN '2025-01-01' AND '2025-12-31' AND "e" IN (1, 2) AND "f" IS NOT NULL AND NOT ("g" = 'z') LIMIT 5 OFFSET 2`
      )
    ).toBe(
      "SELECT EXTRACT(YEAR FROM `d`) AS `y`, WEEK(`d`, 3) AS `w`, CONCAT(`a`, `b`) AS `s` FROM `t` WHERE (((`d` BETWEEN '2025-01-01' AND '2025-12-31') AND ((`e` IN (1, 2)) AND (`f` IS NOT NULL))) AND (NOT (`g` = 'z'))) LIMIT 5 OFFSET 2"
    );
  });

  it('chaînes : apostrophe doublée conservée, identifiant avec accent grave échappé', () => {
    expect(mysql(`SELECT COUNT(*) AS n FROM "t" WHERE "nom" = 'O''Brien' LIMIT 1`)).toBe(
      "SELECT COUNT(*) AS `n` FROM `t` WHERE (`nom` = 'O''Brien') LIMIT 1"
    );
    expect(mysql('SELECT "a`b" AS "x" FROM "t" LIMIT 1')).toBe('SELECT `a``b` AS `x` FROM `t` LIMIT 1');
  });

  it.each([
    ['sous-requête', 'SELECT a FROM (SELECT a FROM t) s LIMIT 1'],
    ['UNION', 'SELECT a FROM t UNION SELECT b FROM u LIMIT 1'],
    ['fonction inconnue', 'SELECT lower(a) AS a FROM t LIMIT 1'],
    ['FULL JOIN', 'SELECT a FROM t FULL JOIN u ON t.x = u.x LIMIT 1'],
    ['fenêtrage', 'SELECT ROW_NUMBER() OVER () AS r FROM t LIMIT 1'],
    ['granularité inconnue', "SELECT date_trunc('hour', d) AS h FROM t LIMIT 1"],
    ['barre oblique inverse', "SELECT a FROM t WHERE b = 'a\\b' LIMIT 1"],
    ['plusieurs requêtes', 'SELECT a FROM t LIMIT 1; SELECT b FROM u LIMIT 1']
  ])('refuse : %s', (_name, sql) => {
    expect(() => mysql(sql)).toThrow(DialectError);
  });

  it('conversion « :: » sur une colonne entre guillemets, seule ou dans une expression', () => {
    expect(mysql('SELECT "a"::numeric AS "x", SUM("b")::numeric / NULLIF(COUNT(*), 0) AS "m" FROM "t" LIMIT 1')).toBe(
      'SELECT CAST(`a` AS DECIMAL(38, 10)) AS `x`, (CAST(SUM(`b`) AS DECIMAL(38, 10)) / NULLIF(COUNT(*), 0)) AS `m` FROM `t` LIMIT 1'
    );
  });

  it('refuse un moteur sans traducteur', () => {
    expect(() => renderSql('SELECT 1', 'oracle' as never)).toThrow(DialectError);
  });
});
