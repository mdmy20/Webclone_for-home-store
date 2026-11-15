'use strict';

/**
 * Ephemeral, Zero-Persistence Gateway Helpers for MDY Video Editor Pro:
 *  1. GET /api/v1/editor/oauth/config — Returns strictly public OAuth Client IDs (zero secrets).
 *  2. POST /api/v1/editor/ftp — Ephemeral FTP / explicit FTPS (AUTH TLS) browser gateway.
 *
 * Security Rules:
 *  - Never stores, caches, or logs user passwords, tokens, or directory listings.
 *  - Validates destination hostnames & resolved IPs against private/loopback/metadata SSRF ranges.
 *  - Rejects raw SFTP cleanly with guidance to use a user-side SFTP companion bridge.
 */

const dns = require('node:dns').promises;
const net = require('node:net');
const tls = require('node:tls');
const { isBlockedIp, isBlockedHostname } = require('./security');

async function validatePublicFtpHost(host) {
  const cleanHost = String(host || '').trim().replace(/^\[|\]$/g, '');
  if (!cleanHost || cleanHost.length > 253 || /[\s/\\@]/.test(cleanHost)) {
    throw new Error('Invalid remote host.');
  }
  if (isBlockedHostname(cleanHost)) {
    throw new Error('Connections to localhost or internal hostnames are blocked for security.');
  }
  if (net.isIP(cleanHost)) {
    if (isBlockedIp(cleanHost, false)) {
      throw new Error('Connections to private, loopback, or metadata IP addresses are blocked.');
    }
    return cleanHost;
  }
  const resolved = await dns.lookup(cleanHost, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('Could not resolve remote host.');
  }
  for (const rec of resolved) {
    if (isBlockedIp(rec.address, false)) {
      throw new Error('Remote host resolved to a restricted internal IP address.');
    }
  }
  return resolved[0].address;
}

class EphemeralFtpClient {
  constructor(useFtps = false) {
    this.useFtps = useFtps;
    this.socket = null;
    this.buffer = '';
    this.pendingWaiters = [];
  }

  connect(connectHost, port, serverName) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: connectHost, port: Number(port) || 21 });
      sock.setTimeout(12000);
      this.socket = sock;
      this.serverName = serverName;

      sock.on('timeout', () => {
        sock.destroy(new Error('FTP connection timed out'));
      });
      sock.on('error', (err) => reject(err));
      sock.on('data', (chunk) => {
        this.buffer += chunk.toString('utf8');
        this._drainResponses();
      });

      this._waitResponse().then((greeting) => {
        if (greeting.code >= 400) return reject(new Error(`FTP greeting error: ${greeting.text}`));
        resolve(greeting);
      }).catch(reject);
    });
  }

  _drainResponses() {
    while (this.pendingWaiters.length > 0) {
      const lines = this.buffer.split(/\r?\n/);
      // Must end with complete line
      if (!this.buffer.endsWith('\n')) break;
      let code = null;
      let completeIdx = -1;
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        const m = line.match(/^(\d{3})([ -])/);
        if (m) {
          code = Number(m[1]);
          if (m[2] === ' ') {
            completeIdx = i;
            break;
          }
        }
      }
      if (completeIdx === -1) break;
      const consumed = lines.slice(0, completeIdx + 1);
      this.buffer = lines.slice(completeIdx + 1).join('\n');
      const waiter = this.pendingWaiters.shift();
      waiter.resolve({ code, text: consumed.join('\n') });
    }
  }

  _waitResponse() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('FTP server response timed out.')), 10000);
      this.pendingWaiters.push({
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      this._drainResponses();
    });
  }

  async command(cmd) {
    if (!this.socket || this.socket.destroyed) throw new Error('FTP socket closed.');
    this.socket.write(`${cmd}\r\n`);
    return await this._waitResponse();
  }

  upgradeToTls() {
    return new Promise((resolve, reject) => {
      const plain = this.socket;
      plain.removeAllListeners('data');
      plain.removeAllListeners('error');
      const tlsSock = tls.connect({
        socket: plain,
        servername: this.serverName,
        minVersion: 'TLSv1.2',
      }, () => {
        this.socket = tlsSock;
        tlsSock.on('data', (chunk) => {
          this.buffer += chunk.toString('utf8');
          this._drainResponses();
        });
        resolve();
      });
      tlsSock.on('error', (err) => reject(err));
    });
  }

  async login(username, password) {
    if (this.useFtps) {
      const authRes = await this.command('AUTH TLS');
      if (authRes.code >= 400) {
        throw new Error(`FTPS TLS upgrade rejected by server: ${authRes.text}`);
      }
      await this.upgradeToTls();
      await this.command('PBSZ 0');
      await this.command('PROT P');
    }
    const userRes = await this.command(`USER ${username || 'anonymous'}`);
    if (userRes.code === 331) {
      const passRes = await this.command(`PASS ${password || 'anonymous@'}`);
      if (passRes.code >= 400) throw new Error('FTP authentication failed.');
    } else if (userRes.code >= 400) {
      throw new Error('FTP username rejected.');
    }
    await this.command('TYPE I');
  }

  async openPassiveDataSocket() {
    const pasv = await this.command('PASV');
    const m = pasv.text.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
    if (!m) {
      throw new Error(`FTP server failed PASV negotiation: ${pasv.text}`);
    }
    const ip = `${m[1]}.${m[2]}.${m[3]}.${m[4]}`;
    if (isBlockedIp(ip, false)) {
      throw new Error('FTP passive data IP is in a restricted range.');
    }
    const port = (Number(m[5]) << 8) + Number(m[6]);
    return await new Promise((resolve, reject) => {
      const ds = this.useFtps
        ? tls.connect({ host: ip, port, servername: this.serverName, minVersion: 'TLSv1.2' }, () => resolve(ds))
        : net.createConnection({ host: ip, port }, () => resolve(ds));
      ds.setTimeout(15000);
      ds.on('error', reject);
      ds.on('timeout', () => ds.destroy(new Error('FTP data transfer timed out')));
    });
  }

  async listDirectory(remotePath = '/') {
    const safePath = String(remotePath || '/').replace(/[\r\n]/g, '');
    const dataSock = await this.openPassiveDataSocket();
    const chunks = [];
    const dataDone = new Promise((resolve, reject) => {
      dataSock.on('data', c => chunks.push(c));
      dataSock.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      dataSock.on('error', reject);
    });
    const listResp = await this.command(`LIST ${safePath}`);
    if (listResp.code >= 400) {
      dataSock.destroy();
      throw new Error(`FTP LIST error: ${listResp.text}`);
    }
    const rawList = await dataDone;
    await this._waitResponse().catch(() => null); // 226 Transfer complete
    return parseFtpList(rawList);
  }

  async downloadFile(remotePath, maxBytes = 100 * 1024 * 1024) {
    const safePath = String(remotePath || '').replace(/[\r\n]/g, '');
    if (!safePath) throw new Error('Remote path is required.');
    const dataSock = await this.openPassiveDataSocket();
    const chunks = [];
    let total = 0;
    const dataDone = new Promise((resolve, reject) => {
      dataSock.on('data', (c) => {
        total += c.length;
        if (total > maxBytes) {
          dataSock.destroy(new Error('Remote file exceeds gateway size limit (100 MB).'));
          return;
        }
        chunks.push(c);
      });
      dataSock.on('end', () => resolve(Buffer.concat(chunks)));
      dataSock.on('error', reject);
    });
    const retrResp = await this.command(`RETR ${safePath}`);
    if (retrResp.code >= 400) {
      dataSock.destroy();
      throw new Error(`FTP RETR error: ${retrResp.text}`);
    }
    const buf = await dataDone;
    await this._waitResponse().catch(() => null);
    return buf;
  }

  close() {
    try {
      if (this.socket && !this.socket.destroyed) {
        this.socket.write('QUIT\r\n');
        this.socket.end();
      }
    } catch (_) {}
  }
}

function parseFtpList(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines) {
    // UNIX ls -l format: drwxr-xr-x 2 user group 4096 Nov 14 12:00 filename
    const unixMatch = line.match(/^([dl-])[rwxstST-]{9}\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\w+\s+\d+\s+[\d:]+\s+(.+)$/);
    if (unixMatch) {
      const name = unixMatch[3].trim();
      if (name === '.' || name === '..') continue;
      items.push({
        name,
        isFolder: unixMatch[1] === 'd',
        size: Number(unixMatch[2] || 0),
      });
      continue;
    }
    // DOS format: 11-14-26 12:00PM <DIR> foldername
    const dosMatch = line.match(/^\d{2}-\d{2}-\d{2,4}\s+\d{2}:\d{2}[AP]M\s+(<DIR>|\d+)\s+(.+)$/i);
    if (dosMatch) {
      const name = dosMatch[2].trim();
      items.push({
        name,
        isFolder: dosMatch[1].toUpperCase() === '<DIR>',
        size: dosMatch[1].toUpperCase() === '<DIR>' ? 0 : Number(dosMatch[1] || 0),
      });
    }
  }
  return items;
}

function handleOAuthPublicConfig(req, res, sendJson) {
  return sendJson(res, 200, {
    googleClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    onedriveClientId: process.env.ONEDRIVE_OAUTH_CLIENT_ID || '',
  });
}

async function handleFtpGateway(req, res, readJsonBody, sendJson) {
  let body;
  try {
    body = await readJsonBody(req, 32 * 1024);
  } catch (err) {
    return sendJson(res, 400, { error: err.message || 'Invalid JSON body' });
  }

  const protocol = String(body.protocol || 'ftps').toLowerCase();
  if (protocol === 'sftp') {
    return sendJson(res, 501, {
      error: 'Direct SFTP (SSH) is not available on this stateless web gateway. Configure your own local SFTP companion bridge URL in the Connections panel, or switch to FTPS (FTP over TLS).',
    });
  }
  if (protocol !== 'ftp' && protocol !== 'ftps') {
    return sendJson(res, 400, { error: 'Unsupported protocol. Expected ftps, ftp, or companion sftp.' });
  }

  const host = String(body.host || '').trim();
  const port = Number(body.port || 21);
  const username = String(body.username || '').slice(0, 128);
  const password = String(body.password || '').slice(0, 256);
  const action = String(body.action || 'list').toLowerCase();
  const remotePath = String(body.remotePath || '/');

  if (!host) {
    return sendJson(res, 400, { error: 'Remote host is required.' });
  }

  let resolvedIp;
  try {
    resolvedIp = await validatePublicFtpHost(host);
  } catch (err) {
    return sendJson(res, 403, { error: err.message });
  }

  const client = new EphemeralFtpClient(protocol === 'ftps');
  try {
    await client.connect(resolvedIp, port, host);
    await client.login(username, password);

    if (action === 'list') {
      const files = await client.listDirectory(remotePath);
      return sendJson(res, 200, { files, protocol, ephemeral: true });
    }
    if (action === 'download') {
      const buf = await client.downloadFile(remotePath);
      const fname = remotePath.split('/').pop() || 'remote_media.bin';
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${fname.replace(/["\r\n]/g, '')}"`);
      res.setHeader('Content-Length', buf.length);
      return res.end(buf);
    }
    return sendJson(res, 400, { error: 'Unsupported action. Use list or download.' });
  } catch (err) {
    return sendJson(res, 502, { error: err.message || 'FTP connection error' });
  } finally {
    client.close();
  }
}

module.exports = {
  handleOAuthPublicConfig,
  handleFtpGateway,
  parseFtpList,
  validatePublicFtpHost,
};
