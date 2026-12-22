const express = require('express');
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const database = require('../database');

const router = express.Router();

const pendingDirectory = path.join(__dirname, '..', 'uploads', 'pending');
const approvedDirectory = path.join(__dirname, '..', 'uploads', 'approved');

fs.mkdirSync(pendingDirectory, { recursive: true });
fs.mkdirSync(approvedDirectory, { recursive: true });

const allowedCategories = [
  'Home',
  'Electronics',
  'Clothing',
  'Books',
  'Other'
];

const extensionsByMimeType = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

const storage = multer.diskStorage({
  destination: (req, file, callback) => {
    callback(null, pendingDirectory);
  },
  filename: (req, file, callback) => {
    const extension = extensionsByMimeType[file.mimetype];
    callback(null, `${randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, callback) => {
    if (!extensionsByMimeType[file.mimetype]) {
      return callback(new Error('Upload a JPG, PNG, or WebP image.'));
    }

    callback(null, true);
  }
});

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

// Public catalog: buyers receive approved products only.
router.get('/', async (req, res) => {
  try {
    const category = req.query.category;
    const values = [];
    let sql = `
      SELECT
        p.id,
        p.name,
        p.description,
        p.category,
        p.price,
        p.created_at,
        u.name AS seller_name,
        u.phone AS seller_whatsapp,
        u.seller_verification_status
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE p.status = 'approved'
    `;

    if (category && category !== 'All') {
      if (!allowedCategories.includes(category)) {
        return res.status(400).json({ error: 'Unknown category.' });
      }

      sql += ' AND p.category = ?';
      values.push(category);
    }

    sql += ' ORDER BY p.created_at DESC';

    const [rows] = await database.execute(sql, values);

    const products = rows.map(product => ({
      id: product.id,
      name: product.name,
      description: product.description,
      category: product.category,
      price: product.price,
      imageUrl: `/api/products/${product.id}/image`,
      seller: {
        name: product.seller_name,
        whatsapp: product.seller_whatsapp,
        verified: product.seller_verification_status === 'verified'
      }
    }));

    res.json({ products });
  } catch (error) {
    console.error('Could not load products:', error.message);
    res.status(500).json({ error: 'Could not load products.' });
  }
});

// A seller sees their own listings, including pending and rejected ones.
router.get('/mine', requireSeller, async (req, res) => {
  try {
    const [products] = await database.execute(
      `SELECT id, name, description, category, price, status,
              rejection_reason, image_filename, created_at
       FROM products
       WHERE seller_id = ?
       ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    res.json({
      products: products.map(product => ({
        ...product,
        imageUrl: `/api/products/${product.id}/image`
      }))
    });
  } catch (error) {
    console.error('Could not load seller listings:', error.message);
    res.status(500).json({ error: 'Could not load your listings.' });
  }
});

// Serve a photo only if the listing is approved, or the requester
// is its seller or an admin reviewing it.
router.get('/:id/image', async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) {
      return res.sendStatus(404);
    }

    const [rows] = await database.execute(
      `SELECT seller_id, status, image_filename
       FROM products
       WHERE id = ?
       LIMIT 1`,
      [req.params.id]
    );

    const product = rows[0];
    if (!product || product.status === 'removed') {
      return res.sendStatus(404);
    }

    const user = req.session.user;
    const canView =
      product.status === 'approved' ||
      (user?.role === 'seller' && user.id === product.seller_id) ||
      user?.role === 'admin';

    if (!canView) {
      return res.sendStatus(404);
    }

    const folder = product.status === 'approved'
      ? approvedDirectory
      : pendingDirectory;

    const safeFilename = path.basename(product.image_filename);
    return res.sendFile(path.join(folder, safeFilename), error => {
      if (error && !res.headersSent) {
        res.sendStatus(404);
      }
    });
  } catch (error) {
    console.error('Could not load product image:', error.message);
    res.sendStatus(500);
  }
});

// Seller submits a listing. Multer saves the photo in pending/ first.
router.post('/', requireSeller, upload.single('photo'), async (req, res) => {
  const uploadedFile = req.file;

  try {
    const { name, description, category, price } = req.body;
    const numericPrice = Number(price);

    if (!name?.trim() || !category || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      if (uploadedFile) await fs.promises.unlink(uploadedFile.path).catch(() => {});
      return res.status(400).json({
        error: 'Enter a product name, category, and price greater than zero.'
      });
    }

    if (!allowedCategories.includes(category)) {
      if (uploadedFile) await fs.promises.unlink(uploadedFile.path).catch(() => {});
      return res.status(400).json({ error: 'Choose a valid category.' });
    }

    if (!uploadedFile) {
      return res.status(400).json({ error: 'Choose a product photo.' });
    }

    const [result] = await database.execute(
      `INSERT INTO products
         (seller_id, name, description, category, price, image_filename, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [
        req.session.user.id,
        name.trim(),
        description?.trim() || null,
        category,
        numericPrice,
        uploadedFile.filename
      ]
    );

    res.status(201).json({
      message: 'Listing submitted for review.',
      product: {
        id: result.insertId,
        name: name.trim(),
        status: 'pending'
      }
    });
  } catch (error) {
    if (uploadedFile) {
      await fs.promises.unlink(uploadedFile.path).catch(() => {});
    }

    console.error('Could not create listing:', error.message);
    res.status(500).json({ error: 'Could not submit the listing.' });
  }
});

// Seller removes only their own listing.
router.delete('/:id', requireSeller, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }

    const [result] = await database.execute(
      `UPDATE products
       SET status = 'removed'
       WHERE id = ? AND seller_id = ? AND status <> 'removed'`,
      [req.params.id, req.session.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Listing not found.' });
    }

    res.json({ message: 'Listing removed.' });
  } catch (error) {
    console.error('Could not remove listing:', error.message);
    res.status(500).json({ error: 'Could not remove the listing.' });
  }
});

module.exports = router;