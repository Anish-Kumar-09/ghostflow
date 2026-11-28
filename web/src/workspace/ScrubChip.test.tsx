// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parameterNamed, type ParameterSpec } from '@reality-twin/api/shared/parameters';
import { ScrubChip } from './ScrubChip.tsx';

afterEach(cleanup);

const spec = (name: string): ParameterSpec => {
  const found = parameterNamed(name);
  if (found === undefined) throw new Error(name);
  return found;
};

function chip(name: string, value: number, range?: { min: number; max: number }) {
  const onChange = vi.fn();
  render(<ScrubChip spec={spec(name)} value={value} range={range} onChange={onChange} />);
  return { onChange, el: screen.getByRole('spinbutton') };
}

describe('ScrubChip semantics (criterion 4.5)', () => {
  it('is a tabbable spinbutton named by the constant and its meaning, with value attributes', () => {
    const { el } = chip('AGSHR', 0.4);
    expect(el.tabIndex).toBe(0);
    expect(el.getAttribute('aria-label')).toBe('AGSHR, share of PRs written by agents');
    expect(el.getAttribute('aria-valuemin')).toBe('0');
    expect(el.getAttribute('aria-valuemax')).toBe('1');
    expect(el.getAttribute('aria-valuenow')).toBe('0.4');
    expect(el.getAttribute('aria-valuetext')).toBe('40%');
    expect(el.textContent).toBe('0.4');
  });

  it('widens the range to include a value outside it, so aria-valuenow is never outside min and max', () => {
    const { el } = chip('REVIEWERS', 400, { min: 82, max: 326 });
    expect(el.getAttribute('aria-valuemax')).toBe('400');
  });

  it('labels the gate and shows On and Off', () => {
    const { el } = chip('TESTGATE', 1);
    expect(el.getAttribute('aria-label')).toMatch(/^TESTGATE, test gate before merge/);
    expect(el.getAttribute('aria-valuetext')).toBe('On');
  });
});

describe('ScrubChip keyboard (criteria 4.4, 4.5)', () => {
  it.each([
    ['ArrowRight', 0.15],
    ['ArrowUp', 0.15],
    ['ArrowLeft', 0.05],
    ['ArrowDown', 0.05],
    ['PageUp', 0.6],
    ['PageDown', 0],
    ['Home', 0],
    ['End', 1],
  ])('%s from 0.1 gives %s', (key, expected) => {
    const { el, onChange } = chip('AGSHR', 0.1);
    fireEvent.keyDown(el, { key });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('AGSHR', expected);
  });

  it('does not call onChange when the key leaves the value where it is', () => {
    const { el, onChange } = chip('AGSHR', 1);
    fireEvent.keyDown(el, { key: 'End' });
    fireEvent.keyDown(el, { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps to the range it is given', () => {
    const { el, onChange } = chip('REVIEWERS', 90, { min: 82, max: 326 });
    fireEvent.keyDown(el, { key: 'PageDown' });
    expect(onChange).toHaveBeenCalledWith('REVIEWERS', 82);
  });

  it('toggles the gate by Space, Enter, click and the arrow keys', () => {
    const off = chip('TESTGATE', 0);
    fireEvent.keyDown(off.el, { key: ' ' });
    fireEvent.keyDown(off.el, { key: 'Enter' });
    fireEvent.click(off.el);
    fireEvent.keyDown(off.el, { key: 'ArrowRight' });
    expect(off.onChange.mock.calls).toEqual([['TESTGATE', 1], ['TESTGATE', 1], ['TESTGATE', 1], ['TESTGATE', 1]]);
    cleanup();
    const on = chip('TESTGATE', 1);
    fireEvent.keyDown(on.el, { key: ' ' });
    fireEvent.keyDown(on.el, { key: 'ArrowLeft' });
    expect(on.onChange.mock.calls).toEqual([['TESTGATE', 0], ['TESTGATE', 0]]);
  });
});

describe('ScrubChip pointer (criterion 4.4)', () => {
  it('turns a drag of 40 px into five steps', () => {
    const { el, onChange } = chip('AGSHR', 0.1);
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 140 });
    fireEvent.pointerUp(el, { pointerId: 1, clientX: 140 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('AGSHR', 0.35);
  });

  it('follows the pointer step by step and back, in whole steps', () => {
    const { el, onChange } = chip('AGSHR', 0.1);
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 100 });
    for (const x of [104, 108, 116, 124, 108, 92]) fireEvent.pointerMove(el, { pointerId: 1, clientX: x });
    expect(onChange.mock.calls.map((call) => call[1])).toEqual([0.15, 0.2, 0.25, 0.15, 0.05]);
  });

  it('clamps at the end of the range and ignores pointer moves after release', () => {
    const { el, onChange } = chip('AGSHR', 0.9);
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 0 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 400 });
    fireEvent.pointerUp(el, { pointerId: 1 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 800 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('AGSHR', 1);
  });

  it('drags REVIEWERS in whole people', () => {
    const { el, onChange } = chip('REVIEWERS', 10);
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 0 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 20 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('REVIEWERS', 12);
  });
});

describe('ScrubChip typing (criterion 4.4)', () => {
  it('opens on Enter, commits a valid value on Enter and returns focus to the chip', () => {
    const { el, onChange } = chip('AGSHR', 0.1);
    fireEvent.keyDown(el, { key: 'Enter' });
    const input = screen.getByRole('textbox');
    expect(screen.queryByRole('spinbutton')).toBeNull();
    fireEvent.change(input, { target: { value: '0.4' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('AGSHR', 0.4);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('spinbutton'));
  });

  it('opens on a double click', () => {
    const { el } = chip('AGSHR', 0.1);
    fireEvent.doubleClick(el);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('0.1');
  });

  it('shows a message for a value outside the range and leaves the value as it was', () => {
    const { el, onChange } = chip('AGSHR', 0.1);
    fireEvent.keyDown(el, { key: 'Enter' });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toMatch(/between 0 and 1/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('spinbutton').textContent).toBe('0.1');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows a message for text that is not a number', () => {
    const { el, onChange } = chip('REVIEWERS', 10);
    fireEvent.keyDown(el, { key: 'Enter' });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'many' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('cancels on Escape and on blur, and is the only text input', () => {
    const { el, onChange } = chip('AGSHR', 0.1);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    fireEvent.keyDown(el, { key: 'Enter' });
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '0.9' } });
    fireEvent.blur(screen.getByRole('textbox'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not open a text box for the gate', () => {
    const { el } = chip('TESTGATE', 0);
    fireEvent.doubleClick(el);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});