(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'interfaz',
    titleKey: 'HELP_18_TITLE',
    icon: '🖥️',
    category: 'fundamentos',
    order: 18,
    tags: ['interfaz', 'HUD', 'controles', 'vistas', 'tablero', 'clic', 'marcador'],
    blocks: [
      { type: 'h3', key: 'HELP_18_H3_1' },
      { type: 'h3', key: 'HELP_18_H3_2' },
      { type: 'ul', items: ['HELP_18_LI_1', 'HELP_18_LI_2', 'HELP_18_LI_3', 'HELP_18_LI_4', 'HELP_18_LI_5', 'HELP_18_LI_6', 'HELP_18_LI_7'] },
      { type: 'h3', key: 'HELP_18_H3_3' },
      { type: 'ul', items: ['HELP_18_LI_8', 'HELP_18_LI_9', 'HELP_18_LI_10', 'HELP_18_LI_11', 'HELP_18_LI_12'] },
      { type: 'h3', key: 'HELP_18_H3_4' },
      { type: 'ul', items: ['HELP_18_LI_13', 'HELP_18_LI_14', 'HELP_18_LI_15'] },
      { type: 'h3', key: 'HELP_18_H3_5' },
      { type: 'ul', items: ['HELP_18_LI_16', 'HELP_18_LI_17', 'HELP_18_LI_18'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);