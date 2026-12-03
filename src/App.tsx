import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AppLayout } from './components/AppLayout';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import type { UserRole } from './lib/types';
import { ArticlesPage } from './pages/ArticlesPage';
import { ClientsPage } from './pages/ClientsPage';
import { DashboardPage } from './pages/DashboardPage';
import { EditorAdminPage } from './pages/EditorAdminPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { LoginPage } from './pages/LoginPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesPage } from './pages/SalesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TeamPage } from './pages/TeamPage';
import { TraceabilityPage } from './pages/TraceabilityPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      retry: 1,
    },
  },
});

const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  roles?: UserRole[];
}> = ({ children, roles }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-sm text-slate-500">
        Vérification de session…
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/connexion" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

const ThemedToaster: React.FC = () => {
  const { theme } = useTheme();
  return <Toaster richColors theme={theme} position="bottom-right" />;
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/connexion" element={<LoginPage />} />
              <Route path="/activation" element={<OnboardingPage />} />
              <Route path="/editeur" element={<EditorAdminPage />} />

              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route path="/ventes" element={<SalesPage />} />
                <Route path="/articles" element={<ArticlesPage />} />
                <Route path="/clients" element={<ClientsPage />} />
                <Route
                  path="/achats"
                  element={
                    <ProtectedRoute roles={['patron', 'gerant']}>
                      <PurchasesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/depenses"
                  element={
                    <ProtectedRoute roles={['patron', 'gerant']}>
                      <ExpensesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/tracabilite"
                  element={
                    <ProtectedRoute roles={['patron', 'gerant']}>
                      <TraceabilityPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/rapports"
                  element={
                    <ProtectedRoute roles={['patron', 'gerant']}>
                      <ReportsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/equipe"
                  element={
                    <ProtectedRoute roles={['patron']}>
                      <TeamPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parametres"
                  element={
                    <ProtectedRoute roles={['patron']}>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
          <ThemedToaster />
          <OfflineIndicator />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
