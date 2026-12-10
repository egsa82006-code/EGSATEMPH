import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Eye,
  FileUp,
  HardDrive,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { InspectionRecord, getLocalDateString } from '../types/inventory';
import { buildCsvContent } from '../utils/exportExcel';
import {
  ParsedBackupResult,
  buildBackupPayload,
  canUseNativeFileShare,
  copyTextToClipboard,
  isEmbeddedIframe,
  parseAndValidateBackup,
  shareBackupFile,
  stringifyBackup,
  triggerSafeFileDownload,
} from '../utils/backup';

export type RestoreMode = 'missing_only' | 'merge' | 'replace';

interface BackupModalProps {
  open: boolean;
  records: InspectionRecord[];
  isFirestoreActive: boolean;
  onClose: () => void;
  onRestoreRecords: (
    recordsToRestore: InspectionRecord[],
    mode: RestoreMode
  ) => Promise<{ createdCount: number; updatedCount: number }>;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  records,
  isFirestoreActive,
  onClose,
  onRestoreRecords,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'restore'>('export');
  const [showRawJson, setShowRawJson] = useState(false);
  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string>('');

  const [rawRestoreText, setRawRestoreText] = useState('');
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('missing_only');
  const [restoring, setRestoring] = useState(false);

  const backupJson = useMemo(() => {
    if (!open) return '';
    return stringifyBackup(
      buildBackupPayload(records, isFirestoreActive ? 'firestore' : 'local')
    );
  }, [open, records, isFirestoreActive]);

  const csvContent = useMemo(() => {
    if (!open) return '';
    return buildCsvContent(records);
  }, [open, records]);

  const dateRangeText = useMemo(() => {
    if (records.length === 0) return 'Sin mediciones';
    const dates = records.map((r) => r.fecha).filter(Boolean).sort();
    return dates[0] === dates[dates.length - 1]
      ? dates[0]
      : `${dates[0]} a ${dates[dates.length - 1]}`;
  }, [records]);

  const parsedRestore = useMemo<{
    result: ParsedBackupResult | null;
    parseError: string;
  }>(() => {
    if (!rawRestoreText.trim()) {
      return { result: null, parseError: '' };
    }
    try {
      const result = parseAndValidateBackup(rawRestoreText);
      return { result, parseError: '' };
    } catch (err: unknown) {
      return {
        result: null,
        parseError: err instanceof Error ? err.message : 'Respaldo inválido.',
      };
    }
  }, [rawRestoreText]);

  const existingIds = useMemo(() => new Set(records.map((r) => r.id)), [records]);

  const restoreStats = useMemo(() => {
    if (!parsedRestore.result) return null;
    const list = parsedRestore.result.validRecords;
    const newCount = list.filter((r) => !existingIds.has(r.id)).length;
    const existingCount = list.length - newCount;
    return {
      total: list.length,
      newCount,
      existingCount,
      rejected: parsedRestore.result.rejectedCount,
      exportedAt: parsedRestore.result.exportedAt,
    };
  }, [parsedRestore.result, existingIds]);

  if (!open) return null;

  const filename = `TermoPuerto_Respaldo_${getLocalDateString()}.json`;
  const shareSupported = canUseNativeFileShare(filename);
  const inIframe = isEmbeddedIframe();

  const handleDownloadJson = () => {
    setError('');
    const { attempted } = triggerSafeFileDownload(backupJson, filename);
    if (!attempted || inIframe) {
      setShowRawJson(true);
      setNotice(
        'Descarga enviada. Si tu navegador o vista embebida bloqueó la descarga automática, usa "Copiar JSON" o "Compartir" abajo.'
      );
    } else {
      setNotice(`Archivo ${filename} generado para descarga.`);
    }
  };

  const handleShareFile = async () => {
    setError('');
    setNotice('');
    try {
      const shared = await shareBackupFile(backupJson, filename);
      if (shared) {
        setNotice('Respaldo compartido correctamente.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError('No se pudo abrir el menú de compartir; usa "Copiar JSON".');
    }
  };

  const handleCopyJson = async () => {
    setError('');
    const ok = await copyTextToClipboard(backupJson);
    if (ok) {
      setNotice('Respaldo JSON completo copiado al portapapeles.');
    } else {
      setShowRawJson(true);
      setError('Copia manual requerida: selecciona el texto JSON visible abajo y presiona Ctrl+C / Copiar.');
    }
  };

  const handleCopyCsv = async () => {
    setError('');
    const ok = await copyTextToClipboard(csvContent);
    if (ok) {
      setNotice('Tabla CSV copiada al portapapeles (lista para pegar en Excel o Notepad).');
    } else {
      setError('No se pudo copiar el CSV automáticamente.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setNotice('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawRestoreText(text);
    } catch {
      setError('No se pudo leer el archivo seleccionado.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!parsedRestore.result) return;
    setRestoring(true);
    setError('');
    setNotice('');
    try {
      const { createdCount, updatedCount } = await onRestoreRecords(
        parsedRestore.result.validRecords,
        restoreMode
      );
      setNotice(
        `Respaldo restaurado: ${createdCount} registro(s) nuevo(s) y ${updatedCount} actualizado(s).`
      );
      setRawRestoreText('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo restaurar el respaldo.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white shadow-xl dark:border-[#32322E] dark:bg-[#20201E]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E2DC] px-6 py-4 dark:border-[#32322E]">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-[#1C1B18] dark:text-[#F4F4F0]" />
            <div>
              <h2
                id="backup-modal-title"
                className="font-display text-lg font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
              >
                Copia de Seguridad y Auditoría
              </h2>
              <p className="text-xs text-[#64615A] dark:text-[#A3A199]">
                Exportación con respaldo anti-bloqueo de navegador y restauración verificada.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
            aria-label="Cerrar ventana de respaldo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="flex gap-1 border-b border-[#E5E2DC] bg-[#FAF9F6] px-6 py-2.5 dark:border-[#32322E] dark:bg-[#191917]">
          <button
            type="button"
            onClick={() => {
              setActiveTab('export');
              setError('');
              setNotice('');
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'export'
                ? 'bg-[#1C1B18] text-[#F6F5F2] dark:bg-[#F4F4F0] dark:text-[#141413]'
                : 'text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
            }`}
          >
            Exportar Respaldo ({records.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('restore');
              setError('');
              setNotice('');
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'restore'
                ? 'bg-[#1C1B18] text-[#F6F5F2] dark:bg-[#F4F4F0] dark:text-[#141413]'
                : 'text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]'
            }`}
          >
            Restaurar Respaldo
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {notice && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#9CB380]/50 bg-[#9CB380]/15 px-3.5 py-2.5 text-xs text-[#2E4618] dark:border-[#9CB380]/30 dark:bg-[#9CB380]/10 dark:text-[#B8CE9C]"
            >
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#E07A5F]/50 bg-[#E07A5F]/15 px-3.5 py-2.5 text-xs text-[#7C2B17] dark:text-[#F09D87]"
            >
              {error}
            </div>
          )}

          {activeTab === 'export' ? (
            <>
              <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-3.5 text-xs dark:border-[#32322E] dark:bg-[#141413]">
                <div>
                  <span className="text-[#64615A] dark:text-[#A3A199]">Registros incluidos</span>
                  <p className="mt-0.5 font-mono text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                    {records.length}
                  </p>
                </div>
                <div>
                  <span className="text-[#64615A] dark:text-[#A3A199]">Rango de fechas</span>
                  <p className="mt-0.5 font-mono font-medium text-[#1C1B18] dark:text-[#F4F4F0]">
                    {dateRangeText}
                  </p>
                </div>
                <div>
                  <span className="text-[#64615A] dark:text-[#A3A199]">Origen activo</span>
                  <p className="mt-0.5 font-medium text-[#1C1B18] dark:text-[#F4F4F0]">
                    {isFirestoreActive ? 'Nube Firestore' : 'Servidor local'}
                  </p>
                </div>
              </div>

              {inIframe && (
                <p className="rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 px-3.5 py-2.5 text-xs text-[#43403A] dark:border-[#D4A373]/30 dark:bg-[#D4A373]/10 dark:text-[#D5D2CA]">
                  Si este navegador restringe las descargas automáticas, usa <strong>Copiar Respaldo JSON</strong> o abre el texto completo abajo para guardarlo sin bloqueos.
                </p>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  disabled={records.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1C1B18] px-4 py-2.5 text-xs font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] disabled:opacity-40 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar Respaldo (.json)</span>
                </button>

                {shareSupported && (
                  <button
                    type="button"
                    onClick={handleShareFile}
                    disabled={records.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Compartir / Guardar en celular</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCopyJson}
                  disabled={records.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  <span>Copiar Respaldo JSON</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyCsv}
                  disabled={records.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-3.5 py-2.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-[#F6F5F2] disabled:opacity-40 dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  <span>Copiar Tabla CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowRawJson((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2.5 text-xs font-medium text-[#64615A] transition-colors hover:text-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{showRawJson ? 'Ocultar texto JSON' : 'Ver texto JSON'}</span>
                </button>
              </div>

              {showRawJson && (
                <div>
                  <label
                    htmlFor="backup-raw-json"
                    className="block text-[11px] font-medium text-[#64615A] dark:text-[#A3A199]"
                  >
                    Contenido íntegro del respaldo (seleccionable para guardar manualmente)
                  </label>
                  <textarea
                    id="backup-raw-json"
                    readOnly
                    rows={8}
                    value={backupJson}
                    onFocus={(e) => e.currentTarget.select()}
                    className="mt-1.5 w-full rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-3 font-mono text-[11px] text-[#1C1B18] outline-none dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="rounded-xl border border-dashed border-[#D8D4CC] bg-[#FAF9F6] p-4 dark:border-[#32322E] dark:bg-[#141413]">
                <label className="flex cursor-pointer flex-col items-center gap-2 text-center">
                  <FileUp className="h-6 w-6 text-[#64615A] dark:text-[#A3A199]" />
                  <span className="text-xs font-medium text-[#1C1B18] dark:text-[#F4F4F0]">
                    Seleccionar archivo de respaldo (.json)
                  </span>
                  <span className="text-[11px] text-[#64615A] dark:text-[#A3A199]">
                    O pega el contenido JSON copiado en el recuadro inferior
                  </span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label
                  htmlFor="restore-json-text"
                  className="block text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
                >
                  Contenido JSON del respaldo a restaurar
                </label>
                <textarea
                  id="restore-json-text"
                  rows={5}
                  value={rawRestoreText}
                  onChange={(e) => {
                    setError('');
                    setNotice('');
                    setRawRestoreText(e.target.value);
                  }}
                  placeholder='{"format": "termopuerto-backup-v1", "records": [...]}'
                  className="mt-1.5 w-full rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-3 font-mono text-[11px] text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                />
                {parsedRestore.parseError && (
                  <p className="mt-1.5 text-xs text-[#9C3B22] dark:text-[#E07A5F]">
                    {parsedRestore.parseError}
                  </p>
                )}
              </div>

              {restoreStats && (
                <div className="space-y-3 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-4 text-xs dark:border-[#32322E] dark:bg-[#141413]">
                  <div className="flex items-center gap-2 font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                    <ShieldCheck className="h-4 w-4 text-[#9CB380]" />
                    <span>Respaldo validado</span>
                  </div>
                  <p className="text-[#43403A] dark:text-[#D5D2CA]">
                    <strong className="font-mono">{restoreStats.total}</strong> medición(es) válida(s):{' '}
                    <strong className="font-mono">{restoreStats.newCount}</strong> nueva(s) ·{' '}
                    <strong className="font-mono">{restoreStats.existingCount}</strong> ya existente(s)
                    {restoreStats.rejected > 0 ? ` · ${restoreStats.rejected} descartada(s)` : ''}.
                  </p>

                  <div className="space-y-1.5 pt-1">
                    <span className="block text-[11px] font-medium text-[#64615A] dark:text-[#A3A199]">
                      Modo de restauración
                    </span>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="restore-mode"
                        checked={restoreMode === 'missing_only'}
                        onChange={() => setRestoreMode('missing_only')}
                        className="accent-[#1C1B18]"
                      />
                      <span>Solo agregar registros faltantes (sin modificar los actuales)</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="restore-mode"
                        checked={restoreMode === 'merge'}
                        onChange={() => setRestoreMode('merge')}
                        className="accent-[#1C1B18]"
                      />
                      <span>Combinar y actualizar registros con el mismo ID</span>
                    </label>
                    {!isFirestoreActive && (
                      <label className="flex cursor-pointer items-center gap-2 text-[#9C3B22] dark:text-[#E07A5F]">
                        <input
                          type="radio"
                          name="restore-mode"
                          checked={restoreMode === 'replace'}
                          onChange={() => setRestoreMode('replace')}
                          className="accent-[#9C3B22]"
                        />
                        <span>Reemplazar toda la base local con este respaldo</span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={!restoreStats || restoring}
                  onClick={handleConfirmRestore}
                  className="rounded-xl bg-[#1C1B18] px-4 py-2 text-xs font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] disabled:opacity-40 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
                >
                  {restoring ? 'Restaurando...' : 'Aplicar Restauración'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
