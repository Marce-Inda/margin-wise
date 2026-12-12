/**
 * MarginWise Accessibility Utilities
 * Screen reader support, keyboard navigation, and WCAG compliance helpers
 */

const AccessibilityUtils = {
  /**
   * Announce message to screen readers via aria-live region
   * @param {string} message - Message to announce
   * @param {string} polarity - 'polite' or 'assertive' (default: 'polite')
   */
  announceToScreenReader(message, polarity = 'polite') {
    let region = document.getElementById('sr-live-region');

    if (!region) {
      region = document.createElement('div');
      region.id = 'sr-live-region';
      region.className = 'sr-only';
      region.setAttribute('aria-atomic', 'true');
      region.setAttribute('role', 'status');
      document.body.appendChild(region);
    }

    region.setAttribute('aria-live', polarity);
    region.textContent = message;
  },

  /**
   * Link error message to form field via aria-describedby
   * @param {string} fieldId - ID of form field
   * @param {string} errorId - ID of error message element
   */
  linkErrorToField(fieldId, errorId) {
    const field = document.getElementById(fieldId);
    const errorElement = document.getElementById(errorId);

    if (field && errorElement) {
      field.setAttribute('aria-describedby', errorId);
      field.setAttribute('aria-invalid', 'true');

      if (!field.classList.contains('invalid')) {
        field.classList.add('invalid');
      }
    }
  },

  /**
   * Mark field as invalid or valid
   * @param {string} fieldId - ID of form field
   * @param {boolean} isInvalid - True to mark invalid, false to clear
   */
  markFieldInvalid(fieldId, isInvalid = true) {
    const field = document.getElementById(fieldId);

    if (field) {
      if (isInvalid) {
        field.setAttribute('aria-invalid', 'true');
        field.classList.add('invalid');
      } else {
        field.setAttribute('aria-invalid', 'false');
        field.classList.remove('invalid');
      }
    }
  },

  /**
   * Create accessible label for custom control
   * @param {HTMLElement} element - Element to label
   * @param {string} label - Label text
   */
  createAriaLabel(element, label) {
    if (!element) return;

    // Try to find or create associated label
    const id = element.id || `control-${Math.random().toString(36).substr(2, 9)}`;
    element.id = id;

    // Add aria-label if no visible label
    if (!element.getAttribute('aria-label')) {
      element.setAttribute('aria-label', label);
    }
  },

  /**
   * Set focus management for container
   * @param {HTMLElement} container - Container element
   * @param {HTMLElement} initialFocus - Element to focus first
   */
  setFocusManagement(container, initialFocus = null) {
    if (!container) return;

    // Make container focusable for accessibility
    if (!container.hasAttribute('tabindex')) {
      container.setAttribute('tabindex', '-1');
    }

    // Focus initial element if provided
    if (initialFocus) {
      initialFocus.focus();
    } else {
      // Focus on first interactive element
      const interactive = container.querySelector(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (interactive) {
        interactive.focus();
      }
    }
  },

  /**
   * Create accessible tab group
   * @param {HTMLElement} tabList - Container for tab buttons
   * @param {HTMLElement} panels - Container for tab panels
   */
  initializeTabGroup(tabList, panels) {
    if (!tabList || !panels) return;

    const tabs = tabList.querySelectorAll('[role="tab"]');
    const panelElements = panels.querySelectorAll('[role="tabpanel"]');

    tabs.forEach((tab, index) => {
      // Set initial aria attributes
      tab.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
      tab.setAttribute('aria-controls', tab.getAttribute('aria-controls') || `panel-${index}`);

      // Add click handler
      tab.addEventListener('click', () => {
        this._selectTab(tab, tabs, panelElements);
      });

      // Add keyboard navigation
      tab.addEventListener('keydown', (e) => {
        this._handleTabKeyboard(e, tabs, index);
      });
    });

    // Show first panel
    if (panelElements[0]) {
      panelElements[0].setAttribute('aria-hidden', 'false');
    }
  },

  /**
   * Handle keyboard navigation in tab group
   * @private
   */
  _handleTabKeyboard(event, tabs, currentIndex) {
    let newIndex = currentIndex;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      newIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      newIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      event.preventDefault();
      newIndex = 0;
    } else if (event.key === 'End') {
      event.preventDefault();
      newIndex = tabs.length - 1;
    } else {
      return;
    }

    tabs[newIndex].focus();
    tabs[newIndex].click();
  },

  /**
   * Select tab and show associated panel
   * @private
   */
  _selectTab(selectedTab, allTabs, allPanels) {
    // Update tab selection
    allTabs.forEach((tab) => {
      tab.setAttribute('aria-selected', 'false');
    });
    selectedTab.setAttribute('aria-selected', 'true');

    // Update panel visibility
    const controlledPanel = selectedTab.getAttribute('aria-controls');
    allPanels.forEach((panel) => {
      const isHidden = panel.id !== controlledPanel;
      panel.setAttribute('aria-hidden', isHidden.toString());
      panel.classList.toggle('hidden', isHidden);
    });
  },

  /**
   * Make element keyboard accessible
   * @param {HTMLElement} element - Element to make accessible
   * @param {Function} onActivate - Callback when activated (Enter or Space)
   */
  makeKeyboardAccessible(element, onActivate) {
    if (!element) return;

    // Ensure element is focusable
    if (!element.hasAttribute('tabindex')) {
      element.setAttribute('tabindex', '0');
    }

    // Handle keyboard events
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (typeof onActivate === 'function') {
          onActivate(event);
        }
      }
    });
  },

  /**
   * Check color contrast ratio (simplified)
   * @param {string} foreground - Foreground color (hex or rgb)
   * @param {string} background - Background color (hex or rgb)
   * @returns {number} Contrast ratio (1-21)
   */
  checkContrast(foreground, background) {
    const fg = this._parseColor(foreground);
    const bg = this._parseColor(background);

    const fgLuminance = this._calculateLuminance(fg.r, fg.g, fg.b);
    const bgLuminance = this._calculateLuminance(bg.r, bg.g, bg.b);

    const lighter = Math.max(fgLuminance, bgLuminance);
    const darker = Math.min(fgLuminance, bgLuminance);

    return (lighter + 0.05) / (darker + 0.05);
  },

  /**
   * Parse color string to RGB
   * @private
   */
  _parseColor(color) {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const imageData = ctx.getImageData(0, 0, 1, 1);
    const data = imageData.data;
    return {
      r: data[0],
      g: data[1],
      b: data[2],
    };
  },

  /**
   * Calculate relative luminance
   * @private
   */
  _calculateLuminance(r, g, b) {
    const luminance = (value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };

    return 0.2126 * luminance(r) + 0.7152 * luminance(g) + 0.0722 * luminance(b);
  },

  /**
   * Initialize skip link functionality
   */
  initializeSkipLink() {
    const skipLink = document.querySelector('.skip-link');
    if (!skipLink) return;

    skipLink.addEventListener('click', (e) => {
      e.preventDefault();
      const target = document.querySelector(skipLink.getAttribute('href'));
      if (target) {
        target.setAttribute('tabindex', '-1');
        target.focus();
        target.addEventListener('blur', () => {
          target.removeAttribute('tabindex');
        });
      }
    });
  },

  /**
   * Setup form validation accessibility
   * @param {HTMLFormElement} form - Form element
   */
  setupFormValidation(form) {
    if (!form) return;

    form.addEventListener('submit', (e) => {
      const invalidFields = form.querySelectorAll('[aria-invalid="true"]');
      if (invalidFields.length > 0) {
        e.preventDefault();
        const firstInvalid = invalidFields[0];
        firstInvalid.focus();
        this.announceToScreenReader(
          `Formulario tiene ${invalidFields.length} error(es). Por favor corrija.`,
          'assertive'
        );
      }
    });

    // Add validation feedback on change
    const inputs = form.querySelectorAll('input, select, textarea');
    inputs.forEach((input) => {
      input.addEventListener('blur', () => {
        if (!input.checkValidity()) {
          this.markFieldInvalid(input.id, true);
        } else {
          this.markFieldInvalid(input.id, false);
        }
      });
    });
  },

  /**
   * Log accessibility issues to console
   * @param {string} message - Issue description
   * @param {string} level - 'error', 'warning', or 'info'
   */
  logAccessibilityIssue(message, level = 'warning') {
    const prefix = `[A11y ${level.toUpperCase()}]`;
    if (level === 'error') {
      console.error(prefix, message);
    } else if (level === 'warning') {
      console.warn(prefix, message);
    } else {
      console.log(prefix, message);
    }
  },
};

// Export for use in modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AccessibilityUtils;
}
