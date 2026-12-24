(function (G) {
  const HF = G.HF;
  const $ = s => document.querySelector(s);
  const esc = HF.esc;

  // Etiquetas de categoría traducibles
  const CAT_LABELS = {
    fundamentos: 'HELP_CAT_FUNDAMENTOS',
    economia: 'HELP_CAT_ECONOMIA',
    combate: 'HELP_CAT_COMBATE',
    logistica: 'HELP_CAT_LOGISTICA',
    entorno: 'HELP_CAT_ENTORNO',
    avanzado: 'HELP_CAT_AVANZADO'
  };

  // ---------- PANTALLA DE AYUDA ----------
  HF.screen('help', el => {
    const cats = HF.helpOrder();
    const catKeys = Object.keys(cats);
    const catOrder = ['fundamentos', 'economia', 'combate', 'logistica', 'entorno', 'avanzado'];
    const sortedCats = catOrder.filter(k => cats[k]).concat(catKeys.filter(k => !catOrder.includes(k)));

    let activeCat = sortedCats[0];
    let activeSection = cats[activeCat][0];
    let query = '';

    const renderBlock = (block) => {
      switch (block.type) {
        case 'h3': return `<h3${block.class ? ' class="' + esc(block.class) + '"' : ''}>${esc(HF.t(block.key, block.key))}</h3>`;
        case 'p': return `<p${block.class ? ' class="' + esc(block.class) + '"' : ''}>${esc(HF.t(block.key, block.key))}</p>`;
        case 'ul': {
          const items = (block.items || []).map(k => `<li>${esc(HF.t(k, k))}</li>`).join('');
          return `<ul>${items}</ul>`;
        }
        case 'table': {
          const thead = block.thead ? `<thead><tr>${block.thead.map(h => `<th>${esc(HF.t(h, h))}</th>`).join('')}</tr></thead>` : '';
          const tbody = block.rows.map(r => `<tr>${r.map(c => `<td>${esc(HF.t(c, c))}</td>`).join('')}</tr>`).join('');
          return `<table>${thead}<tbody>${tbody}</tbody></table>`;
        }
        case 'html': return block.html || '';
        default: return '';
      }
    };

    const sectionCard = (s, active) => `
      <button class="help-section ${active ? 'active' : ''}" data-id="${esc(s.id)}">
        <span class="help-icon">${esc(s.icon)}</span>
        <div class="help-title">${esc(HF.helpSectionTitle(s))}</div>
      </button>`;

    const catHeader = (c) => {
      const key = CAT_LABELS[c] || 'HELP_CAT_' + c.toUpperCase();
      return esc(HF.t(key, c));
    };

    const render = () => {
      const sections = cats[activeCat] || [];
      const qLower = query.toLowerCase();
      const filtered = qLower
        ? sections.filter(s => (s.tags || []).some(t => t.toLowerCase().includes(qLower)) ||
            HF.helpSectionTitle(s).toLowerCase().includes(qLower))
        : sections;

      // Dropdown de subtemas: título del subtema activo + flecha
      const activeSectionTitle = activeSection ? HF.helpSectionTitle(activeSection) : '';
      const sectionsListHtml = filtered.map(s => `
        <div class="help-section ${activeSection && s.id === activeSection.id ? 'active' : ''}" data-id="${esc(s.id)}">
          <span class="help-icon">${esc(s.icon)}</span>
          <div class="help-title">${esc(HF.helpSectionTitle(s))}</div>
        </div>`).join('');

      el.innerHTML = `
        <div class="help-screen">
          <header class="help-header">
            <button class="help-close" aria-label="${HF.t('CLOSE', 'Cerrar')}">✕</button>
            <div class="help-title-row">
              <h2 class="help-title">CÓDICE TÁCTICO</h2>
              <button id="helpLoreBtn" class="help-lore-btn" aria-label="${HF.t('HELP_LORE_LABEL', 'Ver guía de introducción')}">${HF.t('HELP_LORE_LABEL', '📖 Ver guía')}</button>
              <button id="helpSearchBtn" class="help-search-btn" aria-label="Buscar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></button>
            </div>
            <span class="help-watermark">v0.0</span>
          </header>
          <div class="help-body">
            <!-- Buscador oculto por defecto, se muestra al tocar la lupa -->
            <div class="help-search-wrap${query ? '' : ' help-hidden'}">
              <input type="text" id="helpSearch" placeholder="${esc(HF.t('HELP_SEARCH_PLACEHOLDER', 'Buscar…'))}" value="${esc(query)}">
            </div>
            <!-- Dropdown compacto de subtemas -->
            <div class="help-section-picker">
              <button class="help-section-picker-btn" aria-expanded="${activeSection ? 'true' : 'false'}">
                ${activeSectionTitle || 'Seleccionar subtema'}
                <span class="help-picker-arrow">▼</span>
              </button>
              <div class="help-section-list${!activeSection ? '' : ''}">
                ${sectionsListHtml || '<div class="dim small">' + esc(HF.t('HELP_NO_RESULTS', 'No se encontraron secciones')) + '</div>'}
              </div>
            </div>
            <!-- Contenido del subtema activo (sin título duplicado) -->
            <div class="help-content">
              <div class="help-section-body">
                ${activeSection ? (activeSection.blocks || []).map(renderBlock).join('') : '<div class="dim small" style="padding:20px">Selecciona un subtema para ver su contenido</div>'}
              </div>
            </div>
          </div>
          <nav class="help-nav">
            ${sortedCats.map(c => {
              const s = cats[c][0];
              return `<button class="help-nav-tab ${c === activeCat ? 'sel' : ''}" data-cat="${esc(c)}">${catHeader(c)}</button>`;
            }).join('')}
          </nav>
        </div>`;

      // Cat tabs interactions
      el.querySelectorAll('.help-nav-tab').forEach(b => {
        b.onclick = () => { activeCat = b.dataset.cat; activeSection = cats[activeCat][0]; query = ''; render(); };
      });
      // Dropdown picker: abrir/cerrar lista de subtemas
      const pickerBtn = el.querySelector('.help-section-picker-btn');
      const pickerList = el.querySelector('.help-section-list');
      if (pickerBtn && pickerList) {
        pickerBtn.onclick = (e) => {
          e.stopPropagation();
          const open = pickerList.classList.toggle('help-section-open');
          pickerBtn.setAttribute('aria-expanded', String(open));
          const arrow = pickerBtn.querySelector('.help-picker-arrow');
          if (arrow) arrow.textContent = open ? '▲' : '▼';
        };
      }
      // Section cards interactions (dentro del dropdown)
      el.querySelectorAll('.help-section').forEach(b => {
        b.onclick = () => { activeSection = cats[activeCat].find(s => s.id === b.dataset.id); render(); };
      });
      // Lore / guía de introducción (accesible desde Ayuda / Reglas)
      const loreBtn = el.querySelector('#helpLoreBtn');
      if (loreBtn) {
        loreBtn.onclick = () => {
          if (!HF.LoreScreen) { HF.toast('Introducción no disponible'); return; }
          HF.LoreScreen.show('imperio');
        };
      }

      // Search toggle
      const searchBtn = el.querySelector('#helpSearchBtn');
      const searchWrap = el.querySelector('.help-search-wrap');
      const searchInput = el.querySelector('#helpSearch');
      if (searchBtn && searchWrap && searchInput) {
        searchBtn.onclick = (e) => {
          e.stopPropagation();
          searchWrap.classList.toggle('help-hidden');
          if (!searchWrap.classList.contains('help-hidden')) searchInput.focus();
        };
        searchInput.oninput = (e) => { query = e.target.value; render(); };
        searchInput.onkeypress = (e) => { if (e.key === 'Enter') e.target.blur(); };
      }
      // Close: volver al menú principal (hub)
      el.querySelector('.help-close').onclick = () => { HF.closeModal(); HF.go('hub'); };

      HF.wireBack(el, 'hub');
    };

    render();
  });
})(typeof window !== 'undefined' ? window : globalThis);