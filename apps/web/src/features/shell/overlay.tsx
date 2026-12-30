/**
 * Which of the application's two overlays is open: the command palette, the shortcut list, or
 * neither (`UX.md` §7).
 *
 * The state used to live inside `GlobalKeys`, which was enough while the only way to open the
 * palette was `Cmd/Ctrl+K`. The sidebar's jump field is a second door to the same room, and it is
 * a sibling of `GlobalKeys`, not a child — so the state moved up to where both can reach it, and
 * there is still exactly one place that says what is open. Outside a provider (a screen mounted
 * alone, as a test does) there is no door to draw: `useOverlayDoor` returns `null`, and a caller
 * draws nothing rather than a button that does nothing.
 */
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { PaletteStep } from '../palette/rank';

type Overlay = 'palette' | 'shortcuts' | null;

interface OverlayState {
  readonly overlay: Overlay;
  /** The choices the palette was opened on (an item field's key, D-531); `null` where it opens on its own first list. */
  readonly step: PaletteStep | null;
  readonly setOverlay: (next: Overlay | ((now: Overlay) => Overlay)) => void;
}

interface OverlayDoors extends OverlayState {
  readonly openStep: (step: PaletteStep) => void;
}

const OverlayContext = createContext<OverlayState | null>(null);
/** Apart from the state, and the same for the provider's life: a view that holds it is not drawn again as an overlay opens. */
const StepDoorContext = createContext<OverlayDoors['openStep'] | null>(null);

/** What is open, and on what: any other opening or a close lets the choices go. */
const useOverlayState = (): OverlayDoors => {
  const [state, setState] = useState<Pick<OverlayState, 'overlay' | 'step'>>({
    overlay: null,
    step: null,
  });
  const setOverlay = useCallback<OverlayState['setOverlay']>((next) => {
    setState(({ overlay }) => ({
      overlay: typeof next === 'function' ? next(overlay) : next,
      step: null,
    }));
  }, []);
  const openStep = useCallback((step: PaletteStep): void => {
    setState({ overlay: 'palette', step });
  }, []);
  return useMemo(() => ({ ...state, setOverlay, openStep }), [state, setOverlay, openStep]);
};

export const OverlayProvider = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const value = useOverlayState();
  return (
    <StepDoorContext.Provider value={value.openStep}>
      <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>
    </StepDoorContext.Provider>
  );
};

/** The state itself, for the one component that renders the overlays and owns their keys. */
export const useOverlay = (): OverlayState => {
  const shared = useContext(OverlayContext);
  const own = useOverlayState();
  // A `GlobalKeys` mounted alone keeps its own state, as it always did.
  return shared ?? own;
};

/** A function that opens the palette, or `null` where nothing renders one. */
export const useOverlayDoor = (): (() => void) | null => {
  const state = useContext(OverlayContext);
  return useMemo(
    () =>
      state === null
        ? null
        : (): void => {
            state.setOverlay('palette');
          },
    [state],
  );
};

/** A function that opens the palette on one list of choices, or `null` where nothing renders one. */
export const useStepDoor = (): OverlayDoors['openStep'] | null => useContext(StepDoorContext);

/** A function that opens the shortcut reference, or `null` where nothing renders it. */
export const useShortcutsDoor = (): (() => void) | null => {
  const state = useContext(OverlayContext);
  return useMemo(
    () =>
      state === null
        ? null
        : (): void => {
            state.setOverlay('shortcuts');
          },
    [state],
  );
};
