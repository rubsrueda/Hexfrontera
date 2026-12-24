(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'credo',
    titleKey: 'HELP_16_TITLE',
    icon: '🕊️',
    category: 'avanzado',
    order: 16,
    tags: ['credo', 'doctrina', 'alma', 'arma', 'victoria', 'tribu', 'facción', 'pasiva'],
    blocks: [
      { type: 'h3', key: 'HELP_16_H3_1' },
      { type: 'p', key: 'HELP_16_P_1' },
      { type: 'h3', key: 'HELP_16_H3_2' },
      { type: 'p', key: 'HELP_16_P_2' },
      { type: 'ul', items: ['HELP_16_LI_1', 'HELP_16_LI_2', 'HELP_16_LI_3', 'HELP_16_LI_4'] },
      { type: 'h3', key: 'HELP_16_H3_3' },
      { type: 'p', key: 'HELP_16_P_3' },
      { type: 'ul', items: ['HELP_16_LI_5', 'HELP_16_LI_6', 'HELP_16_LI_7', 'HELP_16_LI_8'] },
      { type: 'h3', key: 'HELP_16_H3_4' },
      { type: 'p', key: 'HELP_16_P_4' },
      { type: 'ul', items: ['HELP_16_LI_9', 'HELP_16_LI_10', 'HELP_16_LI_11', 'HELP_16_LI_12', 'HELP_16_LI_13', 'HELP_16_LI_14'] },
      { type: 'h3', key: 'HELP_16_H3_5' },
      { type: 'p', key: 'HELP_16_P_5' },
      { type: 'p', key: 'HELP_16_P_6', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);