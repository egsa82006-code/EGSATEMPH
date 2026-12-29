/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckSquare,
  Database,
  FileText,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Settings,
  Sun,
  Thermometer,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  AlertThresholds,
  DEFAULT_ALERT_THRESHOLDS,
  InspectionRecord,
  LocationPoint,
  UserRole,
  isRecordReturned,
  isRecordUnassigned,
} from './types/inventory';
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
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
import type { AssignmentFilterMode } from './components/AdminAssignmentView';
import type { ParsedMaterialImportRow } from './components/InventoryCatalogImportModal';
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
  recalculateFirestoreStatuses,
  restoreFirestoreRecords,
  returnFirestoreAssignments,
  subscribeToInspectionRecords,
  updateFirestoreRecord,
} from './services/firestoreRecords';
import {
  fetchFirestoreThresholds,
  saveFirestoreThresholds,
} from './services/firestoreSettings';
import {
  deleteFirestoreMaterial,
  fetchFirestoreMaterials,
  fetchFirestorePeriodPair,
  importFirestoreMaterials,
  saveFirestorePeriod,
} from './services/firestoreInventory';
import {
  InventoryPeriod,
  RawMaterial,
  createEmptyPeriod,
  getCurrentMonthKey,
} from './types/rawMaterialInventory';

type AdminTab = 'dashboard' | 'assign' | 'assignments' | 'capture' | 'inventory' | 'reports' | 'workspace' | 'settings';

export default function App() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [assignSeed, setAssignSeed] = useState<{ filter: AssignmentFilterMode; key: number }>({
    filter: 'pending',
    key: 0,
  });
  const [isDark, setIsDark] = useState<boolean>(true);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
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
  const [thresholds, setThresholds] = useState<AlertThresholds>(DEFAULT_ALERT_THRESHOLDS);

  const [inventoryMonth, setInventoryMonth] = useState<string>(() => getCurrentMonthKey());
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [inventoryPeriod, setInventoryPeriod] = useState<InventoryPeriod>(() =>
    createEmptyPeriod(getCurrentMonthKey())
  );
  const [previousInventoryPeriod, setPreviousInventoryPeriod] = useState<InventoryPeriod | null>(
    null
  );
  const [loadingInventory, setLoadingInventory] = useState<boolean>(false);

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

  useEffect(() => {
    if (role === null || !authReady) return;
    let active = true;

    const loadThresholds = async () => {
      if (isFirestoreActive && firebaseUser) {
        const fsThresholds = await fetchFirestoreThresholds();
        if (active) setThresholds(fsThresholds);
        return;
      }
      try {
        const res = await apiFetch('/api/settings/thresholds');
        const data = await res.json();
        if (active && res.ok && data?.thresholds) {
          setThresholds(data.thresholds as AlertThresholds);
        }
      } catch {
        // Fallback to defaults if unavailable
      }
    };

    void loadThresholds();
    return () => {
      active = false;
    };
  }, [role, authReady, isFirestoreActive, firebaseUser]);

  useEffect(() => {
    if (role !== 'admin' || !authReady || (adminTab !== 'inventory' && adminTab !== 'settings')) {
      return;
    }
    let active = true;

    const loadInventory = async () => {
      if (adminTab === 'inventory') setLoadingInventory(true);
      setFirestoreError('');
      try {
        if (isFirestoreActive && firebaseUser) {
          if (adminTab === 'settings') {
            const fsMaterials = await fetchFirestoreMaterials();
            if (!active) return;
            setMaterials(fsMaterials);
          } else {
            const [fsMaterials, pair] = await Promise.all([
              fetchFirestoreMaterials(),
              fetchFirestorePeriodPair(inventoryMonth),
            ]);
            if (!active) return;
            setMaterials(fsMaterials);
            setInventoryPeriod(pair.period);
            setPreviousInventoryPeriod(pair.previousPeriod);
          }
        } else {
          if (adminTab === 'settings') {
            const matRes = await apiFetch('/api/inventory/materials');
            const matData = await matRes.json();
            if (!active) return;
            if (!matRes.ok) {
              throw new Error(matData?.error || 'No se pudo cargar el catálogo de materias primas.');
            }
            setMaterials(Array.isArray(matData.materials) ? matData.materials : []);
          } else {
            const [matRes, perRes] = await Promise.all([
              apiFetch('/api/inventory/materials'),
              apiFetch(`/api/inventory/periods/${encodeURIComponent(inventoryMonth)}`),
            ]);
            const [matData, perData] = await Promise.all([matRes.json(), perRes.json()]);
            if (!active) return;
            if (!matRes.ok) {
              throw new Error(matData?.error || 'No se pudo cargar el catálogo de materias primas.');
            }
            if (!perRes.ok) {
              throw new Error(perData?.error || 'No se pudo cargar el periodo de inventario.');
            }
            setMaterials(Array.isArray(matData.materials) ? matData.materials : []);
            setInventoryPeriod(perData.period ?? createEmptyPeriod(inventoryMonth));
            setPreviousInventoryPeriod(perData.previousPeriod ?? null);
          }
        }
      } catch (err: unknown) {
        if (active) {
          setFirestoreError(
            err instanceof Error ? err.message : 'No se pudo cargar el módulo de inventario.'
          );
        }
      } finally {
        if (active && adminTab === 'inventory') setLoadingInventory(false);
      }
    };

    void loadInventory();
    return () => {
      active = false;
    };
  }, [role, authReady, adminTab, inventoryMonth, isFirestoreActive, firebaseUser]);

  const knownVessels = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.barco).filter((v) => v && v !== 'Sin asignar')));
  }, [records]);

  const unimportedLocalRecords = useMemo(() => {
    if (!isFirestoreActive || role !== 'admin' || localRecordsSnapshot.length === 0) return [];
    const existing = new Set(records.map((r) => r.id));
    return localRecordsSnapshot.filter((r) => !existing.has(r.id));
  }, [isFirestoreActive, role, localRecordsSnapshot, records]);

  const queueCounts = useMemo(() => {
    const pending = records.filter((r) => isRecordUnassigned(r) && !isRecordReturned(r)).length;
    const returned = records.filter((r) => isRecordReturned(r)).length;
    return { pending, returned, total: pending + returned };
  }, [records]);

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
    setMaterials([]);
    setInventoryPeriod(createEmptyPeriod(getCurrentMonthKey()));
    setPreviousInventoryPeriod(null);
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
      return createFirestoreRecord(firebaseUser, input, thresholds);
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
      return updateFirestoreRecord(id, patch, thresholds);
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
      return restoreFirestoreRecords(
        firebaseUser,
        filteredList,
        existingIds,
        mode === 'merge',
        thresholds
      );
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

  const handleSaveThresholds = async (
    next: AlertThresholds,
    recalculate: boolean
  ): Promise<{ updatedCount: number }> => {
    if (isFirestoreActive) {
      await saveFirestoreThresholds(next);
      setThresholds(next);
      if (recalculate) {
        const { updatedCount, updatedRecords } = await recalculateFirestoreStatuses(records, next);
        setRecords(updatedRecords);
        return { updatedCount };
      }
      return { updatedCount: 0 };
    }

    const res = await apiFetch('/api/settings/thresholds', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ thresholds: next, recalculate }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudo guardar la configuración de alertas.');
    }
    if (data?.thresholds) {
      setThresholds(data.thresholds as AlertThresholds);
    }
    if (Array.isArray(data?.records)) {
      setRecords(data.records as InspectionRecord[]);
    }
    return { updatedCount: Number(data?.updatedCount ?? 0) };
  };

  const handleImportMaterials = async (
    items: ParsedMaterialImportRow[],
    mode: 'upsert' | 'skip_existing'
  ): Promise<{ createdCount: number; updatedCount: number; skippedCount: number }> => {
    if (isFirestoreActive) {
      const result = await importFirestoreMaterials(items, materials, mode);
      setMaterials(result.materials);
      return {
        createdCount: result.createdCount,
        updatedCount: result.updatedCount,
        skippedCount: result.skippedCount,
      };
    }

    const res = await apiFetch('/api/inventory/materials/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ materials: items, mode }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudo importar el catálogo de materias primas.');
    }
    if (Array.isArray(data?.materials)) {
      setMaterials(data.materials as RawMaterial[]);
    }
    return {
      createdCount: Number(data?.createdCount ?? 0),
      updatedCount: Number(data?.updatedCount ?? 0),
      skippedCount: Number(data?.skippedCount ?? 0),
    };
  };

  const handleDeleteMaterial = async (id: string): Promise<void> => {
    if (isFirestoreActive) {
      await deleteFirestoreMaterial(id);
      setMaterials((prev) => prev.filter((m) => m.id !== id));
      return;
    }

    const res = await apiFetch(`/api/inventory/materials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || 'No se pudo eliminar la materia prima.');
    }
    setMaterials((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSaveInventoryPeriod = async (next: InventoryPeriod): Promise<void> => {
    if (isFirestoreActive) {
      const saved = await saveFirestorePeriod(next);
      setInventoryPeriod(saved);
      return;
    }

    const res = await apiFetch(`/api/inventory/periods/${encodeURIComponent(next.month)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'No se pudo guardar el inventario mensual.');
    }
    if (data?.period) {
      setInventoryPeriod(data.period as InventoryPeriod);
    } else {
      setInventoryPeriod(next);
    }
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

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    onSelect: () => void;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      onSelect: () => setAdminTab('dashboard'),
    },
    {
      id: 'assign',
      label: 'Asignar Mediciones',
      icon: CheckSquare,
      badge: queueCounts.total > 0 ? queueCounts.total : undefined,
      onSelect: () => openAssignmentTab('pending'),
    },
    {
      id: 'assignments',
      label: 'Asignaciones',
      icon: ListChecks,
      onSelect: () => setAdminTab('assignments'),
    },
    {
      id: 'capture',
      label: 'Nueva Captura',
      icon: Camera,
      onSelect: () => setAdminTab('capture'),
    },
    {
      id: 'inventory',
      label: 'Inventario',
      icon: Package,
      onSelect: () => setAdminTab('inventory'),
    },
    {
      id: 'reports',
      label: 'Reportes PDF',
      icon: FileText,
      onSelect: () => setAdminTab('reports'),
    },
    {
      id: 'workspace',
      label: 'Sheets y Calendar',
      icon: Calendar,
      onSelect: () => setAdminTab('workspace'),
    },
    {
      id: 'settings',
      label: 'Configuraciones',
      icon: Settings,
      onSelect: () => setAdminTab('settings'),
    },
  ];

  const activeNavTitle =
    role === 'operator'
      ? 'Registro de Campo'
      : navItems.find((item) => item.id === adminTab)?.label ?? 'Dashboard';

  return (
    <div className="flex min-h-screen bg-[#F1F5F9] text-[#0F172A] transition-colors dark:bg-[#0B1120] dark:text-[#F1F5F9]">
      {/* Mobile Sidebar Backdrop */}
      {role === 'admin' && sidebarOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Vertical Sidebar (Admin — Opción B Control Room) */}
      {role === 'admin' && (
        <aside
          aria-label="Menú lateral"
          className={`no-print fixed inset-y-0 left-0 z-50 flex w-[232px] shrink-0 flex-col border-r border-[#E2E8F0] bg-white transition-transform duration-200 dark:border-[#1F2937] dark:bg-[#111827] lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-5 dark:border-[#1F2937]">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]">
                <Thermometer className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <span className="font-display text-base font-bold tracking-tight whitespace-nowrap text-[#0F172A] dark:text-[#F1F5F9]">
                TermoPuerto
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="rounded-md p-1.5 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9] lg:hidden"
              aria-label="Cerrar menú"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav aria-label="Navegación principal" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#3B82F6]/12 text-[#1D4ED8] dark:bg-[#3B82F6]/15 dark:text-[#60A5FA]'
                      : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#B45309] dark:text-[#FBBF24]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="space-y-1 border-t border-[#E2E8F0] px-3 py-3 dark:border-[#1F2937]">
            <button
              type="button"
              onClick={() => {
                setBackupModalOpen(true);
                setSidebarOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            >
              <HardDrive className="h-4 w-4 shrink-0" />
              <span>Copia de Seguridad</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPasswordModalOpen(true);
                setSidebarOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            >
              <KeyRound className="h-4 w-4 shrink-0" />
              <span>Cambiar Contraseña</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
            >
              {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
              <span>{isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475569] transition-colors hover:bg-[#EF4444]/10 hover:text-[#B91C1C] dark:text-[#94A3B8] dark:hover:bg-[#EF4444]/15 dark:hover:text-[#F87171]"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </aside>
      )}

      {/* Right Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white/95 px-4 backdrop-blur-xs dark:border-[#1F2937] dark:bg-[#0B1120]/95 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {role === 'admin' ? (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] lg:hidden"
                aria-label="Abrir menú"
              >
                <Menu className="h-4 w-4" />
              </button>
            ) : (
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]">
                <Thermometer className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <div className="truncate font-display text-base font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
                {role === 'operator' ? 'TermoPuerto' : activeNavTitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />

            {role === 'operator' && (
              <>
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(true)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                  aria-label="Cambiar contraseña"
                  title="Cambiar contraseña"
                >
                  <KeyRound className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsDark((prev) => !prev)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                  aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                  title={isDark ? 'Modo Claro' : 'Modo Oscuro'}
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:border-[#1F2937] dark:bg-[#111827] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Salir</span>
                </button>
              </>
            )}

            {role === 'admin' && (
              <button
                type="button"
                onClick={() => setAdminTab('capture')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Nueva Captura</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-6 lg:px-8">
          {/* Compact Storage / Firestore Strip */}
          <section
            aria-label="Estado de almacenamiento"
            className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-xs dark:border-[#1F2937] dark:bg-[#111827]"
          >
            <div className="flex items-center gap-2 text-[#64748B] dark:text-[#94A3B8]">
              <Database className="h-3.5 w-3.5 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
              {isFirestoreActive && firebaseUser ? (
                <span>
                  Nube activa:{' '}
                  <strong className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    {FIRESTORE_DATABASE_ID}
                  </strong>{' '}
                  · {firebaseUser.email}
                </span>
              ) : firebaseUser && !firebaseUser.emailVerified ? (
                <span>
                  Google ({firebaseUser.email}) sin verificar; operando en almacenamiento local.
                </span>
              ) : (
                <span>
                  Almacenamiento local · Conecta Google para sincronizar Firestore (
                  <span className="font-mono">{FIRESTORE_DATABASE_ID}</span>)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isFirestoreActive && unimportedLocalRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportLocalToFirestore}
                  disabled={importingLocal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] disabled:opacity-50 dark:border-[#273549] dark:bg-[#162033] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>
                    {importingLocal
                      ? 'Importando...'
                      : `Importar ${unimportedLocalRecords.length} local(es)`}
                  </span>
                </button>
              )}

              {firebaseUser ? (
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  disabled={authBusy}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:text-[#0F172A] disabled:opacity-50 dark:border-[#273549] dark:bg-[#162033] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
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
              className="no-print flex items-center justify-between gap-3 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 px-4 py-2.5 text-xs text-[#15803D] dark:border-[#22C55E]/30 dark:text-[#4ADE80]"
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
              className="no-print flex items-start gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#B91C1C] dark:text-[#F87171]"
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
            thresholds={thresholds}
          />
        ) : (
          <Suspense
            fallback={
              <div className="space-y-4 py-6">
                <div className="h-24 w-full animate-pulse rounded-lg bg-white dark:bg-[#111827]" />
                <div className="h-64 w-full animate-pulse rounded-lg bg-white dark:bg-[#111827]" />
              </div>
            }
          >
            {adminTab === 'dashboard' && (
              <AdminDashboardView
                records={records}
                loading={loadingRecords}
                thresholds={thresholds}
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
                thresholds={thresholds}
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
                thresholds={thresholds}
              />
            )}
            {adminTab === 'inventory' && (
              <InventoryView
                month={inventoryMonth}
                onChangeMonth={setInventoryMonth}
                materials={materials}
                period={inventoryPeriod}
                previousPeriod={previousInventoryPeriod}
                loading={loadingInventory}
                isFirestoreActive={isFirestoreActive}
                onImportMaterials={handleImportMaterials}
                onDeleteMaterial={handleDeleteMaterial}
                onSavePeriod={handleSaveInventoryPeriod}
              />
            )}
            {adminTab === 'reports' && (
              <ReportBuilderView
                key={reportSeed.key}
                records={records}
                initialVessel={reportSeed.vessel}
                initialDateFrom={reportSeed.dateFrom}
                initialDateTo={reportSeed.dateTo}
                inventoryMonth={inventoryMonth}
                onChangeInventoryMonth={setInventoryMonth}
                materials={materials}
                inventoryPeriod={inventoryPeriod}
                previousInventoryPeriod={previousInventoryPeriod}
                inventoryLoading={loadingInventory}
              />
            )}
            {adminTab === 'workspace' && (
              <GoogleWorkspacePanel
                records={records}
                knownVessels={knownVessels}
              />
            )}
            {adminTab === 'settings' && (
              <SettingsView
                key={`${thresholds.tempAlertMin}-${thresholds.tempWarningMax}-${thresholds.tempAlertMax}-${thresholds.humWarningMax}-${thresholds.humAlertMax}`}
                thresholds={thresholds}
                records={records}
                isFirestoreActive={isFirestoreActive}
                onSaveThresholds={handleSaveThresholds}
                materials={materials}
                onImportMaterials={handleImportMaterials}
                onDeleteMaterial={handleDeleteMaterial}
              />
            )}
          </Suspense>
        )}
        </main>
      </div>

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
