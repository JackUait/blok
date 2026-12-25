import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { setHolder } from '../../../packages/react/src/holder-map';

import { BlokContent } from '../../../packages/react/src/BlokContent';

describe('BlokContent', () => {
  let mockEditor: Record<string, unknown>;
  let mockHolder: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    mockEditor = {};
    mockHolder = document.createElement('div');
    mockHolder.textContent = 'editor-content';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render an empty div when editor is null', () => {
    render(<BlokContent editor={null} data-testid="content" />);

    const div = screen.getByTestId('content');

    expect(div).toBeInstanceOf(HTMLDivElement);
    expect(div).toBeEmptyDOMElement();
  });

  it('should pass className to the container div', () => {
    render(<BlokContent editor={null} className="my-class" data-testid="content" />);

    const div = screen.getByTestId('content');

    expect(div.className).toBe('my-class');
  });

  it('should pass style to the container div', () => {
    render(<BlokContent editor={null} style={{ minHeight: '200px' }} data-testid="content" />);

    const div = screen.getByTestId('content');

    expect(div.style.minHeight).toBe('200px');
  });

  it('should adopt the editor holder into the container when editor is provided', () => {
    setHolder(mockEditor, mockHolder);

    render(
      <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
    );

    const div = screen.getByTestId('content');

    expect(div.contains(mockHolder)).toBe(true);
    expect(div.textContent).toBe('editor-content');
  });

  it('should remove the holder from container on unmount', () => {
    setHolder(mockEditor, mockHolder);

    const { unmount } = render(
      <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
    );

    // Holder is in the container — verify via its text content being present
    expect(screen.getByText('editor-content')).toBeInTheDocument();

    unmount();

    // After unmount, holder should be removed (detached from DOM).
    // Direct node access is necessary here: after unmount there is no rendered tree
    // to query, and we need to verify the cleanup effect detached this specific DOM node.
    // eslint-disable-next-line testing-library/no-node-access
    expect(mockHolder.parentElement).toBeNull();
  });

  it('should swap holders when editor prop changes to a different instance', () => {
    setHolder(mockEditor, mockHolder);

    const { rerender } = render(
      <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
    );

    const div = screen.getByTestId('content');

    expect(div.contains(mockHolder)).toBe(true);

    const mockEditorB: Record<string, unknown> = {};
    const mockHolderB = document.createElement('div');

    mockHolderB.textContent = 'editor-b-content';
    setHolder(mockEditorB, mockHolderB);

    rerender(
      <BlokContent editor={mockEditorB as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
    );

    // Old holder should be removed from container
    // eslint-disable-next-line testing-library/no-node-access
    expect(mockHolder.parentElement).toBeNull();
    expect(div.contains(mockHolder)).toBe(false);

    // New holder should be adopted
    expect(div.contains(mockHolderB)).toBe(true);
    expect(div.textContent).toBe('editor-b-content');
  });

  it('should call a function ref with the container HTMLDivElement (A1)', () => {
    const callbackRef = vi.fn<(node: HTMLDivElement | null) => void>();

    render(<BlokContent editor={null} ref={callbackRef} data-testid="content" />);

    expect(callbackRef).toHaveBeenCalledTimes(1);
    const receivedNode = callbackRef.mock.calls[0][0];
    expect(receivedNode).toBeInstanceOf(HTMLDivElement);
    expect(receivedNode).toBe(screen.getByTestId('content'));
  });

  it('should assign the container HTMLDivElement to an object ref (A2)', () => {
    const objectRef = React.createRef<HTMLDivElement>();

    render(<BlokContent editor={null} ref={objectRef} data-testid="content" />);

    expect(objectRef.current).toBeInstanceOf(HTMLDivElement);
    expect(objectRef.current).toBe(screen.getByTestId('content'));
  });

  it('should render an empty container without throwing when editor has no registered holder (C1)', () => {
    const editorWithoutHolder: Record<string, unknown> = {};

    expect(() => {
      render(
        <BlokContent
          editor={editorWithoutHolder as unknown as Parameters<typeof BlokContent>[0]['editor']}
          data-testid="content"
        />
      );
    }).not.toThrow();

    const div = screen.getByTestId('content');

    expect(div).toBeInstanceOf(HTMLDivElement);
    expect(div).toBeEmptyDOMElement();
  });

  describe('deferred hash scroll drain on holder connect', () => {
    const setHash = (hash: string): void => {
      Object.defineProperty(window, 'location', {
        value: { ...window.location, hash },
        writable: true,
        configurable: true,
      });
    };

    afterEach(() => {
      setHash('');
    });

    it('drains the URL-hash scroll via editor.blocks.scrollToBlock once the holder connects', () => {
      setHash('#blockXYZ');
      const scrollToBlock = vi.fn();

      (mockEditor as { blocks?: unknown }).blocks = { scrollToBlock };
      setHolder(mockEditor, mockHolder);

      render(
        <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
      );

      expect(scrollToBlock).toHaveBeenCalledWith('blockXYZ');
    });

    it('decodes a percent-encoded hash before draining', () => {
      setHash('#Hello%20World');
      const scrollToBlock = vi.fn();

      (mockEditor as { blocks?: unknown }).blocks = { scrollToBlock };
      setHolder(mockEditor, mockHolder);

      render(
        <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
      );

      expect(scrollToBlock).toHaveBeenCalledWith('Hello World');
    });

    it('does not scroll when there is no URL hash', () => {
      setHash('');
      const scrollToBlock = vi.fn();

      (mockEditor as { blocks?: unknown }).blocks = { scrollToBlock };
      setHolder(mockEditor, mockHolder);

      render(
        <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
      );

      expect(scrollToBlock).not.toHaveBeenCalled();
    });

    it('falls back to the raw hash when it is a malformed percent-sequence', () => {
      setHash('#abc%ZZdef');
      const scrollToBlock = vi.fn();

      (mockEditor as { blocks?: unknown }).blocks = { scrollToBlock };
      setHolder(mockEditor, mockHolder);

      expect(() =>
        render(
          <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
        )
      ).not.toThrow();

      expect(scrollToBlock).toHaveBeenCalledWith('abc%ZZdef');
    });
  });

  it('scrolls to the URL hash once per editor, not again when the content is shown again', () => {
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, hash: '#blockXYZ' });
    const scrollToBlock = vi.fn();
    const editor = { blocks: { scrollToBlock } } as unknown as Parameters<typeof BlokContent>[0]['editor'];

    if (editor === null) {
      throw new Error('no editor');
    }
    setHolder(editor, mockHolder);
    render(<BlokContent editor={editor} />).unmount();
    render(<BlokContent editor={editor} />);

    expect(scrollToBlock).toHaveBeenCalledTimes(1);
  });

  it('leaves the holder where another BlokContent has put it', () => {
    setHolder(mockEditor, mockHolder);
    const editor = mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor'];
    const first = render(<BlokContent editor={editor} />);

    render(<BlokContent editor={editor} data-testid="second" />);
    first.unmount();

    expect(screen.getByTestId('second')).toContainElement(mockHolder);
  });

  it('should remove the holder from the container when editor changes to null', () => {
    setHolder(mockEditor, mockHolder);

    const { rerender } = render(
      <BlokContent editor={mockEditor as unknown as Parameters<typeof BlokContent>[0]['editor']} data-testid="content" />
    );

    // Holder is in the container
    expect(screen.getByText('editor-content')).toBeInTheDocument();

    rerender(<BlokContent editor={null} data-testid="content" />);

    // After switching editor to null, the cleanup effect should have detached the holder
    // eslint-disable-next-line testing-library/no-node-access
    expect(mockHolder.parentElement).toBeNull();
  });
});
