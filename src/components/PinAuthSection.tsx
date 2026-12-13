import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  formatFirebaseAuthError,
  getRememberedPinEmail,
  hasPinProvider,
  isFirebaseUserVerified,
  linkOrUpdatePinForCurrentUser,
  refreshCurrentUser,
  registerWithPin,
  resendVerificationEmail,
  sendPinResetEmail,
  setRememberedPinEmail,
  signInWithPin,
  type ParsedAuthError,
} from '../lib/firebase';

interface PinLoginFormProps {
  onSignInGoogle: () => Promise<void>;
  onSuccess?: () => void;
  compact?: boolean;
}

export function PinLoginForm({
  onSignInGoogle,
  onSuccess,
  compact = false,
}: PinLoginFormProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState<string>(() => getRememberedPinEmail());
  const [editingEmail, setEditingEmail] = useState<boolean>(
    () => getRememberedPinEmail() === ''
  );
  const [pin, setPin] = useState<string>('');
  const [showPin, setShowPin] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState<boolean>(false);
  const [errorInfo, setErrorInfo] = useState<ParsedAuthError | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState<boolean>(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setInfoMessage(null);
    setCopiedDomain(false);

    const cleanEmail = email.trim();
    const cleanPin = pin.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorInfo({ message: 'Inserisci un indirizzo email valido.' });
      return;
    }
    if (cleanPin.length < 6) {
      setErrorInfo({
        message: 'Il codice PIN deve contenere almeno 6 cifre o caratteri.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithPin(cleanEmail, cleanPin);
      } else {
        await registerWithPin(cleanEmail, cleanPin);
      }
      setPin('');
      onSuccess?.();
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    setCopiedDomain(false);
    setIsGoogleLoading(true);
    try {
      await onSignInGoogle();
      onSuccess?.();
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleResetPin = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setEditingEmail(true);
      setErrorInfo({
        message: 'Inserisci la tua email per ricevere il link di ripristino PIN.',
      });
      return;
    }
    setIsSubmitting(true);
    try {
      await sendPinResetEmail(cleanEmail);
      setInfoMessage(`Link di ripristino PIN inviato a ${cleanEmail}.`);
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const [showPinOption, setShowPinOption] = useState<boolean>(false);

  return (
    <div className={compact ? 'space-y-2.5 text-xs' : 'space-y-3 text-xs'}>
      {/* Primary Provider: Google Sign-In */}
      <button
        type="button"
        disabled={isSubmitting || isGoogleLoading}
        onClick={() => void handleGoogleClick()}
        className="w-full inline-flex items-center justify-center gap-2 px-3 h-9 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 rounded-md transition-colors cursor-pointer shadow-2xs"
      >
        {isGoogleLoading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <LogIn className="w-4 h-4" />
        )}
        <span>{isGoogleLoading ? 'Accesso Google...' : 'Accedi con Google'}</span>
      </button>

      {errorInfo && !showPinOption && (
        <div className="p-2.5 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 text-[11px] text-rose-800 dark:text-rose-200 space-y-2">
          <div className="font-semibold">{errorInfo.message}</div>
          {errorInfo.unauthorizedDomain && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!errorInfo.unauthorizedDomain) return;
                  void navigator.clipboard
                    ?.writeText(errorInfo.unauthorizedDomain)
                    .then(() => {
                      setCopiedDomain(true);
                      setTimeout(() => setCopiedDomain(false), 2000);
                    });
                }}
                className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded hover:bg-rose-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedDomain ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span>Copiato</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copia dominio</span>
                  </>
                )}
              </button>
              <a
                href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-rose-700 text-white rounded hover:bg-rose-800"
              >
                <span>Firebase Auth</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => {
            setShowPinOption((prev) => !prev);
            setErrorInfo(null);
            setInfoMessage(null);
          }}
          className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline underline-offset-2 cursor-pointer"
        >
          {showPinOption ? 'Nascondi accesso Email/PIN' : 'Oppure accedi con Email e PIN'}
        </button>
      </div>

      {showPinOption && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          {/* Mode Switch */}
          <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorInfo(null);
                setInfoMessage(null);
              }}
              className={`py-1.5 text-[11px] rounded transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Accedi con PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorInfo(null);
                setInfoMessage(null);
              }}
              className={`py-1.5 text-[11px] rounded transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Crea nuovo PIN
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
            {!editingEmail && email && mode === 'login' ? (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="min-w-0 truncate text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400 dark:text-slate-500">Email: </span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmail(true);
                    setRememberedPinEmail('');
                  }}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                >
                  Cambia
                </button>
              </div>
            ) : (
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="La tua email (es. nome@gmail.com)"
                className="w-full h-8 px-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none"
              />
            )}

            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Codice PIN (min 6 cifre)"
                className="w-full h-8 pl-8 pr-8 font-mono tracking-wider text-xs text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? 'Nascondi PIN' : 'Mostra PIN'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 h-8 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              <span>
                {isSubmitting
                  ? 'Accesso in corso...'
                  : mode === 'login'
                    ? 'Accedi con PIN'
                    : 'Crea PIN'}
              </span>
            </button>

            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleResetPin()}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                >
                  PIN dimenticato?
                </button>
              </div>
            )}
          </form>

          {infoMessage && (
            <div className="p-2.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-[11px] text-emerald-800 dark:text-emerald-200">
              {infoMessage}
            </div>
          )}

          {errorInfo && (
            <div className="p-2.5 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 text-[11px] text-rose-800 dark:text-rose-200 space-y-2">
              <div className="font-semibold">{errorInfo.message}</div>

              {errorInfo.needsEmailPasswordProvider && (
                <div className="space-y-1.5 text-rose-700 dark:text-rose-300 leading-relaxed">
                  <div>
                    Apri Firebase Console → <strong>Authentication → Sign-in method</strong> e abilita il
                    provider <strong>Email/Password</strong>, poi riprova.
                  </div>
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-rose-700 text-white rounded hover:bg-rose-800"
                  >
                    <span>Abilita Email/Password</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {errorInfo.unauthorizedDomain && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!errorInfo.unauthorizedDomain) return;
                      void navigator.clipboard
                        ?.writeText(errorInfo.unauthorizedDomain)
                        .then(() => {
                          setCopiedDomain(true);
                          setTimeout(() => setCopiedDomain(false), 2000);
                        });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded hover:bg-rose-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedDomain ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Copiato</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copia dominio</span>
                      </>
                    )}
                  </button>
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-rose-700 text-white rounded hover:bg-rose-800"
                  >
                    <span>Firebase Auth</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface PinAccountSettingsProps {
  user: User;
  compact?: boolean;
}

export function PinAccountSettings({ user, compact = false }: PinAccountSettingsProps) {
  const isVerified = isFirebaseUserVerified(user);
  const pinActive = hasPinProvider(user);

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [emailInput, setEmailInput] = useState<string>(
    () => user.email || getRememberedPinEmail()
  );
  const [pinInput, setPinInput] = useState<string>('');
  const [showPin, setShowPin] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRefreshingVerify, setIsRefreshingVerify] = useState<boolean>(false);
  const [isResending, setIsResending] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<ParsedAuthError | null>(null);

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setFeedback(null);

    const cleanPin = pinInput.trim();
    const targetEmail = (user.email || emailInput).trim();

    if (!pinActive && (!targetEmail || !targetEmail.includes('@'))) {
      setErrorInfo({ message: 'Inserisci un indirizzo email valido.' });
      return;
    }
    if (cleanPin.length < 6) {
      setErrorInfo({
        message: 'Il codice PIN deve contenere almeno 6 cifre o caratteri.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await linkOrUpdatePinForCurrentUser(targetEmail, cleanPin);
      setPinInput('');
      setFormOpen(false);
      setFeedback(
        res.verificationSent
          ? 'Codice PIN salvato! Controlla la tua email e clicca il link di verifica per i prossimi accessi solo PIN.'
          : 'Codice PIN salvato su questo account.'
      );
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRefreshVerification = async () => {
    setErrorInfo(null);
    setFeedback(null);
    setIsRefreshingVerify(true);
    try {
      const updated = await refreshCurrentUser();
      if (updated && isFirebaseUserVerified(updated)) {
        setFeedback('Email verificata! Sincronizzazione sbloccata.');
      } else {
        setFeedback('Email non ancora verificata: controlla la posta e clicca sul link ricevuto.');
      }
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsRefreshingVerify(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorInfo(null);
    setFeedback(null);
    setIsResending(true);
    try {
      await resendVerificationEmail();
      setFeedback('Email di verifica inviata di nuovo.');
    } catch (error) {
      setErrorInfo(formatFirebaseAuthError(error));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      {!isVerified && (
        <div className="p-2.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[11px] text-amber-900 dark:text-amber-200 space-y-2">
          <div className="flex items-start gap-1.5">
            <MailCheck className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Verifica l&apos;indirizzo email dal link inviato nella tua casella per attivare Sync e
              Archivio Cloud.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isRefreshingVerify}
              onClick={() => void handleRefreshVerification()}
              className="inline-flex items-center gap-1 px-2 py-1 font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${isRefreshingVerify ? 'animate-spin' : ''}`} />
              <span>Ho verificato</span>
            </button>
            <button
              type="button"
              disabled={isResending}
              onClick={() => void handleResendVerification()}
              className="px-2 py-1 font-semibold bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded hover:bg-amber-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              {isResending ? 'Invio...' : 'Reinvia email'}
            </button>
          </div>
        </div>
      )}

      <div className="p-2 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
              {pinActive ? 'Codice PIN attivo' : 'Accesso rapido con PIN'}
            </span>
          </div>
          {!formOpen && (
            <button
              type="button"
              onClick={() => {
                setFormOpen(true);
                setErrorInfo(null);
                setFeedback(null);
              }}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
            >
              {pinActive ? 'Cambia PIN' : 'Imposta PIN'}
            </button>
          )}
        </div>

        {formOpen && (
          <form onSubmit={(e) => void handleSavePin(e)} className="space-y-1.5">
            {!pinActive && !user.email && (
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email associata al PIN"
                className="w-full h-7 px-2 text-[11px] text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded focus:border-blue-600 focus:outline-none"
              />
            )}

            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Nuovo PIN (min 6 cifre)"
                className="w-full h-7 pl-2 pr-7 font-mono tracking-wider text-[11px] text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:tracking-normal bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPin((p) => !p)}
                aria-label={showPin ? 'Nascondi PIN' : 'Mostra PIN'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                {showPin ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 h-7 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded cursor-pointer"
              >
                {isSaving ? 'Salvo...' : 'Salva PIN'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setPinInput('');
                  setErrorInfo(null);
                }}
                className="px-2 h-7 text-[11px] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Annulla
              </button>
            </div>
          </form>
        )}

        {feedback && (
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 leading-snug">
            {feedback}
          </div>
        )}

        {errorInfo && (
          <div className="text-[11px] text-rose-700 dark:text-rose-300 space-y-1">
            <div>{errorInfo.message}</div>
            {errorInfo.needsEmailPasswordProvider && (
              <a
                href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                <span>Abilita Email/Password su Firebase Console</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
