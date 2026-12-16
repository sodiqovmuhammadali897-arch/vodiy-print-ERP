import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  clearIndexedDbPersistence,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from "firebase/firestore";
import { getAuth, type Auth } from "firebase/auth";
import { getFunctions, type Functions } from "firebase/functions";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { appCheckKey } from "./appCheck";

type EnvKey =
  | "VITE_FIREBASE_API_KEY"
  | "VITE_FIREBASE_AUTH_DOMAIN"
  | "VITE_FIREBASE_PROJECT_ID"
  | "VITE_FIREBASE_STORAGE_BUCKET"
  | "VITE_FIREBASE_MESSAGING_SENDER_ID"
  | "VITE_FIREBASE_APP_ID";

const readEnv = (key: EnvKey): string | undefined => {
  const raw = (import.meta.env[key] as string | undefined)?.trim();
  return raw ? raw : undefined;
};

const required: EnvKey[] = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
];

const missing: EnvKey[] = required.filter((k) => !readEnv(k));

export const isFirebaseConfigured = missing.length === 0;
export const missingFirebaseKeys: string[] = missing;

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let functionsInstance: Functions | null = null;

if (isFirebaseConfigured) {
  appInstance = initializeApp({
    apiKey: readEnv("VITE_FIREBASE_API_KEY")!,
    authDomain: readEnv("VITE_FIREBASE_AUTH_DOMAIN")!,
    projectId: readEnv("VITE_FIREBASE_PROJECT_ID")!,
    storageBucket: readEnv("VITE_FIREBASE_STORAGE_BUCKET")!,
    messagingSenderId: readEnv("VITE_FIREBASE_MESSAGING_SENDER_ID")!,
    appId: readEnv("VITE_FIREBASE_APP_ID")!,
  });
  // App Check before any Firestore/Auth call, so every request carries
  // the proof that it comes from our own site (lib/appCheck.ts).
  const checkKey = appCheckKey(import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined, location.hostname);
  if (checkKey) {
    try {
      initializeAppCheck(appInstance, { provider: new ReCaptchaV3Provider(checkKey), isTokenAutoRefreshEnabled: true });
    } catch (err) {
      console.warn("App Check could not start", err);
    }
  }
  // Data is also kept on the device (IndexedDB): pages show the last
  // known rows at once and only changes come over the network — what makes
  // the phone app quick. Falls back to memory only where storage is off.
  try {
    dbInstance = initializeFirestore(appInstance, {
      // 200 MB instead of the default 40, so product and task photos stay
      // too; beyond that the least used documents make room.
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: 200 * 1024 * 1024 }),
    });
  } catch {
    dbInstance = getFirestore(appInstance);
  }
  authInstance = getAuth(appInstance);
  functionsInstance = getFunctions(appInstance);
}

const notConfigured = () => {
  throw new Error(
    "Firebase mijozi sozlanmagan. Yetishmayotgan: " + missing.join(", "),
  );
};

const proxy = <T>(): T =>
  new Proxy({}, { get: notConfigured, apply: notConfigured }) as unknown as T;

export const firebaseApp: FirebaseApp = appInstance ?? proxy<FirebaseApp>();
export const db: Firestore = dbInstance ?? proxy<Firestore>();
export const auth: Auth = authInstance ?? proxy<Auth>();
export const functions: Functions = functionsInstance ?? proxy<Functions>();

// Wipes the data kept on this device (another person signed in here, or
// «Keshni tozalash»). The page must reload afterwards (Firestore can't be
// used again after terminate).
export const clearLocalData = async (): Promise<void> => {
  if (!dbInstance) return;
  try {
    await terminate(dbInstance);
    await clearIndexedDbPersistence(dbInstance);
  } catch {
    // another tab still holds it — it's cleared on the next start
  }
};

// The data kept on the device belongs to the last person who signed in on
// it. The same person signing out and back in keeps it (no slow reload);
// someone else signing in on the same phone gets it wiped first, so they
// never see the previous person's data. Returns true when it reloads.
const OWNER_KEY = "vp_device_owner";
export const claimDeviceData = async (email: string): Promise<boolean> => {
  let owner: string | null = null;
  try {
    owner = localStorage.getItem(OWNER_KEY);
    localStorage.setItem(OWNER_KEY, email);
  } catch {
    return false; // no storage: nothing to compare — Firestore's own checks still apply
  }
  if (owner === null || owner === email) return false;
  await clearLocalData();
  window.location.reload();
  return true;
};
