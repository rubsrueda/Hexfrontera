(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'ingeniero',
    titleKey: 'HELP_07_TITLE',
    icon: '🔧',
    category: 'logistica',
    order: 7,
    tags: ['ingeniero', 'puente', 'montaña', 'río', 'construir', 'demoler', 'terraformación'],
    blocks: [
      { type: 'h3', key: 'HELP_07_H3_1' },
      { type: 'p', key: 'HELP_07_P_1' },
      { type: 'ul', items: ['HELP_07_LI_1', 'HELP_07_LI_2', 'HELP_07_LI_3', 'HELP_07_LI_4'] },
      { type: 'h3', key: 'HELP_07_H3_2' },
      { type: 'p', key: 'HELP_07_P_2' },
      { type: 'ul', items: ['HELP_07_LI_5', 'HELP_07_LI_6', 'HELP_07_LI_7', 'HELP_07_LI_8'] },
      { type: 'h3', key: 'HELP_07_H3_3' },
      { type: 'ul', items: ['HELP_07_LI_9', 'HELP_07_LI_10', 'HELP_07_LI_11'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);