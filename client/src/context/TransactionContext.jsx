import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import api from '../services/api';
import { useAuth } from './AuthContext';

const TransactionContext = createContext();
const BACKEND_URL = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:5000';

const FALLBACK_SEED_TRANSACTIONS = [
  {
    _id: 'seed-1',
    transactionId: 'TXN-KAG-4022',
    sender: 'Jason Murphy',
    amount: 281.06,
    country: 'Collettsville, NC',
    riskScore: 84,
    status: 'FLAGGED',
    reasons: ['Kaggle Ground-Truth Fraud Flag', 'Abnormal transaction volume ($281.06)', 'Off-peak execution hour (01:00 AM)', 'Terminal location anomaly'],
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-2',
    transactionId: 'TXN-KAG-d3f5',
    sender: 'Misty Hart',
    amount: 11.52,
    country: 'San Antonio, TX',
    riskScore: 76,
    status: 'FLAGGED',
    reasons: ['Kaggle Ground-Truth Fraud Flag', 'Off-peak execution hour (01:00 AM)', 'Terminal location anomaly'],
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-3',
    transactionId: 'TXN-KAG-8812',
    sender: 'David Anderson',
    amount: 64.50,
    country: 'Seattle, WA',
    riskScore: 12,
    status: 'SAFE',
    reasons: ['Standard baseline matched'],
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-4',
    transactionId: 'TXN-KAG-9104',
    sender: 'Sophia Hernandez',
    amount: 4200.00,
    country: 'Miami, FL',
    riskScore: 89,
    status: 'FLAGGED',
    reasons: ['Elevated amount (> $2,000)', 'Cross-border foreign card payment', 'Velocity spike (4+ txns)'],
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-5',
    transactionId: 'TXN-KAG-1033',
    sender: 'Marcus Brody',
    amount: 49.99,
    country: 'Chicago, IL',
    riskScore: 15,
    status: 'SAFE',
    reasons: ['Standard baseline matched'],
    createdAt: new Date().toISOString(),
  },
];

const LOCAL_STREAM_POOL = [
  { sender: 'Sophia Turner', merchant: 'Apple Store NYC', amount: 1299.00, country: 'Domestic (US)', riskScore: 18, status: 'SAFE', reasons: ['Standard baseline matched'] },
  { sender: 'Vikram Mehta', merchant: 'CryptEx International', amount: 4850.00, country: 'International (VPN)', riskScore: 88, status: 'FLAGGED', reasons: ['High-risk international jurisdiction', 'Elevated velocity spike', 'Off-peak execution hour'] },
  { sender: 'Carlos Rodriguez', merchant: 'Target Supercenter', amount: 64.20, country: 'Domestic (US)', riskScore: 8, status: 'SAFE', reasons: ['Standard baseline matched'] },
  { sender: 'Elena Rostova', merchant: 'Luxury Watches Zurich', amount: 7200.00, country: 'International', riskScore: 92, status: 'FLAGGED', reasons: ['High value transaction (> $5,000)', 'Cross-border foreign card payment', 'Billing and IP mismatch'] },
  { sender: 'David Kim', merchant: 'Uber Technologies', amount: 32.50, country: 'Domestic (US)', riskScore: 12, status: 'SAFE', reasons: ['Standard baseline matched'] },
  { sender: 'Aisha Al-Mansoor', merchant: 'FastCash Wire Transfer', amount: 3900.00, country: 'International (Proxy)', riskScore: 82, status: 'FLAGGED', reasons: ['Velocity spike (5 txns / 15m)', 'Unusual midnight hour (02:00 AM)', 'Elevated amount'] },
];

export function TransactionProvider({ children }) {
  const { user, isAuthenticated, logout } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isServerConnected, setIsServerConnected] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamAlert, setStreamAlert] = useState(null);
  const [socket, setSocket] = useState(null);
  const localStreamIntervalRef = useRef(null);

  // Fetch initial transactions
  const fetchTransactions = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await api.getTransactions();
      if (res && res.data) {
        setTransactions(res.data);
        setIsServerConnected(true);
      }
    } catch {
      setIsServerConnected(false);
      // Fallback seed when backend is offline
      setTransactions((prev) => (prev.length === 0 ? FALLBACK_SEED_TRANSACTIONS : prev));
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Initialize Socket.io
  useEffect(() => {
    const s = io(BACKEND_URL, {
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      timeout: 3000,
    });

    s.on('connect', () => {
      setIsServerConnected(true);
      fetchTransactions();
    });

    s.on('disconnect', () => {
      setIsServerConnected(false);
    });

    s.on('new-transaction', (tx) => {
      setTransactions((prev) => [tx, ...prev]);
      if (tx.status === 'FLAGGED') {
        setStreamAlert(tx);
        setTimeout(() => setStreamAlert(null), 4000);
      }
    });

    setSocket(s);

    return () => {
      s.disconnect();
    };
  }, [fetchTransactions]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  // Clean up local interval on unmount
  useEffect(() => {
    return () => {
      if (localStreamIntervalRef.current) {
        clearInterval(localStreamIntervalRef.current);
      }
    };
  }, []);

  // Start / Stop Stream
  const toggleStream = () => {
    if (isStreaming) {
      if (isServerConnected && socket) {
        socket.emit('stop-stream');
      }
      if (localStreamIntervalRef.current) {
        clearInterval(localStreamIntervalRef.current);
        localStreamIntervalRef.current = null;
      }
      setIsStreaming(false);
    } else {
      if (isServerConnected && socket) {
        socket.emit('start-stream');
      } else {
        // Local simulation fallback
        let idx = 0;
        localStreamIntervalRef.current = setInterval(() => {
          const sample = LOCAL_STREAM_POOL[idx % LOCAL_STREAM_POOL.length];
          idx++;
          const tx = {
            _id: `local-sim-${Date.now()}`,
            transactionId: `TXN-LIVE-${Math.floor(1000 + Math.random() * 9000)}`,
            sender: sample.sender,
            merchant: sample.merchant,
            amount: sample.amount,
            country: sample.country,
            riskScore: sample.riskScore,
            status: sample.status,
            reasons: sample.reasons,
            reviewedBy: null,
            reviewedAt: null,
            createdAt: new Date().toISOString(),
          };
          setTransactions((prev) => [tx, ...prev]);
          if (tx.status === 'FLAGGED') {
            setStreamAlert(tx);
            setTimeout(() => setStreamAlert(null), 4000);
          }
        }, 3000);
      }
      setIsStreaming(true);
    }
  };

  // Add evaluated transaction
  const addTransaction = async (formData) => {
    try {
      if (isServerConnected) {
        const res = await api.evaluateTransaction(formData);
        if (res && res.data) {
          setTransactions((prev) => [res.data, ...prev]);
          return res.data;
        }
      }
    } catch (err) {
      console.warn('[Context] Failed to send to backend, using local:', err.message);
    }
    setTransactions((prev) => [formData, ...prev]);
    return formData;
  };

  // Review or revert transaction (Authenticated Analysts Only)
  const reviewTransaction = async (id, newStatus, reviewerNotes, options = {}) => {
    if (!isAuthenticated || !user) {
      throw new Error('Analyst authentication required. Please sign in to perform this action.');
    }

    const reviewerName = user.name;
    const isRevert = Boolean(options.isRevert);
    const existingTx = transactions.find((t) => t._id === id || t.transactionId === id || t.id === id);
    if (!existingTx) {
      throw new Error('Transaction not found.');
    }

    const fromStatus = existingTx.status;
    const targetStatus = newStatus || (isRevert ? existingTx.previousStatus || 'FLAGGED' : fromStatus);
    const defaultNote = isRevert
      ? `Reverted from ${fromStatus} to ${targetStatus} by analyst`
      : targetStatus === 'SAFE'
        ? 'Cleared as legitimate by analyst'
        : targetStatus === 'BLOCKED'
          ? 'Blocked as confirmed fraud'
          : 'Moved to review queue by analyst';
    const resolvedNotes = reviewerNotes?.trim() || defaultNote;
    const nowIso = new Date().toISOString();

    const historyEntry = {
      fromStatus,
      toStatus: targetStatus,
      reviewedBy: reviewerName,
      reviewedAt: nowIso,
      notes: resolvedNotes,
      isRevert,
    };

    const previousSnapshot = transactions;
    setTransactions((prev) =>
      prev.map((t) => {
        const match = t._id === id || t.transactionId === id || t.id === id;
        return match
          ? {
              ...t,
              status: targetStatus,
              previousStatus: fromStatus !== targetStatus ? fromStatus : t.previousStatus || null,
              reviewedBy: reviewerName,
              reviewedAt: nowIso,
              reviewerNotes: resolvedNotes,
              reviewHistory: [...(t.reviewHistory || []), historyEntry],
            }
          : t;
      })
    );

    if (isServerConnected) {
      try {
        const res = await api.reviewTransaction(id, targetStatus, resolvedNotes, reviewerName, {
          isRevert,
          transaction: existingTx,
        });
        if (res && res.data) {
          setTransactions((prev) =>
            prev.map((t) =>
              t._id === id || t.transactionId === id || t.id === id ? res.data : t
            )
          );
          return res.data;
        }
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          setTransactions(previousSnapshot);
          if (err.status === 401) logout();
          throw new Error(err.message || 'Analyst session expired. Please log in again.');
        }
        console.warn('[Context] Backend review sync failed:', err.message);
      }
    }
  };

  const flaggedCount = transactions.filter((t) => t.status === 'FLAGGED').length;

  return (
    <TransactionContext.Provider
      value={{
        transactions,
        addTransaction,
        reviewTransaction,
        flaggedCount,
        isLoading,
        isServerConnected,
        isStreaming,
        toggleStream,
        streamAlert,
        refresh: fetchTransactions,
      }}
    >
      {children}
    </TransactionContext.Provider>
  );
}

export function useTransactions() {
  const context = useContext(TransactionContext);
  if (!context) throw new Error('useTransactions must be used within TransactionProvider');
  return context;
}
