/**
 * @jest-environment jsdom
 */

/**
 * Tests for frontend/src/js/accessibility.js
 *
 * Validates:
 *   Req-12 AC-5 — aria-describedby linkage, aria-invalid on erroneous fields
 *   Req-12 AC-6 — screen reader announcements via aria-live regions
 *   Req-12 AC-7 — descriptive labels for custom controls, focus management
 */

const AccessibilityUtils = require('../src/js/accessibility.js');

// ---------------------------------------------------------------------------
// JSDOM setup helpers
// ---------------------------------------------------------------------------

/** Create a fresh <input> with the given id and append it to document.body. */
function makeInput(id) {
  const el = document.createElement('input');
  el.id = id;
  document.body.appendChild(el);
  return el;
}

/** Create a live region div with the given id. */
function makeLiveRegion(id, role = 'status', live = 'polite') {
  const el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', role);
  el.setAttribute('aria-live', live);
  el.className = 'sr-only';
  document.body.appendChild(el);
  return el;
}

/** Create a <p> error element. */
function makeErrorEl(id) {
  const el = document.createElement('p');
  el.id = id;
  el.className = 'error-text';
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  // Reset DOM between tests
  document.body.innerHTML = '';
  // Clear any timers that may be pending from announceToScreenReader
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

// ---------------------------------------------------------------------------
// announceToScreenReader
// ---------------------------------------------------------------------------

describe('announceToScreenReader', () => {
  test('writes message to polite live region when polite=true', () => {
    const region = makeLiveRegion('status-announcer', 'status', 'polite');

    AccessibilityUtils.announceToScreenReader('Loaded', true);
    jest.runAllTimers();

    expect(region.textContent).toBe('Loaded');
  });

  test('writes message to assertive live region when polite=false', () => {
    const region = makeLiveRegion('error-announcer', 'alert', 'assertive');

    AccessibilityUtils.announceToScreenReader('Error occurred', false);
    jest.runAllTimers();

    expect(region.textContent).toBe('Error occurred');
  });

  test('accepts legacy string "polite"', () => {
    const region = makeLiveRegion('status-announcer', 'status', 'polite');

    AccessibilityUtils.announceToScreenReader('Status update', 'polite');
    jest.runAllTimers();

    expect(region.textContent).toBe('Status update');
  });

  test('accepts legacy string "assertive"', () => {
    const region = makeLiveRegion('error-announcer', 'alert', 'assertive');

    AccessibilityUtils.announceToScreenReader('Urgent error', 'assertive');
    jest.runAllTimers();

    expect(region.textContent).toBe('Urgent error');
  });

  test('creates fallback live region when neither named region exists', () => {
    // No live regions in DOM
    AccessibilityUtils.announceToScreenReader('Fallback message', true);
    jest.runAllTimers();

    const fallback = document.getElementById('sr-live-region');
    expect(fallback).not.toBeNull();
    expect(fallback.textContent).toBe('Fallback message');
  });

  test('clears then re-sets message to trigger re-announcement', () => {
    const region = makeLiveRegion('status-announcer', 'status', 'polite');
    region.textContent = 'old message';

    AccessibilityUtils.announceToScreenReader('new message', true);

    // Before timer fires, region should be empty (clear step)
    expect(region.textContent).toBe('');

    jest.runAllTimers();

    expect(region.textContent).toBe('new message');
  });
});

// ---------------------------------------------------------------------------
// linkErrorToField
// ---------------------------------------------------------------------------

describe('linkErrorToField', () => {
  test('adds errorId to aria-describedby on the field', () => {
    const field = makeInput('email-field');
    makeErrorEl('error-email-field');

    AccessibilityUtils.linkErrorToField('email-field', 'error-email-field');

    expect(field.getAttribute('aria-describedby')).toContain('error-email-field');
  });

  test('appends to existing aria-describedby without duplicating', () => {
    const field = makeInput('name-field');
    field.setAttribute('aria-describedby', 'name-hint');
    makeErrorEl('error-name-field');

    AccessibilityUtils.linkErrorToField('name-field', 'error-name-field');

    const describedBy = field.getAttribute('aria-describedby');
    expect(describedBy).toContain('name-hint');
    expect(describedBy).toContain('error-name-field');
    // Should not duplicate
    expect(describedBy.split('error-name-field').length).toBe(2);
  });

  test('calling twice does not duplicate the errorId', () => {
    const field = makeInput('dup-field');
    makeErrorEl('error-dup-field');

    AccessibilityUtils.linkErrorToField('dup-field', 'error-dup-field');
    AccessibilityUtils.linkErrorToField('dup-field', 'error-dup-field');

    const tokens = field.getAttribute('aria-describedby').split(/\s+/);
    expect(tokens.filter((t) => t === 'error-dup-field').length).toBe(1);
  });

  test('does nothing when field does not exist', () => {
    makeErrorEl('error-ghost');
    // Should not throw
    expect(() =>
      AccessibilityUtils.linkErrorToField('nonexistent-field', 'error-ghost')
    ).not.toThrow();
  });

  test('does nothing when error element does not exist', () => {
    makeInput('orphan-field');
    // Should not throw
    expect(() =>
      AccessibilityUtils.linkErrorToField('orphan-field', 'nonexistent-error')
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// markFieldInvalid
// ---------------------------------------------------------------------------

describe('markFieldInvalid', () => {
  test('sets aria-invalid="true" and adds "invalid" class when isInvalid=true', () => {
    const field = makeInput('price-field');

    AccessibilityUtils.markFieldInvalid('price-field', true);

    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.classList.contains('invalid')).toBe(true);
  });

  test('sets aria-invalid="false" and removes "invalid" class when isInvalid=false', () => {
    const field = makeInput('discount-field');
    field.setAttribute('aria-invalid', 'true');
    field.classList.add('invalid');

    AccessibilityUtils.markFieldInvalid('discount-field', false);

    expect(field.getAttribute('aria-invalid')).toBe('false');
    expect(field.classList.contains('invalid')).toBe(false);
  });

  test('defaults isInvalid to true when parameter is omitted', () => {
    const field = makeInput('default-field');

    AccessibilityUtils.markFieldInvalid('default-field');

    expect(field.getAttribute('aria-invalid')).toBe('true');
  });

  test('does nothing when field does not exist', () => {
    expect(() => AccessibilityUtils.markFieldInvalid('no-such-field', true)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// createAriaLabel
// ---------------------------------------------------------------------------

describe('createAriaLabel', () => {
  test('sets aria-label on element', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    AccessibilityUtils.createAriaLabel(btn, 'Close dialog');

    expect(btn.getAttribute('aria-label')).toBe('Close dialog');
  });

  test('does not overwrite an existing aria-label (non-destructive)', () => {
    const btn = document.createElement('button');
    btn.setAttribute('aria-label', 'Original label');
    document.body.appendChild(btn);

    AccessibilityUtils.createAriaLabel(btn, 'New label');

    expect(btn.getAttribute('aria-label')).toBe('Original label');
  });

  test('assigns an id when element has none', () => {
    const span = document.createElement('span');
    expect(span.id).toBe('');
    document.body.appendChild(span);

    AccessibilityUtils.createAriaLabel(span, 'Custom control');

    expect(span.id).not.toBe('');
  });

  test('preserves existing id', () => {
    const el = document.createElement('div');
    el.id = 'my-custom-id';
    document.body.appendChild(el);

    AccessibilityUtils.createAriaLabel(el, 'My label');

    expect(el.id).toBe('my-custom-id');
  });

  test('does nothing when element is null', () => {
    expect(() => AccessibilityUtils.createAriaLabel(null, 'label')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// setFocusManagement
// ---------------------------------------------------------------------------

describe('setFocusManagement', () => {
  test('focuses the element passed as initialFocus (Element)', () => {
    const container = document.createElement('div');
    const btn = document.createElement('button');
    btn.textContent = 'Submit';
    container.appendChild(btn);
    document.body.appendChild(container);

    // jsdom requires tabindex for non-interactive elements, button is fine
    const focusSpy = jest.spyOn(btn, 'focus');

    AccessibilityUtils.setFocusManagement(container, btn);

    expect(focusSpy).toHaveBeenCalled();
  });

  test('resolves a CSS selector string to an element and focuses it', () => {
    const container = document.createElement('div');
    const input = document.createElement('input');
    input.id = 'target-input';
    container.appendChild(input);
    document.body.appendChild(container);

    const focusSpy = jest.spyOn(input, 'focus');

    AccessibilityUtils.setFocusManagement(container, '#target-input');

    expect(focusSpy).toHaveBeenCalled();
  });

  test('falls back to first interactive element when initialFocus is null', () => {
    const container = document.createElement('div');
    const input = document.createElement('input');
    input.type = 'text';
    container.appendChild(input);
    document.body.appendChild(container);

    const focusSpy = jest.spyOn(input, 'focus');

    AccessibilityUtils.setFocusManagement(container, null);

    expect(focusSpy).toHaveBeenCalled();
  });

  test('focuses container itself when no interactive descendants exist', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const focusSpy = jest.spyOn(container, 'focus');

    AccessibilityUtils.setFocusManagement(container, null);

    expect(focusSpy).toHaveBeenCalled();
  });

  test('does nothing when container is null', () => {
    expect(() => AccessibilityUtils.setFocusManagement(null, null)).not.toThrow();
  });

  test('adds tabindex="-1" to non-interactive element before focusing it', () => {
    const container = document.createElement('div');
    const heading = document.createElement('h2');
    heading.textContent = 'Results';
    container.appendChild(heading);
    document.body.appendChild(container);

    AccessibilityUtils.setFocusManagement(container, heading);

    expect(heading.getAttribute('tabindex')).toBe('-1');
  });
});
