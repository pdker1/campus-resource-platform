const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, pbkdf2Sync } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../assets/passwords.js'), 'utf8');
function load(crypto = webcrypto) {
  const box = { crypto, TextEncoder, Uint8Array, btoa, atob };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(source, box);
  return box.FDPasswords;
}

test('random salt gives independent, compact self-describing password records', async () => {
  const passwords = load();
  assert.equal(passwords.available(), true);
  const first = await passwords.hash('fudan123'), second = await passwords.hash('fudan123');
  assert.notEqual(first, second);
  for (const encoded of [first, second]) {
    const [algorithm, iterations, salt, result] = encoded.split('$');
    assert.equal(algorithm, 'pbkdf2-sha256');
    assert.equal(iterations, '600000');
    assert.equal(Buffer.from(salt, 'base64').length, 16);
    assert.equal(Buffer.from(result, 'base64').length, 32);
    assert.ok(encoded.length <= 255);
    assert.equal(encoded.includes('fudan123'), false);
    assert.equal(passwords.isEncoded(encoded), true);
  }
  assert.equal(await passwords.verify('fudan123', first), true);
  assert.equal(await passwords.verify('Fudan123', first), false);
});

test('Unicode and non-BMP password input matches the independent Node UTF-8 PBKDF2 implementation', async () => {
  const passwords = load(), value = '复旦𠮷🙂Abc123\u0000 密码';
  const encoded = await passwords.hash(value), [, , salt, result] = encoded.split('$');
  const expected = pbkdf2Sync(Buffer.from(value, 'utf8'), Buffer.from(salt, 'base64'), 600000, 32, 'sha256');
  assert.equal(result, expected.toString('base64'));
  assert.equal(await passwords.verify(value, encoded), true);
});

test('a 64-character Unicode password is not truncated and whitespace is preserved', async () => {
  const passwords = load(), value = '𠮷'.repeat(60) + 'Ab1 ';
  assert.equal(Array.from(value).length, 64);
  const encoded = await passwords.hash(value);
  assert.equal(await passwords.verify(value, encoded), true);
  assert.equal(await passwords.verify(value.slice(0, 72), encoded), false);
  assert.equal(await passwords.verify(value.trim(), encoded), false);
});

test('malformed or unsupported encoded records are rejected before expensive derivation', async () => {
  const passwords = load(), salt = Buffer.alloc(16).toString('base64'), result = Buffer.alloc(32).toString('base64');
  const valid = `pbkdf2-sha256$600000$${salt}$${result}`;
  const invalid = [null, undefined, '', 'fudan123', valid.replace('600000', '600001'), valid.replace('600000', '0600000'), valid.replace('pbkdf2-sha256', 'sha256'), valid + '$extra', valid.replace(salt, Buffer.alloc(15).toString('base64')), valid.replace(result, Buffer.alloc(31).toString('base64')), valid.replace(salt, salt.slice(0, -2) + '**'), valid.replace(salt, salt.slice(0, -3) + 'B==')];
  for (const record of invalid) {
    assert.equal(passwords.isEncoded(record), false);
    assert.equal(await passwords.verify('fudan123', record), false);
  }
  assert.equal(await passwords.verify(null, valid), false);
  await assert.rejects(passwords.hash(null), /string/);
});

test('unavailable Web Crypto fails explicitly instead of silently storing plaintext', async () => {
  const passwords = load(null);
  assert.equal(passwords.available(), false);
  await assert.rejects(passwords.hash('fudan123'), /localhost/);
});
