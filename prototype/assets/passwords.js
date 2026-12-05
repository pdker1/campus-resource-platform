/* Browser-only prototype password storage. Uses Web Crypto, never a backend. */
window.FDPasswords = (() => {
  'use strict';

  const algorithm = 'pbkdf2-sha256';
  const iterations = 600000, saltBytes = 16, derivedBytes = 32;
  const available = () => Boolean(window.crypto?.subtle && window.crypto?.getRandomValues && window.TextEncoder);

  function requireCrypto() {
    if (!available()) throw new Error('当前浏览器无法处理密码，请通过 localhost 或 HTTPS 打开原型。');
    return window.crypto;
  }

  function encode(bytes) {
    return window.btoa(String.fromCharCode(...bytes));
  }

  function decode(value, length) {
    if (typeof value !== 'string' || value.length !== 4 * Math.ceil(length / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
    try {
      const bytes = Uint8Array.from(window.atob(value), char => char.charCodeAt(0));
      return bytes.length === length && encode(bytes) === value ? bytes : null;
    } catch { return null; }
  }

  function parse(encoded) {
    if (typeof encoded !== 'string' || encoded.length > 255) return null;
    const parts = encoded.split('$');
    if (parts.length !== 4 || parts[0] !== algorithm || parts[1] !== String(iterations)) return null;
    const salt = decode(parts[2], saltBytes), expected = decode(parts[3], derivedBytes);
    return salt && expected ? { salt, expected } : null;
  }

  async function derive(password, salt) {
    const provider = requireCrypto(), input = new window.TextEncoder().encode(password);
    try {
      const key = await provider.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits']);
      return new Uint8Array(await provider.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations, salt }, key, derivedBytes * 8));
    } finally { input.fill(0); }
  }

  async function hash(password) {
    if (typeof password !== 'string') throw new TypeError('Password must be a string');
    const salt = requireCrypto().getRandomValues(new Uint8Array(saltBytes));
    const derived = await derive(password, salt);
    try { return `${algorithm}$${iterations}$${encode(salt)}$${encode(derived)}`; }
    finally { derived.fill(0); }
  }

  async function verify(password, encoded) {
    if (typeof password !== 'string') return false;
    const parsed = parse(encoded);
    if (!parsed) return false;
    const actual = await derive(password, parsed.salt);
    try {
      // Fixed-length comparison without an early return; JavaScript timing is engine-dependent.
      let difference = 0;
      for (let i = 0; i < derivedBytes; i++) difference |= actual[i] ^ parsed.expected[i];
      return difference === 0;
    } finally { actual.fill(0); parsed.expected.fill(0); }
  }

  return Object.freeze({ hash, verify, isEncoded: encoded => Boolean(parse(encoded)), available });
})();
