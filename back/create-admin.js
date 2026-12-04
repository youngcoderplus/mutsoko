const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const database = require('./database');

async function createAdmin() {
  const name = process.env.ADMIN_NAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!name || !email || !password) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD in .env first.');
  }

  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Admin password must be at least 8 characters and no more than 72 bytes.');
  }

  const [existingUsers] = await database.execute(
    'SELECT id, role FROM users WHERE email = ? LIMIT 1',
    [email]
  );

  if (existingUsers.length > 0) {
    throw new Error('That email already exists. Choose a different admin email.');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await database.execute(
    `INSERT INTO users (name, email, password_hash, role, account_status)
     VALUES (?, ?, ?, 'admin', 'active')`,
    [name, email, passwordHash]
  );

  console.log(`Admin account created for ${email}.`);
}

createAdmin()
  .catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.end();
  });