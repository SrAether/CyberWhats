/*
 * ╔════════════════════════════════════════════════════════════════════╗
 * ║  CyberWhats — Content Script v8 (Matrix Edition)                     ║
 * ║  Author: Aether - https://github.com/SrAether/                       ║
 * ╚════════════════════════════════════════════════════════════════════╝
 *
 * NOTAS DE ARQUITECTURA:
 * ─────────────────────
 * 1. Aplica variables CSS cyberpunk directamente al <html> y <body>.
 * 2. Inyecta 'cyberpunk.css' via <link> tag (web_accessible_resources).
 * 3. Inyecta Google Fonts directamente desde JS (evita @import bloqueante).
 * 4. MutationObserver ROBUSTO: vigila childList+subtree para detectar
 *    cuando WhatsApp reconstruye su DOM (SPA navigation).
 * 5. Chequeo periódico (cada 5s) para reinyectar CSS/variables/sidebar
 *    si WhatsApp los "nukea".
 * 6. Sidebar toggle colapsable con persistencia en localStorage.
 *
 * CADENA DE PENSAMIENTO — ¿Por qué estos cambios?
 * ─────────────────────────────────────────────────
 * - El color base se unificó a #0b0e11 (antes #05050a en JS vs #0b0e11 en CSS,
 *   causando parches de diferente tono).
 * - @import en CSS inyectado puede fallar por CSP → se carga la fuente desde JS.
 * - El observer anterior solo vigilaba style del <html>, insuficiente para un SPA.
 * - Se añadió try/catch alrededor de chrome.runtime.getURL() por estabilidad.
 * - El intervalo periódico es un "safety net": si algo falla, se recupera en 5s.
 */

(function () {
  'use strict';
  console.log('⚡ CyberWhats: Content script loaded ⚡');

  /* ── Flags de control (evitar duplicados) ── */
  var _observerActive = false;
  var _intervalActive = false;

  const STORAGE_KEY = 'cyberwhats-sidebar-collapsed';
  const WIDTH_STORAGE_KEY = 'cyberwhats-sidebar-width';

  /* ══════════════════════════════════════════
     PALETA CYBERPUNK
     ══════════════════════════════════════════
     NOTA: Se unificó bgDeep a #0b0e11 para
     coincidir con cyberpunk.css y evitar
     parches de color inconsistentes.
     ══════════════════════════════════════════ */
  const C = {
    bgDeep:       '#0b0e11',    // ← Antes era #05050a, unificado con cyberpunk.css
    bgPanel:      '#0a0a0f',
    bgSurface:    '#101018',
    bgHover:      '#1a1a2e',
    bgActive:     '#252545',
    cyan:         '#00f0ff',
    magenta:      '#ff00a0',
    green:        '#00ff88',
    textPrimary:  '#e0e0ee',
    textSecondary:'#8888aa',
    textMuted:    '#b0b0cf',
    borderGlow:   'rgba(0, 240, 255, 0.3)',
    borderSubtle: 'rgba(0, 240, 255, 0.1)',
  };

  /* ══════════════════════════════════════════
     CSS VARIABLE OVERRIDES
     ══════════════════════════════════════════
     Se aplican directamente al <html> y <body>
     con !important para prevalecer sobre los
     estilos nativos de WhatsApp.
     ══════════════════════════════════════════ */
  const cssVarOverrides = {
    // Core backgrounds
    '--startup-background':           C.bgDeep,
    '--splashscreen-startup-background': C.bgDeep,
    '--app-background':               C.bgDeep,
    '--app-background-rgb':           '11, 14, 17',  // ← Actualizado para #0b0e11
    '--app-background-stripe':        C.bgPanel,
    '--background-default':           C.bgDeep,
    '--background-default-hover':     C.bgHover,
    '--background-default-active':    C.bgActive,

    // Panels
    '--panel-background':             C.bgDeep,
    '--panel-background-rgb':         '11, 14, 17',
    '--panel-background-colored':     C.bgPanel,
    '--panel-background-colored-deeper': C.bgDeep,
    '--panel-background-colored-rgb': '10, 10, 15',
    '--panel-background-selected':    C.bgActive,
    '--panel-header-background':      'rgba(16, 16, 24, 0.8)',
    '--panel-input-background':       C.bgHover,

    // Drawer (Settings/Profile)
    '--drawer-background':            C.bgPanel,
    '--drawer-background-deep':       C.bgDeep,
    '--drawer-section-background':    C.bgSurface,
    '--drawer-gallery-background':    C.bgDeep,
    '--drawer-header-title-background': C.bgSurface,

    // Search & Inputs
    '--search-container-background':  C.bgSurface,
    '--search-input-background':      C.bgHover,
    '--search-input-container-background': C.bgSurface,

    // Conversation
    '--conversation-panel-background':     C.bgDeep,
    '--conversation-panel-background-rgb': '11, 14, 17',
    '--conversation-compose-background':   C.bgSurface,
    '--compose-input-background':          C.bgHover,
    '--compose-input-border':              C.borderGlow,

    // Bubbles
    '--chat-background':              C.bgDeep,
    '--incoming-background':          C.bgSurface,
    '--incoming-background-rgb':      '16, 16, 24',
    '--incoming-background-deeper':   C.bgPanel,
    '--incoming-background-selected': C.bgHover,
    '--outgoing-background':          '#0d0d25',
    '--outgoing-background-rgb':      '13, 13, 37',
    '--outgoing-background-deeper':   '#0a0a20',
    '--outgoing-background-selected': '#1a1a35',

    // WDS (WhatsApp Design System)
    '--WDS-systems-bubble-surface-incoming': C.bgSurface,
    '--WDS-systems-bubble-surface-outgoing': '#0d0d25',
    '--WDS-lines-divider':           C.borderSubtle,

    // Text (Alto Contraste)
    '--primary':           C.textPrimary,
    '--primary-rgb':       '224, 224, 238',
    '--primary-strong':    '#ffffff',
    '--primary-strongest': '#ffffff',
    '--primary-title':     C.cyan,
    '--secondary':         C.textSecondary,
    '--secondary-rgb':     '136, 136, 170',
    '--secondary-stronger':'#aaaacc',
    '--tertiary':          C.textMuted,
    '--text-primary':      C.textPrimary,
    '--text-secondary':    C.textSecondary,
    '--title-rgb':         '0, 240, 255',
    '--message-primary':   C.textPrimary,
    '--media-primary':     C.textPrimary,
    '--media-secondary':   C.textSecondary,

    // Icons
    '--icon':              C.textSecondary,
    '--icon-lighter':      C.textMuted,
    '--icon-fixed':        C.textSecondary,
    '--icon-high-emphasis': C.cyan,
    '--panel-header-icon': C.textSecondary,

    // Accents
    '--button-primary':            C.cyan,
    '--button-primary-background': C.cyan,
    '--button-secondary':          C.textSecondary,
    '--button-round-background':   C.bgSurface,
    '--unread-marker-background':  C.magenta,
    '--unread-marker-text':        '#ffffff',
    '--ptt-blue':     C.cyan,
    '--tick':         C.textMuted,
    '--tick-ack':     C.cyan,
    '--blue-lighter': C.cyan,

    // Borders & UI
    '--border-default':  C.borderGlow,
    '--border-stronger': C.cyan,
    '--border-list':     C.borderSubtle,
    '--border-header':   C.borderGlow,
    '--border-panel':    C.borderGlow,
    '--dropdown-background':       C.bgSurface,
    '--dropdown-background-hover': C.bgHover,
    '--modal-background':          C.bgPanel,
    '--modal-backdrop':            'rgba(0, 0, 0, 0.85)',
    '--tooltip-background':        C.bgSurface,
    '--scrollbar':       C.cyan,
    '--scrollbar-hover': '#e0e0ee',
    '--input-background':  C.bgHover,
    '--input-placeholder': C.textMuted,
    '--link': C.cyan,
    '--highlight':     'rgba(0, 240, 255, 0.2)',
    '--focus-ring':    C.cyan,
    '--shadow':           'rgba(0, 0, 0, 0.5)',
    '--white':            C.textPrimary,
    '--black':            C.bgDeep,
    '--status-primary':   C.green,
    '--status-secondary': C.cyan,
  };

  /* ══════════════════════════════════════════
     FUNCIÓN: Aplicar variables CSS al DOM
     ══════════════════════════════════════════
     LÓGICA: Itera sobre todas las variables
     definidas y las aplica con setProperty +
     !important tanto al <html> como al <body>.
     También fuerza el background-color del body.
     ══════════════════════════════════════════ */
  function applyThemeVariables() {
    var root = document.documentElement;
    var body = document.body;
    for (var prop in cssVarOverrides) {
      root.style.setProperty(prop, cssVarOverrides[prop], 'important');
      if (body) body.style.setProperty(prop, cssVarOverrides[prop], 'important');
    }
    if (body) body.style.setProperty('background-color', C.bgDeep, 'important');
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: Inyectar Google Fonts desde JS
     ══════════════════════════════════════════
     LÓGICA: Se reemplazó el @import de
     cyberpunk.css porque puede fallar por
     CSP de WhatsApp. Al inyectar un <link>
     directamente, el navegador lo trata como
     recurso del content script, evitando el
     bloqueo.
     ══════════════════════════════════════════ */
  function injectGoogleFonts() {
    if (document.getElementById('cyberwhats-font-link')) return;

    try {
      var link = document.createElement('link');
      link.id = 'cyberwhats-font-link';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;600;700&display=swap';
      document.head.appendChild(link);
      console.log('⚡ CyberWhats: Google Fonts <link> inyectado ⚡');
    } catch (e) {
      console.warn('⚡ CyberWhats: No se pudo cargar Google Fonts:', e.message);
      // No es crítico — la fuente fallback (Segoe UI) se usará automáticamente
    }
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: Inyectar cyberpunk.css via <link>
     ══════════════════════════════════════════
     LÓGICA: Se envuelve chrome.runtime.getURL
     en try/catch porque puede no estar
     disponible si el service worker se reinicia
     ══════════════════════════════════════════ */
  function injectCyberpunkCSS() {
    if (document.getElementById('cyberwhats-css-link')) return;

    try {
      var link = document.createElement('link');
      link.id = 'cyberwhats-css-link';
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL('cyberpunk.css');
      document.head.appendChild(link);
      console.log('⚡ CyberWhats: CSS <link> inyectado ⚡');
    } catch (e) {
      console.warn('⚡ CyberWhats: Error al inyectar CSS:', e.message);
      // Fallback: el tema se aplicará parcialmente solo via variables CSS
    }
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: Verificar y reinyectar recursos
     ══════════════════════════════════════════
     LÓGICA: Esta función actúa como "safety
     net". WhatsApp como SPA puede destruir
     elementos del <head> o reconstruir #side.
     Este chequeo se ejecuta periódicamente
     para asegurar que todo siga inyectado.
     ══════════════════════════════════════════ */
  function ensureResourcesInjected() {
    // 1. Verificar que el <link> de cyberpunk.css existe
    if (!document.getElementById('cyberwhats-css-link')) {
      console.log('⚡ CyberWhats: Reinyectando CSS (fue eliminado del DOM) ⚡');
      injectCyberpunkCSS();
    }

    // 2. Verificar que el <link> de Google Fonts existe
    if (!document.getElementById('cyberwhats-font-link')) {
      console.log('⚡ CyberWhats: Reinyectando Google Fonts ⚡');
      injectGoogleFonts();
    }

    // 3. Reaplicar variables CSS (WhatsApp puede sobreescribirlas)
    applyThemeVariables();

    // 4. Verificar que el sidebar toggle sigue presente
    var sidebarParent = document.querySelector('.cyber-sidebar-parent');
    if (!sidebarParent || !sidebarParent.querySelector('.cyber-sidebar-toggle')) {
      // El sidebar toggle fue destruido o #side fue reconstruido
      initSidebar();
    }

    // 5. FORZAR transparencia del sidebar parent (contra clases utilitarias)
    forceSidebarTransparency();

    // 6. Re-inyectar Matrix rain si WhatsApp reconstruyó el panel de chat
    injectMatrixRain();
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: MutationObserver ROBUSTO
     ══════════════════════════════════════════
     LÓGICA: El observer anterior solo vigilaba
     cambios de atributo 'style' en el <html>.
     El nuevo observer vigila:
     - Atributos 'style' del <html> (como antes)
     - childList + subtree del <body> → detecta
       cuando WhatsApp destruye/recrea nodos
     Esto es CRÍTICO porque WhatsApp es un SPA
     y constantemente reemplaza secciones del DOM.
     ══════════════════════════════════════════ */
  function watchAndReapply() {
    // Prevenir observers duplicados
    if (_observerActive) return;
    _observerActive = true;

    // Observer 1: Vigila cambios de estilo en <html>
    var styleObserver = new MutationObserver(function () {
      applyThemeVariables();
    });
    styleObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });

    // Observer 2: Vigila reconstrucciones del DOM en <body>
    // Usa debounce para evitar spam de callbacks
    var debounceTimer = null;
    var domObserver = new MutationObserver(function () {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        ensureResourcesInjected();
      }, 300); // 300ms de debounce — suficiente para agrupar mutaciones rápidas
    });
    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    console.log('⚡ CyberWhats: Observers activos (style + DOM) ⚡');
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: Intervalo de chequeo periódico
     ══════════════════════════════════════════
     LÓGICA: Actúa como última línea de defensa.
     Cada 5 segundos verifica que todos los
     recursos siguen inyectados. Es un "safety
     net" por si algún edge case escapa a los
     MutationObservers.
     ══════════════════════════════════════════ */
  function startPeriodicCheck() {
    if (_intervalActive) return;
    _intervalActive = true;

    setInterval(function () {
      ensureResourcesInjected();
    }, 5000); // Cada 5 segundos — balance entre performance y reactividad

    console.log('⚡ CyberWhats: Chequeo periódico activo (5s) ⚡');
  }

  /* ══════════════════════════════════════════
     SIDEBAR TOGGLE — Lógica de colapso
     ══════════════════════════════════════════
     NOTA: Se mantuvo la lógica original pero 
     se mejoró con protección contra #side 
     destruido. initSidebar() puede llamarse
     múltiples veces sin duplicar botones.
     ══════════════════════════════════════════ */
  function findSidebarParent() {
    var side = document.querySelector('#side');
    if (!side) return null;
    var parent = side.parentElement;
    while (parent && parent.id !== 'app') {
      var style = window.getComputedStyle(parent);
      if (style.flexBasis !== 'auto' || style.width.indexOf('px') > -1 || style.width.indexOf('%') > -1) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return side.parentElement;
  }

  function createToggleButton() {
    var button = document.createElement('button');
    button.className = 'cyber-sidebar-toggle';
    button.setAttribute('aria-label', 'Toggle sidebar');
    button.innerHTML = '<span class="cyber-sidebar-toggle-icon"></span>';
    return button;
  }

  function loadState() {
    try { return localStorage.getItem(STORAGE_KEY) === 'true'; } catch (e) { return false; }
  }

  function saveState(collapsed) {
    try { localStorage.setItem(STORAGE_KEY, collapsed ? 'true' : 'false'); } catch (e) {}
  }

  function applyState(parent, collapsed) {
    if (collapsed) {
      parent.classList.add('sidebar-collapsed');
      // Limpiar estilos inline para que la clase CSS (width: 0px !important) funcione
      parent.style.removeProperty('width');
      parent.style.removeProperty('min-width');
      parent.style.removeProperty('flex-basis');
    } else {
      parent.classList.remove('sidebar-collapsed');
      // Restaurar ancho guardado si existe
      var savedWidth = null;
      try { savedWidth = localStorage.getItem(WIDTH_STORAGE_KEY); } catch(e) {}
      if (savedWidth) {
        var w = parseInt(savedWidth, 10);
        if (w >= 150 && w <= 600) {
          parent.style.setProperty('width', w + 'px', 'important');
          parent.style.setProperty('min-width', w + 'px', 'important');
          parent.style.setProperty('flex-basis', w + 'px', 'important');
        }
      } else {
          // Si no hay ancho guardado, asegurar que se limpie para usar default
          parent.style.removeProperty('width');
          parent.style.removeProperty('min-width');
          parent.style.removeProperty('flex-basis');
      }
    }
  }

  function initSidebar() {
    var sidebarParent = findSidebarParent();
    if (!sidebarParent) return;

    // PROTECCIÓN: Si ya tiene un toggle, no crear otro
    if (sidebarParent.querySelector('.cyber-sidebar-toggle')) return;

    sidebarParent.classList.add('cyber-sidebar-parent');

    /* ══════════════════════════════════════════
       FORZAR TRANSPARENCIA VIA INLINE STYLE
       ══════════════════════════════════════════
       LÓGICA: Las clases utilitarias de WhatsApp
       (x5yr21d, x9f619, etc.) aplican backgrounds
       con alta especificidad. Solo inline styles
       con !important pueden sobreescribirlas.
       ══════════════════════════════════════════ */
    sidebarParent.style.setProperty('background-color', 'transparent', 'important');
    sidebarParent.style.setProperty('background-image', 'none', 'important');
    sidebarParent.style.setProperty('background', 'transparent', 'important');

    // Asegurar que #side tenga fondo propio oscuro
    var sideEl = document.querySelector('#side');
    if (sideEl) {
      sideEl.style.setProperty('background-color', '#0b0e11', 'important');
    }
    var btn = createToggleButton();
    sidebarParent.appendChild(btn);
    var isCollapsed = loadState();
    applyState(sidebarParent, isCollapsed);

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      isCollapsed = !isCollapsed;
      applyState(sidebarParent, isCollapsed);
      saveState(isCollapsed);
    });

    // NOTA: El keydown listener se agrega al document,
    // pero solo una vez (el botón se verifica antes de agregar)
    if (!document._cyberwhatsKeydownBound) {
      document._cyberwhatsKeydownBound = true;
      document.addEventListener('keydown', function (e) {
        if (e.ctrlKey && e.key === 'b') {
          e.preventDefault();
          var currentParent = document.querySelector('.cyber-sidebar-parent');
          if (!currentParent) return;
          var currentState = currentParent.classList.contains('sidebar-collapsed');
          var newState = !currentState;
          applyState(currentParent, newState);
          saveState(newState);
        }
      });
    }

    // Inicializar resize handle
    initSidebarResize(sidebarParent);

    console.log('⚡ CyberWhats: Sidebar toggle inicializado ⚡');
  }

  /* ══════════════════════════════════════════
     SIDEBAR RESIZE — Handle de arrastre
     ══════════════════════════════════════════
     Permite redimensionar el sidebar arrastrando
     una barra entre el sidebar y el chat.
     El ancho se guarda en localStorage.
     Min: 150px, Max: 600px.
     ══════════════════════════════════════════ */
  function initSidebarResize(sidebarParent) {
    // No duplicar
    if (sidebarParent.querySelector('.cyber-resize-handle')) return;

    // Guardar ancho original de WhatsApp
    var originalWidth = sidebarParent.offsetWidth || 420;

    // Cargar ancho guardado
    var savedWidth = null;
    try { savedWidth = localStorage.getItem(WIDTH_STORAGE_KEY); } catch(e) {}
    if (savedWidth) {
      savedWidth = parseInt(savedWidth, 10);
      if (savedWidth >= 150 && savedWidth <= 600 && !sidebarParent.classList.contains('sidebar-collapsed')) {
        sidebarParent.style.setProperty('width', savedWidth + 'px', 'important');
        sidebarParent.style.setProperty('min-width', savedWidth + 'px', 'important');
        sidebarParent.style.setProperty('flex-basis', savedWidth + 'px', 'important');
      }
    }

    // Crear resize handle
    var handle = document.createElement('div');
    handle.className = 'cyber-resize-handle';
    sidebarParent.appendChild(handle);

    var isDragging = false;
    var startX = 0;
    var startWidth = 0;

    handle.addEventListener('mousedown', function(e) {
      // No permitir resize si está colapsado
      if (sidebarParent.classList.contains('sidebar-collapsed')) return;

      e.preventDefault();
      e.stopPropagation();
      isDragging = true;
      startX = e.clientX;
      startWidth = sidebarParent.offsetWidth;

      // Desactivar transiciones durante el drag
      sidebarParent.style.setProperty('transition', 'none', 'important');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      handle.classList.add('cyber-resize-active');
    });

    document.addEventListener('mousemove', function(e) {
      if (!isDragging) return;
      e.preventDefault();

      var delta = e.clientX - startX;
      var newWidth = Math.max(150, Math.min(600, startWidth + delta));

      sidebarParent.style.setProperty('width', newWidth + 'px', 'important');
      sidebarParent.style.setProperty('min-width', newWidth + 'px', 'important');
      sidebarParent.style.setProperty('flex-basis', newWidth + 'px', 'important');
    });

    document.addEventListener('mouseup', function() {
      if (!isDragging) return;
      isDragging = false;

      // Restaurar transiciones
      sidebarParent.style.removeProperty('transition');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      handle.classList.remove('cyber-resize-active');

      // Guardar ancho
      var finalWidth = sidebarParent.offsetWidth;
      try { localStorage.setItem(WIDTH_STORAGE_KEY, finalWidth.toString()); } catch(e) {}
    });

    // Doble click en handle → restaurar ancho original
    handle.addEventListener('dblclick', function(e) {
      e.preventDefault();
      e.stopPropagation();
      if (sidebarParent.classList.contains('sidebar-collapsed')) return;

      sidebarParent.style.setProperty('width', originalWidth + 'px', 'important');
      sidebarParent.style.setProperty('min-width', originalWidth + 'px', 'important');
      sidebarParent.style.setProperty('flex-basis', originalWidth + 'px', 'important');
      try { localStorage.setItem(WIDTH_STORAGE_KEY, originalWidth.toString()); } catch(e) {}
    });

    console.log('⚡ CyberWhats: Sidebar resize inicializado ⚡');
  }

  /* ══════════════════════════════════════════
     FUNCIÓN: Forzar transparencia del sidebar
     ══════════════════════════════════════════
     LÓGICA: WhatsApp usa clases CSS compiladas
     (x5yr21d, x9f619, etc.) que aplican backgrounds
     opacos con alta especificidad. La única forma
     de ganarles es con inline styles + !important.
     Esta función se ejecuta periódicamente para
     contrarrestar cualquier re-aplicación de estilos.
     ══════════════════════════════════════════ */
  function forceSidebarTransparency() {
    var sidebarParent = document.querySelector('.cyber-sidebar-parent');
    if (sidebarParent) {
      sidebarParent.style.setProperty('background-color', 'transparent', 'important');
      sidebarParent.style.setProperty('background-image', 'none', 'important');
      sidebarParent.style.setProperty('background', 'transparent', 'important');
    }

    // También forzar en CUALQUIER ._aigw que exista
    var aigwElements = document.querySelectorAll('._aigw');
    for (var i = 0; i < aigwElements.length; i++) {
      if (aigwElements[i].querySelector('#side') || aigwElements[i].classList.contains('cyber-sidebar-parent')) {
        aigwElements[i].style.setProperty('background-color', 'transparent', 'important');
        aigwElements[i].style.setProperty('background-image', 'none', 'important');
        aigwElements[i].style.setProperty('background', 'transparent', 'important');
      }
    }

    // Asegurar que #side mantenga su fondo oscuro propio
    var sideEl = document.querySelector('#side');
    if (sideEl) {
      sideEl.style.setProperty('background-color', '#0b0e11', 'important');
    }
  }

  /* ══════════════════════════════════════════
     MATRIX RAIN — Efecto cmatrix en fondo del chat
     ══════════════════════════════════════════
     ESTRATEGIA: Canvas inyectado DENTRO de #main
     con appendChild (al final) y z-index: -1.
     
     #main tiene background-color inline de WhatsApp.
     CSS establece z-index:0 en #main (stacking context).
     Resultado: canvas queda ENTRE el background
     y los hijos (header, mensajes, footer).
     
     ⚠️ appendChild al FINAL — no insertBefore
     que rompe el flex layout.
     ══════════════════════════════════════════ */
    // Función para iniciar o reiniciar el efecto
    var isMatrixInjected = false;
    function injectMatrixRain() {
      if (isMatrixInjected) return;
      isMatrixInjected = true;
      
    // Configuración por defecto
    var config = {
      density: 400,
      speed: 50,
      baseColor: '#00b000',
      glowColor: '#00ffff',
      easterEggs: true
    };

    var canvas, ctx, matrixInterval;
    var fontSize = 14;
    var columns = 0;
    var drops = [];
    var activeWords = [];
    var SPECIAL_WORDS = ['TAK', 'KOVACS'];
    var chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789$#@&!<>{}[]|/\\+=~^';
    var ro; // ResizeObserver instance

    function startMatrix() {
      if (matrixInterval) clearInterval(matrixInterval);

      var mainEl = document.getElementById('main');
      if (!mainEl) {
          // Si no hay chat abierto, reintentar en 1 segundo
          setTimeout(startMatrix, 1000);
          return; 
      }

      // Crear canvas si no existe
      canvas = document.getElementById('cyberwhats-matrix-canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = 'cyberwhats-matrix-canvas';
        canvas.style.cssText = [
          'position: absolute',
          'top: 0',
          'left: 0',
          'width: 100%',
          'height: 100%',
          'z-index: -1',
          'pointer-events: none',
          'opacity: 0.5'
        ].join(' !important;') + ' !important';
        mainEl.appendChild(canvas);
      }

      ctx = canvas.getContext('2d');
      resizeCanvas();

      // Configurar Observer para mainEl si no existe aún
      if (!ro && typeof ResizeObserver !== 'undefined') {
          ro = new ResizeObserver(function () { resizeCanvas(); });
          ro.observe(mainEl);
      }

      // Calcular intervalo basado en speed (Slider 20-100 -> ms 120-20)
      var intervalMs = Math.max(10, 120 - config.speed);
      
      matrixInterval = setInterval(draw, intervalMs);
    }

    function resizeCanvas() {
      var mainEl = document.getElementById('main');
      if (!mainEl || !canvas) return;

      canvas.width = mainEl.offsetWidth || mainEl.clientWidth || 800;
      canvas.height = mainEl.offsetHeight || mainEl.clientHeight || 600;
      
      columns = Math.floor(canvas.width / fontSize);
      var newDrops = [];
      var newActiveWords = [];
      for (var i = 0; i < columns; i++) {
        newDrops[i] = drops[i] || Math.random() * -100;
        newActiveWords[i] = (activeWords && activeWords[i]) || null;
      }
      drops = newDrops;
      activeWords = newActiveWords;
    }

    function draw() {
      // Si el canvas o main han desaparecido, detener
      if (!document.getElementById('cyberwhats-matrix-canvas')) {
        // Intentar recuperar
        startMatrix();
        return;
      }

      // Fondo semi-transparente para efecto trail
      ctx.fillStyle = 'rgba(11, 14, 17, 0.25)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Probabilidad de spawn: 1 - (density / 10000)
      var spawnThreshold = 1 - (config.density / 10000);

      for (var i = 0; i < drops.length; i++) {
        var char = '';
        var isSpecialWord = false;

        // Lógica de palabras especiales
        if (activeWords[i]) {
          var wordObj = activeWords[i];
          char = wordObj.word[wordObj.index];
          isSpecialWord = true;
          
          ctx.fillStyle = (Math.random() > 0.5) ? '#ffffff' : config.glowColor;
          ctx.shadowBlur = 0;

          activeWords[i].index++;
          if (activeWords[i].index >= wordObj.word.length) {
            activeWords[i] = null;
          }
        } else {
          char = chars[Math.floor(Math.random() * chars.length)];
          
          // Easter Egg: Palabras especiales (0.005%)
          if (config.easterEggs && activeWords && Math.random() > 0.99995) {
            var chosenWord = SPECIAL_WORDS[Math.floor(Math.random() * SPECIAL_WORDS.length)];
            activeWords[i] = { word: chosenWord, index: 0 };
          }

          var rnd = Math.random();
          if (rnd > 0.975) {
            ctx.fillStyle = '#ffffff';
          } else if (rnd > 0.95) {
            ctx.fillStyle = config.glowColor;
          } else if (rnd > 0.9) {
            ctx.fillStyle = '#50ff50';
          } else {
            ctx.fillStyle = config.baseColor;
          }
        }

        var x = i * fontSize;
        var y = drops[i] * fontSize;

        ctx.font = fontSize + 'px monospace';
        if (isSpecialWord) ctx.font = 'bold ' + fontSize + 'px monospace';
        
        ctx.fillText(char, x, y);

        if (y > canvas.height && Math.random() > spawnThreshold) {
          drops[i] = 0;
          activeWords[i] = null;
        }
        drops[i]++;
      }
    }

    // Inicialización y Listeners de Storage
    try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.runtime?.id) {
            chrome.storage.local.get(['density', 'speed', 'baseColor', 'glowColor', 'easterEggs'], function(items) {
                // Verificar si hubo error al leer (ej: contexto invalidado durante el callback)
                if (chrome.runtime.lastError) {
                    startMatrix();
                    return;
                }
                
                if (items.density) config.density = items.density;
                if (items.speed) config.speed = items.speed;
                if (items.baseColor) config.baseColor = items.baseColor;
                if (items.glowColor) config.glowColor = items.glowColor;
                if (items.easterEggs !== undefined) config.easterEggs = items.easterEggs;
                
                startMatrix();
            });

            chrome.storage.onChanged.addListener(function(changes, namespace) {
                if (namespace === 'local') {
                    var needsRestart = false;
                    if (changes.density) config.density = changes.density.newValue;
                    if (changes.speed) {
                        config.speed = changes.speed.newValue;
                        needsRestart = true;
                    }
                    if (changes.baseColor) config.baseColor = changes.baseColor.newValue;
                    if (changes.glowColor) config.glowColor = changes.glowColor.newValue;
                    if (changes.easterEggs) config.easterEggs = changes.easterEggs.newValue;

                    if (needsRestart) startMatrix();
                }
            });
        } else {
            startMatrix();
        }
    } catch (e) {
        console.log('⚡ CyberWhats: Extension context invalidated (usando defaults) ⚡');
        startMatrix();
    }

    // Redimensionar con debounce (Listener global)
    var resizeTimeout;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(function() {
        resizeCanvas();
      }, 200);
    });

    console.log('⚡ CyberWhats: Matrix rain configurado con éxito ⚡');
  }

  /* ══════════════════════════════════════════
     INICIALIZACIÓN PRINCIPAL
     ══════════════════════════════════════════
     ORDEN DE OPERACIONES (importante):
     1. Aplicar variables CSS (instantáneo, sin flash)
     2. Inyectar Google Fonts (async, no bloqueante)
     3. Inyectar cyberpunk.css via <link>
     4. Activar MutationObservers
     5. Inicializar sidebar toggle
     6. Activar chequeo periódico
     7. Inyectar Matrix rain en fondo del chat
     ══════════════════════════════════════════ */
  var hasInitialized = false;
  function init() {
    if (hasInitialized) return;
    hasInitialized = true;
    
    applyThemeVariables();
    injectGoogleFonts();
    injectCyberpunkCSS();
    watchAndReapply();
    initSidebar();
    startPeriodicCheck();
    injectMatrixRain();
    console.log(
      '%c⚡ CyberWhats v8 (Matrix Edition) ⚡',
      'color:#00f0ff; background:#0b0e11; padding:6px 12px; font-weight:bold; border:1px solid #00f0ff; border-radius:4px;'
    );
  }

  /* ══════════════════════════════════════════
     ESPERAR A QUE WHATSAPP CARGUE
     ══════════════════════════════════════════
     LÓGICA: WhatsApp es un SPA. Necesitamos
     esperar a que el elemento #side exista
     para poder encontrar el padre del sidebar.
     Mientras tanto, ya aplicamos las variables
     CSS para que el fondo oscuro sea inmediato.

     Timeout de 30s como fallback: si #side
     nunca aparece (ej: pantalla de QR),
     inicializamos igual para que el tema
     se vea en la pantalla de login.
     ══════════════════════════════════════════ */
  function waitForWhatsApp() {
    // Aplicar variables CSS INMEDIATAMENTE (antes de que #side exista)
    applyThemeVariables();
    injectGoogleFonts();
    injectCyberpunkCSS();

    if (document.querySelector('#side')) {
      setTimeout(init, 200);
      return;
    }

    var observer = new MutationObserver(function (mutations, obs) {
      applyThemeVariables();
      if (document.querySelector('#side')) {
        obs.disconnect();
        setTimeout(init, 200);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Timeout fallback: inicializar después de 30s aunque #side no exista
    setTimeout(function () {
      observer.disconnect();
      init();
    }, 30000);
  }

  /* ── Entry point ── */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForWhatsApp);
  } else {
    waitForWhatsApp();
  }
})();
