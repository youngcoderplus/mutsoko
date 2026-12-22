const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const database = require('../database');

const router = express.Router();

const pendingDirectory = path.join(__dirname, '..', 'uploads', 'pending');
const approvedDirectory = path.join(__dirname, '..', 'uploads', 'approved');

function requireAdmin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Sign in first.' });
  }

  if (req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access is required.' });
  }

  next();
}

function isValidId(id) {
  return /^\d+$/.test(id);
}

// List pending products for the admin review screen.
router.get('/products/pending', requireAdmin, async (req, res) => {
  try {
    const [products] = await database.execute(
      `SELECT p.id, p.name, p.description, p.category, p.price,
              p.image_filename, p.created_at,
              u.id AS seller_id, u.name AS seller_name, u.email AS seller_email,
              u.phone AS seller_phone,
              u.seller_verification_status
       FROM products p
       JOIN users u ON u.id = p.seller_id
       WHERE p.status = 'pending'
       ORDER BY p.created_at ASC`
    );

    res.json({
      products: products.map(product => ({
        ...product,
        imageUrl: `/api/products/${product.id}/image`
      }))
    });
  } catch (error) {
    console.error('Could not load pending products:', error.message);
    res.status(500).json({ error: 'Could not load pending products.' });
  }
});

// Approve a product and move its photo into approved/.
router.post('/products/:id/approve', requireAdmin, async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }

  let connection;
  let movedPhoto = false;
  let pendingPhotoPath;
  let approvedPhotoPath;

  try {
    connection = await database.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id, status, image_filename
       FROM products
       WHERE id = ?
       FOR UPDATE`,
      [req.params.id]
    );

    const product = rows[0];

    if (!product) {
      await connection.rollback();
      return res.status(404).json({ error: 'Product not found.' });
    }

    if (product.status !== 'pending') {
      await connection.rollback();
      return res.status(409).json({ error: 'This product is no longer pending.' });
    }

    const filename = path.basename(product.image_filename);

    if (filename !== product.image_filename) {
      await connection.rollback();
      return res.status(500).json({ error: 'Invalid stored image filename.' });
    }

    pendingPhotoPath = path.join(pendingDirectory, filename);
    approvedPhotoPath = path.join(approvedDirectory, filename);

    await fs.rename(pendingPhotoPath, approvedPhotoPath);
    movedPhoto = true;

    await connection.execute(
      `UPDATE products
       SET status = 'approved', rejection_reason = NULL
       WHERE id = ?`,
      [product.id]
    );

    await connection.commit();

    res.json({ message: 'Product approved.', productId: product.id });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    // If the database update fails after moving the photo, put it back.
    if (movedPhoto) {
      await fs.rename(approvedPhotoPath, pendingPhotoPath).catch(rollbackError => {
        console.error('Could not move photo back to pending:', rollbackError.message);
      });
    }

    console.error('Could not approve product:', error.message);
    res.status(500).json({ error: 'Could not approve the product.' });
  } finally {
    if (connection) connection.release();
  }
});

// Reject a product but keep its photo private for review/history.
router.post('/products/:id/reject', requireAdmin, async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }

  try {
    const reason = typeof req.body.reason === 'string'
      ? req.body.reason.trim().slice(0, 1000)
      : null;

    const [result] = await database.execute(
      `UPDATE products
       SET status = 'rejected', rejection_reason = ?
       WHERE id = ? AND status = 'pending'`,
      [reason || null, req.params.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Pending product not found.' });
    }

    res.json({ message: 'Product rejected.' });
  } catch (error) {
    console.error('Could not reject product:', error.message);
    res.status(500).json({ error: 'Could not reject the product.' });
  }
});

// List sellers who have requested verification.
router.get('/sellers/verification-requests', requireAdmin, async (req, res) => {
  try {
    const [sellers] = await database.execute(
      `SELECT id, name, email, phone, created_at
       FROM users
       WHERE role = 'seller'
         AND seller_verification_status = 'pending'
       ORDER BY created_at ASC`
    );

    res.json({ sellers });
  } catch (error) {
    console.error('Could not load verification requests:', error.message);
    res.status(500).json({ error: 'Could not load verification requests.' });
  }
});

// Approve or reject a seller's verification request.
router.post('/sellers/:id/verification', requireAdmin, async (req, res) => {
  if (!isValidId(req.params.id)) {
    return res.status(400).json({ error: 'Invalid seller ID.' });
  }

  const decision = req.body.decision;

  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({
      error: 'Decision must be either approve or reject.'
    });
  }

  const newStatus = decision === 'approve' ? 'verified' : 'rejected';

  try {
    const [result] = await database.execute(
      `UPDATE users
       SET seller_verification_status = ?
       WHERE id = ?
         AND role = 'seller'
         AND seller_verification_status = 'pending'`,
      [newStatus, req.params.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Pending seller request not found.' });
    }

    res.json({ message: `Seller verification ${decision}d.` });
  } catch (error) {
    console.error('Could not update seller verification:', error.message);
    res.status(500).json({ error: 'Could not update seller verification.' });
  }
});


// All products except ones the admin already removed.
router.get('/products', requireAdmin, async (req, res) => {
  try {
    const [rows] = await database.execute(
      `SELECT p.id, p.name, p.description, p.category, p.price,
              p.status, p.created_at,
              u.name AS seller_name,
              u.email AS seller_email
       FROM products p
       JOIN users u ON u.id = p.seller_id
       WHERE p.status <> 'removed'
       ORDER BY p.created_at DESC`
    );

    res.json({
  products: rows.map(product => ({
    ...product,
    imageUrl: `/api/products/${product.id}/image`
  }))
});
  } catch (error) {
    console.error('Could not load products:', error.message);
    res.status(500).json({ error: 'Could not load products.' });
  }
});

// Remove a product. Its record is kept as "removed", but the photo is deleted.
router.delete('/products/:id', requireAdmin, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }

  try {
    const [rows] = await database.execute(
      `SELECT status, image_filename
       FROM products
       WHERE id = ?
       LIMIT 1`,
      [req.params.id]
    );

    const product = rows[0];

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    if (product.status === 'removed') {
      return res.json({ message: 'Product is already removed.' });
    }

    const filename = path.basename(product.image_filename);

    if (filename !== product.image_filename) {
      return res.status(500).json({ error: 'Invalid stored image filename.' });
    }

    const imageDirectory = product.status === 'approved'
      ? approvedDirectory
      : pendingDirectory;

    await database.execute(
      `UPDATE products
       SET status = 'removed'
       WHERE id = ?`,
      [req.params.id]
    );

    await fs.unlink(path.join(imageDirectory, filename)).catch(error => {
      if (error.code !== 'ENOENT') {
        console.error('Could not delete product photo:', error.message);
      }
    });

    res.json({ message: 'Product removed.' });
  } catch (error) {
    console.error('Could not remove product:', error.message);
    res.status(500).json({ error: 'Could not remove product.' });
  }
});

// Account list for the admin page. Never select password_hash.
router.get('/accounts', requireAdmin, async (req, res) => {
  try {
    const [accounts] = await database.execute(
      `SELECT id, name, email, phone, role, account_status,
              seller_verification_status, created_at
       FROM users
       ORDER BY created_at DESC`
    );

    res.json({ accounts });
  } catch (error) {
    console.error('Could not load accounts:', error.message);
    res.status(500).json({ error: 'Could not load accounts.' });
  }
});



router.patch('/accounts/:id/status', requireAdmin, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid account ID.' });
  }

  const accountStatus = req.body.accountStatus;

  if (!['active', 'suspended'].includes(accountStatus)) {
    return res.status(400).json({ error: 'Status must be active or suspended.' });
  }

  try {
    const [rows] = await database.execute(
      `SELECT id, role, account_status
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [req.params.id]
    );

    const account = rows[0];

    if (!account) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    if (account.role !== 'seller') {
      return res.status(400).json({ error: 'Only seller accounts can be paused here.' });
    }

    await database.execute(
      `UPDATE users
       SET account_status = ?
       WHERE id = ?`,
      [accountStatus, account.id]
    );

    res.json({
      message: accountStatus === 'suspended'
        ? 'Seller account paused.'
        : 'Seller account reactivated.'
    });
  } catch (error) {
    console.error('Could not update account status:', error.message);
    res.status(500).json({ error: 'Could not update the account.' });
  }
});

module.exports = router;