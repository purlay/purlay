import { cn } from '../../../ui/cn';

/**
 * Words drawn whole or as "…", never cut to read as others. The ellipsis takes a whole inline box out of its line only where
 * something stands before it, so an empty box is drawn there, by the style alone: no text of the page holds it.
 */
export const Whole = ({
  className,
  children,
}: {
  readonly className?: string | undefined;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span className={cn('min-w-0 truncate before:inline-block', className)}>
    <span className="inline-block">{children}</span>
  </span>
);
