'use strict';

/**
 * Media Studio Workspace Manager
 * Tracks temporary user files and provides instant cross-studio data pipelines.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getDb } = require('../db');
const { AppError } = require('../errors');
const engine = require('./engine');

const WS_TTL_MS = 24 * 3600 * 1000; // 24 hours

function addWorkspaceFile({
  clientHash,
  filename,
  category = 'media',
  sourceOrigin = 'upload',
  sourceJobId = null,
  filePath,
  fileSize = null,
  mimeType = null,
  metadata = null,
}) {
  const db = getDb();
  const id = `ws_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + WS_TTL_MS;

  const size = fileSize !== null ? fileSize : fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  const mime = mimeType || engine.detectFileType(filePath).mime;

  const stmt = db.prepare(`
    INSERT INTO workspace_files (
      id, client_hash, filename, category, source_origin, source_job_id,
      file_path, file_size, mime_type, metadata_json, created_at, expires_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
  `);

  stmt.run(
    id,
    clientHash,
    filename,
    category,
    sourceOrigin,
    sourceJobId,
    filePath,
    size,
    mime,
    metadata ? JSON.stringify(metadata) : null,
    now,
    expiresAt
  );

  return getWorkspaceFile(id, clientHash);
}

function getWorkspaceFile(fileId, clientHash = null) {
  const db = getDb();
  let sql = 'SELECT * FROM workspace_files WHERE id = ?';
  const params = [fileId];

  if (clientHash) {
    sql += ' AND client_hash = ?';
    params.push(clientHash);
  }

  const row = db.prepare(sql).get(...params);
  if (!row) return null;

  return {
    id: row.id,
    filename: row.filename,
    category: row.category,
    sourceOrigin: row.source_origin,
    sourceJobId: row.source_job_id,
    filePath: row.file_path,
    fileSize: row.file_size,
    mimeType: row.mime_type,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    exists: fs.existsSync(row.file_path),
  };
}

function listWorkspaceFiles(clientHash, limit = 50) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM workspace_files
    WHERE client_hash = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(clientHash, limit);

  return rows.map(r => ({
    id: r.id,
    filename: r.filename,
    category: r.category,
    sourceOrigin: r.source_origin,
    sourceJobId: r.source_job_id,
    fileSize: r.file_size,
    mimeType: r.mime_type,
    metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  }));
}

function deleteWorkspaceFile(fileId, clientHash) {
  const file = getWorkspaceFile(fileId, clientHash);
  if (!file) return false;

  const db = getDb();
  db.prepare('DELETE FROM workspace_files WHERE id = ? AND client_hash = ?').run(fileId, clientHash);

  if (fs.existsSync(file.filePath)) {
    try {
      fs.unlinkSync(file.filePath);
    } catch (_) {}
  }
  return true;
}

function clearWorkspace(clientHash) {
  const files = listWorkspaceFiles(clientHash, 500);
  for (const f of files) {
    deleteWorkspaceFile(f.id, clientHash);
  }
  return { deleted: files.length };
}

function cleanupExpired() {
  const db = getDb();
  const now = Date.now();
  const expired = db.prepare('SELECT id, file_path FROM workspace_files WHERE expires_at < ?').all(now);

  for (const item of expired) {
    if (item.file_path && fs.existsSync(item.file_path)) {
      try {
        fs.unlinkSync(item.file_path);
      } catch (_) {}
    }
  }

  db.prepare('DELETE FROM workspace_files WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM media_studio_jobs WHERE expires_at < ?').run(now);
}

module.exports = {
  addWorkspaceFile,
  getWorkspaceFile,
  listWorkspaceFiles,
  deleteWorkspaceFile,
  clearWorkspace,
  cleanupExpired,
};
