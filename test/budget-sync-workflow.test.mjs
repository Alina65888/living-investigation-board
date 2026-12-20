// Execute the actual scheduled-check shell with synthetic HTTP responses only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const workflow = readFileSync(new URL('../.github/workflows/budget-sync.yml', import.meta.url), 'utf8');
const lines = workflow.split(/\r?\n/);
const runStarts = lines.flatMap((line, index) => /^\s*run: \|\s*$/.test(line) ? [index] : []);
assert.equal(runStarts.length, 1, 'exercise the one real budget-check shell block');
const start = runStarts[0];
const indent = lines[start].match(/^\s*/)[0].length + 2;
const shell = [];
for (const line of lines.slice(start + 1)) {
  if (line.trim() && line.match(/^\s*/)[0].length < indent) break;
  shell.push(line.slice(indent));
}
const script = shell.join('\n');
const privateValue = 'PRIVATE_DOCUMENT_TITLE_MUST_NOT_LEAK';
const response = (reasons = {}, extra = {}) => ({
  version: 1,
  checked: 3,
  failed: Object.values(reasons).reduce((sum, value) => sum + value, 0),
  paused: 0,
  reasons,
  detail: privateValue,
  ...extra,
});

function run(body, status = 200, transportFailure = false) {
  const directory = mkdtempSync(join(tmpdir(), 'living-budget-workflow-'));
  try {
    const bin = join(directory, 'bin');
    mkdirSync(bin);
    const curl = join(bin, 'curl');
    const responseFile = join(directory, 'response.json');
    const summaryFile = join(directory, 'summary.md');
    const callFile = join(directory, 'calls.txt');
    writeFileSync(responseFile, typeof body === 'string' ? body : JSON.stringify(body));
    writeFileSync(curl, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const output = args.indexOf('-o');
if (output >= 0) {
  fs.appendFileSync(process.env.BUDGET_TEST_CALLS, 'budget\\n');
  if (!args.includes('https://zadachimantckd.ru/api/budget-tick') || !args.includes('POST') || !args.includes('X-Budget-Runner: SYNTHETIC_RUNNER_TOKEN')) process.exit(92);
  if (process.env.BUDGET_TEST_TRANSPORT === '1') { process.stderr.write('Synthetic transport failure\\n'); process.exit(7); }
  fs.writeFileSync(args[output + 1], fs.readFileSync(process.env.BUDGET_TEST_RESPONSE));
  process.stdout.write(process.env.BUDGET_TEST_STATUS);
} else if (args.some(arg => arg.startsWith('https://identity.example.test/token?'))) {
  fs.appendFileSync(process.env.BUDGET_TEST_CALLS, 'token\\n');
  process.stdout.write(JSON.stringify({ value: 'SYNTHETIC_RUNNER_TOKEN' }));
} else {
  fs.appendFileSync(process.env.BUDGET_TEST_CALLS, 'unexpected\\n');
  process.exit(93);
}
`);
    chmodSync(curl, 0o700);
    const result = spawnSync('bash', ['-c', script], {
      cwd: directory,
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 128 * 1024,
      env: {
        ...process.env,
        PATH: bin + delimiter + process.env.PATH,
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'SYNTHETIC_IDENTITY_REQUEST_TOKEN',
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://identity.example.test/token?request=synthetic',
        GITHUB_STEP_SUMMARY: summaryFile,
        BUDGET_TEST_RESPONSE: responseFile,
        BUDGET_TEST_STATUS: String(status),
        BUDGET_TEST_TRANSPORT: transportFailure ? '1' : '0',
        BUDGET_TEST_CALLS: callFile,
      },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, 'the workflow must finish without a timeout');
    const calls = existsSync(callFile) ? readFileSync(callFile, 'utf8').trim().split('\n') : [];
    assert.deepEqual(calls, ['token', 'budget'], 'both HTTP operations must use the local curl double');
    const summary = existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : '';
    const output = result.stdout + result.stderr;
    assert.ok(!output.includes(privateValue) && !summary.includes(privateValue), 'raw server details must never reach the public log or summary');
    return { status: result.status, output, summary };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('budget workflow reports successful synchronization and intentional trash pauses', () => {
  const clean = run(response());
  assert.equal(clean.status, 0, clean.output);
  assert.match(clean.output, /Synchronized: 3; needs review: 0; technical failures: 0; intentionally paused \(trash\): 0/);
  assert.match(clean.summary, /\| Успешно синхронизировано \| 3 \|/u);
  assert.match(clean.summary, /\| Требуют пересмотра позиций \| 0 \|/u);
  assert.doesNotMatch(clean.output, /^::(?:warning|error)(?: [^\n]*?)?::/m);
  const trash = run(response({}, { paused: 2 }));
  assert.equal(trash.status, 0, trash.output);
  assert.match(trash.output, /intentionally paused \(trash\): 2/);
  assert.match(trash.summary, /\| Пропущено: сметы в корзине \| 2 \|/u);
  assert.match(trash.output, /::notice::/);
  assert.doesNotMatch(trash.output, /::error::/);
});

test('each explicit content-review reason produces a visible warning without claiming synchronization', () => {
  const reviewReasons = [
    'local_incomplete', 'remote_nested_object', 'remote_object_or_suggestion',
    'remote_total_section', 'remote_duplicate_section', 'remote_invalid_row',
    'remote_duplicate_number', 'remote_missing_totals_or_items', 'remote_table_layout',
    'remote_missing_sample', 'empty_estimate', 'remote_row_amount_mismatch',
    'remote_total_amount_mismatch',
  ];
  for (const reason of reviewReasons) {
    const result = run(response({ [reason]: 1 }), 503);
    assert.equal(result.status, 0, reason + '\n' + result.output);
    assert.match(result.output, /Synchronized: 3; needs review: 1; technical failures: 0; intentionally paused \(trash\): 0/);
    assert.match(result.output, /^::warning(?: [^\n]*?)?::/m);
    assert.ok(result.output.includes(reason), 'the safe reason code remains visible');
    assert.match(result.summary, /\| Успешно синхронизировано \| 3 \|/u);
    assert.match(result.summary, /\| Требуют пересмотра позиций \| 1 \|/u);
    assert.match(result.summary, /\| Технические ошибки \| 0 \|/u);
    assert.match(result.summary, /не синхронизированы/u, 'review warnings must disclose that synchronization stopped');
    assert.match(result.summary, /Пересмотрите позиции, нумерацию и итоги/u);
    assert.doesNotMatch(result.output, /::error::/);
  }
});

test('technical, ambiguous, and mixed failures remain unsuccessful', () => {
  const failureReasons = [
    'internal', 'google_connection', 'google_docs_api', 'google_storage', 'google_network',
    'google_http_429', 'google_http_503', 'google_watch', 'revision_changed', 'binding_or_access',
    'data_conflict', 'invalid_estimate', 'local_duplicate_id', 'service_error', 'request_error',
    'invalid_link', 'restore_review',
  ];
  for (const reason of failureReasons) {
    const result = run(response({ [reason]: 1 }), 503);
    assert.equal(result.status, 1, reason + '\n' + result.output);
    assert.match(result.output, /Synchronized: 3; needs review: 0; technical failures: 1; intentionally paused \(trash\): 0/);
    assert.match(result.summary, /\| Технические ошибки \| 1 \|/u);
    assert.match(result.output, /::error::/);
  }
  const mixed = run(response({ remote_duplicate_number: 1, google_http_503: 1 }), 503);
  assert.equal(mixed.status, 1, mixed.output);
  assert.match(mixed.output, /Synchronized: 3; needs review: 1; technical failures: 1; intentionally paused \(trash\): 0/);
  assert.match(mixed.output, /^::warning(?: [^\n]*?)?::/m);
  assert.match(mixed.output, /::error::/);
  assert.match(mixed.summary, /\| Требуют пересмотра позиций \| 1 \|/u);
  assert.match(mixed.summary, /\| Технические ошибки \| 1 \|/u);
});

test('malformed summaries, unknown reasons, and inconsistent HTTP statuses cannot turn green', () => {
  const cases = [
    [response({ remote_duplicate_number: 1 }), 200],
    [response({ remote_duplicate_number: 1 }), 500],
    [response(), 503],
    [response(), 401],
    [response(), 403],
    [response({ unknown_reason: 1 }), 503],
    [response({ remote_duplicate_number: 1 }, { failed: 2 }), 503],
    [response({}, { checked: -1 }), 200],
    [response({}, { paused: 0.5 }), 200],
    [response({}, { version: 2 }), 200],
    [response({}, { reasons: [] }), 200],
    [response({ remote_duplicate_number: 0 }), 503],
    [response({ remote_duplicate_number: -1 }), 503],
    [privateValue + ' not JSON', 503],
    [{ error: privateValue }, 503],
    [{ error: 'Есть сметы, которым требуется сверка.', detail: privateValue }, 503],
  ];
  for (const [body, status] of cases) {
    const result = run(body, status);
    assert.equal(result.status, 1, JSON.stringify({ body, status }) + '\n' + result.output);
    assert.match(result.output, /::error::/);
  }
});

test('transport errors still fail while the documented legacy response stays explicit', () => {
  const transport = run(response(), 200, true);
  assert.equal(transport.status, 1, transport.output);
  assert.match(transport.output, /::error::Budget check transport failure/);
  const legacy = run('', 204);
  assert.equal(legacy.status, 0, legacy.output);
  assert.match(legacy.output, /::warning::Legacy server response without diagnostic summary/);
  assert.doesNotMatch(legacy.output, /Synchronized:/, 'a legacy response cannot claim a synchronization count');
});
