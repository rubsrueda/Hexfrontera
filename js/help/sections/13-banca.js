(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'banca',
    titleKey: 'HELP_13_TITLE',
    icon: '🏦',
    category: 'economia',
    order: 13,
    tags: ['préstamo', 'banca', 'oro', 'deuda', 'interés', 'crédito', 'cambio de recurso'],
    blocks: [
      { type: 'h3', key: 'HELP_13_H3_1' },
      { type: 'p', key: 'HELP_13_P_1' },
      { type: 'ul', items: ['HELP_13_LI_1', 'HELP_13_LI_2', 'HELP_13_LI_3', 'HELP_13_LI_4'] },
      { type: 'h3', key: 'HELP_13_H3_2' },
      { type: 'p', key: 'HELP_13_P_2' },
      { type: 'ul', items: ['HELP_13_LI_5', 'HELP_13_LI_6', 'HELP_13_LI_7'] },
      { type: 'h3', key: 'HELP_13_H3_3' },
      { type: 'p', key: 'HELP_13_P_3' },
      { type: 'ul', items: ['HELP_13_LI_8', 'HELP_13_LI_9', 'HELP_13_LI_10', 'HELP_13_LI_11'] },
      { type: 'p', key: 'HELP_13_P_4', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);