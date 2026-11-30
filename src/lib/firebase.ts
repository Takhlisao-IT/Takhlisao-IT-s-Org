import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function getSecondaryAuth(): Auth {
  const existing = getApps().find((a) => a.name === 'StaffProvisioner');
  const provisionerApp = existing ?? initializeApp(firebaseConfig, 'StaffProvisioner');
  return getAuth(provisionerApp);
}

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

export function formatAppError(err: unknown, fallback = 'เกิดข้อผิดพลาดในการเชื่อมต่อระบบ'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;

  let msg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed.error) {
      msg = parsed.error;
    }
  } catch {
    // Plain error message
  }

  if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
    return 'ไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลส่วนนี้ กรุณาตรวจสอบสิทธิ์บัญชีผู้ใช้';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'ระบบเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน (Email/Password) ยังไม่ได้เปิดใช้งานใน Firebase Console กรุณาเปิดใช้ในเมนู Authentication → Sign-in method';
  }
  if (
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return 'ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'อีเมลนี้มีบัญชีผู้ใช้งานอยู่ในระบบแล้ว';
  }
  if (msg.includes('auth/weak-password')) {
    return 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'มีการลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'ปิดหน้าต่างเข้าสู่ระบบ Google ก่อนดำเนินการเสร็จสิ้น กรุณาลองใหม่อีกครั้ง';
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป Google กรุณาอนุญาตป๊อปอัปหรือเปิดหน้าเว็บในแท็บใหม่';
  }
  if (msg.includes('auth/unauthorized-domain')) {
    return 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication (Authorized domains)';
  }
  if (msg.includes('auth/network-request-failed') || msg.includes('the client is offline')) {
    return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตหรือฐานข้อมูล Firebase ได้ กรุณาตรวจสอบการเชื่อมต่อ';
  }
  return msg || fallback;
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
