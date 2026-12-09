import React, { useState } from 'react';
import { CheckCircle2, KeyRound, X } from 'lucide-react';
import { UserRole } from '../types/inventory';
import { apiFetch, setAppSession } from '../lib/appSession';

interface ChangePasswordModalProps {
  open: boolean;
  role: UserRole;
  managedByEnv: boolean;
  operatorManagedByEnv: boolean;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  open,
  role,
  managedByEnv,
  operatorManagedByEnv,
  onClose,
}) => {
  const [targetTab, setTargetTab] = useState<'self' | 'operator'>('self');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [operatorNewPassword, setOperatorNewPassword] = useState('');
  const [operatorConfirmPassword, setOperatorConfirmPassword] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!open) return null;

  const resetMessages = () => {
    setError('');
    setSuccess('');
  };

  const handleSelfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (newPassword.trim().length < 4) {
      setError('La nueva contraseña debe tener al menos 4 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmación de contraseña no coincide.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data?.token) {
        throw new Error(data?.error || 'No se pudo actualizar la contraseña.');
      }

      setAppSession(data.token as string, role);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Tu contraseña se actualizó correctamente.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al cambiar la contraseña.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminResetOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (operatorNewPassword.trim().length < 4) {
      setError('La contraseña de Operativo debe tener al menos 4 caracteres.');
      return;
    }
    if (operatorNewPassword !== operatorConfirmPassword) {
      setError('La confirmación de contraseña para Operativo no coincide.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/admin-set-operator-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: operatorNewPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo actualizar la contraseña de Operativo.');
      }

      setOperatorNewPassword('');
      setOperatorConfirmPassword('');
      setSuccess('La contraseña del perfil Operativo se actualizó correctamente.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al restablecer la contraseña.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E2DC] bg-white p-6 shadow-lg dark:border-[#32322E] dark:bg-[#20201E]">
        <div className="flex items-center justify-between border-b border-[#E5E2DC] pb-4 dark:border-[#32322E]">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-[#1C1B18] dark:text-[#F4F4F0]" />
            <div>
              <h3
                id="change-password-title"
                className="font-display text-base font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
              >
                Gestión de Contraseñas
              </h3>
              <p className="text-xs text-[#64615A] dark:text-[#A3A199]">
                Perfil actual: {role === 'admin' ? 'Administrador' : 'Operativo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
            aria-label="Cerrar ventana"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {role === 'admin' && (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] p-1 text-xs font-medium dark:border-[#32322E] dark:bg-[#141413]">
            <button
              type="button"
              onClick={() => {
                setTargetTab('self');
                resetMessages();
              }}
              className={`rounded-md py-1.5 transition-colors ${
                targetTab === 'self'
                  ? 'bg-white text-[#1C1B18] shadow-xs dark:bg-[#2A2A27] dark:text-[#F4F4F0]'
                  : 'text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199]'
              }`}
            >
              Mi contraseña
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetTab('operator');
                resetMessages();
              }}
              className={`rounded-md py-1.5 transition-colors ${
                targetTab === 'operator'
                  ? 'bg-white text-[#1C1B18] shadow-xs dark:bg-[#2A2A27] dark:text-[#F4F4F0]'
                  : 'text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199]'
              }`}
            >
              Clave Operativo
            </button>
          </div>
        )}

        {targetTab === 'self' ? (
          managedByEnv ? (
            <div className="mt-5 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-4 text-xs text-[#64615A] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199]">
              La contraseña de este perfil está configurada mediante secretos de entorno en el servidor (`{role === 'admin' ? 'ADMIN_PASSCODE' : 'OPERATOR_PASSCODE'}`). Modifícala desde la configuración de secretos si deseas cambiarla.
            </div>
          ) : (
            <form onSubmit={handleSelfSubmit} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                  Contraseña actual
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                  Nueva contraseña (mín. 4 caracteres)
                </label>
                <input
                  type="password"
                  minLength={4}
                  maxLength={128}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                  Confirmar nueva contraseña
                </label>
                <input
                  type="password"
                  minLength={4}
                  maxLength={128}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
                />
              </div>

              {error && (
                <p className="text-xs font-medium text-[#9C3B22] dark:text-[#E07A5F]" role="alert">
                  {error}
                </p>
              )}
              {success && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-[#2E4618] dark:text-[#B8CE9C]" role="status">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{success}</span>
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1C1B18] px-4 py-2 text-xs font-medium text-[#F6F5F2] hover:bg-[#33312C] disabled:opacity-50 dark:bg-[#F4F4F0] dark:text-[#141413]"
                >
                  {saving ? 'Guardando...' : 'Actualizar Contraseña'}
                </button>
              </div>
            </form>
          )
        ) : operatorManagedByEnv ? (
          <div className="mt-5 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-4 text-xs text-[#64615A] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199]">
            La contraseña de Operativo está administrada por el secreto `OPERATOR_PASSCODE` en el servidor.
          </div>
        ) : (
          <form onSubmit={handleAdminResetOperator} className="mt-5 space-y-4">
            <p className="text-xs text-[#64615A] dark:text-[#A3A199]">
              Establece o restablece la contraseña de acceso para el personal Operativo en campo.
            </p>
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Nueva contraseña de Operativo
              </label>
              <input
                type="password"
                minLength={4}
                maxLength={128}
                required
                value={operatorNewPassword}
                onChange={(e) => setOperatorNewPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]">
                Confirmar contraseña de Operativo
              </label>
              <input
                type="password"
                minLength={4}
                maxLength={128}
                required
                value={operatorConfirmPassword}
                onChange={(e) => setOperatorConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-2 text-sm text-[#1C1B18] outline-none focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0]"
              />
            </div>

            {error && (
              <p className="text-xs font-medium text-[#9C3B22] dark:text-[#E07A5F]" role="alert">
                {error}
              </p>
            )}
            {success && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-[#2E4618] dark:text-[#B8CE9C]" role="status">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{success}</span>
              </p>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E5E2DC] bg-white px-4 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#F6F5F2] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0]"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#1C1B18] px-4 py-2 text-xs font-medium text-[#F6F5F2] hover:bg-[#33312C] disabled:opacity-50 dark:bg-[#F4F4F0] dark:text-[#141413]"
              >
                {saving ? 'Guardando...' : 'Guardar Clave Operativo'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
