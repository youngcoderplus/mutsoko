const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const session = require('express-session');
const database = require('./database');

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET is missing from the project .env file.');
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const publicDirectory = path.join(__dirname, '..', 'public');

app.use(express.json());

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: false, // Local HTTP development only; use true with HTTPS in deployment.
    maxAge: 1000 * 60 * 60 * 24
  }
}));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/sellers', require('./routes/sellers'));
app.use('/api/contact-attempts', require('./routes/contact-attempts'));

app.get('/api/health/db', async (req, res) => {
  try {
    const [rows] = await database.query('SELECT 1 AS connected');

    res.json({
      server: 'ok',
      database: rows[0].connected === 1 ? 'connected' : 'not connected'
    });
  } catch (error) {
    console.error('Database connection error:', error.message);
    res.status(500).json({ server: 'ok', database: 'not connected' });
  }
});

app.get('/seller.html', (req, res) => {
  if (!req.session.user) return res.redirect('/index.html');
  if (req.session.user.role !== 'seller') return res.sendStatus(403);

  res.sendFile(path.join(__dirname, 'private-pages', 'seller.html'));
});

app.get('/admin.html', (req, res) => {
  if (!req.session.user) return res.redirect('/index.html');
  if (req.session.user.role !== 'admin') return res.sendStatus(403);

  res.sendFile(path.join(__dirname, 'private-pages', 'admin.html'));
});

app.use(express.static(publicDirectory));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDirectory, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});