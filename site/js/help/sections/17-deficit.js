(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'deficit',
    titleKey: 'HELP_17_TITLE',
    icon: '📉',
    category: 'logistica',
    order: 17,
    tags: ['déficit', 'deserción', 'aislamiento', 'comida', 'oro', 'mantenimiento', 'unidades caras'],
    blocks: [
      { type: 'h3', key: 'HELP_17_H3_1' },
      { type: 'p', key: 'HELP_17_P_1' },
      { type: 'ul', items: ['HELP_17_LI_1', 'HELP_17_LI_2', 'HELP_17_LI_3'] },
      { type: 'h3', key: 'HELP_17_H3_2' },
      { type: 'p', key: 'HELP_17_P_2' },
      { type: 'ul', items: ['HELP_17_LI_4', 'HELP_17_LI_5', 'HELP_17_LI_6', 'HELP_17_LI_7'] },
      { type: 'h3', key: 'HELP_17_H3_3' },
      { type: 'p', key: 'HELP_17_P_3' },
      { type: 'ul', items: ['HELP_17_LI_8', 'HELP_17_LI_9', 'HELP_17_LI_10', 'HELP_17_LI_11'] }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);