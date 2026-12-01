import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  Search,
  RefreshCw,
  Download,
  Radio,
  ShieldAlert,
  RotateCcw,
  Edit3,
  Lock,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  X,
  History,
  Flag,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useTransactions } from '../context/TransactionContext';
import { useAuth } from '../context/AuthContext';

const STATUS_META = {
  FLAGGED: { label: 'FLAGGED', shortLabel: 'Review', badgeClass: 'badge--flag', color: [193, 64, 31] },
  BLOCKED: { label: 'BLOCKED', shortLabel: 'Blocked', badgeClass: 'badge--neutral', color: [185, 28, 28] },
  SAFE: { label: 'SAFE', shortLabel: 'Safe', badgeClass: 'badge--safe', color: [18, 133, 122] },
};

const QUICK_NOTES = [
  'Flagged by mistake — verified legitimate',
  'Reverted accidental analyst decision',
  'Confirmed with cardholder via OTP / call',
  'Suspicious activity detected — escalated',
];

const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const formatDateTime = (value) => {
  if (!value) return 'N/A';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
};

export default function Dashboard() {
  const { transactions, reviewTransaction, isLoading, refresh, isStreaming, toggleStream, streamAlert } = useTransactions();
  const { user, isAuthenticated } = useAuth();
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);
  const [editingTx, setEditingTx] = useState(null);
  const [overrideStatus, setOverrideStatus] = useState('SAFE');
  const [overrideNotes, setOverrideNotes] = useState('');
  const [isSavingAction, setIsSavingAction] = useState(false);

  const exportMenuRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
        setExportMenuOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
        setEditingTx(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const showFeedback = (type, message) => {
    setActionFeedback({ type, message });
    setTimeout(() => {
      setActionFeedback((curr) => (curr?.message === message ? null : curr));
    }, 3500);
  };

  const filtered = transactions.filter((t) => {
    const id = t.transactionId || t.id || '';
    const name = t.sender || '';
    const matchFilter = filter === 'ALL' || t.status === filter;
    const matchSearch = name.toLowerCase().includes(search.toLowerCase()) || id.toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchSearch;
  });

  const pending = transactions.filter((t) => t.status === 'FLAGGED').length;
  const blocked = transactions.filter((t) => t.status === 'BLOCKED').length;
  const safe = transactions.filter((t) => t.status === 'SAFE').length;

  const handleExportCSV = () => {
    setExportMenuOpen(false);
    if (filtered.length === 0) {
      showFeedback('error', 'No transactions available to export.');
      return;
    }

    const headers = [
      'Transaction ID',
      'Timestamp',
      'Cardholder',
      'Amount ($)',
      'Country',
      'Risk Score (%)',
      'Status',
      'Previous Status',
      'Triggered Signals',
      'Reviewed By',
      'Reviewed At',
      'Analyst Notes',
    ];
    const rows = filtered.map((t) => [
      escapeCsv(t.transactionId || t.id),
      escapeCsv(t.createdAt ? new Date(t.createdAt).toISOString() : t.timestamp || 'N/A'),
      escapeCsv(t.sender || 'Unknown'),
      t.amount || 0,
      escapeCsv(t.country || 'Domestic'),
      t.riskScore || 0,
      escapeCsv(t.status || 'SAFE'),
      escapeCsv(t.previousStatus || 'N/A'),
      escapeCsv((t.reasons || []).join('; ')),
      escapeCsv(t.reviewedBy || 'Unreviewed'),
      escapeCsv(formatDateTime(t.reviewedAt)),
      escapeCsv(t.reviewerNotes || 'None'),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SentinelPay_Audit_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showFeedback('success', `Exported ${filtered.length} transaction(s) to CSV.`);
  };

  const handleExportPDF = () => {
    setExportMenuOpen(false);
    if (filtered.length === 0) {
      showFeedback('error', 'No transactions available to export.');
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header Banner
    doc.setFillColor(23, 48, 79);
    doc.rect(0, 0, pageWidth, 68, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text('SentinelPay — Fraud Alert Queue & Compliance Audit Report', 36, 30);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    const generatedBy = isAuthenticated && user ? `${user.name} (${user.role || 'Analyst'})` : 'Guest View';
    doc.text(
      `Generated: ${new Date().toLocaleString()}   |   Prepared By: ${generatedBy}   |   Filter: ${filter}   |   Records: ${filtered.length}`,
      36,
      50
    );

    // Summary Strip
    doc.setFillColor(246, 247, 249);
    doc.rect(36, 82, pageWidth - 72, 28, 'F');
    doc.setTextColor(16, 24, 40);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Summary   —   Total Ingested: ${transactions.length}     |     Needs Review: ${pending}     |     Confirmed Fraud (Blocked): ${blocked}     |     Cleared (Safe): ${safe}`,
      48,
      100
    );

    const tableRows = filtered.map((t) => [
      t.transactionId || t.id || 'N/A',
      `${t.sender || 'Unknown'}\n${t.country || 'Domestic'}`,
      `$${Number(t.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `${t.riskScore ?? 0}%`,
      (t.reasons || []).join('; ') || 'Standard baseline matched',
      t.previousStatus ? `${t.status}\n(prev: ${t.previousStatus})` : t.status || 'SAFE',
      t.reviewedBy
        ? `${t.reviewedBy}\n${t.reviewerNotes || ''}`
        : 'Unreviewed',
    ]);

    autoTable(doc, {
      startY: 122,
      head: [['Txn ID', 'Cardholder / Origin', 'Amount', 'Risk', 'Triggered Signals', 'Status', 'Reviewed By / Notes']],
      body: tableRows,
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 6,
        overflow: 'linebreak',
        valign: 'middle',
        textColor: [16, 24, 40],
      },
      headStyles: {
        fillColor: [23, 48, 79],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 82, font: 'courier', fontStyle: 'bold' },
        1: { cellWidth: 115 },
        2: { cellWidth: 68, halign: 'right' },
        3: { cellWidth: 42, halign: 'center' },
        4: { cellWidth: 215 },
        5: { cellWidth: 74, fontStyle: 'bold' },
        6: { cellWidth: 'auto' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 5) {
          const rawText = String(data.cell.raw || '');
          if (rawText.startsWith('FLAGGED')) data.cell.styles.textColor = STATUS_META.FLAGGED.color;
          else if (rawText.startsWith('BLOCKED')) data.cell.styles.textColor = STATUS_META.BLOCKED.color;
          else if (rawText.startsWith('SAFE')) data.cell.styles.textColor = STATUS_META.SAFE.color;
        }
      },
      didDrawPage: (data) => {
        const pageHeight = doc.internal.pageSize.getHeight();
        doc.setFontSize(8);
        doc.setTextColor(91, 100, 114);
        doc.text(
          `SentinelPay Real-Time Fraud Prevention Platform — Page ${data.pageNumber}`,
          36,
          pageHeight - 20
        );
      },
      margin: { left: 36, right: 36, bottom: 36 },
    });

    doc.save(`SentinelPay_Audit_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
    showFeedback('success', `Exported ${filtered.length} transaction(s) to PDF.`);
  };

  const handleAnalystAction = async (id, newStatus, notes, options = {}) => {
    try {
      setIsSavingAction(true);
      await reviewTransaction(id, newStatus, notes, options);
      const actionLabel = options.isRevert ? `Reverted ${id} back to ${newStatus}` : `Updated ${id} to ${newStatus}`;
      showFeedback('success', actionLabel);
      return true;
    } catch (err) {
      showFeedback('error', err.message || 'Action failed. Please log in as an Analyst.');
      return false;
    } finally {
      setIsSavingAction(false);
    }
  };

  const openOverrideModal = (tx) => {
    setEditingTx(tx);
    const defaultNext =
      tx.previousStatus && tx.previousStatus !== tx.status
        ? tx.previousStatus
        : tx.status === 'FLAGGED'
          ? 'SAFE'
          : 'FLAGGED';
    setOverrideStatus(defaultNext);
    setOverrideNotes('');
  };

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    if (!editingTx) return;
    const id = editingTx.transactionId || editingTx.id;
    const isRevert = Boolean(
      editingTx.previousStatus === overrideStatus ||
      (editingTx.status !== 'FLAGGED' && overrideStatus === 'FLAGGED')
    );
    const ok = await handleAnalystAction(id, overrideStatus, overrideNotes, { isRevert });
    if (ok) {
      setEditingTx(null);
      setOverrideNotes('');
    }
  };

  const tableColumnCount = isAuthenticated ? 7 : 6;

  return (
    <div className="page-wrapper">
      <div className="container">
        {/* Floating Live Alert Toast */}
        {streamAlert && (
          <div style={{
            position: 'fixed',
            top: '84px',
            right: '24px',
            zIndex: 100,
            background: '#FEF2F2',
            border: '1px solid #F87171',
            borderRadius: '10px',
            padding: '14px 18px',
            boxShadow: 'var(--shadow-lg)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            animation: 'fadeIn 0.3s ease',
          }}>
            <ShieldAlert size={24} color="#DC2626" />
            <div>
              <div style={{ fontWeight: 700, color: '#991B1B', fontSize: '0.88rem' }}>
                LIVE FRAUD ALERT TRIGGERED
              </div>
              <div style={{ fontSize: '0.82rem', color: '#7F1D1D' }}>
                {streamAlert.sender} • ${streamAlert.amount?.toLocaleString()} • {streamAlert.country} ({streamAlert.riskScore}% Risk)
              </div>
            </div>
          </div>
        )}

        {/* Action Feedback Toast */}
        {actionFeedback && (
          <div
            role="status"
            style={{
              position: 'fixed',
              bottom: '24px',
              right: '24px',
              zIndex: 110,
              background: actionFeedback.type === 'error' ? '#FEF2F2' : '#ECFDF5',
              border: `1px solid ${actionFeedback.type === 'error' ? '#F87171' : '#6EE7B7'}`,
              color: actionFeedback.type === 'error' ? '#991B1B' : '#065F46',
              borderRadius: '10px',
              padding: '12px 16px',
              boxShadow: 'var(--shadow-lg)',
              fontSize: '0.85rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {actionFeedback.type === 'error' ? <XCircle size={16} /> : <CheckCircle2 size={16} />}
            {actionFeedback.message}
          </div>
        )}

        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="badge badge--neutral">Kaggle-Benchmark Stream</span>
              {isAuthenticated ? (
                <span className="badge badge--safe">Analyst: {user.name}</span>
              ) : (
                <Link to="/login" style={{ textDecoration: 'none' }}>
                  <span className="badge badge--warning">Guest Mode (Click to Sign In)</span>
                </Link>
              )}
            </div>
            <h1 style={{ fontSize: '2.2rem', marginTop: '6px' }}>Fraud Alert Queue & Audit Trail</h1>
            <p className="section-subheading">Triage flagged transactions, simulate real-time feeds, and export audit reports.</p>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Live Stream Simulator Toggle */}
            <button
              onClick={toggleStream}
              className={`btn btn--sm ${isStreaming ? 'btn--primary' : 'btn--outline'}`}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Radio size={14} className={isStreaming ? 'live-pulse' : ''} />
              {isStreaming ? 'Pause Feed' : 'Simulate Live Feed'}
            </button>

            {/* Export Dropdown Box (CSV & PDF) */}
            <div ref={exportMenuRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setExportMenuOpen((prev) => !prev)}
                className="btn btn--sm btn--outline"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                title="Export Compliance Audit Log"
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Download size={14} />
                Export
                <ChevronDown
                  size={14}
                  style={{
                    transform: exportMenuOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease',
                  }}
                />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 6px)',
                    minWidth: '220px',
                    background: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '10px',
                    boxShadow: 'var(--shadow-lg)',
                    padding: '6px',
                    zIndex: 60,
                  }}
                >
                  <div style={{ padding: '6px 10px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Export {filtered.length} record{filtered.length === 1 ? '' : 's'}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportCSV}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 10px',
                      border: 'none',
                      background: 'transparent',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: 'var(--color-ink)',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = '#F8FAFC'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                  >
                    <FileSpreadsheet size={16} color="var(--color-safe)" />
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>Export as CSV</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-muted)' }}>Spreadsheet audit log (.csv)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportPDF}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 10px',
                      border: 'none',
                      background: 'transparent',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: 'var(--color-ink)',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = '#F8FAFC'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                  >
                    <FileText size={16} color="var(--color-flag)" />
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>Export as PDF</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-muted)' }}>Compliance report (.pdf)</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button onClick={refresh} className="btn btn--sm btn--outline" title="Refresh"><RefreshCw size={14} /></button>
            <Link to="/evaluator" className="btn btn--sm btn--navy">+ New Test</Link>
          </div>
        </div>

        {/* Metrics */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          <div className="card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--color-muted)' }}>TOTAL INGESTED</span>
            <h2 style={{ fontSize: '1.8rem', marginTop: '4px' }}>{transactions.length}</h2>
          </div>
          <div className="card" style={{ padding: '16px', borderColor: pending ? 'var(--color-flag)' : 'var(--color-border)' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--color-flag)' }}>NEEDS REVIEW</span>
            <h2 style={{ fontSize: '1.8rem', marginTop: '4px', color: 'var(--color-flag)' }}>{pending}</h2>
          </div>
          <div className="card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.8rem', color: '#B91C1C' }}>CONFIRMED FRAUD</span>
            <h2 style={{ fontSize: '1.8rem', marginTop: '4px', color: '#B91C1C' }}>{blocked}</h2>
          </div>
          <div className="card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--color-safe)' }}>CLEARED (SAFE)</span>
            <h2 style={{ fontSize: '1.8rem', marginTop: '4px', color: 'var(--color-safe)' }}>{safe}</h2>
          </div>
        </div>

        {/* Guest Read-Only Notice */}
        {!isAuthenticated && (
          <div
            className="card"
            style={{
              padding: '14px 18px',
              marginBottom: '20px',
              background: '#FFFBEB',
              borderColor: '#FDE68A',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#92400E', fontSize: '0.88rem' }}>
              <Lock size={16} />
              <span>
                <strong>Analyst Login Required:</strong> Analyst actions (Clear, Block, Revert) are only available after signing in.
              </span>
            </div>
            <Link to="/login" className="btn btn--sm btn--navy">
              Sign In as Analyst
            </Link>
          </div>
        )}

        {/* Toolbar */}
        <div className="card" style={{ padding: '16px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {['ALL', 'FLAGGED', 'BLOCKED', 'SAFE'].map((f) => (
              <button
                key={f}
                className={`btn btn--sm ${filter === f ? 'btn--navy' : 'btn--outline'}`}
                onClick={() => setFilter(f)}
              >
                {f === 'FLAGGED' ? `Needs Review (${pending})` : f.charAt(0) + f.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div style={{ position: 'relative', minWidth: '220px' }}>
            <input
              type="text"
              placeholder="Search sender or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="form-input"
              style={{ width: '100%', paddingLeft: '32px' }}
            />
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-muted)' }} />
          </div>
        </div>

        {/* Table */}
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Txn ID</th>
                <th>Sender / Cardholder</th>
                <th>Amount</th>
                <th>Risk</th>
                <th>Triggered Signals</th>
                <th>Status</th>
                {isAuthenticated && <th style={{ textAlign: 'right' }}>Analyst Action</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={tableColumnCount} style={{ textAlign: 'center', padding: '30px' }}>Loading transactions...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={tableColumnCount} style={{ textAlign: 'center', padding: '30px', color: 'var(--color-muted)' }}>No records match filter.</td></tr>
              ) : (
                filtered.map((tx) => {
                  const id = tx.transactionId || tx.id;
                  const key = tx._id || id;
                  const statusMeta = STATUS_META[tx.status] || STATUS_META.SAFE;
                  const hasPreviousDiff = Boolean(tx.previousStatus && tx.previousStatus !== tx.status);
                  const revertTarget = hasPreviousDiff ? tx.previousStatus : 'FLAGGED';
                  const revertLabel = hasPreviousDiff
                    ? `Revert to ${STATUS_META[revertTarget]?.shortLabel || revertTarget}`
                    : tx.status === 'BLOCKED'
                      ? 'Revert to Review'
                      : 'Flag';

                  return (
                    <tr key={key}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{id}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{tx.sender}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-muted)' }}>{tx.country}</div>
                      </td>
                      <td style={{ fontWeight: 600, fontFamily: 'monospace' }}>
                        ${tx.amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: tx.riskScore >= 60 ? 'var(--color-flag)' : tx.riskScore >= 30 ? 'var(--color-warning)' : 'var(--color-safe)' }}>
                          {tx.riskScore}%
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxWidth: '300px' }}>
                          {tx.reasons?.map((r, i) => (
                            <span key={i} style={{ fontSize: '0.75rem', color: '#475569' }}>• {r}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${statusMeta.badgeClass}`} title={tx.reviewerNotes || undefined}>
                          {tx.status}
                        </span>
                        {tx.reviewedBy && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--color-muted)', marginTop: '3px' }}>
                            by {tx.reviewedBy}
                          </div>
                        )}
                        {hasPreviousDiff && (
                          <div style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '1px' }}>
                            prev: {tx.previousStatus}
                          </div>
                        )}
                      </td>
                      {isAuthenticated && (
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            {tx.status === 'FLAGGED' ? (
                              <>
                                <button
                                  onClick={() => handleAnalystAction(id, 'SAFE', 'Cleared as legitimate by analyst')}
                                  disabled={isSavingAction}
                                  className="btn btn--sm btn--outline"
                                  style={{ color: 'var(--color-safe)', borderColor: 'var(--color-safe)' }}
                                  title="Clear as Legitimate"
                                >
                                  <CheckCircle2 size={13} /> Clear
                                </button>
                                <button
                                  onClick={() => handleAnalystAction(id, 'BLOCKED', 'Confirmed fraud & blocked by analyst')}
                                  disabled={isSavingAction}
                                  className="btn btn--sm btn--primary"
                                  title="Confirm Fraud & Block"
                                >
                                  <XCircle size={13} /> Block
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() =>
                                  handleAnalystAction(
                                    id,
                                    revertTarget,
                                    `Reverted from ${tx.status} to ${revertTarget} by analyst`,
                                    { isRevert: true }
                                  )
                                }
                                disabled={isSavingAction}
                                className="btn btn--sm btn--outline"
                                style={{
                                  color: tx.status === 'SAFE' && !hasPreviousDiff ? 'var(--color-warning)' : 'var(--color-navy)',
                                  borderColor: tx.status === 'SAFE' && !hasPreviousDiff ? 'var(--color-warning)' : 'var(--color-border)',
                                }}
                                title={
                                  hasPreviousDiff
                                    ? `Revert back to previous status (${revertTarget})`
                                    : tx.status === 'BLOCKED'
                                      ? 'Revert back to Needs Review'
                                      : 'Flag for manual review'
                                }
                              >
                                {tx.status === 'SAFE' && !hasPreviousDiff ? <Flag size={13} /> : <RotateCcw size={13} />}
                                {revertLabel}
                              </button>
                            )}
                            <button
                              onClick={() => openOverrideModal(tx)}
                              disabled={isSavingAction}
                              className="btn btn--sm btn--outline"
                              title="Change status or add audit note"
                              style={{ padding: '6px 9px' }}
                            >
                              <Edit3 size={13} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Analyst Override & Revert Modal */}
      {isAuthenticated && editingTx && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 120,
          }}
          onClick={() => setEditingTx(null)}
        >
          <div
            className="card"
            style={{ width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', padding: '24px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-muted)', fontWeight: 600 }}>ANALYST OVERRIDE & REVERT</span>
                <h3 style={{ fontFamily: 'monospace', marginTop: '2px' }}>{editingTx.transactionId || editingTx.id}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="btn btn--sm btn--outline"
                style={{ padding: '6px' }}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid var(--color-border)', marginBottom: '18px', fontSize: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <strong>{editingTx.sender}</strong>
                <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>${editingTx.amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-muted)', fontSize: '0.78rem' }}>
                <span>{editingTx.country} • Risk: {editingTx.riskScore}%</span>
                <span>Current: <strong>{editingTx.status}</strong></span>
              </div>
            </div>

            <form onSubmit={handleSaveOverride} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Select New Status</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {['SAFE', 'FLAGGED', 'BLOCKED'].map((statusOption) => {
                    const active = overrideStatus === statusOption;
                    return (
                      <button
                        key={statusOption}
                        type="button"
                        onClick={() => setOverrideStatus(statusOption)}
                        className={`btn btn--sm ${active ? 'btn--navy' : 'btn--outline'}`}
                        style={{ width: '100%', justifyContent: 'center' }}
                      >
                        {statusOption === 'FLAGGED' ? 'FLAGGED (Review)' : statusOption}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Analyst Justification / Audit Note</label>
                <textarea
                  rows={3}
                  value={overrideNotes}
                  onChange={(e) => setOverrideNotes(e.target.value)}
                  placeholder="Explain why this transaction status is being changed or reverted..."
                  className="form-input"
                  style={{ width: '100%', resize: 'vertical' }}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                  {QUICK_NOTES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setOverrideNotes(preset)}
                      style={{
                        fontSize: '0.72rem',
                        padding: '4px 8px',
                        borderRadius: '999px',
                        border: '1px solid var(--color-border)',
                        background: '#F8FAFC',
                        color: 'var(--color-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              {editingTx.reviewHistory && editingTx.reviewHistory.length > 0 && (
                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, marginBottom: '8px', color: 'var(--color-navy)' }}>
                    <History size={14} /> Audit History ({editingTx.reviewHistory.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '130px', overflowY: 'auto' }}>
                    {editingTx.reviewHistory.slice().reverse().map((entry, idx) => (
                      <div key={idx} style={{ fontSize: '0.76rem', padding: '6px 8px', background: '#F8FAFC', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
                        <div style={{ fontWeight: 600 }}>
                          {entry.fromStatus} → {entry.toStatus}
                          {entry.isRevert ? ' (Reverted)' : ''} • {entry.reviewedBy}
                        </div>
                        <div style={{ color: 'var(--color-muted)', marginTop: '2px' }}>
                          {entry.notes} ({formatDateTime(entry.reviewedAt)})
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
                <button type="button" onClick={() => setEditingTx(null)} className="btn btn--sm btn--outline">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingAction} className="btn btn--sm btn--primary">
                  {isSavingAction ? 'Saving...' : 'Save Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
