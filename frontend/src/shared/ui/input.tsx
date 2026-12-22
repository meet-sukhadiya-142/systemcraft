import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { cn } from './cn';

const field =
  'w-full rounded-lg border bg-page/60 px-3 text-sm text-text placeholder:text-subtle transition-colors duration-150 outline-none focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-50';

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(({ className, invalid, ...props }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(
      field,
      'h-9',
      invalid ? 'border-danger focus:border-danger focus:ring-danger/25' : 'border-line',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(field, 'h-9 cursor-pointer border-line pr-8', className)}
      {...props}
    >
      {children}
    </select>
  ),
);
Select.displayName = 'Select';
