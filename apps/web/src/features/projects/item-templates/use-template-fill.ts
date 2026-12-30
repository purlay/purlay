/**
 * New item's template (D-516): which one fills the window, read whole when it is chosen, and what of the window is still its
 * filling. Choosing another, or none, replaces only what the person has not written.
 */
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { ItemTemplate } from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import type { DescriptionText } from '../description-editor';
import { useToday } from '../today';
import { useReadItemTemplate } from './item-templates-query';
import { bodyFormatOf, filledFrom, refilled, type ItemWindowFields } from './template-fill';

export interface TemplateFill {
  readonly template: ItemTemplate | null;
  /** The one chosen and not read yet; nothing is made meanwhile. */
  readonly reading: string | null;
  /** Why the one chosen could not be read, in a sentence. */
  readonly failure: string | null;
  /** Whether a template has been put in or taken out since the window opened: said to a screen reader. */
  readonly changed: boolean;
  /** The description before the person writes there: the template's own as it holds it, or none, to be written formatted. */
  readonly description: DescriptionText;
  readonly choose: (templateId: string | null) => void;
  /** Another project: the template goes with its filling, and nothing of the project left is taken for the person's own choice. */
  readonly leaveProject: () => void;
  /** All of a window that was before, with the template it was begun from. */
  readonly stand: (fields: ItemWindowFields, from: ItemTemplate | null) => void;
}

export const useTemplateFill = ({
  projectId,
  opened,
  begun,
  asked,
  now,
  fill,
}: {
  readonly projectId: string;
  /** What the window opened with, before any template: what taking one out gives back. */
  readonly opened: ItemWindowFields;
  /** The template a kept draft was begun from. */
  readonly begun: ItemTemplate | null;
  /** The template it was opened for. */
  readonly asked: string | undefined;
  readonly now: ItemWindowFields;
  readonly fill: (next: ItemWindowFields) => void;
}): TemplateFill => {
  const { t } = useI18n();
  const today = useToday();
  const read = useReadItemTemplate(projectId);
  const [template, setTemplate] = useState(begun);
  const [filled, setFilled] = useState(() =>
    begun === null ? opened : filledFrom(begun, opened, today),
  );
  const [reading, setReading] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  // The last one asked for: an answer that comes after another was chosen fills nothing.
  const latest = useRef(0);

  const take = useEffectEvent((next: ItemTemplate | null, bare = opened): void => {
    if (next !== template) setChanged(true);
    const filling = next === null ? bare : filledFrom(next, bare, today);
    fill(refilled(now, filled, filling));
    setFilled(filling);
    setTemplate(next);
  });
  const stand = useEffectEvent((fields: ItemWindowFields, from: ItemTemplate | null): void => {
    fill(fields);
    if (from === template) return;
    latest.current += 1;
    setReading(null);
    setFailure(null);
    setFilled(from === null ? opened : filledFrom(from, opened, today));
    setTemplate(from);
  });
  const choose = (templateId: string | null): void => {
    latest.current += 1;
    const turn = latest.current;
    setFailure(null);
    setReading(templateId);
    if (templateId === null) {
      take(null);
      return;
    }
    read(templateId).then(
      (next) => {
        if (turn !== latest.current) return;
        setReading(null);
        take(next);
      },
      (error: unknown) => {
        if (turn !== latest.current) return;
        setReading(null);
        setFailure(
          t(
            codeOf(error) === 'ITEM_TEMPLATE_NOT_FOUND'
              ? 'projects.itemTemplates.gone'
              : 'projects.itemTemplates.readFailed',
          ),
        );
      },
    );
  };
  const chooseAsked = useEffectEvent((): void => {
    if (asked !== undefined) choose(asked);
  });
  useEffect(() => {
    chooseAsked();
    return (): void => {
      latest.current += 1;
    };
  }, []);

  const format = template === null ? 'markdown' : bodyFormatOf(template);
  const description = useMemo(() => ({ text: filled.body, format }), [filled.body, format]);

  return {
    template,
    reading,
    failure,
    changed,
    description,
    choose,
    leaveProject: (): void => {
      latest.current += 1;
      setFailure(null);
      setReading(null);
      take(null, { ...opened, typeId: null, statusId: null });
    },
    stand: (fields, from): void => {
      stand(fields, from);
    },
  };
};
