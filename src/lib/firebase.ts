import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  query,
  where,
  limit,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  Timestamp,
  Unsubscribe,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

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

const app = initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      { experimentalForceLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lowerMsg = rawMessage.toLowerCase();
  const isQuotaExceeded =
    lowerMsg.includes('resource-exhausted') ||
    lowerMsg.includes('quota exceeded') ||
    lowerMsg.includes('quota_exceeded');
  const errInfo: FirestoreErrorInfo = {
    error: isQuotaExceeded
      ? 'Free daily Firestore quota reached — resets automatically at midnight Pacific time. Offline schedules and local transit routing remain available.'
      : rawMessage,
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

// Startup connection validation
async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const runProbe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };
  try {
    await runProbe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await runProbe();
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline')
        ) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}
void testConnection();

export function subscribeToAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export type ProblemType =
  | 'NO_AUTOS'
  | 'LIFT_BROKEN'
  | 'BUS_LATE'
  | 'OVERCHARGING'
  | 'DARK_EXIT'
  | 'WATER_LOGGING'
  | 'CROWDED'
  | 'SIGN_UNCLEAR'
  | 'OTHER';

export interface LiveReport {
  id: string;
  stationId: string;
  stationName: string;
  exit: string;
  problemType: ProblemType;
  summary: string;
  waitMinutes?: number;
  confirmations: number;
  createdAtMs: number;
  expiresAtMs: number;
  lat: number;
  lng: number;
  verifiedProximity: boolean;
  source: 'firestore' | 'session' | 'seed';
  authorId?: string;
}

export interface OfficialReplyItem {
  id: string;
  stationId: string;
  stationName: string;
  exit: string;
  agency: string;
  status: 'HEARD' | 'WORKING' | 'FIXED';
  messageEn: string;
  messageMr: string;
  messageHi: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function getCurrentIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export interface SavedRouteItem {
  id: string;
  userId: string;
  label: string;
  query: string;
  originStationId?: string;
  destinationStationId?: string;
  createdAtMs: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const STATION_ID_REGEX = /^[a-z0-9-]{2,64}$/;

export function subscribeToLiveReports(
  onUpdate: (reports: LiveReport[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'reports';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(25)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const nowMs = Date.now();
      const items: LiveReport[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const createdAtMs =
          d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : nowMs;
        const expiresAtMs =
          d.expiresAt instanceof Timestamp
            ? d.expiresAt.toMillis()
            : createdAtMs + 30 * 60 * 1000;

        if (expiresAtMs > nowMs) {
          items.push({
            id: docSnap.id,
            stationId: String(d.stationId ?? 'hinjawadi-ph1'),
            stationName: String(d.stationName ?? 'Pune Metro Line 3'),
            exit: String(d.exit ?? 'Exit 1'),
            problemType: (d.problemType as ProblemType) ?? 'OTHER',
            summary: String(d.summary ?? ''),
            waitMinutes: typeof d.waitMinutes === 'number' ? d.waitMinutes : undefined,
            confirmations: Number(d.confirmations ?? 1),
            createdAtMs,
            expiresAtMs,
            lat: Number(d.lat ?? 18.5922),
            lng: Number(d.lng ?? 73.7512),
            verifiedProximity: Boolean(d.verifiedProximity),
            source: 'firestore',
            authorId: typeof d.authorId === 'string' ? d.authorId : undefined,
          });
        }
      });
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToOfficialReplies(
  onUpdate: (replies: OfficialReplyItem[]) => void
): Unsubscribe {
  const path = 'replies';
  const q = query(collection(db, path), where('isPublic', '==', true), limit(15));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: OfficialReplyItem[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          stationId: String(d.stationId ?? 'hinjawadi-ph1'),
          stationName: String(d.stationName ?? 'Hinjawadi Phase I'),
          exit: String(d.exit ?? 'Exit 1'),
          agency: String(d.agency ?? 'Pune IT City Metro Line 3'),
          status: (d.status as OfficialReplyItem['status']) ?? 'HEARD',
          messageEn: String(d.messageEn ?? ''),
          messageMr: String(d.messageMr ?? d.messageEn ?? ''),
          messageHi: String(d.messageHi ?? d.messageEn ?? ''),
          createdAtIso:
            d.createdAt instanceof Timestamp ? d.createdAt.toDate().toISOString() : new Date().toISOString(),
          updatedAtIso:
            d.updatedAt instanceof Timestamp ? d.updatedAt.toDate().toISOString() : new Date().toISOString(),
        });
      });
      onUpdate(items);
    },
    () => {
      // Public fallback handled via /api/replies
    }
  );
}

let lastReportWriteMs = 0;
let lastConfirmWriteMs = 0;
const REPORT_WRITE_COOLDOWN_MS = 15_000;
const CONFIRM_WRITE_COOLDOWN_MS = 3_000;

export async function createFirestoreReport(input: {
  stationId: string;
  stationName: string;
  exit: string;
  problemType: ProblemType;
  summary: string;
  waitMinutes?: number;
  lat: number;
  lng: number;
  verifiedProximity: boolean;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with Google to save reports directly to Firestore.');
  }
  const nowMs = Date.now();
  if (nowMs - lastReportWriteMs < REPORT_WRITE_COOLDOWN_MS) {
    throw new Error('Please wait a few seconds before submitting another live report.');
  }

  const reportId = `rep_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
  const safeStationId = STATION_ID_REGEX.test(input.stationId)
    ? input.stationId
    : 'hinjawadi-ph1';
  const docPath = `reports/${reportId}`;

  const payload: Record<string, unknown> = {
    stationId: safeStationId,
    stationName: input.stationName.trim().slice(0, 120) || 'Pune Metro Line 3',
    exit: input.exit.trim().slice(0, 64) || 'Exit 1',
    problemType: input.problemType,
    summary: input.summary.trim().slice(0, 280) || input.problemType,
    confirmations: 1,
    authorId: user.uid,
    isPublic: true,
    verifiedProximity: Boolean(input.verifiedProximity),
    lat: Math.min(19.5, Math.max(18.0, Number(input.lat) || 18.5922)),
    lng: Math.min(74.5, Math.max(73.0, Number(input.lng) || 73.7512)),
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(nowMs + 30 * 60 * 1000),
  };

  if (typeof input.waitMinutes === 'number' && input.waitMinutes > 0) {
    payload.waitMinutes = Math.min(120, Math.round(input.waitMinutes));
  }

  try {
    await setDoc(doc(db, 'reports', reportId), payload);
    lastReportWriteMs = Date.now();
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function confirmFirestoreReport(
  reportId: string,
  currentConfirmations: number
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with Google to confirm live Firestore alerts.');
  }
  if (!VALID_ID_REGEX.test(reportId)) {
    throw new Error('Invalid report ID.');
  }
  const nowMs = Date.now();
  if (nowMs - lastConfirmWriteMs < CONFIRM_WRITE_COOLDOWN_MS) {
    return;
  }

  const docPath = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      confirmations: Math.min(500, currentConfirmations + 1),
      updatedAt: serverTimestamp(),
    });
    lastConfirmWriteMs = Date.now();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export function subscribeToSavedRoutes(
  userId: string,
  onUpdate: (routes: SavedRouteItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/saved_routes`;
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    limit(20)
  );

  return onSnapshot(
    q,
    (snap) => {
      const items: SavedRouteItem[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          userId: String(d.userId),
          label: String(d.label ?? ''),
          query: String(d.query ?? ''),
          originStationId: typeof d.originStationId === 'string' ? d.originStationId : undefined,
          destinationStationId:
            typeof d.destinationStationId === 'string' ? d.destinationStationId : undefined,
          createdAtMs:
            d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now(),
        });
      });
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveUserRoute(input: {
  label: string;
  query: string;
  originStationId?: string;
  destinationStationId?: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with Google to save commute routes.');
  }
  const routeId = `route_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${user.uid}/saved_routes/${routeId}`;

  const payload: Record<string, unknown> = {
    userId: user.uid,
    label: input.label.trim().slice(0, 80) || 'My Commute',
    query: input.query.trim().slice(0, 200),
    createdAt: serverTimestamp(),
  };
  if (input.originStationId && STATION_ID_REGEX.test(input.originStationId)) {
    payload.originStationId = input.originStationId;
  }
  if (input.destinationStationId && STATION_ID_REGEX.test(input.destinationStationId)) {
    payload.destinationStationId = input.destinationStationId;
  }

  try {
    await setDoc(doc(db, `users/${user.uid}/saved_routes`, routeId), payload);
    return routeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserRoute(routeId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with Google to manage saved routes.');
  }
  const path = `users/${user.uid}/saved_routes/${routeId}`;
  try {
    await deleteDoc(doc(db, `users/${user.uid}/saved_routes`, routeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface OfficialAllowlistEntry {
  email: string;
  role: 'official' | 'team_admin';
  agency: string;
  active: boolean;
  addedBy?: string;
  updatedAtMs: number;
}

export function encodeEmailKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace('@', '_at_')
    .replace(/[^a-z0-9._-]/g, '_')
    .slice(0, 128);
}

export async function lookupOfficialAllowlist(
  email: string
): Promise<OfficialAllowlistEntry | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !email.trim()) return null;
  const emailKey = encodeEmailKey(email);
  const path = `official_allowlist/${emailKey}`;
  try {
    const snap = await getDoc(doc(db, 'official_allowlist', emailKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      email: String(d.email ?? email.trim().toLowerCase()),
      role: d.role === 'team_admin' ? 'team_admin' : 'official',
      agency: String(d.agency ?? 'Pune IT City Metro Line 3'),
      active: Boolean(d.active),
      addedBy: typeof d.addedBy === 'string' ? d.addedBy : undefined,
      updatedAtMs: d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : Date.now(),
    };
  } catch {
    // Non-allowlisted or unprivileged user may get permission-denied on get; treat cleanly
    return null;
  }
}

export async function upsertOfficialAllowlist(input: {
  email: string;
  role: 'official' | 'team_admin';
  agency: string;
  active?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in as Team Admin with Google to update the Firestore allowlist.');
  }
  const normalizedEmail = input.email.trim().toLowerCase();
  const emailKey = encodeEmailKey(normalizedEmail);
  const path = `official_allowlist/${emailKey}`;
  try {
    await setDoc(doc(db, 'official_allowlist', emailKey), {
      email: normalizedEmail,
      role: input.role,
      agency: input.agency.trim().slice(0, 120) || 'Pune IT City Metro Line 3',
      active: input.active ?? true,
      addedBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteOfficialAllowlist(email: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in as Team Admin with Google to remove an official.');
  }
  const emailKey = encodeEmailKey(email);
  const path = `official_allowlist/${emailKey}`;
  try {
    await deleteDoc(doc(db, 'official_allowlist', emailKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createFirestoreOfficialReply(input: {
  replyId: string;
  stationId: string;
  stationName: string;
  exit: string;
  agency: string;
  status: 'HEARD' | 'WORKING' | 'FIXED';
  messageEn: string;
  messageMr: string;
  messageHi: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = VALID_ID_REGEX.test(input.replyId) ? input.replyId : `rep_${Date.now()}`;
  const path = `replies/${safeId}`;
  try {
    await setDoc(doc(db, 'replies', safeId), {
      stationId: STATION_ID_REGEX.test(input.stationId) ? input.stationId : 'hinjawadi-ph1',
      stationName: input.stationName.trim().slice(0, 120) || 'Pune Metro Line 3',
      exit: input.exit.trim().slice(0, 64) || 'Exit 1',
      agency: input.agency.trim().slice(0, 120) || 'Pune IT City Metro Line 3',
      status: input.status,
      messageEn: input.messageEn.trim().slice(0, 500),
      messageMr: input.messageMr.trim().slice(0, 600),
      messageHi: input.messageHi.trim().slice(0, 600),
      authorId: user.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-admin verified officials publish via backend /api/desk/reply + /ws/events
  }
}

export async function registerFcmPushAndSaveSubscription(input: {
  lang: 'en' | 'mr' | 'hi';
  stationIds: string[];
}): Promise<{
  token: string;
  permission: NotificationPermission | 'unsupported';
  mode: 'fcm' | 'browser-ws';
}> {
  let permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  if (permission === 'default' && typeof Notification !== 'undefined') {
    permission = await Notification.requestPermission();
  }

  let fcmToken = '';
  let mode: 'fcm' | 'browser-ws' = 'browser-ws';

  try {
    const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
    if (await isSupported()) {
      const vapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined)?.trim();
      const messaging = getMessaging(app);
      let swRegistration: ServiceWorkerRegistration | undefined;
      if ('serviceWorker' in navigator) {
        swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
          scope: '/firebase-cloud-messaging-push-scope',
        });
      }
      if (permission === 'granted' && vapidKey) {
        const token = await getToken(messaging, {
          vapidKey,
          serviceWorkerRegistration: swRegistration,
        });
        if (token) {
          fcmToken = token;
          mode = 'fcm';
        }
      }
    }
  } catch (err) {
    console.warn('[FCM] Falling back to WebSocket + Browser Notification alerts:', err);
  }

  const subToken =
    fcmToken ||
    `ghartak_ws_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    const subId = `sub_${user.uid.slice(0, 24)}`;
    try {
      await setDoc(doc(db, 'push_subscriptions', subId), {
        token: subToken.slice(0, 400),
        lang: input.lang,
        stationIds: input.stationIds.slice(0, 25),
        browserPushEnabled: permission === 'granted',
        authorId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Server /api/notifications/subscribe still stores subscription cleanly
    }
  }

  return { token: subToken, permission, mode };
}

export async function listOfficialAllowlist(): Promise<OfficialAllowlistEntry[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const { getDocs } = await import('firebase/firestore');
    const snap = await getDocs(query(collection(db, 'official_allowlist'), limit(50)));
    const items: OfficialAllowlistEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      items.push({
        email: String(d.email ?? ''),
        role: d.role === 'team_admin' ? 'team_admin' : 'official',
        agency: String(d.agency ?? 'Pune IT City Metro Line 3'),
        active: Boolean(d.active),
        addedBy: typeof d.addedBy === 'string' ? d.addedBy : undefined,
        updatedAtMs: d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : Date.now(),
      });
    });
    return items.filter((item) => item.email.includes('@'));
  } catch {
    return [];
  }
}

export async function subscribeForegroundPush(
  onPayload: (payload: { title?: string; body?: string; url?: string }) => void
): Promise<() => void> {
  try {
    const { getMessaging, onMessage, isSupported } = await import('firebase/messaging');
    if (!(await isSupported())) return () => {};
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload) => {
      onPayload({
        title: payload.notification?.title ?? 'GharTak · Official Reply',
        body: payload.notification?.body ?? 'Your report was heard.',
        url: typeof payload.data?.url === 'string' ? payload.data.url : '/helpers',
      });
    });
  } catch {
    return () => {};
  }
}


