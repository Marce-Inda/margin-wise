/**
 * MarginWise Main Application
 * Orchestrates API calls, UI rendering, and event handling
 */

class MarginWiseApp {
  constructor() {
    this.apiClient = new APIClient();
    this.uiController = new UIController();
    this.currentProduct = null;
    this.currentResult = null;
    this.products = [];
    this.isLoading = false;
  }

  /**
   * Initialize the application
   */
  async init() {
    console.log('Initializing MarginWise...');

    // Set up accessibility
    if (AccessibilityUtils) {
      AccessibilityUtils.initializeSkipLink();
    }

    // Load products
    await this.loadProducts();

    // Set up event listeners
    this.setupEventListeners();

    // Check API health
    const isApiHealthy = await this.apiClient.checkHealth();
    if (!isApiHealthy) {
      console.warn('API is not reachable, using fallback data');
    }

    console.log('MarginWise initialized');
  }

  /**
   * Load products from API or fallback data
   */
  async loadProducts() {
    try {
      this.uiController.showLoading('Cargando productos...');

      let response;
      try {
        response = await this.apiClient.listProducts();
      } catch (error) {
        console.warn('Failed to load products from API, using fallback data', error);
        response = await this.loadFallbackProducts();
      }

      this.products = response.products || response;

      if (this.products.length === 0) {
        throw new Error('No products available');
      }

      this.uiController.renderProductSelector(this.products);
      this.uiController.clearResults('results-container');

      AccessibilityUtils.announceToScreenReader(
        `${this.products.length} productos cargados`,
        'polite'
      );
    } catch (error) {
      console.error('Error loading products:', error);
      this.uiController.showError(
        'Error al cargar productos. Por favor, intenta nuevamente.',
        null,
        'product-selector'
      );
    }
  }

  /**
   * Load fallback product data
   */
  async loadFallbackProducts() {
    try {
      const response = await fetch('data/products.json');
      return await response.json();
    } catch (error) {
      console.error('Error loading fallback products:', error);
      return { products: [] };
    }
  }

  /**
   * Set up event listeners
   */
  setupEventListeners() {
    // Product selection
    document.addEventListener('change', (e) => {
      if (e.target.name === 'product') {
        this.handleProductSelect(e.target.value);
      }
      if (e.target.name === 'scenario-type') {
        this.handleScenarioTypeChange(e.target.value);
      }
    });

    // Query form submission
    const queryForm = document.getElementById('query-form');
    if (queryForm) {
      queryForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleScenarioQuery();
      });
    }

    // Fallback form submission
    const fallbackForm = document.getElementById('form-fallback');
    if (fallbackForm) {
      fallbackForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleFormBasedScenario();
      });
    }
  }

  /**
   * Handle product selection
   */
  handleProductSelect(productId) {
    this.currentProduct = this.products.find((p) => p.productId === productId);

    if (!this.currentProduct) {
      console.error('Product not found:', productId);
      return;
    }

    console.log('Selected product:', this.currentProduct);

    // Show scenario section
    const scenarioSection = document.getElementById('scenario-section');
    if (scenarioSection) {
      scenarioSection.classList.remove('hidden');
    }

    // Clear previous results
    this.uiController.clearResults('results-container');

    AccessibilityUtils.announceToScreenReader(
      `${this.currentProduct.name} seleccionado`,
      'polite'
    );
  }

  /**
   * Handle scenario type change in fallback form
   */
  handleScenarioTypeChange(type) {
    const discountFields = document.getElementById('fallback-discount-fields');
    const marginFields = document.getElementById('fallback-target-margin-fields');

    if (discountFields) {
      discountFields.classList.toggle('hidden', type !== 'discount');
    }
    if (marginFields) {
      marginFields.classList.toggle('hidden', type !== 'target-margin');
    }
  }

  /**
   * Handle natural language scenario query
   */
  async handleScenarioQuery() {
    if (!this.currentProduct) {
      this.uiController.showError('Por favor, selecciona un producto primero');
      return;
    }

    const queryInput = document.getElementById('query-input');
    const query = queryInput.value.trim();

    if (!query) {
      this.uiController.showError('Por favor, describe tu escenario');
      return;
    }

    this.isLoading = true;
    this.uiController.showLoading('Interpretando tu pregunta...');

    try {
      // Interpret query
      const interpretation = await this.apiClient.interpretQuery(query, {
        productId: this.currentProduct.productId,
      });

      if (interpretation.clarificationNeeded) {
        this.uiController.showError(
          `¿Podrías aclarar? ${interpretation.clarificationPrompts.join(' ')}`,
          null,
          'results-container'
        );
        this.showFormFallback();
        return;
      }

      // Calculate scenario based on interpretation
      const result = await this.calculateScenario(interpretation.intent, interpretation.parameters);

      // Get explanation
      let explanation = '';
      try {
        const explanationResponse = await this.apiClient.explainResult(result);
        explanation = explanationResponse.explanation || '';
      } catch (error) {
        console.warn('Failed to get explanation:', error);
      }

      // Display results
      this.showScenarioResults(result, explanation);
      this.isLoading = false;
    } catch (error) {
      console.error('Error processing query:', error);

      if (error.status === 503) {
        this.uiController.showError(
          'El servicio de interpretación no está disponible. Usa el formulario manual.',
          null,
          'results-container'
        );
        this.showFormFallback();
      } else {
        this.uiController.showError(
          `Error: ${error.message || 'No se pudo procesar tu pregunta'}`,
          null,
          'results-container'
        );
      }
      this.isLoading = false;
    }
  }

  /**
   * Handle form-based scenario (fallback)
   */
  async handleFormBasedScenario() {
    if (!this.currentProduct) {
      this.uiController.showError('Por favor, selecciona un producto primero');
      return;
    }

    const scenarioType = document.querySelector('input[name="scenario-type"]:checked').value;
    const resultsContainer = document.getElementById('results-container');

    this.isLoading = true;
    this.uiController.showLoading('Calculando...');

    try {
      let result;

      switch (scenarioType) {
        case 'discount':
          const discountPercent = parseFloat(
            document.getElementById('discount-percent').value
          );
          if (isNaN(discountPercent) || discountPercent < 0 || discountPercent > 100) {
            throw new Error('El descuento debe estar entre 0 y 100%');
          }
          result = await this.apiClient.simulateDiscount(
            this.currentProduct.productId,
            discountPercent
          );
          break;

        case '2x1':
          result = await this.apiClient.simulate2x1(this.currentProduct.productId);
          break;

        case 'target-margin':
          const targetMargin = parseFloat(
            document.getElementById('target-margin').value
          );
          if (isNaN(targetMargin) || targetMargin < 0 || targetMargin > 99.9) {
            throw new Error('El margen debe estar entre 0 y 99.9%');
          }
          result = await this.apiClient.calculateTargetPrice(
            this.currentProduct.productId,
            targetMargin
          );
          break;

        default:
          throw new Error('Tipo de escenario no válido');
      }

      this.showScenarioResults(result);
      this.isLoading = false;
    } catch (error) {
      console.error('Error calculating scenario:', error);
      this.uiController.showError(
        `Error: ${error.message || 'No se pudo calcular el escenario'}`,
        null,
        'results-container'
      );
      this.isLoading = false;
    }
  }

  /**
   * Calculate scenario based on intent
   */
  async calculateScenario(intent, parameters) {
    switch (intent) {
      case 'simulate_discount':
        return await this.apiClient.simulateDiscount(
          parameters.productId || this.currentProduct.productId,
          parameters.discountPercent || 0
        );

      case 'simulate_promotion':
        if (parameters.promotionType === '2x1') {
          return await this.apiClient.simulate2x1(
            parameters.productId || this.currentProduct.productId
          );
        } else if (parameters.promotionType === 'combo') {
          return await this.apiClient.simulateCombo(parameters.productIds || []);
        }
        break;

      case 'simulate_target_margin':
        return await this.apiClient.calculateTargetPrice(
          parameters.productId || this.currentProduct.productId,
          parameters.targetMarginPercent || 40
        );

      default:
        throw new Error(`Unknown intent: ${intent}`);
    }
  }

  /**
   * Show scenario results
   */
  showScenarioResults(result, explanation = '') {
    if (!result) {
      this.uiController.showError('Resultado inválido');
      return;
    }

    // Show results section
    const resultsSection = document.getElementById('results-section');
    if (resultsSection) {
      resultsSection.classList.remove('hidden');
    }

    // Clear error messages
    const errorDiv = document.getElementById('error-message');
    if (errorDiv) {
      errorDiv.innerHTML = '';
    }

    // Build results display
    const container = document.getElementById('results-container');
    container.innerHTML = '';

    // Classification badge
    if (result.classification) {
      const badgeDiv = document.createElement('div');
      badgeDiv.id = 'classification-badge-container';
      this.uiController.renderClassificationBadge(result.classification, 'classification-badge-container');
      container.appendChild(badgeDiv);
    }

    // Comparison table
    const tableDiv = document.createElement('div');
    tableDiv.className = 'comparison-table-container';
    this.uiController.renderComparisonTable(result, 'comparison-table-container');
    container.appendChild(tableDiv);

    // Explanation
    if (explanation) {
      const explDiv = document.createElement('div');
      explDiv.className = 'explanation-container';
      this.uiController.renderExplanation(explanation, 'explanation-container');
      container.appendChild(explDiv);
    }

    // Store result for later use
    this.currentResult = result;

    // Focus on results for screen readers
    this.uiController.focusResults('results-container');

    // Announce success
    AccessibilityUtils.announceToScreenReader('Escenario calculado exitosamente', 'assertive');
  }

  /**
   * Show fallback form
   */
  showFormFallback() {
    const fallbackForm = document.getElementById('form-fallback');
    if (fallbackForm) {
      fallbackForm.classList.remove('hidden');
    }
  }

  /**
   * Hide fallback form
   */
  hideFormFallback() {
    const fallbackForm = document.getElementById('form-fallback');
    if (fallbackForm) {
      fallbackForm.classList.add('hidden');
    }
  }
}

// Initialize app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    const app = new MarginWiseApp();
    app.init();
    // Make app globally available for debugging
    window.marginwiseApp = app;
  });
} else {
  const app = new MarginWiseApp();
  app.init();
  window.marginwiseApp = app;
}
