import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebaseAuth';
import {
  AlertThresholds,
  DEFAULT_ALERT_THRESHOLDS,
  validateAlertThresholds,
} from '../types/inventory';
import { OperationType, handleFirestoreError } from './firestoreRecords';

const SETTINGS_COLLECTION = 'settings';
const THRESHOLDS_DOC_ID = 'thresholds';
const THRESHOLDS_PATH = `${SETTINGS_COLLECTION}/${THRESHOLDS_DOC_ID}`;

export async function fetchFirestoreThresholds(): Promise<AlertThresholds> {
  try {
    const snap = await getDoc(doc(db, SETTINGS_COLLECTION, THRESHOLDS_DOC_ID));
    if (!snap.exists()) {
      return { ...DEFAULT_ALERT_THRESHOLDS };
    }
    const checked = validateAlertThresholds(snap.data());
    return checked.valid ? checked.thresholds : { ...DEFAULT_ALERT_THRESHOLDS };
  } catch (error) {
    console.error('Error loading Firestore thresholds:', error);
    return { ...DEFAULT_ALERT_THRESHOLDS };
  }
}

export async function saveFirestoreThresholds(
  thresholds: AlertThresholds
): Promise<AlertThresholds> {
  const checked = validateAlertThresholds(thresholds);
  if (!checked.valid) {
    throw new Error(checked.error);
  }
  try {
    await setDoc(doc(db, SETTINGS_COLLECTION, THRESHOLDS_DOC_ID), {
      ...checked.thresholds,
      updatedAt: serverTimestamp(),
    });
    return checked.thresholds;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, THRESHOLDS_PATH);
  }
}
