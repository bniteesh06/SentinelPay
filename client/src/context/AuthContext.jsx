import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('sentinelpay_user');
      const token = localStorage.getItem('sentinelpay_token');
      if (!saved || !token) return null;
      const parsed = JSON.parse(saved);
      return parsed && (parsed.token || token) ? { ...parsed, token: parsed.token || token } : null;
    } catch {
      return null;
    }
  });

  const login = async (email, password) => {
    try {
      const res = await api.login(email, password);
      if (res && res.data) {
        setUser(res.data);
        localStorage.setItem('sentinelpay_user', JSON.stringify(res.data));
        localStorage.setItem('sentinelpay_token', res.data.token);
        return res.data;
      }
    } catch (err) {
      // Offline / network fallback only when backend is unreachable
      if (!err.status && email === 'niteesh@sentinelpay.com' && password === 'admin123') {
        const fallbackUser = { name: 'Niteesh Balajee', email, role: 'Senior Analyst', token: 'demo-token', isOfflineSession: true };
        setUser(fallbackUser);
        localStorage.setItem('sentinelpay_user', JSON.stringify(fallbackUser));
        localStorage.setItem('sentinelpay_token', fallbackUser.token);
        return fallbackUser;
      }
      throw err;
    }
  };

  const register = async (name, email, password) => {
    try {
      const res = await api.register(name, email, password);
      if (res && res.data) {
        setUser(res.data);
        localStorage.setItem('sentinelpay_user', JSON.stringify(res.data));
        localStorage.setItem('sentinelpay_token', res.data.token);
        return res.data;
      }
    } catch (err) {
      if (!err.status && err.message && (err.message.includes('fetch') || err.message.includes('Failed'))) {
        const fallbackUser = { name, email, role: 'Analyst', token: 'offline-token', isOfflineSession: true };
        setUser(fallbackUser);
        localStorage.setItem('sentinelpay_user', JSON.stringify(fallbackUser));
        localStorage.setItem('sentinelpay_token', fallbackUser.token);
        return fallbackUser;
      }
      throw err;
    }
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('sentinelpay_user');
    localStorage.removeItem('sentinelpay_token');
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, isAuthenticated: Boolean(user && user.token) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
