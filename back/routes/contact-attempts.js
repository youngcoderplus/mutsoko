const express = require('express');
const database = require('../database');

const router = express.Router();

function requireBuyer(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Sign in as a buyer first.' });
  }

  if (req.session.user.role !== 'buyer') {
    return res.status(403).json({ error: 'A buyer account is required.' });
  }

  next();
}

// Convert common Kenyan formats to digits suitable for wa.me.
function normalizeKenyanWhatsAppNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '');

  if (digits.startsWith('0') && digits.length === 10) {
    digits = `254${digits.slice(1)}`;
  } else if (digits.length === 9) {
    digits = `254${digits}`;
  }

  // Kenyan international number: country code 254 plus 9 digits.
  if (!/^254\d{9}$/.test(digits)) {
    return null;
  }

  return digits;
}

router.post('/', requireBuyer, async (req, res) => {
  const productId = String(req.body.productId || '');

  if (!/^\d+$/.test(productId)) {
    return res.status(400).json({ error: 'A valid product ID is required.' });
  }

  try {
    // Only approved products can be contacted through this endpoint.
    const [rows] = await database.execute(
      `SELECT p.id, p.name, p.seller_id, u.phone AS seller_phone
       FROM products p
       JOIN users u ON u.id = p.seller_id
       WHERE p.id = ?
         AND p.status = 'approved'
         AND u.role = 'seller'
         AND u.account_status = 'active'
       LIMIT 1`,
      [productId]
    );

    const product = rows[0];

    if (!product) {
      return res.status(404).json({ error: 'Approved product not found.' });
    }

    const whatsappNumber = normalizeKenyanWhatsAppNumber(product.seller_phone);

    if (!whatsappNumber) {
      return res.status(409).json({
        error: 'The seller has not added a valid WhatsApp number.'
      });
    }

    // Save the click as a contact attempt, not as a completed purchase.
    await database.execute(
      `INSERT INTO contact_attempts (buyer_id, product_id, seller_id)
       VALUES (?, ?, ?)`,
      [req.session.user.id, product.id, product.seller_id]
    );

    const message =
      `Hi, I saw your listing "${product.name}" on Commonplace ` +
      `(item #${product.id}). Is it still available?`;

    const whatsappUrl =
      `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;

    res.json({ whatsappUrl });
  } catch (error) {
    console.error('Could not record contact attempt:', error.message);
    res.status(500).json({ error: 'Could not contact the seller.' });
  }
});

module.exports = router;