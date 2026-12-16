import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { useAuth } from './lib/auth'
import { supabaseConfigured, supabaseProblem } from './lib/supabase'
import Login from './pages/Login'
import { Splash } from './components/Splash'

// Sayfalar ayrı paketlere bölünüyor: ilk açılışta sadece Özet ekranının
// kodu iniyor, diğerleri o sekmeye geçildiğinde yükleniyor.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Shifts = lazy(() => import('./pages/Shifts'))
const Stock = lazy(() => import('./pages/Stock'))
const Employees = lazy(() => import('./pages/Employees'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Payroll = lazy(() => import('./pages/Payroll'))
const Reports = lazy(() => import('./pages/Reports'))
const Settings = lazy(() => import('./pages/Settings'))
const Revenue = lazy(() => import('./pages/Revenue'))
const Analysis = lazy(() => import('./pages/Analysis'))
const PrimDefteri = lazy(() => import('./pages/PrimDefteri'))
const Assistant = lazy(() => import('./pages/Assistant'))

export default function App() {
  const { session, loading } = useAuth()

  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Supabase bağlantısı yapılandırılmamış.</p>
          <p className="mt-2 break-words">{supabaseProblem}</p>
          <p className="mt-2">
            Vercel → Settings → Environment Variables’ta <code className="rounded bg-amber-100 px-1">VITE_SUPABASE_URL</code>{' '}
            ve <code className="rounded bg-amber-100 px-1">VITE_SUPABASE_ANON_KEY</code>’i (ya da Supabase
            entegrasyonunu) kontrol et, sonra yeniden yayınla. Yerelde: <code className="rounded bg-amber-100 px-1">.env</code>.
          </p>
        </div>
      </div>
    )
  }

  if (loading) {
    return <Splash />
  }

  if (!session) return <Login />

  return (
    <Routes>
      {/* Suspense sınırı Layout içinde; sayfa paketi inerken menü ekranda kalır. */}
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="vardiya" element={<Shifts />} />
        <Route path="ekip" element={<Employees />} />
        <Route path="stok" element={<Stock />} />
        <Route path="harcama" element={<Expenses />} />
        <Route path="maas" element={<Payroll />} />
        <Route path="raporlar" element={<Reports />} />
        <Route path="tanimlar" element={<Settings />} />
        <Route path="ciro" element={<Revenue />} />
        <Route path="karsilastirma" element={<Analysis />} />
        <Route path="prim-defteri" element={<PrimDefteri />} />
        <Route path="asistan" element={<Assistant />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
