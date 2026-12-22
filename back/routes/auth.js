const express = require('express');
const bcrypt = require('bcryptjs');
const database = require('../database');

const router = express.Router();

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(error => {
      if (error) reject(error);
      else resolve();
    });
  });
}

// Create a buyer or seller account.
// Public sign-up must never create admin accounts.
router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password, role } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        error: 'Name, email, password, and account type are required.'
      });
    }

    if (!['buyer', 'seller'].includes(role)) {
      return res.status(400).json({
        error: 'Choose either a buyer or seller account.'
      });
    }

    if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({
        error: 'Password must be at least 8 characters and no more than 72 bytes.'
      });
    }

    if (account.account_status !== 'active') {
      return res.status(403).json({
        code: 'ACCOUNT_PAUSED',
        error: 'Your account has been paused. For more information, contact the admin.'
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanEmail) {
      return res.status(400).json({ error: 'Enter a valid name and email.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await database.execute(
      `INSERT INTO users (name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?)`,
      [cleanName, cleanEmail, phone?.trim() || null, passwordHash, role]
    );

    const user = {
      id: result.insertId,
      name: cleanName,
      email: cleanEmail,
      role
    };

    await regenerateSession(req);
    req.session.user = user;

    return res.status(201).json({ user });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }

    console.error('Registration error:', error.message);
    return res.status(500).json({ error: 'Could not create the account.' });
  }
});

// Sign in to an existing buyer, seller, or privately-created admin account.
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const [rows] = await database.execute(
      `SELECT id, name, email, password_hash, role, account_status
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email.trim().toLowerCase()]
    );

    const account = rows[0];

    if (!account || !(await bcrypt.compare(password, account.password_hash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    if (account.account_status !== 'active') {
      return res.status(403).json({ error: 'This account is suspended.' });
    }

    const user = {
      id: account.id,
      name: account.name,
      email: account.email,
      role: account.role
    };

    await regenerateSession(req);
    req.session.user = user;

    return res.json({ user });
  } catch (error) {
    console.error('Login error:', error.message);
    return res.status(500).json({ error: 'Could not sign in.' });
  }
});

// Check whether this browser has a signed-in account.
router.get('/me', (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ error: 'You are not signed in.' });
  }

  return res.json({ user: req.session.user });
});

// Sign out and destroy this browser's session.
router.post('/logout', (req, res) => {
  req.session.destroy(error => {
    if (error) {
      return res.status(500).json({ error: 'Could not sign out.' });
    }

    res.clearCookie('connect.sid');
    return res.json({ message: 'Signed out.' });
  });
});

module.exports = router;