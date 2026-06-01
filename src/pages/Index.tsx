import { lazy, Suspense, useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate, Link } from "react-router-dom";
import ConversationList from "@/components/chat/ConversationList";
const StoriesBar = lazy(() => import("@/components/stories/StoriesBar"));
const ChatView = lazy(() => import("@/components/chat/ChatView"));
import { MessageCircle, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useGlobalMessageNotifications } from "@/hooks/useGlobalMessageNotifications";
import { AudioCallProvider } from "@/contexts/AudioCallContext";
const CallOverlay = lazy(() => import("@/components/chat/CallOverlay"));
import AppShell from "@/components/layout/AppShell";

const Index = () => {
  const { user, isLoading, isAdmin } = useAuth();
  const [activeConversation, setActiveConversation] = useState<string | null>(null);

  const openConversation = useCallback((id: string) => {
    setActiveConversation(id);
  }, []);

  useGlobalMessageNotifications(activeConversation, openConversation);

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

  if (!user) return <Navigate to="/login" />;

  return (
    <AudioCallProvider>
      <AppShell hideMobileTabs={!!activeConversation}>
      <div className="flex h-full bg-background overflow-hidden">
        {/* Left sidebar */}
        <div
          className={cn(
            "flex flex-col h-full",
            "w-full md:w-80 lg:w-96 md:border-r md:border-border md:shrink-0",
            activeConversation && "hidden md:flex",
          )}
        >
          {/* Admin link */}
          {isAdmin && (
            <Link to="/admin" className="block">
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-2 rounded-none border-b border-border text-primary"
              >
                <Shield className="h-4 w-4" /> Admin Dashboard
              </Button>
            </Link>
          )}

          <Suspense fallback={<div className="h-[88px] border-b border-border" />}>
            <StoriesBar />
          </Suspense>
          <ConversationList activeConversation={activeConversation} onSelectConversation={setActiveConversation} />
        </div>

        {/* Right chat area */}
        <div className={cn("flex-1 h-full min-w-0", !activeConversation && "hidden md:flex")}>
          {activeConversation ? (
            <Suspense fallback={<div className="flex h-full items-center justify-center text-muted-foreground">Loading chat...</div>}>
              <ChatView conversationId={activeConversation} onBack={() => setActiveConversation(null)} />
            </Suspense>
          ) : (
            <div className="flex h-full flex-col items-center justify-center text-muted-foreground px-6 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/10 mb-4">
                <MessageCircle className="h-10 w-10 text-primary" />
              </div>
              <h2 className="text-2xl font-display font-bold text-foreground mb-1 tracking-tight">ChatVibe</h2>
              <p className="text-sm">Select a conversation or start a new one</p>
            </div>
          )}
        </div>
      </div>
      <Suspense fallback={null}>
        <CallOverlay />
      </Suspense>
      </AppShell>
    </AudioCallProvider>
  );
};

export default Index;
