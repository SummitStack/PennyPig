'use client'

import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from './store/authStore'
import Dashboard from './routes/Dashboard'
import Transactions from './routes/Transactions'
import Budgets from './routes/Budgets'
import Accounts from './routes/Accounts'
import Settings from './routes/Settings'
import Reports from './routes/Reports'
import Rules from './routes/Rules'
import Calendar from './routes/Calendar'
import Review from './routes/Review'
import Login from './routes/Login'
import Signup from './routes/Signup'
import ForgotPassword from './routes/ForgotPassword'
import ResetPassword from './routes/ResetPassword'
import { SplashScreen } from './components/ui/Skeleton'
import Landing from './components/Marketing/Landing'

function ProtectedRoute({ children }) {
  const { user, loading } = useAuthStore()
  
  if (loading) {
    return <SplashScreen />
  }
  
  return user ? children : <Navigate to="/login" />
}

/** Signed out, "/" is the marketing page; signed in, it's the dashboard. */
function HomeRoute() {
  const { user, loading } = useAuthStore()
  if (loading) return <SplashScreen />
  return user ? <Dashboard /> : <Landing />
}

export default function App() {
  const initAuth = useAuthStore((state) => state.initAuth)

  useEffect(() => {
    initAuth()
  }, [initAuth])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        
        <Route path="/" element={<HomeRoute />} />
        <Route path="/transactions" element={<ProtectedRoute><Transactions /></ProtectedRoute>} />
        <Route path="/budgets" element={<ProtectedRoute><Budgets /></ProtectedRoute>} />
        <Route path="/accounts" element={<ProtectedRoute><Accounts /></ProtectedRoute>} />
        <Route path="/reports" element={<ProtectedRoute><Reports /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
        <Route path="/rules" element={<ProtectedRoute><Rules /></ProtectedRoute>} />
        <Route path="/calendar" element={<ProtectedRoute><Calendar /></ProtectedRoute>} />
        <Route path="/review" element={<ProtectedRoute><Review /></ProtectedRoute>} />
      </Routes>
    </BrowserRouter>
  )
}
