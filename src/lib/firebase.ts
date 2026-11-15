import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithCredential,
  onIdTokenChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const PIN_EMAIL_STORAGE_KEY = 'quotappg_pin_email_v1';

const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function getRememberedPinEmail(): string {
  try {
    return localStorage.getItem(PIN_EMAIL_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setRememberedPinEmail(email: string): void {
  const trimmed = email.trim();
  try {
    if (trimmed) {
      localStorage.setItem(PIN_EMAIL_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(PIN_EMAIL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isFirebaseUserVerified(user: User | null): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export function hasPinProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export interface ParsedAuthError {
  message: string;
  unauthorizedDomain?: string;
  needsEmailPasswordProvider?: boolean;
}

export function formatFirebaseAuthError(error: unknown): ParsedAuthError {
  const rawErr = error instanceof Error ? error.message : String(error);
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (rawErr.includes('unauthorized-domain')) {
    return {
      message: `Il dominio "${host}" non è autorizzato in Firebase Authentication.`,
      unauthorizedDomain: host,
    };
  }
  if (rawErr.includes('operation-not-allowed')) {
    return {
      message:
        'L’accesso con Email/PIN non è ancora abilitato in Firebase Authentication.',
      needsEmailPasswordProvider: true,
    };
  }
  if (rawErr.includes('popup-blocked')) {
    return {
      message:
        'Il browser ha bloccato il popup di accesso Google. Consenti i popup per questo sito e riprova.',
    };
  }
  if (rawErr.includes('popup-closed-by-user')) {
    return {
      message: 'Accesso Google annullato.',
    };
  }
  if (
    rawErr.includes('invalid-credential') ||
    rawErr.includes('wrong-password') ||
    rawErr.includes('user-not-found')
  ) {
    return {
      message: 'Email o codice PIN non corretti.',
    };
  }
  if (rawErr.includes('email-already-in-use')) {
    return {
      message:
        'Questa email è già collegata a un profilo (es. Google). Accedi con Google una sola volta e imposta il PIN per collegarlo allo stesso account.',
    };
  }
  if (rawErr.includes('weak-password')) {
    return {
      message: 'Il codice PIN deve contenere almeno 6 cifre o caratteri.',
    };
  }
  if (rawErr.includes('invalid-email')) {
    return {
      message: 'Inserisci un indirizzo email valido.',
    };
  }
  if (rawErr.includes('too-many-requests')) {
    return {
      message: 'Troppi tentativi ravvicinati. Attendi qualche minuto e riprova.',
    };
  }
  if (rawErr.includes('requires-recent-login')) {
    return {
      message: 'Per sicurezza, esci e rientra prima di modificare il codice PIN.',
    };
  }
  if (rawErr.includes('provider-already-linked')) {
    return {
      message: 'Un codice PIN è già collegato a questo account.',
    };
  }
  return {
    message: 'Impossibile completare l’autenticazione in questo momento.',
  };
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (result.user.email) {
    setRememberedPinEmail(result.user.email);
  }
  return result.user;
}

export async function signInWithPin(email: string, pin: string): Promise<User> {
  const cleanEmail = email.trim();
  const cleanPin = pin.trim();
  const result = await signInWithEmailAndPassword(auth, cleanEmail, cleanPin);
  setRememberedPinEmail(cleanEmail);
  return result.user;
}

export async function registerWithPin(email: string, pin: string): Promise<User> {
  const cleanEmail = email.trim();
  const cleanPin = pin.trim();
  const result = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPin);
  setRememberedPinEmail(cleanEmail);
  if (!result.user.emailVerified) {
    try {
      await sendEmailVerification(result.user);
    } catch {
      // Allow user to retry resend in UI if rate-limited
    }
  }
  return result.user;
}

export async function linkOrUpdatePinForCurrentUser(
  email: string,
  pin: string
): Promise<{ user: User; verificationSent: boolean }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Nessun utente autenticato.');
  }

  const cleanPin = pin.trim();
  const cleanEmail = (email || currentUser.email || '').trim();
  let verificationSent = false;

  if (hasPinProvider(currentUser)) {
    await updatePassword(currentUser, cleanPin);
  } else {
    if (!cleanEmail) {
      throw new Error('auth/invalid-email');
    }
    const credential = EmailAuthProvider.credential(cleanEmail, cleanPin);
    await linkWithCredential(currentUser, credential);
  }

  if (cleanEmail) {
    setRememberedPinEmail(cleanEmail);
  }

  if (!currentUser.emailVerified) {
    try {
      await sendEmailVerification(currentUser);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
  }

  return { user: currentUser, verificationSent };
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) return;
  await sendEmailVerification(auth.currentUser);
}

export async function refreshCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function sendPinResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  return onIdTokenChanged(auth, callback);
}
