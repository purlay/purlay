/**
 * A person in the Projects screens, as the approved design draws them (spec §1.5): a round face, its initials at 42% of its
 * width, tinted from the person's handle the way chat's avatar is (`tintOf`), in the projects' own tints, which stand off
 * the dark page. Decorative unless `label` is given: a name is beside it, or its tooltip says it.
 */
import { initialsOf, tintOf } from '../../../ui/avatar';
import { cn } from '../../../ui/cn';

const TINTS = [
  'bg-face-1',
  'bg-face-2',
  'bg-face-3',
  'bg-face-4',
  'bg-face-5',
  'bg-face-6',
] as const;

const SIZES = {
  xs: 'size-face-xs text-initials-xs',
  sm: 'size-face-sm text-initials-sm',
  md: 'size-face text-initials',
  lg: 'size-face-md text-initials-md',
  xl: 'size-face-lg text-initials-lg',
} as const;

type FaceSize = keyof typeof SIZES;

interface FaceProps {
  readonly name: string;
  readonly username: string;
  readonly size?: FaceSize;
  /** Said to a screen reader and shown as a tip: the face stands alone. */
  readonly label?: string;
  /** In a stack: a ring in the page's colour sets it apart from its neighbour. */
  readonly ringed?: boolean;
  readonly className?: string;
}

export const Face = ({
  name,
  username,
  size = 'md',
  label,
  ringed = false,
  className,
}: FaceProps): React.JSX.Element => (
  <span
    // Drawn by the stylesheet, as the avatar's are (`ui/avatar.tsx`): a picture of the name, not words.
    data-initials={initialsOf(name)}
    {...(label === undefined
      ? { 'aria-hidden': true }
      : { role: 'img', 'aria-label': label, title: label })}
    className={cn(
      'inline-grid shrink-0 select-none place-items-center rounded-pill text-face-ink',
      TINTS[tintOf(username)],
      SIZES[size],
      ringed && 'shadow-face-ring',
      className,
    )}
  />
);
