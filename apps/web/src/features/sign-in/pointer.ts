/** Whether the page is used with a fine pointer (a mouse, a trackpad) rather than by touch alone. */
export const pointsFinely = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
