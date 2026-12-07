const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

async function runMigration() {
  const forceReset = process.argv.includes('--force') || process.argv.includes('--reset');
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT) || 3306;
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASS || '';
  const dbName = process.env.DB_NAME || 'silsilah_keluarga_db';

  console.log(`Connecting to MySQL/MariaDB server at ${host}:${port} as ${user}...`);

  let connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      multipleStatements: true,
    });

    console.log(`Creating database '${dbName}' if it doesn't exist...`);
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await connection.query(`USE \`${dbName}\`;`);

    const [tables] = await connection.query(
      `SELECT COUNT(*) AS count FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?`,
      [dbName]
    );
    const hasExistingTables = Number(tables[0]?.count || 0) > 0;

    if (!forceReset && (process.env.NODE_ENV === 'production' || hasExistingTables)) {
      console.error(
        `[ABORTED] migrate.js menjalankan schema.sql yang mengandung DROP TABLE IF EXISTS.\n` +
        `Untuk migrasi aman tanpa menghapus data di production/database terisi, jalankan:\n` +
        `  npm run migrate:safe\n` +
        `Jika Anda benar-benar ingin mereset seluruh database pengembangan, jalankan:\n` +
        `  node database/migrate.js --force`
      );
      process.exitCode = 1;
      return;
    }

    const schemaPath = path.join(__dirname, 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    console.log('Applying schema.sql...');
    await connection.query(schemaSql);

    console.log(`Database '${dbName}' migrated successfully!`);
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
  }
}

runMigration();
