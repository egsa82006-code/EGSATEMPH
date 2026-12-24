/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { AlertCircle, Database, KeyRound, LogOut, Moon, Sun, UploadCloud } from 'lucide-react';
import { InspectionRecord, LocationPoint, UserRole } from './types/inventory';
import { PinLoginScreen } from './components/PinLoginScreen';
import { OperatorCaptureView } from './components/OperatorCaptureView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import type { RestoreMode } from './components/BackupModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const AdminAssignmentView = lazy(() =>
  import('./components/AdminAssignmentView').then((m) => ({ default: m.AdminAssignmentView }))
);
const AssignedRecordsView = lazy(() =>
  import('./components/AssignedRecordsView').then((m) => ({ default: m.AssignedRecordsView }))
);
const GoogleWorkspacePanel = lazy(() =>
  import('./components/GoogleWorkspacePanel').then((m) => ({ default: m.GoogleWorkspacePanel }))
);
const ReportBuilderView = lazy(() =>
  import('./components/ReportBuilderView').then((m) => ({ default: m.ReportBuilderView }))
);
const BackupModal = lazy(() =>
  import('./components/BackupModal').then((m) => ({ default: m.BackupModal }))
);
import type { AssignmentFilterMode } from './components/AdminAssignmentView';
import type { EditRecordPatch } from './components/EditRecordModal';
import { apiFetch, clearAppSession, setOnUnauthorized } from './lib/appSession';
import {
  FIRESTORE_DATABASE_ID,
  initFirebaseSession,
  signInWithGoogleWorkspace,
  signOutWorkspace,
} from './lib/firebaseAuth';
import {
  CreateRecordInput,
  bulkAssignFirestoreRecords,
  clearAllFirestoreRecords,
  createFirestoreRecord,
  deleteFirestoreRecord,
  importLocalRecordsToFirestore,
  restoreFirestoreRecords,
  returnFirestoreAssignments,
  subscribeToInspectionRecords,
  updateFirestoreRecord,
} from './services/firestoreRecords';

type AdminTab = 'dashboard' | 'assign' | 'assignments' | 'capture' | 'reports' | 'workspace';

export default function App() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [assignSeed, setAssignSeed] = useState<{ filter: AssignmentFilterMode; key: number }>({
    filter: 'pending',
    key: 0,
  });
  const [isDark, setIsDark] = useState<boolean>(false);
  const [reportSeed, setReportSeed] = useState<{
    vessel: string;
    dateFrom: string;
    dateTo: string;
    key: number;
  }>({ vessel: 'Todos', dateFrom: '', dateTo: '', key: 0 });

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [firestoreError, setFirestoreError] = useState<string>('');

  const [records, setRecords] = useState<InspectionRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState<boolean>(false);

  const [localRecordsSnapshot, setLocalRecordsSnapshot] = useState<InspectionRecord[]>([]);
  const [importingLocal, setImportingLocal] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<string>('');

  const [managedByEnv, setManagedByEnv] = useState<boolean>(false);
  const [operatorManagedByEnv, setOperatorManagedByEnv] = useState<boolean>(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState<boolean>(false);
  const [backupModalOpen, setBackupModalOpen] = useState<boolean>(false);

  const isFirestoreActive = Boolean(firebaseUser && firebaseUser.emailVerified);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearAppSession();
      setRole(null);
      setPasswordModalOpen(false);
      setBackupModalOpen(false);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    const unsubscribe = initFirebaseSession((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const fetchLocalRecords = useCallback(async () => {
    setLoadingRecords(true);
    try {
      const res = await apiFetch('/api/records');
      const data = await res.json();
      if (res.ok && Array.isArray(data.records)) {
        setRecords(data.records);
      }
    } catch (err) {
      console.error('Error loading local records:', err);
    } finally {
      setLoadingRecords(false);
    }
  }, []);

  useEffect(() => {
    if (role === null || !authReady) return;

    if (isFirestoreActive && firebaseUser) {
      setLoadingRecords(true);
      setFirestoreError('');
      const unsubscribe = subscribeToInspectionRecords(
        firebaseUser,
        (fsRecords) => {
          setRecords(fsRecords);
          setLoadingRecords(false);
          setFirestoreError('');
        },
        (err) => {
          setLoadingRecords(false);
          setFirestoreError(err.message);
        }
      );

      if (role === 'admin') {
        apiFetch('/api/records')
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.records)) {
              setLocalRecordsSnapshot(data.records);
            }
          })
          .catch(() => {});
      }

      return () => unsubscribe();
    }

    fetchLocalRecords();
  }, [role, authReady, isFirestoreActive, firebaseUser, fetchLocalRecords]);

  const knownVessels = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.barco).filter((v) => v && v !== 'Sin asignar')));
  }, [records]);

  const unimportedLocalRecords = useMemo(() => {
    if (!isFirestoreActive || role !== 'admin' || localRecordsSnapshot.length === 0) return [];
    const existing = new Set(records.map((r) => r.id));
    return localRecordsSnapshot.filter((r) => !existing.has(r.id));
  }, [isFirestoreActive, role, localRecordsSnapshot, records]);

  const handleLogin = (loggedRole: UserRole, meta: { managedByEnv: boolean }) => {
    setRole(loggedRole);
    setAdminTab('dashboard');
    setManagedByEnv(meta.managedByEnv);
    apiFetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info && typeof info.operatorManagedByEnv === 'boolean') {
          setOperatorManagedByEnv(info.operatorManagedByEnv);
        }
      })
      .catch(() => {});
  };

  const handleLogout = () => {
    clearAppSession();
    setRole(null);
    setPasswordModalOpen(false);
    setBackupModalOpen(false);
    setSyncNotice('');
    setFirestoreError('');
  };

  const handleConnectGoogle = async () => {
    setAuthBusy(true);
    setFirestoreError('');
    setSyncNotice('');
    try {
      await signInWithGoogleWorkspace();
    } catch (err: unknown) {
      setFirestoreError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setAuthBusy(true);
    setFirestoreError('');
    setSyncNotice('');
    try {
      await signOutWorkspace();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleImportLocalToFirestore = async () => {
    if (!firebaseUser || unimportedLocalRecords.length === 0) return;
    setImportingLocal(true);
    setFirestoreError('');
    setSyncNotice('');
    try {
      const existingIds = new Set(records.map((r) => r.id));
      const count = await importLocalRecordsToFirestore(
        firebaseUser,
        unimportedLocalRecords,
        existingIds
      );
      setSyncNotice(`Se importaron ${count} registro(s) locales a Firestore (${FIRESTORE_DATABASE_ID}).`);
    } catch (err: unknown) {
      setFirestoreError(
        err instanceof Error ? err.message : 'No se pudieron importar los registros locales.'
      );
    } finally {
      setImportingLocal(false);
    }
  };

  const handleCreateRecord = async (input: CreateRecordInput): Promise<InspectionRecord> => {
    if (isFirestoreActive && firebaseUser) {
      return createFirestoreRecord(firebaseUser, input);
    }
    const res = await apiFetch('/api/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Error al guardar el registro.');
    }
    return data.record as InspectionRecord;
  };

  const handleBulkAssign = async (
    ids: string[],
    barco: string,
    ubicacion: LocationPoint,
    observaciones: string
  ): Promise<InspectionRecord[]> => {
    if (isFirestoreActive) {
      return bulkAssignFirestoreRecords(records, ids, barco, ubicacion, observaciones);
    }
    const res = await apiFetch('/api/records/bulk-assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, barco, ubicacion, observaciones }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudieron asignar las mediciones.');
    }
    return data.updatedRecords as InspectionRecord[];
  };

  const handleReturnAssignments = async (
    ids: string[],
    motivo: string
  ): Promise<InspectionRecord[]> => {
    if (isFirestoreActive) {
      return returnFirestoreAssignments(records, ids, motivo);
    }
    const res = await apiFetch('/api/records/return-assignment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, motivo }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudieron regresar las asignaciones.');
    }
    return data.updatedRecords as InspectionRecord[];
  };

  const openAssignmentTab = (filter: AssignmentFilterMode) => {
    setAssignSeed((prev) => ({ filter, key: prev.key + 1 }));
    setAdminTab('assign');
  };

  const handleSaveEdit = async (id: string, patch: EditRecordPatch): Promise<InspectionRecord> => {
    if (isFirestoreActive) {
      return updateFirestoreRecord(id, patch);
    }
    const res = await apiFetch(`/api/records/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudo actualizar el registro.');
    }
    return data.record as InspectionRecord;
  };

  const handleDeleteRecord = async (id: string): Promise<void> => {
    if (isFirestoreActive) {
      await deleteFirestoreRecord(id);
      return;
    }
    const res = await apiFetch(`/api/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error('No se pudo eliminar el registro.');
    }
  };

  const handleClearAllRecords = async (): Promise<void> => {
    setFirestoreError('');
    if (isFirestoreActive) {
      await clearAllFirestoreRecords(records.map((r) => r.id));
      try {
        await apiFetch('/api/records', { method: 'DELETE' });
      } catch {
        // Ignore if local server token is absent while Firestore is active
      }
      setLocalRecordsSnapshot([]);
      return;
    }

    const res = await apiFetch('/api/records', {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || 'No se pudieron vaciar las mediciones.');
    }
    setRecords([]);
    setLocalRecordsSnapshot([]);
  };

  const handleRecordSaved = (newRecord: InspectionRecord) => {
    setRecords((prev) => [newRecord, ...prev.filter((r) => r.id !== newRecord.id)]);
  };

  const handleRecordUpdated = (updated: InspectionRecord) => {
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleRecordsAssigned = (updatedList: InspectionRecord[]) => {
    const map = new Map(updatedList.map((r) => [r.id, r]));
    setRecords((prev) => prev.map((r) => map.get(r.id) ?? r));
  };

  const handleRecordDeleted = (deletedId: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== deletedId));
  };

  const handleRestoreRecords = async (
    recordsToRestore: InspectionRecord[],
    mode: RestoreMode
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    if (isFirestoreActive && firebaseUser) {
      const existingIds = new Set(records.map((r) => r.id));
      const filteredList =
        mode === 'missing_only'
          ? recordsToRestore.filter((r) => !existingIds.has(r.id))
          : recordsToRestore;
      if (filteredList.length === 0) {
        return { createdCount: 0, updatedCount: 0 };
      }
      return restoreFirestoreRecords(firebaseUser, filteredList, existingIds, mode === 'merge');
    }

    const existingIds = new Set(records.map((r) => r.id));
    const payloadRecords =
      mode === 'missing_only'
        ? recordsToRestore.filter((r) => !existingIds.has(r.id))
        : recordsToRestore;

    if (mode === 'missing_only' && payloadRecords.length === 0) {
      return { createdCount: 0, updatedCount: 0 };
    }

    const res = await apiFetch('/api/records/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        records: payloadRecords,
        mode: mode === 'replace' ? 'replace' : 'merge',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudo restaurar el respaldo en el servidor.');
    }
    if (Array.isArray(data.records)) {
      setRecords(data.records as InspectionRecord[]);
    }
    return {
      createdCount: Number(data.createdCount ?? 0),
      updatedCount: Number(data.updatedCount ?? 0),
    };
  };

  if (role === null) {
    return (
      <>
        <PinLoginScreen
          onLogin={handleLogin}
          isDark={isDark}
          onToggleTheme={() => setIsDark((prev) => !prev)}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F5F2] text-[#1C1B18] transition-colors dark:bg-[#141413] dark:text-[#F4F4F0]">
      {/* Strict 3-zone Top Navigation Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E5E2DC] bg-[#F6F5F2]/95 backdrop-blur-xs dark:border-[#32322E] dark:bg-[#141413]/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Title */}
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 text-[#1C1B18] dark:text-[#F4F4F0]">
            TermoPuerto
          </span>

          {/* Zone 2: Role-specific Navigation (Strictly hidden for Operator) */}
          {role === 'admin' ? (
            <nav
              aria-label="Navegación principal"
              className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
            >
              <button
                type="button"
                onClick={() => setAdminTab('dashboard')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'dashboard'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Dashboard
              </button>
              <button
                type="button"
                onClick={() => openAssignmentTab('pending')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'assign'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Asignar Mediciones
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('assignments')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'assignments'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Asignaciones
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('capture')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'capture'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Nueva Captura
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('reports')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'reports'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Reportes PDF
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('workspace')}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  adminTab === 'workspace'
                    ? 'border-[#1C1B18] text-[#1C1B18] dark:border-[#F4F4F0] dark:text-[#F4F4F0]'
                    : 'border-transparent text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
                }`}
              >
                Sheets y Calendar
              </button>
            </nav>
          ) : (
            <span className="text-xs font-medium whitespace-nowrap text-[#64615A] dark:text-[#A3A199]">
              Modo Operativo · Registro de Campo
            </span>
          )}

          {/* Zone 3: Install, Password, Theme Switch & Logout */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setPasswordModalOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#1C1B18] transition-colors hover:bg-[#ECEAE3] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
              aria-label="Cambiar contraseña"
              title="Cambiar contraseña"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#1C1B18] transition-colors hover:bg-[#ECEAE3] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={isDark ? 'Modo Claro' : 'Modo Oscuro'}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E2DC] bg-white px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 text-[#1C1B18] transition-colors hover:bg-[#ECEAE3] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* Cloud Sync / Firestore Strip */}
        <section
          aria-label="Estado de almacenamiento"
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white px-4 py-3 text-xs dark:border-[#32322E] dark:bg-[#20201E]"
        >
          <div className="flex items-center gap-2.5 text-[#64615A] dark:text-[#A3A199]">
            <Database className="h-4 w-4 shrink-0 text-[#1C1B18] dark:text-[#F4F4F0]" />
            {isFirestoreActive && firebaseUser ? (
              <span>
                Base en la nube activa:{' '}
                <strong className="font-mono font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                  {FIRESTORE_DATABASE_ID}
                </strong>{' '}
                · {firebaseUser.email}
              </span>
            ) : firebaseUser && !firebaseUser.emailVerified ? (
              <span>
                La cuenta de Google ({firebaseUser.email}) no tiene correo verificado; operando en almacenamiento local.
              </span>
            ) : (
              <span>
                Almacenamiento local · Conecta tu cuenta Google para sincronizar en Firestore (
                <span className="font-mono">{FIRESTORE_DATABASE_ID}</span>)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isFirestoreActive && unimportedLocalRecords.length > 0 && (
              <button
                type="button"
                onClick={handleImportLocalToFirestore}
                disabled={importingLocal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-1.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-[#EAE7DF] disabled:opacity-50 dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>
                  {importingLocal
                    ? 'Importando...'
                    : `Importar ${unimportedLocalRecords.length} registro(s) locales`}
                </span>
              </button>
            )}

            {firebaseUser ? (
              <button
                type="button"
                onClick={handleDisconnectGoogle}
                disabled={authBusy}
                className="rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-1.5 text-xs font-medium text-[#64615A] transition-colors hover:text-[#1C1B18] disabled:opacity-50 dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]"
              >
                Desconectar Google
              </button>
            ) : (
              <GoogleSignInButton
                onClick={handleConnectGoogle}
                disabled={authBusy}
                label={authBusy ? 'Conectando...' : 'Conectar Firestore'}
              />
            )}
          </div>
        </section>

        {syncNotice && (
          <div
            role="status"
            className="no-print flex items-center justify-between gap-3 rounded-xl border border-[#9CB380]/50 bg-[#9CB380]/15 px-4 py-3 text-xs text-[#2E4618] dark:border-[#9CB380]/30 dark:bg-[#9CB380]/10 dark:text-[#B8CE9C]"
          >
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={() => setSyncNotice('')}
              className="font-medium underline-offset-2 hover:underline"
            >
              Cerrar
            </button>
          </div>
        )}

        {firestoreError && (
          <div
            role="alert"
            className="no-print flex items-start gap-2.5 rounded-xl border border-[#E07A5F]/40 bg-[#E07A5F]/10 px-4 py-3 text-xs text-[#7C2B17] dark:text-[#F09D87]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words font-mono">{firestoreError}</span>
          </div>
        )}

        {role === 'operator' ? (
          <OperatorCaptureView
            onRecordSaved={handleRecordSaved}
            onCreateRecord={handleCreateRecord}
            knownVessels={knownVessels}
            roleLabel="Operador"
            allowAssignment={false}
          />
        ) : (
          <Suspense
            fallback={
              <div className="space-y-4 py-6">
                <div className="h-24 w-full animate-pulse rounded-xl bg-white dark:bg-[#20201E]" />
                <div className="h-64 w-full animate-pulse rounded-xl bg-white dark:bg-[#20201E]" />
              </div>
            }
          >
            {adminTab === 'dashboard' && (
              <AdminDashboardView
                records={records}
                loading={loadingRecords}
                onRecordUpdated={handleRecordUpdated}
                onRecordDeleted={handleRecordDeleted}
                onRecordsReturned={handleRecordsAssigned}
                onSaveEdit={handleSaveEdit}
                onDeleteRecord={handleDeleteRecord}
                onReturnAssignments={handleReturnAssignments}
                onOpenWorkspace={() => setAdminTab('workspace')}
                onOpenCapture={() => setAdminTab('capture')}
                onOpenAssign={() => openAssignmentTab('pending')}
                onOpenReturnedQueue={() => openAssignmentTab('returned')}
                onOpenReports={(vessel, dateFrom, dateTo) => {
                  setReportSeed((prev) => ({
                    vessel,
                    dateFrom,
                    dateTo,
                    key: prev.key + 1,
                  }));
                  setAdminTab('reports');
                }}
                onOpenBackup={() => setBackupModalOpen(true)}
                onClearAllRecords={handleClearAllRecords}
              />
            )}
            {adminTab === 'assign' && (
              <AdminAssignmentView
                key={assignSeed.key}
                records={records}
                knownVessels={knownVessels}
                initialFilter={assignSeed.filter}
                onRecordsAssigned={handleRecordsAssigned}
                onBulkAssign={handleBulkAssign}
              />
            )}
            {adminTab === 'assignments' && (
              <AssignedRecordsView
                records={records}
                loading={loadingRecords}
                onRecordUpdated={handleRecordUpdated}
                onRecordDeleted={handleRecordDeleted}
                onRecordsReturned={handleRecordsAssigned}
                onSaveEdit={handleSaveEdit}
                onDeleteRecord={handleDeleteRecord}
                onReturnAssignments={handleReturnAssignments}
                onOpenReturnedQueue={() => openAssignmentTab('returned')}
              />
            )}
            {adminTab === 'capture' && (
              <OperatorCaptureView
                onRecordSaved={handleRecordSaved}
                onCreateRecord={handleCreateRecord}
                knownVessels={knownVessels}
                roleLabel="Administrador"
                allowAssignment={true}
              />
            )}
            {adminTab === 'reports' && (
              <ReportBuilderView
                key={reportSeed.key}
                records={records}
                initialVessel={reportSeed.vessel}
                initialDateFrom={reportSeed.dateFrom}
                initialDateTo={reportSeed.dateTo}
              />
            )}
            {adminTab === 'workspace' && (
              <GoogleWorkspacePanel
                records={records}
                knownVessels={knownVessels}
              />
            )}
          </Suspense>
        )}
      </main>

      <ChangePasswordModal
        open={passwordModalOpen}
        role={role}
        managedByEnv={managedByEnv}
        operatorManagedByEnv={operatorManagedByEnv}
        onClose={() => setPasswordModalOpen(false)}
      />

      {role === 'admin' && backupModalOpen && (
        <Suspense fallback={null}>
          <BackupModal
            open={backupModalOpen}
            records={records}
            isFirestoreActive={isFirestoreActive}
            onClose={() => setBackupModalOpen(false)}
            onRestoreRecords={handleRestoreRecords}
          />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}
