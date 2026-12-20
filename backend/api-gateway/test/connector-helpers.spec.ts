import { BadRequestException } from '@nestjs/common';
import { snowflakeAccount, snowflakeName, snowflakeWriteGrant } from '../src/connectors/engines/snowflake.connector';
import { normalizeBigQueryValue } from '../src/connectors/engines/bigquery.connector';
import { normalizeClickHouseRow } from '../src/connectors/engines/clickhouse.connector';

// Snowflake et BigQuery ne sont pas testés sur un vrai service : ces fonctions pures sont leur seule vérification locale.
describe('Snowflake : validation des paramètres', () => {
  it('accepte les identifiants de compte usuels et refuse le reste', () => {
    expect(snowflakeAccount(' monorga-moncompte ')).toBe('monorga-moncompte');
    expect(snowflakeAccount('xy12345.eu-west-1.aws')).toBe('xy12345.eu-west-1.aws');
    for (const bad of ['', 'a/b', 'evil.com/x', 'a.b.c.d', 'compte"']) {
      expect(() => snowflakeAccount(bad)).toThrow(BadRequestException);
    }
  });

  it('refuse un nom d\'objet qui demanderait des guillemets', () => {
    expect(snowflakeName('LECTEUR_ROLE', 'rôle')).toBe('LECTEUR_ROLE');
    for (const bad of ['', '1abc', 'a b', 'a;DROP', 'a"b']) expect(() => snowflakeName(bad, 'rôle')).toThrow(BadRequestException);
  });

  it('signale un privilège d\'écriture, ignore la lecture et les rôles hérités', () => {
    const read = [
      { privilege: 'USAGE', granted_on: 'WAREHOUSE', name: 'WH' },
      { privilege: 'SELECT', granted_on: 'TABLE', name: 'DB.S.VENTES' },
      { privilege: 'USAGE', granted_on: 'ROLE', name: 'AUTRE' }
    ];
    expect(snowflakeWriteGrant(read)).toBeUndefined();
    expect(snowflakeWriteGrant([...read, { privilege: 'INSERT', granted_on: 'TABLE', name: 'DB.S.VENTES' }])).toBe('INSERT sur TABLE DB.S.VENTES');
    expect(snowflakeWriteGrant([{ privilege: 'OWNERSHIP', granted_on: 'SCHEMA', name: 'DB.S' }])).toContain('OWNERSHIP');
  });
});

describe('BigQuery : normalisation des valeurs', () => {
  it('convertit dates, horodatages et nombres', () => {
    expect(normalizeBigQueryValue({ value: '2025-03-01' })).toBe('2025-03-01T00:00:00.000Z');
    expect(normalizeBigQueryValue({ value: '2025-03-01T10:20:30.5' })).toBe('2025-03-01T10:20:30.500Z');
    expect(normalizeBigQueryValue({ value: '2025-03-01T10:20:30.000Z' })).toBe('2025-03-01T10:20:30.000Z');
    expect(normalizeBigQueryValue({ value: '12.50' })).toBe(12.5);
    expect(normalizeBigQueryValue({ value: 'texte' })).toBe('texte');
    expect(normalizeBigQueryValue({ toFixed: () => '', toString: () => '3.25' })).toBe(3.25);
    expect(normalizeBigQueryValue(null)).toBeNull();
    expect(normalizeBigQueryValue(7)).toBe(7);
  });
});

describe('ClickHouse : normalisation des lignes', () => {
  it('suit les types déclarés, NULL compris', () => {
    const row = normalizeClickHouseRow(
      { n: '42', big: '18446744073709551615', m: '12.5', d: '2025-03-01', t: '2025-03-01 10:20:30.000', z: null, s: '7' },
      [
        { name: 'n', type: 'UInt64' },
        { name: 'big', type: 'UInt64' },
        { name: 'm', type: 'Nullable(Decimal(38, 10))' },
        { name: 'd', type: 'Date' },
        { name: 't', type: "DateTime64(3, 'UTC')" },
        { name: 'z', type: 'Nullable(Int64)' },
        { name: 's', type: 'String' }
      ]
    );
    expect(row).toEqual({ n: 42, big: '18446744073709551615', m: 12.5, d: '2025-03-01T00:00:00.000Z', t: '2025-03-01T10:20:30.000Z', z: null, s: '7' });
  });
});
