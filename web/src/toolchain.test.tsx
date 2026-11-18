// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import modelText from '../../engine/models/delivery.dyn?raw';
import { EngineProbe } from './toolchain/EngineProbe.tsx';

describe('browser toolchain', () => {
  it('runs the engine and prints a plot in a component', () => {
    const { container } = render(<EngineProbe modelText={modelText} />);
    expect(container.querySelector('pre')?.textContent).toContain('LEADTM');
    expect(container.textContent).toContain('15 comparison rows.');
  });
});
