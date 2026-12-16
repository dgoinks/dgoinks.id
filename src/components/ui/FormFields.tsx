import { Eye, EyeOff } from 'lucide-react';
import {
  useState,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface BaseFieldProps {
  id: string;
  label: string;
  error?: string;
  helperText?: string;
}

export function TextField({
  id,
  label,
  error,
  helperText,
  className = '',
  type = 'text',
  ...props
}: BaseFieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const [showPassword, setShowPassword] = useState(false);
  const isPasswordField = type === 'password';
  const effectiveType = isPasswordField ? (showPassword ? 'text' : 'password') : type;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-[#17211B]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={effectiveType}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : helperText ? `${id}-help` : undefined}
          className={`w-full min-h-[44px] rounded-[12px] border bg-[#FAFFF4] px-3.5 py-2.5 text-sm text-[#17211B] placeholder:text-[#7F8D82] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] ${
            isPasswordField ? 'pr-11' : ''
          } ${
            error ? 'border-[#E56D7C]' : 'border-[#DCE8D0] hover:border-[#75B843]'
          } ${className}`}
          {...props}
        />
        {isPasswordField ? (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-1.5 my-auto inline-flex h-9 w-9 items-center justify-center rounded-[9px] text-[#5A695E] hover:bg-[#EAF6E5] hover:text-[#174B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] cursor-pointer"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-[#B63A4B]">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-help`} className="text-xs text-[#5A695E]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

export function TextAreaField({
  id,
  label,
  error,
  helperText,
  className = '',
  ...props
}: BaseFieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-[#17211B]">
        {label}
      </label>
      <textarea
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : helperText ? `${id}-help` : undefined}
        className={`w-full rounded-[12px] border bg-[#FAFFF4] px-3.5 py-2.5 text-sm text-[#17211B] placeholder:text-[#7F8D82] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] ${
          error ? 'border-[#E56D7C]' : 'border-[#DCE8D0] hover:border-[#75B843]'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} className="text-xs text-[#B63A4B]">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-help`} className="text-xs text-[#5A695E]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  id,
  label,
  error,
  helperText,
  options,
  placeholder,
  className = '',
  ...props
}: BaseFieldProps &
  SelectHTMLAttributes<HTMLSelectElement> & {
    options: SelectOption[];
    placeholder?: string;
  }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-[#17211B]">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : helperText ? `${id}-help` : undefined}
        className={`w-full min-h-[44px] rounded-[12px] border bg-[#FAFFF4] px-3.5 py-2.5 text-sm text-[#17211B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] ${
          error ? 'border-[#E56D7C]' : 'border-[#DCE8D0] hover:border-[#75B843]'
        } ${className}`}
        {...props}
      >
        {placeholder ? (
          <option value="" disabled>
            {placeholder}
          </option>
        ) : null}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-[#B63A4B]">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-help`} className="text-xs text-[#5A695E]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
