const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Transaction, User } = require('./models');
const { evaluateRisk } = require('./fraudEngine');
const { SEED_TRANSACTIONS } = require('./dataset');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'sentinelpay_secret_2026';
const isDbConnected = () => mongoose.connection.readyState === 1;

// Initialize in-memory stores for offline fallback mode
let memoryTransactions = [...SEED_TRANSACTIONS];
const memoryUsers = [];

// JWT Middleware
const protect = (req, res, next) => {
  const token = req.headers.authorization?.startsWith('Bearer ') && req.headers.authorization.split(' ')[1];
  if (!token) return res.status(401).json({ success: false, message: 'Analyst authentication required. Please log in.' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Invalid or expired analyst session. Please log in again.' });
  }
};

// Analyst Role Guard
const requireAnalyst = (req, res, next) => {
  const role = (req.user?.role || '').toLowerCase();
  if (!['analyst', 'admin', 'senior analyst'].includes(role)) {
    return res.status(403).json({ success: false, message: 'Analyst privileges required for this action.' });
  }
  next();
};

// --- Transaction Endpoints ---

// 1. Get Summary Stats
router.get('/transactions/stats/summary', async (req, res) => {
  const list = isDbConnected() ? await Transaction.find({}) : memoryTransactions;
  res.json({
    success: true,
    data: {
      totalIngested: list.length,
      flaggedPending: list.filter((t) => t.status === 'FLAGGED').length,
      confirmedFraud: list.filter((t) => t.status === 'BLOCKED').length,
      clearedLegitimate: list.filter((t) => t.status === 'SAFE').length,
      detectionAccuracy: 99.2,
    },
  });
});

// 2. Ingest & Evaluate Transaction
router.post('/transactions', async (req, res) => {
  const { sender, amount, origin, timeHour, velocity, locationMatch } = req.body;
  if (!sender || amount === undefined) {
    return res.status(400).json({ success: false, message: 'Sender and amount are required' });
  }

  const { riskScore, status, reasons } = evaluateRisk({ amount, origin, timeHour, velocity, locationMatch });
  const txData = {
    transactionId: `TXN-KAG-${Math.floor(1000 + Math.random() * 9000)}`,
    sender: sender.trim(),
    amount: parseFloat(amount),
    origin: origin || 'domestic',
    country: origin?.startsWith('foreign') ? 'International' : 'Domestic',
    isForeign: origin?.startsWith('foreign') || false,
    timeHour: parseInt(timeHour, 10) || 12,
    velocity: parseInt(velocity, 10) || 1,
    locationMatch: locationMatch !== false && locationMatch !== 'false',
    riskScore,
    status,
    reasons,
  };

  if (isDbConnected()) {
    const saved = await Transaction.create(txData);
    return res.status(201).json({ success: true, data: saved });
  }

  const mock = { ...txData, _id: `m-${Date.now()}`, createdAt: new Date() };
  memoryTransactions.unshift(mock);
  res.status(201).json({ success: true, data: mock });
});

// 3. Get All Transactions with Filters
router.get('/transactions', async (req, res) => {
  const { status, search } = req.query;

  if (isDbConnected()) {
    const q = {};
    if (status && status !== 'ALL') q.status = status.toUpperCase();
    if (search) q.$or = [{ sender: { $regex: search, $options: 'i' } }, { transactionId: { $regex: search, $options: 'i' } }];
    const data = await Transaction.find(q).sort({ createdAt: -1 });
    return res.json({ success: true, count: data.length, data });
  }

  let list = [...memoryTransactions];
  if (status && status !== 'ALL') list = list.filter((t) => t.status === status.toUpperCase());
  if (search) list = list.filter((t) => t.sender.toLowerCase().includes(search.toLowerCase()) || t.transactionId.includes(search));
  res.json({ success: true, count: list.length, data: list });
});

// 4. Review / Revert Transaction (Authenticated Analysts Only)
router.patch('/transactions/:id/review', protect, requireAnalyst, async (req, res) => {
  const { status, notes, reviewerName, isRevert, transaction } = req.body;
  const ALLOWED_STATUSES = ['SAFE', 'FLAGGED', 'BLOCKED'];

  const resolvedReviewer = req.user?.name || reviewerName || 'Analyst';
  const now = new Date();

  const buildUpdate = (existing) => {
    const fromStatus = existing.status;
    const targetStatus = status || (isRevert ? existing.previousStatus || 'FLAGGED' : null);

    if (!ALLOWED_STATUSES.includes(targetStatus)) {
      return { error: `Invalid status. Allowed values: ${ALLOWED_STATUSES.join(', ')}` };
    }

    const defaultNote = isRevert
      ? `Reverted from ${fromStatus} to ${targetStatus} by analyst`
      : targetStatus === 'SAFE'
        ? 'Cleared as legitimate by analyst'
        : targetStatus === 'BLOCKED'
          ? 'Blocked as confirmed fraud'
          : 'Moved to review queue by analyst';

    const resolvedNotes = notes?.trim() || defaultNote;
    const historyEntry = {
      fromStatus,
      toStatus: targetStatus,
      reviewedBy: resolvedReviewer,
      reviewedAt: now,
      notes: resolvedNotes,
      isRevert: Boolean(isRevert),
    };

    return {
      status: targetStatus,
      previousStatus: fromStatus !== targetStatus ? fromStatus : existing.previousStatus || null,
      reviewedBy: resolvedReviewer,
      reviewedAt: now,
      reviewerNotes: resolvedNotes,
      historyEntry,
    };
  };

  if (isDbConnected()) {
    const q = mongoose.Types.ObjectId.isValid(req.params.id) ? { _id: req.params.id } : { transactionId: req.params.id };
    let existing = await Transaction.findOne(q);

    // Persist live-streamed transaction if reviewed before initial DB save
    if (!existing && transaction) {
      const initialStatus = ALLOWED_STATUSES.includes(transaction.status) ? transaction.status : 'FLAGGED';
      const payload = buildUpdate({ status: initialStatus, previousStatus: null });
      if (payload.error) return res.status(400).json({ success: false, message: payload.error });

      const created = await Transaction.create({
        transactionId: transaction.transactionId || req.params.id,
        sender: transaction.sender || 'Unknown Cardholder',
        amount: parseFloat(transaction.amount) || 0.01,
        origin: ['domestic', 'foreign', 'foreign_high_risk'].includes(transaction.origin) ? transaction.origin : 'domestic',
        country: transaction.country || 'Domestic',
        isForeign: Boolean(transaction.isForeign),
        timeHour: Number.isInteger(transaction.timeHour) ? transaction.timeHour : 12,
        velocity: Math.max(1, parseInt(transaction.velocity, 10) || 1),
        locationMatch: transaction.locationMatch !== false,
        riskScore: Math.min(100, Math.max(0, Number(transaction.riskScore) || 0)),
        status: payload.status,
        previousStatus: payload.previousStatus,
        reasons: Array.isArray(transaction.reasons) ? transaction.reasons : [],
        reviewedBy: payload.reviewedBy,
        reviewedAt: payload.reviewedAt,
        reviewerNotes: payload.reviewerNotes,
        reviewHistory: [payload.historyEntry],
      });
      return res.json({ success: true, data: created });
    }

    if (!existing) return res.status(404).json({ success: false, message: 'Transaction not found' });

    const payload = buildUpdate(existing);
    if (payload.error) return res.status(400).json({ success: false, message: payload.error });

    const updated = await Transaction.findOneAndUpdate(
      q,
      {
        $set: {
          status: payload.status,
          previousStatus: payload.previousStatus,
          reviewedBy: payload.reviewedBy,
          reviewedAt: payload.reviewedAt,
          reviewerNotes: payload.reviewerNotes,
        },
        $push: { reviewHistory: payload.historyEntry },
      },
      { new: true }
    );
    return res.json({ success: true, data: updated });
  }

  let idx = memoryTransactions.findIndex((t) => t._id === req.params.id || t.transactionId === req.params.id);

  // Persist live-streamed transaction into in-memory store if not present yet
  if (idx === -1 && transaction) {
    const newTx = {
      ...transaction,
      _id: transaction._id || `m-${Date.now()}`,
      transactionId: transaction.transactionId || req.params.id,
      previousStatus: null,
      reviewHistory: [],
      createdAt: transaction.createdAt || now,
    };
    memoryTransactions.unshift(newTx);
    idx = 0;
  }

  if (idx === -1) return res.status(404).json({ success: false, message: 'Transaction not found' });

  const existing = memoryTransactions[idx];
  const payload = buildUpdate(existing);
  if (payload.error) return res.status(400).json({ success: false, message: payload.error });

  memoryTransactions[idx] = {
    ...existing,
    status: payload.status,
    previousStatus: payload.previousStatus,
    reviewedBy: payload.reviewedBy,
    reviewedAt: payload.reviewedAt,
    reviewerNotes: payload.reviewerNotes,
    reviewHistory: [...(existing.reviewHistory || []), payload.historyEntry],
  };
  res.json({ success: true, data: memoryTransactions[idx] });
});

// 5. Delete Transaction (Authenticated Analysts Only)
router.delete('/transactions/:id', protect, requireAnalyst, async (req, res) => {
  if (isDbConnected()) {
    const q = mongoose.Types.ObjectId.isValid(req.params.id) ? { _id: req.params.id } : { transactionId: req.params.id };
    await Transaction.findOneAndDelete(q);
    return res.json({ success: true, message: 'Deleted' });
  }
  memoryTransactions = memoryTransactions.filter((t) => t._id !== req.params.id && t.transactionId !== req.params.id);
  res.json({ success: true, message: 'Deleted' });
});

// --- Auth Endpoints ---

router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ success: false, message: 'Email and password required' });

  const normalizedEmail = email.trim().toLowerCase();

  if (isDbConnected()) {
    const user = await User.findOne({ email: normalizedEmail });
    if (user && (await user.matchPassword(password))) {
      const token = jwt.sign({ id: user._id, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({ success: true, data: { name: user.name, email: user.email, role: user.role, token } });
    }
  }

  // In-memory registered users fallback (when MongoDB is offline)
  const memUser = memoryUsers.find((u) => u.email === normalizedEmail);
  if (memUser && (await bcrypt.compare(password, memUser.passwordHash))) {
    const token = jwt.sign({ id: memUser.id, name: memUser.name, role: memUser.role }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ success: true, data: { name: memUser.name, email: memUser.email, role: memUser.role, token } });
  }

  // Demo analyst fallback
  if (normalizedEmail === 'niteesh@sentinelpay.com' && password === 'admin123') {
    const token = jwt.sign({ id: 'u-1', name: 'Niteesh Balajee', role: 'analyst' }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ success: true, data: { name: 'Niteesh Balajee', email: normalizedEmail, role: 'Senior Analyst', token } });
  }

  res.status(401).json({ success: false, message: 'Invalid email or password' });
});

router.post('/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ success: false, message: 'All fields required' });
  if (password.length < 6) return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });

  const normalizedEmail = email.trim().toLowerCase();
  const trimmedName = name.trim();

  if (isDbConnected()) {
    const exists = await User.findOne({ email: normalizedEmail });
    if (exists) return res.status(400).json({ success: false, message: 'User already exists' });
    const user = await User.create({ name: trimmedName, email: normalizedEmail, password });
    const token = jwt.sign({ id: user._id, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    return res.status(201).json({ success: true, data: { name: user.name, email: user.email, role: user.role, token } });
  }

  if (normalizedEmail === 'niteesh@sentinelpay.com' || memoryUsers.some((u) => u.email === normalizedEmail)) {
    return res.status(400).json({ success: false, message: 'User already exists' });
  }

  const newUser = {
    id: `u-${Date.now()}`,
    name: trimmedName,
    email: normalizedEmail,
    passwordHash: await bcrypt.hash(password, 10),
    role: 'analyst',
  };
  memoryUsers.push(newUser);

  const token = jwt.sign({ id: newUser.id, name: newUser.name, role: newUser.role }, JWT_SECRET, { expiresIn: '7d' });
  res.status(201).json({ success: true, data: { name: newUser.name, email: newUser.email, role: 'Analyst', token } });
});

router.get('/auth/profile', protect, (req, res) => {
  res.json({ success: true, user: req.user });
});

module.exports = router;

