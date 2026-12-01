import { useState } from 'react'
import Icon from '../ui/Icon'

/**
 * A password field with a button that shows or hides what was typed.
 * Takes the same props as <input>; type is managed here.
 */
export default function PasswordInput({ className = 'field', ...props }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={`${className} pr-10`} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        title={shown ? 'Hide password' : 'Show password'}
        data-testid="password-toggle"
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-on-surface-variant hover:text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <Icon name={shown ? 'visibility_off' : 'visibility'} className="text-[18px]" />
      </button>
    </div>
  )
}
