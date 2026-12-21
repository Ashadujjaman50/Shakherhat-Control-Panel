/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout.js';
import Login from './pages/Login.js';
import Dashboard from './pages/Dashboard.js';
import Orders from './pages/Orders.js';
import OrderDetail from './pages/OrderDetail.js';
import OrderExchange from './pages/OrderExchange.js';
import POS from './pages/POS.js';
import Purchases from './pages/Purchases.js';
import ProductPurchase from './pages/ProductPurchase.js';
import ProductPurchaseHistory from './pages/ProductPurchaseHistory.js';
import Suppliers from './pages/Suppliers.js';
import Accounts from './pages/Accounts.js';
import Customers from './pages/Customers.js';
import Settings from './pages/Settings.js';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { ThemeProvider } from './context/ThemeContext.js';
import { FeedbackProvider } from './components/ui/feedback.js';
import Icon from './components/ui/Icon.js';

function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background" role="status" aria-live="polite">
      <img src="/logo.png" alt="" className="h-12 w-12 object-contain" />
      <div className="flex items-center gap-2 text-sm text-on-surface-variant">
        <Icon name="progress_activity" size={16} className="animate-spin text-primary" />
        Loading Shakherhat…
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <FeedbackProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />

              {/* Protected Routes */}
              <Route path="/" element={<ProtectedRoute><Layout><Dashboard /></Layout></ProtectedRoute>} />
              <Route path="/dashboard" element={<ProtectedRoute><Layout><Dashboard /></Layout></ProtectedRoute>} />
              <Route path="/orders" element={<ProtectedRoute><Layout><Orders /></Layout></ProtectedRoute>} />
              <Route path="/orders/:id" element={<ProtectedRoute><Layout><OrderDetail /></Layout></ProtectedRoute>} />
              <Route path="/orders/:id/exchange" element={<ProtectedRoute><Layout><OrderExchange /></Layout></ProtectedRoute>} />
              <Route path="/pos" element={<ProtectedRoute><Layout><POS /></Layout></ProtectedRoute>} />
              <Route path="/purchases" element={<ProtectedRoute><Layout><Purchases /></Layout></ProtectedRoute>} />
              <Route path="/product-purchase" element={<ProtectedRoute><Layout><ProductPurchase /></Layout></ProtectedRoute>} />
              <Route path="/product-history" element={<ProtectedRoute><Layout><ProductPurchaseHistory /></Layout></ProtectedRoute>} />
              <Route path="/product-history/:productId" element={<ProtectedRoute><Layout><ProductPurchaseHistory /></Layout></ProtectedRoute>} />
              <Route path="/suppliers" element={<ProtectedRoute><Layout><Suppliers /></Layout></ProtectedRoute>} />
              <Route path="/accounts" element={<ProtectedRoute><Layout><Accounts /></Layout></ProtectedRoute>} />
              <Route path="/customers" element={<ProtectedRoute><Layout><Customers /></Layout></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute><Layout><Settings /></Layout></ProtectedRoute>} />

              <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
          </BrowserRouter>
        </FeedbackProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
