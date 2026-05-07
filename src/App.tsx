import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { NotificationPrefsProvider } from "@/hooks/useNotificationPreferences";
import { TelemetryProvider } from "@/contexts/TelemetryContext";
import { FeatureFlagsProvider, useFeatureFlags } from "@/hooks/useFeatureFlags";
import { usePageTracking } from "@/hooks/usePageTracking";
import ConsentBanner from "@/components/telemetry/ConsentBanner";
import Index from "./pages/Index";
import Login from "./pages/Login";

// Debug panel only ships in dev builds — completely tree-shaken in prod.
const DebugPanel = import.meta.env.DEV
  ? lazy(() => import("@/components/debug/DebugPanel"))
  : () => null;

// Lazy-load less-critical routes for a faster initial load
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Admin = lazy(() => import("./pages/Admin"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Feed = lazy(() => import("./pages/Feed"));

/**
 * Warm the Feed chunk in the background so navigating to /feed feels instant.
 * Only runs when the user is on the home route to avoid wasted work elsewhere.
 */
const FeedPreloader = () => {
  const location = useLocation();
  const { feedEnabled } = useFeatureFlags();
  useEffect(() => {
    if (!feedEnabled) return;
    if (location.pathname !== "/") return;
    const id = window.setTimeout(() => { void import("./pages/Feed"); }, 1500);
    return () => window.clearTimeout(id);
  }, [location.pathname, feedEnabled]);
  return null;
};

const queryClient = new QueryClient();

const RouteFallback = () => (
  <div className="flex h-screen items-center justify-center bg-background">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
  </div>
);

const FeedRoute = () => {
  const { feedEnabled, isLoading } = useFeatureFlags();
  if (isLoading) return <RouteFallback />;
  if (!feedEnabled) return <Navigate to="/" replace />;
  return <Feed />;
};

const PageTracker = () => { usePageTracking(); return null; };

const AdminRoute = () => {
  const { user, isAdmin, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login?redirect=/admin" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return <Admin />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
        <TelemetryProvider>
          <NotificationPrefsProvider>
            <FeatureFlagsProvider>
              <TooltipProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <PageTracker />
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<Index />} />
                    <Route path="/feed" element={<FeedRoute />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/admin" element={<AdminRoute />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </Suspense>
                <FeedPreloader />
                <Suspense fallback={null}>
                  <DebugPanel />
                </Suspense>
                <ConsentBanner />
              </BrowserRouter>
              </TooltipProvider>
            </FeatureFlagsProvider>
          </NotificationPrefsProvider>
        </TelemetryProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
