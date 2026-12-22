const express = require('express');
const database = require('../database');

const router = express.Router();

async function requireSeller(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Sign in first.' });
  }

  if (req.session.user.role !== 'seller') {
    return res.status(403).json({ error: 'A seller account is required.' });
  }

  try {
    const [rows] = await database.execute(
      `SELECT account_status
       FROM users
       WHERE id = ? AND role = 'seller'
       LIMIT 1`,
      [req.session.user.id]
    );

    if (rows.length === 0 || rows[0].account_status !== 'active') {
      req.session.destroy(() => {});

      return res.status(403).json({
        code: 'ACCOUNT_PAUSED',
        error: 'Your account has been paused. For more information, contact the admin.'
      });
    }

    next();
  } catch (error) {
    console.error('Could not check seller account status:', error.message);
    res.status(500).json({ error: 'Could not check the seller account.' });
  }
}

// Show the signed-in seller their profile and verification status.
router.get('/me', requireSeller, async (req, res) => {
  try {
    const [rows] = await database.execute(
      `SELECT id, name, email, phone,
              seller_verification_status, account_status
       FROM users
       WHERE id = ? AND role = 'seller'
       LIMIT 1`,
      [req.session.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Seller account not found.' });
    }

    res.json({ seller: rows[0] });
  } catch (error) {
    console.error('Could not load seller profile:', error.message);
    res.status(500).json({ error: 'Could not load seller profile.' });
  }
});

// Submit the seller's account for admin verification.
router.post('/verification-request', requireSeller, async (req, res) => {
  try {
    const [rows] = await database.execute(
      `SELECT seller_verification_status
       FROM users
       WHERE id = ? AND role = 'seller'
       LIMIT 1`,
      [req.session.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Seller account not found.' });
    }

    const currentStatus = rows[0].seller_verification_status;

    if (currentStatus === 'verified') {
      return res.status(409).json({ error: 'This seller is already verified.' });
    }

    if (currentStatus === 'pending') {
      return res.json({ message: 'Your verification request is already pending.' });
    }

    await database.execute(
      `UPDATE users
       SET seller_verification_status = 'pending'
       WHERE id = ? AND role = 'seller'`,
      [req.session.user.id]
    );

    res.json({ message: 'Verification request sent to the admin.' });
  } catch (error) {
    console.error('Could not submit verification request:', error.message);
    res.status(500).json({ error: 'Could not submit verification request.' });
  }
});

module.exports = router;