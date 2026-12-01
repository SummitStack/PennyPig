import Icon from '../components/ui/Icon'
import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import AuthShell, { FormError } from '../components/Auth/AuthShell'
import EmailLinkSignIn from '../components/Auth/EmailLinkSignIn'
import PasswordInput from '../components/Auth/PasswordInput'

export default function SignupPage() {
  const navigate = useNavigate()
  const { user, loading, error, signUp } = useAuthStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [localError, setLocalError] = useState(null)
  const [checkEmail, setCheckEmail] = useState(false)

  useEffect(() => {
    if (user) navigate('/')
  }, [user, navigate])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalError(null)
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.')
      return
    }
    setIsSubmitting(true)
    const result = await signUp(email, password)
    setIsSubmitting(false)
    if (result.needsConfirmation) {
      setCheckEmail(true)
      return
    }
    if (result.success) navigate('/')
  }

  if (checkEmail) {
    return (
      <AuthShell
        title="Check your email"
        subtitle={`We sent a confirmation link to ${email}. Open it, then sign in.`}
        footer={
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon name="mark_email_read" className="text-[24px]" />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Set up your budget in a couple of minutes."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormError>{localError || error}</FormError>
        <div>
          <label htmlFor="signup-email" className="field-label">Email</label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="field"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label htmlFor="signup-password" className="field-label">Password</label>
          <PasswordInput
            id="signup-password"
            autoComplete="new-password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="field"
            placeholder="At least 6 characters"
          />
        </div>
        <div>
          <label htmlFor="signup-confirm" className="field-label">Confirm password</label>
          <PasswordInput
            id="signup-confirm"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            className="field"
            placeholder="••••••••"
          />
        </div>
        <button type="submit" disabled={isSubmitting || loading} className="btn btn-primary w-full py-2.5">
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <div className="mt-4">
        <EmailLinkSignIn email={email} createUser />
      </div>
    </AuthShell>
  )
}
