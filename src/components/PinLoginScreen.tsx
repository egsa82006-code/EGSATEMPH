import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  HardHat,
  Delete,
  Sun,
  Moon,
  Anchor,
  Eye,
  EyeOff,
  KeyRound,
  Grid3X3,
} from 'lucide-react';
import { UserRole } from '../types/inventory';
import { setAppSession } from '../lib/appSession';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthStatusResponse {
  operatorConfigured: boolean;
  adminConfigured: boolean;
  operatorManagedByEnv: boolean;
  adminManagedByEnv: boolean;
  ephemeralWarning?: boolean;
}

interface PinLoginScreenProps {
  onLogin: (role: UserRole, meta: { managedByEnv: boolean }) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const TERMINAL_IMAGE = '/src/assets/images/maritime_terminal_visual_1796663372442.jpg';

export const PinLoginScreen: React.FC<PinLoginScreenProps> = ({
  onLogin,
  isDark,
  onToggleTheme,
}) => {
  const [selectedProfile, setSelectedProfile] = useState<UserRole>('operator');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setStatusLoading(true);
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data: AuthStatusResponse) => {
        if (active && typeof data.operatorConfigured === 'boolean') {
          setAuthStatus(data);
        }
      })
      .catch(() => {
        if (active) {
          setError('No se pudo consultar el estado de acceso del servidor.');
        }
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isSelectedConfigured =
    authStatus === null
      ? true
      : selectedProfile === 'operator'
      ? authStatus.operatorConfigured
      : authStatus.adminConfigured;

  const resetInputs = () => {
    setPassword('');
    setConfirmPassword('');
    setError('');
  };

  const handleDigit = (digit: string) => {
    setError('');
    if (password.length >= 32) return;
    setPassword((prev) => prev + digit);
  };

  const handleBackspace = () => {
    setError('');
    setPassword((prev) => prev.slice(0, -1));
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.trim().length < 4) {
      setError('Ingrese una contraseña o PIN de al menos 4 caracteres.');
      return;
    }

    if (!isSelectedConfigured && password !== confirmPassword) {
      setError('Las contraseñas ingresadas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSelectedConfigured ? '/api/auth/login' : '/api/auth/claim';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: selectedProfile,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.token) {
        if (res.status === 409 && !isSelectedConfigured) {
          const refreshRes = await fetch('/api/auth/status');
          if (refreshRes.ok) {
            setAuthStatus(await refreshRes.json());
          }
        }
        throw new Error(data?.error || 'No se pudo iniciar sesión.');
      }

      setAppSession(data.token as string, data.role as UserRole);
      onLogin(data.role as UserRole, { managedByEnv: Boolean(data.managedByEnv) });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al validar credenciales.');
      if (isSelectedConfigured) {
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const profileTitle = selectedProfile === 'operator' ? 'Operativo' : 'Administrador';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] transition-colors dark:bg-[#0B1120] dark:text-[#F1F5F9]">
      <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid w-full overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm dark:border-[#1F2937] dark:bg-[#111827] lg:grid-cols-12 lg:items-stretch">
          {/* Left Visual Column */}
          <div className="relative hidden flex-col justify-between overflow-hidden bg-[#162033] lg:col-span-6 lg:flex">
            {!imgFailed ? (
              <img
                src={TERMINAL_IMAGE}
                alt="Terminal portuaria marítima con embarcación granelera junto a silos de almacenamiento"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1E293B] to-[#0F172A]">
                <Anchor className="h-20 w-20 text-[#22C55E]/40" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120]/90 via-[#0B1120]/45 to-[#0B1120]/25" />

            <div className="relative z-10 flex items-center justify-between p-8">
              <span className="font-display text-lg font-semibold tracking-tight text-[#F8FAFC]">
                TermoPuerto
              </span>
            </div>

            <div className="relative z-10 p-8">
              <p className="text-xs font-medium tracking-wide text-[#F59E0B]">
                Trazabilidad Portuaria · Granos y Soya
              </p>
              <h1
                className="mt-2 font-display text-3xl font-semibold leading-tight text-[#F8FAFC]"
                style={{ textWrap: 'balance' }}
              >
                Control de Temperatura y Humedad en Embarcaciones y Silos
              </h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#E2E8F0]">
                Captura asistida de termohigrómetros en campo, auditoría consolidada en tiempo real y sincronización directa con Google Sheets y Calendar.
              </p>
            </div>
          </div>

          {/* Right Access Column */}
          <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 lg:hidden">
                <Anchor className="h-5 w-5 text-[#0F172A] dark:text-[#F1F5F9]" />
                <span className="font-display text-lg font-semibold tracking-tight">
                  TermoPuerto
                </span>
              </div>
              <span className="hidden text-xs font-medium text-[#64748B] dark:text-[#94A3B8] lg:inline">
                Acceso por perfil operativo
              </span>

              <div className="flex items-center gap-2">
                <PWAInstallButton showGuideFallback />
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                  aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                >
                  {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  <span>{isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
                </button>
              </div>
            </div>

            <div className="my-6">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
                Seleccionar Perfil
              </h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
                Elija su rol e ingrese su contraseña para iniciar turno.
              </p>

              {/* Profile Selector */}
              <div className="mt-5 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProfile('operator');
                    resetInputs();
                  }}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                    selectedProfile === 'operator'
                      ? 'border-[#0F172A] bg-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#0B1120]'
                      : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] dark:border-[#1F2937] dark:bg-[#111827] dark:hover:bg-[#162033]'
                  }`}
                >
                  <HardHat className="h-5 w-5 text-[#22C55E]" />
                  <span className="mt-2.5 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Operativo
                  </span>
                  <span className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Captura en campo
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedProfile('admin');
                    resetInputs();
                  }}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                    selectedProfile === 'admin'
                      ? 'border-[#0F172A] bg-[#F8FAFC] dark:border-[#F1F5F9] dark:bg-[#0B1120]'
                      : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] dark:border-[#1F2937] dark:bg-[#111827] dark:hover:bg-[#162033]'
                  }`}
                >
                  <ShieldCheck className="h-5 w-5 text-[#F59E0B]" />
                  <span className="mt-2.5 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Administrador
                  </span>
                  <span className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Control y asignación
                  </span>
                </button>
              </div>

              {statusLoading ? (
                <div className="mt-6 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#64748B] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  Verificando estado de credenciales...
                </div>
              ) : (
                <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
                  {authStatus?.ephemeralWarning && (
                    <div className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 p-3.5 text-xs text-[#334155] dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10 dark:text-[#CBD5E1]">
                      Configura <span className="font-mono font-semibold">OPERATOR_PASSCODE</span>,{' '}
                      <span className="font-mono font-semibold">ADMIN_PASSCODE</span> y{' '}
                      <span className="font-mono font-semibold">SESSION_SECRET</span> en las variables de entorno de Vercel para mantener contraseñas y sesiones estables entre instancias.
                    </div>
                  )}

                  {!isSelectedConfigured && (
                    <div className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 p-3.5 text-xs dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10">
                      <div className="flex items-center gap-2 font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        <KeyRound className="h-4 w-4 text-[#B45309] dark:text-[#F59E0B]" />
                        <span>Configuración de primer ingreso ({profileTitle})</span>
                      </div>
                      <p className="mt-1 text-[#334155] dark:text-[#CBD5E1]">
                        Elija la contraseña o PIN personal para este perfil (mínimo 4 caracteres). Quedará protegida en el servidor y podrá actualizarla cuando lo necesite.
                      </p>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="pin-input"
                        className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                      >
                        {isSelectedConfigured
                          ? `Contraseña o PIN (${profileTitle})`
                          : `Nueva contraseña o PIN (${profileTitle})`}
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowKeypad((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                      >
                        <Grid3X3 className="h-3.5 w-3.5" />
                        <span>{showKeypad ? 'Ocultar teclado' : 'Teclado numérico'}</span>
                      </button>
                    </div>

                    <div className="relative mt-2 flex items-center">
                      <input
                        id="pin-input"
                        type={showPassword ? 'text' : 'password'}
                        minLength={4}
                        maxLength={128}
                        required
                        value={password}
                        onChange={(e) => {
                          setError('');
                          setPassword(e.target.value);
                        }}
                        placeholder="Ingrese su contraseña"
                        autoComplete={isSelectedConfigured ? 'current-password' : 'new-password'}
                        className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-3 pr-11 pl-4 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 rounded-md p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {!isSelectedConfigured && (
                    <div>
                      <label
                        htmlFor="confirm-pin-input"
                        className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
                      >
                        Confirmar contraseña
                      </label>
                      <input
                        id="confirm-pin-input"
                        type={showPassword ? 'text' : 'password'}
                        minLength={4}
                        maxLength={128}
                        required
                        value={confirmPassword}
                        onChange={(e) => {
                          setError('');
                          setConfirmPassword(e.target.value);
                        }}
                        placeholder="Repita su contraseña"
                        autoComplete="new-password"
                        className="mt-1.5 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0F172A] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:focus:border-[#F1F5F9]"
                      />
                    </div>
                  )}

                  {error && (
                    <p className="text-xs font-medium text-[#B91C1C] dark:text-[#EF4444]" role="alert">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || password.length < 4}
                    className="w-full rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:opacity-40 dark:bg-[#F1F5F9] dark:text-[#0B1120] dark:hover:bg-[#E2E8F0]"
                  >
                    {submitting
                      ? 'Validando...'
                      : isSelectedConfigured
                      ? `Ingresar como ${profileTitle}`
                      : 'Guardar Contraseña e Ingresar'}
                  </button>

                  {showKeypad && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                        <button
                          key={digit}
                          type="button"
                          onClick={() => handleDigit(digit)}
                          className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 font-mono text-base font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] active:scale-[0.98] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                        >
                          {digit}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setPassword('');
                          setError('');
                        }}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                      >
                        Limpiar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDigit('0')}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 font-mono text-base font-medium text-[#0F172A] transition-colors hover:bg-[#E2E8F0] active:scale-[0.98] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#F1F5F9] dark:hover:bg-[#1E293B]"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={handleBackspace}
                        className="flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 text-[#64748B] transition-colors hover:bg-[#E2E8F0] dark:border-[#1F2937] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
                        aria-label="Borrar último dígito"
                      >
                        <Delete className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>

            <div className="border-t border-[#E2E8F0] pt-4 text-xs text-[#64748B] dark:border-[#1F2937] dark:text-[#94A3B8]">
              Sesión verificada en servidor · Puedes cambiar tu contraseña dentro del turno.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
