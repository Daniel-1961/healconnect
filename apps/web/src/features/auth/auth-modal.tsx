import type { AuthResponse } from "@healconnect/shared";
import { Dialog } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { postLoginPath } from "./AuthShell";
import { LoginModalContent } from "./LoginPage";
import { SignupModalContent } from "./SignupPage";

interface AuthModalState {
  mode: "login" | "signup";
  from?: string | null;
  tab?: "phone" | "email";
  message?: string;
  signupTicket?: string;
}

interface AuthModalCtx {
  openLogin: (opts?: { from?: string | null; tab?: "phone" | "email"; message?: string }) => void;
  openSignup: (opts?: { from?: string | null; signupTicket?: string }) => void;
  close: () => void;
}

const Ctx = React.createContext<AuthModalCtx | null>(null);

export function AuthModalProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [modal, setModal] = React.useState<AuthModalState | null>(null);

  const openLogin = React.useCallback(
    (opts?: { from?: string | null; tab?: "phone" | "email"; message?: string }) => {
      setModal({ mode: "login", ...opts });
    },
    [],
  );

  const openSignup = React.useCallback((opts?: { from?: string | null; signupTicket?: string }) => {
    setModal({ mode: "signup", ...opts });
  }, []);

  const close = React.useCallback(() => setModal(null), []);

  const handleAuthenticated = React.useCallback(
    (r: AuthResponse) => {
      const targetFrom = modal?.from;
      setModal(null);
      if (targetFrom) {
        navigate(postLoginPath(r.user.role, targetFrom), { replace: true });
      } else if (r.user.role === "PROFESSIONAL") {
        navigate("/pro", { replace: true });
      }
    },
    [modal?.from, navigate],
  );

  return (
    <Ctx.Provider value={{ openLogin, openSignup, close }}>
      {children}
      <Dialog
        open={modal !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        hideHeader
        title={modal?.mode === "signup" ? t("auth.signupTitle") : t("auth.loginTitle")}
        closeLabel={t("common.close")}
        className="overflow-hidden rounded-none p-0 sm:max-w-2xl sm:rounded-none md:max-w-3xl"
      >
        {modal?.mode === "login" && (
          <LoginModalContent
            initialTab={modal.tab ?? "phone"}
            initialMessage={modal.message}
            from={modal.from}
            headingLevel={2}
            onClose={close}
            onSwitchToSignup={(signupTicket) =>
              setModal((cur) => ({ mode: "signup", from: cur?.from, signupTicket }))
            }
            onAuthenticated={handleAuthenticated}
          />
        )}
        {modal?.mode === "signup" && (
          <SignupModalContent
            ticketFromLogin={modal.signupTicket}
            from={modal.from}
            headingLevel={2}
            onClose={close}
            onSwitchToLogin={() => setModal((cur) => ({ mode: "login", from: cur?.from }))}
            onAuthenticated={handleAuthenticated}
          />
        )}
      </Dialog>
    </Ctx.Provider>
  );
}

export function useAuthModal() {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error("useAuthModal must be used inside AuthModalProvider");
  return ctx;
}
