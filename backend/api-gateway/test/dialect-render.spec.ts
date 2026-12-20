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
    expect(() => renderSql('SELECT 1', 'db2' as never)).toThrow(DialectError);
  });
});

describe('Traducteur de dialecte — SQL Server (T-SQL)', () => {
  const tsql = (sql: string) => renderSql(sql, 'sqlserver');

  it('LIMIT → TOP, identifiants entre crochets', () => {
    expect(tsql('SELECT SUM("total_amount") AS "revenue" FROM "dbo"."orders" LIMIT 1;')).toBe(
      'SELECT TOP (1) SUM([total_amount]) AS [revenue] FROM [dbo].[orders]'
    );
    expect(tsql(`SELECT "we]ird" AS "x" FROM "t" WHERE "n" = 'O''Brien' LIMIT 1`)).toBe(
      "SELECT TOP (1) [we]]ird] AS [x] FROM [t] WHERE ([n] = N'O''Brien')"
    );
  });

  it('GROUP BY par alias → expression, NULL triés comme en PostgreSQL', () => {
    expect(tsql(`SELECT date_trunc('month', "d") AS period, COUNT(*) AS n FROM "t" GROUP BY period ORDER BY period DESC LIMIT 24`)).toBe(
      'SELECT TOP (24) DATEFROMPARTS(YEAR([d]), MONTH([d]), 1) AS [period], COUNT(*) AS [n] FROM [t] ' +
        'GROUP BY DATEFROMPARTS(YEAR([d]), MONTH([d]), 1) ' +
        'ORDER BY CASE WHEN DATEFROMPARTS(YEAR([d]), MONTH([d]), 1) IS NULL THEN 1 ELSE 0 END DESC, [period] DESC'
    );
    expect(tsql('SELECT "status" AS "status", SUM("a") AS "revenue" FROM "orders" GROUP BY "status" ORDER BY "revenue" DESC LIMIT 20')).toBe(
      'SELECT TOP (20) [status] AS [status], SUM([a]) AS [revenue] FROM [orders] GROUP BY [status] ' +
        'ORDER BY CASE WHEN SUM([a]) IS NULL THEN 1 ELSE 0 END DESC, [revenue] DESC'
    );
  });

  it('GROUP BY par position → expression ; EXTRACT → DATEPART (semaine ISO)', () => {
    expect(tsql('SELECT EXTRACT(YEAR FROM "d") AS y, EXTRACT(WEEK FROM "d") AS w, COUNT(*) AS n FROM "t" GROUP BY 1, 2 ORDER BY 1 LIMIT 5')).toBe(
      'SELECT TOP (5) DATEPART(year, [d]) AS [y], DATEPART(iso_week, [d]) AS [w], COUNT(*) AS [n] FROM [t] ' +
        'GROUP BY DATEPART(year, [d]), DATEPART(iso_week, [d]) ORDER BY CASE WHEN DATEPART(year, [d]) IS NULL THEN 1 ELSE 0 END ASC, 1 ASC'
    );
  });

  it.each([
    ['day', 'CAST([d] AS DATE)'],
    ['week', 'DATEADD(day, -((DATEPART(weekday, [d]) + @@DATEFIRST - 2) % 7), CAST([d] AS DATE))'],
    ['month', 'DATEFROMPARTS(YEAR([d]), MONTH([d]), 1)'],
    ['quarter', 'DATEFROMPARTS(YEAR([d]), (DATEPART(quarter, [d]) - 1) * 3 + 1, 1)'],
    ['year', 'DATEFROMPARTS(YEAR([d]), 1, 1)']
  ])('série temporelle : date_trunc(%s)', (unit, expected) => {
    expect(tsql(`SELECT date_trunc('${unit}', "d") AS period, SUM("x") AS t FROM "s" GROUP BY period LIMIT 10`)).toBe(
      `SELECT TOP (10) ${expected} AS [period], SUM([x]) AS [t] FROM [s] GROUP BY ${expected}`
    );
  });

  it('ROUND à 1 argument, AVG décimal, CAST, ILIKE, concaténation, littéraux Unicode et date', () => {
    expect(
      tsql(`SELECT ROUND(AVG("a")) AS r, CAST("b" AS numeric) AS c, "x" || "y" AS s FROM "t" WHERE "c" ILIKE '%fès%' AND "d" >= DATE '2024-01-01' LIMIT 3`)
    ).toBe(
      'SELECT TOP (3) ROUND(AVG(CAST([a] AS FLOAT)), 0) AS [r], CAST([b] AS DECIMAL(38, 10)) AS [c], (CASE WHEN [x] IS NULL OR [y] IS NULL THEN NULL ELSE CONCAT([x], [y]) END) AS [s] FROM [t] ' +
        "WHERE ((LOWER([c]) LIKE LOWER(N'%fès%')) AND ([d] >= CAST(N'2024-01-01' AS DATE)))"
    );
  });

  it('OFFSET → OFFSET … FETCH (ORDER BY imposé), DISTINCT TOP', () => {
    expect(tsql('SELECT "a" AS "a" FROM "t" ORDER BY "a" LIMIT 5 OFFSET 10')).toBe(
      'SELECT [a] AS [a] FROM [t] ORDER BY CASE WHEN [a] IS NULL THEN 1 ELSE 0 END ASC, [a] ASC OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY'
    );
    expect(tsql('SELECT "a" FROM "t" LIMIT 5 OFFSET 10')).toBe('SELECT [a] FROM [t] ORDER BY (SELECT NULL) OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY');
    expect(tsql('SELECT DISTINCT "a" AS "a" FROM "t" ORDER BY "a" LIMIT 5')).toBe('SELECT DISTINCT TOP (5) [a] AS [a] FROM [t] ORDER BY [a] ASC');
  });

  it.each([
    ['littéral booléen', 'SELECT COUNT(*) AS n FROM "t" WHERE "actif" = TRUE LIMIT 1'],
    ['GROUP BY sur un agrégat', 'SELECT "a" AS a, COUNT(*) AS n FROM "t" GROUP BY 2 LIMIT 1'],
    ['sous-requête', 'SELECT COUNT(*) AS n FROM (SELECT "a" FROM "t") AS s LIMIT 1']
  ])('refuse : %s', (_label, sql) => {
    expect(() => tsql(sql)).toThrow(DialectError);
  });
});

// Même requête « série + jointure + filtre + NULL » sur les moteurs des lots 4 et 5.
const SERIES = `SELECT date_trunc('quarter', "v"."d") AS period, SUM("v"."m") AS "total" FROM "s"."ventes" AS "v" LEFT JOIN "s"."clients" AS "c" ON "v"."cid" = "c"."id" WHERE "c"."nom" ILIKE '%o''b%' AND "v"."d" >= DATE '2024-01-01' GROUP BY period ORDER BY period DESC LIMIT 10 OFFSET 5`;
const MISC = `SELECT EXTRACT(WEEK FROM "d") AS w, EXTRACT(QUARTER FROM "d") AS q, "a" || "b" AS s, "n" % 3 AS r, ROUND(CAST("x" AS numeric), 2) AS x FROM "t" GROUP BY 1, 2, 3, 4, 5 ORDER BY 1 LIMIT 3`;

describe('Traducteur de dialecte — Oracle', () => {
  const oracle = (sql: string) => renderSql(sql, 'oracle');
  it('TRUNC, GROUP BY par expression, alias de table sans AS, NULLS natif, OFFSET … FETCH', () => {
    expect(oracle(SERIES)).toBe(
      `SELECT TRUNC("v"."d", 'Q') AS "period", SUM("v"."m") AS "total" FROM "s"."ventes" "v" LEFT JOIN "s"."clients" "c" ON ("v"."cid" = "c"."id") ` +
        `WHERE ((LOWER("c"."nom") LIKE LOWER('%o''b%')) AND ("v"."d" >= DATE '2024-01-01')) GROUP BY TRUNC("v"."d", 'Q') ` +
        'ORDER BY "period" DESC NULLS FIRST OFFSET 5 ROWS FETCH NEXT 10 ROWS ONLY'
    );
  });
  it('semaine ISO, trimestre, concaténation NULL comme PostgreSQL, MOD, CAST', () => {
    expect(oracle(MISC)).toBe(
      `SELECT TO_NUMBER(TO_CHAR("d", 'IW')) AS "w", TO_NUMBER(TO_CHAR("d", 'Q')) AS "q", ` +
        '(CASE WHEN "a" IS NULL OR "b" IS NULL THEN NULL ELSE "a" || "b" END) AS "s", MOD("n", 3) AS "r", ROUND(CAST("x" AS NUMBER), 2) AS "x" FROM "t" ' +
        `GROUP BY TO_NUMBER(TO_CHAR("d", 'IW')), TO_NUMBER(TO_CHAR("d", 'Q')), (CASE WHEN "a" IS NULL OR "b" IS NULL THEN NULL ELSE "a" || "b" END), MOD("n", 3), ROUND(CAST("x" AS NUMBER), 2) ` +
        'ORDER BY 1 ASC NULLS LAST FETCH FIRST 3 ROWS ONLY'
    );
  });
  it.each(['day:DD', 'week:IW', 'month:MM', 'year:YYYY'])('date_trunc %s', (pair) => {
    const [unit, format] = pair.split(':');
    expect(oracle(`SELECT date_trunc('${unit}', "d") AS p FROM "t" LIMIT 1`)).toBe(`SELECT TRUNC("d", '${format}') AS "p" FROM "t" FETCH FIRST 1 ROWS ONLY`);
  });
  it('refuse les littéraux booléens', () => {
    expect(() => oracle('SELECT COUNT(*) AS n FROM "t" WHERE "a" = TRUE LIMIT 1')).toThrow(DialectError);
  });
});

describe('Traducteur de dialecte — ClickHouse', () => {
  const ch = (sql: string) => renderSql(sql, 'clickhouse');
  it('fonctions de date, NULLS natif, LIMIT/OFFSET, littéral date', () => {
    expect(ch(SERIES)).toBe(
      'SELECT toStartOfQuarter(`v`.`d`) AS `period`, SUM(`v`.`m`) AS `total` FROM `s`.`ventes` AS `v` LEFT JOIN `s`.`clients` AS `c` ON (`v`.`cid` = `c`.`id`) ' +
        "WHERE ((LOWER(`c`.`nom`) LIKE LOWER('%o''b%')) AND (`v`.`d` >= toDate('2024-01-01'))) GROUP BY `period` " +
        'ORDER BY `period` DESC NULLS FIRST LIMIT 10 OFFSET 5'
    );
  });
  it('toISOWeek, toQuarter, ||, %, CAST Decimal', () => {
    expect(ch(MISC)).toBe(
      'SELECT toISOWeek(`d`) AS `w`, toQuarter(`d`) AS `q`, (`a` || `b`) AS `s`, (`n` % 3) AS `r`, round(CAST(`x` AS Decimal(38, 10)), 2) AS `x` FROM `t` ' +
        'GROUP BY 1, 2, 3, 4, 5 ORDER BY 1 ASC NULLS LAST LIMIT 3'
    );
  });
  it.each(['day:toDate', 'week:toMonday', 'month:toStartOfMonth', 'year:toStartOfYear'])('date_trunc %s', (pair) => {
    const [unit, fn] = pair.split(':');
    expect(ch(`SELECT date_trunc('${unit}', "d") AS p FROM "t" LIMIT 1`)).toBe(`SELECT ${fn}(\`d\`) AS \`p\` FROM \`t\` LIMIT 1`);
  });
});

describe('Traducteur de dialecte — Snowflake', () => {
  const sf = (sql: string) => renderSql(sql, 'snowflake');
  it('quasi identique à PostgreSQL, NULLS explicite', () => {
    expect(sf(SERIES)).toBe(
      `SELECT DATE_TRUNC('QUARTER', "v"."d") AS "period", SUM("v"."m") AS "total" FROM "s"."ventes" AS "v" LEFT JOIN "s"."clients" AS "c" ON ("v"."cid" = "c"."id") ` +
        `WHERE ((LOWER("c"."nom") LIKE LOWER('%o''b%')) AND ("v"."d" >= DATE '2024-01-01')) GROUP BY "period" ` +
        'ORDER BY "period" DESC NULLS FIRST LIMIT 10 OFFSET 5'
    );
  });
  it('WEEKISO, CAST NUMBER', () => {
    expect(sf(MISC)).toBe(
      'SELECT WEEKISO("d") AS "w", EXTRACT(QUARTER FROM "d") AS "q", ("a" || "b") AS "s", ("n" % 3) AS "r", ROUND(CAST("x" AS NUMBER(38, 10)), 2) AS "x" FROM "t" ' +
        'GROUP BY 1, 2, 3, 4, 5 ORDER BY 1 ASC NULLS LAST LIMIT 3'
    );
  });
});

describe('Traducteur de dialecte — BigQuery', () => {
  const bq = (sql: string) => renderSql(sql, 'bigquery');
  it('TIMESTAMP_TRUNC, apostrophe échappée, NULLS explicite', () => {
    expect(bq(SERIES)).toBe(
      'SELECT TIMESTAMP_TRUNC(CAST(`v`.`d` AS TIMESTAMP), QUARTER) AS `period`, SUM(`v`.`m`) AS `total` FROM `s`.`ventes` AS `v` LEFT JOIN `s`.`clients` AS `c` ON (`v`.`cid` = `c`.`id`) ' +
        "WHERE ((LOWER(`c`.`nom`) LIKE LOWER('%o\\'b%')) AND (`v`.`d` >= DATE '2024-01-01')) GROUP BY `period` " +
        'ORDER BY `period` DESC NULLS FIRST LIMIT 10 OFFSET 5'
    );
  });
  it('ISOWEEK, CONCAT, MOD, NUMERIC', () => {
    expect(bq(MISC)).toBe(
      'SELECT EXTRACT(ISOWEEK FROM `d`) AS `w`, EXTRACT(QUARTER FROM `d`) AS `q`, CONCAT(`a`, `b`) AS `s`, MOD(`n`, 3) AS `r`, ROUND(CAST(`x` AS NUMERIC), 2) AS `x` FROM `t` ' +
        'GROUP BY 1, 2, 3, 4, 5 ORDER BY 1 ASC NULLS LAST LIMIT 3'
    );
  });
});
