/**
 * Contract eval runner — executes every fixture case in
 * evals/query-contract-cases.json against the deterministic Phase-1 engine
 * (validateContract -> buildSql -> resolveVisualization) compiled in
 * backend/libs/common/dist.
 *
 * Also enforces the domain-genericity guard (spec section 5, rule 1): the
 * engine sources must not contain sector vocabulary.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const distIndex = path.join(root, 'backend/libs/common/dist/index.js');
const contractsDir = path.join(root, 'backend/libs/common/src/contracts');

const {
  validateContract,
  buildSql,
  resolveVisualization
} = require(distIndex);

const fixtures = JSON.parse(
  fs.readFileSync(path.join(root, 'evals/query-contract-cases.json'), 'utf8')
);

/* ---------------- domain-genericity guard ---------------- */

const BANNED_VOCABULARY = /ventes?|sales|clients?|customers?|employees?|employes?|chiffre d'affaires|montant|salary|salaire|produits?|region/i;
const engineSources = fs
  .readdirSync(contractsDir)
  .filter((file) => file.endsWith('.ts'))
  .map((file) => fs.readFileSync(path.join(contractsDir, file), 'utf8'))
  .join('\n');
const guardHits = engineSources.match(new RegExp(BANNED_VOCABULARY.source, 'gi')) || [];

/* ---------------- case execution ---------------- */

let passed = 0;
const failures = [];

function recordFailure(caseId, detail) {
  failures.push({ caseId, detail });
}

for (const testCase of fixtures.cases) {
  const layer = fixtures.layers[testCase.layer];

  const validation = validateContract(testCase.contract, layer);
  const expect = testCase.expect;

  if (expect.ok === false) {
    const codes = validation.errors.map((error) => error.code);
    const allExpected = (expect.errorCodes || []).every((code) => codes.includes(code));
    if (!validation.ok && allExpected) {
      passed += 1;
      console.log(`PASS ${testCase.id} (${testCase.layer}) — rejected with ${codes.join(', ')}`);
    } else {
      recordFailure(testCase.id, `expected rejection ${(expect.errorCodes || []).join(',')}, got ok=${validation.ok} codes=${codes.join(',')}`);
    }
    continue;
  }

  if (!validation.ok) {
    recordFailure(testCase.id, `unexpected validation errors: ${validation.errors.map((e) => e.code).join(', ')}`);
    continue;
  }

  const contract = validation.contract;

  if (expect.shape) {
    try {
      assert.strictEqual(contract.shape, expect.shape);
    } catch (error) {
      recordFailure(testCase.id, `shape expected ${expect.shape}, got ${contract.shape}`);
      continue;
    }
  }

  let built = null;
  try {
    built = buildSql(contract, layer);
  } catch (error) {
    recordFailure(testCase.id, `SQL build failed: ${error.message}`);
    continue;
  }

  const spec = resolveVisualization(contract, layer);

  if (expect.component) {
    try {
      assert.strictEqual(spec.component, expect.component);
    } catch (error) {
      recordFailure(testCase.id, `component expected ${expect.component}, got ${spec.component}`);
      continue;
    }
  }
  for (const key of ['valueColumn', 'labelColumn', 'seriesColumn', 'temporalGrain', 'numberFormat']) {
    if (expect[key] !== undefined) {
      try {
        assert.strictEqual(spec[key], expect[key]);
      } catch (error) {
        recordFailure(testCase.id, `${key} expected ${expect[key]}, got ${spec[key]}`);
      }
    }
  }

  const warningCodes = validation.warnings.map((warning) => warning.code);
  if (expect.warningCodes) {
    for (const code of expect.warningCodes) {
      if (!warningCodes.includes(code)) {
        recordFailure(testCase.id, `expected warning ${code}, got [${warningCodes.join(', ')}]`);
      }
    }
  }
  if (expect.warnings && expect.warnings.length === 0 && warningCodes.length > 0) {
    recordFailure(testCase.id, `expected no warnings, got [${warningCodes.join(', ')}]`);
  }

  if (expect.sqlContains) {
    for (const fragment of expect.sqlContains) {
      if (!built.sql.includes(fragment)) {
        recordFailure(testCase.id, `SQL missing fragment « ${fragment} »:\n${built.sql}`);
      }
    }
  }

  if (!failures.some((failure) => failure.caseId === testCase.id)) {
    passed += 1;
    console.log(`PASS ${testCase.id} (${testCase.layer}) — ${contract.shape}/${spec.component} — ${built.sql.split('\n')[0].slice(0, 90)}`);
  }
}

/* ---------------- report ---------------- */

console.log('');
if (guardHits.length) {
  console.log(`DOMAIN-GENERICITY GUARD FAILED: banned vocabulary found in engine sources: ${[...new Set(guardHits)].join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('DOMAIN-GENERICITY GUARD PASSED: no sector vocabulary in engine sources.');
}

console.log(`Cases: ${passed}/${fixtures.cases.length} passed.`);
if (failures.length) {
  console.log('Failures:');
  for (const failure of failures) {
    console.log(`  [${failure.caseId}] ${failure.detail}`);
  }
  process.exitCode = 1;
} else {
  console.log('ALL CONTRACT CASES PASSED.');
}
