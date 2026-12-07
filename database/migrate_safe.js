/**
 * Migrasi Non-Destruktif untuk Production & Database Terisi.
 * Membuat tabel yang belum ada, memastikan kolom membership tersedia,
 * menjaga system_settings yang sudah dikonfigurasi, dan menyinkronkan 3 paket resmi.
 */
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function buildIdempotentSchemaStatements(rawSchemaSql) {
  const withoutComments = rawSchemaSql.replace(/^\s*--.*$/gm, '');
  const cleaned = withoutComments
    .replace(/SET\s+FOREIGN_KEY_CHECKS\s*=\s*[01]\s*;/gi, '')
    .replace(/DROP\s+TABLE\s+IF\s+EXISTS\s+[`\w]+\s*;/gi, '')
    .replace(/CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS\s)/gi, 'CREATE TABLE IF NOT EXISTS ')
    .replace(/INSERT\s+INTO\s+system_settings\b/gi, 'INSERT IGNORE INTO system_settings');

  return cleaned
    .split(/;\s*(?:\r?\n|$)/)
    .map((stmt) => stmt.trim())
    .filter(Boolean);
}

async function runSafeMigration() {
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT) || 3306;
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASS || process.env.DB_PASSWORD || '';
  const dbName = process.env.DB_NAME || 'silsilah_keluarga_db';

  console.log(`[migrate:safe] Connecting to MySQL/MariaDB at ${host}:${port} (${dbName})...`);

  let connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      multipleStatements: true,
    });

    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await connection.query(`USE \`${dbName}\`;`);

    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    const statements = buildIdempotentSchemaStatements(schemaSql);

    for (const stmt of statements) {
      try {
        await connection.query(stmt);
      } catch (err) {
        // ER_DUP_KEYNAME (1061) terjadi jika index non-IF-NOT-EXISTS sudah dibuat sebelumnya
        if (err.errno !== 1061) {
          throw err;
        }
      }
    }

    const membershipMigrationSql = fs.readFileSync(
      path.join(__dirname, 'migrate_membership_and_feedback.sql'),
      'utf8'
    );
    await connection.query(membershipMigrationSql);

    const seedPlansSql = fs.readFileSync(path.join(__dirname, 'seed_plans.sql'), 'utf8');
    await connection.query(seedPlansSql);

    console.log(`[migrate:safe] Database '${dbName}' synchronized safely without data loss.`);
  } catch (error) {
    console.error('[migrate:safe] Safe migration failed:', error);
    process.exitCode = 1;
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

runSafeMigration();
