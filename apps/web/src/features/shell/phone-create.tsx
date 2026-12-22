/**
 * What a module makes from anywhere on a phone (D-450: Fikirler's New idea): a filled glyph button in chat's phone header and
 * a button under the phone drawer's band. Neither names a module: the registry's `phoneCreateOf` says what is offered, its
 * manifest gives the name and the glyph, and its own chunk, asked for on the press, is the dialog, drawn in the module layer
 * over the screen it was asked from. A guest is offered none of a module's that is for full members, and its chunk is never
 * asked for. On a desk neither is drawn: the module's own screen has its button and its key there.
 */
import { useRef } from 'react';
import type { GlyphName } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { closeModuleLayer, openModuleLayer } from '../../modules/module-layer';
import { phoneCreateOf } from '../../modules/registry';
import { Button } from '../../ui/button';
import { IconButton } from '../../ui/icon-button';
import { useToast } from '../../ui/toast';
import { useModulesIfAny, useSessionIfAny } from '../session/session';
import { useNav } from './nav';
import { useWorkspaceIfAny } from './workspace';

interface PhoneCreate {
  readonly label: string;
  readonly glyph: GlyphName;
  /** Asks for the module's dialog and opens it; `returnFocus` is where the focus goes once it closes. */
  readonly open: (returnFocus: () => void) => void;
}

/** Outside a workspace (a header drawn alone) there is nobody to offer it to, and no layer to open it in. */
const usePhoneCreate = (): PhoneCreate | null => {
  const { t } = useI18n();
  const modules = useModulesIfAny();
  const user = useSessionIfAny()?.user ?? null;
  const scope = useWorkspaceIfAny();
  const toast = useToast();
  // A press while the chunk is on its way is the same press: the sheet opens once, and gives the focus back to the first.
  const pending = useRef(false);
  if (user === null || scope === null) return null;
  const { workspace, access } = scope;
  const create = phoneCreateOf(modules, access.kind === 'guest');
  if (create === null) return null;
  return {
    label: t(create.label),
    glyph: create.glyph,
    open: (returnFocus): void => {
      if (pending.current) return;
      pending.current = true;
      create
        .load()
        .then(({ default: Dialog }) => {
          openModuleLayer(
            user.id,
            workspace.id,
            <Dialog onClose={closeModuleLayer} returnFocus={returnFocus} />,
          );
        })
        // A chunk that did not come says so, and the press can be tried again: the import is asked for anew each time.
        .catch(() => {
          toast.show({ tone: 'error', message: t('nav.createFailed') });
          returnFocus();
        })
        .finally(() => {
          pending.current = false;
        });
    },
  };
};

/**
 * In chat's header, on a narrow window alone (the line the drawer's toggle is drawn on): the module's glyph, filled. Under 360px
 * it gives its room to the channel's name, and the drawer's button is the way.
 */
export const PhoneCreateHeadButton = (): React.JSX.Element | null => {
  const create = usePhoneCreate();
  const button = useRef<HTMLButtonElement | null>(null);
  if (create === null) return null;
  return (
    <span className="phone-head-create">
      <IconButton
        ref={button}
        size="primary"
        glyph={create.glyph}
        label={create.label}
        onClick={() => {
          create.open(() => button.current?.focus());
        }}
      />
    </span>
  );
};

/**
 * At the head of the drawer, under the workspace's band, as wide as the column. The press closes the drawer and opens the
 * dialog over the screen behind it; once the dialog closes the focus goes back to the drawer's toggle, as the drawer's own
 * closing would have put it. A lone button among the column's rows, it draws its ring on itself, with no gap (owner,
 * 2026-12-04), as the shell's other lone controls do: said on the narrow window the drawer is drawn on, which also puts it after
 * the primary button's own gap in the stylesheet.
 */
export const PhoneCreateDrawerButton = (): React.JSX.Element | null => {
  const create = usePhoneCreate();
  const nav = useNav();
  if (create === null || nav === null) return null;
  return (
    <div className="px-2 pt-3">
      <Button
        variant="primary"
        glyph={create.glyph}
        className="w-full max-narrow:focus-visible:outline-offset-0"
        onClick={() => {
          nav.setOpen(false);
          create.open(() => nav.toggle.current?.focus());
        }}
      >
        {create.label}
      </Button>
    </div>
  );
};
