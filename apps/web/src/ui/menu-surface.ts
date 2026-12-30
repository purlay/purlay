/**
 * Where a menu's items are drawn when it is not a menu: a surface that gives its own item, submenu and separator, so one list of
 * items (a message's acts) serves a menu and another place that offers the same, the module's items among them. `ui/menu.tsx`
 * asks it; `null` is a Radix menu.
 */
import { createContext } from 'react';
import type { MenuItemProps, MenuSubProps } from './menu';

export interface MenuSurfaceParts {
  readonly Item: React.ComponentType<MenuItemProps>;
  readonly Sub: React.ComponentType<MenuSubProps>;
  readonly Separator: React.ComponentType;
}

export const MenuSurface = createContext<MenuSurfaceParts | null>(null);
