/**
 * Tells the server the language the person reads Purlay in (D-533), so that what it writes to them — a letter, a notice —
 * is in the same one. The server says which it has (`MeResponse.locale`); it is told only when the page shows another.
 *
 * Told on every signed-in page, whether or not notifications are on here. A change made offline waits for the network. One the
 * server refuses is not said: the page already reads in the language chosen, and the next load tells it again.
 */
import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, PushLocale } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';

export const useToldLanguage = (held: PushLocale | undefined): void => {
  const api = useApi();
  const client = useQueryClient();
  const { locale } = useI18n();
  const { mutate } = useMutation({
    // One at a time, in the order chosen: the last one chosen is the one kept.
    scope: { id: 'told-language' },
    mutationFn: async (language: PushLocale) => {
      await api.setLocale(language);
    },
    onSuccess: (_, language) => {
      client.setQueryData<MeResponse>(keys.me, (me) =>
        me === undefined ? me : { ...me, locale: language },
      );
    },
  });
  useEffect(() => {
    // An older server does not say which it has: it is told as before, with the notifications of a device.
    if (held === undefined || held === locale) return;
    mutate(locale);
  }, [held, locale, mutate]);
};
