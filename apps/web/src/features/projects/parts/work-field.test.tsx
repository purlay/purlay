/** A dialog's fields on a phone: one of a line is a finger's height, one of several lines keeps its own. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { WorkInput, areaClasses } from './work-field';

const TOUCH = 'max-phone:h-touch';

installDom();

describe('a dialog’s field on a phone', () => {
  test('is a finger’s height, whatever else its place asks of it', () => {
    const { getByRole } = render(<WorkInput aria-label="Name" className="tabular-nums" />);
    const classes = getByRole('textbox', { name: 'Name' }).className.split(' ');
    expect(classes).toContain(TOUCH);
    expect(classes).toContain('tabular-nums');
  });

  test('of several lines grows with its text: no height is set on it', () => {
    expect(areaClasses.split(' ')).not.toContain(TOUCH);
    expect(areaClasses.split(' ')).toContain('min-h-20');
  });
});
