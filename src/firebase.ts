import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_CONFIG = firebaseConfig;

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

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedStorage: FirebaseStorage | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    cachedApp = getApps()[0] ?? initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
  }
  return cachedAuth;
}

export function getFirestoreDb(): Firestore {
  if (!cachedDb) {
    const app = getFirebaseApp();
    try {
      cachedDb = initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 20 },
        },
        firebaseConfig.firestoreDatabaseId,
      );
    } catch {
      cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
  return cachedDb;
}

export function getFirebaseStorage(): FirebaseStorage {
  if (!cachedStorage) {
    cachedStorage = getStorage(getFirebaseApp());
  }
  return cachedStorage;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const auth = getFirebaseAuth();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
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

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup(): Promise<User> {
  const auth = getFirebaseAuth();
  const cred = await signInWithPopup(auth, googleAuthProvider);
  return cred.user;
}

/**
 * Full-page Google sign-in fallback for browsers that block or close popups.
 * The caller stores any post-login return path in sessionStorage before calling.
 */
export async function signInWithGoogleRedirect(): Promise<void> {
  await signInWithRedirect(getFirebaseAuth(), googleAuthProvider);
}

/** Resolves the result of a pending full-page Google sign-in after app reload. */
export async function completeGoogleRedirectSignIn(): Promise<User | null> {
  const result = await getRedirectResult(getFirebaseAuth());
  return result?.user ?? null;
}

export async function signInWithFirebaseEmail(email: string, password: string): Promise<User> {
  const auth = getFirebaseAuth();
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signUpWithFirebaseEmail(
  displayName: string,
  email: string,
  password: string,
): Promise<User> {
  const auth = getFirebaseAuth();
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    await firebaseUpdateProfile(cred.user, { displayName: displayName.trim() });
  }
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function resendFirebaseVerificationEmail(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser) {
    throw new Error('No signed-in Firebase user to send verification email.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  await sendPasswordResetEmail(auth, email);
}

export async function signOutFirebaseUser(): Promise<void> {
  const auth = getFirebaseAuth();
  await firebaseSignOut(auth);
}

function normalizeBoundedDisplayName(raw: string | undefined | null, email: string | null): string {
  const base = (raw || email?.split('@')[0] || 'Community Member').trim();
  if (base.length < 2) return 'Community Member';
  return base.slice(0, 60);
}

function isOfflineConnectivityError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

/**
 * Synchronizes verified Firebase user state across the Three-Document split model
 * enforced by firestore.rules & firebase-blueprint.json:
 * - /users/{uid} (UserPublic, no email PII)
 * - /users/{uid}/private/info (UserPrivateInfo, email PII isolated)
 * - /userProfiles/{uid} (UserProfile, onboardingStatus)
 */
export async function syncUserDocumentToFirestore(user: User, displayNameOverride?: string): Promise<void> {
  if (!user.emailVerified) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  // Ensure cached Firebase Auth JWT reflects recent email verification before rules check token.email_verified
  try {
    const tokenResult = await user.getIdTokenResult();
    if (!tokenResult.claims.email_verified) {
      const refreshed = await user.getIdTokenResult(true);
      if (!refreshed.claims.email_verified) return;
    }
  } catch {
    return;
  }

  const db = getFirestoreDb();
  const displayName = normalizeBoundedDisplayName(displayNameOverride || user.displayName, user.email);

  const publicPath = `users/${user.uid}`;
  const publicRef = doc(db, 'users', user.uid);
  let publicExists = false;
  let existingPublicName = '';
  try {
    const snap = await getDoc(publicRef);
    publicExists = snap.exists();
    existingPublicName = publicExists ? String(snap.data()?.displayName ?? '') : '';
  } catch (err) {
    if (isOfflineConnectivityError(err)) return;
    handleFirestoreError(err, OperationType.GET, publicPath);
  }

  try {
    if (!publicExists) {
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (existingPublicName !== displayName) {
      await updateDoc(publicRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, publicExists ? OperationType.UPDATE : OperationType.CREATE, publicPath);
  }

  const privatePath = `users/${user.uid}/private/info`;
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  const emailValue = (user.email || `${user.uid}@unverified.invalid`).slice(0, 180);
  let privateExists = false;
  let existingEmail = '';
  let hasCreatedAt = false;
  try {
    const privSnap = await getDoc(privateRef);
    privateExists = privSnap.exists();
    if (privateExists) {
      const privData = privSnap.data();
      existingEmail = String(privData?.email ?? '');
      hasCreatedAt = Boolean(privData?.createdAt);
    }
  } catch (err) {
    if (isOfflineConnectivityError(err)) return;
    handleFirestoreError(err, OperationType.GET, privatePath);
  }

  try {
    if (!privateExists) {
      await setDoc(privateRef, {
        uid: user.uid,
        email: emailValue,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (existingEmail !== emailValue || !hasCreatedAt) {
      await updateDoc(privateRef, {
        email: emailValue,
        ...(hasCreatedAt ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, privateExists ? OperationType.UPDATE : OperationType.CREATE, privatePath);
  }

  const profilePath = `userProfiles/${user.uid}`;
  const profileRef = doc(db, 'userProfiles', user.uid);
  let profileExists = false;
  try {
    const profSnap = await getDoc(profileRef);
    profileExists = profSnap.exists();
  } catch (err) {
    if (isOfflineConnectivityError(err)) return;
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  if (!profileExists) {
    try {
      await setDoc(profileRef, {
        uid: user.uid,
        displayName,
        onboardingStatus: 'not_started',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, profilePath);
    }
  }
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'Browser is currently offline.' };
  }
  try {
    const db = getFirestoreDb();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, error: 'Firestore client is offline or configuration could not be reached.' };
    }
    return { ok: true };
  }
}

export { onAuthStateChanged };
export type { User as FirebaseUser };
