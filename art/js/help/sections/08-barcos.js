(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'barcos',
    titleKey: 'HELP_08_TITLE',
    icon: '⛵',
    category: 'logistica',
    order: 8,
    tags: ['barco', 'navegación', 'mar', 'río', 'transporte', 'naval', 'embarcar', 'desembarcar'],
    blocks: [
      { type: 'h3', key: 'HELP_08_H3_1' },
      { type: 'p', key: 'HELP_08_P_1' },
      { type: 'ul', items: ['HELP_08_LI_1', 'HELP_08_LI_2', 'HELP_08_LI_3', 'HELP_08_LI_4', 'HELP_08_LI_5', 'HELP_08_LI_6'] },
      { type: 'h3', key: 'HELP_08_H3_2' },
      { type: 'ul', items: ['HELP_08_LI_7'] },
      { type: 'h3', key: 'HELP_08_H3_3' },
      { type: 'ul', items: ['HELP_08_LI_8', 'HELP_08_LI_9', 'HELP_08_LI_10'] },
      { type: 'h3', key: 'HELP_08_H3_4' },
      { type: 'p', key: 'HELP_08_P_2', class: 'dim small' }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);