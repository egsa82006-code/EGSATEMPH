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
    <div className="min-h-screen bg-[#F6F5F2] text-[#1C1B18] transition-colors dark:bg-[#141413] dark:text-[#F4F4F0]">
      <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid w-full overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white shadow-sm dark:border-[#32322E] dark:bg-[#20201E] lg:grid-cols-12 lg:items-stretch">
          {/* Left Visual Column */}
          <div className="relative hidden flex-col justify-between overflow-hidden bg-[#262522] lg:col-span-6 lg:flex">
            {!imgFailed ? (
              <img
                src={TERMINAL_IMAGE}
                alt="Terminal portuaria marítima con embarcación granelera junto a silos de almacenamiento"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#2C2A25] to-[#1C1B18]">
                <Anchor className="h-20 w-20 text-[#9CB380]/40" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#141413]/90 via-[#141413]/45 to-[#141413]/25" />

            <div className="relative z-10 flex items-center justify-between p-8">
              <span className="font-display text-lg font-semibold tracking-tight text-[#F6F5F2]">
                TermoPuerto
              </span>
            </div>

            <div className="relative z-10 p-8">
              <p className="text-xs font-medium tracking-wide text-[#D4A373]">
                Trazabilidad Portuaria · Granos y Soya
              </p>
              <h1
                className="mt-2 font-display text-3xl font-semibold leading-tight text-[#F6F5F2]"
                style={{ textWrap: 'balance' }}
              >
                Control de Temperatura y Humedad en Embarcaciones y Silos
              </h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#E5E2DC]">
                Captura asistida de termohigrómetros en campo, auditoría consolidada en tiempo real y sincronización directa con Google Sheets y Calendar.
              </p>
            </div>
          </div>

          {/* Right Access Column */}
          <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 lg:hidden">
                <Anchor className="h-5 w-5 text-[#1C1B18] dark:text-[#F4F4F0]" />
                <span className="font-display text-lg font-semibold tracking-tight">
                  TermoPuerto
                </span>
              </div>
              <span className="hidden text-xs font-medium text-[#64615A] dark:text-[#A3A199] lg:inline">
                Acceso por perfil operativo
              </span>

              <div className="flex items-center gap-2">
                <PWAInstallButton showGuideFallback />
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E5E2DC] bg-[#F6F5F2] px-3 py-1.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-[#ECEAE3] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
                  aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                >
                  {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  <span>{isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
                </button>
              </div>
            </div>

            <div className="my-6">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#1C1B18] dark:text-[#F4F4F0]">
                Seleccionar Perfil
              </h2>
              <p className="mt-1 text-sm text-[#64615A] dark:text-[#A3A199]">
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
                      ? 'border-[#1C1B18] bg-[#F6F5F2] dark:border-[#F4F4F0] dark:bg-[#141413]'
                      : 'border-[#E5E2DC] bg-white hover:bg-[#FAF9F6] dark:border-[#32322E] dark:bg-[#20201E] dark:hover:bg-[#262623]'
                  }`}
                >
                  <HardHat className="h-5 w-5 text-[#9CB380]" />
                  <span className="mt-2.5 text-sm font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                    Operativo
                  </span>
                  <span className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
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
                      ? 'border-[#1C1B18] bg-[#F6F5F2] dark:border-[#F4F4F0] dark:bg-[#141413]'
                      : 'border-[#E5E2DC] bg-white hover:bg-[#FAF9F6] dark:border-[#32322E] dark:bg-[#20201E] dark:hover:bg-[#262623]'
                  }`}
                >
                  <ShieldCheck className="h-5 w-5 text-[#D4A373]" />
                  <span className="mt-2.5 text-sm font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                    Administrador
                  </span>
                  <span className="mt-0.5 text-xs text-[#64615A] dark:text-[#A3A199]">
                    Control y asignación
                  </span>
                </button>
              </div>

              {statusLoading ? (
                <div className="mt-6 rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] p-4 text-xs text-[#64615A] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199]">
                  Verificando estado de credenciales...
                </div>
              ) : (
                <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
                  {authStatus?.ephemeralWarning && (
                    <div className="rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 p-3.5 text-xs text-[#43403A] dark:border-[#D4A373]/30 dark:bg-[#D4A373]/10 dark:text-[#D5D2CA]">
                      Configura <span className="font-mono font-semibold">OPERATOR_PASSCODE</span>,{' '}
                      <span className="font-mono font-semibold">ADMIN_PASSCODE</span> y{' '}
                      <span className="font-mono font-semibold">SESSION_SECRET</span> en las variables de entorno de Vercel para mantener contraseñas y sesiones estables entre instancias.
                    </div>
                  )}

                  {!isSelectedConfigured && (
                    <div className="rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 p-3.5 text-xs dark:border-[#D4A373]/30 dark:bg-[#D4A373]/10">
                      <div className="flex items-center gap-2 font-semibold text-[#1C1B18] dark:text-[#F4F4F0]">
                        <KeyRound className="h-4 w-4 text-[#8C6134] dark:text-[#D4A373]" />
                        <span>Configuración de primer ingreso ({profileTitle})</span>
                      </div>
                      <p className="mt-1 text-[#43403A] dark:text-[#D5D2CA]">
                        Elija la contraseña o PIN personal para este perfil (mínimo 4 caracteres). Quedará protegida en el servidor y podrá actualizarla cuando lo necesite.
                      </p>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="pin-input"
                        className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
                      >
                        {isSelectedConfigured
                          ? `Contraseña o PIN (${profileTitle})`
                          : `Nueva contraseña o PIN (${profileTitle})`}
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowKeypad((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]"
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
                        className="w-full rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] py-3 pr-11 pl-4 text-sm text-[#1C1B18] outline-none transition-colors focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:focus:border-[#F4F4F0]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 rounded-md p-1 text-[#64615A] hover:text-[#1C1B18] dark:text-[#A3A199] dark:hover:text-[#F4F4F0]"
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
                        className="text-xs font-medium text-[#64615A] dark:text-[#A3A199]"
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
                        className="mt-1.5 w-full rounded-xl border border-[#E5E2DC] bg-[#F6F5F2] px-4 py-3 text-sm text-[#1C1B18] outline-none transition-colors focus:border-[#1C1B18] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:focus:border-[#F4F4F0]"
                      />
                    </div>
                  )}

                  {error && (
                    <p className="text-xs font-medium text-[#9C3B22] dark:text-[#E07A5F]" role="alert">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || password.length < 4}
                    className="w-full rounded-xl bg-[#1C1B18] px-5 py-3 text-sm font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] disabled:opacity-40 dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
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
                          className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] py-2.5 font-mono text-base font-medium text-[#1C1B18] transition-colors hover:bg-[#EFECE5] active:scale-[0.98] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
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
                        className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] py-2.5 text-xs font-medium text-[#64615A] transition-colors hover:bg-[#EFECE5] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
                      >
                        Limpiar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDigit('0')}
                        className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] py-2.5 font-mono text-base font-medium text-[#1C1B18] transition-colors hover:bg-[#EFECE5] active:scale-[0.98] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={handleBackspace}
                        className="flex items-center justify-center rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] py-2.5 text-[#64615A] transition-colors hover:bg-[#EFECE5] dark:border-[#32322E] dark:bg-[#141413] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
                        aria-label="Borrar último dígito"
                      >
                        <Delete className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>

            <div className="border-t border-[#E5E2DC] pt-4 text-xs text-[#64615A] dark:border-[#32322E] dark:text-[#A3A199]">
              Sesión verificada en servidor · Puedes cambiar tu contraseña dentro del turno.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
