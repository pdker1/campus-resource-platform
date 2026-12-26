// Loopback-only integration receiver. It never relays mail or connects to external servers.
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const http = require('node:http')
const crypto = require('node:crypto')
const expected = path.resolve(__dirname, '../.run/maintenance-network/mailbox')
const directory = path.resolve(process.argv[2] || '')
if (directory !== expected) throw new Error('Use the isolated mailbox directory.')
fs.mkdirSync(directory, { recursive: true })
const modePath = path.join(directory, 'test-mode.json')
const indexPath = path.join(directory, 'index.json')
const smtpPort = 12525, webPort = 18025
const sockets = new Set()
function readIndex() { return fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : [] }
function mode() { return fs.existsSync(modePath) ? JSON.parse(fs.readFileSync(modePath, 'utf8')) : {} }
function faultFor(address) {
  const current = mode()
  return typeof current.recipientPrefix === 'string' && /^[a-z0-9-]{4,64}$/i.test(current.recipientPrefix)
    && address.startsWith(current.recipientPrefix) ? current : {}
}
function receive(content, recipients) {
  const id = crypto.randomUUID(), filename = `${id}.eml`
  const messageId = /^Message-ID:\s*(.+)$/mi.exec(content)?.[1]?.trim() || null
  fs.writeFileSync(path.join(directory, filename), content, { mode: 0o600 })
  const index = readIndex()
  index.push({ id, filename, receivedAt: new Date().toISOString(), messageId, recipients,
    sha256: crypto.createHash('sha256').update(content).digest('hex') })
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), { mode: 0o600 })
}
const smtp = net.createServer(socket => {
  sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {})
  socket.setTimeout(30000, () => socket.destroy())
  let buffer = '', data = false, content = [], recipients = [], sender = false, size = 0
  socket.write('220 isolated-mailbox ESMTP\r\n')
  socket.on('data', chunk => {
    buffer += chunk.toString('utf8'); size += chunk.length
    if (size > 1024 * 1024) { socket.end('552 Message too large\r\n'); return }
    let at
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at); buffer = buffer.slice(at + 2)
      if (data) {
        if (line !== '.') { content.push(line.startsWith('..') ? line.slice(1) : line); continue }
        data = false
        receive(content.join('\r\n') + '\r\n', recipients)
        if (recipients.some(address => faultFor(address).dropFinalAck)) { socket.destroy(); return }
        socket.write('250 2.0.0 Stored locally\r\n'); content = []; recipients = []; sender = false
      } else if (/^(EHLO|HELO) /i.test(line)) socket.write('250-isolated-mailbox\r\n250 SIZE 1048576\r\n')
      else if (/^MAIL FROM:/i.test(line)) { sender = true; recipients = []; socket.write('250 2.1.0 OK\r\n') }
      else if (/^RCPT TO:/i.test(line)) {
        const address = /^RCPT TO:<([^<>\s]+)>$/i.exec(line)?.[1]
        if (!sender || !address || !/^[^@]+@example\.invalid$/i.test(address)) socket.write('550 5.1.1 Only synthetic example.invalid recipients allowed\r\n')
        else if (faultFor(address).rejectCode) socket.write(`${Number(faultFor(address).rejectCode) === 450 ? 450 : 550} Test rejection\r\n`)
        else { recipients.push(address); socket.write('250 2.1.5 OK\r\n') }
      } else if (/^DATA$/i.test(line)) {
        if (!recipients.length) socket.write('503 Recipient required\r\n')
        else { data = true; content = []; socket.write('354 End with dot\r\n') }
      } else if (/^RSET$/i.test(line)) { recipients = []; sender = false; socket.write('250 Reset\r\n') }
      else if (/^QUIT$/i.test(line)) { socket.end('221 Bye\r\n'); return }
      else if (/^NOOP$/i.test(line)) socket.write('250 OK\r\n')
      else socket.write('502 Not supported\r\n')
    }
  })
})
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const web = http.createServer((request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
  if (request.method !== 'GET') { response.writeHead(405); response.end(); return }
  if (request.url === '/index.json') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(readIndex())); return }
  const match = /^\/messages\/([a-f0-9-]+)$/.exec(request.url)
  if (match) {
    const item = readIndex().find(item => item.id === match[1])
    if (!item) { response.writeHead(404); response.end(); return }
    response.setHeader('Content-Type', 'text/plain; charset=utf-8'); response.end(fs.readFileSync(path.join(directory, item.filename))); return
  }
  if (request.url !== '/') { response.writeHead(404); response.end(); return }
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  response.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>本机预约邮件收件箱</title><style>body{font:16px system-ui;max-width:1000px;margin:40px auto;padding:20px}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}</style><h1>本机预约邮件收件箱</h1><p>仅接收 example.invalid 测试邮件，不向外部转发。收件证明 SMTP 投递；用户读信仍由人工确认。</p><p><a href="/">刷新</a> · <a href="/index.json">收件索引</a> · <a href="http://127.0.0.1:18081/login">预约系统</a></p><table><tr><th>本机收到时间</th><th>测试收件人</th><th>邮件</th></tr>${readIndex().slice().reverse().map(item => `<tr><td>${escape(item.receivedAt)}</td><td>${escape(item.recipients.join(', '))}</td><td><a href="/messages/${item.id}">${escape(item.messageId)}</a></td></tr>`).join('')}</table></html>`)
})
smtp.on('error', error => { console.error(error.code); process.exitCode = 1; web.close() })
web.on('error', error => { console.error(error.code); process.exitCode = 1; smtp.close() })
smtp.listen(smtpPort, '127.0.0.1'); web.listen(webPort, '127.0.0.1')
process.on('SIGTERM', () => { for (const socket of sockets) socket.destroy(); smtp.close(); web.close() })
